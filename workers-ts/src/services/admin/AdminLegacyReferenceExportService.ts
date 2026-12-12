import { and, asc, desc, eq } from 'drizzle-orm';
import type { Container } from '@/lib/di';
import { expressCompany } from '@/models/schema';
import { ValidateException } from '@/utils/errors';
import { adminAuthorityWriteError, assertAdminAuthoritySession, loadAdminAuthorityReadActor, type AdminAuthorityActor } from './AdminAuthorityWriteService';
import { legacyFormExportRows } from './AdminLegacySystemFormData';
import { adminReadSnapshot } from './AdminReadSnapshot';

const MAX_RESPONSE = 4 * 1024 * 1024;
const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;

function cell(text: string) {
  if (text.length > 16_000) throw new ValidateException('导出内容过长，请核对数据');
  return /^(?:[\s\p{Cc}\p{Cf}]*[=+\-@]|[\t\r\n])/u.test(text) ? "'" + text : text;
}

/** Both files are complete results, not partial pages for subsequent merging. */
function file(filename: string, columns: Record<string, string>) {
  const rows: Record<string, string>[] = [];
  const filekey = Object.keys(columns);
  const result = { filename, header: Object.values(columns), filekey, export: rows, bounded: true };
  let size = bytes(result);
  return {
    result,
    append(values: string[]) {
      if (values.length !== filekey.length) throw new ValidateException('导出列不完整');
      const row = Object.fromEntries(filekey.map((key, index) => [key, cell(values[index])]));
      size += bytes(row) + (rows.length ? 1 : 0);
      if (size > MAX_RESPONSE - 1024) throw new ValidateException('导出响应超过4MiB，请缩小筛选范围');
      rows.push(row);
    },
  };
}

function shanghai(seconds: number) {
  return seconds > 0 ? new Date((seconds + 8 * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ') : '-';
}

export class AdminLegacyReferenceExportService {
  constructor(private readonly container: Container, private readonly actor: AdminAuthorityActor) {}

  expressList(params: URLSearchParams) {
    if (params.size) throw new ValidateException('物流公司对照表不接受查询参数');
    assertAdminAuthoritySession(this.actor);
    return adminReadSnapshot(this.container, async ({ db }) => {
      await loadAdminAuthorityReadActor(db, this.actor, 'express.export');
      await loadAdminAuthorityReadActor(db, this.actor, 'express.view');
      const rows = await db.select({ name: expressCompany.name, code: expressCompany.code })
        .from(expressCompany).where(and(eq(expressCompany.isShow, 1), eq(expressCompany.status, 1)))
        .orderBy(desc(expressCompany.sort), asc(expressCompany.id)).limit(1001);
      if (rows.length > 1000) throw new ValidateException('物流公司超过1000条，请核对目录');
      const stamp = shanghai(Math.floor(Date.now() / 1000)).replace(/\D/gu, '');
      const output = file('物流公司对照表_' + stamp, { name: '物流公司名称', code: '物流公司编码' });
      for (const row of rows) output.append([row.name, row.code]);
      await loadAdminAuthorityReadActor(db, this.actor, 'express.export');
      await loadAdminAuthorityReadActor(db, this.actor, 'express.view');
      return output.result;
    }).catch(adminAuthorityWriteError);
  }

  formData(id: number, params: URLSearchParams) {
    assertAdminAuthoritySession(this.actor);
    return adminReadSnapshot(this.container, async ({ db }) => {
      const output = file('系统表单-' + id + '-提交数据', {
        id: '记录ID', system_form_name: '模板', nickname: '用户', uid: 'UID', phone: '手机号', type: '来源类型',
        relation_id: '关联ID', value: '表单内容', add_time: '提交时间',
      });
      // The shared reader checks both grants before loading even the template
      // and never fetches a user profile or exposes unvalidated answers.
      for await (const row of legacyFormExportRows(db, this.actor, id, params)) {
        const values = row.value.map(item => {
          const display = Array.isArray(item.value) ? item.value.join('、') : item.value;
          return item.title + '：' + (display || '-');
        }).join('；');
        output.append([String(row.id), row.system_form_name, '', String(row.uid), '', String(row.type), String(row.relation_id),
          values || (row.redacted ? '已隐藏' : ''), shanghai(row.add_time)]);
      }
      await loadAdminAuthorityReadActor(db, this.actor, 'system_form.export');
      await loadAdminAuthorityReadActor(db, this.actor, 'config.manage');
      return output.result;
    }).catch(adminAuthorityWriteError);
  }
}
