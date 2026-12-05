import { and, desc, eq, sql } from "drizzle-orm";
import type { Env } from "@/env";
import { withTx, type Container } from "@/lib/di";
import { storeProduct } from "@/models/schema";
import { integralDetailMoney, integralDetailText } from "@/services/activity/IntegralProductDetailData";
import { publicProductPictures, renderProductPictures } from "@/services/activity/ProductAssetPolicy";
import { themeDeadlines } from "@/services/content/ThemeReadService";
import { ValidateException } from "@/utils/errors";
import { classifyProductMediaReference } from "../../../../view/common/productMediaReference";
import { publicOrdinaryProductIdentitySql } from "./OrdinaryProductReadData";
import { RecommendationNavigationService, type RecommendationTarget } from "./RecommendationNavigationService";

const MAX_ID = 2_147_483_647;
const LIMIT = 10;
const publicQueryKeys = new Set(["v", "version", "t", "_", "w", "h", "width", "height", "q", "quality", "format", "size", "cache"]);

export function walletRecommendationsPage(query: URLSearchParams): { page: number; limit: 10 } {
  const page = query.get("page");
  if ([...query.keys()].length !== 2 || query.getAll("page").length !== 1 || query.getAll("limit").length !== 1
    || !page || !/^[1-9][0-9]{0,3}$/u.test(page) || String(Number(page)) !== page || Number(page) > 1000 || query.get("limit") !== "10") {
    throw new ValidateException("推荐商品分页参数无效");
  }
  return { page: Number(page), limit: LIMIT };
}

/** Conventional published pictures or an exact persisted canonical asset
 * reference only. Never pass a historical private alias, copied capability,
 * credential-bearing public URL or arbitrary API path to a new public DTO. */
export function walletRecommendationPictureInput(value: unknown): string {
  if (typeof value !== "string" || !value || [...value].length > 256 || value !== value.trim()
    || /[\s\u0000-\u001f\u007f\\\uD800-\uDFFF]/u.test(value)) return "";
  const classified = classifyProductMediaReference(value);
  if (classified.kind === "asset") {
    return /^\/api\/assets\/[1-9]\d*(?:[?#][\s\S]*)?$/u.test(value) ? classified.reference : "";
  }
  if (classified.kind !== "public" || value.includes("#")) return "";
  const question = value.indexOf("?");
  if (question !== -1) {
    const seen = new Set<string>();
    for (const entry of value.slice(question + 1).split("&")) {
      const match = /^([A-Za-z_][A-Za-z0-9_]{0,31})=([A-Za-z0-9._~-]{1,64})$/u.exec(entry);
      const key = match?.[1].toLowerCase();
      if (!key || !publicQueryKeys.has(key) || seen.has(key)) return "";
      seen.add(key);
    }
  }
  const bare = question === -1 ? value : value.slice(0, question);
  const absolute = /^https:\/\//iu.test(bare);
  let path = bare;
  if (absolute) {
    const authority = /^https:\/\/([a-z0-9.-]+)(?::443)?(?=\/)/iu.exec(bare);
    if (!authority) return "";
    const host = authority[1].toLowerCase(), labels = host.split(".");
    if (host.length > 253 || labels.length < 2 || !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
      || !/[a-z]/u.test(labels.at(-1)!) || ["localhost","local","internal","lan","home"].includes(labels.at(-1)!)) return "";
    path = bare.slice(authority[0].length);
  } else if (!/^\/(?:static|statics|uploads)\//u.test(path)) return "";
  if (!/^\/[\p{L}\p{M}\p{N}A-Za-z0-9._~!$&'()+,=@/%-]+$/u.test(path)
    || /%(?:2f|5c|3f|23|25|2e|3b)/iu.test(path)) return "";
  let decoded: string;
  try { decoded = decodeURIComponent(path); } catch { return ""; }
  if (/[\s\u0000-\u001f\u007f\\%?#:;]/u.test(decoded)) return "";
  const parts = decoded.split("/").slice(1);
  if (parts.some(part => !part || part === "." || part === ".." || /^(?:api|kefuapi|adminapi|supplierapi|upload)$/iu.test(part))) return "";
  const extension = /\.([A-Za-z0-9]+)$/u.exec(parts.at(-1)!)?.[1]?.toLowerCase();
  if (extension ? !["png","jpg","jpeg","gif","webp","avif","bmp"].includes(extension) : !absolute) return "";
  return value;
}

export function walletRecommendationPrice(value: unknown): string {
  const price = typeof value === "string" && value === value.trim() ? integralDetailMoney(value) : null;
  if (price === null) throw new ValidateException("推荐商品价格无效");
  return price;
}

export function walletRecommendationTitle(value: unknown): string {
  const title = integralDetailText(value, 256).trim();
  if (!title) throw new ValidateException("推荐商品标题无效");
  return title;
}

export function walletRecommendationMedia(source: string, image: string, now = Date.now()) {
  // A canonical source is never emitted unless the paired preview was signed.
  if (!source || walletRecommendationPictureInput(source) !== source) return { image_source: "", image: "" };
  if (source.startsWith("/api/assets/")) {
    const match = /^\/api\/assets\/([1-9][0-9]*)\?expires=([1-9][0-9]{0,11})&signature=[A-Za-z0-9_-]{43}$/u.exec(image);
    if (!match || image !== match[0] || source !== "/api/assets/" + match[1] || Number(match[2]) * 1000 <= now) {
      return { image_source: "", image: "" };
    }
  } else if (source !== image) return { image_source: "", image: "" };
  return { image_source: source, image };
}

/** An independent guest catalogue for the wallet UI. No authenticated actor,
 * member pricing/Visit read, broad legacy DTO, telemetry, quote or write.
 * The existing hot selector's admission and order are preserved; count,
 * product identity, navigation and asset authority share one snapshot. */
export class WalletRecommendationsReadService {
  constructor(private readonly container: Container, private readonly env: Env) {}

  async read(query: URLSearchParams) {
    const paging = walletRecommendationsPage(query);
    const snapshot = await withTx(this.container, async tx => {
      await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
      await themeDeadlines(tx);
      const eligible = and(publicOrdinaryProductIdentitySql(), eq(storeProduct.pid, 0),
        eq(storeProduct.isVipProduct, 0), eq(storeProduct.isHot, 1));
      const [aggregate] = await tx.select({ count: sql<string>`count(*)::text` }).from(storeProduct).where(eligible);
      const count = Number(aggregate?.count);
      if (!Number.isSafeInteger(count) || count < 0 || count > MAX_ID) throw new ValidateException("推荐商品数量无效");
      const rows = await tx.select({ id: storeProduct.id, title: storeProduct.storeName, price: storeProduct.price,
        image: storeProduct.image, type: storeProduct.type, relationId: storeProduct.relationId,
        activity: storeProduct.activity, is_presale_product: storeProduct.isPresaleProduct })
        .from(storeProduct).where(eligible).orderBy(desc(storeProduct.sort), desc(storeProduct.id))
        .limit(paging.limit).offset((paging.page - 1) * paging.limit);
      const resolved = await new RecommendationNavigationService({ db: tx }, { strictOwners: true }).decorate(rows);
      const references = await publicProductPictures(tx, rows.map(row => ({
        image: walletRecommendationPictureInput(row.image),
        type: row.type === 1 ? 0 : row.type,
        relationId: row.type === 1 ? 0 : row.relationId,
      })), 256);
      const list = rows.map((row, index) => ({
        id: row.id, title: walletRecommendationTitle(row.title), price: walletRecommendationPrice(row.price),
        recommendation_target: resolved[index].recommendation_target as RecommendationTarget,
      }));
      return { count, list, references };
    });
    const previews = await renderProductPictures(this.env.APP_KEY, snapshot.references);
    return { version: 1 as const, ...paging, count: snapshot.count, list: snapshot.list.map((row, index) => ({
      ...row, ...walletRecommendationMedia(snapshot.references[index], previews[index] ?? ""),
    })) };
  }
}
