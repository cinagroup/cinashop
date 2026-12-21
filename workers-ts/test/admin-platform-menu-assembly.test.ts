import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
// Import the application first. Loading the service or a child router before
// createApp can mask a cycle when both Admin prefixes share the controller.
import { createApp } from '@/app';

const menuRoutes = [
  ['GET', '/system/menu-rules/catalog', 'catalog'],
  ['GET', '/system/menu-rules/receipt/:requestId', 'receipt'],
  ['GET', '/setting/ruleList', 'ruleList'],
  ['GET', '/setting/menus', 'list'],
  ['GET', '/setting/menus/create', 'createForm'],
  ['GET', '/setting/menus/:id/edit', 'editForm'],
  ['GET', '/setting/menus/:id', 'detail'],
  ['POST', '/setting/menus', 'create'],
  ['PUT', '/setting/menus/show/:id', 'show'],
  ['PUT', '/setting/menus/:id', 'update'],
  ['DELETE', '/setting/menus/:id', 'remove'],
] as const;

it('mounts every application handler before serving the first request', () => {
  const missing = createApp().routes
    .filter(route => typeof route.handler !== 'function')
    .map(route => `${route.method} ${route.path}`);
  expect(missing).toEqual([]);
});

it('dispatches both Admin menu prefixes through authentication to the same controller', async () => {
  const app = createApp();
  const controller = await import('@/controllers/api/v1/AdminPlatformMenuController');
  for (const [method, suffix, name] of menuRoutes) {
    const handlers = ['/adminapi', '/api/admin'].map(prefix => {
      const path = prefix + suffix;
      const sample = path.replace(':id', '7').replace(':requestId', '0314b2d0-f90c-4b07-a5c3-3a923b9ed16b');
      const chain = app.router.match(method, sample)[0]
        .map(([[, route]]) => route)
        .filter(route => route.method === method);
      expect(chain[0]?.path, path).toBe(path);
      const exact = chain.filter(route => route.path === path);
      expect(exact.length, path).toBeGreaterThanOrEqual(2);
      const handler = exact.at(-1)?.handler;
      expect(handler, path).toBe(controller[name]);
      return handler;
    });
    expect(handlers[0], suffix).toBe(handlers[1]);
  }
});

it('requires the exact current menu sources before replaying the October evidence', async () => {
  const { projectReadAssemblyPredecessor } = await import('./helpers/adminProductShippingTemplateAdminAudit');
  for (const file of ['workers-ts/src/services/admin/AdminPlatformMenuService.ts',
    'workers-ts/src/migrations/adminPlatformMenuWriteCapability.ts']) {
    const actual = readFileSync(resolve(import.meta.dirname, '../..', file), 'utf8');
    const previous = projectReadAssemblyPredecessor(file, actual);
    for (const altered of [previous, actual + '\n', actual.slice(1)]) {
      expect(() => projectReadAssemblyPredecessor(file, altered)).toThrow('complete current source differs');
    }
  }
});
