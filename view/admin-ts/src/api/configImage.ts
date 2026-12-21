import request, { getData } from '@/utils/request';

type Receipt = { att_id: number; canonical_url: string; url: string; src: string; size: number; type: string };
const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const max = 10 * 1024 * 1024;

export async function uploadConfigImage(file: File, signal?: AbortSignal) {
  if (!allowed.includes(file.type) || file.size <= 0 || file.size > max)
    throw Error('请选择不超过 10 MiB 的 JPEG、PNG、WebP 或 GIF 图片');
  const body = new FormData();
  body.append('file', file);
  const result = await getData<Receipt>(request.post('/setting/config/upload', body, { signal }));
  const reference = '/api/assets/' + result?.att_id;
  if (!Number.isSafeInteger(result?.att_id) || result.att_id < 1 || result.att_id > 2147483647
    || result.canonical_url !== reference || result.url !== reference || result.type !== file.type
    || !Number.isSafeInteger(result.size) || result.size < 1 || result.size > max
    || typeof result.src !== 'string' || !result.src.startsWith(reference + '?')
    || !/^\?expires=\d{1,12}&signature=[A-Za-z0-9_-]{43}$/u.test(result.src.slice(reference.length)))
    throw Error('上传回执无效，请在素材库核对后再操作');
  return { canonical_url: reference, att_dir: result.src };
}
