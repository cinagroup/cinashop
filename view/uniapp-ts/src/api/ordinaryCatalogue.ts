import { http } from '@/utils/request';
import { catalogueChoices } from '../../../common/ordinaryCatalogue';

export async function apiCatalogueFacets(params: Record<string, unknown>) {
  return catalogueChoices(await http.get<unknown>('/search/filter', params));
}
