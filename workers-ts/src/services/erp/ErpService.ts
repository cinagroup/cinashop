import type { Env } from '@/env';
import type { Container } from '@/lib/di';
import { BadRequestException, HttpApiException, RateLimitException, ServiceUnavailableException } from '@/utils/errors';
import { emitOperationalEvent, operationalErrorCode } from '@/utils/observability';
import { erpReadJson,parseErpCallback } from './ErpInput';
import { erpCanonical,erpSha256,erpVerifyCallbackQuery,type ErpCallbackKind } from './ErpProtocol';
import { ErpProviderClient } from './ErpProviderPolicy';
import { ErpProviderFactsService } from './ErpProviderFacts';
import { ErpOperationService,erpOperationDto } from './ErpOperationService';
import { reviewErpCancellation } from './ErpCancellationService';
import { receiveErpReturn } from './ErpReturnService';
import { deliverErpOrder } from './ErpDeliveryService';
import { assertFreshStock, ErpStockService } from './ErpStockService';

/** Provider claims become durable observations, never implied business success.
 * Every enabled effect below executes its genuine SQL writer; unavailable
 * mappings are explicit pending receipts. */
export class ErpService {
  constructor(private readonly container:Container,private readonly env:Env,private readonly provider=new ErpProviderClient()){}
  async callback(kind:ErpCallbackKind,request:Request){
    try { return await this.processCallback(kind,request); }
    catch(error) {
      // The ordinary application exception envelope uses HTTP 200. A push
      // sender must only receive that status for a confirmed business effect.
      if(error instanceof HttpApiException || error instanceof RateLimitException) throw error;
      emitOperationalEvent('error',{event:'erp_callback_failure',component:'http',operation:kind,
        outcome:'failure',errorCode:operationalErrorCode(error)});
      throw new ServiceUnavailableException('ERP 回调未能确认，请稍后重试');
    }
  }
  private async processCallback(kind:ErpCallbackKind,request:Request){
    if(request.method!=='POST')throw new BadRequestException('ERP 回调仅支持 POST');
    const timestamp=Math.floor(Date.now()/1000),query=erpVerifyCallbackQuery(kind,request.url,timestamp),input=parseErpCallback(kind,await erpReadJson(request));
    const operations=new ErpOperationService(this.container,this.env),snapshot=await operations.snapshot(query);
    const observed=await new ErpProviderFactsService(this.provider).observe(snapshot,input);
    const {observedAt,confirmedRefundNo,...facts}=observed;
    if(Math.floor(Date.now()/1000)-observedAt>30)throw new BadRequestException('ERP 事实已过期，请重新查询');
    if(input.kind==='stock'){
      const stocks=facts.stocks;if(!stocks)throw new BadRequestException('ERP 库存事实缺失');
      const writer=new ErpStockService(this.container,operations),scope=await writer.plan(snapshot,input,stocks);
      assertFreshStock(observedAt);
      const businessKey=erpSha256(erpCanonical({shop:snapshot.config.defaultShopId,stocks:stocks.map(row=>({code:row.code,version:row.version}))}));
      const admission=await operations.claim(snapshot,kind,businessKey,input,query.timestamp,scope,{callback:input,provider:facts});
      assertFreshStock(observedAt);
      if(!admission.replay){
        if(stocks.some(row=>!row.supported)||input.items.some(item=>stocks.find(row=>row.code===item.code)?.available!==item.quantity)){
          return {completed:false,receipt:erpOperationDto(await operations.pending(admission,'pending_inventory_policy'))};
        }
        const completed=await writer.execute(admission,observedAt);return {completed:true,receipt:erpOperationDto(completed)};
      }
      return {completed:admission.replay?admission.operation.state==='business_committed':true,receipt:erpOperationDto(admission.operation)};
    }
    const businessKey=erpSha256(erpCanonical({kind,order:input.orderId,provider:facts}));
    if(input.kind==='deliver' && facts.orders)
      return deliverErpOrder(this.container,this.env,snapshot,input,facts.orders,observedAt,query.timestamp,businessKey);
    if(input.kind==='cancel' && facts.orders){
      const result=await reviewErpCancellation(this.container,this.env,snapshot,input,facts.orders,
        observedAt,query.timestamp,businessKey);
      if(result)return result;
    }
    if(input.kind==='refund-receive' && confirmedRefundNo && facts.orders && facts.returns){
      const result=await receiveErpReturn(this.container,this.env,snapshot,input,facts.orders,facts.returns,
        observedAt,query.timestamp,businessKey);
      if(result)return result;
    }
    const admission=await operations.claim(snapshot,kind,businessKey,input,query.timestamp,{}, {callback:input,provider:facts});
    return {completed:false,receipt:erpOperationDto(admission.replay?admission.operation:await operations.pending(admission,'pending_order_mapping'))};
  }
}
