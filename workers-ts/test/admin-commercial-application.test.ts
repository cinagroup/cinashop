import { expect, it, vi } from 'vitest';
import { confirmCommercialApplication, readCommercialApplication } from '@/services/admin/AdminCommercialApplication';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';

const form = { company_name: '示例店', domain_name: 'www.example.com', order_id: 'EXAMPLE_01', phone: '13000000000' };
function read(value: unknown, version = 'v5.0') {
  return readCommercialApplication(new Request('https://unrelated.invalid/adminapi/auth_apply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: typeof value === 'string' ? value : JSON.stringify(value),
  }), version);
}

it('preserves required-field order and never uses Host, a submitted version or label to select a product', async () => {
  const network = vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('no external calls'));
  try {
    for (const [key, message] of [['company_name','请填写公司名称'],['domain_name','请填写授权域名'],
      ['phone','请填写手机号码'],['order_id','请填写订单id']]) {
      await expect(read({ ...form, [key]:'0' })).rejects.toThrow(message);
    }
    await expect(read({})).rejects.toThrow('请填写公司名称');
    expect(await read(form)).toEqual({ ...form, domain_name:'example.com', label:3, captcha:'' });
    expect(await read({ ...form, label:'2', captcha:'001234' }, 'V5-MIN')).toEqual({
      ...form, domain_name:'example.com', label:2, captcha:'001234',
    });
    await expect(read(form, '')).rejects.toBeInstanceOf(ServiceUnavailableException);
    for (const input of [{ ...form, label:2 }, { ...form, version:'min' }, { ...form, captcha:null },
      { ...form, order_id:['bad'] }, { ...form, phone:'1\n2' },{ ...form, header:'untrusted' },
      JSON.stringify(form).replace('"phone"', '"ph\\u006fne":"bad","phone"'), ' '.repeat(4097)])
      await expect(read(input)).rejects.toBeInstanceOf(ValidateException);
    expect(network).not.toHaveBeenCalled();
  } finally { network.mockRestore(); }
});

it('removes a single www label at the legacy suffix boundary only', async () => {
  for (const suffix of ['com','cn','com.cn','net.cn','org.cn','gov.cn','edu.cn']) {
    const base = 'example.' + suffix;
    for (const prefix of ['', 'www.', 'shop.', 'www.shop.', 'shop.www.', 'www.www.']) {
      const domain_name = prefix + base;
      expect((await read({ ...form, domain_name })).domain_name).toBe(prefix === 'www.' ? base : domain_name);
    }
  }
  for (const domain_name of ['example.com:443','www.example.com/','https://example.com','a..com',
    'EXAMPLE.COM','127.0.0.1','a.example@b.example','-start.com','bad-.cn','x'.repeat(64) + '.com'])
    await expect(read({ ...form, domain_name })).rejects.toBeInstanceOf(ValidateException);
});

it('separates acceptance, refusal and uncertain responses without echoing vendor messages or credentials', () => {
  expect(confirmCommercialApplication('{"status":200,"data":"private-value"}')).toEqual({ msg:'申请授权成功!',data:null });
  expect(() => confirmCommercialApplication('{"status":400,"msg":"private-reason"}')).toThrow('授权申请未通过，请核对申请资料');
  for (const raw of ['','null','[]','{}','{"status":200,"status":400}','{"status":"200"}','{"status":500}',
    '{"status":0}','{"status":200}'+' '.repeat(16384)])
    expect(() => confirmCommercialApplication(raw)).toThrow(ServiceUnavailableException);
});

it('never treats a rounded product label or receipt status as an exact match', async () => {
  const raw = JSON.stringify(form).slice(0,-1) + ',"label":3.00000000000000001}';
  await expect(read(raw)).rejects.toThrow(ValidateException);
  expect(() => confirmCommercialApplication('{"status":199.999999999999999999}')).toThrow(ServiceUnavailableException);
});
