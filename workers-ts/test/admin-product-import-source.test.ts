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
