/**
 * Pages Function: /adminapi/* → Workers API 转发
 * 保留已核验的旧入口，其余路径继续转到 /api/admin/*。
 */
const WORKERS_API = "https://cinashop-api.cinagroup.workers.dev";

// These handlers are mounted exclusively on adminapiRoutes. Match the
// reviewed method and complete path, leaving modern aliases and sockets alone.
const legacyOperations = new Set([
  "GET /supplier/order/scan_list", "GET /supplier/order/offline_scan",
  "GET /download", "HEAD /download",
  "GET /r", "HEAD /r",
  "POST /user/member_batch/save/0",
  "POST /login/secure", "POST /verify", "POST /mobile_login", "POST /reset_pwd",
  "POST /is_captcha", "GET /ajcaptcha", "GET /captcha_pro", "POST /ajcheck",
  "GET /setting/config/storage/save_type/1", "POST /setting/config/storage/config", "GET /setting/config/storage", "POST /setting/system_out/text_out_url",
  "POST /setting/city/save", "POST /setting/config/upload",
  "GET /work/channel/code", "POST /work/channel/code",
  "GET /work/group_template_chat", "POST /work/group_template_chat",
  "POST /work/group_template/sendMessage",
  "PUT /system/backup/backup", "POST /system/backup/import",
  "PUT /system/backup/optimize", "PUT /system/backup/repair",
  "DELETE /system/backup/del_file", "GET /backup/download", "GET /system/backup/file_list", "GET /system/backup", "GET /system/backup/read", "GET /system/file",
  "GET /setting/group/create", "POST /setting/group",
  "GET /notify/sms/logout", "POST /notify/sms/config", "POST /notify/sms/register", "POST /serve/login", "POST /serve/register",
  "POST /app/wechat/push",
  "POST /serve/modify", "POST /serve/update_phone",
  "GET /notify/sms/public_temp", "GET /notify/sms/price", "POST /notify/sms/pay_code",
  "GET /notify/sms/is_login", "GET /notify/sms/data", "GET /notify/sms/number", "GET /notify/sms/temp",
  "POST /serve/captcha", "POST /serve/checkCode", "POST /notify/sms/captcha",
  "POST /notify/sms/temp", "POST /serve/sms/apply", "GET /serve/sms/open", "PUT /serve/sms/sign",
  "POST /serve/opn_express", "GET /serve/open", "GET /serve/meal_list", "POST /serve/pay_meal", "GET /serve/info", "GET /serve/dump_open", "GET /serve/sms/temps", "GET /serve/sms/apply_record", "GET /serve/record", "GET /serve/export_all", "GET /serve/export_temp",
  "POST /product/copy", "POST /product/crawl", "POST /product/crawl/save", "GET /product/product/get_temp_keys",
  "GET /user/user/syncUsers", "GET /app/routine/syncSubscribe", "GET /app/wechat/syncSubscribe",
  "GET /app/routine/info", "POST /app/routine/download", "POST /system/hot_product_stock", "POST /system/replace_site_url", "GET /system/clear/recycle", "GET /system/refresh_cache/log", "GET /system/refresh_cache/cache", "GET /setting/city/clean_cache",
  "POST /product/import_erp_product", "POST /product/product/import_card/file", "GET /product/product/import_card",
]);

function legacyOperation(method: string, pathname: string) {
  if (!pathname.startsWith("/adminapi/")) return false;
  const key = method + " " + pathname.slice("/adminapi".length);
  return legacyOperations.has(key)
    || /^(?:GET|HEAD) \/agent\/promoter\/mode\/[123]$/.test(key)
    || /^POST \/order\/open\/refund\/[1-9]\d{0,9}$/.test(key)
    || /^(?:GET|HEAD) \/marketing\/point_record$/.test(key)
    || /^POST \/marketing\/point_record\/remark\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/store\/store\/login\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/supplier\/supplier\/login\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/app\/wechat\/kefu\/login\/[1-9]\d{0,9}$/.test(key)
    || /^(?:GET|HEAD) \/app\/wechat\/kefu(?:\/record\/[1-9]\d{0,9}|\/chat_list)?$/.test(key)
    || /^(?:GET|HEAD) \/work\/(?:summary|member|client|group_chat|channel_code|channel\/cate|group_template|moment(?:\/[1-9]\d{0,9})?)$/.test(key)
    || /^(?:GET|HEAD) \/work\/contact_action\/(?:scoped-list|reservation|[1-9]\d{0,9}\/decision-context)$/.test(key)
    || /^(?:GET|HEAD) \/work\/welcome\/(?:list|context|reservation|[1-9]\d{0,9})$/.test(key)
    || /^GET \/work\/group_template\/[1-9]\d{0,9}$/.test(key)
    || /^(?:GET|DELETE) \/work\/group_template_chat\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/setting\/system_out\/info\/[1-9]\d{0,9}$/.test(key)
    || /^PUT \/setting\/system_out\/set_up\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/queue\/again\/do_queue\/[1-9]\d{0,9}\/(?:7|8|9|10)$/.test(key)
    || /^GET \/queue\/stop\/wrong_queue\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/queue\/del\/wrong_queue\/[1-9]\d{0,9}\/(?:[1-9]|10)$/.test(key)
    || /^GET \/system\/timer\/del\/[1-9]\d{0,9}$/.test(key)
    || key === "POST /system/timer/save"
    || /^POST \/system\/timer\/update\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/system\/timer\/set_show\/[1-9]\d{0,9}\/[01]$/.test(key)
    || /^DELETE \/user\/user\/[1-9]\d{0,9}$/.test(key)
    || /^DELETE \/product\/product\/thorough\/[1-9]\d{0,9}$/.test(key)
    || /^POST \/order\/delivery_order\/cancel\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/order\/delivery_order\/cancelForm\/[1-9]\d{0,9}$/.test(key)
    || /^DELETE \/order\/delivery_order\/[1-9]\d{0,9}$/.test(key)
    || /^POST \/order\/shipment_cancel_order\/[1-9]\d{0,9}$/.test(key)
    || /^POST \/(?:supplier\/)?order\/pay_offline\/[1-9]\d{0,9}$/.test(key)
    || key === 'POST /live/room/add'
    || key === 'POST /live/goods/add'
    || key === 'POST /live/goods/create'
    || key === 'POST /live/room/add_goods'
    || /^DELETE \/live\/goods\/del\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/live\/goods\/(?:audit|resestAudit)\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/export\/memberCard\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/serve\/sms_config\/edit_basics$/.test(key)
    || /^POST \/serve\/sms_config\/save_basics$/.test(key)
    || /^GET \/user\/user_level\/task\/[1-9]\d{0,9}$/.test(key)
    || /^PUT \/user\/user_level\/set_task\/[1-9]\d{0,9}$/.test(key)
    || /^PUT \/user\/user_level\/set_task_show\/[1-9]\d{0,9}\/[01]$/.test(key)
    || /^PUT \/user\/user_level\/set_task_must\/[1-9]\d{0,9}\/[01]$/.test(key)
    || /^GET \/user\/user_level\/create_task$/.test(key)
    || /^POST \/user\/user_level\/save_task$/.test(key)
    || /^DELETE \/user\/user_level\/delete_task\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/finance\/extract\/[1-9]\d{0,9}\/edit$/.test(key)
    || /^PUT \/finance\/extract\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/finance\/recharge\/[1-9]\d{0,9}\/refund_edit$/.test(key)
    || /^(?:PUT|DELETE) \/finance\/recharge\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/app\/wechat\/code_reply\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/setting\/city\/add\/(?:0|[1-9]\d{0,9})$/.test(key)
    || /^GET \/setting\/city\/[1-9]\d{0,9}\/edit$/.test(key)
    || /^DELETE \/setting\/(?:city\/del|group|config\/storage)\/[1-9]\d{0,9}$/.test(key)
    || /^GET \/setting\/config\/storage\/(?:create|form)\/[234]$/.test(key)
    || /^POST \/setting\/config\/storage\/[234]$/.test(key)
    || /^PUT \/setting\/config\/storage\/synch\/[234]$/.test(key)
    || /^PUT \/setting\/config\/storage\/status\/[1-9]\d{0,9}$/.test(key)
    || /^(?:GET|POST) \/setting\/config\/storage\/domain\/[1-9]\d{0,9}$/.test(key);
}

interface Env {
  WORKERS_API?: string;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const target = (context.env.WORKERS_API ?? WORKERS_API).replace(/\/$/, "");
  const url = new URL(context.request.url);
  const legacy = legacyOperation(context.request.method, url.pathname);
  const apiPath = legacy ? url.pathname : url.pathname.replace(/^\/adminapi/, "/api/admin");
  const targetUrl = `${target}${apiPath}${url.search}`;
  const headers = new Headers(context.request.headers);
  headers.delete("host");

  if (legacy) {
    const deny = () => new Response(null, { status: 403, headers: { "Cache-Control": "private, no-store" } });
    let worker: URL;
    try { worker = new URL(target); } catch { return deny(); }
    if (url.protocol !== "https:" || worker.protocol !== "https:" || worker.username || worker.password || worker.pathname !== "/"
      || worker.search || worker.hash || worker.origin === url.origin) return deny();
    const origin = headers.get("Origin");
    const referrer = headers.get("Referer");
    if ((origin !== null && origin !== url.origin)
      || (headers.get("Sec-Fetch-Site") ?? "same-origin") !== "same-origin") return deny();
    if (referrer !== null) {
      try {
        const from = new URL(referrer);
        if (from.origin !== url.origin || from.username || from.password || from.protocol !== url.protocol) return deny();
      } catch { return deny(); }
    }
    // The Worker compares these headers with its own URL. Translate only
    // validated same-origin values and never disclose the current page query.
    if (origin !== null) headers.set("Origin", worker.origin);
    if (referrer !== null) headers.set("Referer", worker.origin + "/");
  }

  // Preserve the upstream Response itself, including its WebSocket on a 101 upgrade.
  return fetch(targetUrl, {
    method: context.request.method,
    headers,
    body: ["GET", "HEAD"].includes(context.request.method)
      ? undefined
      : context.request.body,
    redirect: "manual",
  });
};
