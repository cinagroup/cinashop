import request, { getData } from '@/utils/request';
import type { IntegralLogRow } from './integralLog';

export interface PointNote { id: number; uid: number; title: string; remark: string; revision: string }

export async function readPointNote(row: IntegralLogRow, signal: AbortSignal) {
  const result = await getData<{ count: number; list: PointNote[] }>(request.get('/marketing/point_record', {
    params: { id: row.id }, signal, headers: { 'Cache-Control': 'no-store' },
  }));
  const note = result?.list?.[0];
  if (result?.count !== 1 || !Array.isArray(result.list) || result.list.length !== 1 || !note ||
      note.id !== row.id || note.uid !== row.uid || note.title !== row.title ||
      typeof note.remark !== 'string' || typeof note.revision !== 'string' || !/^[a-f0-9]{64}$/.test(note.revision))
    throw new Error('积分记录已变化，请刷新后重试');
  return { id: note.id, uid: note.uid, title: note.title, remark: note.remark, revision: note.revision };
}

export async function writePointNote(note: PointNote, signal: AbortSignal) {
  const remark = note.remark.trim();
  if (!Number.isSafeInteger(note.id) || note.id <= 0 || !remark || new TextEncoder().encode(remark).length > 120)
    throw new Error('请填写不超过 120 字节的内部备注');
  const result = await getData<{ id: number; replayed: boolean }>(request.post(`/marketing/point_record/remark/${note.id}`,
    { revision: note.revision, remark }, { signal }));
  if (result?.id !== note.id || typeof result.replayed !== 'boolean') throw new Error('请重新打开记录确认保存结果');
}
