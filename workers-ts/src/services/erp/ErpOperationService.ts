import { and,eq,sql } from 'drizzle-orm';
import { withTx,type Container,type DbClient } from '@/lib/di';
import { erpOperation,type ErpBusinessResult,type ErpOperationKind,type ErpOperationScope } from '@/models/erp';
import { ForbiddenException,ServiceUnavailableException } from '@/utils/errors';
import { erpCapabilityHash,erpCanonical,erpEqualHash,erpRandomToken,erpSha256,type ErpCallbackQuery } from './ErpProtocol';
import type { ErpStockInput } from './ErpInput';
import { stockLedgerScope, verifyStockLedger } from './ErpStockLedger';
import type { ErpObservedStock } from './ErpProviderFacts';
import { readErpAuthorization } from './ErpAuthorization';
import { ErpSecretCodec } from './ErpSecretCodec';
import { assertErpStateReady,erpConflict,erpCredentialAad,erpDeadlines,lockErpConfig,lockErpScope,readErpConfig,readErpConnection,
  type ErpConfigSnapshot,type ErpConnectionRow,type ErpCredentialRow,type ErpEnv } from './ErpConnectionPolicy';

export const ERP_OPERATION_LOCK=731746;
export type ErpOperationRow=typeof erpOperation.$inferSelect;
export interface ErpRuntimeSnapshot {connection:ErpConnectionRow;credential:ErpCredentialRow;config:ErpConfigSnapshot;accessToken:string;authorizationHash:string}
export interface ErpOperationAdmission {snapshot:ErpRuntimeSnapshot;operation:ErpOperationRow;lease:string;replay:boolean}
const now=()=>Math.floor(Date.now()/1000);
const unavailable=()=>new ServiceUnavailableException('ERP 操作状态尚未就绪');
export function erpOperationDto(row:ErpOperationRow){return {operation_id:row.id,connection_id:row.connectionId,kind:row.kind,state:row.state,
  created_at:row.createdAt,updated_at:row.updatedAt,completed_at:row.completedAt,error_code:row.errorCode,result:row.kind==='stock' && row.businessResult ? {updated:row.businessResult.updated} : row.businessResult};}
async function exact(tx:DbClient,expected:ErpOperationRow){
  const [fresh]=await tx.select().from(erpOperation).where(eq(erpOperation.id,expected.id)).limit(1);
  if(!fresh||erpCanonical(fresh)!==erpCanonical(expected))throw erpConflict('ERP 操作回执保存或回读不一致');
}
// All generations require a bounded count. New admissions also bind the
// actual journal rows. An observed policy mismatch cannot become a success.
async function checkStockReceipt(tx: DbClient, row: ErpOperationRow) {
  if (row.kind !== 'stock') return;
  const conflict = () => erpConflict('ERP 库存回执与业务结果不一致');
  if (row.paymentAdmissionId !== null || row.providerEventId !== null || row.state === 'provider_pending') throw conflict();
  if (row.state !== 'business_committed') {
    if (row.businessResult !== null || row.completedAt !== null) throw conflict();
    return;
  }
  const result = row.businessResult, targets = row.scope?.skuRows;
  if (!targets?.length || targets.length > 200 || !result ||
      typeof result.updated !== 'number' || !Number.isSafeInteger(result.updated) ||
      result.updated < 0 || result.updated > targets.length ||
      row.leaseHash !== null || row.leaseExpiresAt !== null || row.errorCode !== null ||
      row.observedAt !== row.createdAt || row.receivedAt !== row.createdAt ||
      !Number.isSafeInteger(row.createdAt) || row.createdAt <= 0 ||
      !Number.isSafeInteger(row.updatedAt) || row.updatedAt < row.createdAt ||
      row.completedAt === null || !Number.isSafeInteger(row.completedAt) ||
      row.completedAt < row.updatedAt || row.completedAt > now() ||
      !Number.isSafeInteger(row.attemptCount) || row.attemptCount < 1 || row.attemptCount > 100) throw conflict();
  // The caller has already checked equality with the freshly observed facts.
  const { callback, provider } = row.providerFacts as { callback: ErpStockInput; provider: { stocks: ErpObservedStock[] } };
  if (callback.items.length !== targets.length || provider.stocks.length !== targets.length ||
      provider.stocks.some(stock => !stock.supported || stock.available !== callback.items.find(x => x.code === stock.code)?.quantity))
    throw conflict();
  await verifyStockLedger(tx,row,result);
}

// An order callback without a local mapping may only hold a temporary
// observation lease or a released pending receipt. It has no business result.
function unmappedOrder(row: ErpOperationRow) {
  return (row.kind === 'deliver' || row.kind === 'cancel' || row.kind === 'refund-receive') &&
    erpCanonical(row.scope) === '{}';
}
function checkUnmappedOrder(row: ErpOperationRow) {
  if (!unmappedOrder(row)) return;
  const leased = row.leaseHash !== null;
  if (row.state !== 'observed' || row.providerEventId !== null || row.businessResult !== null ||
      row.paymentAdmissionId !== null || row.completedAt !== null ||
      leased !== (row.leaseExpiresAt !== null) ||
      row.errorCode !== (leased ? null : 'pending_order_mapping'))
    throw erpConflict('ERP 待匹配订单回执与业务状态不一致');
}

export class ErpOperationService {
  constructor(private readonly container:Container,private readonly env:ErpEnv){}
  async snapshot(query:ErpCallbackQuery):Promise<ErpRuntimeSnapshot>{
    return withTx(this.container,async tx=>{
      await erpDeadlines(tx);await assertErpStateReady(tx);await lockErpConfig(tx);await lockErpScope(tx);
      const config=await readErpConfig(tx,this.env),connection=await readErpConnection(tx,query.connectionId,config);
      if(!erpEqualHash(connection.capabilityHash,erpCapabilityHash(query.capability)))throw new ForbiddenException('ERP 回调凭据已撤回');
      const {credential,state}=await readErpAuthorization(tx,connection);
      const accessToken=await new ErpSecretCodec(this.env).open(credential.accessTokenSealed,erpCredentialAad(connection,credential.version,'access'));
      return {connection,credential,config,accessToken,authorizationHash:erpSha256(erpCanonical(state))};
    });
  }
  async recheck(tx:DbClient,snapshot:ErpRuntimeSnapshot):Promise<ErpConnectionRow>{
    await assertErpStateReady(tx);await lockErpConfig(tx);await lockErpScope(tx);
    const config=await readErpConfig(tx,this.env),connection=await readErpConnection(tx,snapshot.connection.id,config);
    if(config.revision!==snapshot.config.revision||erpCanonical(connection)!==erpCanonical(snapshot.connection))throw erpConflict();
    const {credential,state}=await readErpAuthorization(tx,connection);
    if(erpCanonical(credential)!==erpCanonical(snapshot.credential) ||
      !erpEqualHash(snapshot.authorizationHash,erpSha256(erpCanonical(state))))throw erpConflict('ERP 授权凭据已变化');
    return connection;
  }
  // A claim or release may commit independently of any subsequent business
  // write. Flush deferred mutations in that transaction before trusting it.
  private async confirmLease(tx:DbClient,snapshot:ErpRuntimeSnapshot,expected:ErpOperationRow){
    await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
    await this.recheck(tx,snapshot);
    await exact(tx,expected);
  }
  /** Claims only genuine observed facts. This receipt does not itself prove a
   * stock, fulfillment or monetary effect. That effect must call complete in
   * its actual mature SQL transaction. */
  async claim(snapshot:ErpRuntimeSnapshot,kind:ErpOperationKind,businessKey:string,request:unknown,sourceTs:number,
    scope:ErpOperationScope,facts:Record<string,unknown>):Promise<ErpOperationAdmission>{
    if(!businessKey||businessKey.length>255)throw unavailable();
    const requestHash=erpSha256(erpCanonical(request)),observationHash=erpSha256(erpCanonical(facts)),lease=erpRandomToken();
    return withTx(this.container,async tx=>{
      await erpDeadlines(tx);await this.recheck(tx,snapshot);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ERP_OPERATION_LOCK},hashtext(${`${snapshot.connection.id}:${kind}:${businessKey}`}))`);
      const [before]=await tx.select().from(erpOperation).where(and(eq(erpOperation.connectionId,snapshot.connection.id),eq(erpOperation.kind,kind),eq(erpOperation.businessKey,businessKey)))
        .limit(1).for('update',{noWait:true});
      if(before){
        if(!erpEqualHash(before.requestHash,requestHash))throw erpConflict('ERP 事件标识与原始正文不一致');
        // Inventory event keys identify a provider version, not the local SKU
        // or all quantity dimensions. A committed receipt is still bound to
        // the original observation and authorized shop scope.
        if(before.scopeRevision!==snapshot.connection.scopeRevision ||
          !erpEqualHash(before.observationHash??'',observationHash) || erpCanonical(before.providerFacts)!==erpCanonical(facts))
          throw erpConflict('ERP 当前事实与原始回执不一致');
        // Once shipped, the parcel no longer appears in the pending-order
        // query. The delivery adapter checks its terminal parcel receipt.
        const shipped=kind==='deliver' && before.state==='business_committed' && !Object.keys(scope).length;
        // 0181 makes the scope immutable from admission. Only pre-existing
        // operations may omit the ledger version, including old pending leases.
        const expectedScope=kind==='stock'?stockLedgerScope(scope,before):scope;
        if(!shipped && erpCanonical(before.scope)!==erpCanonical(expectedScope))throw erpConflict('ERP 操作范围与原始回执不一致');
        checkUnmappedOrder(before);
        await checkStockReceipt(tx,before);
        if(before.state==='business_committed'||before.state==='provider_pending'||before.state==='rejected')return {snapshot,operation:before,lease:'',replay:true};
        if(before.connectionRevision!==snapshot.connection.revision || before.capabilityVersion!==snapshot.connection.capabilityVersion ||
          before.credentialVersion!==snapshot.credential.version)throw erpConflict('ERP 待处理事件授权已变化');
        if(before.leaseExpiresAt!==null&&before.leaseExpiresAt>now())return {snapshot,operation:before,lease:'',replay:true};
        // 0181 caps attempts at 100. Identical pending observations remain
        // readable after exhaustion, but cannot acquire another write lease.
        if(before.attemptCount>=100){
          const pendingCode=kind==='stock'?'pending_inventory_policy':'pending_order_mapping';
          if(before.attemptCount!==100 || before.state!=='observed' || before.errorCode!==pendingCode ||
            before.leaseHash!==null || before.leaseExpiresAt!==null || before.paymentAdmissionId!==null ||
            before.completedAt!==null || before.businessResult!==null)throw unavailable();
          return {snapshot,operation:before,lease:'',replay:true};
        }
        const expected={...before,leaseHash:erpSha256(lease),leaseExpiresAt:now()+120,attemptCount:before.attemptCount+1,updatedAt:now(),state:'observed' as const,errorCode:null};
        const [saved]=await tx.update(erpOperation).set(expected).where(eq(erpOperation.id,before.id)).returning();
        if(!saved||erpCanonical(saved)!==erpCanonical(expected))throw erpConflict('ERP 事件领取不一致');
        await this.confirmLease(tx,snapshot,expected);
        return {snapshot,operation:expected,lease,replay:false};
      }
      const timestamp=now(),expected:ErpOperationRow={id:crypto.randomUUID(),connectionId:snapshot.connection.id,kind,businessKey,providerEventId:null,
        requestHash,sourceTs,receivedAt:timestamp,connectionRevision:snapshot.connection.revision,capabilityVersion:snapshot.connection.capabilityVersion,
        scopeRevision:snapshot.connection.scopeRevision,credentialVersion:snapshot.credential.version,state:'observed',leaseHash:erpSha256(lease),leaseExpiresAt:timestamp+120,attemptCount:1,
        scope:kind==='stock'?stockLedgerScope(scope):scope,observationHash,observedAt:timestamp,providerFacts:facts,businessResult:null,paymentAdmissionId:null,errorCode:null,createdAt:timestamp,updatedAt:timestamp,completedAt:null};
      const [saved]=await tx.insert(erpOperation).values(expected).returning();if(!saved||erpCanonical(saved)!==erpCanonical(expected))throw erpConflict('ERP 事件未完整保存');
      await this.confirmLease(tx,snapshot,expected);
      return {snapshot,operation:expected,lease,replay:false};
    });
  }
  async authorize(tx:DbClient,admission:ErpOperationAdmission):Promise<ErpOperationRow>{
    await this.recheck(tx,admission.snapshot);
    const [row]=await tx.select().from(erpOperation).where(eq(erpOperation.id,admission.operation.id)).limit(1).for('update',{noWait:true});
    if(!row||row.connectionId!==admission.snapshot.connection.id||row.requestHash!==admission.operation.requestHash
      || row.observationHash!==admission.operation.observationHash||erpCanonical(row.scope)!==erpCanonical(admission.operation.scope))throw erpConflict('ERP 原始操作范围不一致');
    if (unmappedOrder(admission.operation)) {
      checkUnmappedOrder(row);
      if (erpCanonical(row) !== erpCanonical(admission.operation)) throw erpConflict('ERP 待匹配订单回执已变化');
    }
    if (admission.operation.kind === 'stock') {
      if (row.kind !== 'stock' || row.businessKey !== admission.operation.businessKey ||
          row.scopeRevision !== admission.snapshot.connection.scopeRevision ||
          erpCanonical(row.providerFacts) !== erpCanonical(admission.operation.providerFacts))
        throw erpConflict('ERP 库存事件与原始回执不一致');
      await checkStockReceipt(tx,row);
    }
    if(row.state==='business_committed'||row.state==='provider_pending')return row;
    if(row.state!=='observed'||!admission.lease||!erpEqualHash(row.leaseHash??'',erpSha256(admission.lease))||row.leaseExpiresAt!<=now())throw erpConflict('ERP 操作领取已变化或过期');
    return row;
  }
  async complete(tx:DbClient,admission:ErpOperationAdmission,result:ErpBusinessResult,paymentAdmissionId?:string):Promise<ErpOperationRow>{
    const before=await this.authorize(tx,admission);
    if(before.state==='business_committed'||before.state==='provider_pending'){
      if(erpCanonical(before.businessResult)!==erpCanonical(result)||before.paymentAdmissionId!==(paymentAdmissionId??null))throw erpConflict('ERP 最终回执与业务结果不一致');return before;
    }
    const expected={...before,state:paymentAdmissionId?'provider_pending' as const:'business_committed' as const,businessResult:result,paymentAdmissionId:paymentAdmissionId??null,
      updatedAt:now(),completedAt:paymentAdmissionId?null:now(),leaseHash:null,leaseExpiresAt:null,errorCode:null};
    checkUnmappedOrder(expected);
    await checkStockReceipt(tx,expected);
    const [written]=await tx.update(erpOperation).set(expected).where(eq(erpOperation.id,before.id)).returning();
    if(!written||erpCanonical(written)!==erpCanonical(expected))throw erpConflict('ERP 最终回执未完整保存');await exact(tx,expected);return expected;
  }
  async pending(admission:ErpOperationAdmission,code:string):Promise<ErpOperationRow>{
    if(!/^[a-z_]{1,64}$/.test(code))throw unavailable();return withTx(this.container,async tx=>{
      await erpDeadlines(tx);const before=await this.authorize(tx,admission);
      if(before.state==='business_committed'||before.state==='provider_pending')return before;
      const expected={...before,errorCode:code,leaseHash:null,leaseExpiresAt:null,updatedAt:now()};
      checkUnmappedOrder(expected);
      const [written]=await tx.update(erpOperation).set(expected).where(eq(erpOperation.id,before.id)).returning();
      if(!written||erpCanonical(written)!==erpCanonical(expected))throw erpConflict('ERP 待处理回执不一致');
      await this.confirmLease(tx,admission.snapshot,expected);
      return expected;
    });
  }
}
