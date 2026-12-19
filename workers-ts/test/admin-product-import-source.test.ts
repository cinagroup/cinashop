import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('distinguishes delegated product helpers and a commented queue dispatch from completed operations', () => {
  const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/product-rule-author-source-binding-20261026.json'), 'utf8')) as {
    PHP_sources: { file: string; raw_utf8: string; sha256: string; bytes: number }[];
  };
  const controllers = proof.PHP_sources.filter(item => item.file === 'app/controller/admin/v1/product/StoreProduct.php');
  expect(controllers).toHaveLength(1);
  const [{ raw_utf8, bytes, sha256 }] = controllers;
  expect(sha256).toBe('c25566e19ed22fdec15380467996f821f4f57a38ea915a39599404e962c6ba60');
  expect(Buffer.byteLength(raw_utf8)).toBe(bytes);
  expect(createHash('sha256').update(raw_utf8).digest('hex')).toBe(sha256);
  const lines = raw_utf8.split('\n').map(line => line.trim());
  expect(lines[699]).toBe('public function getTempKeys()');
  expect(lines[702]).toBe('$re = $upload->getTempKeys();');
  expect(lines[763]).toBe('public function import_card()');
  expect(lines[769]).toBe("$file = public_path() . substr($data['file'], 1);");
  expect(lines[772]).toBe('$cardData = $readExcelService->readProductCardExcel($file, 2);');
  expect(lines[773]).toBe("return app('json')->success($cardData);");
  expect(lines[782]).toBe('public function import_erp_product()');
  expect(lines[792]).toBe("$data = SpreadsheetExcelService::getExcelData($path, ['spu' => 'A']);");
  expect(lines.slice(797, 802)).toEqual([
    '$spus = array_unique(array_filter($spus));', 'foreach ($spus as $spu) {',
    "//ProductSyncErp::dispatchDo('productFromErp', [$spu]);", '}', 'unlink($path);',
  ]);
  expect(lines[840]).toBe('public function thoroughDelete($id, SystemClearData $clearData)');
  expect(lines.slice(841, 846)).toContain("if ($info->is_del == 0) return $this->fail('只能删除回收站商品');");
  expect(lines[846]).toBe('$clearData->recycleProduct([$id]);');
});

it('pins both video key routes, browser callers and the original platform menu independently of the new provider', () => {
  const proof = JSON.parse(readFileSync(resolve(import.meta.dirname, '../audit/product-rule-author-source-binding-20261026.json'), 'utf8')) as {
    PHP_sources: { file: string; raw_utf8: string; sha256: string; bytes: number }[];
  };
  function lines(file: string, sha: string) {
    const rows = proof.PHP_sources.filter(row => row.file === file);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.sha256).toBe(sha);
    expect(Buffer.byteLength(row.raw_utf8)).toBe(row.bytes);
    expect(createHash('sha256').update(row.raw_utf8).digest('hex')).toBe(sha);
    return row.raw_utf8.split('\n').map(s => s.trim());
  }
  for (const [side, line, routeHash, callerLine, callerHash] of [
    ['admin', 1567, '8350eca9e328ed615cea117089589274d7e262324b979af588a714415f522652',
      353, '54d74b9804719d3e35d3eb9942c76af886a1cf9dc12f8204adb9e9e0ddc72e42'],
    ['supplier', 193, '2566fd8dd6b2150e072312eb941a315960e15cf044a9596a482f8d3b0452c4ed',
      304, '7dfb7eff6339d71ec504a8461f33414a2fa3329ae83e219aacf3e003958e94ce'],
  ] as const) {
    const prefix = side === 'admin' ? 'v1.' : '';
    expect(lines(`route/${side}.php`, routeHash)[line - 1]).toBe(
      `Route::get('product/get_temp_keys', '${prefix}product.StoreProduct/getTempKeys')->option(['real_name' => '上传视频密钥接口']);`);
    expect(lines(`view/${side}/src/api/product.js`, callerHash).slice(callerLine - 3, callerLine + 2)).toEqual([
      'export function productGetTempKeysApi(data) {', 'return request({', 'url: `product/product/get_temp_keys`,',
      side === 'admin' ? "method: 'get'," : 'method: "get",', 'params: data,',
    ]);
  }
  expect(lines('public/install/crmeb.sql', '0096d86464b81935106311e4bb4092b647ab3acaf2bab0febe5695f8f66c593a')[9143])
    .toContain("(685, 22, 1, '', '上传商品视频', 'admin', '', '', 'product/product/get_temp_keys', 'GET'");
});
