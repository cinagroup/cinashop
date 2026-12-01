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
  /^Using '[^']+' subpath '[^']+' with target '[^']+'\.$/,
  /^'[^']+' does not have a '[^']+' field\.$/,
  /^Resolving real path for '[^']+', result '[^']+'\.$/,
  /^Resolving with primary search path '[^']+'\.$/,
  /^Looking up in '[^']+' folder, initial location '[^']+'\.$/,
  /^File name '[^']+' has a '[^']+' extension - stripping it\.$/,
];
const moduleStart = /^======== Resolving module '([^']+)' from '([^']+)'\. ========$/;
const typeStart = /^======== Resolving type reference directive '([^']+)', containing file '([^']+)', root directory '[^']*'\. ========$/;
const moduleEnd = /^======== Module name '([^']+)' was (?:successfully resolved to '([^']+)'(?: with Package ID '([^']+)')?|(not resolved))\. ========$/;
const typeEnd = /^======== Type reference directive '([^']+)' was (?:successfully resolved to '([^']+)'(?: with Package ID '([^']+)')?, primary: (?:true|false)|(not resolved))\. ========$/;
const modeLine = /^Resolving in (CJS|ESM) mode with conditions (.+)\.$/;
const cacheLine = /^Resolution for module '([^']+)' was found in cache from location '([^']+)'\.$/;
const syntheticLib = /^__lib_node_modules_lookup_lib\.[A-Za-z0-9.\-_]+\.d\.ts__\.ts$/;
const libName = /^lib\.[A-Za-z0-9.\-_]+\.d\.ts$/;

export function parseResolutionTrace(text, options) {
  if (typeof text !== 'string' || !text.endsWith('\n') || text.includes('\r') || !options || options.captureComplete !== true) bad('incomplete capture');
  const repoRoot = abs(options.repoRoot), libRoot = abs(options.compilerLibRoot);
  if (!Array.isArray(options.rootFiles) || !options.rootFiles.length || !Array.isArray(options.ambientFiles) || !options.ambientFiles.length || !Array.isArray(options.ambientOrigins) || !options.ambientOrigins.length) bad('explicit roots and ambient identity required');
  const roots = options.rootFiles.map(abs), ambient = options.ambientFiles.map(abs), origins = options.ambientOrigins.map(abs);
  if (new Set(roots).size !== roots.length || new Set(ambient).size !== ambient.length || new Set(origins).size !== origins.length) bad('duplicate expected identity');
  const mapping = options.ambientRequestMap;
  if (!mapping || Object.getPrototypeOf(mapping) !== Object.prototype && Object.getPrototypeOf(mapping) !== null) bad('explicit ambient request map required');
  for (const [request, target] of Object.entries(mapping)) if (!request || typeof target !== 'string' || !target) bad('invalid ambient request map');
  const files = new Set(), edges = new Map(), history = []; let block = null, inFiles = false;
  const add = edge => {
    const k = key([edge.kind, edge.from, edge.request, edge.mode, edge.conditions]);
    if (edges.has(k) && key(edges.get(k)) !== key(edge)) bad('conflicting resolution');
    edges.set(k, edge); history.push(edge);
  };
  let lineNumber = 0;
  for (const line of text.slice(0, -1).split('\n')) {
    lineNumber++;
    if (!line || line.includes('\0')) bad('empty or invalid line');
    let m;
    if ((m = line.match(moduleStart)) || (m = line.match(typeStart))) {
      if (inFiles || block) bad('nested or late resolution');
      block = { kind: line.startsWith('======== Resolving module ') ? 'module' : 'type', request: m[1], from: abs(m[2]), mode: null, conditions: null, cache: null };
      continue;
    }
    if ((m = line.match(moduleEnd)) || (m = line.match(typeEnd))) {
      if (!block || m[1] !== block.request || (line.startsWith('======== Module name ') ? 'module' : 'type') !== block.kind) bad('unmatched resolution end');
      const resolved = m[2] ? abs(m[2]) : null, packageId = m[3] ?? null;
      if (block.cache) {
        const candidates = history.filter(e => e.kind === 'module' && e.request === block.request && path.posix.dirname(e.rawFrom) === block.cache && e.resolved === resolved && e.packageId === packageId);
        const identities = new Map(candidates.map(e => [key([e.mode,e.conditions]),e]));
        if (identities.size !== 1 || block.mode !== null || block.conditions !== null) bad('ambiguous cached resolution');
        const cached = [...identities.values()][0]; block.mode = cached.mode; block.conditions = cached.conditions;
      }
      let from = block.from, request = block.request;
      if (block.kind === 'type' && origins.includes(from)) {
        if (!Object.hasOwn(mapping,request) || !resolved || !ambient.includes(resolved)) bad('unverified inferred ambient');
        request = mapping[request]; from = '@explicit-types';
      }
      const library = block.kind === 'module' && syntheticLib.test(path.posix.basename(from)) && request.startsWith('@typescript/lib-');
      add({kind:block.kind,from,rawFrom:block.from,request,mode:block.mode,conditions:block.conditions,resolved,packageId,category:library?'compiler-library-lookup':'project'});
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
    if (line.startsWith('========')) bad(`unknown resolution boundary at line ${lineNumber}: ${line.slice(0, 160)}`);
    if (!inFiles && traceDetail.some(re => re.test(line))) continue;
    if (!block && line.startsWith('/')) {
      inFiles = true; const file=abs(line); if(files.has(file)) bad('duplicate file'); files.add(file); continue;
    }
    bad(`unknown trace line ${lineNumber}: ${line.slice(0, 160)}`);
  }
  if (block || !inFiles || [...roots,...ambient].some(f => !files.has(f))) bad('incomplete resolution or file list');
  for (const f of ambient) if (![...edges.values()].some(e => e.kind==='type' && e.from==='@explicit-types' && e.resolved===f)) bad('missing ambient resolution');
  const records=[...edges.values()].map(({rawFrom,...e})=>e).sort((a,b)=>key(a).localeCompare(key(b),'en'));
  const fileRows=[...files].sort().map(file=>({path:file,category:inside(libRoot,file)&&libName.test(path.posix.basename(file))?'compiler-library':'project'}));
  return Object.freeze({complete:true,repoRoot,compilerLibRoot:libRoot,edges:records,files:fileRows});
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
  const mismatches={projectEdges:{leftOnly:difference(lp,rp),rightOnly:difference(rp,lp)},projectFiles:{leftOnly:difference(lf,rf),rightOnly:difference(rf,lf)},libraryEdges:{leftOnly:difference(ll,rl),rightOnly:difference(rl,ll)},libraryFiles:{leftOnly:la.filter(x=>!ra.includes(x)),rightOnly:ra.filter(x=>!la.includes(x))}};
  const projectEqual = !mismatches.projectEdges.leftOnly.length&&!mismatches.projectEdges.rightOnly.length&&!mismatches.projectFiles.leftOnly.length&&!mismatches.projectFiles.rightOnly.length;
  const equal = projectEqual && !mismatches.libraryEdges.leftOnly.length && !mismatches.libraryEdges.rightOnly.length
    && !mismatches.libraryFiles.leftOnly.length && !mismatches.libraryFiles.rightOnly.length;
  return {complete:true,equal,projectEqual,mismatches,limitations:['Trace agreement does not prove semantic or diagnostic equivalence.','Compiler library contents and library lookup differences require separate review.']};
}
