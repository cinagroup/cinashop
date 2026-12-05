import { describe, expect, it, vi } from 'vitest';
import { readScopedWelcomeList } from '../src/api/welcomeScopedList';
import { createWelcomeCrudClient } from '../src/utils/welcomeCrudProtocol';
import {pendingMemory,withReservation} from '../../../workers-ts/migration-test/test/welcome-pending-memory.fixture';
import { createLatestResultGate } from '../src/utils/latestResultGate';
const key = 'a'.repeat(64), other = 'b'.repeat(64);
const ok = (data: unknown) => ({ httpStatus: 200, headers: { etag: undefined }, body: { status: 200, msg: 'ok', data } });
const ctx = ok({version:2,kind:'welcome-context',scopeKey:key,actorId:4,corpId:'corp',authorization:'HOLD'});
const list = ok({version:1,kind:'welcome-list',list:[{id:7,type:1,content:'hello',attachments:null,sort:0,create_time:1,update_time:1,delete_time:null,userList:[{welcome_id:7,userid:'u',member:{userid:'u',name:'Alice'}},{welcome_id:7,userid:'u',member:{userid:'u',name:'Alice'}},{welcome_id:7,userid:'v',member:null}],revision:3,ownerDigest:other}],count:1,page:1,limit:10,authorization:'HOLD'});
const query = {page:1,limit:10,userids:['alice & bob','alice & bob']};
describe('scoped welcome list', () => {
  it('uses the same captured session and server context for an encoded, repeated-member query', async () => {
    const session = {}, request = vi.fn().mockResolvedValueOnce(ctx).mockResolvedValueOnce(list);
    const result = await readScopedWelcomeList({currentSession: () => session, request}, query, () => true);
    expect(request).toHaveBeenNthCalledWith(1, {method:'GET',path:'/work/welcome/context',headers:{}}, session);
    expect(request).toHaveBeenNthCalledWith(2, {method:'GET',path:'/work/welcome/list?page=1&limit=10&userids=alice+%26+bob&userids=alice+%26+bob',headers:{'If-Welcome-Context':`"${key}"`}}, session);
    expect(result).toEqual({scopeKey:key,list:[{id:7,type:1,content:'hello',sort:0,createTime:1,members:[{userid:'u',name:'Alice'},{userid:'u',name:'Alice'},{userid:'v',name:null}],revision:3}],count:1,page:1,limit:10});
  });
  it('uses the effective server limit when policy clamps the requested page size', async () => {
    const rows = Array.from({length:5}, (_, index) => ({id:index+1,type:1,content:null,attachments:null,sort:0,create_time:1,update_time:1,delete_time:null,userList:[],revision:1,ownerDigest:other}));
    const session = {}, request = vi.fn().mockResolvedValueOnce(ctx).mockResolvedValueOnce(ok({version:1,kind:'welcome-list',list:rows,count:12,page:1,limit:5,authorization:'HOLD'}));
    const result = await readScopedWelcomeList({currentSession:()=>session,request},query,()=>true);
    expect(result.limit).toBe(5); expect(Math.ceil(result.count / result.limit)).toBe(3);
  });
  it('rejects truncated pages and accepts an empty page only beyond the count', async () => {
    for (const [count,page,accepted] of [[3,1,false],[1,2,true],[0,1,true]] as const) {
      const session = {}, request = vi.fn().mockResolvedValueOnce(ctx).mockResolvedValueOnce(ok({version:1,kind:'welcome-list',list:[],count,page,limit:5,authorization:'HOLD'}));
      const pending = readScopedWelcomeList({currentSession:()=>session,request},{page,limit:10,userids:[]},()=>true);
      if (accepted) expect((await pending).list).toEqual([]); else await expect(pending).rejects.toThrow('welcome_list_unavailable');
    }
  });
  it('refuses a list after navigation or token/session change during either request', async () => {
    const session = {}, next = {}; let current = session, valid = true, resolve!: (v: typeof list) => void;
    const request = vi.fn().mockResolvedValueOnce(ctx).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const pending = readScopedWelcomeList({currentSession: () => current, request}, query, () => valid);
    await Promise.resolve(); await Promise.resolve(); current = next; valid = false; resolve(list);
    await expect(pending).rejects.toThrow('welcome_list_unavailable');
  });
  it('rejects malformed, unconfirmed and oversized page responses', async () => {
    for (const response of [ok({version:1,kind:'welcome-list',list:[],count:0,page:1,limit:10,authorization:'ACTIVE'}), {...list,httpStatus:500}, ok({version:1,kind:'welcome-list',list:new Array(11).fill({}),count:11,page:1,limit:10,authorization:'HOLD'})]) {
      const session = {}, request = vi.fn().mockResolvedValueOnce(ctx).mockResolvedValueOnce(response);
      await expect(readScopedWelcomeList({currentSession:()=>session,request},query,()=>true)).rejects.toThrow('welcome_list_unavailable');
    }
  });
  it('requires selected list scope to match detail context before issuing the detail request', async () => {
    const session = {}, request = vi.fn().mockResolvedValue(ctx);
    const client = createWelcomeCrudClient({currentSession:()=>session,request:withReservation(request,pendingMemory()),newRequestId:()=> '00000000-0000-4000-8000-000000000000',newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',pendingStore:pendingMemory(),fingerprint:async()=> 'c'.repeat(64)});
    await client.loadContext();
    await expect(client.loadDetail(7, other)).rejects.toThrow('welcome_scope_mismatch');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('loads a fresh ETag-bound detail only for a matching list scope', async () => {
    const session = {}, detail = { ...ok({version:1,kind:'welcome',welcomeId:7,revision:3,ownerDigest:other,data:{type:1,content:'latest',attachments:null,userids:[],sort:0},authorization:'HOLD'}), headers:{etag:'"3"'} };
    const request = vi.fn().mockResolvedValueOnce(ctx).mockResolvedValueOnce(detail);
    const client = createWelcomeCrudClient({currentSession:()=>session,request:withReservation(request,pendingMemory()),newRequestId:()=> '00000000-0000-4000-8000-000000000000',newOwnerNonce:()=> '12345678-9abc-4def-8abc-123456789abc',pendingStore:pendingMemory(),fingerprint:async()=> 'c'.repeat(64)});
    await client.loadContext(); const result = await client.loadDetail(7, key);
    expect(result.data.content).toBe('latest');
    expect(request).toHaveBeenNthCalledWith(2, {method:'GET',path:'/work/welcome/7',headers:{'If-Welcome-Context':`"${key}"`}},session);
  });
  it('captures query bytes and response bounds before the first await', async () => {
    const session = {}, input = {page:1,limit:10,userids:['first']}; let finish!: (v: typeof ctx) => void;
    const request = vi.fn().mockImplementationOnce(() => new Promise(r => { finish = r; })).mockResolvedValueOnce(list);
    const pending = readScopedWelcomeList({currentSession:()=>session,request},input,()=>true);
    input.page = 2; input.limit = 1; input.userids[0] = 'changed'; finish(ctx);
    const result = await pending;
    expect(result.page).toBe(1); expect(result.limit).toBe(10);
    expect(request.mock.calls[1]![0].path).toBe('/work/welcome/list?page=1&limit=10&userids=first');
  });
  it('discards a late response after a newer filter/page ticket starts', async () => {
    let view = 'route:A/page:1/filter:old', resolve!: (v: typeof list) => void;
    const gate = createLatestResultGate(() => view), old = gate.begin(), session = {};
    const request = vi.fn().mockResolvedValueOnce(ctx).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const pending = readScopedWelcomeList({currentSession:()=>session,request},query,old.mayPublish);
    await Promise.resolve(); await Promise.resolve();
    view = 'route:A/page:2/filter:new'; const newer = gate.begin(); resolve(list);
    await expect(pending).rejects.toThrow('welcome_list_unavailable');
    expect(old.mayPublish()).toBe(false); expect(newer.mayPublish()).toBe(true);
  });
  it('does not list after context fetch completes under a replaced session', async () => {
    const session = {}, replacement = {}; let current = session, resolve!: (v: typeof ctx) => void;
    const request = vi.fn().mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const pending = readScopedWelcomeList({currentSession:()=>current,request},query,()=>true);
    current = replacement; resolve(ctx);
    await expect(pending).rejects.toThrow('welcome_list_unavailable'); expect(request).toHaveBeenCalledTimes(1);
  });
});
