export type RGB=[number,number,number];
export type ArtworkPalette={base:string;panel:string;accent:string;veil:string};
export const neutralPalette:ArtworkPalette={base:"#141821",panel:"#252b35",accent:"#c7cbd4",veil:"rgba(20,24,33,.78)"};
const valid=(n:number)=>Number.isFinite(n)&&n>=0&&n<=255;
const hex=(rgb:RGB)=>"#"+rgb.map(n=>Math.round(n).toString(16).padStart(2,"0")).join("");
// Quantized dominant color; favor visible chroma, ignore transparent letterbox and extremes.
export function paletteFromPixels(pixels:unknown):ArtworkPalette{
 if(!Array.isArray(pixels)||pixels.length>4096||pixels.length%4!==0)return neutralPalette;
 const bins=new Map<string,{weight:number;sum:RGB;count:number}>();
 for(let i=0;i<pixels.length;i+=4){
  const [r,g,b,a]=pixels.slice(i,i+4);
  if(![r,g,b,a].every(n=>typeof n==="number"&&valid(n))||a<240)continue;
  const hi=Math.max(r,g,b),lo=Math.min(r,g,b);
  if(hi<28||lo>235)continue;
  const key=[r,g,b].map(n=>Math.floor(n/32)).join(",");
  const bin=bins.get(key)||{weight:0,sum:[0,0,0],count:0};
  bin.weight+=1+(hi-lo)/180;bin.count++;bin.sum[0]+=r;bin.sum[1]+=g;bin.sum[2]+=b;bins.set(key,bin);
 }
 const best=[...bins.values()].sort((a,b)=>b.weight-a.weight)[0];
 if(!best)return neutralPalette;
 const rgb=best.sum.map(n=>n/best.count) as RGB;
 const hi=Math.max(...rgb);
 const tone=(peak:number,floor:number)=>rgb.map(n=>floor+n/Math.max(hi,1)*(peak-floor)) as RGB;
 const base=tone(82,16),panel=tone(108,25),accent=tone(255,155);
 return {base:hex(base),panel:hex(panel),accent:hex(accent),veil:"rgba("+base.map(Math.round).join(",")+",.82)"};
}
