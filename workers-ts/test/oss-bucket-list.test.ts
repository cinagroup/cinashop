import {afterEach,expect,it,vi} from 'vitest';
import {listOssBuckets} from '@/services/system/OssBucketList';
import {bucketListXml,bucketText} from '@/services/system/BucketListXml';

const key='syntheticKey123',secret='test-key-for-oss';
const root='ListAllMyBucketsResult';
const row='<Bucket><Name>north-data</Name><Location>oss-cn-shanghai</Location><Region>cn-shanghai</Region></Bucket>';
const list=(rows=row,more='')=>'<?xml version="1.0" encoding="UTF-8"?><'+root+'><Owner><ID>1000012</ID>'+
  '<DisplayName>synthetic &amp; co</DisplayName></Owner>'+more+'<Buckets>'+rows+'</Buckets></'+root+'>';
const signal=new AbortController().signal;
afterEach(()=>{vi.useRealTimers();});
it('signs only a fixed GetService request and projects name and location without disclosing ownership',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-02-03T01:02:03.987Z'));
  const send=vi.fn<typeof fetch>(async()=>new Response(list(row+row.replace('north-data','other-data').replace('<Region>cn-shanghai</Region>',''))));
  expect(await listOssBuckets(key,secret,signal,send)).toEqual([
    {name:'north-data',region:'oss-cn-shanghai'},{name:'other-data',region:'oss-cn-shanghai'}]);
  expect(send).toHaveBeenCalledExactlyOnceWith('https://oss-cn-hangzhou.aliyuncs.com/',{
    method:'GET',redirect:'error',signal,headers:{
      'x-oss-date':'20260203T010203Z','x-oss-content-sha256':'UNSIGNED-PAYLOAD',
      Authorization:'OSS4-HMAC-SHA256 Credential=syntheticKey123/20260203/cn-hangzhou/oss/aliyun_v4_request, AdditionalHeaders=host, '+
        'Signature=5087d615da48c79c3ceeb6235ad4395369d782ad166fc93dc1b02f3c97baead4',
    }});
});
it('rejects ambiguous, scoped, empty or incomplete OSS inventories as a unit',async()=>{
  for(const body of [list(''),list(row+row),list(row+'<Other/>'),list(row.replace('north-data','invalid.name')),
    list(row.replace('</Name>','</Name><Name>other</Name>')),list(row.replace('oss-cn-shanghai','oss-cn-beijing')),
    list(row,'<IsTruncated>true</IsTruncated>'),list(row,'<Marker>old</Marker>'),list(row,'<NextMarker>next</NextMarker>'),
    list(row,'<MaxKeys>1</MaxKeys>'),list(row,'<Prefix>abc</Prefix>'),list(row,'<Buckets/>'),
    list().replace('1000012',''),list(row.repeat(1001)),list().replace('<Owner>','<Owner><ID>1</ID>')]){
    const send=vi.fn<typeof fetch>(async()=>new Response(body));
    await expect(listOssBuckets(key,secret,signal,send)).rejects.toThrow('oss_bucket_list_unavailable');
    expect(send).toHaveBeenCalledTimes(1);
  }
});
it('fails closed for malformed XML, encoding, redirect, declared and streamed sizes and network failure',async()=>{
  const parsed=await bucketListXml(new Response('<root xmlns="https://example.test/"><A/><B>test &amp; co</B></root>'),'root');
  expect(bucketText(parsed,'A')).toBe('');
  expect(bucketText(parsed,'C')).toBeUndefined();
  expect(bucketText(parsed,'B')).toBe('test & co');
  for(const body of ['<root/><root/>','x<root/>','<root></other>','<!DOCTYPE root><root/>',
    '<root attr="123"/>','<root><x>abc<y/></x></root>','<root>&bad;</root>','<root><?pi ?></root>',
    '<root>\u0000</root>','<root>'+('<b>'.repeat(12))+'</root>','<root/>'.padEnd(524289),
    new Uint8Array([255,255])]){
    await expect(bucketListXml(new Response(body),'root')).rejects.toThrow('invalid_bucket_directory');
  }
  for(const response of [new Response(list(),{headers:{'Content-Length':'524289'}}),
    new Response(list(),{status:302}),new Response(list(),{status:206})]){
    await expect(listOssBuckets(key,secret,signal,async()=>response)).rejects.toThrow('oss_bucket_list_unavailable');
  }
  const send=vi.fn<typeof fetch>(async()=>{throw Error(secret);});
  await expect(listOssBuckets(key,secret,signal,send)).rejects.toThrow('oss_bucket_list_unavailable');
  await expect(listOssBuckets(key,secret,AbortSignal.abort(),send)).rejects.toThrow('oss_bucket_list_unavailable');
  expect(send).toHaveBeenCalledTimes(1);
});
