import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { convertSignedImages } from '@/services/system/LegacyImageBase64Service';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

const invalid = () => new ValidateException('图片参数错误');

function readFields(text: string, type: string): { image?: string; code?: string } {
  let pairs: [string, unknown][];
  if (type === 'application/json') {
    let body: unknown;
    try { body = JSON.parse(text); } catch { throw invalid(); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid();
    pairs = Object.entries(body);
    // For a flat string map every entry consumes exactly two JSON strings.
    // Count tokens before accepting JSON.parse's last-wins handling of duplicate names.
    const strings = text.match(/"(?:[^"\\]|\\.)*"/gu);
    if (strings?.length !== 2 * pairs.length) throw invalid();
  } else if (type === 'application/x-www-form-urlencoded') {
    pairs = [...new URLSearchParams(text)];
  } else {
    throw invalid();
  }
  const fields: { image?: string; code?: string } = {};
  for (const [key, value] of pairs) {
    if ((key !== 'image' && key !== 'code') || typeof value !== 'string'
      || Object.hasOwn(fields, key)) throw invalid();
    fields[key] = value;
  }
  if (!fields.image && !fields.code) throw invalid();
  return fields;
}

export async function convert(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Content-Type-Options', 'nosniff');
  const request = c.req.raw;
  if (request.url.includes('?') || request.headers.has('content-encoding')) throw invalid();
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() ?? '';
  const fields = readFields(await readBoundedUtf8Text(request, 4096), type);
  const result = await convertSignedImages(c.get('container'), c.env, new URL(request.url).origin,
    c.req.header('CF-Connecting-IP'), fields);
  return jsonOk(c, result);
}
