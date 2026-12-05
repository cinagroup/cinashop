import { computed, onScopeDispose, reactive, watch } from 'vue';
import { onHide, onReachBottom, onShow, onUnload } from '@dcloudio/uni-app';
import { useAuthStore } from '@/stores/auth';
import { RequestError } from '@/utils/request';
import { CENTER_FILTERS, CENTER_LIMIT, createCouponCenterRequests, type CenterFilter, type CenterItem, type CenterSort, type CouponCenterRequests } from '@/api/couponCenter';
import { centerCouponClaimKey, productCouponClaimKey, ordinaryCouponJournalPresent, exclusiveCouponGrant } from './ordinaryCouponClaimGuard';

interface CenterJournal { version:1; uid:number; couponId:number; title:string; attempt:string }
let serial=0;
const validId=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0&&value<=2147483647;
function journal(uid:number):CenterJournal|null {
  const raw=uni.getStorageSync(centerCouponClaimKey(uid));
  if(raw===undefined||raw===null||raw==='')return null;
  const bad=()=>Error('原领取恢复资料无效，请在我的优惠券核对');
  if(typeof raw!=='string'||raw.length>2048)throw bad();
  let row:Record<string,unknown>;try{row=JSON.parse(raw);}catch{throw bad();}
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).sort().join(',')!=='attempt,couponId,title,uid,version'
    ||row.version!==1||row.uid!==uid||!validId(row.couponId)||typeof row.title!=='string'||[...row.title].length>255||/[\u0000-\u001f\u007f]/u.test(row.title)
    ||typeof row.attempt!=='string'||!/^\d{1,16}:\d{1,12}$/u.test(row.attempt))throw bad();
  return row as unknown as CenterJournal;
}
function sameJournal(row:CenterJournal) { const live=journal(row.uid);return !!live&&live.attempt===row.attempt&&live.couponId===row.couponId; }
function save(row:CenterJournal) { const raw=JSON.stringify(row); uni.setStorageSync(centerCouponClaimKey(row.uid),raw);if(uni.getStorageSync(centerCouponClaimKey(row.uid))!==raw)throw Error('原领取记录未能保存，本次没有提交领取'); }
function remove(row:CenterJournal) { if(!sameJournal(row))throw Error('原领取记录已变化，请继续核对');uni.removeStorageSync(centerCouponClaimKey(row.uid));if(ordinaryCouponJournalPresent(centerCouponClaimKey(row.uid)))throw Error('本机原领取记录未能清理，请继续核对'); }
const message=(error:unknown,fallback:string)=>error instanceof Error?error.message:fallback;

export function useCouponCenter() {
  const auth=useAuthStore();
  const state=reactive({filter:'all' as CenterFilter,sort:'default' as CenterSort,rows:[] as CenterItem[],page:0,total:0,loaded:false,loading:false,
    error:'',invalidPagination:false,expanded:[] as number[],writing:0,checking:false,pending:null as CenterJournal|null,journalBlocked:false,
    notice:'',actionError:'',confirmed:0});
  const requests=new Set<CouponCenterRequests>();
  let generation=0, visible=false, disposed=false, browserVisible=typeof document==='undefined'||document.visibilityState!=='hidden';
  function persisted() { try{return String(uni.getStorageSync('uni_token')||'')===auth.token&&(Number(uni.getStorageSync('uni_uid'))||0)===auth.uid;}catch{return false;} }
  const current=()=>!disposed&&visible&&browserVisible&&persisted();
  const loggedIn=computed(()=>!!auth.token&&validId(auth.uid)&&persisted());
  const busy=computed(()=>!!state.writing||state.checking);
  const hasMore=computed(()=>state.loaded&&!state.invalidPagination&&state.rows.length<state.total);
  function scope() {
    const epoch=generation,filter=state.filter,sort=state.sort;
    const r=createCouponCenterRequests(()=>current()&&epoch===generation&&state.filter===filter&&state.sort===sort);
    requests.add(r);return r;
  }
  function finish(r:CouponCenterRequests){requests.delete(r);r.abort();}
  function clearView() {
    generation++;for(const r of requests)r.abort();requests.clear();
    Object.assign(state,{rows:[],page:0,total:0,loaded:false,loading:false,error:'',invalidPagination:false,expanded:[],
      writing:0,checking:false,pending:null,journalBlocked:false,notice:'',actionError:'',confirmed:0});
  }
  function restore() {
    state.pending=null;if(state.journalBlocked)state.actionError='';state.journalBlocked=false;
    if(!loggedIn.value)return;
    try {
      state.pending=journal(auth.uid);
      if(ordinaryCouponJournalPresent(productCouponClaimKey(auth.uid))) {
        state.journalBlocked=true;state.actionError='商品优惠券有未核对的原领取，请先回商品页核对';
      }
    } catch(error){state.journalBlocked=true;state.actionError=message(error,'原领取恢复资料暂不可读取');}
  }
  async function load(append=false) {
    if(!current()||state.loading||busy.value||append&&!hasMore.value)return;
    restore();
    const page=append?state.page+1:1;
    if(!append)Object.assign(state,{rows:[],page:0,total:0,loaded:false,expanded:[],invalidPagination:false});
    state.loading=true;state.error='';
    const r=scope();
    try{
      const next=await r.list(state.filter,state.sort,page);if(!r.active())return;
      if(append&&(next.total!==state.total||next.items.some(row=>state.rows.some(prior=>prior.id===row.id)))){
        state.invalidPagination=true;throw Error('优惠券目录已变化，请刷新后查看完整目录');
      }
      state.rows=append?[...state.rows,...next.items]:next.items;state.total=next.total;state.page=page;state.loaded=true;
    }catch(error){if(r.active())state.error=message(error,'优惠券读取失败，请重试');}
    finally{if(r.active())state.loading=false;finish(r);}
  }
  function refresh(){if(!current()||busy.value)return;clearView();void load();}
  function retry(){if(state.invalidPagination)refresh();else void load(state.page>0);}
  function select(filter:CenterFilter){
    if(!current()||busy.value||!CENTER_FILTERS.some(value=>value.id===filter)||filter===state.filter)return;
    clearView();state.filter=filter;void load();
  }
  function changeSort(kind:'default'|'latest'|'value'){
    if(!current()||busy.value)return;
    const next:CenterSort=kind==='default'?'default':state.sort===kind+'-asc'?`${kind}-desc`:state.sort===kind+'-desc'?'default':`${kind}-asc`;
    if(next===state.sort)return;clearView();state.sort=next;void load();
  }
  function toggleRule(id:number){
    if(!current()||!state.rows.some(row=>row.id===id&&row.hasRule))return;
    state.expanded=state.expanded.includes(id)?state.expanded.filter(value=>value!==id):[...state.expanded,id];
  }
  function received(item:CenterItem){return item.receivedCount>0||state.confirmed===item.id;}
  function canClaim(item:CenterItem) {
    if(!current()||!loggedIn.value||busy.value||state.loading||state.error||state.pending||state.journalBlocked||!item.claimable||received(item))return false;
    try{return journal(auth.uid)===null&&!ordinaryCouponJournalPresent(productCouponClaimKey(auth.uid));}catch{return false;}
  }
  function confirmed(row:CenterJournal){
    state.confirmed=row.couponId;state.notice='当前账号已领取该优惠券，可到我的优惠券核对';state.actionError='';
    try{remove(row);state.pending=null;}catch(error){state.actionError=message(error,'已确认领取，本机记录未清理');}
  }
  async function claim(id:number){
    const item=state.rows.find(row=>row.id===id);if(!item||!canClaim(item))return;
    const r=scope(),uid=r.owner.uid;state.writing=id;state.confirmed=0;state.notice='';state.actionError='';
    try{
      await exclusiveCouponGrant(uid,async()=>{
        if(!r.active())return;
        if(journal(uid)||ordinaryCouponJournalPresent(productCouponClaimKey(uid)))throw Error('请先核对原领取结果');
        const row:CenterJournal={version:1,uid,couponId:id,title:item.title,attempt:`${Date.now()}:${++serial}`};
        save(row);state.pending=row;
        try{
          await r.claim(id);if(!r.active()||!sameJournal(row))return;
          confirmed(row);state.writing=0;await load();
        }catch(error){
          if(!r.active())return;
          if(error instanceof RequestError&&error.status===400&&error.httpStatus!==undefined&&error.httpStatus>=200&&error.httpStatus<300){
            try{remove(row);state.pending=null;}catch{/* Original evidence remains a blocker. */}
            state.actionError=message(error,'优惠券领取未成功');
          }else state.actionError='领取结果尚未确认，请核对原领取状态；不要重复提交';
        }
      });
    }catch(error){if(r.active()){restore();state.actionError=message(error,'领取暂不可操作，请先核对原领取');}}
    finally{if(r.active())state.writing=0;finish(r);}
  }
  async function check(){
    if(!current()||!loggedIn.value||busy.value||state.loading)return;
    restore();const row=state.pending;if(!row)return;
    const r=scope();state.checking=true;state.notice='';state.actionError='';state.confirmed=0;
    try {
      const value=await r.receipt(row.couponId);if(!r.active()||!sameJournal(row))return;
      if(value.receivedCount>0){confirmed(row);state.checking=false;await load();}
      else state.notice='暂未查到原领取记录，原请求仍可能处理中；不会重复提交';
    }catch(error){if(r.active())state.actionError=message(error,'领取状态暂不可核对，请重试');}
    finally{if(r.active())state.checking=false;finish(r);}
  }
  function login(){if(current()&&!loggedIn.value&&!busy.value)uni.navigateTo({url:'/pages/auth/login'});}
  function wallet(){if(current()&&loggedIn.value&&!busy.value)uni.navigateTo({url:'/pages/user/coupon'});}
  function membership(){if(current()&&loggedIn.value&&!busy.value)uni.navigateTo({url:'/pages/user/vipOpen'});}
  watch(()=>[auth.uid,auth.token,auth.sessionVersion],()=>{clearView();void Promise.resolve().then(()=>{if(current())void load();});},{flush:'sync'});
  function storageChanged(){
    if(disposed||!visible)return;
    let token='',uid=0;try{token=String(uni.getStorageSync('uni_token')||'');uid=Number(uni.getStorageSync('uni_uid'))||0;}catch{clearView();return;}
    if(token!==auth.token||uid!==auth.uid){clearView();auth.$patch({token,uid,sessionVersion:auth.sessionVersion+1});}
    else if(!busy.value){restore();}
  }
  function visibility(){browserVisible=document.visibilityState!=='hidden';clearView();if(current())void load();}
  // #ifdef H5
  if(typeof window!=='undefined'){window.addEventListener('focus',storageChanged);window.addEventListener('storage',storageChanged);}
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',visibility);
  // #endif
  onShow(()=>{visible=true;clearView();void load();});
  onHide(()=>{visible=false;clearView();});
  onReachBottom(()=>{if(!state.error)void load(true);});
  onUnload(()=>{visible=false;disposed=true;clearView();});
  onScopeDispose(()=>{
    visible=false;disposed=true;clearView();
    // #ifdef H5
    if(typeof window!=='undefined'){window.removeEventListener('focus',storageChanged);window.removeEventListener('storage',storageChanged);}
    if(typeof document!=='undefined')document.removeEventListener('visibilitychange',visibility);
    // #endif
  });
  return {state,loggedIn,busy,hasMore,load,refresh,retry,select,changeSort,toggleRule,received,canClaim,claim,check,login,wallet,membership};
}
