import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inviteDashboardIncome, inviteDashboardRule, parseInviteDashboardQuery } from '@/services/user/InviteDashboardReadService';
import { ValidateException } from '@/utils/errors';

const parse = (query:string) => parseInviteDashboardQuery(new URLSearchParams(query));
describe('strict signed invite dashboard read',()=>{
  it('accepts exactly the singular canonical tab/page/limit and bounds offset',()=>{
    expect(parse('tab=0&page=1&limit=5')).toEqual({tab:0,page:1,limit:5});
    expect(parse('limit=20&tab=1&page=1000')).toEqual({tab:1,page:1000,limit:20});
    for(const value of [
      '', 'tab=0&page=1','tab=0&page=1&limit=5&uid=42','tab=0&page=1&limit=5&type=1',
      'tab=0&tab=0&page=1&limit=5','tab=0&page=1&page=2&limit=5','tab=0&page=1&limit=5&limit=5',
      'tab=2&page=1&limit=5','tab=01&page=1&limit=5','tab=+1&page=1&limit=5','tab=1%0A&page=1&limit=5',
      'tab=0&page=0&limit=5','tab=0&page=1001&limit=5','tab=0&page=01&limit=5','tab=0&page=1e2&limit=5',
      'tab=0&page=1&limit=0','tab=0&page=1&limit=21','tab=0&page=1&limit=05','tab=0&page=1&limit=5%0A',
      'tab%5B%5D=0&page=1&limit=5','TAB=0&page=1&limit=5',
    ]) expect(()=>parse(value),value).toThrow(ValidateException);
  });
  it('never coerces exact positive-credit money to floating-point or fabricates a zero',()=>{
    for(const value of ['0.00','0.01','10.31','999999999999.99'])expect(inviteDashboardIncome(value)).toBe(value);
    for(const value of [undefined,null,0,12.30,'','0','01.00','1.0','1.000','-0.01','-0.00','1e3','1000000000000.00','1.00\n'])
      expect(()=>inviteDashboardIncome(value)).toThrow(ValidateException);
  });
  it('keeps bounded sanitized textual rules but removes image sources and active links',()=>{
    const html=inviteDashboardRule('<p onclick="bad()">邀请规则</p><ul><li>条目 &amp; 内容</li></ul><a href="https://example.invalid/other">链接文字</a><img src="/api/assets/123" alt="不加载"><script>bad()</script><iframe src="https://example.invalid"></iframe>');
    expect(html).toContain('<p>邀请规则</p>');
    expect(html).toContain('<li>条目 &amp; 内容</li>');
    expect(html).toContain('<a>链接文字</a>');
    expect(html).not.toMatch(/onclick|href=|src=|<img|<script|bad\(\)|<iframe/iu);
    expect(inviteDashboardRule(null)).toBe('');
    expect(()=>inviteDashboardRule('字'.repeat(200001))).toThrow(ValidateException);
  });
  it('mounts only the new private read with initial readOnly auth and retains both legacy routes',()=>{
    const routes=readFileSync('src/routes/v2/index.ts','utf8');
    expect(routes).toContain('v2Routes.get("/agent/agent_user_list/:type", authMiddleware({ force: true }), V2UserCompatibilityController.agentUserList);');
    expect(routes).toContain('v2Routes.get("/agent/agent_info", authMiddleware({ force: true }), V2UserCompatibilityController.agentInfo);');
    expect(routes).toContain('v2Routes.get("/agent/invite_dashboard", InviteDashboardController.privateInviteDashboardResponse, authMiddleware({ force: true, readOnly: true }), InviteDashboardController.read);');
    const controller=readFileSync('src/controllers/api/v1/InviteDashboardController.ts','utf8');
    expect(controller).toContain('authMiddleware({ force: true, readOnly: true })');
    expect(controller).toContain('socketAuthVersion');expect(controller).toContain('socketTokenExp');
    const service=readFileSync('src/services/user/InviteDashboardReadService.ts','utf8');
    expect(service).toContain('REPEATABLE READ, READ ONLY');
    expect(service).toContain('eq(userTable.spreadUid, this.actor.uid)');
    expect(service).toContain('gt(userTable.payCount, 0)');
    expect(service).toContain('gt(userBrokerage.number, "0.00")');
    expect(service.match(/await this.authorize\(\)/g)).toHaveLength(2);
    expect(service.match(/await actorInDatabase\(/g)).toHaveLength(2);
    expect(service).not.toContain('innerJoin(userTable');
  });
});
