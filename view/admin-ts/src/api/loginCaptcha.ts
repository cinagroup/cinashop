import request, { getData } from "@/utils/request";
import type { AdminLoginResult } from "@/types/admin";

export interface Puzzle {
  captchaType: "blockPuzzle";
  token: string;
  originalImageBase64: string;
  jigsawImageBase64: string;
}

export async function captchaEnabled(signal: AbortSignal) {
  const policy = await getData<{ is_captcha: boolean }>(request.post("/is_captcha", {}, { signal }));
  if (typeof policy?.is_captcha !== "boolean") throw new Error("无法确认登录验证方式");
  return policy.is_captcha;
}

const captchaType = "blockPuzzle";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export async function getPuzzle(clientUid: string, signal: AbortSignal) {
  const puzzle = await getData<Puzzle>(request.get("/ajcaptcha", { params: { captchaType, clientUid }, signal }));
  if (puzzle?.captchaType !== captchaType || !uuid.test(puzzle.token)
    || ![puzzle.originalImageBase64, puzzle.jigsawImageBase64].every(image =>
      typeof image === "string" && image.length < 350000 && /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(image)))
    throw new Error("拼图加载失败");
  return puzzle;
}

export async function verifyPuzzle(clientUid: string, token: string, account: string, x: number, signal: AbortSignal) {
  const data = await getData<{ captchaVerification: string }>(request.post("/ajcheck", {
    captchaType, clientUid, token, account, pointJson: JSON.stringify({ x, y: 0 }),
  }, { signal }));
  const proof = data?.captchaVerification;
  if (typeof proof !== "string" || !proof.startsWith(clientUid + ".") || !uuid.test(proof.slice(clientUid.length + 1)))
    throw new Error("请重新完成滑块验证");
  return proof;
}

export function apiVerifiedLogin(account: string, pwd: string, proof: string): Promise<AdminLoginResult> {
  return getData(request.post("/login", { account, pwd }, { headers: { "X-Login-Captcha": proof } }));
}
