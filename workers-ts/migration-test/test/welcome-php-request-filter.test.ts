import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { observeWelcomeAssembly, prepareObservedFilter } from '../../src/services/work/WelcomeTrustedAssembly';
import { normalizeWelcomeWriteBody } from '../../src/services/work/WelcomeWriteContract';
import { createPcre2Wasm } from '../../src/services/work/Pcre2Wasm';
import { createWelcomePhpRequestFilter, type WelcomePhpFilterRuntime } from '../../src/services/work/WelcomePhpRequestFilter';

const wasm = new WebAssembly.Module(readFileSync(new NodeURL('../../vendor/pcre2/pcre2-10.49.wasm', import.meta.url)));
const engine = createPcre2Wasm(wasm, {maxPatternBytes:4096, maxSubjectBytes:4096, matchLimit:100000, depthLimit:1000, heapLimitKiB:1024});
const runtime: WelcomePhpFilterRuntime = {
  resolveSysConfig: (_key, value, fallback) => value ?? fallback,
  engine,
  profile: {phpMinor:'8.3', locale:'C', pcre2CaselessRestrict:true},
  limits: {maxEncodedBytes:4096, maxDecodedBytes:4096, maxRules:64, maxPatternBytes:4096, maxSubjectBytes:4096, maxResultBytes:8192},
};
const stored = (value: string | number) => ({ exists: true, value: JSON.stringify(value) });
const absent = { exists: false, value: '' };
const compile = (rules: string, mode: string | number) => createWelcomePhpRequestFilter(runtime)
  .compile({data:stored(btoa(rules)), type:stored(mode)});

describe('Welcome observed JSON settings to PHP filter using the bundled PCRE2 WASM', () => {
  it('supplies decoded platform values and the two source defaults to the explicit wrapper', () => {
    const resolve = vi.fn<WelcomePhpFilterRuntime['resolveSysConfig']>((_key, value, fallback) => value ?? fallback);
    const result = createWelcomePhpRequestFilter({...runtime,resolveSysConfig:resolve}).compile({data: stored(''), type: absent});
    expect(resolve.mock.calls).toEqual([['param_filter_data', '', ''], ['param_filter_type', null, 3]]);
    expect(result.filterString(' value ')).toBe(' value ');
  });

  it('filters the selected fields from a genuine observation before validation and preserves exempt subtrees', async () => {
    const settings = {wechat_work_corpid:stored('test_corp'),param_filter_data:stored(btoa('/drop:/')),param_filter_type:stored('3')};
    const scope = await observeWelcomeAssembly({systemConfigDao:{getValuesWithPresence:async()=>settings}} as never);
    const policy = prepareObservedFilter(scope,createWelcomePhpRequestFilter(runtime));
    const body = {content:'drop:hello',type:'drop:1',attachments:[{description:'drop:saved',other:'drop:filtered'}],userids:['drop:u']};
    expect(normalizeWelcomeWriteBody(body,policy)).toEqual({content:'hello',type:1,sort:0,
      attachments:[{description:'drop:saved',other:'filtered'}],userids:['u']});
    expect(scope.authorization).toBe('HOLD');
  });

  it.each(['', '0'])('retains PHP-false string configuration %j', data => {
    expect(createWelcomePhpRequestFilter(runtime).compile({data:stored(data),type:stored(2)}).filterString('x')).toBe('x');
  });

  it.each([1, '1'])('keeps the input unchanged in mode %j', mode => {
    expect(compile('/x/',mode).filterString('x')).toBe('x');
  });

  it.each([2, '2'])('stops on configured PCRE patterns in mode %j', mode => {
    const result = compile('/blocked(?= here)/\r\n/also-blocked/\r/another/\n/end/',mode);
    expect(() => result.filterString('blocked here')).toThrow('welcome_php_filter_rejected');
    expect(() => result.filterString('end')).toThrow('welcome_php_filter_rejected');
    expect(result.filterString('blocked elsewhere')).toBe('blocked elsewhere');
    expect(engine.activeHandles()).toBe(0);
  });

  it('preserves the exact PHP scheme/host prefix while filtering all other bytes in order', () => {
    const result = compile('/a#/\n/x/',3);
    expect(result.filterString('https://Example.test:81/a#/https://Example.test?x=b')).toBe('https://Example.test:81//?=b');
    expect(result.filterString('x/a#/')).toBe('//');
    expect(compile('/ab/\r/bc/','3').filterString('abbc')).toBe('');
    expect(compile('/x/','3').filterString('\uFEFF字x')).toBe('\uFEFF字');
  });

  it('refuses unsupported wrapper, byte and diagnostic results', () => {
    const filter = createWelcomePhpRequestFilter(runtime);
    expect(() => filter.compile({data:{exists:true,value:'invalid'},type:stored(2)})).toThrow('unsupported');
    expect(() => filter.compile({data:{exists:true,value:'[]'},type:stored(2)})).toThrow('unsupported');
    expect(() => compile('/x/',4)).toThrow('unsupported');
    expect(() => compile('/(/',2).filterString('x')).toThrow('unsupported');
    expect(() => compile('/x/',3).filterString('mailto:user@example.test')).toThrow('unsupported');
    expect(() => compile('/x/',3).filterString('\uD800')).toThrow('unsupported');
    // Removing one byte of a UTF-8 character cannot yield a JSON string.
    expect(() => compile('/\\xA9/',3).filterString('é')).toThrow();
    expect(engine.activeHandles()).toBe(0);
  });
});
