import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Image { bytes: number; sha256: string; gitBlobSha1: string }
interface Source {
  file: string;
  current: Image;
  predecessor: Image;
  additions: { start: number; lines: string[] }[];
}

const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/seckill-visit-queue-source-binding-20261202.json'));
const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
if (sha256(raw) !== 'f4253235b4664f0f41fe13851cd556230851f6b945eab55b82686fb96248a2a8')
  throw Error('Seckill visit queue proof differs');
const proof: { predecessorCommit: string; sources: Source[] } = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));

function matches(source: string, image: Image): boolean {
  const bytes = Buffer.byteLength(source);
  return bytes === image.bytes && sha256(source) === image.sha256
    && createHash('sha1').update('blob ' + bytes + '\0').update(source).digest('hex') === image.gitBlobSha1;
}

/** Historical tests verify the complete physical queue source before exposing the earlier release. */
export function projectSeckillVisitQueuePredecessor(file: string, source: string): string {
  const row = proof.sources.find(item => item.file === file);
  if (!row) return source;
  if (typeof source !== 'string' || !matches(source, row.current)) throw Error('Seckill visit queue complete current source differs');
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let boundary = lines.length;
  for (const addition of [...row.additions].reverse()) {
    if (!Number.isSafeInteger(addition.start) || addition.start < 0 || !addition.lines.length
      || addition.start + addition.lines.length > boundary
      || !addition.lines.every((line, offset) => lines[addition.start + offset] === line))
      throw Error('Seckill visit queue exact addition differs');
    lines.splice(addition.start, addition.lines.length);
    boundary = addition.start;
  }
  const previous = lines.join('');
  if (!matches(previous, row.predecessor)) throw Error('Seckill visit queue complete predecessor differs');
  return previous;
}
