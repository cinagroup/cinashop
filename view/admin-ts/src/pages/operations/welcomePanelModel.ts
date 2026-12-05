import type { WelcomeClientDetail, WelcomeClientState } from '@/utils/welcomeCrudProtocol';

export interface WelcomeForm {
  type: string; content: string; attachments: string; userids: string; sort: string;
}
export type WelcomeEditableBody = { type: number | string; content: string; attachments: object; userids: string | string[] | Record<string, string>; sort: number | string };
export function emptyWelcomeForm(): WelcomeForm {
  return { type: '0', content: '""', attachments: '[]', userids: '[]', sort: '0' };
}
/** A detail is the protocol's validated JSON value, not raw database bytes. */
export function formFromDetail(detail: WelcomeClientDetail): WelcomeForm {
  return {
    type: JSON.stringify(detail.data.type), content: JSON.stringify(detail.data.content),
    attachments: JSON.stringify(detail.data.attachments), userids: JSON.stringify(detail.data.userids),
    sort: JSON.stringify(detail.data.sort),
  };
}
/** Explicitly parse each field; callers show the parsed preview and ask for
 * confirmation before preparing. No PHP filtering is emulated here. */
export function parseWelcomeForm(form: WelcomeForm): WelcomeEditableBody {
  let type: unknown, content: unknown, attachments: unknown, userids: unknown, sort: unknown;
  try {
    type = JSON.parse(form.type); content = JSON.parse(form.content); attachments = JSON.parse(form.attachments);
    userids = JSON.parse(form.userids); sort = JSON.parse(form.sort);
  } catch { throw new Error('字段不是有效 JSON，请检查后重新解析'); }
  if (!(typeof type === 'string' || typeof type === 'number' && Number.isInteger(type)) || !(typeof sort === 'string' || typeof sort === 'number' && Number.isInteger(sort))) throw new Error('类型和排序必须是整数或字符串');
  if (typeof content !== 'string') throw new Error('历史内容不是文字；请明确替换为 JSON 字符串后再写入');
  if (attachments === null || typeof attachments !== 'object') throw new Error('历史附件不是对象或数组；请明确替换后再写入');
  if (!(typeof userids === 'string' || Array.isArray(userids) && userids.every(x => typeof x === 'string') || userids !== null && typeof userids === 'object' && !Array.isArray(userids) && Object.values(userids).every(x => typeof x === 'string'))) throw new Error('成员必须是字符串、字符串数组或字符串值对象');
  return { type: type as number | string, content, attachments, userids: userids as string | string[] | Record<string, string>, sort: sort as number | string };
}
export function sameSelectedDetail(id: number | null, detail: WelcomeClientDetail | null): boolean {
  return id !== null && Number.isSafeInteger(id) && id > 0 && detail?.welcomeId === id;
}
export function selectionBusy(state: WelcomeClientState): boolean {
  return ['loading','prepared','submitting','uncertain','awaiting-ack','invalidated'].includes(state.phase) || state.pending !== null;
}
