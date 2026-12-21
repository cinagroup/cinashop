import type { ConfigValue, TrustedCompatibilityFilter } from './WelcomeTrustedAssembly';
import { createPhpFilterStringBytes, type PhpFilterStringLimits } from './PhpFilterString';
import { snapshotPhpPregProfile, type PhpPregProfile } from './PhpPregPattern';
import type { Pcre2Wasm } from './Pcre2Wasm';

type ConfigScalar = null | string | number;
type FilterKey = 'param_filter_data' | 'param_filter_type';

/** The commissioning server supplies the verified deployment profile and a
 * deterministic sys_config wrapper for the platform snapshot. Cached or
 * tenant-specific settings outside that snapshot require separate verification. */
export interface WelcomePhpFilterRuntime {
  readonly resolveSysConfig: (key: FilterKey, platformValue: ConfigScalar, fallback: '' | 3) => unknown;
  readonly engine: Pcre2Wasm;
  readonly profile: PhpPregProfile;
  readonly limits: PhpFilterStringLimits;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function unsupported(): never {
  throw new Error('welcome_php_filter_profile_unsupported');
}

function utf8(value: string): Uint8Array {
  const bytes = encoder.encode(value);
  // A lone UTF-16 surrogate would silently become a replacement character.
  if (decoder.decode(bytes) !== value) return unsupported();
  return bytes;
}

function platformValue(raw: Readonly<ConfigValue>): ConfigScalar {
  // SystemConfigServices::getConfigValue uses a null default for absent rows
  // and json_decode for platform values. Reject malformed or unsupported values
  // before they can be mistaken for an empty filter.
  if (!raw.exists) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw.value);
  } catch {
    return unsupported();
  }
  if (value === null) return null;
  if (typeof value === 'string') {
    utf8(value);
    return value;
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  return unsupported();
}

// PHP filter_str returns the input for an empty rule set or explicitly
// disabled mode 1. Active PCRE rules require the reviewed runtime below.
export const inactiveWelcomeListFilter: TrustedCompatibilityFilter = {
  compile(source) {
    const data = platformValue(source.data) ?? '';
    const mode = platformValue(source.type) ?? 3;
    if (typeof data !== 'string' || ![1, 2, 3, '1', '2', '3'].includes(mode)) return unsupported();
    if (data !== '' && data !== '0' && mode !== 1 && mode !== '1') return unsupported();
    return { filterString: value => value };
  },
};

export function createWelcomePhpRequestFilter(runtime: WelcomePhpFilterRuntime): TrustedCompatibilityFilter {
  if (!runtime || typeof runtime.resolveSysConfig !== 'function' || typeof runtime.engine?.compile !== 'function'
    || !runtime.profile || !runtime.limits) return unsupported();

  const resolve = runtime.resolveSysConfig.bind(runtime);
  const engine = runtime.engine;
  const profile = snapshotPhpPregProfile(runtime.profile);
  const limits = Object.freeze({...runtime.limits});
  return {
    compile(source) {
      const data = resolve('param_filter_data', platformValue(source.data), '');
      const mode = resolve('param_filter_type', platformValue(source.type), 3);
      if (typeof data !== 'string') return unsupported();
      // Support the settings form's integer modes and their canonical strings.
      if (mode !== 1 && mode !== '1' && mode !== 2 && mode !== '2' && mode !== 3 && mode !== '3') return unsupported();
      const filter = createPhpFilterStringBytes({data: utf8(data), type: Number(mode)}, engine, profile, limits);
      return {
        filterString(value) {
          const result = filter.filter(utf8(value));
          if (result.kind === 'blocked') throw new Error('welcome_php_filter_rejected');
          // Warning/error handlers and binary output cannot be represented by
          // this JSON string contract. Keep the write unavailable in those cases.
          if (result.kind !== 'bytes' || result.diagnostics.length || result.warnings.length) return unsupported();
          return decoder.decode(result.value);
        },
      };
    },
  };
}
