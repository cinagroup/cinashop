import { parseLoginCaptchaPolicy, readLoginImage, loginImageAnswer, type LoginCaptchaPolicy, type LoginImageChallenge } from "../../../common/loginImageChallenge";
import request, { getData } from "@/utils/request";
import type { AdminLoginResult } from "@/types/admin";

interface Slider {
  captchaType: "blockPuzzle";
  token: string;
  originalImageBase64: string;
  jigsawImageBase64: string;
}

export type Puzzle = Slider | LoginImageChallenge;
export async function loginCaptchaMode(signal: AbortSignal, sms?: (enabled: boolean, actions: unknown) => void) {
  const policy = await getData<LoginCaptchaPolicy & {system_secure_type?: number; phone_access?: unknown}>(request.post("/is_captcha", {}, { signal }));
  const mode = parseLoginCaptchaPolicy(policy);
  if (policy.system_secure_type !== undefined && policy.system_secure_type !== 1) throw Error("登录验证配置无效");
  sms?.(policy.system_secure_type === 1, policy.phone_access);
  return mode;
}
export async function captchaEnabled(signal: AbortSignal) {
  return (await loginCaptchaMode(signal)) !== "off";
}

const captchaType = "blockPuzzle";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export async function getPuzzle(clientUid: string, signal: AbortSignal, mode: Puzzle["captchaType"] = "blockPuzzle") {
  if (mode === "imageCode")
    return readLoginImage(await getData<LoginImageChallenge>(request.get("/captcha_pro", { params: { clientUid }, signal })));
  const puzzle = await getData<Slider>(request.get("/ajcaptcha", { params: { captchaType, clientUid }, signal }));
  if (puzzle?.captchaType !== captchaType || !uuid.test(puzzle.token)
    || ![puzzle.originalImageBase64, puzzle.jigsawImageBase64].every(image =>
      typeof image === "string" && image.length < 350000 && /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(image)))
    throw new Error("拼图加载失败");
  return puzzle;
}

export async function verifyPuzzle(clientUid: string, token: string, account: string, x: number | string, signal: AbortSignal) {
  const data = await getData<{ captchaVerification: string }>(request.post("/ajcheck", typeof x === "string" ? loginImageAnswer(clientUid, token, account, x) : {
    captchaType, clientUid, token, account, pointJson: JSON.stringify({ x, y: 0 }),
  }, { signal }));
  const proof = data?.captchaVerification;
  if (typeof proof !== "string" || !proof.startsWith(clientUid + ".") || !uuid.test(proof.slice(clientUid.length + 1)))
    throw new Error("请重新完成登录验证");
  return proof;
}

export function apiVerifiedLogin(account: string, pwd: string, proof: string): Promise<AdminLoginResult> {
  return getData(request.post("/login", { account, pwd }, { headers: { "X-Login-Captcha": proof } }));
}
