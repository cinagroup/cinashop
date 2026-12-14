// The source is free text. These checks suppress common contact patterns,
// not a guarantee that an author never included personal information.
export function shortVideoText(value: string | null) {
  if (value === null) return null;
  const check = value.normalize('NFKC');
  if (/[<>@\p{Cc}\p{Cf}]|\/\/|www\.|(?:联系电话|手机号?|电话|微信|邮箱|加我|地址|微[信号]|\b(?:qq|vx|wechat|tel|email)\b)/iu.test(check)
      || (check.match(/[\p{Nd}零〇一二三四五六七八九幺]/gu)?.length ?? 0) >= 7) return null;
  return value;
}
