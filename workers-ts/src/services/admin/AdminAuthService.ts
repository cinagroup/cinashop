/**
 * 管理后台 Service (M7)
 *
 * 对应 PHP app/services/system/admin/SystemAdminServices.php (login)
 * + StoreOrderServices::homeStatics (Dashboard)
 *
 * 核心:
 *   - login: bcrypt 密码校验 → JWT token (复用 jose, type='admin')
 *   - dashboard: 今日销售额/订单/用户/访问 (4 卡片统计)
 */
import type { systemAdmin } from "@/models/schema";
import { AdminPhoneAccess } from "./AdminPhoneAccess";
import { AdminLoginSms, adminLoginSmsRequired } from "./AdminLoginSms";
import type { Container } from "@/lib/di";
import type { Env } from "@/env";
import { ValidateException } from "@/utils/errors";
import { createToken, md5 } from "@/utils/jwt";
import { setTokenBucket } from "@/utils/cache";
import bcrypt from "bcryptjs";
import { AdminPermissionService } from "@/services/admin/AdminPermissionService";

const DUMMY_BCRYPT_HASH = "$2b$12$aoFQ1UDRKVgYmPxVsvZp1eGrp07dDT0KroIStvxFZyrf1b1EIylqS";

export class AdminAuthService {
  constructor(
    private readonly container: Container,
    private readonly env: Env,
  ) {}

  /**
   * 管理员登录 (对应 PHP SystemAdminServices::verifyLogin + login)
   *
   * 与 PHP 一致:
   *   - 密码用 bcrypt (PHP password_hash → $2y$, bcryptjs 兼容)
   *   - JWT type='admin', 复用同一 APP_KEY
   *   - token bucket 存 Upstash
   */
  async login(account: string, password: string) {
    if (adminLoginSmsRequired(this.env)) throw new ValidateException("请完成短信验证");
    return this.issue(await this.checkPassword(account, password));
  }

  async secure(account: string, password: string, request: Request) {
    const sms = new AdminLoginSms(this.container, this.env, request);
    return sms.begin(await this.checkPassword(account, password));
  }

  async complete(account: string, key: string, code: string, request: Request) {
    const sms = new AdminLoginSms(this.container, this.env, request);
    return this.issue(await sms.consume(account, key, code));
  }

  async mobile(phone:string,key:string,code:string,request:Request) {
    const access=new AdminPhoneAccess(this.container,this.env,request,'login',phone,key);
    return this.issue(await access.confirm(code),true);
  }

  private async checkPassword(account: string, password: string) {
    if (!account || !password) throw new ValidateException("请输入账号和密码");

    // 平台后台与供应商后台是不同安全域。供应商账号(admin_type=4)
    // 只能从 /supplierapi 登录，不能换取平台 admin token。
    const admin = await this.container.systemAdminDao.findByAccountAndType(account, 1);
    // 不存在、禁用、删除和密码错误统一执行同成本 bcrypt 并返回相同错误，
    // 避免通过响应内容或显著时间差枚举管理员账号。
    const hash = (admin?.pwd ?? DUMMY_BCRYPT_HASH).replace(/^\$2[by]\$/, "$2a$");
    const valid = bcrypt.compareSync(password, hash);
    if (!admin || !admin.status || admin.isDel || !valid) {
      throw new ValidateException("账号或密码错误");
    }

    return admin;
  }

  private async issue(admin: typeof systemAdmin.$inferSelect, loginRecorded = false) {
    // JWT (type='admin')
    const { token, exp } = await createToken(admin.id, "admin", md5(admin.pwd), this.env.APP_KEY);
    await setTokenBucket(
      md5(token),
      { uid: admin.id, type: "admin", token, exp: exp - Math.floor(Date.now() / 1000) + 60 },
      this.env,
    );

    // 更新登录信息
    if (!loginRecorded) await this.container.systemAdminDao.update(admin.id, {
      lastTime: Math.floor(Date.now() / 1000),
      loginCount: admin.loginCount + 1,
    });

    const permissionService = new AdminPermissionService(this.container);
    const permissionKeys = await permissionService.resolveAdminPermissionKeys({
      level: admin.level,
      roles: admin.roles,
    });

    // 返回格式与 CRMEB 前端完全一致:
    //   token, expires_time, user_info, unique_auth, menus, logo, logo_square
    return {
      token,
      expires_time: exp,
      user_info: {
        id: admin.id,
        account: admin.account,
        head_pic: admin.headPic,
        real_name: admin.realName,
        level: admin.level,
        roles: admin.roles,
        is_money_level: 0,
        division_id: admin.divisionId,
      },
      unique_auth: [...permissionKeys],
      menus: permissionService.buildMenus(permissionKeys),
      logo: "",
      logo_square: "",
      version: "CRMEB-PRO-TS v0.1.0",
    };
  }

}
