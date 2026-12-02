import { describe, expect, it } from 'vitest';
import { projectSeckillDefaultRequestContext, type SeckillFilteredDisplayParameters } from '../src/services/activity/SeckillDefaultRequestContext';

const frame = (time_id: unknown = 0, time: unknown = 0, status: unknown = 0): SeckillFilteredDisplayParameters => ({ time_id, time, status });
const project = (filtered: SeckillFilteredDisplayParameters, formType: string | null = null, tls = false) =>
  projectSeckillDefaultRequestContext({ filtered, formType, trustedTransportSsl: tls });

describe('source-specific default seckill filtered request context', () => {
  it('preserves controller integer-zero defaults in display strings and uses the already established transport', () => {
    expect(project(frame(), 'WECHAT', true)).toEqual({ timeId: 0, time: '0', status: '0', isWechat: true, isSsl: true });
    expect(project(frame(), 'wechat ')).toEqual({ timeId: 0, time: '0', status: '0', isWechat: false, isSsl: false });
    expect(project(frame(), null, true).isWechat).toBe(false);
  });

  it.each([
    ['  +12tail', 12], ['-3.9', -3], ['3.2e2suffix', 320], ['.5', 0], ['abc', 0], ['0x20', 0],
    [null, 0], [true, 1], [false, 0], [12.9, 12], ['2147483648', 2147483648], ['-0', 0],
  ] as const)('converts already-filtered PHP integer scalar %s', (raw, expected) => {
    expect(project(frame(raw)).timeId).toBe(expected);
  });

  it('does not coerce display text or let terminal metadata change identity', () => {
    const result = project(frame('0', '08:00 + 已开始', '02'), 'WeChat', false);
    expect(result).toEqual({ timeId: 0, time: '08:00 + 已开始', status: '02', isWechat: true, isSsl: false });
    expect(project(frame(3, null, false))).toMatchObject({ timeId: 3, time: '', status: '' });
    expect(project(frame(3, true, 2))).toMatchObject({ timeId: 3, time: '1', status: '2' });
    expect(result).not.toHaveProperty('uid');
  });

  it('fails closed for unsupported or unbounded values rather than inventing display context', () => {
    for (const raw of ['9007199254740993', '1e309', Infinity, [], {}, '9'.repeat(257)]) {
      expect(() => project(frame(raw))).toThrow('秒杀详情展示参数无效');
    }
    for (const value of [[], {}, 3.5, 'x'.repeat(257), '\u0000', '\ud800']) {
      expect(() => project(frame(0, value))).toThrow('秒杀详情展示参数无效');
    }
  });

  it('requires an exact captured frame instead of guessing at unfiltered or missing keys', () => {
    expect(() => project({ time_id: 0, time: 0 } as SeckillFilteredDisplayParameters)).toThrow();
    expect(() => project({ ...frame(), uid: 123 } as SeckillFilteredDisplayParameters)).toThrow();
    let evaluated = false;
    const accessor = { ...frame(), get status() { evaluated = true; return 0; } };
    expect(() => project(accessor)).toThrow();
    expect(evaluated).toBe(false);
  });
});
