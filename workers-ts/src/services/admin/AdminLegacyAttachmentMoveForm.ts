import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { systemAttachment as image, systemAttachmentCategory as folder } from '@/models/schema';
import { adminAttachmentScope } from '@/services/system/AttachmentService';
import { ApiErrorCode, AuthException, HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { MAX_ADMIN_CATEGORY_FORM_ROOT_OPTIONS } from './AdminAttachmentCategoryCreateFormService';
import { adminAuthorityWriteError, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { adminReadSnapshot } from './AdminReadSnapshot';

function selection(query: URLSearchParams) {
  const entries = [...query];
  if (entries.length !== 1 || !['ids', 'images'].includes(entries[0][0])) throw new ValidateException('请选择要移动的图片');
  const values = entries[0][1].split(',');
  if (values.length > 50 || new Set(values).size !== values.length
    || values.some(id => !/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647))
    throw new ValidateException('请选择1至50张不同的图片');
  return values.map(Number).sort((a, b) => a - b);
}

// A form never reserves a folder. The existing PUT locks and rechecks the selection and both folders.
export async function attachmentMoveForm(container: Container, actor: AdminAuthorityActor, query: URLSearchParams) {
  const ids = selection(query), scope = adminAttachmentScope();
  return adminReadSnapshot(container, async ({ db }) => {
    const live = await loadAdminAuthorityReadActor(db, actor, 'attachment.manage');
    if (live.divisionId !== 0) throw new AuthException('仅限平台管理图片', ApiErrorCode.ERR_AUTH);
    const selected = await db.select({ pid: image.pid }).from(image).where(and(
      eq(image.type, scope.type), eq(image.relationId, scope.relationId), eq(image.moduleType, scope.moduleType),
      eq(image.fileType, 1), inArray(image.attId, ids)));
    if (selected.length !== ids.length) throw new NotFoundException('一张或多张图片不存在');
    const folders = await db.select({ id: folder.id, pid: folder.pid, name: folder.name }).from(folder)
      .where(and(eq(folder.type, scope.type), eq(folder.relationId, scope.relationId), eq(folder.fileType, 1)))
      .orderBy(asc(folder.id)).limit(MAX_ADMIN_CATEGORY_FORM_ROOT_OPTIONS + 1);
    const inconsistent = () => new HttpApiException('图片分类目录异常，请先核对', 409, 409);
    const byId = new Map(folders.map(row => [row.id, row]));
    if (folders.length > MAX_ADMIN_CATEGORY_FORM_ROOT_OPTIONS
      || selected.some(row => row.pid !== 0 && !byId.has(row.pid))) throw inconsistent();
    const options = [{ value: 0, label: '未分类' }];
    for (const { id, pid, name } of folders) {
      const parent = byId.get(pid);
      if (id < 1 || !name.trim() || /[<>\p{Cc}\p{Cf}]/u.test(name) || (pid !== 0 && parent?.pid !== 0)) throw inconsistent();
      options.push({ value: id, label: parent ? parent.name + ' / ' + name : name });
    }
    await assertAdminLegacyProductReadDeadline(db, actor);
    return { title: '移动图片分类', method: 'PUT', action: 'file/file/do_move', rules: [
      { type: 'hidden', field: 'ids', value: ids },
      { type: 'select', field: 'pid', title: '目标分类', value: -1, validate: [{ required: true, type: 'number', min: 0, message: '请选择目标分类' }], props: { filterable: true }, options },
    ] };
  }).catch(adminAuthorityWriteError);
}
