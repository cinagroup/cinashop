import { describe, expect, it } from 'vitest';
import type { DbClient } from '@/lib/di';
import { projectUserCenterDesign, type userCenterDesignCatalog } from '@/services/content/UserCenterDesignReadService';

type Catalog = Awaited<ReturnType<typeof userCenterDesignCatalog>>;
const work = '/pages/admin/work/index';
const service = '/pages/users/user_coupon/index';
const picture = '/static/coupon.png';
const tx = {} as DbClient; // All test images are static. No attachment or business queries are allowed.

function catalog(items: { type?: unknown; url: string; status?: number }[], member?: object) {
  const data = items.map(({ type, url, status = 1 }, index) => ({
    id: 21 + index, status, gid: 8, sort: items.length - index,
    value: JSON.stringify({
      name: { value: '入口' + index }, pic: { value: picture }, url: { value: url },
      ...(type === undefined ? {} : { type: { value: type, label: '历史类型' } }),
    }),
  }));
  return {
    member: member ? [{ id: 9, templateName: 'member', type: 3, isDel: 0, value: JSON.stringify(member) }] : [],
    groups: [{ id: 7, configName: 'routine_my_banner' }, { id: 8, configName: 'routine_my_menus' }],
    data, revision: 'a'.repeat(64),
  } as unknown as Catalog;
}

describe('legacy routine_my_menus group types', () => {
  it.each([undefined, null, false, 0, '', '0'])('infers both destinations for the legacy empty scalar %j without modifying the source', async type => {
    const input = catalog([{ type, url: work }, { type, url: service }]);
    const before = structuredClone(input);
    const { snapshot, sources } = await projectUserCenterDesign(tx, input);
    expect(input).toEqual(before);
    expect(snapshot.editable).toBe(true);
    expect(snapshot.issues).toContain('user_center_menu_type_defaulted');
    expect(snapshot.issues).not.toContain('user_center_menu_type_invalid');
    expect(snapshot.value?.menu.list).toMatchObject([{ name: '入口1', type: 1, url: service }]);
    expect(snapshot.value?.merMenu.list).toMatchObject([{ name: '入口0', type: 2, url: work }]);
    const item = snapshot.value!.merMenu.list[0];
    const source = sources.get(item.sourceId!);
    expect(source?.groupRow?.id).toBe(21);
    expect(source?.groupOriginal).toEqual(JSON.parse(input.data[0].value!));
    expect(snapshot.imagePreviews).toEqual({ poster: [], menu: [picture], merMenu: [picture] });
  });

  it('keeps all six historic role destinations, input order, and explicit type precedence', async () => {
    const roles = ['/kefu/mobile_list', '/pages/store_spread/index', '/pages/admin/order_cancellation/index',
      '/pages/admin/order/index', work, '/pages/admin/distribution/index'];
    const { snapshot } = await projectUserCenterDesign(tx, catalog([
      ...roles.map(url => ({ url, type: '0' })), { url: service, type: '2' }, { url: work, type: '1' },
      { url: '/pages/user/index', type: 1 }, { url: '/pages/user/level', type: 2 },
      { url: work + '?tab=1', type: 0 }, { url: service, type: 9, status: 0 },
    ]));
    expect(snapshot.value?.merMenu.list.map(row => row.url)).toEqual([...roles, service, '/pages/user/level']);
    expect(snapshot.value?.menu.list.map(row => row.url)).toEqual([work, '/pages/user/index', work + '?tab=1']);
    expect(snapshot.issues).toContain('user_center_menu_type_normalized');
  });

  it.each([true, -1, 3, ' ', '00', '0.0', 'false', '01', [], [1], {}, { value: 2 }].map(type => ({ type })))(
    'continues to reject a malformed active menu type $type', async ({ type }) => {
      const { snapshot, sources } = await projectUserCenterDesign(tx, catalog([{ url: service, type }]));
      expect(snapshot.value).toBeNull();
      expect(snapshot.editable).toBe(false);
      expect(snapshot.issues).toContain('user_center_menu_type_invalid');
      expect(sources.size).toBe(0);
    });

  it('never replaces an explicit empty menu or an existing merchant list with inferred rows', async () => {
    const { snapshot, sources } = await projectUserCenterDesign(tx, catalog(
      [{ url: service, type: false }, { url: work, type: 0 }],
      { menu: { list: [] }, merMenu: { list: [{ name: '固定入口', type: 2, url: work, pic: picture }] } },
    ));
    expect(snapshot.value?.menu.list).toEqual([]);
    expect(snapshot.value?.merMenu.list).toMatchObject([{ name: '固定入口', type: 2 }]);
    expect(snapshot.issues).toContain('user_center_menu_group_disagreement');
    expect(snapshot.issues).toContain('user_center_merMenu_group_disagreement');
    expect(sources.size).toBe(1);
  });
});
