import { positiveId } from '@/utils/orderView';
import { apiRequest } from './http';
import { previewMode } from './supplier';

export interface SupplierOrderSheetInfo {
  id: string;
  express_temp_id: string;
  to_name: string;
  to_tel: string;
  to_add: string;
}

function invalid(): never { throw Error('电子面单配置不可用'); }

function field(value: unknown, max: number, min = 1) {
  if (typeof value !== 'string' || value.length > max * 2 || value !== value.trim() || /[\p{Cc}\p{Cs}]/u.test(value)) return invalid();
  const length = [...value].length;
  if (length < min || length > max) return invalid();
  return value;
}

export async function getSupplierOrderSheetInfo(signal: AbortSignal): Promise<SupplierOrderSheetInfo> {
  if (previewMode) return invalid();
  const data = await apiRequest<unknown>({ method: 'GET', url: '/order/sheet_info', signal });
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== 5) return invalid();
  const { id, express_temp_id, to_name, to_tel, to_add } = data as Record<string, unknown>;
  if (typeof id !== 'string' || !/^[1-9]\d{0,9}$/.test(id) || !positiveId(Number(id))) return invalid();
  return { id, express_temp_id: field(express_temp_id, 255), to_name: field(to_name, 128),
    to_tel: field(to_tel, 32, 5), to_add: field(to_add, 255) };
}
