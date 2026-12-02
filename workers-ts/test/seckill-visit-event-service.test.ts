import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { createHash } from 'node:crypto';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/lib/di';
import { seckillVisitEvent } from '../src/models/schema/seckill_visit_event';
import { captureSeckillVisitMessage, consumeSeckillVisitEvent, createSeckillVisitEvent,
  listPendingSeckillVisitMessages, listPendingSeckillVisitPage } from '../src/services/activity/SeckillVisitEventService';
import type { SeckillVisitWriteResult } from '../src/services/activity/SeckillVisitService';

type Receipt = { eventId: string; uid: number; activityId: number; baseProductId: number; createdAt: number;
  state: 'pending' | 'processed'; processedAt: number | null; result: SeckillVisitWriteResult | null };
type Visit = { id: number; productId: number; productType: string; cateId: number; type: string;
  uid: number; count: number; content: string; addTime: number };
type Log = { id: number; type: string; productId: number; uid: number; visitNum: number; addTime: number };
type Query = { sql: string; params: unknown[] };

// Actual producer/consumer and legacy writer SQL with pg-proxy. Transactions,
// row/advisory lock behavior, constraint and trigger behavior are synthetic;
// these tests do not execute the candidate SQL migration or establish native
// concurrency/crash safety, role authorization, or actual receipt provenance.
function fixture(options: { catalogSafe?: boolean; failAt?: 'create' | 'mark' | 'legacy' | 'wrong-mark' } = {}) {
  let receipts = new Map<string, Receipt>(), visits: Visit[] = [], logs: Log[] = [];
  let failAt = options.failAt, inTx = false;
  const queries: Query[] = [], events: string[] = [];
  const raw = (rows: Record<string, unknown>[]) => ({ rows: rows as unknown as unknown[][] });
  const tx = drizzle(async (query, parameters) => {
    expect(inTx).toBe(true);
    const params = [...parameters]; queries.push({ sql: query, params });
    if (/^SET /i.test(query)) return { rows: [] };
    if (/^INSERT INTO public\.seckill_visit_event_v1/i.test(query)) {
      events.push('create-event');
      if (failAt === 'create') throw new Error('synthetic receipt insert error');
      const [eventId,uid,activityId,baseProductId,createdAt] = params as [string,number,number,number,number];
      if (receipts.has(eventId)) throw new Error('synthetic primary-key conflict');
      const row: Receipt = { eventId,uid,activityId,baseProductId,createdAt,state:'pending',processedAt:null,result:null };
      receipts.set(eventId, row); return raw([{ ...row }]);
    }
    if (/FROM ONLY public\.seckill_visit_event_v1/i.test(query) && /FOR UPDATE/i.test(query)) {
      events.push('lock-receipt');
      const row = receipts.get(params[0] as string); return raw(row ? [{ ...row }] : []);
    }
    if (/FROM ONLY public\.seckill_visit_event_v1/i.test(query) && /ORDER BY/i.test(query)) {
      events.push('scan-pending');
      if (query.includes('created_at AS "createdAt"')) {
        const keyset = params.length === 3;
        const [createdAt, eventId, limit]: [number,string,number] = keyset ? params as [number,string,number] : [0,'',params[0] as number];
        return raw([...receipts.values()].filter(row => row.state === 'pending' && (!keyset || row.createdAt > createdAt ||
          row.createdAt === createdAt && row.eventId > eventId)).sort((a,b) => a.createdAt-b.createdAt || a.eventId.localeCompare(b.eventId))
          .slice(0, limit).map(row => ({ createdAt: row.createdAt, eventId: row.eventId })));
      }
      return raw([...receipts.values()].filter(row => row.state === 'pending').sort((a,b) => a.createdAt-b.createdAt || a.eventId.localeCompare(b.eventId))
        .slice(0, params[0] as number).map(row => ({ eventId: row.eventId })));
    }
    if (/pg_catalog\.pg_class/i.test(query)) { events.push('source-table-check'); return raw([{ safe: options.catalogSafe ?? true }]); }
    if (/current_setting/i.test(query)) { events.push('legacy-write-mode'); return { rows: [[true]] }; }
    if (/pg_advisory_xact_lock/i.test(query)) { events.push('scope-lock'); return { rows: [] }; }
    if (/^insert into "store_product_log"/i.test(query)) {
      events.push('log');
      if (failAt === 'legacy') throw new Error('synthetic legacy log write error');
      const [type,productId,uid,visitNum,addTime] = params as [string,number,number,number,number];
      const id = logs.length + 1; logs.push({ id,type,productId,uid,visitNum,addTime }); return { rows: [[id]] };
    }
    if (/^select .* from "store_visit"/i.test(query)) {
      events.push('read-aggregate');
      const [uid,productId,productType,limit] = params;
      return { rows: visits.filter(row => row.uid===uid && row.productId===productId && row.productType===productType)
        .slice(0, limit as number).map(row => [row.id,row.count,row.addTime]) };
    }
    if (/^insert into "store_visit"/i.test(query)) {
      events.push('insert-aggregate');
      const [productId,productType,cateId,type,uid,count,content,addTime] = params as [number,string,number,string,number,number,string,number];
      const id = visits.length + 1; visits.push({ id,productId,productType,cateId,type,uid,count,content,addTime }); return { rows: [[id]] };
    }
    if (/^update "store_visit"/i.test(query)) {
      events.push('update-aggregate');
      const [count,addTime,uid,productId,productType,id] = params;
      const row = visits.find(r => r.uid===uid && r.productId===productId && r.productType===productType && r.id===id);
      if (!row) return { rows: [] };
      visits = visits.map(r => r===row ? { ...r,count:count as number,addTime:addTime as number } : r); return { rows: [[row.id]] };
    }
    if (/^UPDATE ONLY public\.seckill_visit_event_v1/i.test(query)) {
      events.push('mark-processed');
      if (failAt === 'mark') throw new Error('synthetic processed marker failure');
      const [processedAt,result,eventId,uid,activityId,baseProductId,createdAt] = params as
        [number,SeckillVisitWriteResult,string,number,number,number,number];
      const current = receipts.get(eventId);
      if (!current || current.state!=='pending' || current.uid!==uid || current.activityId!==activityId ||
          current.baseProductId!==baseProductId || current.createdAt!==createdAt) return raw([]);
      const row: Receipt = { ...current,state:'processed',processedAt,result };
      receipts.set(eventId,row);
      return raw([{ ...row, ...(failAt==='wrong-mark' ? { baseProductId:baseProductId+1 } : {}) }]);
    }
    throw new Error(`Unexpected synthetic query: ${query}`);
  });
  const transaction = vi.fn(async (operation: (db: unknown) => Promise<unknown>) => {
    expect(inTx).toBe(false); inTx = true; events.push('begin');
    const before = { receipts: new Map(receipts), visits: [...visits], logs: [...logs] };
    try { const result = await operation(tx); events.push('commit'); return result; }
    catch (error) { receipts=before.receipts; visits=before.visits; logs=before.logs; events.push('rollback'); throw error; }
    finally { inTx=false; }
  });
  return { container: { db: { transaction } } as unknown as Container, transaction, queries, events,
    receipts: () => receipts, visits: () => visits, logs: () => logs,
    setFailure: (value: typeof failAt) => { failAt=value; } };
}

const read = Object.freeze({ uid:0, activityId:20, baseProductId:70 });
const at = (value: number) => () => value;

describe('durable seckill visit candidate', () => {
  it('creates a fresh opaque server UUID only after storing the successful-read identities', async () => {
    const f=fixture(), message=await createSeckillVisitEvent(f.container,read,at(100));
    expect(message.eventId).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u);
    expect(Object.keys(message)).toEqual(['action','eventId']); expect(Object.isFrozen(message)).toBe(true);
    expect(f.receipts().get(message.eventId)).toEqual({ ...read,eventId:message.eventId,createdAt:100,state:'pending',processedAt:null,result:null });
    expect(f.events).toEqual(['begin','create-event','commit']); expect(f.logs()).toEqual([]); expect(f.visits()).toEqual([]);
    const create=f.queries.find(q=>q.sql.includes('INSERT INTO public.seckill_visit_event_v1'))!;
    expect(create.params).toEqual([message.eventId,0,20,70,100]);
    expect(await listPendingSeckillVisitMessages(f.container,1)).toEqual([message]);
    // Crash before dispatch leaves pending; no synthetic "sent" marker.
    expect(f.receipts().get(message.eventId)?.state).toBe('pending');
  });

  it('processes UID zero with locked receipt then same transaction legacy writes and marker, and retry is inert', async () => {
    const f=fixture(), message=await createSeckillVisitEvent(f.container,read,at(100));
    const clock=vi.fn().mockReturnValueOnce(130).mockReturnValueOnce(131).mockReturnValueOnce(132);
    expect(await consumeSeckillVisitEvent(f.container,message,clock)).toEqual({ outcome:'processed',result:'inserted' });
    expect(f.events.slice(3)).toEqual(['begin','lock-receipt','source-table-check','legacy-write-mode','scope-lock','log','read-aggregate','insert-aggregate','mark-processed','commit']);
    expect(f.logs()).toEqual([{ id:1,type:'visit',productId:70,uid:0,visitNum:1,addTime:130 }]);
    expect(f.visits()).toEqual([{ id:1,productId:20,productType:'seckill',cateId:70,type:'view',uid:0,count:1,content:'',addTime:131 }]);
    expect(f.receipts().get(message.eventId)).toMatchObject({ ...read,state:'processed',processedAt:132,result:'inserted' });
    const select=f.queries.find(q=>q.sql.includes('FROM ONLY public.seckill_visit_event_v1')&&q.sql.includes('FOR UPDATE'))!;
    expect(select.params).toEqual([message.eventId]);
    const mark=f.queries.find(q=>q.sql.includes('UPDATE ONLY public.seckill_visit_event_v1'))!;
    expect(mark.params).toEqual([132,'inserted',message.eventId,0,20,70,100]);
    expect(mark.sql).toContain("state='pending' AND processed_at IS NULL AND result IS NULL");
    const noClock=vi.fn(()=>{throw new Error('duplicate should not read clock');});
    expect(await consumeSeckillVisitEvent(f.container,message,noClock)).toEqual({ outcome:'already_processed',result:'inserted' });
    expect(noClock).not.toHaveBeenCalled(); expect(f.logs()).toHaveLength(1); expect(f.visits()).toHaveLength(1);
    expect(f.events.slice(-3)).toEqual(['begin','lock-receipt','commit']);
    expect(await listPendingSeckillVisitMessages(f.container)).toEqual([]);
  });

  it('different admitted reads create different events; a throttled aggregate still processes the second log once', async () => {
    const f=fixture(), a=await createSeckillVisitEvent(f.container,read,at(100));
    const b=await createSeckillVisitEvent(f.container,read,at(101));
    expect(a.eventId).not.toBe(b.eventId);
    expect(await consumeSeckillVisitEvent(f.container,a,at(130))).toEqual({ outcome:'processed',result:'inserted' });
    expect(await consumeSeckillVisitEvent(f.container,b,at(150))).toEqual({ outcome:'processed',result:'throttled' });
    expect(f.logs().map(r=>r.productId)).toEqual([70,70]); expect(f.visits()[0]?.count).toBe(1);
    expect(f.receipts().get(b.eventId)).toMatchObject({ ...read,state:'processed',processedAt:150,result:'throttled' });
    expect(await consumeSeckillVisitEvent(f.container,b,at(170))).toEqual({ outcome:'already_processed',result:'throttled' });
    expect(f.logs()).toHaveLength(2); expect(f.visits()[0]?.addTime).toBe(130);
  });

  it.each(['legacy','mark','wrong-mark'] as const)('rolls back %s failure and retries from pending without duplicate logs', async failAt => {
    const f=fixture(), message=await createSeckillVisitEvent(f.container,read,at(100));
    f.setFailure(failAt);
    await expect(consumeSeckillVisitEvent(f.container,message,at(130))).rejects.toThrow();
    expect(f.receipts().get(message.eventId)).toMatchObject({ state:'pending',processedAt:null,result:null });
    expect(f.logs()).toEqual([]); expect(f.visits()).toEqual([]); expect(f.events.at(-1)).toBe('rollback');
    f.setFailure(undefined);
    expect(await consumeSeckillVisitEvent(f.container,message,at(131))).toEqual({ outcome:'processed',result:'inserted' });
    expect(f.logs()).toHaveLength(1); expect(f.visits()).toHaveLength(1);
    expect(f.receipts().get(message.eventId)).toMatchObject({ state:'processed',processedAt:131,result:'inserted' });
  });

  it('rejects source table substitution before legacy mutations, and an uncommitted receipt creation returns no message', async () => {
    const f=fixture({ catalogSafe:false }), message=await createSeckillVisitEvent(f.container,read,at(100));
    await expect(consumeSeckillVisitEvent(f.container,message,at(130))).rejects.toThrow('目标表无效');
    expect(f.events.slice(-4)).toEqual(['begin','lock-receipt','source-table-check','rollback']);
    expect(f.logs()).toEqual([]); expect(f.receipts().get(message.eventId)?.state).toBe('pending');
    const noReceipt=fixture({failAt:'create'});
    await expect(createSeckillVisitEvent(noReceipt.container,read,at(100))).rejects.toThrow();
    expect(noReceipt.receipts().size).toBe(0); expect(noReceipt.events.at(-1)).toBe('rollback');
  });

  it('rejects missing or malformed stored receipts, never inferring a current activity or user', async () => {
    const f=fixture(), message=await createSeckillVisitEvent(f.container,read,at(100));
    const row=f.receipts().get(message.eventId)!;
    f.receipts().set(message.eventId,{...row,baseProductId:0});
    await expect(consumeSeckillVisitEvent(f.container,message,at(130))).rejects.toThrow();
    f.receipts().delete(message.eventId);
    await expect(consumeSeckillVisitEvent(f.container,message,at(130))).rejects.toThrow();
    expect(f.logs()).toEqual([]); expect(f.visits()).toEqual([]);
    expect(f.queries.some(q=>q.sql.includes('from "store_seckill"')||q.sql.includes('from "user"'))).toBe(false);
  });

  it('recovery is pending-only, oldest-first, and at most the bounded number of opaque IDs', async () => {
    const f=fixture(), newest=await createSeckillVisitEvent(f.container,read,at(110));
    const oldest=await createSeckillVisitEvent(f.container,read,at(100));
    const middle=await createSeckillVisitEvent(f.container,read,at(105));
    expect(await listPendingSeckillVisitMessages(f.container,2)).toEqual([oldest,middle]);
    await consumeSeckillVisitEvent(f.container,oldest,at(140));
    expect(await listPendingSeckillVisitMessages(f.container,2)).toEqual([middle,newest]);
    const scan=f.queries.filter(q=>q.sql.includes('ORDER BY created_at')).at(-1)!;
    expect(scan.params).toEqual([2]); expect(scan.sql).toContain("WHERE state='pending' ORDER BY created_at ASC,event_id ASC LIMIT $1");
    const before=f.queries.length;
    await expect(listPendingSeckillVisitMessages(f.container,0)).rejects.toThrow();
    await expect(listPendingSeckillVisitMessages(f.container,101)).rejects.toThrow();
    expect(f.queries).toHaveLength(before);
  });

  it('keyset recovery advances past an unchanged oldest pending event during a bounded sweep', async () => {
    const f=fixture(), oldest=await createSeckillVisitEvent(f.container,read,at(100));
    const middle=await createSeckillVisitEvent(f.container,read,at(105));
    const newest=await createSeckillVisitEvent(f.container,read,at(110));
    const first=await listPendingSeckillVisitPage(f.container,1);
    expect(first).toEqual({messages:[oldest],next:{createdAt:100,eventId:oldest.eventId}});
    const second=await listPendingSeckillVisitPage(f.container,1,first.next);
    expect(second).toEqual({messages:[middle],next:{createdAt:105,eventId:middle.eventId}});
    const scan=f.queries.filter(q=>q.sql.includes('ORDER BY created_at')).at(-1)!;
    expect(scan.params).toEqual([100,oldest.eventId,2]);
    expect(scan.sql).toContain('(created_at,event_id)>($1,$2::uuid)');
    expect(await listPendingSeckillVisitPage(f.container,1,second.next)).toEqual({messages:[newest],next:null});
    expect(f.receipts().get(oldest.eventId)?.state).toBe('pending');
    expect((await listPendingSeckillVisitPage(f.container,1)).messages).toEqual([oldest]);
    await expect(listPendingSeckillVisitPage(f.container,1,{createdAt:0,eventId:oldest.eventId})).rejects.toThrow();
  });

  it('rejects arbitrary queue fields, caller event IDs and accessors before transactions', async () => {
    const f=fixture(), valid={ action:'processSeckillVisit',eventId:'550e8400-e29b-41d4-a716-446655440000' } as const;
    expect(captureSeckillVisitMessage(valid)).toEqual(valid);
    let getterRan=false;
    const getter={ action:valid.action,get eventId(){getterRan=true;return valid.eventId;} };
    for (const invalid of [null,{},[valid],{...valid,uid:9},{...valid,eventId:'550E8400-E29B-41D4-A716-446655440000'},
      {...valid,eventId:'550e8400-e29b-11d4-a716-446655440000'}, {...valid,action:'anything'},getter]) {
      await expect(consumeSeckillVisitEvent(f.container,invalid,at(100))).rejects.toThrow();
    }
    await expect(createSeckillVisitEvent(f.container,{ ...read,eventId:valid.eventId } as typeof read,at(100))).rejects.toThrow();
    expect(getterRan).toBe(false); expect(f.transaction).not.toHaveBeenCalled();
  });

  it('pins the separate PG16 maintenance DDL to the model and irreversible lifecycle contract', () => {
    const t=getTableConfig(seckillVisitEvent);
    expect(t.name).toBe('seckill_visit_event_v1');
    expect(t.columns.map(c=>c.name)).toEqual(['event_id','uid','activity_id','base_product_id','created_at','state','processed_at','result']);
    expect(t.checks.map(c=>c.name)).toEqual(['sve_v1_key_ck','sve_v1_identity_ck','sve_v1_state_ck']);
    expect(t.indexes.map(i=>i.config.name)).toEqual(['sve_v1_pending_idx']);
    const ddl=readFileSync(new NodeURL('../src/migrations/maintenance/0204_seckill_visit_event.sql',import.meta.url),'utf8');
    expect(createHash('sha256').update(ddl).digest('hex')).toBe('35b7c204178f1c2027f7062fe7e5f15c7232bfdd9403df2d791c30372b8a88a5');
    expect(ddl).toContain('CREATE TABLE public.seckill_visit_event_v1');
    expect(ddl).toContain('REVOKE ALL ON TABLE public.seckill_visit_event_v1 FROM PUBLIC');
    expect(ddl).toContain('BEFORE INSERT OR UPDATE OR DELETE ON public.seckill_visit_event_v1');
    expect(ddl).toContain('BEFORE TRUNCATE ON public.seckill_visit_event_v1');
    expect(ddl).not.toMatch(/(^|\n)\s*GRANT\s|REFERENCES\s/i);
  });
});
