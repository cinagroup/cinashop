import { desc, eq, sql } from "drizzle-orm";
import { withTx, type Container, type DbClient } from "@/lib/di";
import { agreement } from "@/models/schema/content";
import { memberRight } from "@/models/schema/member";
import { memberShip } from "@/models/schema/paid_membership";
import { ValidateException } from "@/utils/errors";
import type { MembershipDefinitionPage } from "./AdminLegacyPaidMembershipDefinitionInput";

const MAX_RIGHT_ROWS = 100;
const MAX_DEFINITION_RESPONSE_BYTES = 1024 * 1024;
const SELECT_LIMIT = 100;

const planColumns = {
  id: memberShip.id, type: memberShip.type, title: memberShip.title, vip_day: memberShip.vipDay,
  price: memberShip.price, pre_price: memberShip.prePrice, is_label: memberShip.isLabel,
  sort: memberShip.sort, is_del: memberShip.isDel, add_time: memberShip.addTime,
};
const rightColumns = {
  id: memberRight.id, right_type: memberRight.rightType, title: memberRight.title,
  show_title: memberRight.showTitle, image: memberRight.image, explain: memberRight.explain,
  content: memberRight.content, number: memberRight.number, sort: memberRight.sort,
  status: memberRight.status, add_time: memberRight.addTime,
};
const agreementColumns = {
  id: agreement.id, type: agreement.type, title: agreement.title, content: agreement.content,
  sort: agreement.sort, status: agreement.status, addTime: agreement.addTime,
};

function assertSize(bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > MAX_DEFINITION_RESPONSE_BYTES) {
    throw new ValidateException("会员定义数据超过读取范围");
  }
}

/** Exact data envelope including JSON escaping, not a clipped text DTO.
 * The prior SQL size check bounds text before it crosses the DB boundary. */
function checkedResult<T>(data: T): T {
  assertSize(new TextEncoder().encode(JSON.stringify({ status: 200, msg: "ok", data })).byteLength);
  return data;
}

/** Definition-only compatibility; this reader has no actor, writes, author
 * expansion, member/customer inventory, purchase or provider service. */
export class AdminLegacyPaidMembershipDefinitionService {
  constructor(private readonly container: Container) {}

  private read<T>(run: (tx: DbClient) => Promise<T>): Promise<T> {
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      return run(tx);
    });
  }

  plans(input: MembershipDefinitionPage) {
    if (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100
      || !Number.isSafeInteger(input.offset) || input.offset < 0 || input.offset > 10_000
      || input.offset % input.limit !== 0 || typeof input.includeDeleted !== "boolean") {
      throw new ValidateException("会员套餐分页参数错误");
    }
    const where = input.includeDeleted ? undefined : eq(memberShip.isDel, 0);
    return this.read(async tx => {
      const [total] = await tx.select({ count: sql<number>`count(*)::int` }).from(memberShip).where(where);
      const list = await tx.select(planColumns).from(memberShip).where(where)
        .orderBy(desc(memberShip.sort), memberShip.id).limit(input.limit).offset(input.offset);
      return { list, count: total?.count ?? 0 };
    });
  }

  planSelect() {
    // Existing canonical selector deliberately returns at most 100 active
    // definitions; it is not a claim of a complete unbounded directory.
    return this.read(tx => tx.select({ id: memberShip.id, title: memberShip.title, type: memberShip.type })
      .from(memberShip).where(eq(memberShip.isDel, 0))
      .orderBy(desc(memberShip.sort), memberShip.id).limit(SELECT_LIMIT));
  }

  rights() {
    return this.read(async tx => {
      // Only bounded integer lengths cross the first database boundary. The
      // original non-author list includes disabled rows and nullable content
      // represented as an empty string. Never omit a large or disabled row.
      const metadata = await tx.select({ bytes: sql<number>`
        octet_length(${memberRight.rightType}) + octet_length(${memberRight.title}) +
        octet_length(${memberRight.showTitle}) + octet_length(${memberRight.image}) +
        octet_length(${memberRight.explain}) + COALESCE(octet_length(${memberRight.content}),0)` })
        .from(memberRight).orderBy(desc(memberRight.sort), memberRight.id).limit(MAX_RIGHT_ROWS + 1);
      if (metadata.length > MAX_RIGHT_ROWS) throw new ValidateException("会员权益数量超过读取范围");
      assertSize(metadata.reduce((total, row) => total + row.bytes, 0));
      const rows = await tx.select(rightColumns).from(memberRight)
        .orderBy(desc(memberRight.sort), memberRight.id).limit(MAX_RIGHT_ROWS + 1);
      if (rows.length !== metadata.length) throw new ValidateException("会员权益定义读取不完整");
      const list = rows.map(row => ({ ...row, content: row.content ?? "" }));
      return checkedResult({ list, count: list.length });
    });
  }

  membershipAgreement() {
    return this.read(async tx => {
      const [metadata] = await tx.select({ id: agreement.id, bytes: sql<number>`
        octet_length(${agreement.title}) + COALESCE(octet_length(${agreement.content}),0)` })
        .from(agreement).where(eq(agreement.type, 1)).orderBy(desc(agreement.id)).limit(1);
      if (!metadata) return null;
      assertSize(metadata.bytes);
      const [row] = await tx.select(agreementColumns).from(agreement)
        .where(eq(agreement.type, 1)).orderBy(desc(agreement.id)).limit(1);
      if (!row || row.id !== metadata.id) throw new ValidateException("会员协议定义读取不完整");
      return checkedResult(row);
    });
  }
}
