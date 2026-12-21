import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { systemDise as page } from '@/models/schema';
import { pageTargets } from './AdminDiyPageReferences';
import { parseLevelActivationJson } from './AdminLevelActivationInput';
import { HttpApiException, ValidateException } from '@/utils/errors';

const conflict = () => new HttpApiException('请重新核对微页面引用', 409, 409);
const invalid = () => new ValidateException('装修组件无效');

// Keep this set paired with the public renderer (checked against the client in the HTTP suite).
export const homeComponents = new Set([
  'homeComb', 'headerSerch', 'userInfor', 'newVip', 'articleList', 'bargain', 'blankPage', 'combination',
  'coupon', 'customerService', 'goodList', 'guide', 'liveBroadcast', 'menus', 'news', 'pictureCube',
  'promotionList', 'richText', 'seckill', 'swiperBg', 'swipers', 'tabNav', 'titles', 'ranking', 'presale',
  'pointsMall', 'videos', 'signIn', 'hotspot', 'follow', 'community', 'activeParty', 'pageFoot',
]);

// PostgreSQL text cannot store NUL. A lone surrogate or an unbounded
// exponent must not be silently replaced during the UTF-8 / JSON round trip.
export function assertLossless(value: unknown) {
  if (typeof value === 'string' && /[\u0000\p{Cs}]/u.test(value)) throw invalid();
  if (typeof value === 'number' && !Number.isFinite(value)) throw invalid();
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assertLossless(key);
      assertLossless(item);
    }
  }
}

export function checkedLayout(raw: string) {
  const blocks = parseLevelActivationJson(raw);
  assertLossless(blocks);
  if (!Array.isArray(blocks) || blocks.length > 200 || blocks.some(block => !block || !homeComponents.has(block.name))
    || blocks.filter(block => block.name === 'pageFoot').length > 1) throw invalid();
  return blocks;
}

export const ordinary = (id: number) => and(eq(page.id, id), ne(page.id, 1), eq(page.isDel, 0), eq(page.status, 0),
  eq(page.isDiy, 1), inArray(page.type, [1, 2]), eq(page.templateName, ''));
export async function readOrdinaryPage(tx: DbClient, id: number) {
  const [row] = await tx.select().from(page).where(and(ordinary(id),
    sql`coalesce(octet_length(${page.value}),0)<=2000000 AND coalesce(octet_length(${page.content}),0)<=2000000
      AND coalesce(octet_length(${page.defaultValue}),0)<=2000000`)).for('update');
  return row;
}
export async function assertReferences(tx: DbClient, id: number, value: string | undefined) {
  if (!value) return;
  const targets = [...pageTargets(JSON.parse(value))];
  if (!targets.length) return;
  if (targets.length > 200 || targets.includes(id)) throw conflict();
  const rows = await tx.select({ id: page.id }).from(page).where(and(inArray(page.id, targets),
    eq(page.isDel, 0), eq(page.isDiy, 1), inArray(page.type, [1, 2])));
  if (rows.length !== targets.length) throw conflict();
}
