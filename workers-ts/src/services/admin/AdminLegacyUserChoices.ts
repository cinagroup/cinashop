import { createHmac } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { systemConfig, user } from '@/models/schema';
import { outRequestHash } from '@/services/out/OutIdempotency';
import { profileObject, profileText } from '@/services/user/UserProfileInput';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor, withAdminAuthorityWriteTx,
  type AdminAuthorityActor, type AdminAuthorityLiveActor } from './AdminAuthorityWriteService';
import { recordLegacyMutation } from './AdminLegacyMutationLog';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { editablePlatformUser } from './AdminLegacyUserProfileService';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const grant = 'user_profile_choices.manage';
const invalid = () => new ValidateException('用户补充资料选项无效');
const conflict = () => new HttpApiException('用户资料或模板已变化，请重新读取', 409, 409);
function target(raw: string | undefined) {
  if (!raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > 2147483647) throw invalid();
  return Number(raw);
}
function allowed(live: AdminAuthorityLiveActor) {
  if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'user.manage')))
    throw new AuthException('无权管理用户补充资料', ApiErrorCode.ERR_AUTH);
}

function array(raw: string | null | undefined, cap: number) {
  if (!raw) return [];
  const value = parseLevelActivationJson(raw);
  if (!Array.isArray(value) || value.length > cap) throw invalid();
  return value.map(profileObject);
}
function flag(raw: unknown) {
  if (raw === 0 || raw === false || raw === '0' || raw === undefined) return false;
  if (raw === 1 || raw === true || raw === '1') return true;
  throw invalid();
}
function plain(value: string) {
  return /^[\p{Script=Han}a-zA-Z][\p{Script=Han}a-zA-Z0-9 _·-]{0,31}$/u.test(value) && value === value.trim()
    && !/(?:\d{5}|电话|证件|账号|地址|身份证|银行卡|联系|密码|手机|邮箱|微信|性别|生日|姓名|密钥|secret|token|password)/iu.test(value);
}

type Choice = { field: string; info: string; options: string[]; value: string; position: number };
function choices(template: string | undefined, activation: string | undefined, history: Record<string, unknown>[]) {
  const reserved = new Set(array(activation, 64).map(row => profileText(row.info, 80, '等级资料名称', false)));
  const fields: Choice[] = [], names = new Set<string>(), mapped = new Set<string>();
  const columns: Record<string, string> = { real_name: 'text', sex: 'radio', birthday: 'date', card_id: 'id', address: 'address', mark: 'text' };
  for (const [index, row] of array(template, 64).entries()) {
    const info = profileText(row.info, 80, '资料名称', false), format = profileText(row.format, 16, '资料格式', false);
    const param = row.param === undefined ? '' : profileText(row.param, 32, '资料映射');
    if (names.has(info) || !['text', 'num', 'date', 'radio', 'id', 'mail', 'phone', 'address'].includes(format)
      || (param && (mapped.has(param) || columns[param] !== format))) throw invalid();
    names.add(info);
    if (param) mapped.add(param);
    const required = flag(row.required), use = flag(row.use), shown = flag(row.user_show);
    const raw = row.singlearr ?? [];
    if (!Array.isArray(raw) || raw.length > 32 || (format === 'radio' ? raw.length < 2 : raw.length !== 0)) throw invalid();
    const options = raw.map(option => profileText(option, 80, '选项', false));
    if (new Set(options).size !== options.length || (param === 'sex' && JSON.stringify(options) !== '["男","女","保密"]')) throw invalid();
    if (row.tip !== undefined) profileText(row.tip, 160, '提示');
    if (row.label !== undefined) profileText(row.label, 80, '标签');
    if (row.sort !== undefined && (typeof row.sort !== 'number' || !Number.isInteger(row.sort) || row.sort < 0 || row.sort > 2147483647)) throw invalid();
    if (format !== 'radio' || param || required || !use || !shown || reserved.has(info) || !plain(info) || !options.every(plain)) continue;
    const matches = history.filter(item => item.info === info);
    if (matches.length > 1) throw invalid();
    const old = matches[0];
    if (old && ((old.param !== undefined && old.param !== '') || (old.format !== undefined && old.format !== 'radio')
      || (old.singlearr !== undefined && JSON.stringify(old.singlearr) !== JSON.stringify(options))
      || (old.user_show !== undefined && !flag(old.user_show)) || (old.use !== undefined && !flag(old.use)))) throw invalid();
    const value = old?.value ?? '';
    if ((typeof value !== 'string' && typeof value !== 'number') ||
      (value !== '' && (!/^(0|[1-9][0-9]?)$/u.test(String(value)) || Number(value) >= options.length))) throw invalid();
    fields.push({ info, options, field: 'choice_' + index, position: old ? history.indexOf(old) : -1, value: String(value) });
  }
  if (!fields.length) throw new NotFoundException('没有可编辑的用户补充选项');
  return fields;
}

async function state(db: DbClient, uid: number, lock: boolean) {
  const query = db.select({ raw: user.extendInfo, revision: sql<string>`xmin::text`,
    guard: sql<string>`encode(sha256(convert_to((to_jsonb(${user}) - 'extend_info')::text,'UTF8')),'hex')`,
  }).from(user).where(editablePlatformUser(uid));
  const [account] = await (lock ? query.for('update', { noWait: true }) : query);
  if (!account) throw new NotFoundException('未找到可编辑的用户');
  if (account.raw && new TextEncoder().encode(account.raw).length > 32768) throw invalid();
  const config = db.select({ id: systemConfig.id, key: systemConfig.menuName, sort: systemConfig.sort,
    value: systemConfig.value }).from(systemConfig).where(and(eq(systemConfig.isStore, 0),
    inArray(systemConfig.menuName, ['user_extend_info', 'level_extend_info']))).orderBy(asc(systemConfig.sort), asc(systemConfig.id));
  const winners = new Map((await (lock ? config.for('share', { noWait: true }) : config)).map(row => [row.key, row]));
  const history = array(account.raw, 128);
  const fields = choices(winners.get('user_extend_info')?.value, winners.get('level_extend_info')?.value, history);
  return { ...account, template: JSON.stringify([...winners.values()]), fields, count: history.length };
}
type State = Awaited<ReturnType<typeof state>>;

// Merge by the checked array position inside PostgreSQL. Unknown historical
// objects and high precision numbers must not round-trip through JS Number.
async function merge(tx: DbClient, before: State, input: Record<string, unknown>) {
  const patch: Record<string, string> = {}, additions: { info: string; value: string }[] = [];
  if (Object.keys(input).length !== before.fields.length + 1) throw invalid();
  for (const field of before.fields) {
    const value = input[field.field];
    if (typeof value !== 'string' || (value !== '' && (!/^(0|[1-9][0-9]?)$/u.test(value) || Number(value) >= field.options.length))) throw invalid();
    if (value === field.value) continue;
    if (!value) throw invalid();
    if (field.position < 0) additions.push({ info: field.info, value });
    else patch[String(field.position)] = value;
  }
  if (!additions.length && !Object.keys(patch).length) return null;
  if (before.count + additions.length > 128) throw invalid();
  const [result] = await tx.execute<{ updated: string }>(sql`with updates as (select ${JSON.stringify(patch)}::jsonb as data)
    select (coalesce(jsonb_agg(case when data ? (idx-1)::text then jsonb_set(item, '{value}', data -> (idx-1)::text)
      else item end order by idx), '[]'::jsonb) || ${JSON.stringify(additions)}::jsonb)::text as updated
    from jsonb_array_elements(${before.raw || '[]'}::jsonb) with ordinality t(item, idx) cross join updates`);
  if (!result?.updated || new TextEncoder().encode(result.updated).length > 32768) throw invalid();
  return result.updated;
}

export class AdminLegacyUserChoices {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly key: string) {}

  private version(uid: number, row: State) {
    return createHmac('sha256', this.key).update('cinashop.admin-user-choices.v1\0')
      .update(JSON.stringify([this.actor.id, uid, row.revision, row.guard, row.raw, row.template])).digest('hex');
  }

  form(raw: string | undefined) {
    const uid = target(raw);
    return adminReadSnapshot(this.container, async ({ db }) => {
      allowed(await loadAdminAuthorityReadActor(db, this.actor, grant));
      const row = await state(db, uid, false);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return { title: '用户补充选项 #' + uid, action: 'user/user/extend_info/' + uid, method: 'POST',
        rules: [{ type: 'hidden', field: 'version', value: this.version(uid, row) },
          ...row.fields.map(item => ({ type: 'radio', field: item.field, title: item.info, value: item.value,
            options: item.options.map((label, i) => ({ label, value: String(i) })) }))] };
    }).catch(adminAuthorityWriteError);
  }

  save(raw: string | undefined, input: Record<string, unknown>) {
    const uid = target(raw);
    if (typeof input.version !== 'string' || !/^[a-f0-9]{64}$/u.test(input.version)) throw invalid();
    return withAdminAuthorityWriteTx(this.container, this.actor, grant, async (tx, live) => {
      allowed(live);
      const before = await state(tx, uid, true);
      if (this.version(uid, before) !== input.version) throw conflict();
      const updated = await merge(tx, before, input);
      if (updated !== null) {
        const rows = await tx.update(user).set({ extendInfo: updated }).where(and(editablePlatformUser(uid),
          sql`xmin::text=${before.revision}`)).returning({ uid: user.uid });
        if (rows.length !== 1 || rows[0].uid !== uid) throw conflict();
        await recordLegacyMutation(tx, { adminId: this.actor.id, type: 'user_choices', method: 'POST', page: '用户补充资料',
          path: '/adminapi/user/user/extend_info/:id', action: JSON.stringify({ target: await outRequestHash({ uid }) }) });
        const after = await state(tx, uid, true);
        if (after.raw !== updated || after.guard !== before.guard || after.template !== before.template
          || after.fields.some(item => item.value !== input[item.field])) throw conflict();
      }
      allowed(await loadAdminAuthorityLiveActor(tx, this.actor, grant));
      await assertAdminLegacyProductReadDeadline(tx, this.actor);
    });
  }
}
