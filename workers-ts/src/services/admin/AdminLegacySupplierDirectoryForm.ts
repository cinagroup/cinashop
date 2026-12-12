import type { Env } from '@/env';
import { createContainerFromDb, type Container } from '@/lib/di';
import { supplierReadSnapshot } from '@/services/supplier/SupplierReadSupport';
import { PublicLocationStoreService } from '@/services/system/PublicLocationStoreService';
import { HttpApiException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor,
  type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { AdminSupplierDirectoryService } from './AdminSupplierDirectoryService';

const regions = ['province', 'city', 'area', 'street'] as const;
const titles = ['省份', '城市', '区县', '街道'];
const required = (message: string) => [{ required: true, message }];
const base = 'supplier/supplier';
const permission = 'supplier_directory.manage';
type Detail = Awaited<ReturnType<AdminSupplierDirectoryService['detail']>>;

async function regionFields(cities: PublicLocationStoreService, detail?: Detail) {
  let parent = 0;
  const fields = [];
  // Same lazy levels as the directory editor. A stale saved region must not
  // turn into an implicit selection of the first available child.
  for (const [index, field] of regions.entries()) {
    const value = detail?.[field] ?? 0;
    const rows = parent || index === 0 ? await cities.city(String(parent)) : [];
    const options = rows.map(({ value, label }) => ({ value, label }));
    if (!index && !options.length) throw new ServiceUnavailableException('供应商地区目录为空');
    if (value && !options.some(option => option.value === value)) {
      throw new HttpApiException('供应商地区已变更，请核对地区目录', 409, 409);
    }
    fields.push({ type: 'select', field, title: titles[index], value, options,
      props: { filterable: true, clearable: field === 'street' },
      ...(field === 'street' ? {} : { validate: [{ required: true, type: 'number', min: 1, message: '请选择' + titles[index] }] }) });
    parent = value;
  }
  return fields;
}

async function build(cities: PublicLocationStoreService, detail?: Detail) {
  if (detail && (!detail.account || detail.account !== detail.account.trim() || [...detail.account].length > 32 ||
    /[\u0000-\u001f\u007f]/.test(detail.account) || !/^[a-f0-9]{64}$/.test(detail.revision))) {
    throw new HttpApiException('供应商主账号或编辑版本异常', 409, 409);
  }
  const input = (field: 'supplier_name' | 'name' | 'phone' | 'email' | 'address' | 'detailed_address' | 'mark' | 'account',
    title: string, maxlength: number, mandatory = false) => ({
    type: 'input', field, title, value: detail?.[field] ?? '',
    props: { maxlength, ...(field === 'mark' ? { type: 'textarea', rows: 2 } : {}),
      ...(field === 'account' ? { autocomplete: 'off' } : {}) },
    ...(mandatory ? { validate: required('请输入' + title) } : {}),
  });
  const password = (field: 'pwd' | 'conf_pwd', title: string) => ({
    type: 'input', field, title, value: '', props: { type: 'password', maxlength: 72, autocomplete: 'new-password' },
    ...(detail ? {} : { validate: required('请输入' + title) }),
  });
  return {
    title: detail ? '编辑供应商' : '添加供应商', method: detail ? 'PUT' : 'POST',
    action: detail ? base + '/' + detail.id : base,
    regions: { action: base + '/cities', method: 'GET', parameter: 'pid', fields: regions },
    rules: [
      ...(detail ? [{ type: 'hidden', field: 'expected_revision', value: detail.revision },
        { type: 'hidden', field: 'expected_account', value: detail.account }] : []),
      input('supplier_name', '供应商名称', 25, true), input('name', '联系人姓名', 25),
      input('phone', '联系电话', 15, true), input('email', '供应商邮箱', 50),
      ...await regionFields(cities, detail),
      input('address', '省市区地址', 255), input('detailed_address', '详细地址', 255), input('mark', '备注', 255),
      input('account', '供应商登录用户名', 32, true), password('pwd', detail ? '新登录密码（留空不改）' : '登录密码'),
      password('conf_pwd', '确认登录密码'),
      { type: 'inputNumber', field: 'sort', title: '排序', value: detail?.sort ?? 0, props: { min: 0, max: 999999 } },
      { type: 'switch', field: 'is_show', title: '是否开启', value: detail?.is_show ?? 0,
        props: { activeValue: 1, inactiveValue: 0 } },
    ],
  };
}

export function supplierDirectoryForm(container: Container, env: Env, actor: AdminAuthorityActor,
  query: URLSearchParams, id?: string) {
  if (query.size) throw new ValidateException('供应商表单不接受查询参数');
  assertAdminAuthoritySession(actor);
  return supplierReadSnapshot(container, async tx => {
    await loadAdminAuthorityReadActor(tx, actor, permission);
    const scoped = createContainerFromDb(tx);
    const detail = id === undefined ? undefined : await new AdminSupplierDirectoryService(scoped).detail(id);
    const form = await build(new PublicLocationStoreService(scoped, env), detail);
    await loadAdminAuthorityReadActor(tx, actor, permission);
    return form;
  }).catch(adminAuthorityWriteError);
}
