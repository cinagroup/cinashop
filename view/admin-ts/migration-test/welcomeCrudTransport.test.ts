import { describe, expect, it, vi } from 'vitest';
import type { AxiosInstance, AxiosRequestConfig } from 'axios';
import { createWelcomeCrudTransport, WelcomeTransportError } from '../src/api/welcomeCrudTransport';

const key = 'c409aa2b-8803-41ab-9b81-f214b4324a8f';
const scope = `"${'a'.repeat(64)}"`;
type Result = { status: number; data: unknown; headers: Record<string, string> };
function fixture() {
  let epoch = 1, token: string | null = 'account-one';
  const send = vi.fn(async (_config: AxiosRequestConfig): Promise<Result> => ({ status: 200, data: { status: 200 }, headers: { etag: '"2"' } }));
  const expired = vi.fn(() => { epoch++; token = null; });
  const transport = createWelcomeCrudTransport(() => epoch, { request: send } as unknown as Pick<AxiosInstance, 'request'>, () => token, expired);
  return { send, transport, expired, change() { epoch++; token = 'account-two'; } };
}

describe('welcome CRUD transport candidate', () => {
  it('preserves exact body, stable key, revision, scope and ETag', async () => {
    const f = fixture(), body = '{"type":1,"userids":["u","u"]}', session = f.transport.currentSession()!;
    const result = await f.transport.request({ method: 'PUT', path: '/work/welcome/3', body, headers: { 'Idempotency-Key': key, 'If-Match': '"1"', 'If-Welcome-Context': scope, 'Content-Type': 'application/json' } }, session);
    expect(result).toEqual({ httpStatus: 200, body: { status: 200 }, headers: { etag: '"2"' } });
    expect(f.send).toHaveBeenCalledWith(expect.objectContaining({ data: body, headers: {
      'Authori-zation': 'Bearer account-one', 'Idempotency-Key': key, 'If-Match': '"1"', 'If-Welcome-Context': scope, 'Content-Type': 'application/json',
    } }));
  });

  it('only permits the fixed scoped-list query and captured context', async () => {
    const f = fixture(), session = f.transport.currentSession()!;
    await f.transport.request({ method: 'GET', path: '/work/welcome/list?page=1&limit=10&userids=a+%26+b&userids=a+%26+b', headers: { 'If-Welcome-Context': scope } }, session);
    expect(f.send.mock.calls[0]![0]).toMatchObject({ url: '/work/welcome/list?page=1&limit=10&userids=a+%26+b&userids=a+%26+b', headers: { 'Authori-zation': 'Bearer account-one', 'If-Welcome-Context': scope } });
    for (const path of ['/work/welcome/list?page=1&limit=10&corpId=evil', '/work/welcome/list?page=1&limit=10&add_time=x', '/work/welcome/list?page=1&page=2&limit=10', '/work/welcome/list?page=1&limit=101']) {
      await expect(f.transport.request({ method:'GET', path, headers: { 'If-Welcome-Context': scope } }, session)).rejects.toMatchObject({ reason: 'invalid_request' });
    }
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it('allows only the fixed recovery read and exact requestId/fingerprint body', async () => {
    const f=fixture(),session=f.transport.currentSession()!,fingerprint='b'.repeat(64);
    await f.transport.request({method:'GET',path:'/work/welcome/recovery-context',headers:{}},session);
    await f.transport.request({method:'POST',path:'/work/welcome/outcome',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:key,fingerprint})},session);
    await expect(f.transport.request({method:'POST',path:'/work/welcome/outcome',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:key,fingerprint,corpId:'attacker'})},session)).rejects.toMatchObject({reason:'invalid_request'});
    expect(f.send).toHaveBeenCalledTimes(2);
  });

  it('only accepts exact reservation methods, paths and canonical bodies', async () => {
    const f=fixture(),session=f.transport.currentSession()!,fingerprint='b'.repeat(64),headers={'Content-Type':'application/json'};
    await f.transport.request({method:'GET',path:'/work/welcome/reservation',headers:{}},session);
    await f.transport.request({method:'POST',path:'/work/welcome/reservation',headers,body:JSON.stringify({version:1,requestId:key,fingerprint,operation:'create',welcomeId:0,expectedRevision:0})},session);
    await f.transport.request({method:'POST',path:'/work/welcome/reservation/settle',headers,body:JSON.stringify({version:1,requestId:key,fingerprint,operation:'create',welcomeId:0,expectedRevision:0,action:'void'})},session);
    await expect(f.transport.request({method:'POST',path:'/work/welcome/reservation/settle',headers,body:JSON.stringify({version:1,requestId:key,fingerprint,operation:'create',welcomeId:0,expectedRevision:0,action:'void',corpId:'evil'})},session)).rejects.toMatchObject({reason:'invalid_request'});
    await expect(f.transport.request({method:'POST',path:'/work/welcome/reservation/other',headers,body:'{}'},session)).rejects.toMatchObject({reason:'invalid_request'});
    expect(f.send).toHaveBeenCalledTimes(3);
  });

  it('never attaches a body to DELETE', async () => {
    const f = fixture();
    await f.transport.request({ method: 'DELETE', path: '/work/welcome/3', headers: { 'Idempotency-Key': key, 'If-Match': '"1"', 'If-Welcome-Context': scope } }, f.transport.currentSession()!);
    expect(f.send.mock.calls[0]![0]).not.toHaveProperty('data');
  });

  it('rejects missing context and attacker supplied authentication', async () => {
    const f = fixture(), session = f.transport.currentSession()!;
    await expect(f.transport.request({ method: 'POST', path: '/work/welcome', body: '{}', headers: { 'Idempotency-Key': key } }, session)).rejects.toMatchObject({ reason: 'invalid_request' });
    await expect(f.transport.request({ method: 'GET', path: '/work/welcome/context', headers: { 'Authori-zation': 'Bearer attacker' } }, session)).rejects.toMatchObject({ reason: 'invalid_request' });
    expect(f.send).not.toHaveBeenCalled();
  });

  it('sends the captured bearer and rejects a response after an account switch', async () => {
    const f = fixture(); let finish!: (value: Result) => void;
    f.send.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const result = f.transport.request({ method: 'POST', path: '/work/welcome', body: '{}', headers: { 'Idempotency-Key': key, 'If-Welcome-Context': scope, 'Content-Type': 'application/json' } }, f.transport.currentSession()!);
    f.change();
    expect(f.send.mock.calls[0]![0].headers).toHaveProperty('Authori-zation', 'Bearer account-one');
    finish({ status: 200, data: {}, headers: {} });
    await expect(result).rejects.toMatchObject({ reason: 'session_changed' });
  });

  it('invalidates stale handles before any request', async () => {
    const f = fixture(), old = f.transport.currentSession()!;
    f.change();
    await expect(f.transport.request({ method: 'GET', path: '/work/welcome/context', headers: {} }, old)).rejects.toMatchObject({ reason: 'session_changed' });
    expect(f.send).not.toHaveBeenCalled();
  });

  it('sanitizes transport errors instead of exposing Axios config or bearer', async () => {
    const f = fixture();
    f.send.mockRejectedValueOnce({ config: { headers: { 'Authori-zation': 'Bearer account-one' } } });
    const error = await f.transport.request({ method: 'GET', path: '/work/welcome/context', headers: {} }, f.transport.currentSession()!).catch(e => e);
    expect(error).toBeInstanceOf(WelcomeTransportError);
    expect(error.reason).toBe('transport_failure');
    expect(JSON.stringify(error)).not.toContain('account-one');
  });

  it('expires the current session on an auth response but never asserts rollback', async () => {
    const f = fixture();
    f.send.mockResolvedValueOnce({ status: 200, data: { status: 410001 }, headers: {} });
    await expect(f.transport.request({ method: 'GET', path: '/work/welcome/context', headers: {} }, f.transport.currentSession()!)).rejects.toMatchObject({ reason: 'session_changed' });
    expect(f.expired).toHaveBeenCalledTimes(1);
  });

  it('expires the current session on HTTP 401', async () => {
    const f = fixture();
    f.send.mockRejectedValueOnce({ isAxiosError: true, response: { status: 401, data: {} } });
    await expect(f.transport.request({ method: 'GET', path: '/work/welcome/context', headers: {} }, f.transport.currentSession()!)).rejects.toMatchObject({ reason: 'transport_failure' });
    expect(f.expired).toHaveBeenCalledTimes(1);
  });

  it('does not expire a new account from a late old-account 401', async () => {
    const f = fixture(); let fail!: (error: unknown) => void;
    f.send.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
    const result = f.transport.request({ method: 'GET', path: '/work/welcome/context', headers: {} }, f.transport.currentSession()!);
    f.change();
    fail({ isAxiosError: true, response: { status: 401, data: {} } });
    await expect(result).rejects.toMatchObject({ reason: 'transport_failure' });
    expect(f.expired).not.toHaveBeenCalled();
    expect(f.transport.currentSession()).not.toBeNull();
  });
});
