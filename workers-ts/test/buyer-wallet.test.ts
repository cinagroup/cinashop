import { readFileSync } from 'node:fs';
import { describe,expect,it } from 'vitest';
import { assertWalletOverviewQuery,parseWalletHistoryQuery,walletBalance,walletTotal,walletMagnitude,walletCapabilities,walletHistoryRecord } from '@/services/user/BuyerWalletReadService';
import { ValidateException } from '@/utils/errors';

const parse=(query:string)=>parseWalletHistoryQuery(new URLSearchParams(query));
const stamp=1706716800;
describe('signed buyer wallet overview and history read',()=>{
  it('requires token scope without overview inputs and exact singular history type/page/limit',()=>{
    expect(()=>assertWalletOverviewQuery(new URLSearchParams())).not.toThrow();
    for(const query of ['uid=1','page=1','type=0','owner_uid=7','limit=15'])expect(()=>assertWalletOverviewQuery(new URLSearchParams(query))).toThrow(ValidateException);
    expect(parse('type=0&page=1&limit=15')).toEqual({type:0,page:1,limit:15});
    expect(parse('limit=15&type=1&page=1000')).toEqual({type:1,page:1000,limit:15});
    expect(parse('page=2&type=2&limit=15')).toEqual({type:2,page:2,limit:15});
    for(const query of ['', 'type=0&page=1','type=0&page=1&limit=15&uid=1',
      'type=0&page=1&limit=15&owner_uid=1','type=0&type=1&page=1&limit=15','type=0&page=1&page=2&limit=15',
      'type=0&page=1&limit=15&limit=15','type=3&page=1&limit=15','type=01&page=1&limit=15',
      'type=+1&page=1&limit=15','type=1%0A&page=1&limit=15','type=1&page=0&limit=15',
      'type=1&page=01&limit=15','type=1&page=1001&limit=15','type=1&page=1e2&limit=15',
      'type=1&page=1%0A&limit=15','type=1&page=1&limit=5','type=1&page=1&limit=20',
      'type=1&page=1&limit=015','type=1&page=1&limit=15%0A','type%5B%5D=1&page=1&limit=15'])
      expect(()=>parse(query),query).toThrow(ValidateException);
  });
  it('returns exact signed balance/aggregate cents and nonnegative directional amount only',()=>{
    for(const value of ['0.00','-0.01','-9999999999.99','9999999999.99'])expect(walletBalance(value)).toBe(value);
    for(const value of ['0.00','-0.01','-999999999999.99','999999999999.99'])expect(walletTotal(value)).toBe(value);
    for(const value of ['0.00','0.10','9999999999.99'])expect(walletMagnitude(value)).toBe(value);
    for(const value of [undefined,null,0,1.23,'','-0.00','01.00','0.0','1.001','1e3','+1.00','0.00\n',' 1.00']){
      expect(()=>walletBalance(value)).toThrow(ValidateException);expect(()=>walletTotal(value)).toThrow(ValidateException);expect(()=>walletMagnitude(value)).toThrow(ValidateException);
    }
    expect(()=>walletMagnitude('-0.01')).toThrow(ValidateException);
    expect(()=>walletBalance('10000000000.00')).toThrow(ValidateException);
    expect(()=>walletTotal('1000000000000.00')).toThrow(ValidateException);
  });
  it('uses only enabled authoritative balance and recharge config values',()=>{
    const cfg=(value:string,exists=true)=>({value,exists});
    expect(walletCapabilities(cfg('1'),cfg('"1"'))).toEqual({balance_enabled:true,recharge_enabled:true});
    expect(walletCapabilities(cfg('"true"'),cfg(' true '))).toEqual({balance_enabled:true,recharge_enabled:true});
    for(const value of ['','0','false','2','1tail','[]','garbage']){
      expect(walletCapabilities(cfg(value),cfg('1'))).toEqual({balance_enabled:false,recharge_enabled:false});
      expect(walletCapabilities(cfg('1'),cfg(value))).toEqual({balance_enabled:true,recharge_enabled:false});
    }
    expect(walletCapabilities(undefined,cfg('1'))).toEqual({balance_enabled:false,recharge_enabled:false});
    expect(walletCapabilities(cfg('1'),cfg('1',false))).toEqual({balance_enabled:true,recharge_enabled:false});
  });
  it('projects exact month/day/time, nonposted status and direction without private columns',()=>{
    const row={id:19,pm:0,title:'  钱包消费\u0000 ',number:'0.10',status:1,addTime:stamp};
    expect(walletHistoryRecord(row,1)).toEqual({id:19,pm:0,title:'钱包消费',number:'0.10',month:'2024-02',day:'2024-02-01',add_time:'2024/02/01 00:00',posted:true});
    expect(walletHistoryRecord({...row,pm:1,status:0,addTime:stamp-1},2)).toMatchObject({pm:1,posted:false,month:'2024-01',day:'2024-01-31',add_time:'2024/01/31 23:59'});
    expect(walletHistoryRecord({...row,number:'0.00',status:-1,addTime:0,title:''},0)).toMatchObject({number:'0.00',posted:false,month:'',day:'',add_time:'',title:''});
    expect(walletHistoryRecord({...row,title:'a'.repeat(59)+' '+('b'.repeat(10))},0).title.length).toBe(64);
    expect(()=>walletHistoryRecord(row,2)).toThrow(ValidateException);
    for(const addTime of [-1,1.2,2147483648])expect(()=>walletHistoryRecord({...row,addTime},0)).toThrow(ValidateException);
    for(const pm of [-1,2,3])expect(()=>walletHistoryRecord({...row,pm},0)).toThrow(ValidateException);
    expect(()=>walletHistoryRecord({...row,number:'-0.10'},0)).toThrow(ValidateException);
    expect(()=>walletHistoryRecord({...row,id:0},0)).toThrow(ValidateException);
  });
  it('mounts only the additive private readOnly routes and stable scoped snapshot without legacy mutation',()=>{
    const routes=readFileSync('src/routes/v2/index.ts','utf8');
    expect(routes).toContain('v2Routes.get("/user/money_list/:type", authMiddleware({ force: true }), V2UserCompatibilityController.moneyList);');
    expect(routes).toContain('v2Routes.get("/user/wallet_overview", BuyerWalletReadController.privateBuyerWalletResponse, authMiddleware({ force: true, readOnly: true }), BuyerWalletReadController.overview);');
    expect(routes).toContain('v2Routes.get("/user/wallet_history", BuyerWalletReadController.privateBuyerWalletResponse, authMiddleware({ force: true, readOnly: true }), BuyerWalletReadController.history);');
    const s=readFileSync('src/services/user/BuyerWalletReadService.ts','utf8');
    expect(s).toContain('REPEATABLE READ, READ ONLY');
    expect(s).toContain('["system_add", "recharge", "extract", "lottery_add", "newcomer_add", "level_add"]');
    expect(s).toContain('eq(userMoney.uid, this.actor.uid)');
    expect(s).toContain('inArray(userMoney.type, CREDIT_TYPES)');
    expect(s).toContain('getValuesWithPresence(["balance_func_status", "recharge_switch"])');
    expect(s.match(/await this.authorize\(\)/g)).toHaveLength(2);
    expect(s.match(/await actorInDatabase\(/g)).toHaveLength(2);
    expect(s).not.toContain('storeOrder');expect(s).not.toContain('userRecharge');
    expect(s).not.toContain('.select()');expect(s).not.toContain('userMoney.mark');expect(s).not.toContain('userMoney.linkId');
  });
});
