import path from 'node:path';

// Only parse a completed capture from a successful --listFilesOnly
// --traceResolution invocation. No filesystem access or compiler execution.
const bad = message => { throw new Error(`resolution trace: ${message}`); };
const abs = value => {
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\0') || value.includes('\\')) bad('expected POSIX absolute path');
  return path.posix.normalize(value);
};
const inside = (root, file) => file.startsWith(root === '/' ? '/' : root + '/');
const key = value => JSON.stringify(value);
const traceDetail = [
  /^Explicitly specified module resolution kind: '[^']+'\.$/,
  /^'[^']+' option is set to '[^']+', using this value to resolve non-relative module name '[^']+'\.$/,
  /^'[^']+' option is specified, looking for a pattern to match module name '[^']+'\.$/,
  /^Module name '[^']+', matched pattern '[^']+'\.$/,
  /^Trying substitution '[^']+', candidate module location: '[^']+'\.$/,
  /^Loading module as file \/ folder, candidate module location '[^']+', target file types: [A-Za-z, ]+\.$/,
  /^Loading module '[^']+' from '[^']+' folder, target file types: [A-Za-z, ]+\.$/,
  /^Resolving module name '[^']+' relative to base url '[^']+' - '[^']+'\.$/,
  /^File '[^']+' (?:does not exist(?: according to earlier cached lookups)?|exists according to earlier cached lookups|exists - use it as a name resolution result)\.$/,
  /^Directory '[^']+' does not exist, skipping all lookups in it\.$/,
  /^Scoped package detected, looking in '[^']+'$/,
  /^Searching all ancestor node_modules directories for (?:preferred|fallback) extensions: [A-Za-z, ]+\.$/,
  /^Found '[^']+' at '[^']+'\.$/,
  /^Entering conditional exports\.$/, /^Exiting conditional exports\.$/,
  /^Matched '[^']+' condition '[^']+'\.$/, /^Resolved under condition '[^']+'\.$/,
  /^Saw non-matching condition '[^']+'\.$/,
  /^Failed to resolve under condition '[^']+'\.$/,
  /^Resolution of non-relative name failed; trying with modern Node resolution features disabled to see if npm library needs configuration update\.$/,
  /^Using '[^']+' subpath '[^']+' with target '[^']+'\.$/,
  /^'[^']+' does not have a '[^']+' field\.$/,
  /^'[^']+' has a '[^']+' field\.$/,
  /^'package\.json' has a 'typesVersions' field with version-specific path mappings\.$/,
  /^'package\.json' has a 'typesVersions' entry '[^']+' that matches compiler version '[^']+', looking for a pattern to match module name '[^']+'\.$/,
  /^'package\.json' does not have a 'typesVersions' entry that matches version '[0-9]+\.[0-9]+'\.$/,
  /^'[^']+' has '[^']+' field '[^']+' that references '[^']+'\.$/,
  /^Failed to find peerDependency '[^']+'\.$/,
  /^Found peerDependency '[^']+' with '[^']+' version\.$/,
  /^Resolving real path for '[^']+', result '[^']+'\.$/,
  /^Resolving with primary search path '[^']+'\.$/,
  /^Looking up in '[^']+' folder, initial location '[^']+'\.$/,
  /^File name '[^']+' has a '[^']+' extension - stripping it\.$/,
];
const moduleStart = /^======== Resolving module '([^']+)' from '([^']+)'\. ========$/;
const typeStart = /^======== Resolving type reference directive '([^']+)', containing file '([^']+)'(?:, root directory '[^']*')?\. ========$/;
const moduleEnd = /^======== Module name '([^']+)' was (?:successfully resolved to '([^']+)'(?: with Package ID '([^']+)')?|(not resolved))\. ========$/;
const typeEnd = /^======== Type reference directive '([^']+)' was (?:successfully resolved to '([^']+)'(?: with Package ID '([^']+)')?, primary: (true|false)|(not resolved))\. ========$/;
const modeLine = /^Resolving in (CJS|ESM) mode with conditions (.+)\.$/;
const cacheLine = /^Resolution for module '([^']+)' was found in cache from location '([^']+)'\.$/;
const syntheticLib = /^__lib_node_modules_lookup_lib\.[A-Za-z0-9.\-_]+\.d\.ts__\.ts$/;
const libName = /^lib\.[A-Za-z0-9.\-_]+\.d\.ts$/;

function* textLines(text) {
  let position = 0;
  while (position < text.length) {
    const end = text.indexOf('\n', position);
    if (end < 0) bad('incomplete capture');
    yield text.slice(position, end);
    position = end + 1;
  }
}
export function parseResolutionTrace(text, options) {
  if (typeof text !== 'string' || !text.endsWith('\n')) bad('incomplete capture');
  return parseResolutionTraceLines(textLines(text), options);
}
export function parseResolutionTraceLines(lines, options) {
  if (!lines || typeof lines[Symbol.iterator] !== 'function' || !options || options.captureComplete !== true) bad('incomplete capture');
  const repoRoot = abs(options.repoRoot), libRoot = abs(options.compilerLibRoot);
  if (!Array.isArray(options.rootFiles) || !options.rootFiles.length || !Array.isArray(options.ambientFiles) || !options.ambientFiles.length || !Array.isArray(options.ambientOrigins) || !options.ambientOrigins.length) bad('explicit roots and ambient identity required');
  const roots = options.rootFiles.map(abs), ambient = options.ambientFiles.map(abs), origins = options.ambientOrigins.map(abs);
  if (new Set(roots).size !== roots.length || new Set(ambient).size !== ambient.length || new Set(origins).size !== origins.length) bad('duplicate expected identity');
  const mapping = options.ambientRequestMap;
  if (!mapping || Object.getPrototypeOf(mapping) !== Object.prototype && Object.getPrototypeOf(mapping) !== null) bad('explicit ambient request map required');
  for (const [request, target] of Object.entries(mapping)) if (!request || typeof target !== 'string' || !target) bad('invalid ambient request map');
  const files = new Set(), edges = new Map(), ambientModules = new Map(), cacheIndex = new Map(); let block = null, inFiles = false;
  const uses = new Map(), witnesses = new Map();
  const add = edge => {
    const k = key([edge.kind, edge.from, edge.request, edge.mode, edge.conditions]);
    if (edges.has(k) && key(edges.get(k)) !== key(edge)) bad('conflicting resolution');
    if (!edges.has(k) && edges.size >= 100000) bad('edge limit exceeded');
    edges.set(k, edge);
    if (edge.kind === 'module') {
      const cacheKey = key([edge.request,path.posix.dirname(edge.rawFrom),edge.resolved,edge.packageId]);
      const candidates = cacheIndex.get(cacheKey) ?? new Map();
      candidates.set(key([edge.mode,edge.conditions]),{mode:edge.mode,conditions:edge.conditions});
      cacheIndex.set(cacheKey,candidates);
    }
  };
  let lineNumber = 0;
  for (const line of lines) {
    lineNumber++;
    if (lineNumber > 1000000) bad('line limit exceeded');
    if (typeof line !== 'string' || !line || line.length > 65536 || line.includes('\0') || line.includes('\r') || line.includes('\n')) bad('empty or invalid line');
    let m;
    if ((m = line.match(moduleStart)) || (m = line.match(typeStart))) {
      if (inFiles || block) bad('nested or late resolution');
      block = { kind: line.startsWith('======== Resolving module ') ? 'module' : 'type', request: m[1], from: abs(m[2]), mode: null, conditions: null, cache: null };
      continue;
    }
    if ((m = line.match(moduleEnd)) || (m = line.match(typeEnd))) {
      if (!block || m[1] !== block.request || (line.startsWith('======== Module name ') ? 'module' : 'type') !== block.kind) bad('unmatched resolution end');
      const resolved = m[2] ? abs(m[2]) : null, packageId = m[3] ?? null;
      const useKey = key([block.from, block.request]);
      const prior = uses.get(useKey);
      if (block.cache && block.mode === null) {
        const identities = cacheIndex.get(key([block.request,block.cache,resolved,packageId])) ?? new Map();
        let cached;
        if (identities.size > 1 && options.originalCacheWitness) {
          // Both modes can resolve to the same .d.ts and package. Bind this
          // occurrence to the independently observed original import order.
          if (!witnesses.has(useKey)) witnesses.set(useKey, options.originalCacheWitness(block.from, block.request));
          const desired = witnesses.get(useKey)[prior?.length ?? 0];
          if (desired) cached = identities.get(key([desired.mode, desired.conditions]));
        } else if (identities.size === 1) cached = identities.values().next().value;
        if (!cached || block.conditions !== null) bad(`ambiguous cached resolution at line ${lineNumber} (${identities.size} mode candidates): ${line.slice(0,160)}`);
        block.mode = cached.mode; block.conditions = cached.conditions;
      }
      if (block.kind === 'module' && options.originalCacheWitness) {
        const group = prior ?? [];
        group.push({ mode: block.mode, conditions: block.conditions, resolved, packageId });
        uses.set(useKey, group);
      }
      let from = block.from, request = block.request;
      if (block.kind === 'type' && origins.includes(from)) {
        if (!Object.hasOwn(mapping,request) || !resolved || !ambient.includes(resolved)) bad('unverified inferred ambient');
        request = mapping[request]; from = '@explicit-types';
      }
      const library = block.kind === 'module' && syntheticLib.test(path.posix.basename(from)) && request.startsWith('@typescript/lib-');
      add({kind:block.kind,from,rawFrom:block.from,request,mode:block.mode,conditions:block.conditions,resolved,packageId,
        ...(block.kind === 'type' ? { primary: resolved ? m[4] === 'true' : null } : {}),
        category:library?'compiler-library-lookup':'project'});
      block = null; continue;
    }
    if (block && (m = line.match(modeLine))) {
      if (block.mode !== null) bad('duplicate resolution mode');
      block.mode=m[1]; block.conditions=m[2]; continue;
    }
    if (block && (m = line.match(cacheLine))) {
      if (block.kind !== 'module' || block.cache || m[1] !== block.request) bad('invalid cache');
      block.cache=abs(m[2]); continue;
    }
    if (block && (m = line.match(/^Resolution for type reference directive '([^']+)' was found in cache from location '([^']+)'\.$/))) {
      if (block.kind !== 'type' || block.request !== m[1]) bad('invalid type cache');
      abs(m[2]); continue;
    }
    if (block && (m = line.match(/^Skipping module '([^']+)' that looks like an absolute URI, target file types: [A-Za-z, ]+\.$/))) {
      if (block.kind !== 'module' || block.request !== m[1]) bad('invalid skipped module');
      continue;
    }
    if (!block && !inFiles && (m = line.match(/^Module '([^']+)' was resolved as locally declared ambient module in file '([^']+)'\.$/))) {
      const resolved=abs(m[2]);
      const observation={request:m[1],resolved};
      if (!ambientModules.has(key(observation)) && ambientModules.size>=100000) bad('ambient module limit exceeded');
      ambientModules.set(key(observation),observation);
      continue;
    }
    if (line.startsWith('========')) bad(`unknown resolution boundary at line ${lineNumber}: ${line.slice(0, 160)}`);
    if (!inFiles && traceDetail.some(re => re.test(line))) continue;
    if (!block && line.startsWith('/')) {
      inFiles = true; const file=abs(line); if(files.has(file)) bad('duplicate file'); if(files.size>=20000) bad('file limit exceeded'); files.add(file); continue;
    }
    bad(`unknown trace line ${lineNumber}: ${line.slice(0, 160)}`);
  }
  if (block || !inFiles || [...roots,...ambient].some(f => !files.has(f))) bad('incomplete resolution or file list');
  for (const f of ambient) if (![...edges.values()].some(e => e.kind==='type' && e.from==='@explicit-types' && e.resolved===f)) bad('missing ambient resolution');
  for (const [group, expected] of witnesses) {
    if (key(uses.get(group)) !== key(expected)) bad('original cached import sequence differs');
  }
  const records=[...edges.values()].map(({rawFrom,...e})=>e).sort((a,b)=>key(a).localeCompare(key(b),'en'));
  const fileRows=[...files].sort().map(file=>({path:file,category:inside(libRoot,file)&&libName.test(path.posix.basename(file))?'compiler-library':'project'}));
  return Object.freeze({complete:true,repoRoot,compilerLibRoot:libRoot,cacheWitnessGroups:[...witnesses.keys()].map(group => JSON.parse(group)),edges:records,files:fileRows,ambientModules:[...ambientModules.values()].sort((a,b)=>key(a).localeCompare(key(b),'en'))});
}

export function compareResolutionTraces(left, right) {
  if (!left?.complete || !right?.complete || left.repoRoot !== right.repoRoot) bad('incompatible captures');
  const normalized = (items, kind) => items.filter(x => x.category === kind).map(x => key(x)).sort();
  const difference = (a,b) => {const bs=new Set(b);return a.filter(x=>!bs.has(x)).map(x=>JSON.parse(x));};
  const lp=normalized(left.edges,'project'), rp=normalized(right.edges,'project');
  const lf=normalized(left.files,'project'), rf=normalized(right.files,'project');
  const ll=normalized(left.edges,'compiler-library-lookup'), rl=normalized(right.edges,'compiler-library-lookup');
  const libs = (trace) => trace.files.filter(x=>x.category==='compiler-library').map(x=>path.posix.relative(trace.compilerLibRoot,x.path)).sort();
  const la=libs(left),ra=libs(right);
  const lam=left.ambientModules.map(key).sort(), ram=right.ambientModules.map(key).sort();
  const mismatches={projectEdges:{leftOnly:difference(lp,rp),rightOnly:difference(rp,lp)},projectFiles:{leftOnly:difference(lf,rf),rightOnly:difference(rf,lf)},ambientModules:{leftOnly:difference(lam,ram),rightOnly:difference(ram,lam)},libraryEdges:{leftOnly:difference(ll,rl),rightOnly:difference(rl,ll)},libraryFiles:{leftOnly:la.filter(x=>!ra.includes(x)),rightOnly:ra.filter(x=>!la.includes(x))}};
  const projectEqual = !mismatches.projectEdges.leftOnly.length&&!mismatches.projectEdges.rightOnly.length&&!mismatches.projectFiles.leftOnly.length&&!mismatches.projectFiles.rightOnly.length&&!mismatches.ambientModules.leftOnly.length&&!mismatches.ambientModules.rightOnly.length;
  const equal = projectEqual && !mismatches.libraryEdges.leftOnly.length && !mismatches.libraryEdges.rightOnly.length
    && !mismatches.libraryFiles.leftOnly.length && !mismatches.libraryFiles.rightOnly.length;
  return {complete:true,equal,projectEqual,mismatches,limitations:['Trace agreement does not prove semantic or diagnostic equivalence.',
    'Compiler library contents and library lookup differences require separate review.',
    'Type-reference primary flags are retained; originalPath metadata cannot be fully reconstructed from these traces.']};
}
