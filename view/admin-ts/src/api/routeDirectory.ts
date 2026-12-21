import request, { getData } from '@/utils/request';

export interface RouteEntry { method: string; path: string }

export function readRouteDirectory(params: { page: number; limit: number; method?: string; keyword?: string },
  signal: AbortSignal): Promise<{ count: number; list: RouteEntry[] }> {
  return getData(request.get('/r', { params, signal }));
}
