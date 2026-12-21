import type { Context } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { configClassInteger } from '@/services/admin/AdminConfigClassInput';
import { configCreationForm, createConfigDefinition, removeConfigDefinition, readConfigDefinitions, updateConfigDefinition } from '@/services/admin/AdminLegacyConfigDefinition';
import { siteTextForm } from '@/services/admin/AdminLegacySiteSettings';
import { ValidateException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
function session(c: C) {
  if (['x-store-id', 'x-merchant-id', 'x-supplier-id'].some(header => c.req.raw.headers.has(header)))
    throw new ValidateException('仅支持平台站点展示字段');
  const actor = { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
  return [c.get('container'), actor, c.env.APP_KEY] as const;
}
export async function list(c: C) {
  return jsonOk(c, await readConfigDefinitions(...session(c), new URL(c.req.url).searchParams));
}
export async function edit(c: C) {
  return jsonOk(c, await readConfigDefinitions(...session(c), new URL(c.req.url).searchParams, Number(c.req.param('id'))));
}
export async function update(c: C) {
  const body = await legacyWriteBody(c.req.raw, 512);
  if (Object.keys(body).length !== 2 || !Object.hasOwn(body, 'sort') || typeof body.revision !== 'string'
    || c.req.raw.headers.has('if-match')) throw new ValidateException('仅接受字段版本和展示顺序');
  const value = configClassInteger(body.sort, '排序', true);
  return jsonOk(c, await updateConfigDefinition(...session(c), Number(c.req.param('id')),
    { field: 'sort', value, revision: body.revision }));
}
export async function status(c: C) {
  const request = c.req.raw;
  const match = /^"([a-f0-9]{64})"$/u.exec(request.headers.get('if-match') ?? '');
  if (!match || request.body !== null || request.headers.has('transfer-encoding') || (request.headers.get('content-length') ?? '0') !== '0')
    throw new ValidateException('显示状态仅接受单一字段版本和空正文');
  return jsonOk(c, await updateConfigDefinition(...session(c), Number(c.req.param('id')),
    { field: 'status', value: Number(c.req.param('status')), revision: match[1] }));
}

export async function createForm(c: C) {
  return jsonOk(c, await configCreationForm(...session(c), new URL(c.req.url).searchParams));
}
export async function create(c: C) {
  const [container, actor] = session(c);
  if (c.req.raw.headers.has('if-match')) throw new ValidateException('请在表单中提交版本');
  return jsonOk(c, await createConfigDefinition(container, actor, c.env, await legacyWriteBody(c.req.raw, 2048)));
}

export async function basics(c: C) {
  return jsonOk(c, await siteTextForm(...session(c), new URL(c.req.url).searchParams));
}

export async function remove(c: C) {
  const request = c.req.raw;
  const match = /^"([a-f0-9]{64})"$/u.exec(request.headers.get('if-match') ?? '');
  if (!match || request.body !== null || request.headers.has('transfer-encoding') || request.headers.has('content-encoding')
    || (request.headers.get('content-length') ?? '0') !== '0') throw new ValidateException('删除要求单一字段版本和空正文');
  const [container, actor] = session(c);
  return jsonOk(c, await removeConfigDefinition(container, actor, c.env, Number(c.req.param('id')), match[1],
    request.headers.get('x-config-creation-id'), request.headers.get('x-config-creation-revision') ?? ''));
}
