/** Bound nesting, reject repeated keys (including escaped equivalents) and
 * check numbers before using integer fields as quantities or receipt codes.
 * Callers also cap bytes while reading the stream. */
export function parseBusinessJson(text: string, centFields?: ReadonlySet<string>): unknown {
  const invalid = (): never => { throw new SyntaxError('Invalid or ambiguous JSON'); };
  if (!text || text.length > 262144) invalid();
  let offset = 0, nodes = 0;
  const whitespace = () => { while (/[ \t\n\r]/u.test(text[offset] ?? '')) offset++; };
  function string(): string {
    const start = offset;
    if (text[offset++] !== '"') return invalid();
    while (offset < text.length) {
      const character = text[offset++];
      if (character === '"') {
        const decoded = JSON.parse(text.slice(start, offset)) as string;
        if (/[\ud800-\udfff]/u.test(decoded)) invalid();
        return decoded;
      }
      if (character === '\\') offset++;
    }
    return invalid();
  }
  function value(depth: number, field?: string): void {
    if (depth > 20 || ++nodes > 10000) invalid();
    whitespace();
    if (text[offset] === '{') {
      offset++;
      whitespace();
      const keys = new Set<string>();
      if (text[offset] === '}') { offset++; return; }
      while (true) {
        whitespace();
        const key = string();
        if (keys.has(key) || ['__proto__', 'prototype', 'constructor'].includes(key)) invalid();
        keys.add(key);
        whitespace();
        if (text[offset++] !== ':') invalid();
        value(depth + 1, key);
        whitespace();
        const end = text[offset++];
        if (end === '}') return;
        if (end !== ',') invalid();
      }
    }
    if (text[offset] === '[') {
      offset++;
      whitespace();
      if (text[offset] === ']') { offset++; return; }
      while (true) {
        value(depth + 1);
        whitespace();
        const end = text[offset++];
        if (end === ']') return;
        if (end !== ',') invalid();
      }
    }
    if (text[offset] === '"') { string(); return; }
    const start = offset;
    while (offset < text.length && !/[\s,\]}]/u.test(text[offset])) offset++;
    if (start === offset) invalid();
    const token = text.slice(start, offset);
    const scalar: unknown = JSON.parse(token);
    if (scalar === null || typeof scalar === 'boolean') return;
    if (typeof scalar !== 'number' || !Number.isFinite(scalar) || Object.is(scalar, -0)) invalid();
    if (Number.isInteger(scalar) && (!Number.isSafeInteger(scalar) || hasExcessPrecision(token, 0))) invalid();
    // A rounded decimal can match a previous price even when the provider sent a different amount.
    if (field !== undefined && centFields?.has(field) && hasExcessPrecision(token, 2)) invalid();
  }
  value(0);
  whitespace();
  if (offset !== text.length) invalid();
  return JSON.parse(text);
}

// Work only on the original digits. A large negative exponent can make
// JSON.parse return zero for a nonzero error code. No exponent expansion.
function hasExcessPrecision(token: string, places: number): boolean {
  const [coefficient, exponent = '0'] = token.split(/[eE]/u);
  const [whole, fraction = ''] = coefficient.split('.');
  const scale = fraction.length - Number(exponent) - places;
  return scale > 0 && /[1-9]/u.test((whole + fraction).slice(-scale));
}
