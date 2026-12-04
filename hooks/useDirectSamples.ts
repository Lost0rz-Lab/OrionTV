import {useEffect,useState} from "react";
import {freshSample} from "@/utils/tvSourcePolicy";
import {SearchResult} from "@/services/api";
import {benchmarkDirect,directBenchmarkAvailable,sourceSampleKey,DirectSample,directEpisode,DirectBenchmarkSession} from "@/services/directBenchmark";
import {storageConfig} from "@/services/storageConfig";

export function useDirectSamples(results:SearchResult[],index:number,enabled:boolean,session?:DirectBenchmarkSession){
  const scope=storageConfig.scope;
  const signature=results.map(item=>sourceSampleKey(item,index)).join("|");
  const [state,setState]=useState<{scope:string;session?:DirectBenchmarkSession;samples:Record<string,DirectSample>}>({scope:"",samples:{}});
  const [revision,setRevision]=useState(0);
  useEffect(()=>{if(!enabled)return;const timer=setInterval(()=>setRevision(v=>v+1),60000);return()=>clearInterval(timer);},[enabled]);
  useEffect(()=>{
    if(!enabled||!directBenchmarkAvailable())return;
    let current=true;const controller=new AbortController();
    const queue=results.filter(item=>!!directEpisode(item,index));
    const worker=async()=>{
      while(current&&queue.length){
        const item=queue.shift()!;
        const key=sourceSampleKey(item,index);
        const sample=await benchmarkDirect(item,index,controller.signal,session);
        if(current&&scope===storageConfig.scope)setState(prev=>({
          scope,session,samples:{...Object.fromEntries(Object.entries(prev.scope===scope&&prev.session===session?prev.samples:{}).filter(([k,v])=>k!==key&&freshSample(v)).slice(-249)),[key]:sample}
        }));
      }
    };
    void Promise.all([worker(),worker()]);
    return()=>{current=false;controller.abort();};
  },[signature,scope,index,enabled,revision,session]);
  return enabled&&state.scope===scope&&state.session===session?Object.fromEntries(Object.entries(state.samples).filter(([,v])=>freshSample(v))):{};
}
export function rankDirect<T extends SearchResult>(items:T[],samples:Record<string,DirectSample>,index:number):T[]{
  const score=(item:T)=>{
    const raw=samples[sourceSampleKey(item,index)],sample=freshSample(raw)?raw:undefined;
    if(sample?.status==="ok"&&Number.isFinite(sample.speedMBps)&&sample.speedMBps!>0)return [0,-sample.speedMBps!,sample.responseMs??Number.MAX_SAFE_INTEGER];
    if(sample?.status==="ok")return [1,0,sample.responseMs??Number.MAX_SAFE_INTEGER];
    if(!sample&&directEpisode(item,index))return [2,0,0];
    return [3,0,0];
  };
  return [...items].sort((a,b)=>{const x=score(a),y=score(b);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];});
}
