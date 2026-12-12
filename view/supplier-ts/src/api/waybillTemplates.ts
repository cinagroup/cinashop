import type { ExpressCompany } from "@/types";
import { positiveId } from "@/utils/orderView";
import { apiRequest } from "./http";
import { previewMode } from "./supplier";

export interface WaybillTemplate {
  title: string;
  temp_id: string;
}

const carrierCode = /^[A-Za-z0-9_-]{1,50}$/;

export function findWaybillCarrier(companies: ExpressCompany[], id: number) {
  if (!Array.isArray(companies) || !positiveId(id)) return;
  const matches = companies.filter(company => company?.id === id);
  if (matches.length !== 1) return;
  const { code, name } = matches[0];
  if (typeof name !== "string" || !name.trim() || typeof code !== "string" || !carrierCode.test(code)) return;
  if (companies.some(company => company !== matches[0] && company?.code === code)) return;
  return code;
}

function invalid(): never { throw new Error("面单模板目录不可用"); }

function visible(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max * 2
    && value === value.trim() && !/[\p{Cc}\p{Cs}]/u.test(value) && [...value].length <= max;
}

export async function getWaybillTemplates(code: string, signal: AbortSignal): Promise<WaybillTemplate[]> {
  if (previewMode || !carrierCode.test(code)) return invalid();
  const result = await apiRequest<unknown>({ method: "GET", url: "/order/express/temp", params: { com: code }, signal });
  if (!result || typeof result !== "object" || Object.keys(result).length !== 1 || !("data" in result)
    || !Array.isArray(result.data) || result.data.length > 100) return invalid();

  const ids = new Set<string>();
  return result.data.map((row: unknown) => {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 3) return invalid();
    const { title, temp_id, pic } = row as Record<string, unknown>;
    if (!visible(title, 128) || !visible(temp_id, 255) || ids.has(temp_id)
      || (pic !== "" && (!visible(pic, 512) || !/^https:\/\//i.test(pic)))) return invalid();
    ids.add(temp_id);
    // Never forward provider image URLs to the renderer.
    return { title, temp_id };
  });
}
