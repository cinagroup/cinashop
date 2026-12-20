export type LoginCaptchaPolicy = { is_captcha: boolean; captchaType?: string };
export interface LoginImageChallenge {
  captchaType: "imageCode";
  token: string;
  originalImageBase64: string;
  expires_in: number;
}

export function parseLoginCaptchaPolicy(policy: LoginCaptchaPolicy) {
  if (typeof policy?.is_captcha !== "boolean" || (policy.captchaType !== undefined &&
      (!policy.is_captcha || !["imageCode","blockPuzzle"].includes(policy.captchaType))))
    throw Error("无法确认登录验证方式");
  return !policy.is_captcha ? "off" : policy.captchaType === "imageCode" ? "imageCode" : "blockPuzzle";
}

export function readLoginImage(data: LoginImageChallenge) {
  if (data?.captchaType !== "imageCode" || data.expires_in !== 120 ||
      typeof data.token !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(data.token) ||
      typeof data.originalImageBase64 !== "string" || data.originalImageBase64.length > 64000 ||
      !/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(data.originalImageBase64))
    throw Error("图片验证码加载失败");
  const png = atob(data.originalImageBase64);
  if (png.length < 57 || png.slice(12,16) !== "IHDR" || png.slice(-8,-4) !== "IEND" ||
      png.slice(16,24) !== "\x00\x00\x00\xb4\x00\x00\x00\x34")
    throw Error("图片验证码尺寸或内容无效");
  return data;
}

export function loginImageAnswer(clientUid:string, token:string, account:string, code:string) {
  if (!/^[0-9]{6}$/.test(code)) throw Error("请输入图片中的六位数字");
  return {captchaType:"imageCode",clientUid,token,account,code};
}
