/**
 * 分销 + 发票 Service
 *
 * 对应原版端点:
 *   - 分销: user/spread, spread/people, spread/order, commission, spread/commission/:type
 *   - 发票: invoice, invoice/save, invoice/del/:id, invoice/detail/:id, invoice/set_default/:id, invoice/get_default/:type
 */
import { assertRechargeIdentity } from '@/services/payment/RechargeIdentity';
import { asc, desc, eq, and, inArray, sql } from "drizzle-orm";
import {
  systemGroupData,
  user as userTable,
  userInvoice,
  userBrokerage,
  userExtract,
  userFriends,
  userMoney,
  userRecharge,
  userSpread,
} from "@/models/schema";
import type { Container, DbClient } from "@/lib/di";
import { withTx } from "@/lib/di";
import { ValidateException, NotFoundException } from "@/utils/errors";
import { centsToDecimal, decimalToCents } from "@/services/order/OrderBrokerageService";
import { grantReferralLotteryChance } from "@/services/activity/LotteryService";
import { SystemConfigService } from "@/services/system/SystemConfigService";
import { UserWithdrawalService, type WithdrawalInput } from "./UserWithdrawalService";
import { UserFinanceReadService } from "./UserFinanceReadService";
import { evaluateAgentLevelsAfterRegistration } from '@/services/agent/AgentLevelRegistrationEffects';
import { decodeRechargeQuota, MAX_RECHARGE_QUOTAS, rechargeQuotaDeadlines, rechargeQuotaGroup,
  RECHARGE_QUOTA_LOCK_KEY, RECHARGE_QUOTA_LOCK_NAMESPACE } from '@/services/payment/RechargeQuotaPolicy';

/** New-client freshness checks execute in the existing invoice transaction.
 * They perform SQL/local computation only; never external authorization I/O. */
export interface InvoiceTitleMutationPolicy {
  prepare?(db: DbClient): Promise<void>;
  check(db: DbClient, id: number): Promise<void>;
}

const USER_INVOICE_LOCK_NAMESPACE = 21_406;

type UserInvoiceRow = typeof userInvoice.$inferSelect;

interface InvoiceListQuery {
  page?: unknown;
  limit?: unknown;
  headerType?: unknown;
  type?: unknown;
}

export interface LegacyUserInvoice {
  id: number;
  uid: number;
  header_type: number;
  type: number;
  name: string;
  duty_number: string;
  drawer_phone: string;
  email: string;
  tell: string;
  address: string;
  bank: string;
  card_number: string;
  is_default: number;
  is_del: number;
  add_time: number;
}

/** Keep the v2 UniApp contract independent from Drizzle's camelCase field names. */
export function legacyUserInvoice(row: UserInvoiceRow): LegacyUserInvoice {
  return {
    id: row.id,
    uid: row.uid,
    header_type: row.headerType,
    type: row.type,
    name: row.name,
    duty_number: row.dutyNumber,
    drawer_phone: row.drawerPhone,
    email: row.email,
    tell: row.tell,
    address: row.address,
    bank: row.bank,
    card_number: row.cardNumber,
    is_default: row.isDefault,
    is_del: row.isDel,
    add_time: row.addTime,
  };
}

function positiveInteger(value: unknown, fallback: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

export interface RechargeQuota {
  id: number;
  price: string;
  give_money: string;
}

export interface RechargeIndexData {
  recharge_quota: RechargeQuota[];
  recharge_attention: string[];
  user_extract_balance_status: number;
}

/** Decode PHP system_group_data's nested `{ type, value }` field shape. */
export function parseRechargeQuota(id: number, value: string | null): RechargeQuota | null {
  if (!Number.isSafeInteger(id) || id <= 0 || !value) return null;
  const quota = decodeRechargeQuota(value);
  return quota ? { id, ...quota } : null;
}

export interface BrokerageToBalanceInput {
  uid: number;
  amountCents: number;
  orderId: string;
  now?: number;
}

export interface BrokerageToBalanceResult {
  orderId: string;
  order_id: string;
  nowMoney: string;
  brokeragePrice: string;
}

/** Transfer withdrawable commission into balance with all PHP ledgers atomically. */
export async function applyBrokerageToBalance(
  container: Container,
  params: BrokerageToBalanceInput,
): Promise<BrokerageToBalanceResult> {
  if (!Number.isSafeInteger(params.uid) || params.uid <= 0) {
    throw new ValidateException("用户参数错误");
  }
  if (!Number.isSafeInteger(params.amountCents) || params.amountCents <= 0) {
    throw new ValidateException("转入金额必须大于 0");
  }
  if (params.amountCents > 10_000_000) {
    throw new ValidateException("单次转入金额不能超过 100000 元");
  }
  if (!/^wx[A-Za-z0-9_-]{1,30}$/.test(params.orderId)) {
    throw new Error("佣金转余额订单号无效");
  }
  const now = params.now ?? Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(now) || now <= 0) throw new Error("佣金转余额时间无效");
  const amount = centsToDecimal(params.amountCents);

  return withTx(container, async (tx) => {
    const accounts = await tx
      .select({
        uid: userTable.uid,
        nickname: userTable.nickname,
        userType: userTable.userType,
        nowMoney: userTable.nowMoney,
        brokeragePrice: userTable.brokeragePrice,
      })
      .from(userTable)
      .where(and(
        eq(userTable.uid, params.uid),
        eq(userTable.isDel, 0),
        eq(userTable.status, 1),
      ))
      .limit(1)
      .for("update");
    const account = accounts[0];
    if (!account) throw new NotFoundException("用户不存在或已被禁用");

    const frozenRows = await tx
      .select({ total: sql<string>`COALESCE(SUM(${userBrokerage.number}), 0)::numeric(12,2)` })
      .from(userBrokerage)
      .where(and(
        eq(userBrokerage.uid, params.uid),
        eq(userBrokerage.pm, 1),
        eq(userBrokerage.status, 1),
        sql`${userBrokerage.frozenTime} > ${now}`,
      ));
    const brokerageCents = decimalToCents(account.brokeragePrice);
    const frozenCents = Math.min(decimalToCents(frozenRows[0]?.total ?? "0"), brokerageCents);
    if (params.amountCents > brokerageCents - frozenCents) {
      throw new ValidateException("转入金额不能大于可提现佣金");
    }

    const nowMoney = centsToDecimal(decimalToCents(account.nowMoney) + params.amountCents);
    const brokeragePrice = centsToDecimal(brokerageCents - params.amountCents);
    const rechargeRows = await tx
      .insert(userRecharge)
      .values({
        uid: params.uid,
        orderId: params.orderId,
        price: amount,
        givePrice: "0.00",
        rechargeType: "balance",
        paid: 1,
        payTime: now,
        addTime: now,
        channelType: account.userType,
      })
      .returning({ id: userRecharge.id });
    const recharge = rechargeRows[0];
    if (!recharge) throw new Error("佣金转余额记录创建失败");
    await assertRechargeIdentity(tx,recharge.id,params.orderId);
    const linkId = String(recharge.id);

    await tx.insert(userMoney).values({
      uid: params.uid,
      linkId,
      type: "extract",
      title: "佣金提现到余额",
      number: amount,
      balance: nowMoney,
      pm: 1,
      mark: `佣金提现到余额${amount}元`,
      status: 1,
      addTime: now,
    });
    await tx.insert(userExtract).values({
      uid: params.uid,
      extractType: "balance",
      realName: account.nickname,
      extractPrice: amount,
      balance: brokeragePrice,
      status: 1,
      addTime: now,
    });
    await tx.insert(userBrokerage).values({
      uid: params.uid,
      linkId,
      pm: 0,
      title: "佣金提现到余额",
      category: "extract",
      type: "extract_money",
      number: amount,
      balance: brokeragePrice,
      mark: `佣金提现到余额${amount}元`,
      status: 1,
      addTime: now,
    });
    await tx
      .update(userTable)
      .set({ nowMoney, brokeragePrice })
      .where(eq(userTable.uid, params.uid));

    return {
      orderId: params.orderId,
      order_id: params.orderId,
      nowMoney,
      brokeragePrice,
    };
  });
}

export class UserFinanceService {
  constructor(
    private readonly container: Container,
    private readonly seqEnv?: import("@/env").Env,
  ) {}

  // ═══════════════════════════════════════════════════════════
  // 分销
  // ═══════════════════════════════════════════════════════════

  /** 分销中心首页数据 (commission) */
  async commission(uid: number, now = Math.floor(Date.now() / 1_000)) {
    return UserFinanceReadService.commissionSummary(this.container, uid, now);
  }

  /** New-client commission items; never reuse PHP's different 0..4 type contract. */
  async commissionList(uid: number, type: number, page = 1, limit = 10) {
    const c = this.container;
    const typeMap: Record<number, string[]> = {
      1: ["one_brokerage", "self_brokerage"],
      2: ["two_brokerage"],
      3: ["extract", "extract_money", "extract_fail"],
    };
    const types = typeMap[type];
    if (!types) throw new ValidateException("佣金类型错误");
    const size = positiveInteger(limit, 20, 100);
    return c.db.select().from(userBrokerage)
      .where(and(eq(userBrokerage.uid, uid), inArray(userBrokerage.type, types)))
      .orderBy(desc(userBrokerage.id)).limit(size)
      .offset(Math.min((positiveInteger(page, 1, 1000) - 1) * size, 10_000));
  }

  /** 提现申请 (extract/cash) */
  async extractCash(
    uid: number,
    params: WithdrawalInput,
    modern = false,
  ): Promise<{ id: number }> {
    return new UserWithdrawalService(this.container).apply(uid, params, modern);
  }

  /** 我的提现记录 (M17) */
  async extractList(uid: number, requestKey = ""): Promise<unknown[]> {
    if (requestKey && !/^[A-Za-z0-9_-]{16,96}$/.test(requestKey)) throw new ValidateException("请求标识格式错误");
    const c = this.container;
    const rows = await c.db
      .select()
      .from(userExtract)
      .where(and(eq(userExtract.uid, uid), requestKey ? eq(userExtract.requestKey, requestKey) : undefined))
      .orderBy(sql`${userExtract.addTime} DESC`)
      .limit(50);
    return rows.map(({ requestKey: _key, requestHash: _hash, ...row }) => row);
  }

  /** 绑定推广关系 (user/spread, 永久绑定并写入历史审计) */
  async bindSpread(uid: number, spreadUid: number): Promise<void> {
    if (!spreadUid) return;
    await this.bindSpreadRelation(uid, spreadUid);
    await evaluateAgentLevelsAfterRegistration(this.container,uid);
  }

  /** SQL-only relationship mutation. A caller using a transaction-bound
   * container must evaluate agent levels with its root container after the
   * outer COMMIT; that evaluator requires a standalone transaction. */
  async bindSpreadRelation(uid: number, spreadUid: number): Promise<void> {
    if (!spreadUid) return;
    if (!Number.isSafeInteger(uid) || uid <= 0 || !Number.isSafeInteger(spreadUid) || spreadUid <= 0) {
      throw new ValidateException("推广关系参数错误");
    }
    if (spreadUid === uid) throw new ValidateException("不能绑定自己为推广人");

    await withTx(this.container, async (tx) => {
      // Relationship mutations are rare. A single transaction-scoped namespace
      // makes cycle checks deterministic while row locks protect direct writes.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(505602, 0)`);
      const pair = await tx
        .select()
        .from(userTable)
        .where(inArray(userTable.uid, [uid, spreadUid]))
        .orderBy(asc(userTable.uid))
        .for("update");
      const current = pair.find((row) => row.uid === uid);
      const parent = pair.find((row) => row.uid === spreadUid);
      if (!current || current.isDel !== 0) throw new NotFoundException("用户不存在");
      if (current.status !== 1) throw new ValidateException("当前用户已被禁用");
      if (!parent || parent.isDel !== 0 || parent.status !== 1) {
        throw new ValidateException("推广人不存在或已被禁用");
      }
      // 已有推广人则不覆盖 (对应 PHP: 永久绑定)
      if (current.spreadUid) return;

      const visited = new Set<number>();
      let cursor = spreadUid;
      for (let depth = 0; cursor !== 0; depth += 1) {
        if (cursor === uid) throw new ValidateException("推广关系不能形成循环");
        if (visited.has(cursor)) throw new ValidateException("现有推广关系包含循环");
        if (depth >= 100) throw new ValidateException("推广关系层级过深");
        visited.add(cursor);
        const rows = await tx
          .select({ uid: userTable.uid, spreadUid: userTable.spreadUid })
          .from(userTable)
          .where(eq(userTable.uid, cursor))
          .for("update")
          .limit(1);
        if (!rows[0]) break;
        cursor = rows[0].spreadUid;
      }

      const now = Math.floor(Date.now() / 1000);
      await tx
        .update(userTable)
        .set({ spreadUid, spreadTime: now })
        .where(and(eq(userTable.uid, uid), eq(userTable.spreadUid, 0)));
      await tx
        .update(userTable)
        .set({ spreadCount: sql`${userTable.spreadCount} + 1` })
        .where(eq(userTable.uid, spreadUid));
      await tx.insert(userSpread).values({
        storeId: 0,
        uid,
        staffId: 0,
        spreadUid,
        spreadTime: now,
        adminId: 0,
      });
      const existingFriend = await tx
        .select({ id: userFriends.id })
        .from(userFriends)
        .where(and(eq(userFriends.uid, uid), eq(userFriends.friendsUid, spreadUid)))
        .limit(1);
      if (!existingFriend[0]) {
        await tx.insert(userFriends).values({ uid, friendsUid: spreadUid, addTime: now });
      }
      await grantReferralLotteryChance(tx, spreadUid, now);
    });
  }

  // ═══════════════════════════════════════════════════════════
  // 充值
  // ═══════════════════════════════════════════════════════════

  /** PHP type=1: transfer withdrawable commission into account balance. */
  async brokerageToBalance(uid: number, price: number): Promise<BrokerageToBalanceResult> {
    let amountCents: number;
    try {
      amountCents = decimalToCents(price);
    } catch {
      throw new ValidateException("转入金额格式错误");
    }
    const enabled = this.seqEnv
      ? await new SystemConfigService(this.container, this.seqEnv).get("user_extract_balance_status")
      : "1";
    if (enabled && enabled !== "1") throw new ValidateException("佣金转余额已关闭");
    const orderId = await this.createRechargeOrderId("wx");
    return applyBrokerageToBalance(this.container, { uid, amountCents, orderId });
  }

  /** 创建充值订单 (recharge/recharge) */
  async recharge(
    uid: number,
    price: number,
    channel: string,
    rechargeId = 0,
  ): Promise<{ orderId: string; order_id: string; price: string }> {
    const c = this.container;
    let priceCents: number;
    try {
      priceCents = decimalToCents(price);
    } catch {
      throw new ValidateException("充值金额格式错误");
    }
    if (rechargeId !== 0 && (!Number.isSafeInteger(rechargeId) || rechargeId <= 0)) throw new ValidateException("充值套餐参数错误");
    const normalizedChannel = channel.trim().toLowerCase() === "h5"
      ? "weixinh5"
      : channel.trim().toLowerCase();
    if (!["weixin", "weixinh5", "routine"].includes(normalizedChannel)) {
      throw new ValidateException("充值方式不支持");
    }
    const user = await c.userDao.findForAuth(uid);
    if (!user) throw new NotFoundException("用户不存在");
    const minRechargeValue = this.seqEnv
      ? await new SystemConfigService(c, this.seqEnv).get("store_user_min_recharge")
      : "";
    // PHP install seed and validator both define 0.01 as the minimum.
    let minRechargeCents = 1;
    if (minRechargeValue) {
      try {
        minRechargeCents = decimalToCents(minRechargeValue);
      } catch {
        minRechargeCents = 1;
      }
    }
    const validateAmount = () => {
      if (priceCents <= 0) throw new ValidateException("充值金额必须大于 0");
      if (priceCents > 10_000_000) throw new ValidateException("单次充值金额不能超过 100000 元");
      if (priceCents < minRechargeCents) throw new ValidateException(`充值金额不能低于 ${centsToDecimal(minRechargeCents)} 元`);
    };
    if (rechargeId === 0) validateAmount();

    // 雪花订单号 (cz 前缀, 对应 PHP getNewOrderId('cz'))
    const orderId = await this.createRechargeOrderId("cz");

    const values = (givePriceCents: number) => ({
      uid,
      orderId,
      price: centsToDecimal(priceCents),
      givePrice: centsToDecimal(givePriceCents),
      rechargeType: normalizedChannel,
      channelType: user.userType,
      paid: 0,
      addTime: Math.floor(Date.now() / 1000),
    });
    const insertRecharge = async (tx: DbClient, gift: number) => {
      const [created] = await tx.insert(userRecharge).values(values(gift)).returning({ id: userRecharge.id });
      if (!created) throw new Error("充值订单创建失败");
      await assertRechargeIdentity(tx,created.id,orderId);
    };
    if (rechargeId) {
      // Provider/sequence/config I/O has completed before taking the quota
      // fence. Concurrent edits/hides/deletes serialize with this snapshot.
      await withTx(c, async tx => {
        await rechargeQuotaDeadlines(tx);
        await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(${RECHARGE_QUOTA_LOCK_NAMESPACE},${RECHARGE_QUOTA_LOCK_KEY})`);
        const gid = await rechargeQuotaGroup(tx);
        const [row] = await tx.select({ id: systemGroupData.id, value: systemGroupData.value }).from(systemGroupData)
          .where(and(eq(systemGroupData.id, rechargeId), eq(systemGroupData.gid, gid), eq(systemGroupData.status, 1))).limit(1);
        const quota = row ? parseRechargeQuota(row.id, row.value) : null;
        if (!quota) throw new ValidateException("您选择的充值方式已下架");
        priceCents = decimalToCents(quota.price);
        const givePriceCents = decimalToCents(quota.give_money);
        validateAmount();
        await insertRecharge(tx,givePriceCents);
      });
    } else await withTx(c, tx => insertRecharge(tx,0));
    return {
      orderId,
      order_id: orderId,
      price: centsToDecimal(priceCents),
    };
  }

  private async createRechargeOrderId(prefix: "cz" | "wx"): Promise<string> {
    const seqId = this.seqEnv?.SEQUENCE
      ? this.seqEnv.SEQUENCE.idFromName("seq")
      : null;
    let orderId = `${prefix}${Date.now()}${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
    if (seqId) {
      const stub = this.seqEnv!.SEQUENCE.get(seqId);
      const resp = await stub.fetch(`https://internal/next-order-id?prefix=${prefix}`);
      orderId = (await resp.text()).trim();
    }
    if (!(prefix === "cz" ? /^cz[A-Za-z0-9_-]{1,30}$/ : /^wx[A-Za-z0-9_-]{1,30}$/).test(orderId)) {
      throw new Error("充值订单号生成失败");
    }
    return orderId;
  }

  /** PHP-compatible recharge landing-page payload. */
  async rechargeIndex(): Promise<RechargeIndexData> {
    const [quotas, config] = await Promise.all([
      this.rechargeQuotas(),
      this.seqEnv
        ? new SystemConfigService(this.container, this.seqEnv).getMany([
            "recharge_attention",
            "user_extract_balance_status",
          ])
        : Promise.resolve({} as Record<string, string>),
    ]);
    const extractStatus = Number.parseInt(config.user_extract_balance_status ?? "1", 10);
    return {
      recharge_quota: quotas,
      recharge_attention: (config.recharge_attention ?? "").split(/\r?\n/),
      user_extract_balance_status: Number.isFinite(extractStatus) ? extractStatus : 1,
    };
  }

  private async rechargeQuotas(): Promise<RechargeQuota[]> {
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await rechargeQuotaDeadlines(tx);
      const gid = await rechargeQuotaGroup(tx, true);
      // A shop without configured packages still offers custom cash amounts.
      if (gid === null) return [];
      const rows = await tx
        .select({ id: systemGroupData.id, value: systemGroupData.value })
        .from(systemGroupData)
        .where(and(
          eq(systemGroupData.gid, gid),
          eq(systemGroupData.status, 1),
        ))
        .orderBy(desc(systemGroupData.sort), desc(systemGroupData.id)).limit(MAX_RECHARGE_QUOTAS + 1);
      if (rows.length > MAX_RECHARGE_QUOTAS) throw new ValidateException('充值档位配置超过20条，请联系管理员');
      return rows
        .map((row) => parseRechargeQuota(row.id, row.value))
        .filter((quota): quota is RechargeQuota => quota !== null);
    });
  }

  // ═══════════════════════════════════════════════════════════
  // 发票
  // ═══════════════════════════════════════════════════════════

  /** 发票列表 (invoice): PHP filters and ordering; passing params enables v2 pagination. */
  async invoiceList(
    uid: number,
    params?: InvoiceListQuery,
  ): Promise<UserInvoiceRow[]> {
    const page = positiveInteger(params?.page, 1, 1_000_000);
    const limit = positiveInteger(params?.limit, 10, 100);
    const conditions = [eq(userInvoice.uid, uid), eq(userInvoice.isDel, 0)];
    const headerType = Number(params?.headerType);
    const type = Number(params?.type);
    if (headerType === 1 || headerType === 2) conditions.push(eq(userInvoice.headerType, headerType));
    if (type === 1 || type === 2) conditions.push(eq(userInvoice.type, type));
    let query = this.container.db
      .select()
      .from(userInvoice)
      .where(and(...conditions))
      .orderBy(desc(userInvoice.isDefault), desc(userInvoice.id))
      .$dynamic();
    if (params) query = query.limit(limit).offset((page - 1) * limit);
    const rows = await query;
    return rows;
  }

  async invoiceListLegacy(
    uid: number,
    params: InvoiceListQuery = {},
  ): Promise<LegacyUserInvoice[]> {
    return (await this.invoiceList(uid, params)).map(legacyUserInvoice);
  }

  /** A user may only read their own active invoice; PHP v2 omitted this ownership check. */
  async invoiceDetail(uid: number, id: number): Promise<UserInvoiceRow | null> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new ValidateException("参数错误!");
    const rows = await this.container.db
      .select()
      .from(userInvoice)
      .where(and(eq(userInvoice.id, id), eq(userInvoice.uid, uid), eq(userInvoice.isDel, 0)))
      .limit(1);
    return rows[0] ?? null;
  }

  async invoiceDetailLegacy(uid: number, id: number): Promise<LegacyUserInvoice | null> {
    const row = await this.invoiceDetail(uid, id);
    return row ? legacyUserInvoice(row) : null;
  }

  /** 保存发票 (invoice/save, 含新增/编辑) */
  async invoiceSave(
    uid: number,
    params: {
      id?: number;
      headerType: number;
      type: number;
      name: string;
      dutyNumber: string;
      drawerPhone: string;
      email?: string;
      tell?: string;
      address?: string;
      bank?: string;
      cardNumber?: string;
      isDefault?: number;
    },
    policy?: InvoiceTitleMutationPolicy,
  ): Promise<{ id: number; created: boolean }> {
    const invoiceId = Number(params.id ?? 0);
    if (!Number.isSafeInteger(invoiceId) || invoiceId < 0) throw new ValidateException("参数错误!");
    const drawerPhone = params.drawerPhone.trim();
    const name = params.name.trim();
    let headerType = Number(params.headerType);
    const invoiceType = Number(params.type) === 2 ? 2 : 1;
    let dutyNumber = params.dutyNumber.trim().toUpperCase();
    let tell = params.tell?.trim() ?? "";
    let address = params.address?.trim() ?? "";
    let bank = params.bank?.trim() ?? "";
    let cardNumber = params.cardNumber?.trim() ?? "";
    if (!drawerPhone) throw new ValidateException("请填写开票手机号");
    if (!/^1[3-9]\d{9}$/.test(drawerPhone)) throw new ValidateException("手机号码格式不正确");
    if (!name) throw new ValidateException("请填写发票抬头（开具发票企业名称）");
    if (headerType !== 1 && headerType !== 2) headerType = dutyNumber ? 2 : 1;
    if (headerType === 1 && !/^[^\x00-\x7F]{2,60}$/u.test(name)) {
      throw new ValidateException("请填写正确的发票抬头（开具发票企业名称）");
    }
    if (headerType === 2 && !/^[0-9A-Za-z&()（）\p{L}\p{N}]{2,100}$/u.test(name)) {
      throw new ValidateException("请填写正确的发票抬头（开具发票企业名称）");
    }
    if (headerType === 2 && !dutyNumber) throw new ValidateException("请填写发票税号");
    if (headerType === 2 && !/^(?:[A-Z0-9]{15}|[A-Z0-9]{17}|[A-Z0-9]{18}|[A-Z0-9]{20})$/.test(dutyNumber)) {
      throw new ValidateException("请填写正确的发票税号");
    }
    if (headerType === 1) {
      dutyNumber = "";
      tell = "";
      address = "";
      bank = "";
      cardNumber = "";
    }

    return withTx(this.container, async (tx) => {
      await policy?.prepare?.(tx);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${USER_INVOICE_LOCK_NAMESPACE}, ${uid})`);
      const duplicate = await tx
        .select({ id: userInvoice.id })
        .from(userInvoice)
        .where(and(
          eq(userInvoice.uid, uid),
          eq(userInvoice.name, name),
          eq(userInvoice.drawerPhone, drawerPhone),
          eq(userInvoice.isDel, 0),
        ))
        .limit(1);
      if (duplicate[0] && duplicate[0].id !== invoiceId) {
        throw new ValidateException("该发票已经存在");
      }
      const values = {
        headerType,
        type: invoiceType,
        name,
        dutyNumber,
        drawerPhone,
        email: params.email?.trim() ?? "",
        tell,
        address,
        bank,
        cardNumber,
        isDefault: Number(params.isDefault) === 1 ? 1 : 0,
      } as const;
      let id: number;
      let created = false;
      if (invoiceId) {
        const rows = await tx
          .select({ id: userInvoice.id })
          .from(userInvoice)
          .where(and(eq(userInvoice.id, invoiceId), eq(userInvoice.uid, uid), eq(userInvoice.isDel, 0)))
          .limit(1)
          .for("update");
        if (!rows[0]) throw new NotFoundException("发票不存在");
        id = rows[0].id;
        await policy?.check(tx, id);
        await tx.update(userInvoice).set(values).where(eq(userInvoice.id, id));
      } else {
        await policy?.check(tx, 0);
        const rows = await tx
          .insert(userInvoice)
          .values({ ...values, uid, addTime: Math.floor(Date.now() / 1000) })
          .returning({ id: userInvoice.id });
        id = rows[0]!.id;
        created = true;
      }
      if (values.isDefault) {
        await tx
          .update(userInvoice)
          .set({ isDefault: 0 })
          .where(and(
            eq(userInvoice.uid, uid),
            eq(userInvoice.headerType, values.headerType),
            eq(userInvoice.type, values.type),
            eq(userInvoice.isDel, 0),
          ));
        await tx.update(userInvoice).set({ isDefault: 1 }).where(eq(userInvoice.id, id));
      }
      return { id, created };
    });
  }

  /** 删除发票 (invoice/del/:id) */
  async invoiceDel(uid: number, id: number, policy?: InvoiceTitleMutationPolicy): Promise<void> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new ValidateException("参数错误!");
    await withTx(this.container, async (tx) => {
      await policy?.prepare?.(tx);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${USER_INVOICE_LOCK_NAMESPACE}, ${uid})`);
      await tx.select({ id: userInvoice.id }).from(userInvoice)
        .where(and(eq(userInvoice.id, id), eq(userInvoice.uid, uid), eq(userInvoice.isDel, 0))).limit(1).for('update');
      await policy?.check(tx, id);
      await tx
        .update(userInvoice)
        .set({ isDel: 1, isDefault: 0 })
        .where(and(eq(userInvoice.id, id), eq(userInvoice.uid, uid), eq(userInvoice.isDel, 0)));
    });
  }

  /** 设置默认发票 (invoice/set_default/:id) */
  async setDefault(uid: number, id: number, policy?: InvoiceTitleMutationPolicy): Promise<void> {
    if (!Number.isSafeInteger(id) || id <= 0) throw new ValidateException("参数错误!");
    await withTx(this.container, async (tx) => {
      await policy?.prepare?.(tx);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${USER_INVOICE_LOCK_NAMESPACE}, ${uid})`);
      const rows = await tx
        .select({ id: userInvoice.id, headerType: userInvoice.headerType, type: userInvoice.type })
        .from(userInvoice)
        .where(and(eq(userInvoice.id, id), eq(userInvoice.uid, uid), eq(userInvoice.isDel, 0)))
        .limit(1)
        .for("update");
      const invoice = rows[0];
      if (!invoice) throw new NotFoundException("发票不存在");
      await policy?.check(tx, id);
      await tx
        .update(userInvoice)
        .set({ isDefault: 0 })
        .where(and(
          eq(userInvoice.uid, uid),
          eq(userInvoice.headerType, invoice.headerType),
          eq(userInvoice.type, invoice.type),
          eq(userInvoice.isDel, 0),
        ));
      await tx.update(userInvoice).set({ isDefault: 1 }).where(eq(userInvoice.id, id));
    });
  }

  /** 获取默认发票 (invoice/get_default/:type) */
  async getDefault(uid: number, type: number): Promise<UserInvoiceRow | null> {
    const safeType = type === 2 ? 2 : 1;
    const rows = await this.container.db
      .select()
      .from(userInvoice)
      .where(and(
        eq(userInvoice.uid, uid),
        eq(userInvoice.type, safeType),
        eq(userInvoice.isDefault, 1),
        eq(userInvoice.isDel, 0),
      ))
      .orderBy(desc(userInvoice.id))
      .limit(1);
    return rows[0] ?? null;
  }

  async getDefaultLegacy(uid: number, type: number): Promise<LegacyUserInvoice | null> {
    const row = await this.getDefault(uid, type);
    return row ? legacyUserInvoice(row) : null;
  }
}
