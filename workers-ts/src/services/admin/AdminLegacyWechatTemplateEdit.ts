import { and, eq, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { notificationTemplate as t } from '@/models/schema';
import { assertTemplateChannel, lockTemplateSources } from '@/services/order/OrderNotificationAdminService';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';

type Channel = 'routine' | 'wechat';
type Row = typeof t.$inferSelect;
const invalid = () => new ValidateException('模板编辑参数无效');
const missing = () => new NotFoundException('消息模板不存在');
const conflict = () => new HttpApiException('模板版本已变化或当前记录无法编辑，请刷新后重试', 409, 409);
const scope = (id: number, type: number) => and(eq(t.id, id), eq(t.legacyType, type));
// Cover the complete row, including fields hidden from the editor. Keep the
// original provider ID, mapping and sample out of the read response and form.
const version = sql<string>`encode(sha256(convert_to(to_jsonb(${t})::text,'UTF8')),'hex')`;
const flag = (field: string, title: string, value = 0) =>
  ({ type: 'switch', field, title, value, props: { activeValue: 1, inactiveValue: 0 } });
const text = (field: string, title: string, maxlength: number, value = '') =>
  ({ type: 'input', field, title, value, props: { maxlength, type: field === 'content' ? 'textarea' : 'text' } });

export async function editTemplateForm(tx: DbClient, type: 0 | 1, id: number) {
  const [row] = await tx.select({ title: t.title, mark: t.mark, status: t.status, version })
    .from(t).where(scope(id, type));
  if (!row) throw missing();
  if (![0, 1].includes(row.status) || !/^[0-9a-f]{64}$/u.test(row.version)) throw conflict();
  return {
    title: type === 0 ? '编辑小程序订阅模板' : '编辑公众号消息模板', method: 'PUT',
    action: (type === 0 ? 'app/routine/' : 'app/wechat/template/') + id,
    rules: [
      { type: 'hidden', field: 'version', value: row.version },
      text('title', '标题', 128, row.title), text('mark', '通知标识', 128, row.mark),
      text('tempid', '新提供商模板 ID（留空保留）', 100), text('content', '新字段映射（留空保留）', 4000),
      text('example', '新示例（留空保留）', 300), flag('clear_content', '清空字段映射'),
      flag('clear_example', '清空示例'), flag('status', '状态', row.status),
    ],
  };
}

function bit(value: unknown) {
  if (value === 0 || value === '0' || value === false) return 0;
  if (value === 1 || value === '1' || value === true) return 1;
  throw invalid();
}
function string(value: unknown, max: number) {
  if (typeof value !== 'string' || [...value].length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uD800-\uDFFF]/u.test(value)
    || (value !== '' && !value.trim())) throw invalid();
  return value.trim();
}
function replacement<T extends string | null>(raw: string, clear: unknown, previous: T): string | T {
  if (!bit(clear)) return raw === '' ? previous : raw;
  if (raw !== '') throw invalid();
  return '';
}

export async function lockTemplateEdit(tx: DbClient, channel: Channel, id: number, body: Record<string, unknown>) {
  const fields = ['version', 'title', 'mark', 'tempid', 'content', 'example', 'clear_content', 'clear_example', 'status'];
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647 ||
      Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key))
      || typeof body.version !== 'string' || !/^[0-9a-f]{64}$/u.test(body.version)) throw invalid();
  const title = string(body.title, 128), requested = string(body.mark, 128), status = bit(body.status);
  const tempid = string(body.tempid, 100), content = string(body.content, 4000), example = string(body.example, 300);
  if (!title || !/^(?:[a-zA-Z][a-zA-Z0-9_.-]*|[0-9]+)$/u.test(requested)) throw invalid();
  const mark = channel === 'routine' && requested === 'order_user_groups_success' ? '3098' : requested;
  const type = channel === 'routine' ? 0 : 1;
  await lockTemplateSources(tx, mark, type);
  const where = scope(id, type);
  const [locked] = await tx.select({ row: t, version }).from(t).where(where).for('update', { noWait: true });
  if (!locked) throw missing();
  const row = locked.row;
  if (locked.version !== body.version || ![0, 1].includes(row.status)) throw conflict();
  if (/^[0-9]+$/u.test(requested) && requested !== row.mark) throw invalid();
  if (row.mark !== requested) assertTemplateChannel(requested, channel);
  const values = { title, mark: requested === row.mark ? row.mark : mark, status, tempid: tempid || row.tempid,
    content: replacement(content, body.clear_content, row.content),
    example: replacement(example, body.clear_example, row.example) };
  const expected: Row = { ...row, ...values };
  const changed = (Object.keys(values) as (keyof typeof values)[]).some(key => values[key] !== row[key]);
  return { expected, changed, async save() {
    if (!changed) return;
    const [saved] = await tx.update(t).set(values).where(and(where, sql`${version} = ${body.version}`)).returning({ id: t.id });
    if (saved?.id !== id) throw conflict();
  } };
}
