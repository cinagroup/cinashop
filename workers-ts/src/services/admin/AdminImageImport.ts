import type { Env } from '@/env';
import { detectImageType, MAX_IMAGE_BYTES } from '@/services/system/AttachmentService';
import { ServiceUnavailableException, ValidateException } from '@/utils/errors';

const bad = () => new ValidateException('图片大小、格式或尺寸无效');
const unavailable = () => new ServiceUnavailableException('素材图片处理暂不可用');

async function bounded(stream: ReadableStream<Uint8Array> | null, declared: string | null) {
  if (!stream || (declared !== null && (!/^[1-9]\d{0,7}$/u.test(declared) || Number(declared) > MAX_IMAGE_BYTES))) throw bad();
  const reader = stream.getReader(), chunks: Uint8Array[] = [];
  const timer = setTimeout(() => { timedOut = true; void reader.cancel().catch(() => {}); }, 15000);
  let timedOut = false, size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (timedOut) throw bad();
      if (done) break;
      size += value.length;
      if (size > MAX_IMAGE_BYTES) { void reader.cancel().catch(() => {}); throw bad(); }
      chunks.push(value);
    }
  } finally { clearTimeout(timer); reader.releaseLock(); }
  if (size < 16 || (declared !== null && Number(declared) !== size)) throw bad();
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

// Decode and re-encode before storing any bytes from a phone, a configuration form or an approved image host. Never keep
// original filenames, EXIF data, active formats or provider diagnostics.
export async function prepareAdminImage(env: Env, req: Request | Response, label: 'scan' | 'online' | 'config'): Promise<File> {
  const mime = req.headers.get('content-type');
  if (!mime || req.headers.has('content-encoding')) throw bad();
  if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp'
    && !(label === 'config' && mime === 'image/gif')) throw bad();
  const raw = await bounded(req.body, req.headers.get('content-length'));
  if (detectImageType(raw)?.mime !== mime) throw bad();
  if (!env.IMAGES || !env.ASSETS_BUCKET) throw unavailable();
  try {
    const stream = () => new Blob([raw]).stream();
    const info = await env.IMAGES.info(stream());
    if (!('width' in info) || !('height' in info) || !Number.isSafeInteger(info.width) || !Number.isSafeInteger(info.height)
      || info.width < 1 || info.height < 1 || info.width > 8192 || info.height > 8192 || info.width * info.height > 16_000_000) throw bad();
    const type = label === 'config' ? mime : mime === 'image/png' ? 'image/png' : 'image/jpeg';
    const output = (await env.IMAGES.input(stream()).output({ format: type, quality: 90,
      ...(type === 'image/gif' ? { anim: true } : {}) })).response();
    if (!output.ok || output.headers.get('content-type') !== type) throw unavailable();
    const safe = await bounded(output.body, output.headers.get('content-length'));
    const detected = detectImageType(safe);
    if (!detected || detected.mime !== type) throw unavailable();
    return new File([safe], label + '.' + detected.extension, { type });
  } catch (error) { if (error instanceof ValidateException) throw error; throw unavailable(); }
}
