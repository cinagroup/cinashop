import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env, WechatCallbackOutboxMessage } from '../src/env';
import type { Container, DbClient } from '../src/lib/di';
import type { WechatCallbackEvent } from '../src/models/schema/wechat_callback';
import {
  dispatchPendingSeckillFirstFollowNotices, dispatchPendingSeckillQrScans, persistSeckillQrScanInTx,
  processSeckillFirstFollowNotice, processSeckillQrScanDelivery,
} from '../src/services/wechat/SeckillQrCallbackDelivery';
import { readPersistedSeckillQrCallbackNews, type SeckillQrCallbackNews } from '../src/services/wechat/SeckillQrCallbackNews';
import { prepareSeckillFirstFollowNewsSend } from '../src/services/wechat/SeckillFirstFollowNewsSender';
import { prepareSeckillQrNewsSend, type SeckillQrNewsSendResult } from '../src/services/wechat/SeckillQrNewsSender';

vi.mock('../src/lib/di', () => ({ withTx: (c: {db: unknown}, fn: (tx: unknown) => unknown) => fn(c.db) }));
vi.mock('../src/services/wechat/SeckillQrCallbackNews', () => ({ readPersistedSeckillQrCallbackNews: vi.fn() }));
vi.mock('../src/services/wechat/SeckillFirstFollowNewsSender', () => ({ prepareSeckillFirstFollowNewsSend: vi.fn() }));
vi.mock('../src/services/wechat/SeckillQrNewsSender', () => ({ prepareSeckillQrNewsSend: vi.fn() }));

const dialect = new PgDialect();
const address: WechatCallbackOutboxMessage = {
  action: 'processWechatCallbackOutbox', outboxId: 9, eventId: 4, replayKey: crypto.randomUUID(),
};
const site = 'https://example.invalid';
const queryTime = Math.floor(Date.now() / 1000);
const event = { source: 'official', appId: 'wx_fixture', fromUser: 'fixture-openid', msgType: 'event',
  eventType: 'subscribe', eventTime: queryTime, payload: {ticket: 'fixture-ticket', eventKey: 'qrscene_0'},
  replyPayload: {type: 'transfer', seckillQrScan: true}, id: address.eventId, replayKey: address.replayKey } as unknown as WechatCallbackEvent;
const article: SeckillQrCallbackNews = {appId: event.appId, recipient: event.fromUser, eventType: 'subscribe',
  eventTime: queryTime, ticketIssuedAt: queryTime - 10, article: {title: '商品', description: '', image: '', url: site + '/product'}};
const project = vi.mocked(readPersistedSeckillQrCallbackNews), prepare = vi.mocked(prepareSeckillQrNewsSend);

const followSnapshot = { appId: event.appId, recipient: event.fromUser, eventTime: queryTime,
  siteOrigin: site, subscriberUid: 91, lotteryId: 7, lotteryName: '首关抽奖', lotteryImage: '' };
const prepareFollow = vi.mocked(prepareSeckillFirstFollowNewsSend);

function fixture() {
  let state = 'pending', attempt: string | null = null;
  const flags = { installed: true as boolean | null, loseReservationReply: false, loseFinish: false, expiresAt: queryTime + 1000 };
  const sendBatch = vi.fn(async () => {});
  const env = { SECKILL_QR_CALLBACK_SITE_ORIGIN: site, PUBLIC_H5_ORIGIN: site, ORDER_QUEUE: {sendBatch} } as unknown as Env;
  const execute = vi.fn(async (query: SQL) => {
    const {sql, params} = dialect.sqlToQuery(query);
    if (sql.includes('AS installed')) return [{installed: flags.installed}];
    if (sql.includes('AS "lotteryName"')) return state === 'pending'
      ? [{ ...followSnapshot, revision: '10', eventRevision: '20' }] : [];
    if (sql.startsWith('SET LOCAL')) return [];
    if (sql.includes('WITH due AS')) return [{eventId: address.eventId, outboxId: address.outboxId, replayKey: address.replayKey}];
    if (sql.includes("SET state='skipped'")) { if (state === 'pending') state='skipped'; return []; }
    if (sql.includes("SET state='sending'")) {
      if (state !== 'pending') return [];
      state='sending'; attempt=String(params[0]);
      if (flags.loseReservationReply) throw new Error('commit acknowledgement lost');
      return [{event_id: address.eventId}];
    }
    if (sql.includes('provider_code=')) {
      if (flags.loseFinish) throw new Error('acknowledgement storage unavailable');
      if (state !== 'sending' || params.at(-1) !== attempt) return [];
      state=String(params[0]); attempt=params[1] as string|null; return [{event_id: address.eventId}];
    }
    throw new Error('Unexpected SQL');
  });
  const select = vi.fn(() => {
    const chain = { from: () => chain, innerJoin: () => chain, where: () => chain,
      limit: async () => state === 'pending' ? [{event, issuedAt: article.ticketIssuedAt, expiresAt: flags.expiresAt}] : [] };
    return chain;
  });
  const container = {db:{execute,select}} as unknown as Container;
  return {container, env, flags, sendBatch, execute, select, state:()=>state, process:()=>processSeckillQrScanDelivery(container,env,address)};
}

beforeEach(() => { project.mockReset().mockResolvedValue(article); prepare.mockReset(); prepareFollow.mockReset(); });

describe('durable seckill customer-service news delivery', () => {
  it('binds a counted scan to the existing encrypted event and active issuance in one SQL statement', async () => {
    const execute = vi.fn(async (_q: SQL) => [{created:true,counted:true,retained:false}]);
    const tx = {execute} as unknown as DbClient;
    await persistSeckillQrScanInTx(tx,event,article);
    const statement = dialect.sqlToQuery(execute.mock.calls[0][0]);
    expect(statement.sql).toContain('FOR UPDATE OF t');
    expect(statement.sql).toContain('ON CONFLICT(event_id) DO NOTHING');
    expect(statement.sql).toContain('JOIN created c ON c.event_id=a.id');
    expect(statement.params).not.toContain(event.fromUser);
    expect(statement.params).not.toContain(event.payload.ticket);
    execute.mockResolvedValueOnce([{created:false,counted:false,retained:true}]);
    await persistSeckillQrScanInTx(tx,event,article);
    execute.mockResolvedValueOnce([{created:true,counted:false,retained:false}]);
    await expect(persistSeckillQrScanInTx(tx,event,article)).rejects.toThrow('storage_unavailable');
    await expect(persistSeckillQrScanInTx(tx,event,{...article,recipient:'other'})).rejects.toThrow('admission_mismatch');
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it('competing deliveries can prepare but only one committed reservation posts the article', async () => {
    const f = fixture();
    const send = vi.fn(async (): Promise<SeckillQrNewsSendResult> => {
      expect(f.state()).toBe('sending'); return {outcome:'accepted'};
    });
    prepare.mockResolvedValue(send);
    await Promise.all([f.process(), f.process()]);
    await f.process();
    expect(f.state()).toBe('accepted');
    expect(send).toHaveBeenCalledOnce();
  });

  it.each(['rejected','unknown'] as const)('retains the terminal %s result across redelivery', async outcome => {
    const f=fixture();
    const send=vi.fn(async (): Promise<SeckillQrNewsSendResult> => outcome==='rejected' ? {outcome,code:45015} : {outcome});
    prepare.mockResolvedValue(send);
    await f.process(); await f.process();
    expect(f.state()).toBe(outcome); expect(send).toHaveBeenCalledOnce();
  });

  it('releases only a definitely unsent attempt for a later retry', async () => {
    const f=fixture();
    prepare.mockResolvedValueOnce(async () => ({outcome:'not_submitted'})).mockResolvedValueOnce(async () => ({outcome:'accepted'}));
    await expect(f.process()).rejects.toThrow('not_submitted');
    expect(f.state()).toBe('pending');
    await f.process(); expect(f.state()).toBe('accepted');
  });

  it('holds an uncertain reservation without calling the provider', async () => {
    const f=fixture(),send=vi.fn(async (): Promise<SeckillQrNewsSendResult> => ({outcome:'accepted'}));
    prepare.mockResolvedValue(send); f.flags.loseReservationReply=true;
    await expect(f.process()).rejects.toThrow('commit acknowledgement lost');
    await f.process();
    expect(f.state()).toBe('sending'); expect(send).not.toHaveBeenCalled();
  });

  it('never resubmits after losing the database acknowledgement of a provider success', async () => {
    const f=fixture(),send=vi.fn(async (): Promise<SeckillQrNewsSendResult> => ({outcome:'accepted'}));
    prepare.mockResolvedValue(send); f.flags.loseFinish=true;
    await expect(f.process()).rejects.toThrow('storage unavailable');
    await f.process(); expect(send).toHaveBeenCalledOnce();
  });

  it('checks the current expiry and the original issuance before preparing the POST', async () => {
    const f=fixture(); f.flags.expiresAt=queryTime-1;
    await f.process(); expect(f.state()).toBe('skipped'); expect(project).not.toHaveBeenCalled();
    const g=fixture(); project.mockResolvedValueOnce({...article,ticketIssuedAt:queryTime});
    await g.process(); expect(g.state()).toBe('skipped'); expect(prepare).not.toHaveBeenCalled();
  });

  it('binds the lottery snapshot and subscriber to the terminal outbox on both read and reservation', async () => {
    const f = fixture();
    const send = vi.fn(async () => {
      expect(f.state()).toBe('sending');
      return { outcome: 'accepted' } as const;
    });
    prepareFollow.mockResolvedValue(send);
    const follow = () => processSeckillFirstFollowNotice(f.container, f.env, address);
    await Promise.all([follow(), follow()]);
    await follow();
    expect(prepareFollow).toHaveBeenCalledWith(f.container, f.env, followSnapshot);
    expect(send).toHaveBeenCalledOnce();
    expect(prepare).not.toHaveBeenCalled();
    const queries = f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q));
    expect(queries.every(q => q.sql.includes('seckill_qr_first_follow_notice_v1'))).toBe(true);
    for (const q of queries.filter(q => q.sql.includes('wechat_callback_event'))) {
      expect(q.params).toEqual(expect.arrayContaining([site, address.eventId, address.outboxId, address.replayKey]));
      expect(q.sql).toContain('n.subscriber_uid=u.uid');
      expect(q.sql).toContain("e.event_type='subscribe'");
    }
  });

  it('recovers a definitely unsent first-follow attempt and retains an ambiguous POST for reconciliation', async () => {
    const f = fixture();
    const follow = () => processSeckillFirstFollowNotice(f.container, f.env, address);
    const ambiguous = vi.fn(async () => { throw Error('network reset'); });
    prepareFollow.mockResolvedValueOnce(async () => ({outcome: 'not_submitted'})).mockResolvedValue(ambiguous);
    await expect(follow()).rejects.toThrow('not_submitted');
    expect(f.state()).toBe('pending');
    await expect(dispatchPendingSeckillFirstFollowNotices(f.container, f.env)).resolves.toBe(1);
    expect(f.sendBatch).toHaveBeenCalledWith([{body: address, contentType: 'json'}]);
    await follow();
    await follow();
    expect(f.state()).toBe('unknown');
    expect(ambiguous).toHaveBeenCalledOnce();
  });

  it('scans bounded due pending rows and sends only existing callback addresses', async () => {
    const f=fixture(); await expect(dispatchPendingSeckillQrScans(f.container,f.env)).resolves.toBe(1);
    expect(f.sendBatch).toHaveBeenCalledWith([{body:address,contentType:'json'}]);
    const q=dialect.sqlToQuery(f.execute.mock.calls[0][0]).sql;
    expect(q).toContain("WHERE d.state='pending'"); expect(q).toContain('LIMIT 50 FOR UPDATE OF d SKIP LOCKED');
  });

  it.each(['absent','wrong object'])('handles %s 0208 storage on delivery and recovery', async kind => {
    const f = fixture();
    f.flags.installed = kind === 'absent' ? null : false;
    const send = () => processSeckillFirstFollowNotice(f.container, f.env, address);
    const recover = () => dispatchPendingSeckillFirstFollowNotices(f.container, f.env);
    if (kind === 'absent') {
      await expect(send()).resolves.toBeUndefined();
      await expect(recover()).resolves.toBe(0);
    } else {
      await expect(send()).rejects.toThrow('storage_unavailable');
      await expect(recover()).rejects.toThrow('storage_unavailable');
    }
    expect(f.execute.mock.calls.map(([q]) => dialect.sqlToQuery(q).sql).every(q => q.includes('AS installed'))).toBe(true);
    expect(prepareFollow).not.toHaveBeenCalled();
    expect(f.sendBatch).not.toHaveBeenCalled();
  });

  it('leaves uncommissioned environments free of new callback database and queue traffic', async () => {
    const f=fixture(); delete f.env.SECKILL_QR_CALLBACK_SITE_ORIGIN;
    await f.process();
    await processSeckillFirstFollowNotice(f.container, f.env, address);
    await expect(dispatchPendingSeckillFirstFollowNotices(f.container, f.env)).resolves.toBe(0);
    await expect(dispatchPendingSeckillQrScans(f.container,f.env)).resolves.toBe(0);
    expect(f.execute).not.toHaveBeenCalled(); expect(f.select).not.toHaveBeenCalled(); expect(f.sendBatch).not.toHaveBeenCalled();
  });
});
