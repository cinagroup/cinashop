import { normalizeChannelCodeAuthor, type ChannelCodeAuthor } from '@/services/work/EnterpriseWechatChannelCodeContract';

/** Offline contract only. The caller MUST authenticate context and provide a
 * complete, transactionally locked history for the corp before using a decision. */
type Kind = 'CREATE' | 'UPDATE' | 'DELETE';
type Context = Readonly<{ corpId: string; actorId: number }>;
type Command = Readonly<{ requestKey: string; kind: Kind; channelId: number | null;
  expectedRevision: number | null; author: ChannelCodeAuthor | null }>;
export type Captured = Readonly<{ context: Context; command: Command; canonical: string; requestHash: string }>;
type Status = 'PENDING'|'ENQUEUING'|'ENQUEUED'|'PROCESSING'|'RETRYABLE'|'RECONCILING'|'SUCCEEDED'|'UNKNOWN'|'DEAD'|'CLOSED'|'CANCELLED';
type History = Readonly<{ requestKey: string; requestHash: string; operationId: string;
  channelId: number | null; kind: Kind | 'REFRESH'; status: Status; everUnknown: boolean }>;
type Decision = Readonly<{ kind: 'replay'; operationId: string } | { kind: 'conflict' | 'blocked' | 'unblocked_history' }>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hash = /^[0-9a-f]{64}$/;
const statuses: readonly Status[] = ['PENDING','ENQUEUING','ENQUEUED','PROCESSING','RETRYABLE','RECONCILING','SUCCEEDED','UNKNOWN','DEAD','CLOSED','CANCELLED'];
const kinds: readonly Kind[] = ['CREATE','UPDATE','DELETE'];
const historyKinds = [...kinds, 'REFRESH'] as const;
const unresolved: readonly Status[] = ['PENDING','ENQUEUING','ENQUEUED','PROCESSING','RETRYABLE','RECONCILING','UNKNOWN'];
const MAX_SNAPSHOT_BYTES = 262_144;
function invalid(): never { throw new Error('channel_command_invalid'); }
function validString(value: string): boolean {
  return !/[\u0000\ud800-\udfff]/u.test(value);
}
/** Character-width predicate only, not full author or provider validation.
 * The eventual writer must persist the same compact weekdays JSON, or perform
 * this check again against its own exact serialized text. */
export function fitsLegacyChannelColumn(column: 'cycle.wokr_time' | 'limit.userid', text: string): boolean {
  if (typeof text !== 'string' || !validString(text)) return false;
  const width = column === 'cycle.wokr_time' ? 50 : column === 'limit.userid' ? 64 : invalid();
  return Array.from(text).length <= width;
}
function assertLegacyChannelWidths(author: ChannelCodeAuthor): void {
  if (author.cycle.some(item => !fitsLegacyChannelColumn('cycle.wokr_time', JSON.stringify(item.wokr_time)))
    || author.useridLimit.some(item => !fitsLegacyChannelColumn('limit.userid', item.userid)))
    throw new Error('channel_command_legacy_column_width');
}
/** Snapshot before reading fields: reject accessors, sparse arrays, prototypes,
 * symbols and invalid Unicode. Bounds apply to both input and output. */
function countText(value: string, budget: { nodes: number; bytes: number }): void {
  if (value.length > 65_536 || !validString(value)) invalid();
  // Count escaped UTF-8 as it would appear in JSON, before the complete
  // canonical string is constructed. Per-node overhead is counted separately.
  budget.bytes += new TextEncoder().encode(JSON.stringify(value)).byteLength;
  if (budget.bytes > MAX_SNAPSHOT_BYTES) throw new Error('channel_command_input_limit');
}
function snapshot(value: unknown, depth = 0, budget = { nodes: 0, bytes: 0 }): any {
  if (++budget.nodes > 20_000 || depth > 20) return invalid();
  budget.bytes += 2; // delimiters / separators; conservative per value
  if (budget.bytes > MAX_SNAPSHOT_BYTES) throw new Error('channel_command_input_limit');
  if (typeof value === 'string') { countText(value, budget); return value; }
  if (value === null || typeof value === 'boolean') { countText(String(value), budget); return value; }
  if (typeof value === 'number') { if (!Number.isSafeInteger(value)) return invalid(); countText(String(value), budget); return value; }
  if (typeof value !== 'object') return invalid();
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return invalid();
    if (value.length > 5_000 || Reflect.ownKeys(value).length !== value.length + 1) return invalid();
    return Array.from({ length: value.length }, (_, i) => {
      const d = Object.getOwnPropertyDescriptor(value, String(i));
      if (!d || !d.enumerable || !('value' in d)) return invalid();
      return snapshot(d.value, depth + 1, budget);
    });
  }
  if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) return invalid();
  const result: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') return invalid();
    countText(key, budget);
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !d.enumerable || !('value' in d)) return invalid();
    result[key] = snapshot(d.value, depth + 1, budget);
  }
  return result;
}
function record(value: any, fields: readonly string[]): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length
    || fields.some(k => !Object.hasOwn(value,k)) || Object.keys(value).some(k => !fields.includes(k))) return invalid();
  return value;
}
function positive(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) return invalid();
  return value;
}
function canonical(value: any): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object')
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
function freeze(value: any): any {
  if (value !== null && typeof value === 'object') { for (const v of Object.values(value)) freeze(v); Object.freeze(value); }
  return value;
}
export async function captureCommand(contextInput: unknown, input: unknown): Promise<Captured> {
  const contextRaw = record(snapshot(contextInput), ['corpId','actorId']);
  if (typeof contextRaw.corpId !== 'string' || !/^[A-Za-z0-9_-]{1,18}$/.test(contextRaw.corpId)) return invalid();
  const context = { corpId: contextRaw.corpId, actorId: positive(contextRaw.actorId) };
  const raw = snapshot(input);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return invalid();
  if (typeof raw.kind !== 'string' || !kinds.includes(raw.kind)) return invalid();
  const kind: Kind = raw.kind;
  record(raw, kind === 'CREATE' ? ['kind','requestKey','author'] : kind === 'UPDATE'
    ? ['kind','requestKey','channelId','expectedRevision','author'] : ['kind','requestKey','channelId','expectedRevision']);
  if (typeof raw.requestKey !== 'string' || !uuid.test(raw.requestKey)) return invalid();
  const author = kind === 'DELETE' ? null : snapshot(normalizeChannelCodeAuthor(raw.author));
  if (author !== null) assertLegacyChannelWidths(author);
  const command: Command = { kind, requestKey: raw.requestKey,
    channelId: kind === 'CREATE' ? null : positive(raw.channelId),
    expectedRevision: kind === 'CREATE' ? null : positive(raw.expectedRevision), author };
  const wire = canonical({ version: 1, context, command });
  const bytes = new TextEncoder().encode(wire);
  if (bytes.length > 65_536) return invalid();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const requestHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
  return freeze({ context, command, canonical: wire, requestHash });
}
/** history is a trusted complete window, obtained under the SAME transaction
 * and concurrency fence as acceptance. It must contain the exact request-key
 * row and every row relevant to the history predicate. This function cannot
 * prove the query's completeness or the caller's authorization.
 * It conservatively blocks all ever-unknown histories until a separately designed
 * durable resolution protocol exists, even when they have terminal status. */
export async function decideCommand(contextInput: unknown, input: unknown, historyInput: unknown): Promise<Decision> {
  // Snapshot history before crypto's first await so a caller cannot change it
  // between command capture and the history decision.
  const envelope = record(snapshot(historyInput), ['corpId','trustedCompleteWindow','operations']);
  const captured = await captureCommand(contextInput, input);
  if (envelope.trustedCompleteWindow !== true || envelope.corpId !== captured.context.corpId || !Array.isArray(envelope.operations)) return invalid();
  const seen = new Set<string>();
  const operations = new Set<string>();
  const history: History[] = envelope.operations.map((value: unknown) => {
    const row = record(value, ['requestKey','requestHash','operationId','channelId','kind','status','everUnknown']);
    if (typeof row.requestKey !== 'string' || !uuid.test(row.requestKey) || seen.has(row.requestKey)
      || typeof row.operationId !== 'string' || !uuid.test(row.operationId) || operations.has(row.operationId)
      || typeof row.requestHash !== 'string' || !hash.test(row.requestHash)
      || !historyKinds.includes(row.kind) || !statuses.includes(row.status) || typeof row.everUnknown !== 'boolean'
      || ((row.status === 'UNKNOWN' || row.status === 'RECONCILING') && !row.everUnknown)) return invalid();
    seen.add(row.requestKey); operations.add(row.operationId);
    const channelId = row.channelId === null && row.kind === 'CREATE' ? null : positive(row.channelId);
    return { ...row, channelId } as History;
  });
  const previous = history.find(h => h.requestKey === captured.command.requestKey);
  // Replay only returns the recorded operation identity for a read-only receipt
  // lookup. It never authorizes enqueueing, redispatch or any provider call.
  if (previous) return previous.requestHash === captured.requestHash && previous.kind === captured.command.kind
    && (captured.command.channelId === null || previous.channelId === captured.command.channelId)
    ? Object.freeze({kind:'replay',operationId:previous.operationId}) : Object.freeze({kind:'conflict'});
  const relevant = history.filter(h => captured.command.kind === 'CREATE'
    ? h.kind === 'CREATE' : h.channelId === captured.command.channelId || (h.kind === 'CREATE' && h.channelId === null));
  // An unidentified create remains an ownership uncertainty even if its status
  // says SUCCEEDED or another terminal state; no ownership evidence is present.
  if (relevant.some(h => (h.kind === 'CREATE' && h.channelId === null)
    || h.everUnknown || h.status === 'DEAD' || unresolved.includes(h.status))) return Object.freeze({kind:'blocked'});
  return Object.freeze({kind:'unblocked_history'});
}
