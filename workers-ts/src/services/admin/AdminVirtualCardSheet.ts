import { normalizeVirtualCardImport } from '@/services/product/VirtualProductInventoryService';
import { ValidateException } from '@/utils/errors';

const malformed = () => new ValidateException('请使用商品卡密模板，保留卡号和卡密两列文本');
const spreadsheet = 'urn:schemas-microsoft-com:office:spreadsheet';
type Card = { key: string; value: string };

function unescapeCell(text: string) {
  if (/&(?!amp;|lt;|gt;|apos;|quot;|#(?:x[0-9a-fA-F]{1,6}|[0-9]{1,7});)/u.test(text) || text.includes(']]>')) throw malformed();
  return text.replace(/&([^;]+);/gu, (_, ref: string) => {
    if (ref.startsWith('#')) {
      const code = ref.startsWith('#x') ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
      if (code > 0x10ffff || code === 0 || (code >= 0xd800 && code <= 0xdfff)) throw malformed();
      return String.fromCodePoint(code);
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[ref];
  });
}

// Restricted SpreadsheetML reader for the downloaded template. Never evaluate
// formulas, dereference links, inflate archives or resolve custom entities.
function workbook(xml: string): string[][] {
  const rows: string[][] = [], stack: string[] = [];
  const tag = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"<>]*")*)\s*(\/?)>/uy;
  const attribute = /([\w:.-]+)\s*=\s*"([^"]*)"/gu;
  let cursor = 0, tokens = 0, root = false, sheet = '', input = false, table = false, instructions = false;
  let row: string[] | null = null, cell: string | null = null;
  const source = xml.replace(/^\s*<\?xml\s+version="1\.0"(?:\s+encoding="utf-8")?\s*\?>/iu, '')
    .replace(/^\s*<\?mso-application\s+progid="Excel\.Sheet"\s*\?>/u, '').trim();
  while (cursor < source.length) {
    const end = source.indexOf('<', cursor);
    if (end < 0 || end - cursor > 4096 || ++tokens > 30000) throw malformed();
    const text = source.slice(cursor, end), parent = stack.at(-1);
    if (parent === 'Data' && sheet === '商品卡密') {
      if (cell !== null) throw malformed();
      cell = unescapeCell(text);
    } else if (text.trim() && (!parent || row || parent === 'Workbook' || parent === 'Worksheet' || parent === 'Table')) throw malformed();
    tag.lastIndex = end;
    const match = tag.exec(source);
    if (!match || match[0].length > 4096) throw malformed();
    cursor = tag.lastIndex;
    const [, closing, name, raw, empty] = match;
    if (closing) {
      if (parent !== name || raw || empty) throw malformed();
    } else {
      const attrs = new Map<string, string>();
      for (const [, key, value] of raw.matchAll(attribute)) {
        if (attrs.has(key) || /(?:^|:)(?:Formula|ArrayRange|HRef|MergeAcross|MergeDown|Hidden|Filter)$/iu.test(key)
          || (key === 'xmlns:ss' && value !== spreadsheet)) throw malformed();
        attrs.set(key, value);
      }
      if (stack.length >= 24) throw malformed();
      if (!parent) {
        if (root || name !== 'Workbook' || attrs.get('xmlns') !== spreadsheet || attrs.get('xmlns:ss') !== spreadsheet) throw malformed();
        root = true;
      } else if (name === 'Workbook') throw malformed();
      if (name === 'Worksheet') {
        if (parent !== 'Workbook') throw malformed();
        sheet = attrs.get('ss:Name') ?? '';
        if (sheet === '商品卡密' && !input) input = true;
        else if (sheet === '填写说明' && !instructions) instructions = true;
        else throw malformed();
      }
      if (sheet === '商品卡密') {
        if (attrs.has('xmlns') && attrs.get('xmlns') !== spreadsheet && ['Worksheet', 'Table', 'Row', 'Cell', 'Data'].includes(name))
          throw malformed();
        const index = attrs.get('ss:Index');
        if (name === 'Table') {
          if (parent !== 'Worksheet' || table) throw malformed();
          table = true;
        } else if (name === 'Row') {
          if (parent !== 'Table' || rows.length > 1000 || (index !== undefined && index !== String(rows.length + 1))) throw malformed();
          row = [];
        } else if (name === 'Cell') {
          if (!row || parent !== 'Row') throw malformed();
          if (index === '2' && !row.length) row.push('');
          if (row.length >= 2 || (index !== undefined && index !== String(row.length + 1))) throw malformed();
          cell = null;
        } else if (name === 'Data') {
          if (parent !== 'Cell' || cell !== null || attrs.get('ss:Type') !== 'String' || empty) throw malformed();
        } else if (row || (parent === 'Table' && name !== 'Column')) throw malformed();
      }
      stack.push(name);
    }
    if (closing || empty) {
      stack.pop();
      if (sheet === '商品卡密') {
        if (name === 'Cell') row!.push(cell ?? '');
        if (name === 'Row') {
          if (row?.length !== 2) throw malformed();
          rows.push(row);
          row = null;
        }
      }
      if (name === 'Worksheet') sheet = '';
    }
  }
  if (stack.length || !input || !table) throw malformed();
  return rows;
}

export function parseVirtualCardSheet(file: string): Card[] {
  const xml = file.trimStart().startsWith('<');
  const rows = xml ? workbook(file) : file.replace(/\r?\n$/u, '').split(/\r?\n/u, 1002)
    .map(line => line.split('\t', 3));
  const header = rows.shift();
  if (header?.length !== 2 || header[0] !== '卡号' || header[1] !== '卡密') throw malformed();
  if (!rows.length || rows.length > 1000) throw new ValidateException('请填写 1 至 1000 行卡密');
  return rows.map((fields, i) => {
    if (fields.length !== 2 || fields.some(v => /[\p{Cc}]/u.test(v))) throw malformed();
    // Keep source order and duplicates. Inventory import owns deduplication
    // and reports the actual number of inserted and skipped rows.
    try {
      const { cards: [card] } = normalizeVirtualCardImport([{ key: fields[0], value: fields[1] }]);
      return { key: card.cardNo, value: card.cardPwd };
    } catch { throw new ValidateException('请检查第 ' + (i + 2) + ' 行的卡号和卡密'); }
  });
}
