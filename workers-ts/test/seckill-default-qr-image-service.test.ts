import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/lib/di';
import type { Env } from '../src/env';
import { publishSeckillDefaultQrImage, type SeckillDefaultQrImageReadReceipt } from '../src/services/activity/SeckillDefaultQrImageService';
import { AttachmentService } from '../src/services/system/AttachmentService';

type Query = { query:string; params:unknown[] };
type Row = Record<string, unknown>;
type StoredObject = { key:string; size:number; bytes:Uint8Array; httpMetadata:R2HTTPMetadata; customMetadata:Record<string,string> };
type Fail = 'insert'|'canonical'|'cache'|'unknown-commit'|'foreign-origin'|'put-conflict'|'catalog';
const md5 = (pwd:string) => createHash('md5').update(pwd).digest('hex');
const APP_KEY='synthetic-seckill-attachment-signing-test-key';
const activeActor = {uid:11,authVersion:md5('account-password-version'),expiresAt:2_100_000_000};
const anonymous={uid:0,authVersion:'',expiresAt:0};
const read:SeckillDefaultQrImageReadReceipt={
  activityId:20,baseProductId:70,ownerType:2,ownerRelationId:13, actor:activeActor,
  request:{timeId:8,time:'08:00',status:'2',isWechat:false,isSsl:true},
  shareQrcodeTruthy:false,admittedSiteOrigin:'http://shop.example/',
};

// Actual parameterized SQL and generated PNG / real existing AttachmentService
// signer+reader, with synthetic transactions and in-memory R2 only. The
// candidate DDL, role, physical PG locks/races and provider I/O are not run.
function fixture() {
  const queries:Query[]=[], events:string[]=[], objects=new Map<string,StoredObject>(), account=new Map([[11,'account-password-version']]);
  let winner:Row|null=null, attachment:Row|null=null, inTx=false, nextId=101, fail:Fail|undefined;
  let liveOwner={activityId:20,baseProductId:70,ownerType:2,ownerRelationId:13}, liveTenant=true, visible=true, parentId=0;
  let forcedMiss=false, afterGet:(()=>void)|undefined;
  const raw=(rows:Row[])=>({rows:rows as unknown as unknown[][]});
  const tx=drizzle(async (query,parameters)=>{
    expect(inTx).toBe(true);
    const params=[...parameters]; queries.push({query,params});
    if (/^SET /i.test(query)) return raw([]);
    if (query.includes('pg_catalog.pg_class')) {events.push('catalog'); return raw([{safe:fail!=='catalog'}]);}
    if (query.includes('pg_advisory_xact_lock')) { events.push('activity-lock'); return raw([]); }
    if (query.includes('FROM ONLY public.store_seckill')) {
      events.push('live-product'); return raw(visible && liveOwner.activityId===params[0]?[{...liveOwner,parentId,productType:0}]:[]);
    }
    if (query.includes('FROM ONLY public.store_product WHERE')) {
      events.push('live-parent');return raw(parentId===params[0]?[{id:parentId}]:[]);
    }
    if (query.includes('FROM ONLY public.system_supplier')||query.includes('FROM ONLY public.system_store')) {
      events.push('live-tenant'); return raw(liveTenant&&liveOwner.ownerRelationId===params[0]?[{id:params[0]}]:[]);
    }
    if (query.includes('FROM ONLY public."user"')) {
      events.push('live-account'); const uid=params[0] as number,pwd=account.get(uid);
      return raw(pwd?[{uid,pwd}]:[]);
    }
    if (query.includes('FROM ONLY public.seckill_default_qr_image_v1')) {
      const miss=forcedMiss; forcedMiss=false; events.push('cache-read');
      return raw(!miss&&winner&&winner.activityId===params[0]?[{...winner}]:[]);
    }
    if (query.includes('FROM ONLY public.system_attachment')) {
      events.push('attachment-read');
      return raw(attachment&&attachment.attachmentId===params[0]?[{...attachment}]:[]);
    }
    if (query.startsWith('INSERT INTO public.system_attachment')) {
      events.push('attachment-write'); if (fail==='insert') throw new Error('synthetic attachment insert failure');
      const [moduleType,name,realName,attSize,attachmentTime]=params;
      attachment={attachmentId:nextId++,attachmentType:1,attachmentRelationId:0,moduleType,fileType:1,imageType:8,pid:0,
        name,attDir:'',sattDir:'',realName,attSize:String(attSize)+' ',mime:'image/png ',attachmentTime,scanToken:''};
      return raw([{attachmentId:attachment.attachmentId}]);
    }
    if (query.startsWith('UPDATE ONLY public.system_attachment')) {
      events.push('attachment-canonical'); if (fail==='canonical') throw new Error('synthetic canonical update failure');
      const [attDir,sattDir,id,name]=params;
      if (!attachment||attachment.attachmentId!==id||attachment.name!==name) return raw([]);
      attachment={...attachment,attDir,sattDir};return raw([{...attachment}]);
    }
    if (query.startsWith('INSERT INTO public.seckill_default_qr_image_v1')) {
      events.push('cache-write');
      if (fail==='cache') throw new Error('synthetic cache insert failure');
      if (winner) throw new Error('synthetic activity primary-key conflict');
      const keys=['activityId','baseProductId','ownerType','ownerRelationId','winnerUid','winnerTime','winnerStatus','ssl','siteOrigin',
        'destination','legacyName','objectKey','attachmentId','sha256','byteLength','createdAt'];
      winner=Object.fromEntries(keys.map((key,i)=>[key,params[i]]));return raw([{...winner}]);
    }
    throw new Error(`Unexpected SQL: ${query}`);
  });
  const transaction=vi.fn(async(operation:(db:unknown)=>Promise<unknown>)=>{
    expect(inTx).toBe(false); inTx=true; events.push('begin');
    const before={ winner: winner&&{...winner},attachment: attachment&&{...attachment} };
    let finished=false;
    try {
      const result=await operation(tx); finished=true; events.push('commit');
      if (fail==='unknown-commit' && !before.winner && winner) {fail=undefined;throw new Error('synthetic lost commit response');}
      return result;
    } catch(error) {
      if (!finished) {winner=before.winner;attachment=before.attachment;events.push('rollback');}
      throw error;
    } finally {inTx=false;}
  });
  const bucket={
    put:vi.fn(async(key:string,value:Uint8Array,options:R2PutOptions)=>{
      expect(inTx).toBe(false); events.push('r2-put');
      expect(options.onlyIf).toEqual({etagDoesNotMatch:'*'});
      expect(options.sha256).toBe(createHash('sha256').update(value).digest('hex'));
      if (fail==='put-conflict'||objects.has(key)) return null;
      const o={key,size:value.length,bytes:new Uint8Array(value),httpMetadata:options.httpMetadata as R2HTTPMetadata,customMetadata:options.customMetadata!};
      objects.set(key,o);return {...o};
    }),
    get:vi.fn(async(key:string)=>{
      expect(inTx).toBe(false);events.push('r2-get');
      const object=objects.get(key); if (!object) return null;
      const bytes=new Uint8Array(object.bytes), body=new Response(bytes).body;
      afterGet?.();
      return {...object,body,etag:'fake',httpEtag:'fake',writeHttpMetadata:(h:Headers)=>{
        h.set('Content-Type',object.httpMetadata.contentType!);h.set('Content-Disposition',object.httpMetadata.contentDisposition!);
        h.set('Cache-Control',object.httpMetadata.cacheControl!);
      }};
    }),
    delete:vi.fn(async(key:string)=>{expect(inTx).toBe(false);events.push('r2-delete');objects.delete(key);}),
  };
  // Existing signed asset GET reads only the attachment key from actual DB.
  const reader=drizzle(async(query,params)=>{
    expect(query).toContain('system_attachment');
    return {rows:attachment&&params[0]===attachment.attachmentId&&attachment.imageType===8?[[attachment.name]]:[]};
  });
  const env={APP_KEY,PUBLIC_H5_ORIGIN:'https://shop.example',ASSETS_BUCKET:bucket} as unknown as Env;
  const container={db:{transaction}} as unknown as Container;
  return {container,env,bucket,objects,account,queries,events,reader: new AttachmentService({db:reader} as unknown as Container,env),
    winner:()=>winner,attachment:()=>attachment,setFail:(v:Fail|undefined)=>{fail=v;},forceMiss:()=>{forcedMiss=true;},
    setOwner:(v:typeof liveOwner)=>{liveOwner=v;},setTenant:(v:boolean)=>{liveTenant=v;},setVisible:(v:boolean)=>{visible=v;},
    setParent:(v:number)=>{parentId=v;},
    afterGet:(v:()=>void)=>{afterGet=v;}};
}

describe('default seckill website QR image persistence candidate',()=>{
  it('stores generated PNG bytes, exact source owner and attachment, then serves via the actual existing signed asset reader',async()=>{
    const f=fixture(), result=await publishSeckillDefaultQrImage(f.container,f.env,read);
    expect(result).toMatchObject({attachmentId:101,reused:false});
    expect(f.winner()).toMatchObject({activityId:20,baseProductId:70,ownerType:2,ownerRelationId:13,winnerUid:11,
      winnerTime:'08:00',winnerStatus:'2',destination:'https://shop.example/pages/activity/goods_seckill_details/index?id=20&spid=11&time=08%3A00&status=2',
      legacyName:'20_product_seckill_detail_wap.jpg',attachmentId:101});
    expect(f.attachment()).toMatchObject({attachmentType:1,attachmentRelationId:0,moduleType:7,imageType:8,fileType:1,pid:0,
      attDir:'/api/assets/101',sattDir:'/api/assets/101',realName:'20_product_seckill_detail_wap.jpg'});
    const object=[...f.objects.values()][0];
    expect(object.key).toMatch(/^attachments\/seckill-qr\/20\/[0-9a-f-]{36}\.png$/u);
    expect([...object.bytes.subarray(0,8)]).toEqual([137,80,78,71,13,10,26,10]);
    expect(object.customMetadata).toMatchObject({sourceActivityId:'20',sourceBaseProductId:'70',sourceOwnerType:'2',sourceOwnerId:'13'});
    expect(createHash('sha256').update(object.bytes).digest('hex')).toBe(f.winner()!.sha256);
    const path=new URL(result.code_base,'https://api.example');
    expect(path.pathname).toBe('/api/assets/101');
    const expires=path.searchParams.get('expires')!, signature=path.searchParams.get('signature')!;
    expect(signature).toBe(createHmac('sha256',APP_KEY).update(`GET\n/api/assets/101\n${expires}`).digest('base64url'));
    const served=await f.reader.getSignedAsset('101',expires,signature);
    expect(served.response.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await served.response.arrayBuffer())).toEqual(object.bytes);
    expect(f.events.indexOf('r2-put')).toBeLessThan(f.events.indexOf('attachment-write'));
    expect(f.events.indexOf('activity-lock')).toBeLessThan(f.events.indexOf('attachment-write'));
    expect(f.events.indexOf('cache-write')).toBeLessThan(f.events.indexOf('r2-get'));
    expect(f.queries.some(q=>q.query.includes('FOR SHARE OF a,p'))).toBe(true);
  });

  it('reuses the activity-only first winner for anonymous or a different requester uid/time/status/SSL',async()=>{
    const f=fixture(), first=await publishSeckillDefaultQrImage(f.container,f.env,read), snapshot={...f.winner()};
    const next=await publishSeckillDefaultQrImage(f.container,f.env,{...read,actor:anonymous,
      request:{...read.request,time:'23:00',status:'0',isSsl:false}});
    expect(next).toMatchObject({attachmentId:first.attachmentId,reused:true});
    expect(f.winner()).toEqual(snapshot);expect(f.objects.size).toBe(1);expect(f.bucket.put).toHaveBeenCalledTimes(1);
    expect(f.queries.filter(q=>q.query.includes('INSERT INTO public.system_attachment'))).toHaveLength(1);
  });

  it('allows a legitimate anonymous first winner and locks persisted store and base parent identities before install',async()=>{
    const f=fixture();f.setOwner({...read,ownerType:1,ownerRelationId:5});f.setParent(99);
    const result=await publishSeckillDefaultQrImage(f.container,f.env,{...read,ownerType:1,ownerRelationId:5,actor:anonymous});
    expect(result).toMatchObject({attachmentId:101,reused:false});
    expect(f.winner()).toMatchObject({ownerType:1,ownerRelationId:5,winnerUid:0});
    expect(f.events).not.toContain('live-account');
    const store=f.queries.find(q=>q.query.includes('FROM ONLY public.system_store')&&q.query.includes('FOR SHARE'))!;
    expect(store.query).toContain('is_store=1');expect(store.params).toEqual([5]);
    const parent=f.queries.find(q=>q.query.includes('FROM ONLY public.store_product WHERE'))!;
    expect(parent.query).toContain('FOR SHARE');expect(parent.params).toEqual([99,0]);
  });

  it('discards a confirmed losing staging object when cache is won before the write transaction',async()=>{
    const f=fixture();const first=await publishSeckillDefaultQrImage(f.container,f.env,read), original=[...f.objects.keys()][0];
    f.forceMiss();
    const next=await publishSeckillDefaultQrImage(f.container,f.env,{...read,actor:anonymous});
    expect(next).toMatchObject({reused:true,attachmentId:first.attachmentId});
    expect([...f.objects.keys()]).toEqual([original]);expect(f.bucket.put).toHaveBeenCalledTimes(2);
    expect(f.bucket.delete).toHaveBeenCalledTimes(1);expect(f.bucket.delete.mock.calls[0][0]).not.toBe(original);
  });

  it.each(['insert','canonical','cache'] as const)('rolls back incomplete SQL and deletes only its staged object: %s', async fail=>{
    const f=fixture();f.setFail(fail);
    // Drizzle wraps the synthetic driver failure with the failed query and
    // preserves the rejection; verify rollback and object ownership below.
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('Failed query');
    expect(f.winner()).toBeNull();expect(f.attachment()).toBeNull();expect(f.objects.size).toBe(0);
    expect(f.events).toContain('rollback');expect(f.bucket.delete).toHaveBeenCalledTimes(1);
  });

  it('retains potentially committed R2 object after lost commit acknowledgement and retry reuses the durable row',async()=>{
    const f=fixture();f.setFail('unknown-commit');
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('lost commit');
    expect(f.objects.size).toBe(1);expect(f.bucket.delete).not.toHaveBeenCalled();expect(f.winner()).not.toBeNull();
    expect(await publishSeckillDefaultQrImage(f.container,f.env,read)).toMatchObject({attachmentId:101,reused:true});
    expect(f.bucket.put).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite/delete if the random conditional object key is not acquired',async()=>{
    const f=fixture();f.setFail('put-conflict');
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('二维码');
    expect(f.bucket.delete).not.toHaveBeenCalled();expect(f.winner()).toBeNull();expect(f.attachment()).toBeNull();
  });

  it('fails closed for a mismatched deployment origin, WeChat temp branch, unauthorized tenant or stale account',async()=>{
    const f=fixture();
    await expect(publishSeckillDefaultQrImage(f.container,f.env,{...read,admittedSiteOrigin:'https://else.example'})).rejects.toThrow('二维码');
    await expect(publishSeckillDefaultQrImage(f.container,f.env,{...read,shareQrcodeTruthy:true,
      request:{...read.request,isWechat:true}})).rejects.toThrow('不是网站');
    await expect(publishSeckillDefaultQrImage(f.container,f.env,{...read,ownerRelationId:12})).rejects.toThrow('归属');
    await expect(publishSeckillDefaultQrImage(f.container,f.env,{...read,actor:{...activeActor,authVersion:'0'.repeat(32)}})).rejects.toThrow('登录状态');
    f.setTenant(false);await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('归属');
    expect(f.objects.size).toBe(0);expect(f.bucket.put).not.toHaveBeenCalled();
  });

  it('never signs cached metadata after current source changes or corrupted/missing R2 bytes',async()=>{
    const f=fixture();await publishSeckillDefaultQrImage(f.container,f.env,read);
    f.setOwner({...read,ownerRelationId:14});
    await expect(publishSeckillDefaultQrImage(f.container,f.env,{...read,ownerRelationId:14})).rejects.toThrow('二维码');
    f.setOwner({...read,ownerRelationId:13});
    const object=[...f.objects.values()][0],saved=new Uint8Array(object.bytes);object.bytes[20]^=1;
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('二维码');
    object.bytes=saved;object.customMetadata.sourceOwnerId='999';
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('二维码');
    object.customMetadata.sourceOwnerId='13';f.objects.clear();
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('二维码');
    expect(f.bucket.put).toHaveBeenCalledTimes(1);expect(f.bucket.delete).not.toHaveBeenCalled();
  });

  it('rechecks live authorization after R2 read before minting a short-lived bearer URL',async()=>{
    const f=fixture();
    f.afterGet(()=>f.account.delete(11));
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('重新登录');
    expect(f.objects.size).toBe(1);expect(f.winner()).not.toBeNull();expect(f.bucket.delete).not.toHaveBeenCalled();
  });

  it('requires the physical table candidate and does not silently adopt a legacy filename',async()=>{
    const f=fixture();f.setFail('catalog');
    await expect(publishSeckillDefaultQrImage(f.container,f.env,read)).rejects.toThrow('二维码');
    expect(f.bucket.put).not.toHaveBeenCalled();
    const ddl=readFileSync(new NodeURL('../src/migrations/maintenance/0205_seckill_default_qr_image.sql',import.meta.url),'utf8');
    expect(ddl).toContain('activity_id integer PRIMARY KEY');
    expect(ddl).toContain('REFERENCES public.system_attachment(att_id) ON DELETE RESTRICT');
    expect(ddl).toContain('BEFORE UPDATE OR DELETE ON public.seckill_default_qr_image_v1');
    expect(ddl).toContain('REVOKE ALL ON TABLE public.seckill_default_qr_image_v1 FROM PUBLIC');
    expect(ddl).not.toMatch(/^GRANT\s/im);
  });
});
