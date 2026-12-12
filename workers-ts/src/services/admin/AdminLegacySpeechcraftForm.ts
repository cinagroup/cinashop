import { and, desc, eq, sql } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { legacyCategory } from '@/models/schema';
import { HttpApiException, NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';

export type SpeechcraftFormTarget = 'speech-create' | 'category-create' | 'category-edit';
const action = 'app/wechat/speechcraft';
const maximum = 2_147_483_647;
const limit = 5000;
const scope = and(eq(legacyCategory.ownerId, 0), eq(legacyCategory.type, 0), eq(legacyCategory.group, 1));
const required = (message: string) => [{ required: true, whitespace: true, message }];
const sort = (value: number) => ({
  type: 'inputNumber', field: 'sort', title: '排序', value, props: { min: 0, max: maximum, precision: 0 },
});

async function speech(tx: DbClient) {
  // Match CustomerServiceCatalogService.speechcraftCategories(0), including
  // hidden categories. Never offer a truncated, tenant-mixed selector.
  const rows = await tx.select({ id: legacyCategory.id, name: legacyCategory.name }).from(legacyCategory)
    .where(scope).orderBy(desc(legacyCategory.sort), desc(legacyCategory.id)).limit(limit + 1);
  if (rows.length > limit) throw new ServiceUnavailableException('话术分类过多，请先整理分类');
  if (rows.some(row => row.id <= 0 || row.id > maximum))
    throw new HttpApiException('话术分类标识异常，请先核对分类', 409, 409);
  return {
    title: '添加话术', action, method: 'POST',
    rules: [
      { type: 'select', field: 'cate_id', title: '话术分类', value: 0,
        options: [{ label: '未分类', value: 0 }, ...rows.map(row => ({ label: row.name, value: row.id }))] },
      { type: 'input', field: 'title', title: '话术标题', value: '', props: { type: 'textarea', rows: 2, maxlength: 100 } },
      { type: 'input', field: 'message', title: '话术内容', value: '', props: { type: 'textarea', rows: 5, maxlength: 255 },
        validate: required('请输入话术内容') },
      sort(0),
    ],
  };
}

async function category(tx: DbClient, id: number) {
  const [row] = id ? await tx.select({ name: legacyCategory.name, sort: legacyCategory.sort }).from(legacyCategory)
    .where(and(scope, eq(legacyCategory.id, id))).limit(1) : [];
  if (id && !row) throw new NotFoundException('话术分类不存在');
  return {
    title: id ? '编辑分类' : '添加分类', action: action + 'cate' + (id ? '/' + id : ''), method: id ? 'PUT' : 'POST',
    rules: [
      { type: 'input', field: 'name', title: '分类名称', value: row?.name ?? '', props: { maxlength: 255 },
        validate: required('请输入分类名称') },
      sort(row?.sort ?? 0),
    ],
  };
}

export function speechcraftForm(container: Container, actor: AdminAuthorityActor, target: SpeechcraftFormTarget,
  query: URLSearchParams, raw?: string) {
  if (query.size) throw new ValidateException('话术表单不接受查询参数');
  if (target === 'category-edit' ? !raw || !/^[1-9][0-9]{0,9}$/u.test(raw) || Number(raw) > maximum : raw !== undefined)
    throw new ValidateException('话术分类ID无效');
  return withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(sql`SET LOCAL statement_timeout='5s'`);
    await tx.execute(sql`SET LOCAL lock_timeout='2s'`);
    await tx.execute(sql`SET LOCAL idle_in_transaction_session_timeout='5s'`);
    await loadAdminAuthorityReadActor(tx, actor, 'speechcraft.manage');
    const result = target === 'speech-create' ? await speech(tx) : await category(tx, Number(raw ?? 0));
    await assertAdminLegacyProductReadDeadline(tx, actor);
    return result;
  }).catch(adminAuthorityWriteError);
}
