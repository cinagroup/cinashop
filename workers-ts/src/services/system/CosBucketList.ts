import { createHash, createHmac } from 'node:crypto';
import { bucketListXml, bucketText, bucketChildren } from './BucketListXml';

const host = 'service.cos.myqcloud.com';
const maxBuckets = 1000;
const invalid = () => new Error('cos_bucket_list_unverified');
const hmac = (key:string, data:string) => createHmac('sha1',key).update(data).digest('hex');

// COS GET Service and request signature, respectively:
// https://cloud.tencent.com/document/product/436/8291
// https://cloud.tencent.com/document/product/436/7778
function signedPage(accessKey:string, secretKey:string, marker:string) {
  const now = Math.floor(Date.now()/1000);
  const date = new Date(now*1000).toUTCString();
  const keyTime = (now-30)+';'+(now+60);
  // The marker is a validated bucket name, already URL-safe. COS requires
  // the same sorted parameter list in the canonical and transmitted request.
  const query = (marker ? 'marker='+marker+'&' : '')+'max-keys='+maxBuckets;
  const parameters = marker ? 'marker;max-keys' : 'max-keys';
  const canonical = 'get\n/\n'+query+'\ndate='+encodeURIComponent(date)+'&host='+host+'\n';
  const hash = createHash('sha1').update(canonical).digest('hex');
  const signature = hmac(hmac(secretKey,keyTime),'sha1\n'+keyTime+'\n'+hash+'\n');
  const authorization = 'q-sign-algorithm=sha1&q-ak='+accessKey+'&q-sign-time='+keyTime+
    '&q-key-time='+keyTime+'&q-header-list=date;host&q-url-param-list='+parameters+'&q-signature='+signature;
  return { url:'https://'+host+'/?'+query, headers:{ Date:date, Authorization:authorization } };
}

/** Query only the authenticated account's bucket directory. No object,
 * public domain, TLS configuration or ACL is inferred from this response. */
export async function listCosBuckets(accessKey:string, secretKey:string, signal:AbortSignal, fetcher:typeof fetch=fetch)
  :Promise<Array<{name:string;region:string}>> {
  try {
    if (typeof accessKey!=='string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(accessKey) ||
        typeof secretKey!=='string' || !/^[!-~]{1,256}$/u.test(secretKey)) throw invalid();
    const entries:Array<{name:string;region:string}> = [];
    let marker='', owner='', appId='';
    for (let page=0; page<10; page++) {
      if (signal.aborted) throw invalid();
      const { url, headers } = signedPage(accessKey,secretKey,marker);
      const response = await fetcher(url,{ method:'GET', redirect:'error', signal, headers });
      const root = await bucketListXml(response,'ListAllMyBucketsResult');
      if (signal.aborted || root.children.some(node=>!['Owner','Buckets','Marker','NextMarker','IsTruncated'].includes(node.name)))
        throw invalid();
      const id = bucketText(root,'Owner','ID');
      if (!id || !/^qcs::cam::uin\/([1-9]\d{0,19}):uin\/\1$/u.test(id) || (owner && id!==owner)) throw invalid();
      owner=id;
      const more = bucketText(root,'IsTruncated');
      const next = bucketText(root,'NextMarker') ?? '';
      if ((bucketText(root,'Marker') ?? '')!==marker || (more!=='true' && more!=='false')) throw invalid();
      const containers = bucketChildren(root,'Buckets');
      if (containers.length!==1 || containers[0].text || containers[0].children.some(node=>node.name!=='Bucket'))
        throw invalid();
      const rows = bucketChildren(root,'Buckets','Bucket');
      if (entries.length+rows.length>maxBuckets || (!rows.length && (marker || more==='true'))) throw invalid();
      for (const row of rows) {
        const name = bucketText(row,'Name'), region = bucketText(row,'Location');
        const suffix = name && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?-([1-9]\d{0,19})$/u.exec(name)?.[1];
        if (!name || name.length>63 || !suffix || (appId && suffix!==appId) ||
            !region || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/u.test(region) || region.length>63 ||
            name<=(entries.at(-1)?.name ?? '')) throw invalid();
        appId=suffix;
        entries.push({name,region});
      }
      if (more==='false') {
        if (next) throw invalid();
        return entries;
      }
      // An arbitrary cursor could skip buckets. Service lists by UTF-8
      // bucket name, exclusive of the preceding page's final key.
      if (entries.length>=maxBuckets || next!==entries.at(-1)?.name) throw invalid();
      marker=next;
    }
    throw invalid();
  } catch {
    // Never surface provider bodies, XML fragments or request headers.
    throw invalid();
  }
}
