export const promotionDomains = [
  { type: 1, view: 'time_discount.view', manage: 'time_discount.manage' },
  { type: 2, view: 'nth_discount.view', manage: 'nth_discount.manage' },
  { type: 3, view: 'full_discount.view', manage: 'full_discount.manage' },
  { type: 4, view: 'full_gift.view', manage: 'full_gift.manage' },
] as const;
export type PromotionType = typeof promotionDomains[number]['type'];
const prefix = '/adminapi/marketing/promotions/';

// Route admission only, never assignable permissions. A concrete list
// requires its own domain. ID lookups always filter by the actor's domains.
export const promotionReadAdmission = 'marketing.promotion_read_admission';
export const promotionDiscountAdmission = 'marketing.promotion_discount_admission';
export const promotionDeleteAdmission = 'marketing.promotion_delete_admission';
export const promotionStatusAdmission = 'marketing.promotion_status_admission';
export function legacyPromotionPermission(method: string, path: string): string | null | undefined {
  if (!path.startsWith(prefix)) return undefined;
  const suffix = path.slice(prefix.length);
  const read = ['GET', 'HEAD'].includes(method.toUpperCase());
  if (method.toUpperCase() === 'POST') {
    if (suffix === 'save_discount/:type/:id') return promotionDiscountAdmission;
    if (suffix === 'save/:type/:id') return 'full_discount.manage';
    const match = /^(save_discount|save)\/([123])\/(0|[1-9]\d{0,9})$/u.exec(suffix);
    if (!match || Number(match[3]) > 2147483647 || (match[1] === 'save') !== (match[2] === '3')) return null;
    return promotionDomains.find(row => row.type === Number(match[2]))?.manage ?? null;
  }
  if (method.toUpperCase() === 'GET' && suffix.startsWith('set_status/')) {
    if (suffix === 'set_status/:id/:status') return promotionStatusAdmission;
    const match = /^set_status\/([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    return match && Number(match[1]) <= 2_147_483_647 ? promotionStatusAdmission : null;
  }
  if (read && suffix === 'list/:type') return promotionReadAdmission;
  if (read && suffix.startsWith('list/'))
    return promotionDomains.find(row => suffix === 'list/' + row.type)?.view ?? null;
  if (!read && method.toUpperCase() !== 'DELETE') return null;
  const action = read ? 'info/' : 'del/';
  if (!suffix.startsWith(action)) return null;
  const id = suffix.slice(action.length);
  if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)) return null;
  return read ? promotionReadAdmission : promotionDeleteAdmission;
}
