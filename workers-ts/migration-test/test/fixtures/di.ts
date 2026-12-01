import type {SQL} from 'drizzle-orm';
export interface DbClient {execute<T extends Record<string,unknown>>(query:SQL):Promise<T[]>;transaction<T>(callback:(tx:Pick<DbClient,'execute'>)=>Promise<T>,config?:{isolationLevel:'read committed';accessMode:'read write'}):Promise<T>}
export interface Container {db:DbClient}
/** Test shim for W withTx contract; does not establish physical transaction. */
export async function withTx<T>(container:Container,fn:(tx:DbClient)=>Promise<T>):Promise<T>{return container.db.transaction(tx=>fn(tx as DbClient));}
