import type { DbClient } from './di';
/** Test-only signatures; the production implementations come from W. */
export interface AdminAuthorityActor { id:number; authVersion:string; expiresAt:number }
export interface AdminAuthorityLiveActor { id:number }
export function assertAdminAuthoritySession(_actor:AdminAuthorityActor):void { throw Error('test_fixture_no_auth'); }
export async function acquireAdminAuthorityWriteBarrier(_tx:DbClient):Promise<void> { throw Error('test_fixture_no_db'); }
export async function loadAdminAuthorityLiveActor(_tx:DbClient,_actor:AdminAuthorityActor,_capability:string):Promise<AdminAuthorityLiveActor> { throw Error('test_fixture_no_db'); }
