import { dadaOrderDetail, readDadaOrderResponse } from './DadaOrderResponse';
import { createHash } from "node:crypto";
import type { Env } from "@/env";
import type { DadaCityCredentials } from './CityDeliverySettingsResolver';
import {
  normalizeDadaCityDeliveryQuery,
  type VerifiedDadaCityDeliveryEvent,
} from "./DadaCityDeliveryCallback";

const DADA_ORDER_QUERY_URL = "https://newopen.imdada.cn/api/order/status/query";
const DADA_CANCEL_URL = "https://newopen.imdada.cn/api/order/formalCancel";

interface DadaConfig {
  appKey: string;
  appSecret: string;
  sourceId: string;
  clientId: string;
}

function configured(value: string | undefined, label: string, maximum: number): string {
  const normalized = String(value ?? "").trim();
  if (!normalized || Buffer.byteLength(normalized, "utf8") > maximum || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new Error(`dada_${label}_invalid`);
  }
  return normalized;
}

/** Dada outbound request signature: uppercase MD5(secret + sorted key/value pairs + secret). */
export function dadaApiSignature(fields: Record<string, string | number>, secret: string): string {
  const joined = Object.entries(fields)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}${value}`)
    .join("");
  return createHash("md5").update(`${secret}${joined}${secret}`, "utf8").digest("hex").toUpperCase();
}

export class DadaCityDeliveryProvider {
  constructor(private readonly env: Env, private readonly resolve?: () => Promise<DadaCityCredentials>) {}

  async query(providerOrderId: string, observedAt = Math.floor(Date.now() / 1_000))
    : Promise<VerifiedDadaCityDeliveryEvent> {
    return (await this.queryDetail(providerOrderId, observedAt)).event;
  }

  async queryDetail(providerOrderId: string, observedAt = Math.floor(Date.now() / 1_000)) {
    const { result, fee, digest, clientId } = await this.orderRequest("query", providerOrderId, observedAt);
    const { fields, cancellable } = dadaOrderDetail(result, providerOrderId);
    const event = normalizeDadaCityDeliveryQuery(fields, { expectedClientId: clientId, providerOrderId, observedAt });
    return { event, digest, cancellable, cancellationFee: event.providerStatus === "5" ? fee : null };
  }

  /** A single outbound attempt. Only a committed cancellation intent may
   * authorize this call. Its response is not a delivery status event. */
  async cancelOnce(providerOrderId: string, reasonId: number, reason: string) {
    if (!Number.isSafeInteger(reasonId) || reasonId < 1 || reasonId > 2147483647 ||
      typeof reason !== "string" || !reason || reason.trim() !== reason ||
      [...reason].length > 255 || /[\p{Cc}\p{Cf}\p{Cs}<>]/u.test(reason)) throw Error("dada_cancel_reason_invalid");
    const { result, fee, digest } = await this.orderRequest("cancel", providerOrderId, Math.floor(Date.now() / 1000),
      { cancel_reason_id: reasonId, cancel_reason: reason });
    for (const key of ["orderId","order_id","origin_id"]) {
      if (Object.hasOwn(result,key) && result[key] !== providerOrderId) throw Error("dada_cancel_unknown");
    }
    return { fee, digest };
  }

  private async orderRequest(operation: "query"|"cancel", providerOrderId: string, observedAt: number,
    reason?: { cancel_reason_id: number; cancel_reason: string }) {
    if (typeof providerOrderId !== 'string' || !/^[A-Za-z0-9._:-]{1,32}$/.test(providerOrderId)) {
      throw new Error("dada_order_id_invalid");
    }
    const config = this.resolve ? await this.resolve() : this.config();
    const fields = {
      app_key: config.appKey, body: JSON.stringify({ order_id: providerOrderId, ...reason }),
      format: "json", source_id: config.sourceId, timestamp: observedAt, v: "1.0",
    };
    try {
      const response = await fetch(operation === "query" ? DADA_ORDER_QUERY_URL : DADA_CANCEL_URL, {
        method: "POST", redirect: "error",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, signature: dadaApiSignature(fields, config.appSecret) }),
        signal: AbortSignal.timeout(8_000),
      });
      return { ...await readDadaOrderResponse(response, operation), clientId: config.clientId };
    } catch {
      // No transport errors, account information or provider messages escape.
      throw Error(operation === "query" ? "dada_query_unverified" : "dada_cancel_unknown");
    }
  }

  private config(): DadaConfig {
    return {
      appKey: configured(this.env.DADA_APP_KEY, "app_key", 128),
      appSecret: configured(this.env.DADA_APP_SECRET, "app_secret", 256),
      sourceId: configured(this.env.DADA_SOURCE_ID, "source_id", 128),
      clientId: configured(this.env.DADA_CLIENT_ID, "client_id", 64),
    };
  }
}
