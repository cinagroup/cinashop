import request, { getData } from "@/utils/request";
import { createAdminSessionScope } from "@/utils/adminSessionScope";
import { getAdminSession } from "@/utils/auth";

interface NewBatch { title: string; total_num: number; use_day: number; status: number; sort: number; remark: string }
interface Receipt { id: number; issued_count: number; expires_at: number; ticket: string }
interface Sheet { filekey: string[]; filename: string; export: {card_number: string; card_password: string}[] }

export function canExportNewBatch() {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get("preview") === "1") return false;
  const session = getAdminSession();
  return !!session && !session.userInfo.division_id && (session.userInfo.level === 0 ||
    ["paid_membership.manage", "membership_card.export"].every(key => session.uniqueAuth.includes(key)));
}

/** The ticket is scoped to this creation and is never written to browser storage. */
export async function downloadNewBatch(batch: NewBatch, scope: ReturnType<typeof createAdminSessionScope>) {
  const { signal } = scope;
  if (!scope.isCurrent() || !canExportNewBatch()) throw Error("当前登录身份不能导出会员卡");
  const { title, total_num, use_day, status, sort, remark } = batch;
  const data = { title, total_num, use_day, status, sort, remark, delivery: "export", request_id: crypto.randomUUID() };
  const result = await getData<Receipt>(request.post("/user/member_batch/save/0", data, { signal }));
  if (!scope.isCurrent() || !Number.isSafeInteger(result?.id) || result.id <= 0 || result.id > 2147483647 ||
    result.issued_count !== total_num || typeof result.ticket !== "string" || result.ticket.length > 180 ||
    !result.ticket.startsWith(data.request_id + ".") || !/^[a-f0-9.-]+$/.test(result.ticket))
    throw Error("无法确认制卡结果，请核对批次");
  const id = result.id;
  const headers = { "X-Member-Card-Ticket": result.ticket, "X-Admin-Confirmed": "export-member-card:" + id };
  const sheet = await getData<Sheet>(request.get(`/export/memberCard/${id}`, { signal, headers }));
  if (!scope.isCurrent() || sheet?.filename !== "会员卡_" + id ||
    JSON.stringify(sheet.filekey) !== '["card_number","card_password"]' ||
    !Array.isArray(sheet.export) || sheet.export.length !== total_num) throw Error("卡密清单无效");
  const prefix = "MC" + id.toString(36).toUpperCase().padStart(8,"0");
  const rows = sheet.export.map((row, index) => {
    if (typeof row?.card_number !== "string" || !/^MC[A-Z0-9]{18}$/.test(row.card_number)
      || !row.card_number.startsWith(prefix + (index + 1).toString(36).toUpperCase().padStart(6, "0"))
      || typeof row.card_password !== "string" || !/^[A-HJ-NP-Z2-9]{12}$/.test(row.card_password))
      throw Error("卡密内容无效");
    return row.card_number + "," + row.card_password;
  });
  const url = URL.createObjectURL(new Blob(["\ufeffcard_number,card_password\r\n",rows.join("\r\n")], {type:"text/csv;charset=utf-8"}));
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = sheet.filename + ".csv";
    link.click();
  } finally { URL.revokeObjectURL(url); }
}
