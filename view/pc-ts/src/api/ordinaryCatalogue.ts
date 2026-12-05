import request, { getData } from '@/utils/request';
import { catalogueChoices } from '../../../common/ordinaryCatalogue';

export async function apiCatalogueFacets(params: Record<string, unknown>) {
  return catalogueChoices(await getData<unknown>(request.get('/search/filter', { params })));
}

import { parseCategoryProducts, parseCategoryTree } from '../../../common/categoryCatalog';
export async function apiCatalogueProducts(params: Record<string, unknown>) {
  return parseCategoryProducts(await getData<unknown>(request.get('/products', { params })));
}
export async function apiCatalogueTree() {
  return parseCategoryTree(await getData<unknown>(request.get('/category')));
}
