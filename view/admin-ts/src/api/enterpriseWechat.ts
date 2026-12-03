import { noteEnterpriseWechatPreviewCache } from "./welcomeRouterBridge";
import request, { getData } from "@/utils/request";
import { parseWorkGroupTemplateTarget, parseWorkGroupTemplateTime } from "../../../common/workGroupTemplateHistoryTime";

export interface EnterpriseWechatSummary {
  members: number;
  active_members: number;
  clients: number;
  groups: number;
  channels: number;
  templates: number;
  moments: number;
  pending_delivery_results: number;
  catalog_authority: "postgresql_imported_history";
  remote_write_authority: "not_migrated_requires_idempotent_outbox";
  pii_display: "masked";
}

export interface EnterpriseWechatPage<T extends Record<string, unknown>> {
  list: T[];
  count: number;
  catalog_authority: "postgresql_imported_history";
  remote_write_authority: "not_migrated_requires_idempotent_outbox";
  pii_display: "masked";
}

export type EnterpriseWechatRow = Record<string, string | number | boolean | null>;

export interface EnterpriseWechatMomentDetail {
  id: number;
  name: string;
  create_time: number;
  update_time: number;
  info: {
    userCount: number;
    sendUserCount: number;
    unSendUserCount: number;
    externalUserCount: number;
  };
  catalog_authority: "postgresql_imported_history";
  remote_write_authority: "not_migrated_requires_idempotent_outbox";
  pii_display: "masked";
}

export interface EnterpriseWechatChannelCategory {
  id: number;
  name: string;
  sort: number;
}

export type ContactActionStatus =
  | "PENDING" | "ENQUEUING" | "ENQUEUED" | "PROCESSING" | "RETRYABLE"
  | "SUCCEEDED" | "SKIPPED" | "EXPIRED" | "UNKNOWN" | "DEAD" | "CLOSED";

export type ContactActionType = "WELCOME_SEND" | "AUTO_TAG" | "CLIENT_UID_LINK";

export interface ContactActionRow {
  id: number;
  action_type: ContactActionType;
  status: ContactActionStatus;
  attempt_count: number;
  dispatch_count: number;
  deadline_time: number;
  last_error_code: string;
  provider_code: number | null;
  processed_time: number;
  update_time: number;
}

export interface ContactActionPage {
  list: ContactActionRow[];
  count: number;
  pii_display: "none";
  queue_payload: "references_only";
  remote_write_authority: "verified" | "disabled";
}

export interface ContactActionDecision {
  request_key: string;
  operation: "CONFIRM_SUCCEEDED" | "RETRY_WITH_RISK" | "CLOSE";
  reason: string;
  risk_accepted?: boolean;
  provider_reference?: string;
}

const previewMode =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "1";

// Bind the real module cache observation; a caller's live-mode flag is not
// evidence that this module was loaded outside synthetic preview mode.
noteEnterpriseWechatPreviewCache(previewMode, window);
export function isEnterpriseWechatPreview(): boolean {
  return previewMode || (import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "1");
}

const meta = {
  catalog_authority: "postgresql_imported_history" as const,
  remote_write_authority: "not_migrated_requires_idempotent_outbox" as const,
  pii_display: "masked" as const,
};

const preview: Record<string, EnterpriseWechatRow[]> = {
  member: [
    { id: 18, name: "陈晓林", position: "客户运营", userid: "zhang***007", mobile: "138****5268", status: 1, enable: 1, main_department: 4, update_time: 1786254200 },
    { id: 21, name: "林嘉怡", position: "渠道负责人", userid: "linj***021", mobile: "139****1836", status: 1, enable: 1, main_department: 2, update_time: 1786248800 },
    { id: 27, name: "周远", position: "售后顾问", userid: "zhou***027", mobile: "136****7904", status: 4, enable: 0, main_department: 6, update_time: 1786102100 },
  ],
  client: [
    { id: 9021, name: "苏女士", external_userid: "wm8A***2Wd", corp_name: "零售客户", position: "", remark: "七月会员活动", uid: 3812, gender: 2, update_time: 1786252100 },
    { id: 9017, name: "Nova 采购", external_userid: "wm9F***7Ke", corp_name: "Nova Studio", position: "采购经理", remark: "企业礼品", uid: 0, gender: 0, update_time: 1786245100 },
  ],
  group: [
    { id: 311, name: "CinaShop 新品体验群", chat_id: "wr2E***1Ks", owner: "linj***021", member_num: 186, retreat_group_num: 12, status: 0, update_time: 1786253200 },
    { id: 307, name: "八月会员福利群", chat_id: "wr8C***7Qp", owner: "zhan***007", member_num: 93, retreat_group_num: 4, status: 0, update_time: 1786231100 },
  ],
  channel: [
    { id: 61, name: "官网售前咨询", type: 0, cate_id: 1, assigned_member_count: 4, client_num: 1238, status: 1, skip_verify: 1, welcome_type: 0, create_time: 1785800000 },
    { id: 64, name: "线下展会 A 区", type: 1, cate_id: 2, assigned_member_count: 6, client_num: 327, status: 1, skip_verify: 0, welcome_type: 1, create_time: 1786010000 },
  ],
  template: [
    { id: 77, name: "新品预售提醒", type: 0, assigned_member_count: 12, client_type: 1, template_type: 1, send_time: 1786302000, send_type: 0, content_preview: "新品预售将在今晚 20:00 开启…", has_failure_detail: false, create_time: 1786200000, update_time: 1786302000 },
    { id: 75, name: "会员积分月报", type: 1, assigned_member_count: 8, client_type: 0, template_type: 0, send_time: 1786160000, send_type: 1, content_preview: "本月积分与专属权益已更新。", has_failure_detail: true, create_time: 1786159000, update_time: 1786160000 },
  ],
  moment: [
    { id: 42, name: "秋季新品朋友圈", type: 1, assigned_member_count: 9, user_count: 0, unuser_count: 0, client_type: 1, send_type: 1, send_time: 1786312800, remote_job_state: "recorded", remote_moment_state: "not_recorded", has_invalid_recipients: false, create_time: 1786210000 },
    { id: 39, name: "七夕会员礼遇", type: 0, assigned_member_count: 0, user_count: 7, unuser_count: 2, client_type: 0, send_type: 1, send_time: 1786068000, remote_job_state: "recorded", remote_moment_state: "recorded", has_invalid_recipients: true, create_time: 1786000000 },
  ],
  welcome: [
    { id: 15, type: 0, content_preview: "你好，欢迎添加 CinaShop 客户顾问。回复 1 获取新品目录。", attachment_count: 1, sort: 20, create_time: 1785900000, update_time: 1786200000 },
    { id: 18, type: 1, content_preview: "感谢关注企业采购服务，我会在工作时间尽快回复。", attachment_count: 0, sort: 10, create_time: 1786010000, update_time: 1786010000 },
  ],
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function previewPage(section: string, params: Record<string, unknown>): EnterpriseWechatPage<EnterpriseWechatRow> {
  const search = String(params.keyword ?? "").trim().toLowerCase();
  const status = params.status === "" || params.status === undefined ? undefined : Number(params.status);
  const templateTarget = section === "template" ? parseWorkGroupTemplateTarget(params.type) : undefined;
  const templateTime = parseWorkGroupTemplateTime(section === "template" ? params.time : undefined);
  const rows = (preview[section] ?? []).filter((row) => {
    const searchable = Object.values(row).join(" ").toLowerCase();
    const matchesStatus = status === undefined || Number(row.status) === status;
    const category = params.cate_id;
    const matchesCategory = section !== "channel" || Boolean(search) || category === undefined
      || category === "" || Number(row.cate_id) === Number(category);
    const updateTime = Number(row.update_time);
    const matchesTemplateFilters = section !== "template"
      || ((templateTarget === undefined || Number(row.type) === templateTarget)
        && (params.client_type === undefined || params.client_type === "" || Number(row.client_type) === Number(params.client_type))
        && (templateTime.start === undefined || updateTime >= templateTime.start)
        && (templateTime.end === undefined || (templateTime.endExclusive
          ? updateTime < templateTime.end : updateTime <= templateTime.end)));
    return (!search || searchable.includes(search)) && matchesStatus && matchesCategory && matchesTemplateFilters;
  });
  return { list: clone(rows), count: rows.length, ...meta };
}

export function apiEnterpriseWechatSummary(): Promise<EnterpriseWechatSummary> {
  if (isEnterpriseWechatPreview()) {
    return Promise.resolve({
      members: 27, active_members: 23, clients: 9021, groups: 311, channels: 64,
      templates: 77, moments: 42, pending_delivery_results: 18, ...meta,
    });
  }
  return getData(request.get("/work/summary"));
}

export function apiEnterpriseWechatChannelCategories(): Promise<EnterpriseWechatChannelCategory[]> {
  if (isEnterpriseWechatPreview()) return Promise.resolve([
    { id: 1, name: "官网", sort: 2 }, { id: 2, name: "线下", sort: 1 },
  ]);
  return getData(request.get("/work/channel/cate"));
}

export async function apiEnterpriseWechatMomentDetail(id: number): Promise<EnterpriseWechatMomentDetail> {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw Error("朋友圈标识格式错误");
  if (isEnterpriseWechatPreview()) {
    const row = preview.moment.find(item => item.id === id);
    if (!row) throw Error("预览记录不存在");
    return { id, name: String(row.name), create_time: Number(row.create_time),
      update_time: Number(row.create_time),
      info: id === 39 ? { userCount: 9, sendUserCount: 6, unSendUserCount: 2, externalUserCount: 14 }
        : { userCount: 0, sendUserCount: 0, unSendUserCount: 0, externalUserCount: 0 }, ...meta };
  }
  return getData(request.get(`/work/moment/${id}`));
}

export function apiEnterpriseWechatCatalog(
  section: "member" | "client" | "group" | "channel" | "template" | "moment" | "welcome",
  params: Record<string, unknown> = {},
): Promise<EnterpriseWechatPage<EnterpriseWechatRow>> {
  // The inherited welcome list is global; neither a preview nor a row ID is
  // trusted enterprise ownership. Use the scoped full-detail protocol only.
  if (section === "welcome") return Promise.reject(new Error("欢迎语列表的企业归属与筛选迁移尚未完成"));
  if (isEnterpriseWechatPreview()) {
    try { return Promise.resolve(previewPage(section, params)); }
    catch (error) { return Promise.reject(error); }
  }
  const paths = {
    member: "/work/member",
    client: "/work/client",
    group: "/work/group_chat",
    channel: "/work/channel_code",
    template: "/work/group_template",
    moment: "/work/moment",
    welcome: "/work/welcome",
  } as const;
  return getData(request.get(paths[section], { params }));
}

/** The inherited global action list has no corp ownership filter. */
export function apiEnterpriseWechatContactActions(
  _params: Record<string, unknown> = {},
): Promise<ContactActionPage> {
  return Promise.reject(new Error("动作台账必须使用当前管理范围的只读接口"));
}

/** The inherited shared-token decision writer lacks an immutable session-bound
 * unknown-outcome owner. Keep this uninstalled page candidate closed until
 * that full contract is implemented; the actual W API is unchanged. */
export function apiDecideEnterpriseWechatContactAction(
  _id: number,
  _decision: ContactActionDecision,
): Promise<{ status: ContactActionStatus; replayed: boolean }> {
  return Promise.reject(new Error("动作处置的会话绑定与未决结果恢复尚未完成，当前关闭"));
}
