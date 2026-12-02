import type { Context } from 'hono';

/** The PHP DAO returns an int, not a decimal string or an IEEE-754 number.
 * Admit only canonical signed-int64 decimal text from the database reader. */
export function requireSeckillBoughtQuantityText(value: unknown): string {
  if (typeof value !== 'string' || !/^(?:0|-?[1-9][0-9]{0,18})$/.test(value)) {
    throw new Error('Invalid bought quantity result');
  }
  const exact = BigInt(value);
  if (exact < -9_223_372_036_854_775_808n || exact > 9_223_372_036_854_775_807n) {
    throw new Error('Invalid bought quantity result');
  }
  return value;
}

/** Completed projection supplied by the detail assembler. Only buy_num has a
 * special transport representation; every other field needs its own source and
 * PHP-value projection before it reaches this boundary. */
export interface SeckillDefaultDetailWireData {
  buy_num: string;
  storeInfo: unknown;
  reply: unknown;
  replyChance: unknown;
  replyCount: unknown;
  productAttr: unknown;
  productValue: unknown;
  routine_contact_type: unknown;
  store_func_status: unknown;
  store_self_mention: unknown;
  site_name: unknown;
  share_qrcode: unknown;
  product_poster_title: unknown;
}

const remainingKeys = [
  'storeInfo', 'reply', 'replyChance', 'replyCount', 'productAttr', 'productValue',
  'routine_contact_type', 'store_func_status', 'store_self_mention', 'site_name',
  'share_qrcode', 'product_poster_title',
] as const satisfies readonly Exclude<keyof SeckillDefaultDetailWireData, 'buy_num'>[];

/** Build the normal, uncompressed success envelope in PHP's insertion order.
 * No numeric conversion, dynamic raw field name, sentinel substitution or
 * global BigInt serializer is used. All other values use JSON.stringify; this
 * does not implement PHP's general number/Unicode/associative-array codec,
 * message translation, or optional compression. */
export function serializeSeckillDefaultDetailSuccess(data: SeckillDefaultDetailWireData): string {
  if (!Object.hasOwn(data, 'buy_num')) throw new Error('Missing seckill detail field: buy_num');
  const quantity = requireSeckillBoughtQuantityText(data.buy_num);
  const fields = remainingKeys.map(key => {
    if (!Object.hasOwn(data, key)) throw new Error(`Missing seckill detail field: ${key}`);
    const encoded = JSON.stringify(data[key]);
    if (encoded === undefined) throw new Error(`Unserializable seckill detail field: ${key}`);
    return `${JSON.stringify(key)}:${encoded}`;
  });
  return `{"status":200,"msg":"ok","data":{"buy_num":${quantity},${fields.join(',')}}}`;
}

/** This is the response adapter for a complete legacy detail projection. */
export function jsonSeckillDefaultDetailSuccess(c: Context, data: SeckillDefaultDetailWireData): Response {
  return c.body(serializeSeckillDefaultDetailSuccess(data), 200, { 'Content-Type': 'application/json' });
}

/** Current flat default response gains the real quantity without altering
 * other existing fields. This adapter is used until the whole legacy nested
 * detail is ready. It assumes the server-created flat DTO, never request JSON. */
export function jsonSeckillCurrentDetailSuccess<T extends { buy_num: string }>(c: Context, data: T): Response {
  if (!Object.hasOwn(data, 'buy_num')) throw new Error('Missing seckill detail field: buy_num');
  const { buy_num, ...remaining } = data;
  const quantity = requireSeckillBoughtQuantityText(buy_num);
  // Top-level toJSON could substitute the object and introduce another key.
  // The ordinary service projection is an object literal without that method.
  if (Object.hasOwn(remaining, 'toJSON')) throw new Error('Invalid seckill detail projection');
  const encoded = JSON.stringify(Object.assign(Object.create(null), remaining));
  if (!encoded.startsWith('{') || !encoded.endsWith('}')) throw new Error('Invalid seckill detail projection');
  const otherFields = encoded.slice(1, -1);
  const body = `{"status":200,"msg":"ok","data":{"buy_num":${quantity}${otherFields ? `,${otherFields}` : ''}}}`;
  return c.body(body, 200, { 'Content-Type': 'application/json' });
}
