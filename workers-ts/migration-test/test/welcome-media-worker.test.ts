import {describe,it,expect,vi} from 'vitest';
import {createWelcomeMediaWorker} from '../../src/services/work/EnterpriseWechatWelcomeMediaWorker';
import {EnterpriseWechatProviderClient} from '../../src/services/work/EnterpriseWechatProviderClient';
const holdId='5f1c15a1-ef82-4614-9ce0-1d40f188e295',requestId='4060a41f-e0e6-4c12-9931-0926727d9a59',markId='07779767-0482-4399-a16b-0b436d8d77bb';
const bytes=new Uint8Array([137,80,78,71,13,10,26,10,0]);
const hex=async (b:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(b))),x=>x.toString(16).padStart(2,'0')).join('');
async function fixture(kind='image'){
 const uploadType=kind==='miniprogram'?'image':kind;
 const selectedBytes=kind==='video'?new Uint8Array([0,0,0,16,102,116,121,112,105,115,111,109]):kind==='file'?new Uint8Array([37,80,68,70,45,49,46,55]):bytes;
 const filename=kind==='video'?'a.mp4':kind==='file'?'a.pdf':'a.png',contentType=kind==='video'?'video/mp4':kind==='file'?'application/pdf':'image/png';
 const assetHash=await hex(selectedBytes), source={kind:'ready',requestId,holdId,eventId:12,corpId:'corp',origin:'inline',sourceSnapshotHash:'a'.repeat(64),authorHash:'a'.repeat(64),attachmentIndex:0,attachmentKind:kind,sourceRef:'/known.png',assetId:'asset1',assetHash,credentialGeneration:'gen1'};
 const order:string[]=[],outcomes:unknown[]=[], fetcher=vi.fn(async(url:URL|string,init?:RequestInit)=>{
  const u=new URL(String(url)); if(u.pathname==='/cgi-bin/gettoken')return Response.json({errcode:0,access_token:'token',expires_in:7200});
  order.push('provider');expect(init?.method).toBe('POST');expect(u.pathname).toBe('/cgi-bin/media/upload');expect(u.searchParams.get('type')).toBe(kind==='miniprogram'?'image':kind);
  return Response.json({errcode:0,type:uploadType,media_id:'media-ok',created_at:1700000000});
 });
 const kv={get:vi.fn(async()=>null),put:vi.fn(async()=>{}),delete:vi.fn(async()=>{})};
 const provider=new EnterpriseWechatProviderClient({CONFIG_KV:kv,WECHAT_WORK_EXTERNAL_CONTACT_SECRET:'secret-for-test'} as never,{corpId:'corp'},fetcher as typeof fetch);
 const transactions={prepare:vi.fn(async()=>{order.push('prepare');return source;}),mark:vi.fn(async()=>{order.push('mark');return {kind:'marked',requestId,markId};}),finish:vi.fn(async(_s,_m,outcome)=>{order.push('finish');outcomes.push(outcome);return {kind:'recorded',holdId,attachmentIndex:0,requestId};})};
 const worker=createWelcomeMediaWorker({transactions,readApprovedAsset:vi.fn(async()=>({filename,contentType,bytes:selectedBytes})),providerFor:vi.fn(async()=>provider)});
 return {source,order,outcomes,transactions,fetcher,worker};
}
describe('fixed media worker with actual provider protocol and fake network',()=>{
 it.each(['image','video','file','miniprogram'])('marks before actual provider client and records %s ACK',async(kind)=>{const f=await fixture(kind);expect(await f.worker.run(holdId,0)).toEqual({kind:'recorded',authorization:'HOLD'});expect(f.order).toEqual(['prepare','mark','provider','finish']);expect(f.outcomes).toEqual([{kind:'ACK',type:kind==='miniprogram'?'image':kind,mediaId:'media-ok',createdAt:1700000000}]);});
 it('does not call provider for held source',async()=>{const f=await fixture();f.transactions.prepare.mockResolvedValueOnce({kind:'hold',holdId,attachmentIndex:0} as never);expect(await f.worker.run(holdId,0)).toEqual({kind:'hold',authorization:'HOLD'});expect(f.fetcher).not.toHaveBeenCalled();});
 it('does not upload when mark COMMIT acknowledgement is lost',async()=>{const f=await fixture();f.transactions.mark.mockRejectedValueOnce(Error('commit uncertain'));await expect(f.worker.run(holdId,0)).rejects.toThrow();expect(f.fetcher).not.toHaveBeenCalled();});
 it('records UNKNOWN after provider transport failure without a second upload',async()=>{const f=await fixture();f.fetcher.mockImplementation(async(url)=>{if(new URL(String(url)).pathname==='/cgi-bin/gettoken')return Response.json({errcode:0,access_token:'token',expires_in:7200});f.order.push('provider');throw Error('network');});expect(await f.worker.run(holdId,0)).toEqual({kind:'hold',authorization:'HOLD'});expect(f.outcomes).toEqual([{kind:'UNKNOWN'}]);expect(f.order.filter(x=>x==='provider')).toHaveLength(1);});
 it('rejects changed asset bytes before marking or provider access',async()=>{const f=await fixture();f.source.assetHash='b'.repeat(64);await expect(f.worker.run(holdId,0)).rejects.toThrow();expect(f.transactions.mark).not.toHaveBeenCalled();expect(f.fetcher).not.toHaveBeenCalled();});
 it('records UNKNOWN without invoking a malformed ACK accessor',async()=>{const f=await fixture();const getter=vi.fn();const bad=Object.defineProperty({type:'image',createdAt:1700000000},'mediaId',{enumerable:true,get:getter});const dependencies={transactions:f.transactions,readApprovedAsset:vi.fn(async()=>({filename:'a.png',contentType:'image/png',bytes})),providerFor:vi.fn(async()=>({uploadTemporaryMedia:vi.fn(async()=>bad)}))};const worker=createWelcomeMediaWorker(dependencies as never);expect(await worker.run(holdId,0)).toEqual({kind:'hold',authorization:'HOLD'});expect(getter).not.toHaveBeenCalled();expect(f.outcomes).toEqual([{kind:'UNKNOWN'}]);});
 it('historical recorded result is not another upload permit',async()=>{const f=await fixture();f.transactions.prepare.mockResolvedValueOnce({kind:'recorded',holdId,attachmentIndex:0,requestId} as never);expect(await f.worker.run(holdId,0)).toEqual({kind:'recorded',authorization:'HOLD'});expect(f.fetcher).not.toHaveBeenCalled();});
});
