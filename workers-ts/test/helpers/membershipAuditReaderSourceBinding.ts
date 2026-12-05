import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { projectInviteDashboardRoutes } from './inviteDashboardRouteBinding';

interface Image { bytes: number; sha256: string; gitBlobSha1: string }
interface Edit { start: number; after: string[]; before: string[] }
interface Change { file: string; current: Image; inverseEdits: Edit[] }
interface Proof {
  schema: number; datedCommit: string;
  registeredSource: Change & { predecessor: Image; baseCommit: string };
  readerWiring: Change & { predecessor: Image };
  membershipReader: { file: string; sha256: string };
  sourceChanges: Array<Change & { dated: Image | null }>;
  report: { current: Image; dated: Image };
  routes: { currentCount: number; currentSha256: string; additions: string[] };
}
const digest = (source: string | Buffer) => createHash('sha256').update(source).digest('hex');
export const decodeMembershipAuditBytes = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const raw = readFileSync(resolve(import.meta.dirname, '../fixtures/membership-current-admin-audit-20261202.json'));
if (digest(raw) !== '162f20c3fc27e41af8e9eab3843e0553c176a33af5081202bbe1cb00139add95') throw Error('Membership live audit evidence differs');
const proof: Proof = JSON.parse(decodeMembershipAuditBytes(raw));
if (proof.schema !== 1 || proof.datedCommit !== '7e41a20eb64c99491847fab136a5890721689654') throw Error('Membership live audit origin differs');
function immutable<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}
export const membershipLiveAuditProof = immutable(proof);

export function verifyMembershipImage(bytes: Buffer, image: Image): void {
  if (bytes.length !== image.bytes || digest(bytes) !== image.sha256 ||
      createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex') !== image.gitBlobSha1) {
    throw Error('Membership continuity complete current source differs');
  }
}

export function reverseMembershipAuditInput(source: Buffer, change: Change, previous: Image): Buffer {
  verifyMembershipImage(source, change.current);
  const lines = decodeMembershipAuditBytes(source).match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let end = lines.length;
  for (const edit of [...change.inverseEdits].reverse()) {
    if (!Number.isSafeInteger(edit.start) || edit.start < 0 || edit.start + edit.after.length > end ||
        !edit.after.every((line, n) => lines[edit.start + n] === line)) throw Error('Membership audit source edit differs');
    lines.splice(edit.start, edit.after.length, ...edit.before);
    end = edit.start;
  }
  const result = Buffer.from(lines.join(''));
  verifyMembershipImage(result, previous);
  return result;
}

export function projectMembershipAuditReaderPredecessor(file: string, source: string): string {
  const change = [proof.readerWiring, proof.registeredSource].find(row => row.file === file);
  return change ? decodeMembershipAuditBytes(reverseMembershipAuditInput(Buffer.from(source), change, change.predecessor)) : source;
}

export function projectRoutesToMembership(current: ReadonlySet<string>): Set<string> {
  current = projectInviteDashboardRoutes(current);
  const hash = (routes: ReadonlySet<string>) => digest(JSON.stringify([...routes].sort()));
  if (current.size !== proof.routes.currentCount || hash(current) !== proof.routes.currentSha256) {
    throw Error('Membership continuity complete current registered routes differ');
  }
  const before = new Set(current);
  for (const route of proof.routes.additions) if (!before.delete(route)) throw Error('Membership added route differs');
  if (before.size !== 154 || hash(before) !== '0eb0c11ffa0f17b74ee2b39289e6eac0c17893fd36bbfc49871330bdc9e374fc') {
    throw Error('Membership dated route inventory differs');
  }
  return before;
}
