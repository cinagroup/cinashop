import { describe, expect, it } from 'vitest';
import {
  projectSeckillDefaultConfig, SECKILL_DEFAULT_CONFIG_KEYS,
  type SeckillDefaultConfigFrame,
} from '../src/services/activity/SeckillDefaultConfigProjection';

type ConfigKey = keyof SeckillDefaultConfigFrame;
function frame(values: Partial<Record<ConfigKey, string>> = {}): SeckillDefaultConfigFrame {
  return Object.fromEntries(SECKILL_DEFAULT_CONFIG_KEYS.map(key => [key,
    Object.hasOwn(values, key) ? { exists: true, value: values[key]! } : { exists: false, value: '' },
  ])) as unknown as SeckillDefaultConfigFrame;
}

describe('PHP default seckill config projection of supplied raw presence frame', () => {
  it('requires all seven ordinary keys while absent rows get the real more() empty-string defaults', () => {
    expect(projectSeckillDefaultConfig(frame())).toEqual({
      topFields: { routine_contact_type: '', store_func_status: 0, store_self_mention: 0,
        site_name: '', share_qrcode: '', product_poster_title: '' },
      siteUrl: '', shareQrcodeTruthy: false,
    });
    const malformed = { ...frame(), share_qrcode: undefined };
    expect(() => projectSeckillDefaultConfig(malformed)).toThrow('秒杀配置来源不完整');
    Reflect.deleteProperty(malformed, 'share_qrcode');
    expect(() => projectSeckillDefaultConfig(malformed)).toThrow('秒杀配置来源不完整');
    expect(() => projectSeckillDefaultConfig({ ...frame(), another_config: { exists: true, value: '1' } }))
      .toThrow('秒杀配置来源不完整');
    expect(() => projectSeckillDefaultConfig({ ...frame(), site_name: { exists: false, value: '"some value"' } }))
      .toThrow('秒杀配置来源不完整');
    expect(() => projectSeckillDefaultConfig({ ...frame(), site_name: { exists: true, value: 3 } }))
      .toThrow('秒杀配置来源不完整');
    expect(() => projectSeckillDefaultConfig({ ...frame(), site_name: { exists: true, value: '3', source: 'unexpected' } }))
      .toThrow('秒杀配置来源不完整');
  });

  it('treats malformed JSON, explicit null and Unicode decode failures as ordinary empty-string defaults', () => {
    const value = projectSeckillDefaultConfig(frame({ site_url: 'https://not-json', routine_contact_type: 'null',
      site_name: '"\\ud800"', share_qrcode: '', store_func_status: 'bad', store_self_mention: '1',
      product_poster_title: '[1,]' }));
    expect(value).toEqual(projectSeckillDefaultConfig(frame()));
  });

  it('preserves actual decoded non-null values, not normalized strings or fake numeric defaults', () => {
    const value = projectSeckillDefaultConfig(frame({ site_url: '{"a":false}', routine_contact_type: 'false',
      site_name: '0', share_qrcode: '"0"', product_poster_title: '{"0":"a","1":[null,true]}',
      store_func_status: 'true', store_self_mention: '"-3.9tail"' }));
    expect(value).toEqual({ topFields: { routine_contact_type: false, store_func_status: 1,
      store_self_mention: -3, site_name: 0, share_qrcode: '0', product_poster_title: ['a', [null, true]] },
    siteUrl: { a: false }, shareQrcodeTruthy: false });
    expect(Object.hasOwn(value.topFields, 'site_url')).toBe(false);
  });

  it('retains associative array shape when numeric keys appeared out of order', () => {
    const result = projectSeckillDefaultConfig(frame({ routine_contact_type: '{"1":"x","0":"y"}',
      share_qrcode: '{"0":"first","2":"old","2":"new"}', product_poster_title: '{}' }));
    expect(Array.isArray(result.topFields.routine_contact_type)).toBe(false);
    expect(result.topFields.routine_contact_type).toEqual({ 0: 'y', 1: 'x' });
    expect(result.topFields.share_qrcode).toEqual({ 0: 'first', 2: 'new' });
    expect(result.topFields.product_poster_title).toEqual([]);
    expect(result.shareQrcodeTruthy).toBe(true);
  });

  it.each([
    ['false', false], ['true', true], ['0', false], ['-0.0', false], ['-1', true], ['0.25', true],
    ['""', false], ['"0"', false], ['"00"', true], ['"0.0"', true], ['"false"', true], ['" "', true],
    ['[]', false], ['{}', false], ['[false]', true], ['{"x":false}', true], ['null', false],
  ] as const)('uses PHP truthiness for QR configuration %s', (raw, expected) => {
    expect(projectSeckillDefaultConfig(frame({ share_qrcode: raw })).shareQrcodeTruthy).toBe(expected);
  });

  it.each([
    ['false', 0], ['true', 1], ['123', 123], ['-4.9', -4], ['-0.4', 0], ['1e2', 100],
    ['" -2.75e1suffix"', -27], ['"+7.2tail"', 7], ['"1e"', 1], ['".75"', 0],
    ['"0042abc"', 42], ['"0x10"', 0], ['"abc"', 0], ['"\\u00a012"', 0],
    ['[]', 0], ['{}', 0], ['[false]', 1], ['{"x":null}', 1],
    ['9007199254740991', 9007199254740991], ['"-9007199254740991"', -9007199254740991],
  ] as const)('casts PHP integer config %s without JS whole-string coercion', (raw, expected) => {
    const result = projectSeckillDefaultConfig(frame({ store_func_status: raw, store_self_mention: '" -3.9tail"' }));
    expect(result.topFields.store_func_status).toBe(expected);
    expect(result.topFields.store_self_mention).toBe(expected === 0 ? 0 : -3);
  });

  it('does not cast unused self-mention configuration if the integer store flag is zero', () => {
    const disabled = projectSeckillDefaultConfig(frame({ store_func_status: '"0.9"', store_self_mention: '9007199254740993' }));
    expect(disabled.topFields.store_func_status).toBe(0);
    expect(disabled.topFields.store_self_mention).toBe(0);
  });

  it.each(['9007199254740993', '9007199254740992.0', '1e20', '"9007199254740993"', '"-1e309"'])
    ('rejects unrepresentable active integer casts %s instead of returning a rounded or clamped value', raw => {
      expect(() => projectSeckillDefaultConfig(frame({ store_func_status: raw }))).toThrow();
      expect(() => projectSeckillDefaultConfig(frame({ store_func_status: '1', store_self_mention: raw }))).toThrow();
    });

  it('preserves finite raw float data but fails closed on unsupported raw JSON integers and capacity overflow', () => {
    expect(projectSeckillDefaultConfig(frame({ share_qrcode: '1e20' })).topFields.share_qrcode).toBe(1e20);
    expect(() => projectSeckillDefaultConfig(frame({ routine_contact_type: '9007199254740993' }))).toThrow();
    expect(() => projectSeckillDefaultConfig(frame({ site_name: JSON.stringify('x'.repeat(10_001)) }))).toThrow();
  });

  it('captures only exact own data properties and never evaluates accessors', () => {
    let visited = false;
    const withGetter = { ...frame(), site_name: { exists: true, get value() { visited = true; return '1'; } } };
    expect(() => projectSeckillDefaultConfig(withGetter)).toThrow('秒杀配置来源不完整');
    expect(visited).toBe(false);
  });
});
