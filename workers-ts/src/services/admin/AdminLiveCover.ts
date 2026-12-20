import type { Env } from '@/env';
import { detectImageType, MAX_IMAGE_BYTES } from '@/services/system/AttachmentService';
import { unavailable } from './AdminLiveDispatch';

async function bounded(stream:ReadableStream<Uint8Array>,limit:number,signal:AbortSignal) {
  const reader=stream.getReader(), chunks:Uint8Array[]=[];
  const stop=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',stop,{once:true});
  let size=0;
  try {
    for(;;) {
      if(signal.aborted) throw unavailable();
      const part=await reader.read();
      if(part.done) break;
      size+=part.value.byteLength;
      if(size>limit) throw unavailable();
      chunks.push(part.value);
    }
    if(size<16 || signal.aborted) throw unavailable();
    const bytes=new Uint8Array(size);
    let offset=0;
    for(const chunk of chunks) { bytes.set(chunk,offset);offset+=chunk.byteLength; }
    return bytes;
  } finally {
    signal.removeEventListener('abort',stop);
    stop();
    reader.releaseLock();
  }
}

// Never use the public rendition fallback for uploads. A failed transform must
// not pass the source, metadata or an arbitrary URL through to the provider.
const formats={
  goods:{width:300,height:300,limit:1024*1024},
  background:{width:1080,height:1920,limit:2*1024*1024},
  share:{width:800,height:640,limit:1024*1024},
  feeds:{width:800,height:800,limit:100*1024},
};

export async function prepareLiveCover(env:Env,key:string,expiresAt:number,kind:keyof typeof formats='goods') {
  const {width,height,limit}=formats[kind];
  const wait=Math.min(10000,expiresAt*1000-Date.now());
  if(wait<=0 || !/^attachments\/admin\/1\/(?:[\w-]+\/)*[\w.-]+\.(?:png|webp|gif|jpe?g)$/i.test(key))
    throw unavailable();
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined;
  async function convert() {
    const asset=await env.ASSETS_BUCKET.get(key);
    if (!asset) throw unavailable();
    if (asset.key!==key || !asset.size || asset.size>MAX_IMAGE_BYTES || !asset.etag || controller.signal.aborted) {
      void asset.body.cancel().catch(()=>{});
      throw unavailable();
    }
    const source=await bounded(asset.body,asset.size,controller.signal);
    const type=detectImageType(source);
    if (!type || type.mime!==asset.httpMetadata?.contentType || source.length!==asset.size) throw unavailable();
    const blob=new Blob([source]);
    const size=await env.IMAGES.info(blob.stream());
    if (!('width' in size) || !('height' in size) || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height) ||
      size.width<1 || size.height<1 || size.width>8192 || size.height>8192 || size.width*size.height>16000000 ||
      controller.signal.aborted) throw unavailable();
    const output=(await env.IMAGES.input(blob.stream()).transform({width,height,fit:kind==='goods'?'scale-down':'cover'})
      .output({format:'image/jpeg',quality:kind==='feeds'?75:90})).response();
    if (output.status!==200 || output.headers.get('content-type')!=='image/jpeg' || !output.body) throw unavailable();
    const raw=await bounded(output.body,limit,controller.signal);
    if (detectImageType(raw)?.mime!=='image/jpeg') throw unavailable();
    const file=new Blob([raw],{type:'image/jpeg'});
    const info=await env.IMAGES.info(file.stream());
    if (!('width' in info) || !('height' in info) || !Number.isSafeInteger(info.width) || !Number.isSafeInteger(info.height) ||
      info.width<1 || info.height<1 || info.width>width || info.height>height ||
      (kind!=='goods' && (info.width!==width || info.height!==height)) || controller.signal.aborted ||
      (await env.ASSETS_BUCKET.head(key))?.etag!==asset.etag) throw unavailable();
    return file;
  }
  try {
    return await Promise.race([convert(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(unavailable()),wait);})]);
  } catch { throw unavailable(); }
  finally { clearTimeout(timer);controller.abort(); }
}
