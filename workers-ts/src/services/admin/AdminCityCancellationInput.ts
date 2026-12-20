import { ValidateException } from '@/utils/errors';
import { legacyWriteBody } from '@/middleware/private-exact-admin-write';

const invalid=()=>new ValidateException('请核对配送单号、取消原因和费用确认');
const common=['action','request_id','delivery_no','cancel_reason_id','cancel_reason'];
export async function readCityCancellation(request:Request) {
  const raw=await legacyWriteBody(request,4096);
  const {action,request_id:key,delivery_no:deliveryNo,cancel_reason_id:reasonId,cancel_reason:reason,
    revision,expires_at:expires}=raw;
  const keys=action==='preview'?common:[...common,'revision','expires_at','accept_actual_fee'];
  if(Object.keys(raw).some(k=>!keys.includes(k)) || Object.keys(raw).length!==keys.length ||
    typeof key!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(key) ||
    typeof deliveryNo!=='string' || !/^[A-Za-z0-9._:-]{1,255}$/u.test(deliveryNo) ||
    typeof reasonId!=='number' || !Number.isSafeInteger(reasonId) || reasonId<1 || reasonId>2147483647 ||
    typeof reason!=='string' || !reason || reason.trim()!==reason || [...reason].length>255 ||
    /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(reason))throw invalid();
  const fields={key,deliveryNo,reasonId,reason};
  if(action==='preview')return {...fields,confirmation:null};
  if(action!=='confirm' || raw.accept_actual_fee!==true ||
    typeof revision!=='string' || !/^[a-f0-9]{64}$/u.test(revision) ||
    typeof expires!=='number' || !Number.isSafeInteger(expires) || expires<1)throw invalid();
  return {...fields,confirmation:{revision,expires}};
}
export type CityCancellationInput=Awaited<ReturnType<typeof readCityCancellation>>;
