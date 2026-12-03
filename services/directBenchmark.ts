import {NativeModules,Platform} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {storageConfig} from "@/services/storageConfig";
import {api,SearchResult} from "@/services/api";

export type DirectSample={status:"ok"|"failed"|"unavailable";responseMs?:number;speedMBps?:number;resolution?:string;at:number};
type NativeSample={bytes:number;elapsedMs:number;responseMs:number;url:string;text?:string};
const native=()=>NativeModules.OrionDirectProbe;
const ttl=10*60*1000;
export const directBenchmarkAvailable=()=>Platform.isTV&&!!native()?.sample&&api.isLibreTV;

export function safeDirectURL(raw?:string|null):string|undefined{
  try{
    if(!raw)return;
    const u=new URL(raw);
    const host=u.hostname.toLowerCase();
    if(u.protocol!=="https:"||u.username||u.password||u.hash||u.port&&u.port!=="443"||
      !host.includes(".")||/^[0-9.]+$/.test(host)||host.includes(":")||/\.(local|localhost|internal|lan)$/.test(host)||host.endsWith(".")||
      ["/orion/api/play","/media-proxy"].includes(u.pathname))return;
    return u.href;
  }catch{return undefined;}
}
export function directEpisode(item:SearchResult,index:number){
  if(!api.isLibreTV||!Platform.isTV||item.directEpisodes?.length!==item.episodes.length)return;
  return safeDirectURL(item.directEpisodes[index]);
}
export function parsePlaylist(text:string,base:string):{url:string;resolution?:string;kind:"playlist"|"segment"}{
  if(!text.trimStart().startsWith("#EXTM3U"))throw Error("INVALID_PLAYLIST");
  const lines=text.split(/\r?\n/).map(x=>x.trim());
  const variants:{url:string;bandwidth:number;height?:string}[]=[];
  const segments:string[]=[];
  const resolve=(v:string)=>safeDirectURL(new URL(v,base).href);
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(line.startsWith("#EXT-X-STREAM-INF:")){
      const next=lines[i+1],url=next&&!next.startsWith("#")?resolve(next):undefined;
      if(url)variants.push({url,bandwidth:Number(line.match(/(?:^|,)BANDWIDTH=(\d+)/)?.[1]||line.match(/:BANDWIDTH=(\d+)/)?.[1]||0),
        height:line.match(/RESOLUTION=\d+x(\d+)/)?.[1]});
    }else if(line.startsWith("#EXTINF:")){
      const next=lines[i+1];if(next&&!next.startsWith("#")){const url=resolve(next);if(url)segments.push(url);}
    }
  }
  if(variants.length){
    variants.sort((a,b)=>b.bandwidth-a.bandwidth);
    const chosen=variants.find(v=>v.bandwidth<=8000000)||variants[variants.length-1];
    return {url:chosen.url,resolution:chosen.height?chosen.height+"P":undefined,kind:"playlist"};
  }
  if(lines.some(l=>l.startsWith("#EXT-X-BYTERANGE"))||!segments.length)throw Error("UNSUPPORTED_PLAYLIST");
  return {url:segments[segments.length>=5?3:Math.floor(segments.length/2)],kind:"segment"};
}
const hash=(value:string)=>{let h=2166136261;for(let i=0;i<value.length;i++)h=Math.imul(h^value.charCodeAt(i),16777619);return(h>>>0).toString(16);};
export const sourceSampleKey=(item:SearchResult,index=0)=>item.source+":"+item.id+":"+index+":"+hash(directEpisode(item,index)||"");
type Cached=Record<string,DirectSample>;
let cacheWrite:Promise<unknown>=Promise.resolve();
const memory=new Map<string,DirectSample>();
let active=0;
const waiting:(()=>void)[]=[];
async function withSlot<T>(fn:()=>Promise<T>):Promise<T>{
  if(active>=2)await new Promise<void>(resolve=>waiting.push(resolve));
  else active++;
  try{return await fn();}finally{const next=waiting.shift();if(next)next();else active--;}
}
const inflight=new Map<string,Promise<DirectSample>>();
export async function benchmarkDirect(item:SearchResult,index=0,signal?:AbortSignal):Promise<DirectSample>{
  const direct=directEpisode(item,index),id=sourceSampleKey(item,index),table=storageConfig.scopedKey("orion_direct_speed_table_v1"),key=table+":"+id;
  if(!direct||!directBenchmarkAvailable())return {status:"unavailable",at:Date.now()};
  const cached=memory.get(key);
  if(cached&&Date.now()-cached.at<ttl)return cached;
  const existing=inflight.get(key);if(existing)return existing;
  const run=withSlot(async()=>{
    if(signal?.aborted)return {status:"unavailable",at:Date.now()} as DirectSample;
    try{
      const raw=await AsyncStorage.getItem(table);
      const parsed=raw?(JSON.parse(raw) as Cached)[id]:null;
      if(parsed?.status==="ok"&&Date.now()-parsed.at<ttl&&Date.now()>=parsed.at){memory.set(key,parsed);return parsed;}
    }catch{}
    let result:DirectSample;
    try{
      let url=direct,resolution:string|undefined,manifestMs=0;
      if(!/\.(mp4|m4v|mov|ts)(?:$|\?)/i.test(url)){
        let segment=false;
        for(let depth=0;depth<3;depth++){
          if(signal?.aborted)return {status:"unavailable",at:Date.now()};
          const response:NativeSample=await native().sample(url,true);
          const parsed=parsePlaylist(response.text||"",response.url||url);
          manifestMs+=response.elapsedMs;
          resolution=parsed.resolution||resolution;url=parsed.url;
          if(parsed.kind==="segment"){segment=true;break;}
        }
        if(!segment)throw Error("PLAYLIST_DEPTH");
      }
      if(signal?.aborted)return {status:"unavailable",at:Date.now()};
      const sample:NativeSample=await native().sample(url,false);
      if(sample.bytes<1||!Number.isFinite(sample.elapsedMs)||sample.elapsedMs<=0)throw Error("EMPTY_SAMPLE");
      result={status:"ok",responseMs:Math.round(manifestMs+sample.responseMs),
        speedMBps:sample.bytes>=32768?sample.bytes/1000/sample.elapsedMs:undefined,resolution,at:Date.now()};
    }catch{result={status:"failed",at:Date.now()};}
    if(!signal?.aborted){
      memory.set(key,result);if(memory.size>250)memory.delete(memory.keys().next().value!);
      // Persist only one bounded table per storage scope (no signed URLs).
      if(result.status==="ok")cacheWrite=cacheWrite.catch(()=>{}).then(async()=>{
        const raw=await AsyncStorage.getItem(table);const entries:Cached=raw?JSON.parse(raw):{};
        entries[id]=result;
        const bounded=Object.fromEntries(Object.entries(entries).filter(([,s])=>Date.now()-s.at<ttl).sort((a,b)=>b[1].at-a[1].at).slice(0,250));
        await AsyncStorage.setItem(table,JSON.stringify(bounded));
      }).catch(()=>{});
    }
    return result;
  });
  inflight.set(key,run);
  try{return await run;}finally{if(inflight.get(key)===run)inflight.delete(key);}
}
export function sampleLabel(sample?:DirectSample){
  if(!sample)return "直连测速中";
  if(sample.status==="unavailable")return "无 HTTPS 直连";
  if(sample.status==="failed")return "直连失败";
  return [sample.resolution,sample.responseMs!==undefined?sample.responseMs+"ms":null,
    sample.speedMBps!==undefined?sample.speedMBps.toFixed(2)+" MB/s":"样本过小"].filter(Boolean).join(" · ");
}
