import request, { getData } from '@/utils/request';
import type { saveCity } from './cityDefinition';

type Result = { id: number; request_id: string; removed: true; replayed: boolean };

export async function removeCreatedCity(saved: Awaited<ReturnType<typeof saveCity>>, confirmedId: number, signal?: AbortSignal) {
  const { id, request_id } = saved;
  const undo = 'undo' in saved ? saved.undo : undefined;
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647 || confirmedId !== id
    || typeof undo !== 'string' || !/^"[a-f0-9]{64}"$/u.test(undo)
    || typeof request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(request_id))
    throw Error('请核对新增地区编号及原始回执');
  const result = await getData<Result>(request.delete(`/setting/city/del/${id}`, {
    headers: { 'If-Match': undo, 'Idempotency-Key': request_id }, signal,
  }));
  if (result?.id !== id || result.request_id !== request_id || result.removed !== true || typeof result.replayed !== 'boolean')
    throw Error('撤销回执无效，请刷新核对');
  return result;
}
