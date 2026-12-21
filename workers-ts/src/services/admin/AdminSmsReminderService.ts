import { createHmac } from 'node:crypto';
import { and, asc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import type { Env } from '@/env';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, systemConfigTab, systemLog, systemNotification } from '@/models/schema';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'sms_reminders.manage', type = 'sms_reminders', page = '平台短信提醒开关';
const action = 'serve/sms_config/save_basics';
const switches = {
  lower_order_switch: '订单和付费会员支付成功',
  deliver_goods_switch: '快递发货和平台配送',
  confirm_take_over_switch: '用户确认收货',
  admin_lower_order_switch: '管理员收到新订单',
  admin_pay_success_switch: '管理员收到付款提醒',
  admin_refund_switch: '管理员收到退款提醒',
  admin_confirm_take_over_switch: '管理员收到确认收货提醒',
  price_revision_switch: '订单改价',
  unpid_order_switch: '用户未付款提醒',
};
type Field = keyof typeof switches;
const fields = Object.keys(switches) as Field[];
// Only map marks actually consumed by the worker. Never use numeric tab 18,
// an SMS account, a verification template or the staff notification catalog.
const channels = new Map<string,Field>([
  ['order_pay_success','lower_order_switch'],
  ['order_postage_success','deliver_goods_switch'],
  ['order_deliver_success','deliver_goods_switch'],
  ['price_revision','price_revision_switch'],
]);
const marks = [...channels.keys()].sort();
const conflict = () => new HttpApiException('短信提醒来源不一致或已变更，请重新核对',409,409);
export const invalid = () => new ValidateException('请核对短信提醒参数');
function authorize(live: AdminAuthorityLiveActor) {
  if (live.divisionId || (live.level !== 0 && (live.legacyRuleIds.length ||
      ![grant,'notification.manage'].every(k => live.keys.has(k)))))
    throw new AuthException('无权管理平台短信提醒', ApiErrorCode.ERR_AUTH);
}
function bit(value: unknown) {
  if (value === '1' || value === 1) return 1;
  if (value === '0' || value === 0) return 0;
  throw invalid();
}
type Change = { field: Field; enabled: number };
export function changes(input: Record<string,unknown>): Change[] {
  const keys = Object.keys(input);
  if (!keys.length || keys.some(k => !Object.hasOwn(switches,k))) throw invalid();
  return fields.filter(k => Object.hasOwn(input,k)).map(field => ({field,enabled:bit(input[field])}));
}

async function snapshot(db: DbClient, actor: AdminAuthorityActor, key: string) {
  const tabs = await db.select({ ...getTableColumns(systemConfigTab), rev: sql<string>`xmin::text` })
    .from(systemConfigTab).where(and(eq(systemConfigTab.isStore,0),eq(systemConfigTab.engTitle,'short_letter_switch'))).limit(2);
  const tab = tabs[0];
  if (tabs.length > 1 || (tab && (tab.status !== 1 || tab.id <= 0 || tab.id === 18))) throw conflict();
  const legacy = await db.select({ ...getTableColumns(systemConfig), rev: sql<string>`xmin::text` })
    .from(systemConfig).where(and(eq(systemConfig.isStore,0),inArray(systemConfig.menuName,fields)))
    .orderBy(asc(systemConfig.id)).limit(fields.length + 1);
  if (new Set(legacy.map(r => r.menuName)).size !== legacy.length ||
      legacy.some(r => !tab || r.configTabId !== tab.id || r.status !== 1 || r.type !== 'radio' ||
        r.id < 1 || !/^(?:[01]|"[01]")$/u.test(r.value))) throw conflict();
  const catalog = await db.select({ ...getTableColumns(systemNotification), rev: sql<string>`xmin::text` })
    .from(systemNotification).where(inArray(systemNotification.mark,marks)).orderBy(asc(systemNotification.id)).limit(marks.length+1);
  if (new Set(catalog.map(r => r.mark)).size !== catalog.length ||
      catalog.some(r => r.type !== 1 || r.id < 1 || ![0,1,2].includes(r.isSms))) throw conflict();

  const rules = fields.flatMap(field => {
    const config = legacy.find(r => r.menuName === field);
    // Imported status 0 means that SMS is unavailable, 1 enabled and 2 off.
    const selected = catalog.filter(r => channels.get(r.mark) === field && r.isSms !== 0);
    const values = new Set(selected.map(r => Number(r.isSms === 1)));
    if (config) values.add(bit(JSON.parse(config.value)));
    if (!values.size) return [];
    return [{ field, title: switches[field], type: 'radio', value: values.size === 1 ? [...values][0] : null,
      legacy: !!config, marks: selected.map(r => r.mark), can_enable: selected.every(r => !['', '0'].includes(r.smsId.trim())) }];
  });
  if (!rules.length) throw new NotFoundException('未安装可管理的短信提醒开关');
  const revision = createHmac('sha256', key).update(JSON.stringify([type,actor.id,actor.authVersion,actor.expiresAt,
    tabs,legacy,catalog])).digest('hex');
  return { tabs, legacy, catalog, rules, revision };
}

export function reminderForm(container: Container, actor: AdminAuthorityActor, env: Env, tabId?: number) {
  return adminReadSnapshot(container,async ({db}) => {
    authorize(await loadAdminAuthorityReadActor(db,actor,grant));
    const {tabs,rules,revision} = await snapshot(db,actor,env.APP_KEY);
    if (tabId !== undefined && tabs[0]?.id !== tabId) throw invalid();
    await assertAdminLegacyProductReadDeadline(db,actor);
    return { title:page, method:'POST', action, tab_id:tabs[0]?.id ?? null, rules, revision };
  }).catch(adminAuthorityWriteError);
}

export async function saveReminders(container: Container, actor: AdminAuthorityActor, env: Env,
  revision: string, requestId: string, edits: Change[]) {
  const path = '/' + action + '/request/' + requestId;
  const digest = createHmac('sha256',env.APP_KEY).update(JSON.stringify([type,actor.id,actor.authVersion,
    actor.expiresAt,revision,requestId,edits])).digest('hex');
  const result = await withAdminAuthorityWriteTx(container,actor,grant,async (db,live) => {
    authorize(live);
    for (const mark of marks) await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'system-notification:'+mark}))`);
    await db.execute(sql`LOCK TABLE ONLY public.system_config_tab IN SHARE MODE NOWAIT`);
    await db.execute(sql`LOCK TABLE ONLY public.system_config, ONLY public.system_notification IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
    const logs = async () => db.select().from(systemLog).where(and(eq(systemLog.type,type),eq(systemLog.path,path))).limit(2);
    const prior = await logs();
    if (prior.length) {
      const log = prior[0], match = /^v1:([0-9a-f]{64}):([0-9a-f]{64})$/u.exec(log.action);
      if (prior.length !== 1 || !match || match[1] !== digest || log.adminId !== actor.id || log.page !== page ||
          log.storeId || log.merchantId || log.method !== 'POST') throw conflict();
      await assertAdminLegacyProductReadDeadline(db,actor);
      return { revision:match[2], replayed:true };
    }
    const before = await snapshot(db,actor,env.APP_KEY);
    if (before.revision !== revision) throw conflict();
    // Build the complete expected catalog before any write. Bound row versions
    // on untouched lines also catch a trigger rewriting a neighboring template.
    const wanted = structuredClone({tabs:before.tabs,legacy:before.legacy,catalog:before.catalog});
    const touchedConfig = new Set<number>(), touchedCatalog = new Set<number>();
    for (const {field,enabled} of edits) {
      const rule = before.rules.find(r => r.field === field);
      if (!rule || rule.value === enabled || (enabled && !rule.can_enable)) throw invalid();
      for (const r of wanted.legacy) {
        if (r.menuName !== field || bit(JSON.parse(r.value)) === enabled) continue;
        r.value = r.value.startsWith('"') ? JSON.stringify(String(enabled)) : String(enabled);
        touchedConfig.add(r.id);
      }
      for (const r of wanted.catalog) {
        if (!rule.marks.includes(r.mark) || Number(r.isSms === 1) === enabled) continue;
        r.isSms = enabled ? 1 : 2;
        touchedCatalog.add(r.id);
      }
    }
    for (const r of wanted.legacy) if (touchedConfig.has(r.id)) {
      const [saved] = await db.update(systemConfig).set({value:r.value}).where(eq(systemConfig.id,r.id))
        .returning({rev:sql<string>`xmin::text`});
      if (!saved) throw conflict();
      r.rev = saved.rev;
    }
    for (const r of wanted.catalog) if (touchedCatalog.has(r.id)) {
      const [saved] = await db.update(systemNotification).set({isSms:r.isSms}).where(eq(systemNotification.id,r.id))
        .returning({rev:sql<string>`xmin::text`});
      if (!saved) throw conflict();
      r.rev = saved.rev;
    }
    const verify = async () => {
      const {tabs,legacy,catalog,revision} = await snapshot(db,actor,env.APP_KEY);
      if (JSON.stringify(wanted) !== JSON.stringify({tabs,legacy,catalog})) throw conflict();
      return revision;
    };
    const saved = await verify();
    await recordLegacyMutation(db,{adminId:actor.id,path,method:'POST',type,page,action:`v1:${digest}:${saved}`});
    if ((await logs()).length !== 1 || (await verify()) !== saved) throw conflict();
    authorize(await loadAdminAuthorityLiveActor(db,actor,grant));
    await assertAdminLegacyProductReadDeadline(db,actor);
    return { revision:saved,replayed:false };
  });
  const invalidated = await Promise.allSettled(edits.map(({field}) => Promise.resolve().then(() => env.CONFIG_KV.delete('cfg_'+field))));
  return { ...result, committed:true, request_id:requestId,
    cache_status:invalidated.every(x => x.status === 'fulfilled') ? 'cleared' : 'pending' };
}
