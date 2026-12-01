import module from '../../vendor/pcre2/pcre2-10.49.wasm';
import { createPcre2Wasm, Pcre2Error } from '../../src/services/work/Pcre2Wasm';
import { parsePhpPregPattern } from '../../src/services/work/PhpPregPattern';
import { replacePhpPregEmpty } from '../../src/services/work/PhpPregReplace';
import { decodePhpFilterRules } from '../../src/services/work/PhpFilterRules';
import { createPhpFilterStringBytes } from '../../src/services/work/PhpFilterString';

const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);
const engine = createPcre2Wasm(module, { maxPatternBytes: 1024, maxSubjectBytes: 4096,
  matchLimit: 100000, depthLimit: 1000, heapLimitKiB: 1024 });

// Explicit source-test profile only. This is not an observed production profile.
const profile = { phpMinor: '8.3', locale: 'C', pcre2CaselessRestrict: true } as const;
export default {
  fetch(request: Request): Response {
    const path = new URL(request.url).pathname;
    if (path === '/filter-string') {
      const bounds = {maxEncodedBytes: 64, maxDecodedBytes: 64, maxRules: 4,
        maxPatternBytes: 1024, maxSubjectBytes: 4096, maxResultBytes: 8192};
      const invalid = createPhpFilterStringBytes({data: bytes('Lygv'), type: 3}, engine, profile, bounds);
      const url = invalid.filter(bytes('https://example.test/x'));
      const plain = invalid.filter(bytes('abc'));
      const block = createPhpFilterStringBytes({data: bytes('L2Iv'), type: 2}, engine, profile, bounds).filter(bytes('abc'));
      return Response.json({url: {kind: url.kind, value: url.kind === 'bytes' ? new TextDecoder().decode(url.value) : null,
        warnings: url.warnings}, plain: {kind: plain.kind, warnings: plain.warnings},
        block: {kind: block.kind, ruleIndex: block.kind === 'blocked' ? block.ruleIndex : null},
        activeHandles: engine.activeHandles()});
    }
    if (path === '/rule-bytes') {
      const rules = decodePhpFilterRules(bytes('L2IvDQovYWMv'),
        { maxEncodedBytes: 64, maxDecodedBytes: 32, maxRules: 4 });
      const patterns = [];
      let value: string;
      try {
        for (const rule of rules) {
          const parsed = parsePhpPregPattern(rule, profile, 1024);
          if (!parsed.ok) throw new Error(`fixture rule failed: ${parsed.reason}`);
          patterns.push(engine.compile(parsed.body, parsed.compileOptions, parsed.extraCompileOptions));
        }
        value = new TextDecoder().decode(replacePhpPregEmpty(bytes('abc'), patterns, 4096));
      } finally { for (const pattern of patterns) pattern.dispose(); }
      return Response.json({ value, ruleCount: rules.length, activeHandles: engine.activeHandles() });
    }
    if (path === '/replace') {
      const parsed = parsePhpPregPattern(bytes('/(?<=foo)bar|中/u'), profile, 1024);
      if (!parsed.ok) throw new Error(`fixture pattern failed: ${parsed.reason}`);
      const pattern = engine.compile(parsed.body, parsed.compileOptions, parsed.extraCompileOptions);
      let output: Uint8Array;
      try { output = replacePhpPregEmpty(bytes('foobar中!'), [pattern], 4096); }
      finally { pattern.dispose(); }
      return Response.json({ value: new TextDecoder().decode(output), activeHandles: engine.activeHandles() });
    }
    if (path === '/invalid-utf') {
      const pattern = engine.compile(bytes('(*UTF).'), 0, 0);
      try {
        pattern.test(new Uint8Array([0xff]), 0, 0);
        return new Response('unexpected match', { status: 500 });
      } catch (error) {
        if (!(error instanceof Pcre2Error)) throw error;
        return Response.json({ stage: error.stage, code: error.code });
      } finally { pattern.dispose(); }
    }
    return Response.json({ imports: WebAssembly.Module.imports(module), activeHandles: engine.activeHandles() });
  },
};
