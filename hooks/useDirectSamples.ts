import {useEffect,useState,useMemo} from "react";
import {SearchResult} from "@/services/api";
import {benchmarkDirect,directBenchmarkAvailable,sourceSampleKey,DirectSample,directEpisode} from "@/services/directBenchmark";
import {storageConfig} from "@/services/storageConfig";

export function useDirectSamples(results:SearchResult[],index:number,enabled:boolean){
  const scope=storageConfig.scope;
  const signature=results.map(item=>sourceSampleKey(item,index)).join("|");
  const [state,setState]=useState<{scope:string;samples:Record<string,DirectSample>}>({scope:"",samples:{}});
  useEffect(()=>{
    if(!enabled||!directBenchmarkAvailable())return;
    let current=true;
    const queue=[...results];
    const worker=async()=>{
      while(current&&queue.length){
        const item=queue.shift()!;
        const key=sourceSampleKey(item,index);
        const sample=await benchmarkDirect(item,index);
        if(current&&scope===storageConfig.scope)setState(prev=>({
          scope,samples:{...(prev.scope===scope?prev.samples:{}),[key]:sample}
        }));
      }
    };
    void Promise.all([worker(),worker()]);
    return()=>{current=false;};
  },[signature,scope,index,enabled]);
  return state.scope===scope?state.samples:{};
}
export function rankDirect<T extends SearchResult>(items:T[],samples:Record<string,DirectSample>,index:number):T[]{
  const score=(item:T)=>{
    const sample=samples[sourceSampleKey(item,index)];
    if(sample?.status==="ok")return [0,-(sample.speedMBps||0),sample.responseMs||Number.MAX_SAFE_INTEGER];
    if(!sample&&directEpisode(item,index))return [1,0,0];
    return [2,0,0];
  };
  return [...items].sort((a,b)=>{const x=score(a),y=score(b);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];});
}
