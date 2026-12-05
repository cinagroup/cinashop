import { crc32, inflateSync } from 'node:zlib';
import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import { renderSeckillDefaultWebsiteQrPng } from '../src/services/activity/SeckillDefaultWebsiteQrPng';

const url = 'https://storefront.example/pages/activity/goods_seckill_details/index?id=20&spid=11&time=08%3A00&status=2';
const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, index) => value === b[index]);

function readPng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = new Map<string, Uint8Array>();
  for (let offset = 8; offset < bytes.length;) {
    const length = view.getUint32(offset), kind = new TextDecoder().decode(bytes.subarray(offset + 4, offset + 8));
    expect(offset + 12 + length).toBeLessThanOrEqual(bytes.length);
    expect(chunks.has(kind)).toBe(false);
    expect(view.getUint32(offset + 8 + length)).toBe(crc32(bytes.subarray(offset + 4, offset + 8 + length)));
    chunks.set(kind, bytes.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  expect([...chunks.keys()]).toEqual(['IHDR', 'IDAT', 'IEND']);
  const header = chunks.get('IHDR')!, dimensions = new DataView(header.buffer, header.byteOffset, header.byteLength);
  expect([dimensions.getUint32(0), dimensions.getUint32(4)]).toEqual([320, 320]);
  expect([...header.subarray(8)]).toEqual([8, 0, 0, 0, 0]);
  expect(chunks.get('IEND')!.length).toBe(0);
  return inflateSync(chunks.get('IDAT')!);
}

describe('real legacy seckill website QR PNG', () => {
  it('encodes the actual L-correction QR matrix into a centered 320px black/white PNG', async () => {
    const image = await renderSeckillDefaultWebsiteQrPng(url);
    expect(image.mime).toBe('image/png');
    expect([image.width, image.height]).toEqual([320, 320]);
    const pixels = readPng(image.bytes);
    expect(pixels.length).toBe(320 * 321);
    // Independent L-level matrix construction; verify decoded raster contents
    // at each pixel, including Endroid margin-rounding geometry and filters.
    const qr = qrcode(0, 'L'); qr.addData(url, 'Byte'); qr.make();
    const n = qr.getModuleCount(), block = Math.floor(300 / n), margin = Math.floor((320 - n * block) / 2);
    let mismatches = 0, dark = 0;
    for (let y = 0; y < 320; y++) {
      if (pixels[y * 321] !== 0) mismatches++;
      for (let x = 0; x < 320; x++) {
        const row = Math.floor((y - margin) / block), column = Math.floor((x - margin) / block);
        const expected = row >= 0 && column >= 0 && row < n && column < n && qr.isDark(row, column) ? 0 : 255;
        const pixel = pixels[y * 321 + x + 1];
        if (pixel !== expected) mismatches++;
        if (pixel === 0) dark++;
      }
    }
    expect(mismatches).toBe(0); expect(dark).toBeGreaterThan(1000);
  });

  it('changes real bitmap content with the source destination and accepts encoded UTF-8 display values', async () => {
    const a = await renderSeckillDefaultWebsiteQrPng(url);
    const b = await renderSeckillDefaultWebsiteQrPng(url.replace('id=20', 'id=21').replace('08%3A00', encodeURIComponent('秒杀')));
    expect(equalBytes(readPng(a.bytes), readPng(b.bytes))).toBe(false);
    const same = await renderSeckillDefaultWebsiteQrPng(url);
    expect(equalBytes(readPng(a.bytes), readPng(same.bytes))).toBe(true);
  });

  it.each([
    url.replace('id=20', 'id=0'), url.replace('spid=11', 'spid=01'), url + '&id=21', url.replace('time=08%3A00', 'time=%'),
    url.replace('goods_seckill_details', 'goods_details'), url + '#fragment', url.replace('https://', 'ftp://'), url + '&extra=1',
    url.replace('time=08%3A00', 'time'), url.replace('/index?', '/x/../index?'), url.replace('/activity/', '/activity\\'),
  ])('rejects a non-source-specific or malformed destination instead of emitting a placeholder', async invalid => {
    await expect(renderSeckillDefaultWebsiteQrPng(invalid)).rejects.toThrow('秒杀二维码');
  });
});
