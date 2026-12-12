import { expect, it } from 'vitest';
import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { systemConfig, systemDise, systemGroup, systemGroupData } from '@/models/schema';
import { AdminUserCenterDesignService } from '@/services/admin/AdminUserCenterDesignService';
import { UserCenterPublicReadService } from '@/services/content/UserCenterPublicReadService';

const coupon = { name: '优惠券', pic: '/static/coupon.png', url: '/pages/users/user_coupon/index' };
const work = { name: '经营管理', pic: '/static/work.png', url: '/pages/admin/work/index' };

function legacyMenuContainer() {
  const data = [{ ...coupon, type: '0' }, { ...work, type: 0 }].map((item, index) => ({
    id: 10 + index, gid: 2, status: 1, sort: 2 - index,
    value: JSON.stringify({
      name: { value: item.name, opaque: 'PRIVATE WRAPPER' }, pic: { value: item.pic },
      url: { value: item.url }, type: { value: item.type }, opaque: 'PRIVATE ROW',
    }),
  }));
  const rows = new Map<unknown, unknown[]>([
    [systemConfig, []],
    [systemDise, [{ id: 3, templateName: 'member', type: 3, isDel: 0,
      value: JSON.stringify({ member: { avatar_url: 'PRIVATE AVATAR' } }) }]],
    [systemGroup, [{ id: 1, configName: 'routine_my_banner' }, { id: 2, configName: 'routine_my_menus' }]],
    [systemGroupData, data],
  ]);
  const tx = {
    execute: async () => [],
    select: () => ({
      from(table: unknown) {
        const result = rows.get(table);
        if (!result) throw Error('Unexpected guest or design query');
        return { where: () => ({ orderBy: () => table === systemConfig ? result : {
          limit: (count: number) => result.slice(0, count),
        } }) };
      },
    }),
  };
  return { db: { transaction: (run: (db: typeof tx) => Promise<unknown>) => run(tx) } } as unknown as Container;
}

it('backfills legacy zero types for Admin while exposing only the permitted service to guests', async () => {
  const container = legacyMenuContainer(), env = {} as Env;
  const guest = new UserCenterPublicReadService(container, env);
  const menu = await guest.menu(0), data = await guest.data(0);
  const admin = await new AdminUserCenterDesignService(container, env).read();

  expect(menu.diy_data.menu.list).toEqual([{ ...coupon, type: 1 }]);
  expect(menu.diy_data.merMenu.list).toEqual([]);
  expect(menu.routine_my_menus).toEqual(menu.diy_data.menu.list);
  expect(menu.capabilities.work).toBe(false);
  expect(menu.user_center_design_state.issues).not.toContain('user_center_merMenu_historical_target_partial');
  expect(JSON.stringify([menu, data])).not.toMatch(/sourceId|经营管理|work\.png|pages\/(admin|customer-work)\//);
  expect(menu.user_center_design_state.issues).toContain('user_center_menu_type_defaulted');

  const hash = expect.stringMatching(/^[a-f0-9]{64}$/);
  expect(admin.value?.menu.list).toEqual([{ ...coupon, type: 1, sourceId: hash }]);
  expect(admin.value?.merMenu.list).toEqual([{ ...work, type: 2, sourceId: hash }]);
  expect(admin.imagePreviews.merMenu).toEqual([work.pic]);
  expect(admin.issues).toContain('user_center_menu_type_defaulted');
  expect(JSON.stringify([menu, data, admin])).not.toMatch(/PRIVATE|opaque|avatar_url/);
  expect(admin.revision).toEqual(hash);
  expect(menu.user_center_design_state.revision).toBe(admin.revision);
  expect(menu.consistency_key).toEqual(hash);
  expect(data).toMatchObject({ actor_uid: 0, design_revision: admin.revision, consistency_key: menu.consistency_key });
});
