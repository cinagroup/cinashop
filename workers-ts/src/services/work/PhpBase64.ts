import { copyPhpBytes } from './PhpByteString';

export interface PhpBase64Limits {
  maxEncodedBytes: number;
  maxDecodedBytes: number;
}

function sextet(byte: number): number {
  if (byte >= 65 && byte <= 90) return byte - 65;
  if (byte >= 97 && byte <= 122) return byte - 97 + 26;
  if (byte >= 48 && byte <= 57) return byte - 48 + 52;
  if (byte === 43) return 62;
  if (byte === 47) return 63;
  return -1;
}

/** Byte-only PHP base64_decode(..., false), with explicit resource limits. */
export function decodePhpBase64NonStrict(encoded: Uint8Array, limits: PhpBase64Limits): Uint8Array {
  const { maxEncodedBytes, maxDecodedBytes } = limits;
  if (!Number.isInteger(maxEncodedBytes) || maxEncodedBytes < 0 || maxEncodedBytes > 0xffffffff
      || !Number.isInteger(maxDecodedBytes) || maxDecodedBytes < 0 || maxDecodedBytes > 0xffffffff) {
    throw new RangeError('invalid Base64 byte limits');
  }
  const source = copyPhpBytes(encoded, maxEncodedBytes);
  let count = 0;
  let phase = 0;
  for (const byte of source) {
    if (sextet(byte) < 0) continue; // Includes '=' anywhere, NUL and non-ASCII.
    if (phase !== 0 && ++count > maxDecodedBytes) throw new RangeError('Base64 decoded byte limit exceeded');
    phase = (phase + 1) % 4;
  }
  const output = new Uint8Array(count);
  let index = 0;
  let carry = 0;
  phase = 0;
  for (const byte of source) {
    const value = sextet(byte);
    if (value < 0) continue;
    switch (phase) {
      case 0: carry = value << 2; break;
      case 1: output[index++] = carry | (value >> 4); carry = (value & 15) << 4; break;
      case 2: output[index++] = carry | (value >> 2); carry = (value & 3) << 6; break;
      case 3: output[index++] = carry | value; break;
    }
    phase = (phase + 1) % 4;
  }
  return output;
}
