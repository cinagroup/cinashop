import type { WalletBadgeProduct, WalletPublicBadge } from "./WalletPublicBadgeData";
import { resolveWalletPublicLabelIcons, walletLabelIconDto, type WalletLabelIconLookup, type WalletLabelIconSnapshotLabel,
  type WalletLabelIconPair, type WalletLabelIconDto } from "./WalletPublicLabelIconData";

export interface WalletOpaqueRgb { r:number; g:number; b:number }
export interface WalletLabelPalette { text:WalletOpaqueRgb; background:WalletOpaqueRgb; border:WalletOpaqueRgb|null }
const channel=(value:string)=>Number(value);

const HEX=/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu;
const RGB=/^rgb\([ ]*(\d{1,3})[ ]*,[ ]*(\d{1,3})[ ]*,[ ]*(\d{1,3})[ ]*\)$/iu;
const RGBA=/^rgba\([ ]*(\d{1,3})[ ]*,[ ]*(\d{1,3})[ ]*,[ ]*(\d{1,3})[ ]*,[ ]*1[ ]*\)$/iu;

/** Narrow opaque, unambiguous subset of the existing persisted author
 * grammar. Never transport CSS, alpha or a raw color string. */
export function walletOpaqueLabelColor(value:unknown):WalletOpaqueRgb|null{
  if(typeof value!=="string"||!value||value.length>32||value!==value.trim()||/[\p{Cc}\p{Cf}\uD800-\uDFFF]/u.test(value))return null;
  const hex=HEX.exec(value)?.[1]?.toLowerCase();
  if(hex){
    if(hex.length===4&&hex[3]!=="f"||hex.length===8&&hex.slice(6)!=="ff")return null;
    const parts=hex.length<=4?[hex[0]+hex[0],hex[1]+hex[1],hex[2]+hex[2]]:[hex.slice(0,2),hex.slice(2,4),hex.slice(4,6)];
    const [r,g,b]=parts.map(part=>Number.parseInt(part,16));
    return {r,g,b};
  }
  const match=RGB.exec(value)??RGBA.exec(value);
  if(!match)return null;
  const [r,g,b]=match.slice(1,4).map(channel);
  return [r,g,b].every(n=>Number.isInteger(n)&&n>=0&&n<=255)?{r,g,b}:null;
}

function luminance(rgb:WalletOpaqueRgb){
  const linear=(n:number)=>{const x=n/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
  return .2126*linear(rgb.r)+.7152*linear(rgb.g)+.0722*linear(rgb.b);
}
export function walletLabelContrast(text:WalletOpaqueRgb,background:WalletOpaqueRgb):number{
  const a=luminance(text),b=luminance(background);
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}

/** Exact empty persisted border is the real no-border configuration. All
 * other unsupported/invalid/nonopaque colors, or insufficient unrounded
 * text/background contrast, use the current local preset as one unit. */
export function walletConfiguredLabelPalette(color:unknown,bgColor:unknown,borderColor:unknown):WalletLabelPalette|null{
  const text=walletOpaqueLabelColor(color),background=walletOpaqueLabelColor(bgColor);
  const border=borderColor===""?null:walletOpaqueLabelColor(borderColor);
  if(!text||!background||(borderColor!==""&&!border)||walletLabelContrast(text,background)<4.5)return null;
  return {text,background,border};
}

type LabelIconRow=Awaited<ReturnType<WalletLabelIconLookup["labels"]>>[number];
type PaletteLabelRow=LabelIconRow&{color:string;bgColor:string;borderColor:string};
export interface WalletLabelPaletteLookup extends Omit<WalletLabelIconLookup,"labels"> {
  labels(ids:readonly number[],suppliers:readonly number[]):Promise<PaletteLabelRow[]>;
}
export type WalletLabelPaletteSnapshotLabel=WalletLabelIconSnapshotLabel&{palette:WalletLabelPalette|null};
export interface WalletLabelPaletteSnapshot {brand:WalletPublicBadge|null;labels:WalletLabelPaletteSnapshotLabel[]}
export type WalletLabelPaletteDto=WalletLabelIconDto&{palette:WalletLabelPalette|null};

/** Same actual admitted D286 label/brand lookup, no extra query. Keep raw
 * persisted colors private in the single batch and parse only after true
 * style1 label identity, current relation, owner and name admission. */
export async function resolveWalletPublicLabelPalettes(products:readonly WalletBadgeProduct[],lookup:WalletLabelPaletteLookup):Promise<WalletLabelPaletteSnapshot[]>{
  const persisted=new Map<number,PaletteLabelRow>();
  const admitted=await resolveWalletPublicLabelIcons(products,{
    relations:rows=>lookup.relations(rows),
    brands:ids=>lookup.brands(ids),
    labels:async(ids,suppliers)=>{
      const rows=await lookup.labels(ids,suppliers);
      for(const row of rows)persisted.set(row.id,row);
      return rows;
    },
  });
  const palettes=new Map<number,WalletLabelPalette|null>();
  return admitted.map(row=>({brand:row.brand,labels:row.labels.map(label=>{
    if(label.style_type!==1)return {...label,palette:null};
    if(!palettes.has(label.id)){
      const source=persisted.get(label.id);
      palettes.set(label.id,source?.styleType===1?walletConfiguredLabelPalette(source.color,source.bgColor,source.borderColor):null);
    }
    return {...label,palette:palettes.get(label.id)??null};
  })}));
}

export function walletLabelPaletteDto(label:WalletLabelPaletteSnapshotLabel,pairs:ReadonlyMap<number,WalletLabelIconPair>):WalletLabelPaletteDto{
  return {...walletLabelIconDto(label,pairs),palette:label.style_type===1?label.palette:null};
}
