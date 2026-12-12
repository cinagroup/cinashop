import { sql } from 'drizzle-orm';
import { createContainerFromDb, withTx, type Container } from '@/lib/di';

// Bind count, rows and any auxiliary reads to one repeatable-read snapshot.
export function adminReadSnapshot<T>(container: Container, read: (container: Container) => Promise<T>) {
  return withTx(container, async tx => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(sql`SELECT set_config('statement_timeout',
      least(nullif((SELECT setting::bigint FROM pg_settings WHERE name='statement_timeout'),0),5000)::text||'ms',true)`);
    return read(createContainerFromDb(tx));
  });
}
