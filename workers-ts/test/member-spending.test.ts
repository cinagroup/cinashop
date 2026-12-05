import { readFileSync } from 'node:fs';
import { describe,expect,it } from 'vitest';
import { memberSpendingRecord,parseMemberSpendingQuery } from '@/services/user/MemberSpendingReadService';
import { ValidateException } from '@/utils/errors';

const parse=(query:string)=>parseMemberSpendingQuery(new URLSearchParams(query));
const start=1704038400,stop=1704124799;
describe('explicit member external spending read',()=>{
  it('requires exactly four singular canonical query fields and bounded page size',()=>{
    expect(parse('page=1&limit=5&start=0&stop=0')).toEqual({page:1,limit:5,start:0,stop:0});
    expect(parse('stop=0&start=0&limit=20&page=1000')).toEqual({page:1000,limit:20,start:0,stop:0});
    for(const bad of [
      '', 'page=1&limit=15','page=1&limit=5&start=0&stop=0&uid=5',
      'page=1&limit=5&start=0&stop=0&owner_uid=5','page=1&limit=5&start=0&stop=0&type=9',
      'page=1&limit=5&start=0&stop=0&period=all','page=1&page=2&limit=5&start=0&stop=0',
      'page=1&limit=5&limit=5&start=0&stop=0','page=1&limit=5&start=0&start=0&stop=0',
      'page=1&limit=5&start=0&stop=0&stop=0','page=0&limit=5&start=0&stop=0',
      'page=1001&limit=5&start=0&stop=0','page=01&limit=5&start=0&stop=0',
      'page=1e2&limit=5&start=0&stop=0','page=1&limit=0&start=0&stop=0',
      'page=1&limit=21&start=0&stop=0','page=1&limit=05&start=0&stop=0','page=1&limit=5%0A&start=0&stop=0',
      'page%5B%5D=1&limit=5&start=0&stop=0','PAGE=1&limit=5&start=0&stop=0',
    ])expect(()=>parse(bad),bad).toThrow(ValidateException);
  });
  it('accepts only all or paired, ordered inclusive Shanghai whole-day boundaries',()=>{
    expect(parse('page=1&limit=15&start='+start+'&stop='+stop)).toEqual({page:1,limit:15,start,stop});
    expect(parse('page=1&limit=15&start='+String(start-6*86400)+'&stop='+stop).start).toBe(start-6*86400);
    expect(parse('page=1&limit=15&start=57600&stop=143999')).toMatchObject({start:57600,stop:143999});
    for(const [a,b] of [
      [0,stop],[start,0],[start+1,stop],[start,stop+1],[start-1,stop],[start,stop-1],
      [stop+1,start+86400-1],[1,2147483647],[-1,stop],[start,2147483648],[start,start],
      ['00',0],['+'+start,stop],[' '+start,stop],[start,stop+'%0A'],
    ])expect(()=>parse('page=1&limit=15&start='+a+'&stop='+b)).toThrow(ValidateException);
  });
  it('projects only real two-category rows, exact decimals including genuine zero and Shanghai dates',()=>{
    const row={id:11,tradingType:1,price:'0.10',addTime:start};
    expect(memberSpendingRecord(row)).toEqual({id:11,type:1,price:'0.10',day:'2024-01-01',add_time:'2024/01/01 00:00',title:'商城购物',type_name:'商城购物'});
    expect(memberSpendingRecord({...row,tradingType:7,price:'10.01',addTime:stop})).toEqual({
      id:11,type:7,price:'10.01',day:'2024-01-01',add_time:'2024/01/01 23:59',title:'购买会员',type_name:'购买会员'});
    expect(memberSpendingRecord({...row,price:'0.00',addTime:0})).toMatchObject({price:'0.00',day:'',add_time:''});
    expect(memberSpendingRecord({...row,price:'9999999999.99',addTime:stop+1})).toMatchObject({day:'2024-01-02',add_time:'2024/01/02 00:00',price:'9999999999.99'});
    for(const price of ['-0.00','-1.25','0.1','01.00','1.000','1e3','10000000000.00','0.00\n',' 1.00',''])expect(()=>memberSpendingRecord({...row,price})).toThrow(ValidateException);
    for(const tradingType of [0,2,3,4,5,6,8,9])expect(()=>memberSpendingRecord({...row,tradingType})).toThrow(ValidateException);
    for(const addTime of [-1,1.5,2147483648])expect(()=>memberSpendingRecord({...row,addTime})).toThrow(ValidateException);
    for(const id of [0,-1,1.5,2147483648])expect(()=>memberSpendingRecord({...row,id})).toThrow(ValidateException);
  });
  it('registers only an additive readOnly route, preserving the old type-9 handler and explicit projection',()=>{
    const routes=readFileSync('src/routes/v2/index.ts','utf8');
    expect(routes).toContain('v2Routes.get("/user/money_list/:type", authMiddleware({ force: true }), V2UserCompatibilityController.moneyList);');
    expect(routes).toContain('v2Routes.get("/user/spending_records", MemberSpendingController.privateMemberSpendingResponse, authMiddleware({ force: true, readOnly: true }), MemberSpendingController.read);');
    const legacy=readFileSync('src/controllers/api/v1/V2UserCompatibilityController.ts','utf8');
    expect(legacy).toContain('new CapitalFlowService(c.get("container")).listForUser(');
    const controller=readFileSync('src/controllers/api/v1/MemberSpendingController.ts','utf8');
    expect(controller).toContain('authMiddleware({ force: true, readOnly: true })');
    expect(controller).toContain('socketAuthVersion');expect(controller).toContain('socketTokenExp');
    const service=readFileSync('src/services/user/MemberSpendingReadService.ts','utf8');
    expect(service).toContain('REPEATABLE READ, READ ONLY');
    expect(service).toContain('eq(capitalFlow.uid, this.actor.uid)');
    expect(service).toContain('inArray(capitalFlow.tradingType, [1, 7])');
    expect(service).toContain('id: capitalFlow.id, tradingType: capitalFlow.tradingType, price: capitalFlow.price, addTime: capitalFlow.addTime');
    expect(service).not.toContain('.select()');
    expect(service.match(/await this.authorize\(\)/g)).toHaveLength(2);
    expect(service.match(/await actorInDatabase\(/g)).toHaveLength(2);
  });
});
