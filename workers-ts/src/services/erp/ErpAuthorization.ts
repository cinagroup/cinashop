import { eq } from 'drizzle-orm';
import type { DbClient } from '@/lib/di';
import { erpAuthState,erpCredential } from '@/models/erp';
import { ServiceUnavailableException } from '@/utils/errors';
import { ERP_HASH,erpEqualHash } from './ErpProtocol';
import type { ErpConnectionRow,ErpCredentialRow } from './ErpConnectionPolicy';

type Authorization=typeof erpAuthState.$inferSelect;

// A foreign key alone only proves that a state row exists. Check its owner,
// consumption and chronology too. Later binding and rotation may legitimately
// advance the connection and capability revisions beyond the original grant.
export function usableErpAuthorization(connection:ErpConnectionRow,credential:ErpCredentialRow,
    state:Authorization|undefined,now:number){
  return (connection.state==='active' || connection.state==='enrolled') && connection.revokedAt===null &&
    credential.connectionId===connection.id && credential.state==='usable' && credential.appKey===connection.appKey &&
    erpEqualHash(credential.credentialFingerprint,connection.credentialFingerprint) &&
    credential.shopObservationHash===connection.shopObservationHash && credential.refreshLeaseHash===null &&
    credential.refreshLeaseExpiresAt===null && credential.issuedAt<=now && credential.expiresAt>now &&
    !!state && state.stateHash===credential.authStateHash && state.state==='consumed' && state.errorCode===null &&
    state.connectionId===connection.id && state.connectionRevision<=connection.revision &&
    state.capabilityVersion<=connection.capabilityVersion && state.requiredPermission==='erp.connection.manage' &&
    state.appKey===connection.appKey && erpEqualHash(state.credentialFingerprint,connection.credentialFingerprint) &&
    ERP_HASH.test(state.codeHash??'') && state.exchangeLeaseHash===null && state.leaseExpiresAt===null &&
    state.consumedAt!==null && state.createdAt<=state.consumedAt && state.consumedAt<state.expiresAt &&
    state.consumedAt<=now && state.createdAt<=credential.issuedAt;
}

export async function readErpAuthorization(tx:DbClient,connection:ErpConnectionRow,exclusive=false){
  const query=tx.select().from(erpCredential).where(eq(erpCredential.connectionId,connection.id)).limit(1);
  const [credential]=exclusive?await query.for('update',{noWait:true}):await query.for('share',{noWait:true});
  const unavailable=()=>new ServiceUnavailableException('ERP 授权凭据不可用，请重新授权');
  if(!credential)throw unavailable();
  const [state]=await tx.select().from(erpAuthState).where(eq(erpAuthState.stateHash,credential.authStateHash))
    .limit(1).for('share',{noWait:true});
  if(!state || !usableErpAuthorization(connection,credential,state,Math.floor(Date.now()/1000)))throw unavailable();
  return {credential,state};
}
