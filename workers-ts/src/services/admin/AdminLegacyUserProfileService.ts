import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemLog, user } from '@/models/schema';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { profileText } from '@/services/user/UserProfileInput';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { existingDirectoryUser } from './AdminLegacyUserReadService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permission = 'user.manage';
const conflict = () => new HttpApiException('用户资料已变化，请重新读取', 409, 409);
function target(raw: string | undefined) {
  if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > 2_147_483_647) throw new ValidateException('用户编号无效');
  return Number(raw);
}
function platform(actor: AdminAuthorityLiveActor) {
  if (actor.divisionId !== 0) throw new AuthException('仅限平台管理员', ApiErrorCode.ERR_AUTH);
}
export function editablePlatformUser(uid: number) {
  return and(eq(user.uid, uid), existingDirectoryUser(), eq(user.status, 1),
    eq(user.divisionType, 0), eq(user.divisionStatus, 0), eq(user.divisionId, 0), eq(user.agentId, 0), eq(user.staffId, 0),
    eq(user.adminid, 0), eq(user.partnerId, 0));
}
function validName(value: string) {
  return Boolean(value) && value === value.trim() && [...value].length <= 16
    && !/[<>\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(value);
}
function parse(body: Record<string, unknown>, uid: number) {
  // putUserApi builds the path from data.uid, then sends the same object.
  // The URL remains authoritative even when the caller echoes this field.
  const echoed = Object.hasOwn(body, 'uid');
  if (echoed && body.uid !== uid && body.uid !== String(uid)) throw new ValidateException('用户编号与路径不一致');
  if (Object.keys(body).length !== (echoed ? 3 : 2) || !Object.hasOwn(body, 'version') || !Object.hasOwn(body, 'nickname')
    || typeof body.version !== 'string' || !/^[a-f0-9]{64}$/u.test(body.version)) throw new ValidateException('请提交昵称和资料版本');
  const nickname = profileText(body.nickname, 16, '昵称', false);
  if (!validName(nickname)) throw new ValidateException('昵称格式无效');
  return { version: body.version, nickname };
}

const fields = { uid: user.uid, nickname: user.nickname, revision: sql<string>`xmin::text` };
type Subject = { uid: number; nickname: string; revision: string };
// Compute the guard inside PostgreSQL. Other profile fields never leave the
// database, even if a trigger changes a different column during the update.
async function writeState(tx: DbClient, uid: number) {
  const [row] = await tx.select({ ...fields,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${user}) - 'nickname')::text,'UTF8')),'hex')`,
  }).from(user).where(editablePlatformUser(uid)).for('update', { noWait: true });
  return row;
}

export class AdminLegacyUserProfileService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly appKey: string) {}

  private version(row: Subject) {
    return createHmac('sha256', this.appKey).update('cinashop.admin-user-nickname.v1\0')
      .update(JSON.stringify([this.actor.id, row.uid, row.revision, row.nickname])).digest('hex');
  }

  edit(raw: string | undefined) {
    const uid = target(raw);
    return adminReadSnapshot(this.container, async ({ db }) => {
      platform(await loadAdminAuthorityReadActor(db, this.actor, permission));
      const [row] = await db.select(fields).from(user).where(editablePlatformUser(uid)).limit(1);
      if (!row) throw new NotFoundException('未找到可编辑的用户');
      // Do not echo contact-like legacy fallbacks into the editor. A blank
      // field always requires an explicit replacement and cannot clear a name.
      const contact = /[@＠]/u.test(row.nickname) || (row.nickname.match(/\p{Nd}/gu)?.length ?? 0) >= 7;
      const value = validName(row.nickname) && !contact ? row.nickname : '';
      const version = this.version(row);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: '修改用户昵称 #' + uid, method: 'PUT', action: 'user/user/' + uid,
        rules: [{ type: 'hidden', field: 'version', value: version },
          { type: 'input', field: 'nickname', title: '昵称', value, props: { maxlength: 16 },
            validate: [{ required: true, message: '请输入昵称' }] }] };
    }).catch(adminAuthorityWriteError);
  }

  update(raw: string | undefined, body: Record<string, unknown>) {
    const uid = target(raw), input = parse(body, uid);
    return withAdminAuthorityWriteTx(this.container, this.actor, permission, async (tx, live) => {
      platform(live);
      const before = await writeState(tx, uid);
      if (!before) throw new NotFoundException('未找到可编辑的用户');
      if (input.version !== this.version(before)) throw conflict();
      if (before.nickname !== input.nickname) {
        const updated = await tx.update(user).set({ nickname: input.nickname })
          .where(and(editablePlatformUser(uid), eq(user.nickname, before.nickname), sql`xmin::text = ${before.revision}`))
          .returning({ uid: user.uid });
        if (updated.length !== 1 || updated[0].uid !== uid) throw conflict();
        await this.audit(tx, uid);
        const after = await writeState(tx, uid);
        if (!after || after.nickname !== input.nickname || after.guard !== before.guard) throw conflict();
      }
      platform(await loadAdminAuthorityLiveActor(tx, this.actor, permission));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }

  private async audit(tx: DbClient, uid: number) {
    const entry = { adminId: this.actor.id, adminName: '', ip: '', storeId: 0, merchantId: 0,
      type: 'user_nickname', method: 'PUT', path: '/adminapi/user/user/:id',
      page: '用户管理', action: JSON.stringify({ target: await outRequestHash({ uid }) }), addTime: Math.floor(Date.now() / 1000) };
    const [saved] = await tx.insert(systemLog).values(entry).returning({ id: systemLog.id });
    if (!saved || saved.id < 1) throw Error('用户资料审计写入失败');
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    const [log] = await tx.select().from(systemLog).where(eq(systemLog.id, saved.id));
    if (!log || (Object.keys(entry) as (keyof typeof entry)[]).some(key => log[key] !== entry[key]))
      throw Error('用户资料审计回执不完整');
  }
}
