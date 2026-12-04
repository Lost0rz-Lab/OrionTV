import {NativeModules,Platform} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {storageConfig} from "@/services/storageConfig";
import {api,SearchResult} from "@/services/api";
import {freshSample} from "@/utils/tvSourcePolicy";

export type DirectSample={status:"ok"|"failed"|"unavailable";responseMs?:number;speedMBps?:number;resolution?:string;at:number};
type NativeSample={bytes:number;elapsedMs:number;responseMs:number;url:string;text?:string};
const native=()=>NativeModules.OrionDirectProbe;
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
const cleaned=new Set<string>();
const memory=new Map<string,DirectSample>();
let active=0;
const waiting:(()=>void)[]=[];
async function withSlot<T>(fn:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
  if(signal?.aborted)throw Error("PROBE_CANCELLED");
  if(active>=2)await new Promise<void>((resolve,reject)=>{
    const grant=()=>{signal?.removeEventListener("abort",cancel);resolve();};
    const cancel=()=>{const i=waiting.indexOf(grant);if(i>=0){waiting.splice(i,1);reject(Error("PROBE_CANCELLED"));}};
    waiting.push(grant);signal?.addEventListener("abort",cancel,{once:true});if(signal?.aborted)cancel();
  });else active++;
  try{return await fn();}finally{const next=waiting.shift();if(next)next();else active--;}
}
let probeSequence=0;
async function nativeSample(url:string,manifest:boolean,signal?:AbortSignal):Promise<NativeSample>{
  if(signal?.aborted)throw Error("PROBE_CANCELLED");
  const bridge=native(),token="probe-"+(++probeSequence);
  if(!bridge?.sampleCancelable||!bridge?.cancelSample)return bridge.sample(url,manifest);
  const cancel=()=>{try{bridge.cancelSample(token);}catch{}};
  const pending=bridge.sampleCancelable(url,manifest,token);
  signal?.addEventListener("abort",cancel,{once:true});if(signal?.aborted)cancel();
  try{return await pending;}finally{signal?.removeEventListener("abort",cancel);}
}
const inflight=new Map<string,Promise<DirectSample>>();
// Each detail visit/manual refresh owns a bounded independent cache and inflight set.
export type DirectBenchmarkSession={memory:Map<string,DirectSample>;inflight:Map<string,Promise<DirectSample>>};
export function createDirectBenchmarkSession():DirectBenchmarkSession{return {memory:new Map(),inflight:new Map()};}
export async function benchmarkDirect(item:SearchResult,index=0,signal?:AbortSignal,session?:DirectBenchmarkSession):Promise<DirectSample>{
  const cache=session?.memory||memory, pending=session?.inflight||inflight;
  const direct=directEpisode(item,index),id=sourceSampleKey(item,index),table=storageConfig.scopedKey("orion_direct_speed_table_v1"),key=table+":"+id;
  if(!direct||!directBenchmarkAvailable())return {status:"unavailable",at:Date.now()};
  if(!cleaned.has(table)){cleaned.add(table);if(cleaned.size>32)cleaned.delete(cleaned.values().next().value!);void AsyncStorage.removeItem(table).catch(()=>{cleaned.delete(table);});}
  for(const [k,v] of cache)if(!freshSample(v))cache.delete(k);
  const cached=cache.get(key);
  if(cached)return cached;
  const existing=pending.get(key);if(existing){const prior=await existing;if(signal?.aborted)return {status:"unavailable",at:Date.now()};if(prior.status!=="unavailable")return prior; if(pending.get(key)===existing)pending.delete(key);return benchmarkDirect(item,index,signal,session);}
  const run=withSlot<DirectSample>(async()=>{
    if(signal?.aborted)return {status:"unavailable",at:Date.now()};
    let result:DirectSample;
    try{
      let url=direct,resolution:string|undefined,manifestMs=0;
      if(!/\.(mp4|m4v|mov|ts)(?:$|\?)/i.test(url)){
        let segment=false;
        for(let depth=0;depth<3;depth++){
          if(signal?.aborted)return {status:"unavailable",at:Date.now()};
          const response:NativeSample=await nativeSample(url,true,signal);
          const parsed=parsePlaylist(response.text||"",response.url||url);
          manifestMs+=response.elapsedMs;
          resolution=parsed.resolution||resolution;url=parsed.url;
          if(parsed.kind==="segment"){segment=true;break;}
        }
        if(!segment)throw Error("PLAYLIST_DEPTH");
      }
      if(signal?.aborted)return {status:"unavailable",at:Date.now()};
      const sample:NativeSample=await nativeSample(url,false,signal);
      if(sample.bytes<1||!Number.isFinite(sample.elapsedMs)||sample.elapsedMs<=0)throw Error("EMPTY_SAMPLE");
      result={status:"ok",responseMs:Math.round(manifestMs+sample.responseMs),
        speedMBps:sample.bytes>=32768?sample.bytes/1000/sample.elapsedMs:undefined,resolution,at:Date.now()};
    }catch{result={status:signal?.aborted?"unavailable":"failed",at:Date.now()};}
    if(!signal?.aborted){
      cache.set(key,result);if(cache.size>250)cache.delete(cache.keys().next().value!);

    }
    return signal?.aborted?{status:"unavailable",at:Date.now()}:result;
  },signal).catch(()=>({status:signal?.aborted?"unavailable":"failed",at:Date.now()} as DirectSample));
  pending.set(key,run);
  try{return await run;}finally{if(pending.get(key)===run)pending.delete(key);}
}
export function sampleLabel(sample?:DirectSample){
  if(!sample)return "直连测速中";
  if(sample.status==="unavailable")return "无 HTTPS 直连";
  if(sample.status==="failed")return "直连失败";
  return [sample.resolution,sample.responseMs!==undefined?sample.responseMs+"ms":null,
    sample.speedMBps!==undefined?sample.speedMBps.toFixed(2)+" MB/s":"样本过小"].filter(Boolean).join(" · ");
}
