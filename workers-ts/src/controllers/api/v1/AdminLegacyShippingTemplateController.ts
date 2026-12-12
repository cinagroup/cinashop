import { and, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppVariables, Env } from '@/env';
import { createContainerFromDb, withTx } from '@/lib/di';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { shippingTemplates, systemLog } from '@/models/schema';
import { acquireAdminAuthorityWriteBarrier, adminAuthorityWriteError, loadAdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { saveAdminShippingTemplate } from '@/services/admin/AdminShippingTemplateService';
import { retireShippingTemplate } from '@/services/product/ShippingTemplateLifecycleService';
import { AuthException, HttpApiException, ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';
import { readBoundedUtf8Text } from '@/utils/request-body';

type C = Context<{ Bindings: Env; Variables: AppVariables }>;
const flat = new Set(['id', 'name', 'type', 'sort', 'status', 'regions', 'expectedRevision']);
const region = new Set(['region_name', 'region_id', 'first', 'first_price', 'continue', 'continue_price']);
function validate(body: Record<string, unknown>, id: number) {
  if (body.id !== undefined && body.id !== id && body.id !== String(id)) throw new ValidateException('模板编号不一致');
  if (id === 0 && 'expectedRevision' in body) throw new ValidateException('新建模板不接受历史版本');
  // Grouped input has its own closed schema and requires all three rule families.
  if (['region_info', 'appoint_info', 'no_delivery_info'].some(key => key in body)) return;
  if (Object.keys(body).some(key => !flat.has(key)) || !Object.keys(body).some(key => key !== 'expectedRevision' && key !== 'id'))
    throw new ValidateException('模板字段无效或缺少要保存的内容');
  if (Array.isArray(body.regions) && body.regions.some(row => !row || typeof row !== 'object'
    || Array.isArray(row) || Object.keys(row).some(key => !region.has(key)))) throw new ValidateException('模板区域字段无效');
}

async function write(c: C, remove: boolean) {
  const id = Number(c.req.param('id')), admin = c.get('adminInfo'), request = c.req.raw;
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  if (!actor.id || actor.id !== admin?.id) throw new AuthException('请登录');
  const body = remove ? {} : await legacyWriteBody(request, 256 * 1024);
  if (remove) {
    if (await readBoundedUtf8Text(request, 1024) !== '') throw new ValidateException('删除模板不接受正文');
  } else validate(body, id);
  if (!id && request.headers.get('X-Shipping-Creation-Scope') !== 'v1:0:0:' + actor.id)
    throw new HttpApiException('创建身份已变化或缺失，请保留原请求并重新登录核对', 412, 412);

  const data = await withTx(c.get('container'), async tx => {
    await acquireAdminAuthorityWriteBarrier(tx);
    await loadAdminAuthorityLiveActor(tx, actor, 'shipping.manage');
    const container = createContainerFromDb(tx);
    // The legacy writer has no tenant selector. Hold the owner check until the
    // existing revision / reference checks and any rule replacements commit.
    let retired = false;
    if (id) {
      const [parent] = await tx.select({ isDel: shippingTemplates.isDel }).from(shippingTemplates)
        .where(and(eq(shippingTemplates.id, id), eq(shippingTemplates.ownerType, 0), eq(shippingTemplates.relationId, 0)))
        .for('no key update');
      if (!parent) throw new ValidateException('平台运费模板不存在');
      retired = parent.isDel === 1;
    }
    const saved = remove ? undefined : await saveAdminShippingTemplate(container, { ...body, id }, {
      actorId: actor.id, requestKey: request.headers.get('Idempotency-Key'),
    });
    if (remove) await retireShippingTemplate(container, id);
    const templateId = saved?.id ?? id;
    if (!retired && !saved?.receipt?.replayed) {
      await tx.insert(systemLog).values({
        adminId: actor.id, adminName: (admin.realName || admin.account || '').slice(0, 64), method: c.req.method,
        path: c.req.path, page: '/setting/shipping_templates', type: 'shipping_template',
        action: (remove ? 'retire' : id ? 'update' : 'create') + ';id=' + templateId, addTime: Math.floor(Date.now() / 1000),
      });
    }
    await loadAdminAuthorityLiveActor(tx, actor, 'shipping.manage');
    return saved?.receipt ?? { id: templateId };
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, data, remove ? '删除成功' : id ? '更新成功' : '创建结果已确认');
}

export const save = (c: C) => write(c, false);
export const remove = (c: C) => write(c, true);
