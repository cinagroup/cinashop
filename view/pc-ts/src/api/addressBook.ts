import request, { getData } from '@/utils/request';
import type { AddressWrite } from '../../../common/addressBook';
export const apiAddressBookList = () => getData<unknown>(request.get('/address/list'));
export const apiAddressBookDetail = (id: number) => getData<unknown>(request.get('/address/detail/' + id));
export const apiAddressBookRegions = (parent: number) => getData<unknown>(request.get('/pc/get_city/' + parent));
export const apiAddressBookSave = (body: AddressWrite) => getData<unknown>(request.post('/address/edit', body));
export const apiAddressBookDefault = (id: number) => getData<unknown>(request.post('/address/default/set', { id }));
export const apiAddressBookRemove = (id: number) => getData<unknown>(request.post('/address/del', { id }));
