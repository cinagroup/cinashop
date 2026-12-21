import { loginPng } from './LoginPuzzleImage';

// Fixed 5 x 7 masks keep generation local and independent of fonts and SVG.
const glyphs = [
  [14,17,19,21,25,17,14], [4,12,4,4,4,4,14], [14,17,1,2,4,8,31],
  [30,1,1,14,1,1,30], [2,6,10,18,31,2,2], [31,16,16,30,1,1,30],
  [6,8,16,30,17,17,14], [31,1,2,4,8,8,8], [14,17,17,14,17,17,14], [14,17,17,15,1,2,12],
];

export function newLoginDigits() {
  // Rejection sampling retains leading zeroes and equal digit probabilities.
  let result = '';
  while (result.length < 6) {
    for (const byte of crypto.getRandomValues(new Uint8Array(12))) {
      if (byte < 250) result += String(byte % 10);
      if (result.length === 6) return result;
    }
  }
  return result;
}

export async function loginCodeImage(code: string) {
  if (!/^[0-9]{6}$/.test(code)) throw Error('Invalid login image input');
  const w = 180, h = 52, stride = 4*w+1;
  const raw = new Uint8Array(h*stride);
  const noise = crypto.getRandomValues(new Uint8Array(w*h));
  const seed = crypto.getRandomValues(new Uint8Array(24));
  for (let y=0; y<h; y++) {
    for (let x=0; x<w; x++) {
      const i = stride*y+1+x*4;
      const n = noise[y*w+x];
      const line = Math.abs(y-26-15*Math.sin(x/27+seed[0])) < 1;
      const bg = line ? 155 : n < 6 ? 184 : 232+n%12;
      raw[i]=bg; raw[i+1]=bg+5; raw[i+2]=bg+12; raw[i+3]=255;
      const digit = Math.floor(x/30);
      const v = y-26+(seed[digit+1]%9-4);
      const dx = x%30-15+(seed[digit+7]%5-2) + v*((seed[digit+13]%9-4)/25);
      const row = Math.floor((v+14+1.3*Math.sin(x/5+seed[20]))/4);
      const col = Math.floor((dx+10)/4);
      if (row<0 || row>=7 || col<0 || col>=5 || !(glyphs[Number(code[digit])][row] & (16 >> col))) continue;
      raw[i]=20+n%28; raw[i+1]=43+seed[digit]%40; raw[i+2]=99+n%22;
    }
  }
  return loginPng(w,raw,h);
}
