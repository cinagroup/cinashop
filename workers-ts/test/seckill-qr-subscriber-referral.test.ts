import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import { user, wechatUser } from '../src/models/schema';
import { WechatCallbackService } from '../src/services/wechat/WechatCallbackService';
import { WechatAuthService } from '../src/services/wechat/WechatAuthService';
import { applySeckillSubscriberReferral } from '../src/services/wechat/SeckillQrSubscriberReferral';
import { readOfficialAccountCredentials, readOfficialAccountCredentialsInTx } from '../src/services/wechat/OfficialAccountRuntimeConfig';
import { applyRegistrationGifts, StoreNewcomerService } from '../src/services/activity/StoreNewcomerService';
import { SystemConfigService } from '../src/services/system/SystemConfigService';
import { readRegistrationLevelStatus } from '../src/services/user/RegistrationLevelActivation';

vi.mock('../src/services/wechat/OfficialAccountRuntimeConfig', async original => ({
  ...await original<typeof import('../src/services/wechat/OfficialAccountRuntimeConfig')>(),
  readOfficialAccountCredentials: vi.fn(), readOfficialAccountCredentialsInTx: vi.fn(),
}));
vi.mock('../src/services/activity/StoreNewcomerService', async original => ({
  ...await original<typeof import('../src/services/activity/StoreNewcomerService')>(), applyRegistrationGifts: vi.fn(),
}));
vi.mock('../src/services/user/RegistrationLevelActivation', () => ({ readRegistrationLevelStatus: vi.fn() }));

const site = 'https://store.invalid';
const env = { SECKILL_QR_CALLBACK_SITE_ORIGIN: site, PUBLIC_H5_ORIGIN: site } as Env;
const credentials = { appId: 'official', secret: 'fixture', stamp: 'same' };
const receipt = { eventId: 3, replayKey: crypto.randomUUID(), leaseToken: crypto.randomUUID(), appId: credentials.appId };
const openid = 'fixture-scanner';
const now = Math.floor(Date.now() / 1000);
const dialect = new PgDialect();

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(readOfficialAccountCredentials).mockReset().mockResolvedValue(credentials);
  vi.mocked(readOfficialAccountCredentialsInTx).mockReset().mockResolvedValue(credentials);
  vi.mocked(readRegistrationLevelStatus).mockResolvedValue(0);
  vi.mocked(applyRegistrationGifts).mockReset();
});

function database() {
  const state = { installed: true as boolean | null, scene: 'qrscene_9', admitted: true, eligible: true, consistent: true, exact: false,
    witness: true, subscribeTime: now, spreadUid: 0, previouslyFollowed: false, claimable: true, config: [] as {name: string; value: string}[], parents: new Map<number,number>() };
  const inserted: unknown[] = [];
  const bindings: Record<string, unknown>[] = [];
  const execute = vi.fn(async (query: SQL) => {
    const statement = dialect.sqlToQuery(query);
    if (statement.sql.includes('AS installed')) return [{installed: state.installed}];
    if (statement.sql.includes('pg_advisory_xact_lock')) return [];
    if (statement.sql.includes(' AS scene ')) return state.admitted ? [{ scene: state.scene }] : [];
    if (statement.sql.includes('FOR SHARE OF w')) return state.witness ? [{uid: 11}] : [];
    if (statement.sql.includes('SELECT DISTINCT menu_name')) return state.config;
    if (statement.sql.includes('SELECT spread_uid FROM')) {
      const ancestor = state.parents.get(Number(statement.params[0]));
      return ancestor === undefined ? [] : [{spread_uid: ancestor}];
    }
    if (statement.sql.includes('SET subscribe_time=')) return state.claimable ? [{ previously_followed: state.previouslyFollowed, spread_uid: state.spreadUid }] : [];
    if (statement.sql.includes('WITH activity')) return [];
    if (statement.sql.includes('WITH promoter')) return [{ eligible: state.eligible, bound: state.eligible,
      counted: state.eligible && state.consistent, recorded: state.eligible, linked: state.eligible }];
    throw new Error('unexpected statement');
  });
  const tx = { execute,
    select: () => ({ from: (table: unknown) => ({ where: () => {
      const rows = state.exact ? (table === wechatUser ? [{ id: 77, uid: 11, userType: 'wechat', isDel: 0, subscribeTime: state.subscribeTime }]
        : [{ uid: 11, phone: '', account: 'existing', spreadUid: state.spreadUid }]) : [];
      return { limit: async () => rows, for: () => ({ limit: async () => rows }) };
    } }) }),
    insert: (table: unknown) => ({ values: (values: Record<string, unknown>) => ({ returning: async () => {
      inserted.push(table);
      if (table === wechatUser) bindings.push(values);
      return table === user ? [{ uid: 11 }] : [{ id: 77 }];
    } }) }),
  };
  const transaction = vi.fn(async (run: (db: typeof tx) => Promise<unknown>) => run(tx));
  return { state, inserted, bindings, execute, tx: tx as unknown as DbClient, container: { db: { transaction } } as unknown as Container };
}

describe('official subscribe referrals for genuinely new accounts', () => {
  it.each(['new', 'existing preview', 'existing locked'] as const)('runs registration through the %s path', async path => {
    const fixture = database();
    const service = new WechatAuthService(fixture.container, env);
    const internal = service as unknown as {
      officialUserInfo(subject: string, auth: typeof credentials): Promise<{openid: string; subscribe: number}>;
      findExistingIdentityUser(): Promise<{uid: number} | null>;
    };
    const provider = vi.spyOn(internal, 'officialUserInfo').mockResolvedValue({ openid, subscribe: 1 });
    vi.spyOn(internal, 'findExistingIdentityUser').mockResolvedValue(path === 'existing preview' ? { uid: 11 } : null);
    const registration = vi.spyOn(StoreNewcomerService.prototype, 'registrationState');
    registration.mockResolvedValue({ flags: { isFirstOrder: -1, isNewcomer: -1 },
      gifts: { enabled: false, integral: 0, moneyUnits: 0, couponIds: [] } });
    fixture.state.exact = path !== 'new';
    expect((await service.reconcileOfficialSubscriber(openid, receipt)).uid).toBe(11);
    expect(provider).toHaveBeenCalledWith(openid, credentials);
    expect(fixture.inserted).toEqual(path === 'new' ? [user, wechatUser] : []);
    expect(readOfficialAccountCredentialsInTx).toHaveBeenCalledTimes(path === 'new' ? 1 : 0);
    expect(applyRegistrationGifts).toHaveBeenCalledTimes(path === 'new' ? 1 : 0);
    const queries = fixture.execute.mock.calls.map(([sql]) => dialect.sqlToQuery(sql));
    expect(queries.filter(q => q.sql.includes('WITH promoter'))).toHaveLength(path === 'new' ? 1 : 0);
    if (path === 'new') {
      const evidence = queries.find(q => q.sql.includes(' AS scene '))!;
      expect(evidence.params).toEqual([receipt.eventId, receipt.replayKey, credentials.appId, openid, receipt.leaseToken]);
      expect(evidence.sql).toContain('FOR SHARE OF o,e');
      expect(queries.find(q => q.sql.includes('WITH activity'))?.params.at(-1)).toBe(9);
    }
  });

  it.each([
    { title: 'first referrer on default settings', previous: 0, time: now, config: {}, allowed: true },
    { title: 'permanent prior referrer', previous: 6, time: 0, config: {}, allowed: false },
    { title: 'new-users-only policy', previous: 0, time: 0, config: { brokerage_bindind: '2' }, allowed: false },
    { title: 'expired term', previous: 6, time: now - 30 * 86400 - 1, config: {store_brokerage_binding_status: '"2"'}, allowed: true },
    { title: 'term end equality', previous: 6, time: now - 30 * 86400, config: {store_brokerage_binding_status: '2'}, allowed: false },
    { title: 'temporary relationship', previous: 6, time: now, config: {store_brokerage_binding_status: '3'}, allowed: true },
    { title: 'custom unexpired term', previous: 6, time: now - 86400, config: {store_brokerage_binding_status:'2',store_brokerage_binding_time:'7'}, allowed: false },
  ])('applies the existing-member policy for $title', async ({previous,time,config,allowed}) => {
    const f = database();
    f.state.parents.set(9, 0);
    f.state.config = Object.entries(config).map(([name,value]) => ({name,value}));
    await applySeckillSubscriberReferral(f.tx,env,receipt,credentials,openid,11,now,{spreadUid:previous,spreadTime:time,unionid:'wx-union'});
    const writes = f.execute.mock.calls.map(([query]) => dialect.sqlToQuery(query)).filter(q => q.sql.includes('WITH promoter'));
    expect(writes).toHaveLength(allowed ? 1 : 0);
    if (allowed) expect(writes[0].params.slice(0,4)).toEqual([9,now,11,previous]);
    const award = f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q)).find(q => q.sql.includes('WITH activity'));
    expect(award?.params.at(-1)).toBe(9);
  });

  it.each([[11], [3,11], [5,9]])('skips a cycle under the relationship locks (%j)', async (...path) => {
    const f = database();
    [9,...path.slice(0,-1)].forEach((id,i) => f.state.parents.set(id, path[i]));
    await applySeckillSubscriberReferral(f.tx,env,receipt,credentials,openid,11,now,{spreadUid:0,spreadTime:0,unionid:'wx-union'});
    expect(f.execute.mock.calls.some(([query])=>dialect.sqlToQuery(query).sql.includes('WITH promoter'))).toBe(false);
  });

  it('uses the Shanghai day containing the callback work and the existing factor-five balance', async () => {
    const f = database();
    const noon = Date.parse('2026-12-03T12:00:00+08:00') / 1000;
    const dayStart = Date.parse('2026-12-03T00:00:00+08:00') / 1000;
    await applySeckillSubscriberReferral(f.tx, env, receipt, credentials, openid, 11, noon);
    const grant = f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q)).find(q => q.sql.includes('WITH activity'))!;
    expect(grant.params).toEqual([5, 1, 0, noon, noon, 0, 0, receipt.eventId, 11, site, dayStart, dayStart + 86400, 9, 9, 9]);
    expect(grant.sql).toContain('ORDER BY id DESC LIMIT 1');
    expect(grant.sql).toContain('INSERT INTO public.seckill_qr_first_follow_notice_v1');
    expect(grant.sql).toContain('id,name,image FROM activity');
    expect(grant.sql).toContain('ON CONFLICT(event_id) DO NOTHING RETURNING lottery_id');
    expect(grant.sql).toContain('JOIN notice n ON n.lottery_id=a.id');
    expect(grant.sql).toContain('SET spread_lottery=LEAST(');
    expect(grant.sql).toContain('e.referrals>0 AND e.referrals*e.spread_num<e.lottery_num');
  });

  it.each(['award','anonymous','wrong object'])('preserves pre-0208 behavior for %s', async kind => {
    const f = database();
    f.state.installed = kind === 'wrong object' ? false : null;
    if (kind === 'anonymous') f.state.scene = 'qrscene_0';
    const result = applySeckillSubscriberReferral(f.tx, env, receipt, credentials, openid, 11, now);
    if (kind === 'wrong object') await expect(result).rejects.toThrow('storage_unavailable');
    else await result;
    const queries = f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q));
    const award = queries.find(q => q.sql.includes('WITH activity'));
    expect(award?.params.at(-1)).toBe(kind === 'award' ? 9 : undefined);
    expect(queries.some(q => q.sql.includes('INSERT INTO public.seckill_qr_first_follow_notice_v1'))).toBe(false);
    if (award) expect(award.sql).toContain('SET spread_lottery=LEAST(');
  });

  it('keeps an OAuth-only binding eligible for its first verified follow', async () => {
    const f = database();
    const service = new WechatAuthService(f.container, env);
    const internal = service as unknown as {
      findExistingIdentityUser(): Promise<null>;
      issueSocialToken(): Promise<unknown>;
    };
    vi.spyOn(internal, 'findExistingIdentityUser').mockResolvedValue(null);
    vi.spyOn(internal, 'issueSocialToken').mockResolvedValue({});
    vi.spyOn(SystemConfigService.prototype, 'get').mockResolvedValue('0');
    vi.spyOn(StoreNewcomerService.prototype, 'registrationState').mockResolvedValue({
      flags: { isFirstOrder: -1, isNewcomer: -1 }, gifts: { enabled: false, integral: 0, moneyUnits: 0, couponIds: [] },
    });
    await service.loginVerifiedIdentity({ openid, userType: 'wechat' });
    expect(f.bindings).toMatchObject([{ openid, subscribe: 0, subscribeTime: 0 }]);
    expect(f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q).sql).some(q => q.includes('WITH activity'))).toBe(false);
  });

  it.each(['first follow', 'old unfollow', 'no stored parent', 'binding changed'])(
    'claims an existing authorized openid exactly once for %s', async kind => {
      const f = database();
      f.state.exact = true;
      f.state.subscribeTime = 0;
      f.state.spreadUid = kind === 'no stored parent' ? 0 : 17;
      f.state.previouslyFollowed = kind === 'old unfollow';
      f.state.claimable = kind !== 'binding changed';
      const service = new WechatAuthService(f.container, env);
      const internal = service as unknown as {
        officialUserInfo(): Promise<{openid: string; subscribe: number}>;
        findExistingIdentityUser(): Promise<{uid: number}>;
      };
      vi.spyOn(internal, 'officialUserInfo').mockResolvedValue({openid, subscribe: 1});
      vi.spyOn(internal, 'findExistingIdentityUser').mockResolvedValue({uid: 11});
      const result = service.reconcileOfficialSubscriber(openid, receipt);
      if (kind === 'binding changed') await expect(result).rejects.toThrow('evidence_unavailable');
      else expect((await result).uid).toBe(11);
      const queries = f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q));
      const claim = queries.find(q => q.sql.includes('SET subscribe_time='))!;
      expect(claim.params).toContain(77);
      expect(claim.sql).toContain('w.subscribe_time=0');
      expect(queries.some(q => q.sql.includes('WITH promoter'))).toBe(false);
      const award = queries.find(q => q.sql.includes('WITH activity'));
      expect(award?.params.at(-1)).toBe(kind === 'first follow' ? 17 : kind === 'no stored parent' ? 0 : undefined);
    },
  );

  it.each(['missing physical binding', 'conflicting config', 'equivalent config'])('checks %s before binding a member', async reason => {
    const f = database();
    f.state.witness = reason !== 'missing physical binding';
    f.state.config = [ {name:'brokerage_bindind',value:'1'}, {name:'brokerage_bindind',value:reason === 'conflicting config' ? '2' : '"1"'} ];
    const result = applySeckillSubscriberReferral(f.tx,env,receipt,credentials,openid,11,now,{spreadUid:0,spreadTime:0,unionid:'wx-union'});
    if (reason === 'equivalent config') await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toThrow('evidence_unavailable');
  });

  it.each(['missing unionid','matching unionid','conflicting identity'] as const)('guards the follow update for %s', async kind => {
    const update = vi.fn().mockReturnValue({ where: (where: SQL) => {
      const predicate = dialect.sqlToQuery(where);
      expect(predicate.params).toContain(11);
      if (kind !== 'missing unionid') {
        expect(predicate.sql).toContain('NOT EXISTS');
        expect(predicate.params).toContain('verified');
      }
      return { returning: async () => kind === 'conflicting identity' ? [] : [{ id: 31 }] };
    } });
    const execute = vi.fn(async (_query: SQL) => []);
    const tx = { execute, update: () => ({ set: update }) };
    const service = new WechatCallbackService({} as Container,env) as unknown as {
      applyProjectionTx(database: typeof tx, event: unknown, type: 'follow', prepared: unknown): Promise<boolean>
    };
    const unionid = kind === 'missing unionid' ? '' : 'verified';
    const run = service.applyProjectionTx(tx, { payload:{fromUser:openid},eventType:'subscribe' },'follow',
      {uid:11, profile:{openid,unionid}});
    if (kind === 'conflicting identity') await expect(run).rejects.toThrow('wechat_callback_follow_identity_changed');
    else await expect(run).resolves.toBe(true);
    const [changes] = update.mock.calls[0];
    if (unionid) {
      expect(changes.unionid).toBe(unionid);
      expect(dialect.sqlToQuery(execute.mock.calls[0][0]).params).toEqual(['social-unionid:verified']);
    } else {
      expect(changes).not.toHaveProperty('unionid');
      expect(execute).not.toHaveBeenCalled();
    }
  });

  it('preserves a nonzero follow-history timestamp when a later unsubscribe is projected', async () => {
    const update = vi.fn().mockReturnValue({where: () => ({returning: async () => [{id: 31}]})});
    const tx = {update: () => ({set: update})};
    const service = new WechatCallbackService({} as Container, env) as unknown as {
      applyProjectionTx(database: typeof tx, event: unknown, type: 'follow', prepared: unknown): Promise<boolean>
    };
    expect(await service.applyProjectionTx(tx, {payload: {fromUser: openid}, eventType: 'unsubscribe', eventTime: now}, 'follow', {})).toBe(true);
    expect(update).toHaveBeenCalledWith({subscribe: 0, subscribeTime: now});
  });

  it.each(['other app', 'other subject', 'unsubscribed', 'overlong unionid', 'padded unionid'] as const)('rejects provider identity mismatches for %s', async kind => {
    const fixture = database();
    const service = new WechatAuthService(fixture.container, env);
    const provider = vi.spyOn(service as unknown as {
      officialUserInfo(): Promise<{openid: string; subscribe: number}>
    }, 'officialUserInfo').mockResolvedValue({ openid: kind === 'other subject' ? 'other' : openid, subscribe: kind === 'unsubscribed' ? 0 : 1,
      ...(kind === 'overlong unionid' ? {unionid:'a'.repeat(31)} : kind === 'padded unionid' ? {unionid:' padded '} : {}) });
    if (kind === 'other app') vi.mocked(readOfficialAccountCredentials).mockResolvedValue({ ...credentials, appId: 'different' });
    const message = kind === 'other app' ? '公众号扫码身份已变化' : kind === 'other subject' ? '公众号扫码身份不一致'
      : kind === 'unsubscribed' ? '公众号用户未关注' : '公众号 UnionID 无效';
    await expect(service.reconcileOfficialSubscriber(openid, receipt)).rejects.toThrow(message);
    expect(provider).toHaveBeenCalledTimes(kind === 'other app' ? 0 : 1);
    expect(fixture.execute).not.toHaveBeenCalled();
  });

  it.each(['disabled', 'changed site', 'rotated', 'missing receipt', 'malformed scene', 'partial write'])('rejects incomplete admission or mutation for %s', async kind => {
    const f = database(), local = { ...env };
    if (kind === 'disabled') delete local.SECKILL_QR_CALLBACK_SITE_ORIGIN;
    if (kind === 'changed site') local.PUBLIC_H5_ORIGIN = 'https://other.invalid';
    if (kind === 'rotated') vi.mocked(readOfficialAccountCredentialsInTx).mockResolvedValue({ ...credentials, stamp: 'changed' });
    if (kind === 'missing receipt') f.state.admitted = false;
    if (kind === 'malformed scene') f.state.scene = 'qrscene_009';
    if (kind === 'partial write') f.state.consistent = false;
    await expect(applySeckillSubscriberReferral(f.tx,local,receipt,credentials,openid,11,now)).rejects.toThrow('evidence_unavailable');
    const writes = f.execute.mock.calls.filter(([query]) => dialect.sqlToQuery(query).sql.includes('WITH promoter'));
    expect(writes).toHaveLength(kind === 'partial write' ? 1 : 0);
  });

  it.each(['anonymous','self','absent promoter'])('continues a valid registration for %s', async kind => {
    const f = database();
    if (kind === 'anonymous') f.state.scene = 'qrscene_0';
    if (kind === 'self') f.state.scene = 'qrscene_11';
    if (kind === 'absent promoter') f.state.eligible = false;
    await expect(applySeckillSubscriberReferral(f.tx,env,receipt,credentials,openid,11,now)).resolves.toBeUndefined();
    const award = f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q)).find(q => q.sql.includes('WITH activity'));
    expect(award?.params.at(-1)).toBe(kind === 'self' ? 11 : kind === 'absent promoter' ? 9 : 0);
  });
});
