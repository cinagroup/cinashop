import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { user } from '@/models/schema';
import { financeMemoryPostgres } from './helpers/financePostgres';

function source(snapshot: string, file: string, digest: string) {
  const archive = JSON.parse(readFileSync('audit/' + snapshot + '.json', 'utf8')) as {
    PHP_sources: { file: string; raw_utf8: string; sha256: string; bytes: number }[];
  };
  const matches = archive.PHP_sources.filter(row => row.file === file);
  expect(matches).toHaveLength(1);
  const [{ raw_utf8, bytes, sha256 }] = matches;
  expect(sha256).toBe(digest);
  expect(createHash('sha256').update(raw_utf8).digest('hex')).toBe(digest);
  expect(Buffer.byteLength(raw_utf8)).toBe(bytes);
  return raw_utf8.split('\n').map(line => line.trim());
}

it('distinguishes the authenticated source profile from the target session in the legacy H5 switch', () => {
  const profile = 'admin-profile-source-binding-20261025', app = 'wechat-app-author-source-binding-20261028';
  const caller = source(app, 'view/uniapp/api/api.js', 'b088deb0fd65406f8456a511621fbbf6ef12958d5333da42389b5c7e6dcc6f66');
  expect(caller.slice(223, 225)).toEqual(["return request.post('switch_h5', {", "'from': 'routine'"]);
  expect(caller.slice(234, 236)).toEqual(['return request.post("switch_h5", {', "'from': \"wechat\""]);
  const login = source(profile, 'app/controller/api/v1/Login.php', '2b2b061d353df02e6bb10a3b329b1d8e0bca43a34ac5d76028730949cfd1cb48');
  expect(login.slice(364, 369)).toEqual(["$from = $request->post('from', 'wechat');", '$user = $request->user();',
    '$token = $this->services->switchAccount($user, $from);', 'if ($token) {', "$token['userInfo'] = $user;"]);
  const path = 'app/services/user/LoginServices.php', hash = '9df16d1988711ac68ec1f28737e295e592be55158367a52cd88ea18e13ae3908';
  const service = source(profile, path, hash);
  expect(source(app, path, hash)).toEqual(service);
  expect(service[282]).toBe("if ($from === 'h5') {");
  expect(service[283]).toBe("$where = [['phone', '=', $user['phone']], ['user_type', '<>', 'h5']];");
  expect(service[287]).toBe("$where = [['account|phone', '=', $user['phone']], ['user_type', '=', 'h5']];");
  expect(service[290]).toBe('$switch_user = $this->dao->getOne($where);');
  expect(service[294]).toBe('if (!$switch_user->status) {');
  expect(service[298]).toBe("if (!$this->dao->update($switch_user['uid'], $edit_data, 'uid')) {");
  expect(service[302]).toBe("$token = $this->createToken($uid, 'api', $switch_user['pwd']);");
  expect(service[305]).toBe("event('user.login', [$uid, app('request')->ip()]);");
  expect(service[306]).toBe("return ['token' => $token['token'], 'expires_time' => $token['params']['exp']];");
});

it('reproduces the identity collision with the real active-phone index and synthetic accounts', async () => {
  const f = await financeMemoryPostgres([user]);
  try {
    const migration = readFileSync('migrations/0099_out_user_write_replay.sql', 'utf8');
    const index = migration.match(/CREATE UNIQUE INDEX IF NOT EXISTS "user_active_phone_uq"[^;]+;/u);
    expect(index).not.toBeNull();
    await f.exec(index![0]);
    const phone = '13800000007';
    await f.db.insert(user).values({ uid: 11, account: 'synthetic-origin', phone, userType: 'routine' });
    await expect(f.db.insert(user).values({ uid: 12, account: phone, phone, userType: 'h5' }))
      .rejects.toMatchObject({ cause: { code: '23505', constraint: 'user_active_phone_uq' } });
    await f.db.insert(user).values([
      { uid: 13, userType: 'h5', account: phone, phone: '13800000008' },
      { uid: 14, userType: 'h5', account: phone, phone: '' },
      { uid: 15, userType: 'h5', account: phone, phone, isDel: 1 },
    ]);
    const active = and(eq(user.isDel, 0), isNull(user.deleteTime), eq(user.status, 1));
    // Even after excluding deleted and disabled users, the old OR predicate
    // finds two different accounts with no matching verified phone.
    const targets = await f.db.select({ uid: user.uid, phone: user.phone }).from(user).where(and(active,
      eq(user.userType, 'h5'), or(eq(user.account, phone), eq(user.phone, phone)))).orderBy(user.uid);
    expect(targets).toEqual([{ uid: 13, phone: '13800000008' }, { uid: 14, phone: '' }]);
    expect(await f.db.select({ uid: user.uid }).from(user).where(and(active,
      ne(user.userType, 'h5'), eq(user.phone, targets[0].phone)))).toEqual([]);
  } finally { await f.close(); }
}, 30000);
