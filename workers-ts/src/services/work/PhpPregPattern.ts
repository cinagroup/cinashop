import { copyPhpBytes } from './PhpByteString';

/**
 * Parse PHP preg pattern delimiters and modifiers only; this does not compile,
 * match, authorize a rule, reproduce warnings, or establish a production profile.
 *
 * PHP implementations inspected: php-src php-8.0.0 through php-8.5.0,
 * ext/pcre/php_pcre.c, pcre_get_compiled_regex_cache_ex. Character tests here
 * intentionally implement only the caller-declared C locale.
 * PCRE2 values: https://github.com/PCRE2Project/pcre2/blob/pcre2-10.49/src/pcre2.h.generic#L87-L139
 * `extraCompileOptions` is for pcre2_set_compile_extra_options, not compile().
 * The target ABI is PCRE2 10.49, not PHP's historical external PCRE2 10.37
 * NO_START_OPTIMIZE workaround or a claim about any deployed PHP build.
 */
export type PhpPregProfile = Readonly<{
  phpMinor: '8.0' | '8.1' | '8.2' | '8.3' | '8.4' | '8.5';
  locale: 'C';
  pcre2CaselessRestrict: boolean;
}>;

function captureProfile(profile: PhpPregProfile): PhpPregProfile | null {
  if (!profile || typeof profile !== 'object') return null;
  const {phpMinor, locale, pcre2CaselessRestrict} = profile;
  if (locale !== 'C' || typeof pcre2CaselessRestrict !== 'boolean' ||
      !(['8.0', '8.1', '8.2', '8.3', '8.4', '8.5'] as readonly string[]).includes(phpMinor)) return null;
  return Object.freeze({phpMinor, locale, pcre2CaselessRestrict});
}

/** Invalid server profiles are configuration failures, not bad PHP patterns. */
export function snapshotPhpPregProfile(profile: PhpPregProfile): PhpPregProfile {
  const captured = captureProfile(profile);
  if (!captured) throw new TypeError('Unsupported PHP preg profile');
  return captured;
}

export const PCRE2_COMPILE = Object.freeze({
  ANCHORED: 0x80000000, CASELESS: 0x00000008, DOLLAR_ENDONLY: 0x00000010,
  DOTALL: 0x00000020, DUPNAMES: 0x00000040, EXTENDED: 0x00000080,
  MULTILINE: 0x00000400, NO_AUTO_CAPTURE: 0x00002000, UCP: 0x00020000,
  UNGREEDY: 0x00040000, UTF: 0x00080000,
} as const);
export const PCRE2_EXTRA_CASELESS_RESTRICT = 0x00000080;

export type PhpPregPatternResult =
  | { readonly ok: true; readonly body: Uint8Array; readonly compileOptions: number; readonly extraCompileOptions: number }
  | { readonly ok: false; readonly reason: 'invalid_profile' | 'empty_pattern' | 'invalid_delimiter' | 'unterminated_delimiter' | 'unknown_modifier' | 'unsupported_eval'; readonly offset: number };

function isSpace(b: number): boolean { return b === 32 || (b >= 9 && b <= 13); }
function isAlnum(b: number): boolean { return (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122); }
function endDelimiter(b: number): number {
  switch (b) { case 40: return 41; case 91: return 93; case 123: return 125; case 60: return 62; default: return b; }
}

/** The full delimited input is bounded before copying or parsing. The returned
 * body owns its bytes and can contain NUL. Limits include delimiters/modifiers. */
export function parsePhpPregPattern(pattern: Uint8Array, profile: PhpPregProfile, maxPatternBytes: number): PhpPregPatternResult {
  const captured = captureProfile(profile);
  if (!captured) {
    return { ok: false, reason: 'invalid_profile', offset: 0 };
  }
  const bytes = copyPhpBytes(pattern, maxPatternBytes);
  let pos = 0;
  while (pos < bytes.length && isSpace(bytes[pos]!)) pos++;
  if (pos === bytes.length) return { ok: false, reason: 'empty_pattern', offset: pos };
  const open = bytes[pos++]!;
  if (isAlnum(open) || open === 92 || open === 0) return { ok: false, reason: 'invalid_delimiter', offset: pos - 1 };
  const close = endDelimiter(open);
  const start = pos;
  let depth = 1;
  while (pos < bytes.length) {
    const b = bytes[pos]!;
    if (b === 92 && pos + 1 < bytes.length) { pos += 2; continue; }
    if (open === close) { if (b === close) break; }
    else if (b === close) { if (--depth <= 0) break; }
    else if (b === open) depth++;
    pos++;
  }
  if (pos === bytes.length) return { ok: false, reason: 'unterminated_delimiter', offset: pos };
  const body = bytes.slice(start, pos++);
  let compileOptions = 0;
  let extraCompileOptions = 0;
  let evalOffset = -1;
  for (; pos < bytes.length; pos++) {
    switch (bytes[pos]!) {
      case 105: compileOptions |= PCRE2_COMPILE.CASELESS; break;
      case 109: compileOptions |= PCRE2_COMPILE.MULTILINE; break;
      case 115: compileOptions |= PCRE2_COMPILE.DOTALL; break;
      case 120: compileOptions |= PCRE2_COMPILE.EXTENDED; break;
      case 65: compileOptions |= PCRE2_COMPILE.ANCHORED; break;
      case 68: compileOptions |= PCRE2_COMPILE.DOLLAR_ENDONLY; break;
      case 85: compileOptions |= PCRE2_COMPILE.UNGREEDY; break;
      case 74: compileOptions |= PCRE2_COMPILE.DUPNAMES; break;
      case 117: compileOptions |= PCRE2_COMPILE.UTF | PCRE2_COMPILE.UCP; break;
      case 83: case 88: case 32: case 10: case 13: break;
      case 110:
        if (captured.phpMinor === '8.0' || captured.phpMinor === '8.1') return { ok: false, reason: 'unknown_modifier', offset: pos };
        compileOptions |= PCRE2_COMPILE.NO_AUTO_CAPTURE; break;
      case 114:
        if ((captured.phpMinor !== '8.4' && captured.phpMinor !== '8.5') || !captured.pcre2CaselessRestrict) return { ok: false, reason: 'unknown_modifier', offset: pos };
        extraCompileOptions |= PCRE2_EXTRA_CASELESS_RESTRICT; break;
      case 101:
        if (captured.phpMinor === '8.4' || captured.phpMinor === '8.5') return { ok: false, reason: 'unknown_modifier', offset: pos };
        if (evalOffset < 0) evalOffset = pos;
        break;
      default: return { ok: false, reason: 'unknown_modifier', offset: pos };
    }
  }
  if (evalOffset >= 0) return { ok: false, reason: 'unsupported_eval', offset: evalOffset };
  return { ok: true, body, compileOptions: compileOptions >>> 0, extraCompileOptions: extraCompileOptions >>> 0 };
}
