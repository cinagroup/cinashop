import request, { getData } from '@/utils/request';
import { getAdminSession, getToken } from '@/utils/auth';
import type { AdminUser } from '@/types/admin';

type Target=Pick<AdminUser,'uid'|'nickname'|'phone'|'status'|'add_time'>;
type Review={preview:true;uid:number;nickname:string;phone_tail:string;add_time:number;request_id:string;revision:string};
type Receipt={preview:false;uid:number;request_id:string;removed:true;replayed:boolean};

export async function reviewUserRemoval(row:Target,signal:AbortSignal) {
  const {uid,nickname,phone,status,add_time}=row, token=getToken(), stored=localStorage.getItem('admin_session');
  const key=crypto.randomUUID();
  const invalid=()=>Error('账号或登录状态已变化，请刷新用户列表');
  function check() {
    const session=getAdminSession();
    if (signal.aborted || !token || getToken()!==token || localStorage.getItem('admin_session')!==stored ||
      session?.userInfo.division_id!==0 || (session.userInfo.level!==0 &&
        !['user.manage','user_registration.manage','user_removal.manage'].every(k=>session.uniqueAuth.includes(k))) ||
      !Number.isSafeInteger(uid) || uid<1 || uid>2147483647 || row.uid!==uid || row.nickname!==nickname ||
      row.phone!==phone || !/^1[3-9]\d{9}$/u.test(phone) || status!==1 || row.status!==status || row.add_time!==add_time) throw invalid();
  }
  async function send(revision?:string) {
    check();
    const result=await getData<Review|Receipt>(request.delete(`/user/user/${uid}`,{
      signal, headers:{'Idempotency-Key':key,'X-Admin-Confirmed':['user-removal',uid,revision??'preview',key].join(':'),
        ...(revision?{'If-Match':'"'+revision+'"'}:{})},
    }));
    check();
    if (result?.uid!==uid || result.request_id!==key) throw invalid();
    return result;
  }
  const data=await send();
  if (data.preview!==true || data.nickname!==nickname || data.phone_tail!==phone.slice(-4) || data.add_time!==add_time ||
      typeof data.revision!=='string' || !/^[a-f0-9]{64}$/.test(data.revision)) throw invalid();
  const {revision,phone_tail}=data;
  return {uid,nickname,phone_tail,async confirm(typed:string) {
    if (typed!==String(uid)) throw invalid();
    const result=await send(revision);
    if (result.preview!==false || result.removed!==true || typeof result.replayed!=='boolean') throw invalid();
    return result;
  }};
}
