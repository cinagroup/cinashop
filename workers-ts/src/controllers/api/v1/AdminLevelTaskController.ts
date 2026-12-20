import type { Context, MiddlewareHandler } from 'hono';
import type { AppHonoEnv } from '@/http/AppHonoEnv';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';
import { adminAuthorityWriteError, loadAdminAuthorityLiveActor, loadAdminAuthorityReadActor,
  withAdminAuthorityWriteTx, type AdminAuthorityLiveActor } from '@/services/admin/AdminAuthorityWriteService';
import { assertAdminLegacyProductReadDeadline } from '@/services/admin/AdminLegacyProductReadAuthority';
import { changeTask, choices, findTask, initial, integer, invalid, plain, project, requireTaskStorage, taskSnapshot,
  type Operation } from '@/services/admin/AdminLevelTaskService';
import { adminReadSnapshot } from '@/services/admin/AdminReadSnapshot';
import { ApiErrorCode, AuthException } from '@/utils/errors';
import { jsonOk } from '@/utils/json';

type C = Context<AppHonoEnv>;
export const guard: MiddlewareHandler<AppHonoEnv> = async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  c.header('Pragma', 'no-cache');
  c.header('Referrer-Policy', 'no-referrer');
  const url = new URL(c.req.url), request = c.req.raw, h = request.headers;
  const canonical = c.req.routePath.replace(/:(level_id|id|is_must|is_show)\b/gu, (_, key: string) =>
    String(key.startsWith('is_') ? integer(c.req.param(key), 0, 1) : integer(c.req.param(key))));
  if (url.pathname !== canonical || request.url.includes('#') ||
      (h.has('origin') && h.get('origin') !== url.origin) ||
      (h.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin' || (h.get('sec-fetch-dest') ?? 'empty') !== 'empty' ||
      ['x-admin-id','x-tenant-id','x-division-id','x-user-id','x-store-id','x-merchant-id','x-supplier-id',
        'x-method-override','x-http-method-override','x-original-method','x-http-method','purpose','sec-purpose',
        'x-purpose','x-moz','range','if-none-match','if-modified-since','content-encoding'].some(k => h.has(k))) invalid();
  if (['GET','HEAD'].includes(request.method)) {
    if (request.body || h.has('transfer-encoding') || (h.get('content-length') ?? '0') !== '0' ||
        h.has('if-match') || h.has('x-admin-confirmed')) invalid();
  } else if (request.url.includes('?')) invalid();
  await next();
};
function actorOf(c: C) {
  return { id: c.get('adminId') ?? 0, authVersion: c.get('socketAuthVersion') ?? '', expiresAt: c.get('socketTokenExp') ?? 0 };
}
function allow(live: AdminAuthorityLiveActor, write: boolean) {
  const required = ['level.view', 'level_task.view'];
  if (write) required.push('level.manage', 'level_task.manage');
  if (live.divisionId || (live.level !== 0 && (live.legacyRuleIds.length || required.some(k => !live.keys.has(k)))))
    throw new AuthException('无权访问普通等级任务', ApiErrorCode.ERR_AUTH);
}
async function read(c: C, form: boolean) {
  const q = new URL(c.req.url).searchParams;
  const allowed = form ? ['id','level_id'] : ['page','limit','is_show','name'];
  for (const k of q.keys()) if (!allowed.includes(k) || q.getAll(k).length !== 1) invalid();
  const actor = actorOf(c), levelId = integer(form ? q.get('level_id') : c.req.param('level_id'));
  const result = await adminReadSnapshot(c.get('container'), async ({ db }) => {
    allow(await loadAdminAuthorityReadActor(db, actor, 'level_task.view'), false);
    await requireTaskStorage(db);
    const { tasks, version, level, requirement } = await taskSnapshot(db, actor, c.env.APP_KEY, levelId);
    const info = { version, level_id: levelId, level_name: level.name, requirement,
      frozen: tasks.some(x => x.active || x.archived) };
    await assertAdminLegacyProductReadDeadline(db, actor);
    if (form) {
      const id = integer(q.get('id') || 0, 0);
      return { ...info, choices, values: id ? project(findTask(tasks, id)) : { id, level_id: levelId, ...initial } };
    }
    const page = integer(q.get('page') ?? 1), limit = integer(q.get('limit') ?? 20, 1, 100);
    const name = plain(q.get('name') ?? ''), show = q.get('is_show') ? integer(q.get('is_show'), 0, 1) : null;
    const matches = tasks.filter(t => t.name.includes(name) && (show === null || t.is_show === show))
      .sort((a,b) => b.sort - a.sort || b.add_time - a.add_time || b.id - a.id);
    return { ...info, count: matches.length, list: matches.slice((page-1)*limit, page*limit)
      .map(t => ({ ...project(t), level_name: level.name })) };
  }).catch(adminAuthorityWriteError);
  return jsonOk(c, result);
}
async function write(c: C, op: Operation) {
  const request = c.req.raw, expected = /^"([0-9a-f]{64})"$/u.exec(request.headers.get('if-match') ?? '')?.[1];
  if (!expected || request.headers.get('x-admin-confirmed') !== 'level-task-' + op) invalid();
  let input: Record<string, unknown> = {}, id: number;
  if (op === 'save') {
    input = await legacyWriteBody(request, 4096);
    const keys = ['id','level_id', ...Object.keys(initial)];
    if (keys.length !== Object.keys(input).length || keys.some(k => !Object.hasOwn(input, k))) invalid();
    id = input.id === '' ? 0 : integer(input.id, 0);
  } else {
    id = integer(c.req.param('id'));
    if (op === 'field') {
      const body = await legacyWriteBody(request, 2048);
      if (Object.keys(body).length !== 2 || !Object.hasOwn(body,'value') ||
          typeof body.field !== 'string' || !['sort','number','illustrate'].includes(body.field)) invalid();
      input = { [body.field]: body.value };
    } else {
      if (request.body || request.headers.has('transfer-encoding') || (request.headers.get('content-length') ?? '0') !== '0') invalid();
      if (op === 'show' || op === 'must') input = { ['is_' + op]: integer(c.req.param('is_' + op), 0, 1) };
    }
  }
  const actor = actorOf(c), grant = 'level_task.manage';
  const result = await withAdminAuthorityWriteTx(c.get('container'), actor, grant, async (db, live) => {
    allow(live, true);
    const saved = await changeTask(db, actor, c.env.APP_KEY, op, id, input, expected, request.method, c.req.path);
    allow(await loadAdminAuthorityLiveActor(db, actor, grant), true);
    await assertAdminLegacyProductReadDeadline(db, actor);
    return saved;
  });
  return jsonOk(c, result);
}
export const list = (c: C) => read(c, false);
export const form = (c: C) => read(c, true);
export const save = (c: C) => write(c, 'save');
export const field = (c: C) => write(c, 'field');
export const show = (c: C) => write(c, 'show');
export const must = (c: C) => write(c, 'must');
export const remove = (c: C) => write(c, 'remove');
