// Both PNGs use the same 310 x 155 coordinate system. The 48px transparent
// strip keeps the vertical position fixed; only its horizontal offset moves.
const width = 310, height = 155, strip = 48;
const encoder = new TextEncoder();
function chunk(kind:string, data:Uint8Array) {
  const result = new Uint8Array(data.length+12), view = new DataView(result.buffer);
  view.setUint32(0,data.length);
  result.set(encoder.encode(kind),4);
  result.set(data,8);
  let crc = 0xffff_ffff;
  for (const byte of result.subarray(4,data.length+8)) {
    crc ^= byte;
    for (let i=0;i<8;i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb8_8320 : 0);
  }
  view.setUint32(data.length+8,(crc ^ 0xffff_ffff) >>> 0);
  return result;
}
export async function loginPng(w:number, raw:Uint8Array<ArrayBuffer>, h=height) {
  if (raw.length !== h*(w*4+1)) throw Error('Invalid login image dimensions');
  const header = new Uint8Array(13), dimensions = new DataView(header.buffer);
  dimensions.setUint32(0,w); dimensions.setUint32(4,h);
  header[8] = 8; header[9] = 6;
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  const bytes = Buffer.concat([Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',header),chunk('IDAT',data),chunk('IEND',new Uint8Array())]);
  return bytes.toString('base64');
}
function inside(x:number,y:number) {
  const circle = (cx:number,cy:number) => (x-cx)**2 + (y-cy)**2 <= 36;
  return (x>=2 && x<37 && y>=11 && y<46 && !circle(3,28)) || circle(19,10) || circle(37,28);
}

export async function loginPuzzleImage() {
  const [a,b,c,d,e] = crypto.getRandomValues(new Uint16Array(5));
  const target = 55 + a%201, top = 6 + b%94;
  const background = new Uint8Array(height*(width*4+1)), piece = new Uint8Array(height*(strip*4+1));
  // A variable sunset, layered ridgelines and reflected light make the moving
  // tile legible on both light and dark displays without an external image URL.
  const sun = 35 + c%240;
  for (let x=0;x<width;x++) {
    const far = 71+15*Math.sin(x/36+d)+8*Math.cos(x/11+e);
    const near = 91+11*Math.cos(x/24+e)+6*Math.sin(x/8+d);
    for (let y=0;y<height;y++) {
      let r=45+y*2, g=113+y, blue=182+y/4;
      if ((x-sun)**2+(y-39)**2 < 19**2) {r=255;g=233;blue=167;}
      if (y>far) {r=68+x%9;g=127;blue=153;}
      if (y>near) {r=22;g=80+x%9;blue=105;}
      if (y>=110) {
        const shimmer = Math.sin(x/11+y*4+d)*8;
        const light = Math.max(0,1-Math.abs(x-sun+shimmer)/45);
        r=41+shimmer+light*160;g=147+shimmer+light*56;blue=172+shimmer;
      }
      const i=y*(width*4+1)+1+x*4, u=x-target, v=y-top;
      if (u>=0 && u<strip && v>=0 && v<48 && inside(u,v)) {
        const j=y*(strip*4+1)+1+u*4;
        const edge = !inside(u-1,v) || !inside(u+1,v) || !inside(u,v-1) || !inside(u,v+1);
        piece[j]=edge?255:r;piece[j+1]=edge?255:g;piece[j+2]=edge?255:blue;piece[j+3]=255;
        r*=0.36;g*=0.36;blue*=0.36;
      }
      background[i]=r;background[i+1]=g;background[i+2]=blue;background[i+3]=255;
    }
  }
  return {target,originalImageBase64:await loginPng(width,background),jigsawImageBase64:await loginPng(strip,piece)};
}
