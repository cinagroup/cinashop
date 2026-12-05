import { http } from '@/utils/request';
import type { AddressWrite } from '../../../common/addressBook';
export const apiAddressBookList = () => http.get<unknown>('/address/list');
export const apiAddressBookDetail = (id: number) => http.get<unknown>('/address/detail/' + id);
export const apiAddressBookRegions = (parent: number) => http.get<unknown>('/city', { pid: parent }, { noAuth: true });
export const apiAddressBookSave = (body: AddressWrite) => http.post<unknown>('/address/edit', { ...body });
export const apiAddressBookDefault = (id: number) => http.post<unknown>('/address/default/set', { id });
export const apiAddressBookRemove = (id: number) => http.post<unknown>('/address/del', { id });
