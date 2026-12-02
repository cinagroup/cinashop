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

/** The assembler supplies buy_num as exact int64 text and the display
 * percentage as a number, which can round to negative zero. */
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

/** Ordinary JSON.stringify discards the sign of a rounded negative zero.
 * Preserve it exclusively on the display record's own numeric percent field. */
function stringifyDisplayRecord(value: unknown): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return JSON.stringify(value);
  const percent = Object.getOwnPropertyDescriptor(value, 'percent');
  if (!percent?.enumerable || !Object.is(percent.value, -0) || 'toJSON' in value) return JSON.stringify(value);
  const fields: string[] = [];
  for (const [key, item] of Object.entries(value)) {
    if (key === 'percent') fields.push('"percent":-0');
    else {
      // Serializing each sibling with its real key preserves normal toJSON
      // arguments, escaping and omission of undefined object properties.
      const member = JSON.stringify({ [key]: item }).slice(1, -1);
      if (member) fields.push(member);
    }
  }
  return `{${fields.join(',')}}`;
}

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
    const encoded = key === 'storeInfo' ? stringifyDisplayRecord(data.storeInfo) : JSON.stringify(data[key]);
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
  const encoded = stringifyDisplayRecord(Object.assign(Object.create(null), remaining));
  if (!encoded.startsWith('{') || !encoded.endsWith('}')) throw new Error('Invalid seckill detail projection');
  const otherFields = encoded.slice(1, -1);
  const body = `{"status":200,"msg":"ok","data":{"buy_num":${quantity}${otherFields ? `,${otherFields}` : ''}}}`;
  return c.body(body, 200, { 'Content-Type': 'application/json' });
}
