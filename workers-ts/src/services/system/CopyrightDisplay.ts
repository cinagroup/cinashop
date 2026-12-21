import { and, desc, eq, sql } from 'drizzle-orm';
import { SystemConfigDao } from '@/dao/system/SystemConfigDao';
import type { DbClient } from '@/lib/di';
import { systemConfig } from '@/models/schema';
import { normalizeConfigScalar } from '@/utils/config';

// Plain display strings only. Never issue attachment signatures or forward a
// configured query token, account URL, executable scheme or private asset path.
function displayUrl(value: string | undefined, image: boolean) {
  const text = normalizeConfigScalar(value);
  if (!text || text.length > 2048 || /[\p{Cc}\s\\?#<>%"']/u.test(text)) return '';
  const restricted = /^\/(?:api|adminapi|supplierapi|kefuapi|attachments|private|r2|storage)(?:\/|$)/iu;
  if (image && /^\/(?!\/)/u.test(text)) {
    const url = new URL(text, 'https://platform.invalid');
    return url.pathname === text && !restricted.test(url.pathname) ? text : '';
  }
  try {
    const url = new URL(text);
    if (!/^https:\/\/[^/@]+(?:\/|$)/u.test(text) || url.username || url.password || restricted.test(url.pathname)
      || url.port || !url.hostname.includes('.') || /(?:^|\.)(?:internal|local|localhost|r2\.cloudflarestorage\.com)\.?$/iu.test(url.hostname)
      || /(?:\d+\.){3}\d+$/u.test(url.hostname)) return '';
    return image ? url.href : url.pathname === '/' ? url.origin : '';
  } catch { return ''; }
}

function displayText(value: string | undefined) {
  const text = normalizeConfigScalar(value);
  return text.length <= 512 && !/[\p{Cc}<>]|^(?:\{|\[)/u.test(text) ? text : '';
}

export async function readCopyrightDisplay(db: DbClient) {
  const values = await new SystemConfigDao(db).getValues(['copyright_context', 'copyright_image', 'image_site_url'], 0);
  return {
    copyright_context: displayText(values.copyright_context),
    copyright_image: displayUrl(values.copyright_image, true),
    image_site_url: displayUrl(values.image_site_url, false),
  };
}

// Only the settings reader may inspect the PC footer. Select the effective
// platform row before checking its kind, so an invalid winner cannot expose a
// previously superseded footer.
export async function readCopyrightSettings(db: DbClient) {
  const [row] = await db.select({ value: sql<string | null>`case when ${systemConfig.configTabId}=74
    and ${systemConfig.type}='text' and ${systemConfig.inputType}='input' and ${systemConfig.status}=1
    and octet_length(${systemConfig.value})<=4096 then ${systemConfig.value} end` })
    .from(systemConfig).where(and(eq(systemConfig.menuName, 'copyright'), eq(systemConfig.isStore, 0)))
    .orderBy(desc(systemConfig.sort), desc(systemConfig.id)).limit(1);
  return { copyright: displayText(row?.value ?? undefined), ...await readCopyrightDisplay(db) };
}
