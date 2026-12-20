import { createHash, createHmac } from 'node:crypto';
import { bucketChildren, bucketListXml, bucketText } from './BucketListXml';

const host='oss-cn-hangzhou.aliyuncs.com';
const unavailable=()=>new Error('oss_bucket_list_unavailable');
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const mac=(key:string|Buffer,value:string)=>createHmac('sha256',key).update(value).digest();

// No bucket, object, resource group, prefix, marker or public-write operation
// may be selected by the caller. OSS GetService returns the account directory.
function headers(accessKey:string,secretKey:string) {
  const timestamp=new Date().toISOString().replace(/[-:]|\.\d{3}/gu,'');
  const date=timestamp.slice(0,8),scope=date+'/cn-hangzhou/oss/aliyun_v4_request';
  const canonical=['GET','/','','host:'+host,'x-oss-content-sha256:UNSIGNED-PAYLOAD',
    'x-oss-date:'+timestamp,'','host','UNSIGNED-PAYLOAD'].join('\n');
  const signingKey=mac(mac(mac(mac('aliyun_v4'+secretKey,date),'cn-hangzhou'),'oss'),'aliyun_v4_request');
  const signature=Buffer.from(mac(signingKey,['OSS4-HMAC-SHA256',timestamp,scope,hash(canonical)].join('\n'))).toString('hex');
  return {
    'x-oss-date':timestamp,'x-oss-content-sha256':'UNSIGNED-PAYLOAD',
    Authorization:`OSS4-HMAC-SHA256 Credential=${accessKey}/${scope}, AdditionalHeaders=host, Signature=${signature}`,
  };
}

export async function listOssBuckets(accessKey:string,secretKey:string,signal:AbortSignal,fetcher:typeof fetch=fetch) {
  try {
    if(!/^[a-zA-Z0-9]{8,128}$/u.test(accessKey) || !/^[!-~]{8,256}$/u.test(secretKey))throw unavailable();
    signal.throwIfAborted();
    const response=await fetcher('https://'+host+'/',{method:'GET',headers:headers(accessKey,secretKey),redirect:'error',signal});
    const root=await bucketListXml(response,'ListAllMyBucketsResult');
    signal.throwIfAborted();
    const owner=bucketText(root,'Owner','ID'),truncated=bucketText(root,'IsTruncated');
    const buckets=bucketChildren(root,'Buckets','Bucket');
    // An unfiltered complete response normally omits all pagination markers.
    if(!owner || !/^\d{1,32}$/u.test(owner) || (truncated!==undefined && truncated!=='false') ||
      ['Prefix','Marker','NextMarker'].some(name=>bucketText(root,name)) ||
      (bucketText(root,'MaxKeys')!==undefined && truncated!=='false') ||
      root.children.some(item=>!['Owner','Buckets','Prefix','Marker','NextMarker','MaxKeys','IsTruncated'].includes(item.name)) ||
      bucketChildren(root,'Buckets')[0]?.children.length!==buckets.length ||
      !buckets.length || buckets.length>1000)throw unavailable();
    const seen=new Set<string>();
    return buckets.map(bucket=>{
      const name=bucketText(bucket,'Name'),location=bucketText(bucket,'Location'),region=bucketText(bucket,'Region');
      if(!name || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u.test(name) || seen.has(name) ||
        !location || !/^oss-[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(location) || location.length>63 ||
        (region!==undefined && location!=='oss-'+region))throw unavailable();
      seen.add(name);
      return {name,region:location};
    });
  }catch{throw unavailable();}
}
