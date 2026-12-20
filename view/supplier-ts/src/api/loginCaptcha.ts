import { parseLoginCaptchaPolicy, readLoginImage, loginImageAnswer, type LoginCaptchaPolicy, type LoginImageChallenge } from "../../../common/loginImageChallenge";
import { apiRequest } from './http';

const captchaType = 'blockPuzzle';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
interface Puzzle {
  captchaType: 'blockPuzzle';
  token: string;
  originalImageBase64: string;
  jigsawImageBase64: string;
}
export async function loadLoginPuzzle(signal: AbortSignal) {
  const mode = parseLoginCaptchaPolicy(await apiRequest<LoginCaptchaPolicy>({ method:'POST', url:'/is_captcha', data:{}, signal }));
  if (mode === 'off') return undefined;
  const clientUid = crypto.randomUUID();
  if (mode === 'imageCode') {
    const image = await apiRequest<LoginImageChallenge>({ method:'GET', url:'/captcha_store', params:{clientUid}, signal });
    return { ...readLoginImage(image), clientUid };
  }
  const data = await apiRequest<Puzzle>({ method:'GET', url:'/ajcaptcha', params:{captchaType,clientUid}, signal });
  if (data?.captchaType !== captchaType || !uuid.test(data.token)
    || ![data.originalImageBase64,data.jigsawImageBase64].every(image=>
      typeof image === 'string' && image.length < 350000 && /^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(image)))
    throw Error('供应商拼图加载失败');
  return { ...data, clientUid };
}

export type LoginPuzzle = NonNullable<Awaited<ReturnType<typeof loadLoginPuzzle>>>;
export async function verifyLoginPuzzle(puzzle: LoginPuzzle, account: string, x: number | string, signal: AbortSignal) {
  const {clientUid,token} = puzzle;
  if ((puzzle.captchaType==='imageCode') !== (typeof x==='string')) throw Error('登录验证方式已变化');
  const data = await apiRequest<{captchaVerification:string}>({
    method:'POST',url:'/ajcheck',data:typeof x==='string'?loginImageAnswer(clientUid,token,account,x):{captchaType,clientUid,token,account,pointJson:JSON.stringify({x,y:0})},signal,
  });
  const proof = data?.captchaVerification;
  if (typeof proof !== 'string' || !proof.startsWith(clientUid+'.') || !uuid.test(proof.slice(clientUid.length+1)))
    throw Error('请重新完成登录验证');
  return proof;
}
