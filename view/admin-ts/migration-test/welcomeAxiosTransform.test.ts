import axios, { type InternalAxiosRequestConfig } from 'axios';
import { describe, expect, it } from 'vitest';
import { createWelcomeCrudTransport } from '../src/api/welcomeCrudTransport';

describe('actual Axios transform with an in-memory adapter', () => {
  it('keeps exact serialized JSON text and original bearer, then rejects a stale completion', async () => {
    let epoch = 1, token = 'account-one';
    let observed!: InternalAxiosRequestConfig;
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const wait = new Promise<void>(resolve => { release = resolve; });
    const client = axios.create({ adapter: async config => {
      observed = config;
      enter();
      await wait;
      return { status: 200, statusText: 'OK', data: { status: 200, msg: 'ok', data: {} }, headers: {}, config };
    } });
    const transport = createWelcomeCrudTransport(() => epoch, client, () => token, () => { throw new Error('must not expire new account'); });
    const session = transport.currentSession()!;
    const body = '{"type":1,"content":"line\\n一","attachments":[],"userids":["x","x"],"sort":0}';
    const scope = `"${'a'.repeat(64)}"`, key = 'c409aa2b-8803-41ab-9b81-f214b4324a8f';
    const pending = transport.request({ method: 'PUT', path: '/work/welcome/7', body, headers: {
      'Content-Type': 'application/json', 'Idempotency-Key': key, 'If-Match': '"4"', 'If-Welcome-Context': scope,
    } }, session);
    await entered;
    epoch++; token = 'account-two';
    expect(observed.data).toBe(body);
    expect(observed.headers.get('Authori-zation')).toBe('Bearer account-one');
    expect(observed.headers.get('Idempotency-Key')).toBe(key);
    expect(observed.headers.get('If-Match')).toBe('"4"');
    expect(observed.headers.get('If-Welcome-Context')).toBe(scope);
    release();
    await expect(pending).rejects.toMatchObject({ reason: 'session_changed' });
  });
});
