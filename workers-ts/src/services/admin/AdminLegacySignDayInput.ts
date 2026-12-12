import { NotFoundException, ServiceUnavailableException, ValidateException } from '@/utils/errors';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { signDayId, type SignDayOperation } from './AdminSignDayConfigInput';

export const LEGACY_SIGN_NAME = 'sign_day_num';
const invalid = () => new ValidateException('签到天数组或参数无效');
type SignDayField = { title: 'day' | 'sign_num'; name: string };

function integer(value: unknown, zero = false) {
  return zero && (value === 0 || value === '0') ? 0 : signDayId(value);
}

export function signDayGroupFields(group: { id: number; configName: string; fields: string | null } | undefined,
  gid?: number): SignDayField[] {
  if (!group || group.configName !== LEGACY_SIGN_NAME || group.id < 1 || (gid !== undefined && group.id !== gid))
    throw new NotFoundException('签到天数组不存在');
  const broken = () => new ServiceUnavailableException('签到天数组定义不支持，请先核对字段');
  if (!group.fields || new TextEncoder().encode(group.fields).length > 16384) throw broken();
  let fields: unknown;
  try { fields = parseLevelActivationJson(group.fields); } catch { throw broken(); }
  if (!Array.isArray(fields) || fields.length !== 2) throw broken();
  const seen = new Set<string>();
  return fields.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !['name', 'title', 'type', 'param'].includes(key))) throw broken();
    const { title, name, type, param } = value;
    if ((title !== 'day' && title !== 'sign_num') || seen.has(title) || type !== 'input' || param !== ''
      || typeof name !== 'string' || !name.trim() || name.length > 64 || /[<>\p{Cc}]/u.test(name)) throw broken();
    seen.add(title);
    return { title, name };
  });
}

export function legacySignQuery(query: URLSearchParams, paged = false) {
  const allowed = paged ? ['gid', 'config_name', 'page', 'limit', 'status'] : ['gid', 'config_name'];
  for (const key of query.keys()) if (!allowed.includes(key) || query.getAll(key).length !== 1) throw invalid();
  if (query.has('config_name') && query.get('config_name') !== LEGACY_SIGN_NAME) throw invalid();
  const gid = query.has('gid') ? signDayId(query.get('gid')) : undefined;
  const page = signDayId(query.get('page') ?? '1'), limit = signDayId(query.get('limit') ?? '20');
  const offset = (page - 1) * limit, raw = query.get('status');
  if (limit > 100 || offset > 5000 || (raw !== null && !['', '1', '0'].includes(raw))) throw invalid();
  return { gid, page, limit, offset, status: raw ? Number(raw) : undefined };
}

export function legacySignMutation(operation: SignDayOperation, rawId: string | undefined, rawStatus: string | undefined,
  body: Record<string, unknown>) {
  const id = operation === 'create' ? 0 : signDayId(rawId);
  const { gid, config_name, ...data } = body;
  if (config_name !== undefined && config_name !== LEGACY_SIGN_NAME) throw invalid();
  if (operation === 'status') {
    if (rawStatus !== '0' && rawStatus !== '1') throw invalid();
    if (data.status !== undefined && integer(data.status, true) !== Number(rawStatus)) throw invalid();
    data.status = Number(rawStatus);
  }
  if (operation === 'create' || operation === 'update') {
    data.sign_num = integer(data.sign_num);
    data.sort = integer(data.sort, true);
    data.status = integer(data.status, true);
  }
  // Keep the established service's strict UUID, revision, content and
  // operation-specific property checks, including path-only identities.
  return { id, gid: signDayId(gid), data };
}
