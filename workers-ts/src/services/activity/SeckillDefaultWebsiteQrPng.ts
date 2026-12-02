import qrcode from 'qrcode-generator';
import { ValidateException } from '@/utils/errors';

const INNER_SIZE = 300;
const OUTER_SIZE = INNER_SIZE + 20;
const WEBSITE_PATH = '/pages/activity/goods_seckill_details/index';
const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const encoder = new TextEncoder();

function destinationBytes(destination: string): string {
  // The source-specific descriptor percent-encodes the retained UTF-8 query
  // values. Restrict the raster input to this ASCII URI (no mutable global
  // qrcode-generator encoding configuration is needed).
  if (typeof destination !== 'string' || destination.length > 2048 || !/^[\x21-\x7e]+$/u.test(destination)) throw new ValidateException('秒杀二维码地址无效');
  let url: URL;
  try { url = new URL(destination); } catch { throw new ValidateException('秒杀二维码地址无效'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.pathname !== WEBSITE_PATH || url.href !== destination) {
    throw new ValidateException('秒杀二维码地址无效');
  }
  if (url.search.slice(1).split('&').some(pair => pair.indexOf('=') < 1)) throw new ValidateException('秒杀二维码参数无效');
  try { decodeURIComponent(url.search.replace(/\+/gu, ' ')); }
  catch { throw new ValidateException('秒杀二维码参数无效'); }
  const keys = ['id', 'spid', 'time', 'status'];
  if ([...url.searchParams.keys()].length !== keys.length || keys.some(key => url.searchParams.getAll(key).length !== 1)) {
    throw new ValidateException('秒杀二维码参数无效');
  }
  const id = url.searchParams.get('id')!, uid = url.searchParams.get('spid')!;
  if (!/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2_147_483_647 ||
      !/^(?:0|[1-9]\d{0,9})$/u.test(uid) || Number(uid) > 2_147_483_647) throw new ValidateException('秒杀二维码参数无效');
  for (const key of ['time', 'status']) {
    const text = url.searchParams.get(key)!;
    if (text.length > 256 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(text)) throw new ValidateException('秒杀二维码参数无效');
  }
  return destination;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffff_ffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb8_8320 : 0);
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

function chunk(kind: string, data: Uint8Array): Uint8Array {
  const result = new Uint8Array(data.length + 12), view = new DataView(result.buffer);
  view.setUint32(0, data.length);
  result.set(encoder.encode(kind), 4);
  result.set(data, 8);
  view.setUint32(data.length + 8, crc32(result.subarray(4, data.length + 8)));
  return result;
}

/** Real provider-free PNG for the PHP website image branch: L correction,
 * outer 320px, rounded-down integer blocks, centered margin, black/white.
 * Matrix/mask choice and PNG encoding can differ from Bacon/Endroid/GD. This
 * produces the actual candidate bytes, not an attachment, cache or served
 * image receipt. The caller must separately admit the site origin and persist
 * the winning activity-only cache/ownership contract before publication. */
export async function renderSeckillDefaultWebsiteQrPng(destination: string): Promise<{ bytes: Uint8Array; mime: 'image/png'; width: number; height: number }> {
  const url = destinationBytes(destination);
  const qr = qrcode(0, 'L');
  qr.addData(url, 'Byte');
  try { qr.make(); } catch { throw new ValidateException('秒杀二维码内容超过容量'); }
  const modules = qr.getModuleCount(), block = Math.floor(INNER_SIZE / modules);
  if (block < 1 || modules < 21 || modules > 177) throw new ValidateException('秒杀二维码内容超过容量');
  const margin = Math.floor((OUTER_SIZE - block * modules) / 2), limit = margin + block * modules;
  // PNG filter byte 0 followed by 320 grayscale samples in every scanline.
  const raw = new Uint8Array(OUTER_SIZE * (OUTER_SIZE + 1));
  for (let y = 0; y < OUTER_SIZE; y++) {
    const offset = y * (OUTER_SIZE + 1);
    raw.fill(255, offset + 1, offset + OUTER_SIZE + 1);
    if (y < margin || y >= limit) continue;
    for (let x = margin; x < limit; x++) {
      if (qr.isDark(Math.floor((y - margin) / block), Math.floor((x - margin) / block))) raw[offset + x + 1] = 0;
    }
  }
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  if (!data.length || data.length > 128 * 1024) throw new ValidateException('秒杀二维码图片超过容量');
  const header = new Uint8Array(13), dimensions = new DataView(header.buffer);
  dimensions.setUint32(0, OUTER_SIZE); dimensions.setUint32(4, OUTER_SIZE);
  header[8] = 8; // 8-bit grayscale; compression/filter/interlace are zero.
  const parts = [PNG_SIGNATURE, chunk('IHDR', header), chunk('IDAT', data), chunk('IEND', new Uint8Array())];
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return { bytes, mime: 'image/png', width: OUTER_SIZE, height: OUTER_SIZE };
}
