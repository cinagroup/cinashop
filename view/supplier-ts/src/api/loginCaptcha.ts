import { apiRequest } from './http';

const captchaType = 'blockPuzzle';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
interface Puzzle {
  captchaType: string;
  token: string;
  originalImageBase64: string;
  jigsawImageBase64: string;
}
export async function loadLoginPuzzle(signal: AbortSignal) {
  const policy = await apiRequest<{is_captcha:boolean}>({ method:'POST', url:'/is_captcha', data:{}, signal });
  if (typeof policy?.is_captcha !== 'boolean') throw Error('无法确认供应商登录验证方式');
  if (!policy.is_captcha) return undefined;
  const clientUid = crypto.randomUUID();
  const data = await apiRequest<Puzzle>({ method:'GET', url:'/ajcaptcha', params:{captchaType,clientUid}, signal });
  if (data?.captchaType !== captchaType || !uuid.test(data.token)
    || ![data.originalImageBase64,data.jigsawImageBase64].every(image=>
      typeof image === 'string' && image.length < 350000 && /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(image)))
    throw Error('供应商拼图加载失败');
  return { ...data, clientUid };
}

export type LoginPuzzle = NonNullable<Awaited<ReturnType<typeof loadLoginPuzzle>>>;
export async function verifyLoginPuzzle(puzzle: LoginPuzzle, account: string, x: number, signal: AbortSignal) {
  const {clientUid,token} = puzzle;
  const data = await apiRequest<{captchaVerification:string}>({
    method:'POST',url:'/ajcheck',data:{captchaType,clientUid,token,account,pointJson:JSON.stringify({x,y:0})},signal,
  });
  const proof = data?.captchaVerification;
  if (typeof proof !== 'string' || !proof.startsWith(clientUid+'.') || !uuid.test(proof.slice(clientUid.length+1)))
    throw Error('请重新完成滑块验证');
  return proof;
}
