/** Pure wire contract for this application's persistent, member-only type2/
 * scene2 contact ways. No credentials, transport, clocks or provider text are
 * retained. The transport maps request errors to terminal and malformed write
 * acknowledgements to unknown; a read failure is never an empty directory. */
export const MAX_CONTACT_WAY_MEMBERS = 100;
export const MAX_CONTACT_WAY_PAGE_SIZE = 1_000;
export const MAX_CONTACT_WAY_IDENTIFIER_LENGTH = 64;
export const MAX_CONTACT_WAY_STATE_LENGTH = 30;
export const MAX_CONTACT_WAY_CURSOR_BYTES = 512;
/** Explicit local protocol/storage bound, not an asserted provider URL limit. */
export const MAX_CONTACT_WAY_QR_URL_BYTES = 2_048;

export interface ContactWayCreateRequest {
  type: 2;
  scene: 2;
  skip_verify: boolean;
  state: string;
  user: string[];
  party?: [];
}
export interface ContactWayUpdateRequest {
  config_id: string;
  skip_verify: boolean;
  state: string;
  user: string[];
  party?: [];
}
export interface ContactWayConfigRequest { config_id: string }
export interface ContactWayListRequest {
  start_time?: number;
  end_time?: number;
  cursor?: string;
  limit?: number;
}
export interface ContactWayCreated { config_id: string; qr_code: string }
export interface ContactWayDetails extends ContactWayCreated {
  type: 2;
  scene: 2;
  skip_verify: boolean;
  state: string;
  user: string[];
  party: [];
  is_temp: false;
}
export interface ContactWayPage {
  contact_way: ContactWayConfigRequest[];
  next_cursor: string;
}
export type ContactWayCandidate =
  | { config_id: string; state: string; managed: false; details?: never }
  | { config_id: string; state: string; managed: true; details: ContactWayDetails };

type JsonRecord = Record<string, unknown>;
function invalid(): never { throw new Error('enterprise_wechat_contact_way_contract_invalid'); }
function record(value: unknown, allowedKeys?: readonly string[]): JsonRecord {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
    || allowedKeys && Object.keys(value).some(key => !allowedKeys.includes(key))) return invalid();
  return value as JsonRecord;
}
function identifier(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_CONTACT_WAY_IDENTIFIER_LENGTH
    || !/^[A-Za-z0-9_@.-]+$/u.test(value)) return invalid();
  return value;
}
function state(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_CONTACT_WAY_STATE_LENGTH
    || !/^channelCode-[1-9]\d*$/u.test(value)) return invalid();
  return value;
}
function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid();
  return value;
}
function members(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_CONTACT_WAY_MEMBERS) return invalid();
  const result = Array.from(value).map(identifier);
  if (new Set(result).size !== result.length) return invalid();
  return result;
}
function noDepartments(value: JsonRecord): [] {
  if (Object.hasOwn(value, 'party') && (!Array.isArray(value.party) || value.party.length !== 0)) return invalid();
  return [];
}
function cursor(value: unknown): string {
  if (typeof value !== 'string' || new TextEncoder().encode(value).byteLength > MAX_CONTACT_WAY_CURSOR_BYTES
    || /[\u0000-\u001f\u007f\s\ud800-\udfff]/u.test(value)) return invalid();
  return value;
}
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) return invalid();
  return value;
}
function qrCode(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0
    || new TextEncoder().encode(value).byteLength > MAX_CONTACT_WAY_QR_URL_BYTES
    || !/^https:\/\//iu.test(value) || value.includes('#')
    || /^https:\/\/[^/?#]*@/iu.test(value)
    || /[\u0000-\u001f\u007f\s\\\ud800-\udfff]/u.test(value)) return invalid();
  let url: URL;
  try { url = new URL(value); } catch { return invalid(); }
  if (url.protocol !== 'https:' || url.username || url.password) return invalid();
  return value;
}
function success(value: unknown): JsonRecord {
  const result = record(value);
  if (result.errcode !== 0 || Object.hasOwn(result, 'errmsg') && typeof result.errmsg !== 'string') return invalid();
  return result;
}

/** Full desired member-only configuration; no implicit string/boolean coercion,
 * truncation or deduplication may alter the durable command after acceptance. */
export function normalizeContactWayCreate(value: unknown): ContactWayCreateRequest {
  const row = record(value, ['type', 'scene', 'skip_verify', 'state', 'user', 'party']);
  if (row.type !== 2 || row.scene !== 2) return invalid();
  return { type: 2, scene: 2, skip_verify: boolean(row.skip_verify), state: state(row.state),
    user: members(row.user), party: noDepartments(row) };
}
/** Update overwrites both user and party. Leaving party implicit would preserve
 * remote departments outside this member-only desired configuration. */
export function normalizeContactWayUpdate(value: unknown): ContactWayUpdateRequest {
  const row = record(value, ['config_id', 'skip_verify', 'state', 'user', 'party']);
  return { config_id: identifier(row.config_id), skip_verify: boolean(row.skip_verify),
    state: state(row.state), user: members(row.user), party: noDepartments(row) };
}
export function normalizeContactWayConfigId(value: unknown): string { return identifier(value); }
function configRequest(value: unknown): ContactWayConfigRequest {
  const row = record(value, ['config_id']);
  return { config_id: identifier(row.config_id) };
}
export function normalizeContactWayGet(value: unknown): ContactWayConfigRequest { return configRequest(value); }
export function normalizeContactWayDelete(value: unknown): ContactWayConfigRequest { return configRequest(value); }

/** Omitted fields remain omitted, retaining the documented provider defaults.
 * The reconciliation service must durably bind an explicit time window/cursor;
 * this schema makes no snapshot, completeness or replay guarantee. */
export function normalizeContactWayListRequest(value: unknown): ContactWayListRequest {
  const row = record(value, ['start_time', 'end_time', 'cursor', 'limit']);
  const result: ContactWayListRequest = {};
  if (Object.hasOwn(row, 'start_time')) result.start_time = integer(row.start_time, 0, Number.MAX_SAFE_INTEGER);
  if (Object.hasOwn(row, 'end_time')) result.end_time = integer(row.end_time, 0, Number.MAX_SAFE_INTEGER);
  if (result.start_time !== undefined && result.end_time !== undefined && result.start_time > result.end_time) return invalid();
  if (Object.hasOwn(row, 'cursor')) result.cursor = cursor(row.cursor);
  if (Object.hasOwn(row, 'limit')) result.limit = integer(row.limit, 1, MAX_CONTACT_WAY_PAGE_SIZE);
  return result;
}

/** A create ACK without both durable identity and usable QR remains unknown. */
export function readContactWayCreated(value: unknown): ContactWayCreated {
  const row = success(value);
  return { config_id: identifier(row.config_id), qr_code: qrCode(row.qr_code) };
}
/** Every matching input required for reconciliation is retained; provider-only
 * noncritical extensions are permitted. Missing critical fields never default
 * to a usable configuration. Omitted optional is_temp/party normalize to the
 * non-temporary, no-department representation. */
export function readContactWayDetails(value: unknown, expectedConfigId: string): ContactWayDetails {
  const expected = identifier(expectedConfigId), row = record(success(value).contact_way);
  const configId = identifier(row.config_id);
  if (configId !== expected || row.type !== 2 || row.scene !== 2
    || Object.hasOwn(row, 'is_temp') && row.is_temp !== false) return invalid();
  return { config_id: configId, type: 2, scene: 2, skip_verify: boolean(row.skip_verify),
    state: state(row.state), user: members(row.user), qr_code: qrCode(row.qr_code),
    party: noDepartments(row), is_temp: false };
}
/** Scanning the corp directory can encounter valid contact ways belonging to
 * other products. Foreign metadata is not a broken managed configuration, and
 * a compatible shape is not evidence of ownership. The reconciliation service
 * must still match the durable state and complete desired payload. */
export function readContactWayCandidate(value: unknown, expectedConfigId: string): ContactWayCandidate {
  const expected = identifier(expectedConfigId), row = record(success(value).contact_way);
  const configId = identifier(row.config_id);
  if (configId !== expected || ![1, 2].includes(row.type as number) || ![1, 2].includes(row.scene as number)
    || Object.hasOwn(row, 'is_temp') && typeof row.is_temp !== 'boolean'
    || Object.hasOwn(row, 'party') && (!Array.isArray(row.party)
      || Array.from(row.party).some(item => typeof item !== 'number' || !Number.isSafeInteger(item) || item <= 0))) return invalid();
  // State was optional when foreign configurations were created. Its absence
  // cannot match an application channel state; explicit malformed values fail.
  const rawState = Object.hasOwn(row, 'state') ? row.state : '';
  if (typeof rawState !== 'string' || [...rawState].length > MAX_CONTACT_WAY_STATE_LENGTH
    || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(rawState)) return invalid();
  const managed = row.type === 2 && row.scene === 2 && row.is_temp !== true
    && (!Array.isArray(row.party) || row.party.length === 0)
    && /^channelCode-[1-9]\d*$/u.test(rawState);
  if (!managed) return { config_id: configId, state: rawState, managed: false };
  const details = readContactWayDetails(value, expected);
  return { config_id: configId, state: rawState, managed: true, details };
}
/** Missing/malformed pages or cursors are read failures, never terminal empty
 * pages. A genuine empty page with a nonempty cursor must still be continued. */
export function readContactWayPage(value: unknown): ContactWayPage {
  const row = success(value);
  if (!Array.isArray(row.contact_way) || row.contact_way.length > MAX_CONTACT_WAY_PAGE_SIZE) return invalid();
  const items = Array.from(row.contact_way).map(value => ({ config_id: identifier(record(value).config_id) }));
  if (new Set(items.map(item => item.config_id)).size !== items.length) return invalid();
  return { contact_way: items, next_cursor: cursor(row.next_cursor) };
}
export function readContactWayAcknowledged(value: unknown): void { success(value); }
