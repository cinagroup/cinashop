/** Bounded snapshots for PHP's binary strings; no PHP scalar coercion. */
const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as object;
const byteLength = Object.getOwnPropertyDescriptor(typedArray, 'byteLength')!.get!;
const byteOffset = Object.getOwnPropertyDescriptor(typedArray, 'byteOffset')!.get!;
const bufferSlot = Object.getOwnPropertyDescriptor(typedArray, 'buffer')!.get!;
const arrayTag = Object.getOwnPropertyDescriptor(typedArray, Symbol.toStringTag)!.get!;
const arrayBufferLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const setBytes = Uint8Array.prototype.set;

export function phpByteLimit(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff)
    throw new TypeError('PHP byte limit must be uint32');
  return value;
}

/** Reads internal slots, rejects shared/proxied buffers, and never uses a
 * caller iterator or shadowable byteLength/buffer property. */
export function copyPhpBytes(value: Uint8Array, maxBytes: number): Uint8Array {
  const maximum = phpByteLimit(maxBytes);
  if (arrayTag.call(value) !== 'Uint8Array') throw new TypeError('PHP string bytes required');
  const size = byteLength.call(value) as number;
  const offset = byteOffset.call(value) as number;
  const buffer = bufferSlot.call(value) as ArrayBuffer;
  try { arrayBufferLength.call(buffer); }
  catch { throw new TypeError('PHP string bytes must not be shared'); }
  if (size > maximum) throw new RangeError('PHP byte limit exceeded');
  const result = new Uint8Array(size);
  setBytes.call(result, new Uint8Array(buffer, offset, size));
  if (byteLength.call(result) !== size || size > maximum) throw new RangeError('PHP byte limit exceeded');
  return result;
}
