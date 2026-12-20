import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';

export type LiveReview = {
  operation: 'audit' | 'resestAudit'; id: number; goodsId: number; auditId: number; requestId: string;
};

const invalid = () => Error('微信直播审核回执无效');

// Keep mutations separate from the automatic invalid-token retry in the read-only directory.
async function post(token: string, path: string, body: Record<string, unknown>, expiresAt: number) {
  const wait = Math.min(8000, expiresAt * 1000 - Date.now());
  if (wait <= 0) throw invalid();
  const url = new URL(path, 'https://api.weixin.qq.com');
  url.searchParams.set('access_token', token);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function send() {
    const response = await fetch(url, { method: 'POST', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const length = response.headers.get('content-length');
    if (!response.body || response.redirected || response.status !== 200 ||
        (length !== null && (!/^\d+$/.test(length) || Number(length) > 32768))) {
      void response.body?.cancel().catch(() => undefined);
      throw invalid();
    }
    const reader = response.body.getReader(), decoder = new TextDecoder('utf8', { fatal: true, ignoreBOM: true });
    let size = 0, text = '';
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > 32768 || controller.signal.aborted) throw invalid();
        text += decoder.decode(next.value, { stream:true });
      }
      const data = parseLevelActivationJson(text + decoder.decode());
      if (!data || typeof data !== 'object' || Array.isArray(data) || !('errcode' in data) || data.errcode !== 0) throw invalid();
      return data as Record<string, unknown>;
    } finally {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  try {
    return await Promise.race([send(), new Promise<never>((_,reject) => {
      timer = setTimeout(() => reject(invalid()), wait);
    })]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function confirmRemoteGoods(token: string, appId: string, expiresAt: number,
  goods: { goodsId: number; auditStatus: number; auditId: number; name: string; url: string }) {
  const data = await post(token, '/wxa/business/getgoodswarehouse', { goods_ids: [goods.goodsId] }, expiresAt);
  if (!Array.isArray(data.goods) || data.goods.length !== 1 || 'goods_list' in data) throw invalid();
  const row = data.goods[0];
  if (!row || row.goods_id !== goods.goodsId || row.audit_status !== goods.auditStatus ||
    row.name !== goods.name || row.url !== goods.url ||
    ![undefined,'',appId].includes(row.thirdPartyAppid) || ![undefined,'',appId].includes(row.third_party_appid) ||
    ('audit_id' in row && row.audit_id !== goods.auditId) || ('auditId' in row && row.auditId !== goods.auditId)) throw invalid();
}

export async function sendLiveReview(token: string, expiresAt: number, request: LiveReview) {
  const { goodsId, auditId, operation } = request;
  const withdraw = operation === 'resestAudit';
  const data = withdraw
    ? await post(token, '/wxaapi/broadcast/goods/resetaudit', { goodsId, auditId }, expiresAt)
    : await post(token, '/wxaapi/broadcast/goods/audit', { goodsId }, expiresAt);
  if ('audit_id' in data || ('goodsId' in data && data.goodsId !== goodsId) ||
    ('goods_id' in data && data.goods_id !== goodsId)) throw invalid();
  if (withdraw) {
    if ('auditId' in data && data.auditId !== auditId) throw invalid();
    return auditId;
  }
  const next = data.auditId;
  if (typeof next !== 'number' || !Number.isSafeInteger(next) || next < 1 || next > 2147483647 || next === auditId)
    throw invalid();
  return next;
}
