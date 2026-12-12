import { sql } from 'drizzle-orm';
import type { Container, DbClient } from '@/lib/di';
import { ApiErrorCode, AuthException, NotFoundException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { couponIssueId } from './AdminCouponIssueInput';
import { AdminCouponIssueService } from './AdminCouponIssueService';
import { activityCategories } from './AdminSeckillActivityData';
import { COUPON_TEMPLATE_MAX_PRODUCTS, COUPON_TEMPLATE_MAX_IDS_LENGTH, couponTemplateId } from './AdminCouponTemplateInput';
import { AdminCouponTemplateService } from './AdminCouponTemplateService';
import { hasAdminPermission } from './AdminPermissionService';
import { adminReadSnapshot } from './AdminReadSnapshot';

const permissions = { createTemplate: 'coupon_template.manage', integralCategory: 'integral_category.manage', publishTemplate: 'coupon_template_issue.manage', issueStatus: 'coupon.manage' };
export type MarketingForm = keyof typeof permissions;
const request = () => ({ type: 'hidden', field: 'request_id', value: crypto.randomUUID() });
const revision = (value: string) => ({ type: 'hidden', field: 'revision', value });
const integer = (field: string, title: string, value: number, info = '') => ({
  type: 'inputNumber', field, title, value, props: { precision: 0, min: 0, max: 2147483647, step: 1 },
  validate: [{ required: true, type: 'number', min: 0, max: 2147483647, message: '请输入有效的' + title }],
  ...(info ? { info } : {}),
});
const visibility = (field: string, title: string, value: number, active: string, inactive: string) => ({
  type: 'radio', field, title, value, options: [{ value: 1, label: active }, { value: 0, label: inactive }],
});

function integralCategory() {
  return { title: '添加积分分类', action: 'marketing/integral/category', method: 'POST', rules: [
    { type: 'input', field: 'name', title: '分类名称', value: '', props: { maxlength: 30 },
      validate: [{ required: true, message: '请输入分类名称' }] },
    integer('integral_min', '最低积分', 0), integer('integral_max', '最高积分', 0, '最高积分须大于最低积分，范围不能与其他分类重叠'),
    visibility('is_show', '状态', 1, '显示', '隐藏'), integer('sort', '排序', 0), request(),
  ] };
}

// couponCreateApi(type) in the archived Admin marketing.js maps 0/1/2
// to universal, category and product coupons. Emit the current save schema.
async function createTemplate(tx: DbClient, type?: string) {
  if (type !== '0' && type !== '1' && type !== '2') throw new ValidateException('优惠券类型无效');
  const scope = Number(type);
  const category = scope === 1 ? {
    field: 'category_id', type: 'select', title: '适用品类', value: 0,
    options: (await activityCategories(tx)).options.map(row => ({ value: row.id, label: row.cate_name, pid: row.pid })),
    validate: [{ required: true, type: 'number', min: 1, message: '请选择可见的平台品类' }],
  } : { field: 'category_id', type: 'hidden', value: 0 };
  const products = scope === 2 ? {
    field: 'product_ids', type: 'select', title: '适用商品', value: [],
    props: { multiple: true, filterable: true, remote: true, multipleLimit: COUPON_TEMPLATE_MAX_PRODUCTS },
    source: { action: 'marketing/coupon-templates/products', method: 'GET', keyword: 'keyword',
      page: 1, limit: 15, list: 'list', count: 'count', label: 'store_name', value: 'id' },
    validate: [{ required: true, type: 'array', min: 1, max: COUPON_TEMPLATE_MAX_PRODUCTS, message: '请选择适用商品' }],
    info: '提交不重复的商品编号数组，逗号连接后不超过' + COUPON_TEMPLATE_MAX_IDS_LENGTH + '个字符',
  } : { field: 'product_ids', type: 'hidden', value: [] };
  const days = integer('valid_days', '领取后有效天数', 1);
  return { title: '新增' + ['通用', '品类', '商品'][scope] + '优惠券模板', action: 'marketing/coupon/save', method: 'POST', rules: [
    { field: 'title', type: 'input', title: '模板标题', value: '', props: { maxlength: 64 },
      validate: [{ required: true, message: '请填写模板标题' }] },
    { field: 'scope_type', type: 'hidden', value: scope }, category, products,
    { field: 'coupon_price', type: 'input', title: '面额', value: '', props: { maxlength: 13 },
      validate: [{ required: true, message: '请填写正面额' }], info: '大于零，最多两位小数' },
    { field: 'use_min_price', type: 'input', title: '使用门槛', value: '0.00', props: { maxlength: 13 }, info: '非负，最多两位小数' },
    { ...days, props: { ...days.props, min: 1, max: 3650 }, validate: [{ ...days.validate[0], min: 1, max: 3650 }] },
    integer('sort', '排序', 0), visibility('status', '模板状态', 1, '启用', '停用'), request(),
  ] };
}

async function publishTemplate(container: Container, id: number) {
  const row = await new AdminCouponTemplateService(container).detailInSnapshot(container.db, id);
  if (row.deleted) throw new NotFoundException('优惠券模板不存在');
  if (row.status !== 1 || !row.valid) throw new ValidateException('模板已失效或适用范围不可用');
  const timestamp = (field: string, title: string) => ({ type: 'input', field, title, value: '',
    props: { maxlength: 24, placeholder: 'YYYY-MM-DDTHH:mm:ssZ' }, info: 'UTC 时间，起止时间同时留空表示不限制领取时间' });
  // Only the URL carries the template ID. Read-only display fields never enter
  // rules, so the posted command cannot replace the source amount or scope.
  return { title: '发布优惠券模板', action: 'marketing/coupon/issue/' + row.id, method: 'POST',
    template: { id: row.id, title: row.title, scope_type: row.scope_type, category_id: row.category_id,
      product_ids: row.product_ids, coupon_price: row.coupon_price, use_min_price: row.use_min_price, valid_days: row.valid_days },
    rules: [
      { type: 'select', field: 'receive_type', title: '发行用途', value: 1, options: [
        { value: 1, label: '普通领取券' }, { value: 2, label: '新人券' }, { value: 3, label: '赠送券' }],
        info: '新人券和赠送券另需关联发券渠道' },
      visibility('is_permanent', '发行限额', 0, '不限量', '限量'),
      integer('count', '发行数量', 1, '限量时填写正整数，不限量时填 0'),
      timestamp('start_time', '领取开始时间'), timestamp('end_time', '领取结束时间'),
      { type: 'input', field: 'full_reduction', title: '满赠金额', value: '0.00', props: { maxlength: 13 },
        info: '仅赠送券可填非零金额，最多两位小数' },
      visibility('status', '发行状态', 1, '开启', '关闭'), revision(row.revision), request(),
    ] };
}

async function issueStatus(container: Container, id: number) {
  const row = await new AdminCouponIssueService(container).detailInSnapshot(container.db, id);
  if (row.deleted) throw new NotFoundException('优惠券发行不存在');
  // This historical editor excluded invalidated (-1) issues. The separate
  // direct status command still supports their explicit restoration.
  if (row.status !== 0 && row.status !== 1) throw new ValidateException('发行状态不支持表单编辑');
  const [clock] = await container.db.execute(sql`SELECT extract(epoch FROM clock_timestamp())::double precision AS now`);
  const now = Number(clock?.now) * 1000;
  const current = (time: string | null) => time === null || Date.parse(time) > now;
  const canEnable = row.valid && Number.isFinite(now) && current(row.end_time) && (row.valid_days !== 0 || current(row.use_end_time));
  if (!canEnable && row.status === 0) throw new ValidateException('发行已过期或定义无效，不能启用');
  const status = visibility('status', '发行状态', row.status, '开启', '关闭');
  return { title: '修改优惠券发行状态', action: 'marketing/coupon/released/status/' + row.id, method: 'PUT',
    issue: { id: row.id, title: row.title }, rules: [
      canEnable ? status : { ...status, options: status.options.map(option => ({ ...option, disabled: option.value === 1 })),
        info: '发行已过期或定义无效，只能关闭' },
      revision(row.revision), request(),
    ] };
}

async function authorize(tx: DbClient, actor: AdminAuthorityActor, kind: MarketingForm) {
  const live = await loadAdminAuthorityReadActor(tx, actor, permissions[kind]);
  if (kind === 'createTemplate' && live.divisionId !== 0)
    throw new AuthException('仅平台可创建优惠券模板', ApiErrorCode.ERR_AUTH);
  if (kind === 'publishTemplate' && live.level !== 0 && !hasAdminPermission(live.keys, 'coupon_template.view'))
    throw new AuthException('无权查看优惠券模板', ApiErrorCode.ERR_AUTH);
}

export function marketingForm(container: Container, actor: AdminAuthorityActor, kind: MarketingForm, id?: string) {
  assertAdminAuthoritySession(actor);
  return adminReadSnapshot(container, async scoped => {
    const tx = scoped.db;
    await tx.execute(sql`SELECT
      set_config('lock_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='lock_timeout'),0),2000)::text||'ms',true),
      set_config('idle_in_transaction_session_timeout',LEAST(NULLIF((SELECT setting::bigint FROM pg_settings WHERE name='idle_in_transaction_session_timeout'),0),5000)::text||'ms',true)`);
    await authorize(tx, actor, kind);
    const form = kind === 'integralCategory' ? integralCategory()
      : kind === 'createTemplate' ? await createTemplate(tx, id)
      : kind === 'publishTemplate' ? await publishTemplate(scoped, couponTemplateId(id)) : await issueStatus(scoped, couponIssueId(id));
    await authorize(tx, actor, kind);
    return form;
  }).catch(adminAuthorityWriteError);
}
