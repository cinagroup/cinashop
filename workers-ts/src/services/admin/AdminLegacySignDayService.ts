import { sql } from 'drizzle-orm';
import { withTx, type Container } from '@/lib/di';
import { NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { LEGACY_SIGN_NAME, legacySignMutation, legacySignQuery, signDayGroupFields } from './AdminLegacySignDayInput';
import { signDayId, type SignDayOperation } from './AdminSignDayConfigInput';
import { AdminSignDayConfigService, signDayReadModel as model } from './AdminSignDayConfigService';

export class AdminLegacySignDayService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  read(kind: 'list' | 'header' | 'create' | 'edit', query: URLSearchParams, rawId?: string) {
    const filter = legacySignQuery(query, kind === 'list');
    const id = kind === 'edit' ? signDayId(rawId) : 0;
    assertAdminAuthoritySession(this.actor);
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await model.deadlines(tx);
      await loadAdminAuthorityReadActor(tx, this.actor, 'sign_day_config.view');
      const { group, rows } = await model.groupAndRows(tx);
      const fields = signDayGroupFields(group, filter.gid);
      if (!group) throw new NotFoundException('签到天数组不存在');
      const gid = group.id, config_name = LEGACY_SIGN_NAME;
      if (kind === 'header') return { header: [{ key: 'id', title: '编号', width: 55 },
        ...fields.map(field => ({ key: field.title, title: field.name, minWidth: 100 })),
        { title: '状态', slot: 'status', width: 80 }, { key: 'sort', title: '排序', width: 80 },
        { title: '操作', slot: 'action', fixed: 'right', width: 120 }] };
      if (kind === 'list') {
        const matching = rows.filter(row => filter.status === undefined || row.status === filter.status);
        const list = await Promise.all(matching.slice(filter.offset, filter.offset + filter.limit).map(row => model.project(group, row)));
        return { gid, config_name, list, count: matching.length, page: filter.page, limit: filter.limit,
          revision: await model.collectionRevision(group, rows) };
      }
      if (!id && rows.length >= model.maxRows) throw new ValidateException('签到天数配置最多7条（含隐藏）');
      const row = id ? rows.find(item => item.id === id) : undefined;
      if (id && !row) throw new NotFoundException('签到天数条目不存在');
      const item = row && await model.project(group, row);
      const revision = item?.revision ?? await model.collectionRevision(group, rows);
      return { title: id ? '编辑数据' : '添加数据', action: 'setting/sign_data' + (id ? '/' + id : ''), method: id ? 'PUT' : 'POST',
        gid, config_name, revision, status: true, issues: item?.issues ?? [], rules: [
          { type: 'hidden', field: 'gid', value: gid }, { type: 'hidden', field: 'revision', value: revision },
          { type: 'hidden', field: 'request_id', value: crypto.randomUUID() },
          ...fields.map(field => ({ type: 'input', field: field.title, title: field.name, value: item ? item[field.title] : '',
            validate: [{ required: true, message: field.name + '不能为空', trigger: 'blur' }] })),
          { type: 'inputNumber', field: 'sort', title: '排序', value: item?.sort ?? 1, props: { min: 0 } },
          { type: 'radio', field: 'status', title: '状态', value: item?.status ?? 1, options: [{ value: 1, label: '显示' }, { value: 0, label: '隐藏' }] },
        ] };
    }).then(result => { assertAdminAuthoritySession(this.actor); return result; }).catch(adminAuthorityWriteError);
  }

  write(operation: SignDayOperation, rawId: string | undefined, status: string | undefined, body: Record<string, unknown>) {
    const { id, gid, data } = legacySignMutation(operation, rawId, status, body);
    return new AdminSignDayConfigService(this.container).mutate(operation, id, data, this.actor, { actor: this.actor, gid });
  }
}
