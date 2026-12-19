import { and, asc, between, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { expressCompany, systemStore, user, wechatUser } from '@/models/schema';
import { assertAdminLegacyProductReadDeadline } from './AdminLegacyProductReadAuthority';
import { hasAdminPermission } from './AdminPermissionService';
import { ApiErrorCode, AuthException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyFormExportRows } from './AdminLegacySystemFormData';
import { adminReadSnapshot } from './AdminReadSnapshot';
import { legacyExportFile, shanghaiTimestamp } from './AdminLegacyBoundedExport';

export class AdminLegacyReferenceExportService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  wechatUsers(params: URLSearchParams) {
    const invalid = () => new ValidateException('微信用户导出筛选无效');
    for (const [key, value] of params) {
      if (params.getAll(key).length !== 1 || !['uid', 'subscribe', 'start_id', 'end_id'].includes(key)) throw invalid();
      if (key === 'subscribe' ? !/^[01]$/u.test(value)
        : !/^[1-9]\d{0,9}$/u.test(value) || Number(value) > 2147483647) throw invalid();
    }
    const first = Number(params.get('start_id')), last = Number(params.get('end_id'));
    if (Boolean(first) !== Boolean(last) || first > last) throw invalid();
    assertAdminAuthoritySession(this.actor);
    return adminReadSnapshot(this.container, async ({ db }) => {
      const live = await loadAdminAuthorityReadActor(db, this.actor, 'wechat_user.export');
      if (live.divisionId !== 0 || (live.level !== 0 && (!hasAdminPermission(live.keys, 'user.view')
        || !hasAdminPermission(live.keys, 'statistic.view'))))
        throw new AuthException('无权导出微信用户', ApiErrorCode.ERR_AUTH);
      // Keep distinct official-account identities even when they share a UID.
      // No profile, OpenID, contact, user tag or location leaves the database.
      const w = wechatUser;
      const rows = await db.select({ id: w.id, uid: w.uid, state: w.subscribe, subscribed: w.subscribeTime, added: w.addTime })
        .from(w).innerJoin(user, eq(user.uid, w.uid))
        .where(and(gt(w.id, 0), gt(w.uid, 0), eq(w.userType, 'wechat'), eq(w.isDel, 0), inArray(w.subscribe, [0, 1]),
          sql`btrim(${w.openid}) <> ''`, eq(user.status, 1), eq(user.isDel, 0), isNull(user.deleteTime),
          first ? between(w.id, first, last) : undefined,
          params.has('uid') ? eq(w.uid, Number(params.get('uid'))) : undefined,
          params.has('subscribe') ? eq(w.subscribe, Number(params.get('subscribe'))) : undefined))
        .orderBy(desc(w.id)).limit(1001);
      if (rows.length > 1000) throw new ValidateException('微信用户超过1000条，请缩小编号范围');
      const stamp = shanghaiTimestamp(Math.floor(Date.now() / 1000)).replace(/\D/gu, '');
      const output = legacyExportFile('微信用户_' + stamp, {
        id: '微信记录ID', uid: '用户UID', subscribe: '关注状态', subscribe_time: '关注时间', add_time: '添加时间',
      });
      for (const row of rows) output.append([String(row.id), String(row.uid), row.state ? '已关注' : '未关注',
        shanghaiTimestamp(row.subscribed), shanghaiTimestamp(row.added)]);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return output.result;
    }).catch(adminAuthorityWriteError);
  }

  pickupStores(params: URLSearchParams) {
    for (const key of params.keys()) {
      if (!['type', 'keyword', 'keywords'].includes(key) || params.getAll(key).length !== 1)
        throw new ValidateException('提货点导出参数无效');
    }
    const type = params.get('type') ?? '', keyword = params.get('keyword') ?? params.get('keywords') ?? '';
    if ((params.has('keyword') && params.has('keywords')) || !['', '1', '-1', '2'].includes(type)
      || [...keyword].length > 80 || /[%_\p{Cc}\p{Cf}\uFFFD]/u.test(keyword) || keyword !== keyword.trim())
      throw new ValidateException('提货点导出筛选无效');
    assertAdminAuthoritySession(this.actor);
    return adminReadSnapshot(this.container, async ({ db }) => {
      const live = await loadAdminAuthorityReadActor(db, this.actor, 'pickup_store.export');
      if (live.divisionId !== 0 || (live.level !== 0 && !hasAdminPermission(live.keys, 'store.view')))
        throw new AuthException('无权导出平台提货点', ApiErrorCode.ERR_AUTH);
      const s = systemStore;
      // Limit the result before serialization. Do not match on non-exported
      // columns such as phone numbers, QR URLs or settlement information.
      const rows = await db.select({ id: s.id, name: s.name, address: s.address, detail: s.detailedAddress,
        hours: s.dayTime, shown: s.isShow, deleted: s.isDel, created: s.addTime })
        .from(s).where(and(gt(s.id, 0), eq(s.isDel, type === '2' ? 1 : 0), inArray(s.isShow, [0, 1]),
          type === '1' || type === '-1' ? eq(s.isShow, type === '1' ? 1 : 0) : undefined,
          keyword ? or(...[s.id, s.name, s.address, s.detailedAddress].map(column =>
            sql`strpos(lower(${column}::text), lower(${keyword}::text)) > 0`)) : undefined))
        .orderBy(desc(s.id)).limit(1001);
      if (rows.length > 1000) throw new ValidateException('提货点超过1000条，请缩小筛选范围');
      const stamp = shanghaiTimestamp(Math.floor(Date.now() / 1000)).replace(/\D/gu, '');
      const output = legacyExportFile('提货点_' + stamp, {
        id: '提货点ID', name: '提货点名称', address: '所在地区', detailed_address: '详细地址',
        day_time: '营业时段', status_name: '状态', add_time: '添加时间',
      });
      for (const row of rows) output.append([String(row.id), row.name, row.address, row.detail, row.hours,
        row.deleted ? '已回收' : row.shown ? '营业中' : '已停业', shanghaiTimestamp(row.created)]);
      await assertAdminLegacyProductReadDeadline(db, this.actor);
      return output.result;
    }).catch(adminAuthorityWriteError);
  }

  expressList(params: URLSearchParams) {
    if (params.size) throw new ValidateException('物流公司对照表不接受查询参数');
    assertAdminAuthoritySession(this.actor);
    return adminReadSnapshot(this.container, async ({ db }) => {
      await loadAdminAuthorityReadActor(db, this.actor, 'express.export');
      await loadAdminAuthorityReadActor(db, this.actor, 'express.view');
      const rows = await db.select({ name: expressCompany.name, code: expressCompany.code })
        .from(expressCompany).where(and(eq(expressCompany.isShow, 1), eq(expressCompany.status, 1)))
        .orderBy(desc(expressCompany.sort), asc(expressCompany.id)).limit(1001);
      if (rows.length > 1000) throw new ValidateException('物流公司超过1000条，请核对目录');
      const stamp = shanghaiTimestamp(Math.floor(Date.now() / 1000)).replace(/\D/gu, '');
      const output = legacyExportFile('物流公司对照表_' + stamp, { name: '物流公司名称', code: '物流公司编码' });
      for (const row of rows) output.append([row.name, row.code]);
      await loadAdminAuthorityReadActor(db, this.actor, 'express.export');
      await loadAdminAuthorityReadActor(db, this.actor, 'express.view');
      return output.result;
    }).catch(adminAuthorityWriteError);
  }

  formData(id: number, params: URLSearchParams) {
    assertAdminAuthoritySession(this.actor);
    return adminReadSnapshot(this.container, async ({ db }) => {
      const output = legacyExportFile('系统表单-' + id + '-提交数据', {
        id: '记录ID', system_form_name: '模板', nickname: '用户', uid: 'UID', phone: '手机号', type: '来源类型',
        relation_id: '关联ID', value: '表单内容', add_time: '提交时间',
      });
      // The shared reader checks both grants before loading even the template
      // and never fetches a user profile or exposes unvalidated answers.
      for await (const row of legacyFormExportRows(db, this.actor, id, params)) {
        const values = row.value.map(item => {
          const display = Array.isArray(item.value) ? item.value.join('、') : item.value;
          return item.title + '：' + (display || '-');
        }).join('；');
        output.append([String(row.id), row.system_form_name, '', String(row.uid), '', String(row.type), String(row.relation_id),
          values || (row.redacted ? '已隐藏' : ''), shanghaiTimestamp(row.add_time)]);
      }
      await loadAdminAuthorityReadActor(db, this.actor, 'system_form.export');
      await loadAdminAuthorityReadActor(db, this.actor, 'config.manage');
      return output.result;
    }).catch(adminAuthorityWriteError);
  }
}
