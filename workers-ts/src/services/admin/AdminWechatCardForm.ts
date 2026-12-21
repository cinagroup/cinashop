import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { integralPublicH5Origin } from '@/services/activity/IntegralProductDetailData';
import { followImportedImageUrl } from '@/services/wechat/WechatFollowPosterService';
import { ValidateException } from '@/utils/errors';

const invalid = () => new ValidateException('请核对会员卡表单和站内链接');
const fields = ['brand_name','title','logo_url','service_phone','background_pic_url','color','notice',
  'description','center_title','center_sub_title','center_url','prerogative','custom_cell'];

function text(value: unknown = '', max: number, required?: string) {
  if (required && (!value || value === '0')) throw new ValidateException(required);
  if (typeof value !== 'string' || value !== value.trim() || [...value].length > max ||
      /[<>\u0000-\u001f\u007f-\u009f\ud800-\udfff\u202a-\u202e\u2066-\u2069]/u.test(value)) throw invalid();
  return value;
}

export async function readWechatCardForm(request: Request, site: string | undefined) {
  const data = await legacyWriteBody(request, 16384);
  if (Object.keys(data).some(key => !fields.includes(key))) throw invalid();
  const brandName = text(data.brand_name, 50, '请输入商户名称');
  const title = text(data.title, 50, '请输入卡券名称');
  const logoUrl = text(data.logo_url, 255, '请选择LOGO');
  const servicePhone = text(data.service_phone, 30, '请输入正确手机号');
  if (!/^\+?[0-9][0-9 -]*[0-9]$/u.test(servicePhone) || servicePhone.replace(/\D/gu,'').length < 5)
    throw new ValidateException('请输入正确手机号');
  const origin = integralPublicH5Origin(site);
  if (!origin || /\.(local|internal|localhost|test|invalid)$/iu.test(origin)) throw invalid();
  const image = (path: string) => {
    if (!/^(?:https:\/\/[^/]+)?\/?uploads\/(?:[\w-]+\/)*[\w-]+\.(png|jpe?g)$/iu.test(path)) throw invalid();
    return followImportedImageUrl(path, { PUBLIC_H5_ORIGIN: origin });
  };
  const link = (value: unknown) => {
    const url = text(value, 255);
    if (!url.startsWith(origin + '/') || /[\\\s?#%]/u.test(url) || new URL(url).href !== url) throw invalid();
    return url;
  };
  const centerTitle = text(data.center_title, 255), centerSubTitle = text(data.center_sub_title, 255);
  const centerUrl = centerTitle ? link(data.center_url) : text(data.center_url, 0);
  if (!centerTitle && centerSubTitle) throw invalid();
  const color = text(data.color, 15);
  if (color && !/^Color[0-9]{3}$/u.test(color)) throw invalid();
  const cells = data.custom_cell === undefined ? [] : data.custom_cell;
  if (!Array.isArray(cells) || cells.length > 3) throw invalid();
  const custom = cells.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        Object.keys(item).some(key => !['name','tips','url'].includes(key))) throw invalid();
    const name = text(item.name, 32);
    if (!name) throw invalid();
    return { name, tips: text(item.tips, 64), url: link(item.url) };
  });
  const backgroundPicUrl = text(data.background_pic_url, 255);
  return { origin, logo: image(logoUrl), background: backgroundPicUrl ? image(backgroundPicUrl) : '', custom,
    row: { brandName, title, logoUrl, servicePhone, backgroundPicUrl, color, notice: text(data.notice, 20),
      description: text(data.description, 255), centerTitle, centerSubTitle, centerUrl, prerogative: text(data.prerogative, 2048) } };
}
export type WechatCardForm = Awaited<ReturnType<typeof readWechatCardForm>>;
export type Bonus = { increase_bonus: number; max_increase_bonus: number; reduce_money: number };

export function buildWechatCard(form: WechatCardForm, media: { logo: string; background: string }, bonus: Bonus | null) {
  const { origin, row, custom } = form;
  const base = {
    logo_url: media.logo, code_type: 'CODE_TYPE_NONE', title: row.title, color: row.color || 'Color010',
    notice: row.notice, service_phone: row.servicePhone, description: row.description, can_share: true,
    can_give_friend: false, get_limit: 1, date_info: { type: 'DATE_TYPE_PERMANENT' },
    promotion_url: origin + '/pages/users/user_spread_user/index', promotion_url_name: '推荐给朋友',
    promotion_url_sub_title: '',
    ...(row.centerTitle && { center_title: row.centerTitle, center_sub_title: row.centerSubTitle, center_url: row.centerUrl }),
    ...(bonus && { brand_name: row.brandName, use_custom_code: false, sku: { quantity: 50000000 } }),
  };
  const especial = {
    supply_bonus: true, supply_balance: false, bonus_url: origin + '/pages/users/user_integral/index',
    ...(bonus && { bonus_rule: { cost_money_unit: 100, cost_bonus_unit: 1, ...bonus } }),
    prerogative: row.prerogative, wx_activate: true, background_pic_url: media.background,
    custom_field2: { name_type: 'FIELD_NAME_TYPE_TIMS', url: origin + '/pages/users/order_list/index' },
    custom_field3: { name_type: 'FIELD_NAME_TYPE_COUPON', url: origin + '/pages/users/user_coupon/index' },
    ...Object.fromEntries(custom.map((cell, i) => ['custom_cell' + (i + 1), cell])),
  };
  return { attributes: { base_info: base, ...(bonus && { advanced_info: [] }), ...especial },
    stored: JSON.stringify({ ...especial, custom_cell: custom }) };
}
