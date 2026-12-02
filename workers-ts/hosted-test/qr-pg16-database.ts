import { createContainerFromDb, createDbFromConnectionString } from '../src/lib/di';

export async function openHostedQrDatabase() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
    throw Error('This integration suite requires the disposable GitHub-hosted job.');
  }
  const db = createDbFromConnectionString(
    'postgresql://qr_fixture:qr_fixture@127.0.0.1:5432/cinashop_qr_hosted', 5,
    { searchPath: 'public,pg_temp', applicationName: 'qr_hosted_test' },
  );
  const [identity] = await db.$client`SELECT current_database() AS db, current_user AS role,
    current_setting('server_version_num')::integer / 10000 AS major`;
  if (identity.db !== 'cinashop_qr_hosted' || identity.role !== 'qr_fixture' || identity.major !== 16) {
    await db.$client.end({ timeout: 5 });
    throw Error('Unexpected PostgreSQL identity for the QR callback fixture.');
  }
  return createContainerFromDb(db);
}
