import { sql } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { ValidateException } from '@/utils/errors';

export type ProcessInput = { isInvoice: -1 | 0 | 1; invoiceNumber: string; remark: string; revision: string; requestId: string };

export function processInput(body: Record<string, unknown>): ProcessInput {
  const fields = new Set(['is_invoice', 'invoice_number', 'remark', 'revision', 'request_id']);
  if (Object.keys(body).some(key => !fields.has(key))) throw new ValidateException('不支持的发票处理字段；金额只能由订单计算');
  if (body.is_invoice !== -1 && body.is_invoice !== 0 && body.is_invoice !== 1) throw new ValidateException('开票状态必须是-1、0或1');
  if (typeof body.invoice_number !== 'string' || body.invoice_number.length > 50 || /[\p{Cc}\p{Cs}]/u.test(body.invoice_number)) throw new ValidateException('开票号无效');
  const invoiceNumber = body.invoice_number.trim();
  if (body.is_invoice === 1 && !/^\d{8,20}$/u.test(invoiceNumber)) throw new ValidateException('开票号须为8至20位数字');
  if (body.is_invoice !== 1 && invoiceNumber) throw new ValidateException('非已开票状态须清空开票号');
  if (typeof body.remark !== 'string' || [...body.remark].length > 255 || /[\p{Cc}\p{Cs}]/u.test(body.remark)) throw new ValidateException('开票备注无效');
  if (typeof body.revision !== 'string' || !/^[a-f0-9]{64}$/.test(body.revision)) throw new ValidateException('发票版本无效，请刷新');
  if (typeof body.request_id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(body.request_id)) throw new ValidateException('请求标识必须为UUID');
  return { isInvoice: body.is_invoice, invoiceNumber, remark: body.remark, revision: body.revision, requestId: body.request_id };
}

export async function invoiceEvidenceReady(tx: DbClient): Promise<boolean> {
  const [row] = await tx.select({ ready: sql<boolean>`to_regclass('store_order_invoice_evidence') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('store_order_invoice')
      AND tgname='soi_capture_evidence' AND tgenabled IN ('O','A'))` })
    .from(sql`(values (1)) as invoice_evidence_probe(n)`);
  return row.ready;
}
