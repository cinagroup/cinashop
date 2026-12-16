import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { AdminLegacyProductExportService } from '@/services/admin/AdminLegacyProductExportService';
import { jsonOk } from '@/utils/json';

export async function storeProduct(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const service = new AdminLegacyProductExportService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  return jsonOk(c, await service.manifest(new URL(c.req.url).searchParams));
}

// Text formatting applies to the entire columns, including new rows. Only
// server-owned labels appear in this XML. Do not include example credentials.
function cardWorkbook() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:x="urn:schemas-microsoft-com:office:excel">
 <Styles>
  <Style ss:ID="Text"><NumberFormat ss:Format="@"/></Style>
  <Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#156658" ss:Pattern="Solid"/></Style>
 </Styles>
 <Worksheet ss:Name="商品卡密">
  <Table>
   <Column ss:StyleID="Text" ss:Width="200"/><Column ss:StyleID="Text" ss:Width="250"/>
   <Row ss:StyleID="Header"><Cell><Data ss:Type="String">卡号</Data></Cell><Cell><Data ss:Type="String">卡密</Data></Cell></Row>
  </Table>
  <x:WorksheetOptions><x:FreezePanes/><x:FrozenNoSplit/><x:SplitHorizontal>1</x:SplitHorizontal><x:TopRowBottomPane>1</x:TopRowBottomPane></x:WorksheetOptions>
 </Worksheet>
 <Worksheet ss:Name="填写说明">
  <Table><Column ss:Width="600"/>
   <Row><Cell><Data ss:Type="String">在商品卡密表从第 2 行开始填入文本。卡号可留空，密码必填。</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">每格最多 255 个字符，不含制表符、换行或其他控制字符。请保留文本格式。</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">选定 SKU 后，仅复制两列数据到虚拟库存导入框，不含表头。每次最多 1000 行。</Data></Cell></Row>
  </Table>
 </Worksheet>
</Workbook>`;
}

export async function storeProductCardTemplate(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const service = new AdminLegacyProductExportService(c.get('container'), {
    id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0,
  });
  c.header('Vary', 'Accept', { append: true });
  const manifest = await service.cardTemplate(new URL(c.req.url).searchParams);
  // The original request wrapper expects JSON. Only an explicit workbook
  // request switches representation, never a browser's default wildcard.
  if (c.req.header('accept')?.trim().toLowerCase() !== 'application/vnd.ms-excel') return jsonOk(c, manifest);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Content-Disposition', 'attachment; filename="virtual-card-import.xml"');
  return c.body(cardWorkbook(), 200, { 'Content-Type': 'application/vnd.ms-excel; charset=utf-8' });
}
