import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Company = { code: string; name: string };
type Template = { temp_id: string; title: string; pic: string };
const invalid = () => Error('平台物流目录响应无效');
const codePattern = /^[A-Za-z0-9_-]{1,50}$/u;

function checkSession(signal?: AbortSignal) {
  const token = getToken();
  if (!token || signal?.aborted) throw Error('请重新登录后查询');
  return () => {
    if (getToken() !== token || signal?.aborted) throw Error('物流查询已失效');
  };
}

function text(value: unknown, limit: number) {
  return typeof value === 'string' && value.trim() !== '' && [...value].length <= limit
    && !/[<>\p{Cc}\p{Cf}]/u.test(value);
}

export async function serviceCarriers(signal?: AbortSignal): Promise<Company[]> {
  const current = checkSession(signal);
  const result = await getData<{ data: Company[] }>(request.get('/serve/export_all', { signal }));
  current();
  if (!Array.isArray(result?.data) || result.data.length > 5000) throw invalid();
  const seen = new Set<string>();
  return result.data.map(row => {
    if (typeof row?.code !== 'string' || !codePattern.test(row.code) || seen.has(row.code) || !text(row.name, 64))
      throw invalid();
    seen.add(row.code);
    return { code: row.code, name: row.name };
  });
}

export async function serviceTemplates(com: string, signal?: AbortSignal): Promise<Template[]> {
  if (typeof com !== 'string' || !codePattern.test(com)) throw Error('物流公司编号无效');
  const current = checkSession(signal);
  const result = await getData<{ data: Template[] }>(request.get('/serve/export_temp', { params: { com }, signal }));
  current();
  if (!Array.isArray(result?.data) || result.data.length > 100) throw invalid();
  const seen = new Set<string>();
  return result.data.map(row => {
    if (typeof row?.temp_id !== 'string' || !/^[A-Za-z0-9_.:-]{1,255}$/u.test(row.temp_id) || seen.has(row.temp_id)
      || !text(row.title, 128) || typeof row.pic !== 'string' || [...row.pic].length > 512) throw invalid();
    if (row.pic) {
      const url = new URL(row.pic);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw invalid();
    }
    seen.add(row.temp_id);
    return { temp_id: row.temp_id, title: row.title, pic: row.pic };
  });
}
