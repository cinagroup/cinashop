import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { enforceLegacyShareBudget } from '@/services/other/LegacyShareBudget';
import { LegacyShareCodeService } from '@/services/other/LegacyShareCodeService';
import { LEGACY_SHARE_IMAGE_LIMIT, verifyLegacyShareImageQuery } from '@/services/other/LegacyShareCodeProtocol';
import { ValidateException } from '@/utils/errors';
import { followRasterMatches } from '@/services/wechat/WechatFollowPosterService';
import { AttachmentService, parseCanonicalAttachmentId } from './AttachmentService';

const invalid = () => new ValidateException('图片链接或内容无效');

// Match the actual issued paths, before any URL normalization. Never fetch a
// supplied URL, sign an attachment id, or issue a new share code on this path.
function parseReference(raw: string, origin: string, secret: string) {
  const path = origin.startsWith('https://') && raw.startsWith(origin + '/') ? raw.slice(origin.length) : raw;
  const asset = /^(\/api\/assets\/[1-9]\d{0,9})\?expires=([1-9]\d{0,9})&signature=([A-Za-z0-9_-]{43})$/.exec(path);
  if (asset) {
    const id = parseCanonicalAttachmentId(asset[1]);
    if (!id || id > 2147483647 || Number(asset[2]) <= Math.floor(Date.now() / 1000)) throw invalid();
    // The last character of a 32-byte HMAC has two unused bits. Refuse
    // alternate encodings of the same bytes before they reach the verifier.
    if (Buffer.from(asset[3], 'base64url').toString('base64url') !== asset[3]) throw invalid();
    return { kind: 'asset' as const, path, id, expires: asset[2], signature: asset[3] };
  }
  const share = /^\/api\/share\/code\/image\/([a-f0-9]{24})\/(routine|wechat)\?(expires=[1-9]\d{0,9}&signature=[a-f0-9]{64})$/.exec(path);
  if (!share) throw invalid();
  const [, token, channel, search] = share;
  const query = new URLSearchParams(search);
  verifyLegacyShareImageQuery(token, channel, query, secret);
  return { kind: 'share' as const, path, token, channel, query };
}

async function toDataUri(response: Response): Promise<string> {
  if (!response.body) throw invalid();
  const reader = response.body.getReader();
  try {
    const mime = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    const length = response.headers.get('content-length');
    if (response.status !== 200 || response.headers.has('content-range') || response.headers.has('content-encoding')
      || !mime || !/^image\/(png|jpeg|gif|webp)$/.test(mime)
      || (length !== null && (!/^[1-9]\d{0,6}$/.test(length) || Number(length) > LEGACY_SHARE_IMAGE_LIMIT))) throw invalid();
    const bytes = new Uint8Array(length === null ? LEGACY_SHARE_IMAGE_LIMIT : Number(length));
    let offset = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > bytes.length - offset) throw invalid();
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    const payload = bytes.subarray(0, offset);
    if ((length !== null && offset !== bytes.length) || !followRasterMatches(payload, mime)) throw invalid();
    return 'data:' + mime + ';base64,' + Buffer.from(payload).toString('base64');
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function convertSignedImages(
  container: Container, env: Env, origin: string, clientIp: string | undefined,
  fields: { image?: string; code?: string },
) {
  const image = fields.image ? parseReference(fields.image, origin, env.APP_KEY) : null;
  const code = fields.code ? parseReference(fields.code, origin, env.APP_KEY) : null;
  async function read(source: typeof image) {
    if (!source) return '';
    if (source.kind === 'asset') {
      const asset = await new AttachmentService(container, env)
        .getSignedAsset(source.id, source.expires, source.signature);
      return toDataUri(asset.response);
    }
    await enforceLegacyShareBudget(env, clientIp);
    return toDataUri(await new LegacyShareCodeService(container, env).image(source.token, source.channel, source.query));
  }
  const first = await read(image);
  return { image: first, code: code?.path === image?.path ? first : await read(code) };
}
