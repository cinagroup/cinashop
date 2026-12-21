import request, { getData } from '@/utils/request';
import { getToken } from '@/utils/auth';

type Upload = { file: string; count: number; expires_at: number };
type Row = { key: string; value: string };

// Keep card values out of the DOM, storage and error messages. Ask the user
// to confirm the actual number of rows before fetching any plaintext.
export async function readVirtualCardFile(source: File, current: () => boolean, confirm: (count: number) => Promise<boolean>) {
  const token = getToken();
  function verify() {
    if (!token || getToken() !== token || !current()) throw new Error('登录或商品规格已变化，请重新选择文件');
  }
  verify();
  if (!source.size || source.size > 2 * 1024 * 1024 || !/\.(xml|tsv)$/iu.test(source.name))
    throw new Error('请选择不超过 2 MiB 的 Excel XML 或 TSV 文件');
  const media = /\.xml$/iu.test(source.name) ? 'application/xml' : 'text/tab-separated-values';
  const upload = await getData<Upload>(request.post('/product/product/import_card/file', source,
    { headers: { 'Content-Type': media } }));
  verify();
  if (!upload || typeof upload.file !== 'string' || !/^[1-9]\d{9}-[0-9a-f-]{36}$/u.test(upload.file)
    || !Number.isInteger(upload.count) || upload.count < 1 || upload.count > 1000
    || Number(upload.file.slice(0, 10)) !== upload.expires_at) throw new Error('文件回执无效');
  if (!await confirm(upload.count)) return null;
  verify();
  const rows = await getData<Row[]>(request.get('/product/product/import_card', { params: { file: upload.file } }));
  verify();
  if (!Array.isArray(rows) || rows.length !== upload.count || rows.some(row => !row || typeof row.key !== 'string'
    || typeof row.value !== 'string' || !row.value.trim() || row.key.length > 255 || row.value.length > 255
    || /[\p{Cc}]/u.test(row.key + row.value))) throw new Error('卡密文件内容无效');
  return rows.map(row => ({ card_no: row.key, card_pwd: row.value }));
}
