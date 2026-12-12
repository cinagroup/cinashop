import { sql } from 'drizzle-orm';
import type { Env } from '@/env';
import { createContainerFromDb, withTx, type Container } from '@/lib/di';
import { EnterpriseWechatCatalogService, readGroupTemplateHistoryTimeQuery } from '@/services/work/EnterpriseWechatCatalogService';
import { ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';

const paging = ['page', 'limit'];
const filters = {
  departments: ['corp_id'],
  members: [...paging, 'id', 'group_id', 'status'],
  channels: [...paging, 'keyword', 'name', 'type', 'status', 'cate_id'],
  templates: [...paging, 'keyword', 'name', 'type', 'client_type', 'time', 'time[]', 'time[0]', 'time[1]'],
};
export type WorkDirectory = keyof typeof filters;

function parse(kind: WorkDirectory, url: URL) {
  const params = url.searchParams;
  const invalid = () => new ValidateException('企业微信目录筛选无效');
  for (const [key, value] of params) {
    if (!filters[kind].includes(key) || (key !== 'time[]' && params.getAll(key).length !== 1)) throw invalid();
    if (['name', 'keyword'].includes(key) && value.length > 100) throw invalid();
    if (key === 'corp_id' && !/^[A-Za-z0-9_-]{1,18}$/u.test(value)) throw invalid();
    if (['id', 'group_id', 'page', 'limit'].includes(key) && !/^[1-9]\d{0,9}$/u.test(value)) throw invalid();
    if (['type', 'status', 'client_type', 'cate_id'].includes(key) && value && !/^(?:0|[1-9]\d{0,9})$/u.test(value)) throw invalid();
  }
  if (params.has('name') && params.has('keyword')) throw invalid();
  const query = Object.fromEntries(params);
  if (kind === 'members' && params.has('id') === params.has('group_id')) throw invalid();
  if (kind === 'templates') {
    // GroupTemplate has two targets. This path must never include individual client sends.
    if (params.has('type') && params.get('type') !== '1') throw invalid();
    query.type = '1';
  }
  const time = kind === 'templates' ? readGroupTemplateHistoryTimeQuery(url.href) : undefined;
  return { query, time };
}

export class AdminLegacyWorkDirectoryService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor, private readonly env: Env) {}

  async read(kind: WorkDirectory, url: URL) {
    assertAdminAuthoritySession(this.actor);
    const { query, time } = parse(kind, url);
    return withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await tx.execute(sql`SELECT
        set_config('statement_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true),
        set_config('lock_timeout', LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true)`);
      await loadAdminAuthorityReadActor(tx, this.actor, 'enterprise_wechat.view');
      const catalog = new EnterpriseWechatCatalogService(createContainerFromDb(tx), this.env);
      const run = async () => {
        switch (kind) {
          case 'departments': return catalog.departments(query);
          case 'members': return catalog.groupMembers(query.id ?? query.group_id, query);
          case 'channels': return catalog.channels(query);
          case 'templates': {
            const page = await catalog.templates(query, time);
            // Failure text can include remote account identifiers. Keep only the failure bit.
            return { ...page, list: page.list.map(({ fail_message: _message, ...row }) => row) };
          }
        }
      };
      const page = await run();
      assertAdminAuthoritySession(this.actor);
      return page;
    }).catch(adminAuthorityWriteError);
  }
}
