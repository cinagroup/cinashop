import { ValidateException } from '@/utils/errors';

function isPgInteger(value: number): boolean {
  return Number.isInteger(value) && value >= -2_147_483_648 && value <= 2_147_483_647;
}

/** Display stock in the default detail comes from the activity's quota. */
export function seckillDetailStock(quota: number, quotaShow: number) {
  if (!isPgInteger(quota)) throw new ValidateException('秒杀展示库存无效');
  if (quota <= 0) return { stock: 0, percent: 100 };
  if (!isPgInteger(quotaShow) || quotaShow === 0) throw new ValidateException('秒杀展示库存分母无效');

  const value = (quotaShow - quota) / quotaShow * 100;
  // PHP sprintf("%.1f") on IEEE doubles rounds exact ties to even. The only
  // binary-exact midpoints between adjacent tenths end in .25 or .75.
  // At .25 the even tenth is towards zero; at .75 toFixed already selects it.
  const percent = Math.abs(value % 1) === 0.25
    ? Math.trunc(value * 10) / 10
    : Number(value.toFixed(1));
  return { stock: quota, percent };
}
