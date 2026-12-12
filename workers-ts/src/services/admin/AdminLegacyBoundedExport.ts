import { ValidateException } from '@/utils/errors';

const MAX_RESPONSE = 4 * 1024 * 1024;
const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;

function cell(text: string) {
  if (text.length > 16_000) throw new ValidateException('导出内容过长，请核对数据');
  return /^(?:[\s\p{Cc}\p{Cf}]*[=+\-@]|[\t\r\n])/u.test(text) ? "'" + text : text;
}

/** These files are complete results, not partial pages for subsequent merging. */
export function legacyExportFile(filename: string, columns: Record<string, string>) {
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

export function shanghaiTimestamp(seconds: number) {
  return seconds > 0 ? new Date((seconds + 8 * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ') : '-';
}
