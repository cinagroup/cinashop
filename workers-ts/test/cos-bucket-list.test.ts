import { afterEach, expect, it, vi } from 'vitest';
import { listCosBuckets } from '@/services/system/CosBucketList';

const key='AKIDsynthetic', secret='synthetic-COS-secret';
const first='alpha-1250000000', last='beta-1250000000';
const bucket=(name=first,region='ap-beijing')=>
  '<Bucket><Name>'+name+'</Name><Location>'+region+'</Location><CreationDate>2026-01-01T00:00:00Z</CreationDate></Bucket>';
const page=(buckets:string, marker='', next='', owner='100000000001')=>
  '<?xml version="1.0" encoding="UTF-8"?><ListAllMyBucketsResult>'+
  '<Owner><ID>qcs::cam::uin/'+owner+':uin/'+owner+'</ID><DisplayName>private</DisplayName></Owner>'+
  '<Marker>'+marker+'</Marker><NextMarker>'+next+'</NextMarker><IsTruncated>'+!!next+'</IsTruncated>'+
  '<Buckets>'+buckets+'</Buckets></ListAllMyBucketsResult>';
const clean=page(bucket());
const response=(body:string)=>new Response(body,{headers:{'Content-Type':'application/xml'}});
function fixture(){
  const network=vi.fn<typeof fetch>().mockRejectedValue(Error('unexpected page'));
  const controller=new AbortController(),signal=controller.signal;
  return {network,signal,abort:()=>controller.abort(),load:(id=key,password=secret)=>listCosBuckets(id,password,signal,network)};
}
afterEach(()=>{vi.restoreAllMocks();});

it('signs both the initial and continuation GET and returns only names and regions',async()=>{
  vi.spyOn(Date,'now').mockReturnValue(1800000000000);
  const {network,signal,load}=fixture();
  network.mockResolvedValueOnce(response(page(bucket(),'',first)))
    .mockResolvedValueOnce(response(page(bucket(last,'eu-frankfurt'),first)));
  expect(await load()).toEqual([{name:first,region:'ap-beijing'},{name:last,region:'eu-frankfurt'}]);
  // Known values calculated independently using Python hmac/hashlib.
  const auth='q-sign-algorithm=sha1&q-ak=AKIDsynthetic&q-sign-time=1799999970;1800000060'+
    '&q-key-time=1799999970;1800000060&q-header-list=date;host&q-url-param-list=';
  expect(network).toHaveBeenCalledTimes(2);
  for(const [index,params,query,signature] of [
    [0,'max-keys','max-keys=1000','4132bec7852781b69d9fb1b97472dfb7acb7097b'],
    [1,'marker;max-keys','marker='+first+'&max-keys=1000','16d812eb92e556978f6b8b19b0af22e3b632e1a2'],
  ] as const){
    const [url,init]=network.mock.calls[index];
    expect(url).toBe('https://service.cos.myqcloud.com/?'+query);
    expect(init?.signal).toBe(signal);
    expect(init).toEqual({method:'GET',redirect:'error',signal,headers:{
      Date:'Fri, 15 Jan 2027 08:00:00 GMT',Authorization:auth+params+'&q-signature='+signature,
    }});
  }
});

it('distinguishes an explicitly empty directory from missing or partial XML',async()=>{
  const {network,load}=fixture();
  network.mockResolvedValueOnce(response(page('').replace('<Buckets></Buckets>','<Buckets/>')));
  expect(await load()).toEqual([]);
  for(const xml of [
    clean.replace(/<Buckets>.*<\/Buckets>/u,''),clean.replace('<Buckets>','<Buckets/><Buckets>'),
    page('oops'),page('<Unexpected/>'+bucket()),page(bucket()+'oops'),page(bucket()+bucket()),
    page(bucket(last)+bucket()),page(bucket()+bucket('beta-12345')),page(bucket('bad/name')),
    page(bucket('alpha--1250000000')),page(bucket(first,'../bad')),page(bucket().replace('<Name>','<Name>other</Name><Name>')),
    page(bucket().replace('<Location>','<Location>ap-beijing</Location><Location>')),
    clean.replace('uin/100000000001','uin/999'),clean.replace(/<Owner>.*<\/Owner>/u,''),
    clean.replace('<Marker>','<Marker>x'),clean.replace('false','0'),clean.replace('false','true'),
    clean.replace('<NextMarker>','<NextMarker>x'),clean.replace(/<IsTruncated>.*<\/IsTruncated>/u,''),
    clean.replace('<IsTruncated>','<IsTruncated>false</IsTruncated><IsTruncated>'),
    clean.replace('<Buckets>','<Error>private</Error><Buckets>'),page('', '',first),page(bucket(),'','other'),
    clean.replace('<Owner>','<!DOCTYPE test><Owner>'),
  ]){
    network.mockResolvedValueOnce(response(xml));
    await expect(load()).rejects.toThrow(/^cos_bucket_list_unverified$/u);
  }
});

it('rejects cursor, account and application drift and never returns the first page on failure',async()=>{
  for(const nextPage of [page(bucket(last)),page(bucket(last),first,'','42'),page(bucket(),first),
    page(bucket('beta-1250000001'),first),page('',first),page(bucket(last),first,first)]){
    const {network,load}=fixture();
    network.mockResolvedValueOnce(response(page(bucket(),'',first))).mockResolvedValueOnce(response(nextPage));
    await expect(load()).rejects.toThrow('cos_bucket_list_unverified');
    expect(network).toHaveBeenCalledTimes(2);
  }
});

it('allows exactly 1000 entries but refuses a truncated or oversized catalog',async()=>{
  const {network,load}=fixture();
  const rows=Array.from({length:1001},(_,i)=>bucket('example'+String(i).padStart(4,'0')+'-1250000000'));
  const full=rows.slice(0,1000).join('');
  network.mockResolvedValueOnce(response(page(full)))
    .mockResolvedValueOnce(response(page(full,'','example0999-1250000000')))
    .mockResolvedValueOnce(response(page(rows.join(''))));
  expect(await load()).toHaveLength(1000);
  await expect(load()).rejects.toThrow('cos_bucket_list_unverified');
  await expect(load()).rejects.toThrow('cos_bucket_list_unverified');
  expect(network).toHaveBeenCalledTimes(3);
});

it('refuses invalid credentials, redirects, oversized responses and transport errors without echoing secrets',async()=>{
  const {network,abort,load}=fixture();
  for(const [id,password] of [['bad&id',secret],[key,''],[key,'foo\nbar']])
    await expect(load(id,password)).rejects.toThrow('cos_bucket_list_unverified');
  expect(network).not.toHaveBeenCalled();
  network.mockResolvedValueOnce(new Response(secret,{status:302}))
    .mockResolvedValueOnce(response(clean+' '.repeat(512*1024)))
    .mockRejectedValueOnce(Error(secret));
  for(let i=0;i<3;i++)await expect(load()).rejects.toThrow(/^cos_bucket_list_unverified$/u);
  abort();
  await expect(load()).rejects.toThrow('cos_bucket_list_unverified');
  expect(network).toHaveBeenCalledTimes(3);
});
