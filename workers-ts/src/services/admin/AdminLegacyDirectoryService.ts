import { and, eq, sql } from 'drizzle-orm';
import { withTx, type Container, type DbClient } from '@/lib/di';
import { legacyCategory, systemAdmin, systemAttachmentCategory } from '@/models/schema';
import { adminAttachmentScope, MAX_IMAGE_BYTES, R2_IMAGE_TYPE } from '@/services/system/AttachmentService';
import { HttpApiException, NotFoundException, ValidateException } from '@/utils/errors';
import { parseAdminCategoryEditFormQuery } from './AdminAttachmentCategoryEditFormService';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { canonicalGeographicParentId } from './AdminLegacyGeographicDefinitionInput';
import { AdminLegacyGeographicDefinitionService } from './AdminLegacyGeographicDefinitionService';
import { labelId, labelQuery } from './AdminUserLabelAuthorService';

const inconsistent = () => new HttpApiException('分类或上传方式异常，请先核对目录', 409, 409);

export class AdminLegacyDirectoryService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  private read<T>(permission: 'attachment.view' | 'label.view', work: (tx: DbClient) => Promise<T>) {
    assertAdminAuthoritySession(this.actor);
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT
        set_config('statement_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
        set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
      await loadAdminAuthorityReadActor(tx, this.actor, permission);
      const result = await work(tx);
      assertAdminAuthoritySession(this.actor);
      return result;
    }).catch(adminAuthorityWriteError);
  }

  async city(query: URLSearchParams) {
    if ([...query.keys()].some(key => key !== 'pid') || query.getAll('pid').length > 1) throw new ValidateException('地区查询无效');
    const pid = canonicalGeographicParentId(query.get('pid') ?? '0');
    if (pid === null) throw new ValidateException('地区父级ID无效');
    const rows = await new AdminLegacyGeographicDefinitionService(this.container, this.actor).children(pid).catch(adminAuthorityWriteError);
    // Both Common/city callers use the name alias in addition to the picker label.
    return rows.map(row => ({ ...row, name: row.label }));
  }

  uploadWay(query: URLSearchParams) {
    if (query.size) throw new ValidateException('上传方式查询不接受参数');
    return this.read('attachment.view', async tx => {
      const [row] = await tx.select({ way: systemAdmin.isWay }).from(systemAdmin).where(and(
        eq(systemAdmin.id, this.actor.id), eq(systemAdmin.adminType, 1), eq(systemAdmin.relationId, 0),
        eq(systemAdmin.status, 1), eq(systemAdmin.isDel, 0))).limit(1);
      if (!row || ![0, 1, 2].includes(row.way)) throw inconsistent();
      // This is the signed-in administrator's preference, not a promise
      // that remote ingest or code scanning is available.
      return { is_way: row.way, upload_file_size_max: MAX_IMAGE_BYTES / 1024, upload_type: '1',
        storage_type: String(R2_IMAGE_TYPE), binding: 'ASSETS_BUCKET' };
    });
  }

  fileCategory(rawId: string, query: URLSearchParams) {
    const { id, fileType } = parseAdminCategoryEditFormQuery(rawId, query);
    return this.read('attachment.view', async tx => {
      const table = systemAttachmentCategory, scope = adminAttachmentScope();
      const owned = and(eq(table.type, scope.type), eq(table.relationId, scope.relationId));
      const [row] = await tx.select({ id: table.id, pid: table.pid, name: table.name, type: table.type,
        relation_id: table.relationId, file_type: table.fileType }).from(table).where(and(owned, eq(table.id, id))).limit(1);
      if (!row) throw new NotFoundException('附件分类不存在');
      if (![1, 2].includes(row.file_type) || row.pid < 0 || row.pid === row.id) throw inconsistent();
      if (fileType !== undefined && row.file_type !== fileType) throw new ValidateException('文件类型与附件分类不一致');
      if (row.pid) {
        const [parent] = await tx.select({ id: table.id }).from(table).where(and(owned, eq(table.id, row.pid),
          eq(table.fileType, row.file_type), eq(table.pid, 0))).limit(1);
        if (!parent) throw inconsistent();
      }
      return { ...row, title: row.name };
    });
  }

  userLabelCategory(rawId: string, query: URLSearchParams) {
    labelQuery(query);
    const id = labelId(rawId);
    return this.read('label.view', async tx => {
      const table = legacyCategory;
      // Same platform scope as AdminUserLabelAuthorService.platformLabelCategory.
      // Do not read the cross-system tag mapping, sync state or unrelated categories.
      const owned = and(eq(table.type, 0), eq(table.relationId, 0), eq(table.ownerId, 0), eq(table.group, 0));
      const [row] = await tx.select({ id: table.id, pid: table.pid, name: table.name, sort: table.sort,
        isShow: table.isShow }).from(table).where(and(owned, eq(table.id, id))).limit(1);
      if (!row) throw new NotFoundException('平台用户标签分类不存在');
      if (row.pid < 0 || row.pid === id) throw inconsistent();
      if (row.pid) {
        const [parent] = await tx.select({ id: table.id }).from(table).where(and(owned, eq(table.id, row.pid))).limit(1);
        if (!parent) throw inconsistent();
      }
      return row;
    });
  }
}
