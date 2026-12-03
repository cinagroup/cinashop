import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectSeckillVisibilityPredecessor } from './seckillVisibilitySourceBinding';
import { projectApprovedDependencyPredecessor } from './approvedDependencySourceBinding';

interface Image { bytes: number; sha256: string; gitBlobSha1: string }
interface Proof {
  version: number;
  predecessorCommit: string;
  sources: Array<{
    file: string;
    current: Image;
    predecessor: Image;
    inverseEdits: Array<{ start: number; after: string[]; before: string[] }>;
  }>;
}

const file = resolve(import.meta.dirname, '../fixtures/kefu-proof-reader-source-binding-20261202.json');
const raw = readFileSync(file);
const sha256 = (source: string | Buffer) => createHash('sha256').update(source).digest('hex');
if (sha256(raw) !== '21f06fb72cb87adaa7b6cacea3eaf5b6522efeeb85a94d56fb3f0812770fdcac') throw Error('Kefu proof reader evidence differs');
const proof: Proof = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
if (proof.version !== 1 || proof.predecessorCommit !== '4cf1d188172c18e45cbfdf8939045dfae1e5359e') {
  throw Error('Kefu proof reader origin differs');
}

const cashierRaw = readFileSync(resolve(import.meta.dirname, '../fixtures/assisted-cashier-scope-predecessor-20261203.json'));
if (sha256(cashierRaw) !== 'b6757e94e6b29fd7d6b664e6e2695d02e9909de3159295432f4038fb93dd298f') throw Error('Assisted cashier source evidence differs');
const cashier: Pick<Proof, 'sources'> = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(cashierRaw));

function matches(source: string, image: Image): boolean {
  const bytes = Buffer.byteLength(source);
  return bytes === image.bytes && sha256(source) === image.sha256 &&
    createHash('sha1').update(`blob ${bytes}\0`).update(source).digest('hex') === image.gitBlobSha1;
}

/** Reconstruct the three unmodified test readers used by the dated Kefu and
 * public product proofs, including the complete pre-change Git blob identity. */
export function projectKefuProofReaderPredecessor(file: string, source: string): string {
  if (file === 'workers-ts/test/public-product-estimate-source-continuity.test.ts') {
    return projectApprovedDependencyPredecessor(file, projectSeckillVisibilityPredecessor(file, source));
  }
  const row = cashier.sources.find(entry => entry.file === file) ?? proof.sources.find(entry => entry.file === file);
  if (!row) return source;
  if (!matches(source, row.current)) throw Error('Kefu proof reader complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = lines.length;
  for (const { start, after, before } of [...row.inverseEdits].reverse()) {
    if (!Number.isSafeInteger(start) || start < 0 || start + after.length > boundary ||
        !after.every((line, offset) => line === lines[start + offset])) throw Error('Kefu proof reader inverse differs');
    lines.splice(start, after.length, ...before);
    boundary = start;
  }
  const previous = lines.join('');
  if (!matches(previous, row.predecessor)) throw Error('Kefu proof reader complete Git predecessor differs');
  return previous;
}
