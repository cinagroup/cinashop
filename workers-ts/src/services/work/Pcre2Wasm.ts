/** Synchronous, byte-oriented PCRE2 ABI adapter. This is not a PHP filter. */
export interface Pcre2Limits {
  readonly maxPatternBytes: number;
  readonly maxSubjectBytes: number;
  readonly matchLimit: number;
  readonly depthLimit: number;
  readonly heapLimitKiB: number;
}
export interface Pcre2Match { readonly start: number; readonly end: number }
export interface Pcre2Pattern {
  match(subject: Uint8Array, offset: number, options: number): Pcre2Match | null;
  test(subject: Uint8Array, offset: number, options: number): boolean;
  withSubject<T>(subject: Uint8Array, operation: (match: (offset: number, options: number) => Pcre2Match | null) => T): T;
  readonly utf: boolean;
  readonly crlf: boolean;
  dispose(): void;
}
export interface Pcre2Wasm {
  compile(pattern: Uint8Array, options: number, extraOptions: number): Pcre2Pattern;
  activeHandles(): number;
  readonly caselessRestrict: number;
}
export class Pcre2Error extends Error {
  constructor(readonly stage: 'compile' | 'match', readonly code: number, readonly offset: number | null) {
    super(`PCRE2 ${stage} failed (${code})`);
    this.name = 'Pcre2Error';
  }
}
type WasmFn = (...args: number[]) => number;
// Read the real typed-array slots, not properties shadowed on caller objects.
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype) as object;
const typedArrayByteLength = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength')!.get!;
const typedArrayByteOffset = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteOffset')!.get!;
const typedArrayBuffer = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'buffer')!.get!;
const arrayBufferLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const typedArraySet = Uint8Array.prototype.set;
const uint = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 0xffffffff)
    throw new TypeError('PCRE2 expected uint32');
  return v;
};
function copyBytes(value: Uint8Array, maximum: number): Uint8Array {
  if (!(value instanceof Uint8Array)) throw new TypeError('PCRE2 requires non-shared bytes');
  // The intrinsic ArrayBuffer getter rejects SharedArrayBuffer irrespective of
  // an overridden Symbol.toStringTag; typed-array getters reject proxies.
  const size = typedArrayByteLength.call(value) as number;
  const offset = typedArrayByteOffset.call(value) as number;
  const buffer = typedArrayBuffer.call(value) as ArrayBuffer;
  try { arrayBufferLength.call(buffer); }
  catch { throw new TypeError('PCRE2 requires non-shared bytes'); }
  if (size > maximum) throw new RangeError('PCRE2 byte limit exceeded');
  const copy = new Uint8Array(size);
  typedArraySet.call(copy, new Uint8Array(buffer, offset, size));
  if (typedArrayByteLength.call(copy) !== size || size > maximum) throw new RangeError('PCRE2 byte limit exceeded');
  return copy;
}
function limitsSnapshot(value: Pcre2Limits): Readonly<Pcre2Limits> {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw new TypeError('PCRE2 limits required');
  const keys = ['maxPatternBytes', 'maxSubjectBytes', 'matchLimit', 'depthLimit', 'heapLimitKiB'] as const;
  if (Reflect.ownKeys(value).length !== keys.length) throw new TypeError('PCRE2 limits shape');
  const result = {} as { -readonly [K in keyof Pcre2Limits]: number };
  for (const key of keys) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !d.enumerable || !('value' in d)) throw new TypeError('PCRE2 limit must be data');
    result[key] = uint(d.value);
  }
  return Object.freeze(result);
}

/** The module must already be compiled and bundled. The sole WASI capability
 * is cryptographic random_get; limits are copied before use. */
export function createPcre2Wasm(module: WebAssembly.Module, limits: Pcre2Limits): Pcre2Wasm {
  if (!(module instanceof WebAssembly.Module)) throw new TypeError('PCRE2 compiled module required');
  const bounds = limitsSnapshot(limits);
  const imports = WebAssembly.Module.imports(module);
  if (imports.length !== 1 || imports[0]?.module !== 'wasi_snapshot_preview1'
    || imports[0]?.name !== 'random_get' || imports[0]?.kind !== 'function')
    throw new Error('PCRE2 unexpected import');
  let randomMemory: WebAssembly.Memory | undefined;
  const instance = new WebAssembly.Instance(module, {
    wasi_snapshot_preview1: { random_get: (pointer: number, length: number): number => {
      if (!randomMemory) throw new Error('PCRE2 memory not ready');
      const start = pointer >>> 0, count = length >>> 0, buffer = randomMemory.buffer;
      if (start > buffer.byteLength || count > buffer.byteLength - start) throw new RangeError('PCRE2 random bounds');
      if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function')
        throw new Error('PCRE2 secure randomness unavailable');
      for (let done = 0; done < count;) {
        const size = Math.min(65536, count - done);
        crypto.getRandomValues(new Uint8Array(buffer, start + done, size));
        done += size;
      }
      return 0;
    } },
  });
  const exports = instance.exports;
  const fn = (name: string): WasmFn => {
    const value = exports[name];
    if (typeof value !== 'function') throw new Error(`PCRE2 missing export ${name}`);
    return value as WasmFn;
  };
  const memoryExport = exports.memory;
  if (!(memoryExport instanceof WebAssembly.Memory)) throw new Error('PCRE2 missing memory');
  const memory = memoryExport as WebAssembly.Memory;
  randomMemory = memory;
  const init = fn('_initialize'), malloc = fn('malloc'), free = fn('free');
  const abi = fn('pc_abi_version'), version = fn('pc_version'), restrict = fn('pc_caseless_restrict');
  const compile = fn('pc_compile'), release = fn('pc_release'), match = fn('pc_match');
  const error = fn('pc_error'), errorOffset = fn('pc_error_offset');
  const start = fn('pc_match_start'), end = fn('pc_match_end'), active = fn('pc_active_handles');
  const utf = fn('pc_utf'), crlf = fn('pc_crlf');
  init();
  if ((abi() >>> 0) !== 1 || (version() >>> 0) !== ((10 << 16) | 49))
    throw new Error('PCRE2 ABI version mismatch');
  const caselessRestrict = restrict() >>> 0;
  function withInput<T>(bytes: Uint8Array, run: (ptr: number) => T): T {
    const ptr = malloc(Math.max(1, bytes.byteLength)) >>> 0;
    if (!ptr) throw new Error('PCRE2 allocation failed');
    try {
      new Uint8Array(memory.buffer, ptr, bytes.byteLength).set(bytes);
      return run(ptr);
    } finally { free(ptr); }
  }
  return Object.freeze({
    caselessRestrict,
    activeHandles(): number { return active() >>> 0; },
    compile(input: Uint8Array, options: number, extraOptions: number): Pcre2Pattern {
      const source = copyBytes(input, bounds.maxPatternBytes), flags = uint(options), extra = uint(extraOptions);
      const handle = withInput(source, ptr => compile(ptr, source.length, flags, extra, bounds.maxPatternBytes,
        bounds.matchLimit, bounds.depthLimit, bounds.heapLimitKiB) >>> 0);
      if (!handle) {
        const at = errorOffset() >>> 0;
        throw new Pcre2Error('compile', error(), at === 0xffffffff ? null : at);
      }
      let disposed = false;
      let activeScopes = 0;
      const requireHandle = (): void => { if (disposed) throw new Error('PCRE2 pattern disposed'); };
      const pattern: Pcre2Pattern = {
        get utf(): boolean { requireHandle(); return utf(handle) !== 0; },
        get crlf(): boolean { requireHandle(); return crlf(handle) !== 0; },
        withSubject<T>(subject: Uint8Array, operation: (run: (offset: number, options: number) => Pcre2Match | null) => T): T {
          requireHandle();
          if (typeof operation !== 'function') throw new TypeError('PCRE2 operation required');
          const bytes = copyBytes(subject, bounds.maxSubjectBytes);
          return withInput(bytes, ptr => {
            let open = true;
            activeScopes++;
            try {
              const run = (offset: number, options: number): Pcre2Match | null => {
                if (!open) throw new Error('PCRE2 subject scope closed');
                requireHandle();
                const at = uint(offset), flags = uint(options);
                if (at > bytes.length) throw new RangeError('PCRE2 offset exceeds subject');
                const result = match(handle, ptr, bytes.length, at, flags);
                if (result === 0) return null;
                if (result !== 1) throw new Pcre2Error('match', error(), null);
                const first = start() >>> 0, last = end() >>> 0;
                if (first > last || last > bytes.length) throw new Error('PCRE2 invalid match span');
                return Object.freeze({ start: first, end: last });
              };
              const result = operation(run);
              if (result instanceof Promise) throw new TypeError('PCRE2 subject operation must be synchronous');
              return result;
            } finally { open = false; activeScopes--; }
          });
        },
        match(subject: Uint8Array, offset: number, options: number): Pcre2Match | null {
          return pattern.withSubject(subject, run => run(offset, options));
        },
        test(subject: Uint8Array, offset: number, options: number): boolean {
          return pattern.match(subject, offset, options) !== null;
        },
        dispose(): void {
          requireHandle();
          if (activeScopes) throw new Error('PCRE2 subject scope active');
          disposed = true;
          release(handle);
        },
      };
      return Object.freeze(pattern);
    },
  });
}
