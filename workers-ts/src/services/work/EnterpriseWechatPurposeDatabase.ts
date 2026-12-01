import { sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { Env } from '@/env';
import type { DbClient } from '@/lib/di';

export type WorkPurposeDatabaseBindings = Partial<Pick<Env, 'HYPERDRIVE' | 'HYPERDRIVE_ADMIN' | 'HYPERDRIVE_MANAGER'
  | 'HYPERDRIVE_CUSTOMER_FINANCIAL' | 'HYPERDRIVE_CUSTOMER_CASHIER'>>
  // Candidate purpose bindings remain optional until independently commissioned.
  // Their shape does not declare an installed Worker binding or authorize a LOGIN.
  & Partial<Record<'HYPERDRIVE_WORK_CALLBACK_INGRESS'
  | 'HYPERDRIVE_WORK_STATISTICS_COLLECTOR' | 'HYPERDRIVE_WORK_STATISTICS_FOLD'
  | 'HYPERDRIVE_WORK_CALLBACK_DISPATCHER' | 'HYPERDRIVE_WORK_CALLBACK_PROCESSOR'
  | 'HYPERDRIVE_WORK_CHANNEL_CALLBACK', Env['HYPERDRIVE']>>;
export interface WorkPurposeDatabaseTarget {
  readonly database: string; readonly databaseOid: string; readonly backendPid: number;
  readonly keys: readonly [number, number, number, number];
}

/** Two live random transaction locks prove the intended Main instance/database.
 * Hold only during connection admission; provider I/O follows Main commit. */
export async function captureWorkPurposeDatabaseTarget(db: Pick<DbClient, 'execute'>): Promise<WorkPurposeDatabaseTarget> {
  const random = crypto.getRandomValues(new Uint32Array(4));
  if (random[0] === random[2] && random[1] === random[3]) random[3] = random[3]! ^ 1;
  const keys = Object.freeze([random[0]!, random[1]!, random[2]!, random[3]!] as const);
  const rows = await db.execute<{ database: string; databaseOid: string; backendPid: number; first: boolean; second: boolean }>(sql`
    SELECT pg_catalog.current_database() AS database,
      (SELECT oid::text FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database()) AS "databaseOid",
      pg_catalog.pg_backend_pid() AS "backendPid",
      pg_catalog.pg_try_advisory_xact_lock(${keys[0] | 0}::integer,${keys[1] | 0}::integer) AS first,
      pg_catalog.pg_try_advisory_xact_lock(${keys[2] | 0}::integer,${keys[3] | 0}::integer) AS second`);
  const row = rows.length === 1 ? rows[0] : undefined;
  if (!row || typeof row.database !== 'string' || !row.database || typeof row.databaseOid !== 'string'
    || !/^[1-9][0-9]{0,9}$/.test(row.databaseOid) || Number(row.databaseOid) > 4_294_967_295
    || !Number.isSafeInteger(row.backendPid) || row.backendPid <= 0 || row.first !== true || row.second !== true)
    throw Error('callback_ingress_target_unavailable');
  return Object.freeze({ database: row.database, databaseOid: row.databaseOid, backendPid: row.backendPid, keys });
}

export function createWorkPurposeDatabaseSession(env: WorkPurposeDatabaseBindings,
  purpose: 'ingress' | 'collector' | 'fold' | 'callback_dispatcher' | 'callback_processor' | 'channel_callback') {
  const names = { ingress: 'HYPERDRIVE_WORK_CALLBACK_INGRESS', collector: 'HYPERDRIVE_WORK_STATISTICS_COLLECTOR', fold: 'HYPERDRIVE_WORK_STATISTICS_FOLD',
    callback_dispatcher: 'HYPERDRIVE_WORK_CALLBACK_DISPATCHER', callback_processor: 'HYPERDRIVE_WORK_CALLBACK_PROCESSOR',
    channel_callback: 'HYPERDRIVE_WORK_CHANNEL_CALLBACK' } as const;
  const prefix = purpose === 'ingress' ? 'callback_ingress' : purpose === 'channel_callback' || purpose.startsWith('callback_') ? purpose : 'statistics_' + purpose;
  const binding = env[names[purpose]];
  if (!binding || typeof binding.connectionString !== 'string' || !binding.connectionString.trim())
    throw Error(prefix + '_binding_required');
  const existing = [env.HYPERDRIVE, env.HYPERDRIVE_ADMIN, env.HYPERDRIVE_MANAGER,
    env.HYPERDRIVE_CUSTOMER_FINANCIAL, env.HYPERDRIVE_CUSTOMER_CASHIER,
    ...Object.entries(names).filter(([key]) => key !== purpose).map(([, name]) => env[name])];
  if (existing.some(other => other && (binding === other || binding.connectionString === other.connectionString)))
    throw Error(prefix + '_binding_shared');
  let endpoint: URL;
  try { endpoint = new URL(binding.connectionString); }
  catch { throw Error(prefix + '_binding_invalid'); }
  const hostname = endpoint.hostname.replace(/\.$/, '');
  const singleHost = /^\[[0-9a-f:]+\]$/i.test(hostname)
    || (hostname.length <= 253 && hostname.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)));
  // Hyperdrive supplies a complete endpoint. Do not let postgres.js fill a
  // missing host/database/credential from unrelated PG* environment variables,
  // or let URL startup parameters override the fixed path, timeouts or role.
  if (!['postgres:', 'postgresql:'].includes(endpoint.protocol) || !singleHost
    || !endpoint.port || Number(endpoint.port) < 1 || !endpoint.username || !endpoint.password || !/^\/[^/]+$/.test(endpoint.pathname) || endpoint.hash
    || [...endpoint.searchParams.keys()].some(key => !['sslmode', 'connect_timeout', 'max', 'prepare'].includes(key)))
    throw Error(prefix + '_binding_invalid');
  // These preliminary binding checks do not authorize a LOGIN. The purpose
  // function checks the genuine registered session_user, role OID, memberships,
  // capability ACLs, source fence and exact 0188 catalog on the actual database.
  const client = postgres(endpoint.href, {
    prepare: false, max: 1, connect_timeout: 5,
    connection: { application_name: purpose === 'ingress' ? 'cinashop_work_callback_ingress'
      : purpose === 'channel_callback' || purpose.startsWith('callback_') ? 'cinashop_work_' + purpose : 'cinashop_work_statistics_' + purpose,
      options: '-c search_path=public,pg_temp -c statement_timeout=5000 -c lock_timeout=1000 -c idle_in_transaction_session_timeout=5000' },
  });
  const db = drizzle(client) as unknown as DbClient;
  return { db, close: () => client.end({ timeout: 5 }) };
}

export function workPurposeDatabaseTargetPredicate(target: WorkPurposeDatabaseTarget): SQL {
  return sql`
      pg_catalog.current_database()=${target.database}::text
      AND (SELECT oid FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database())=${target.databaseOid}::oid
      AND (SELECT count(*) FROM pg_catalog.pg_locks l WHERE l.locktype='advisory' AND l.mode='ExclusiveLock'
        AND l.granted AND l.objsubid=2 AND l.database=${target.databaseOid}::oid AND l.pid=${target.backendPid}::integer
        AND ((l.classid=${target.keys[0]}::oid AND l.objid=${target.keys[1]}::oid)
          OR (l.classid=${target.keys[2]}::oid AND l.objid=${target.keys[3]}::oid)))=2`;
}

export async function assertWorkPurposeDatabaseTarget(db: Pick<DbClient, 'execute'>, target: WorkPurposeDatabaseTarget): Promise<void> {
  const rows = await db.execute<{ result: unknown }>(sql`SELECT CASE WHEN ${workPurposeDatabaseTargetPredicate(target)} THEN true ELSE false END AS result`);
  if (rows.length !== 1 || rows[0]?.result !== true) throw Error('work_purpose_database_target_mismatch');
}
