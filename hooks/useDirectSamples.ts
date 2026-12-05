import {useEffect,useMemo,useRef,useState} from "react";
import {freshSample} from "@/utils/tvSourcePolicy";
import {api,SearchResult} from "@/services/api";
import {benchmarkDirect,directBenchmarkAvailable,sourceSampleKey,DirectSample,directEpisode,DirectBenchmarkSession,createDirectBenchmarkSession} from "@/services/directBenchmark";
import {storageConfig} from "@/services/storageConfig";

const EMPTY_SAMPLES:Record<string,DirectSample>={};
type Scheduler={active:boolean;running:Map<string,AbortController>;pending:Map<string,SearchResult>;samples:Record<string,DirectSample>;pump:()=>void};
export function useDirectSamples(results:SearchResult[],index:number,enabled:boolean,session?:DirectBenchmarkSession){
  const scope=JSON.stringify([api.sessionScopeKey,storageConfig.scope]);
  const ownedSession=useMemo(()=>createDirectBenchmarkSession(),[scope,enabled]);
  const actual=session||ownedSession;
  const signature=results.map(item=>sourceSampleKey(item,index)).join("|");
  const scheduler=useRef<Scheduler|null>(null);
  const [state,setState]=useState<{scope:string;session:DirectBenchmarkSession;index:number;samples:Record<string,DirectSample>}|null>(null);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{if(!enabled)return;const timer=setInterval(()=>setRevision(v=>v+1),60000);return()=>clearInterval(timer);},[enabled]);
  useEffect(()=>{
    if(!enabled||!directBenchmarkAvailable())return;
    const s:Scheduler={active:true,running:new Map(),pending:new Map(),samples:{},pump:()=>{}};
    const valid=()=>s.active&&scope===JSON.stringify([api.sessionScopeKey,storageConfig.scope]);
    s.pump=()=>{
      while(valid()&&s.running.size<2&&s.pending.size){
        const next=Array.from(s.pending.entries()).find(([key])=>!s.running.has(key));if(!next)break;
        const [key,item]=next;
        s.pending.delete(key);const controller=new AbortController();s.running.set(key,controller);
        void benchmarkDirect(item,index,controller.signal,actual).then(sample=>{
          if(valid()&&!controller.signal.aborted){
            s.samples={...Object.fromEntries(Object.entries(s.samples).filter(([k,v])=>k!==key&&freshSample(v)).slice(-249)),[key]:sample};
            setState({scope,session:actual,index,samples:s.samples});
          }
        }).catch(()=>{}).finally(()=>{if(s.running.get(key)===controller)s.running.delete(key);s.pump();});
      }
    };
    scheduler.current=s;
    return()=>{s.active=false;s.pending.clear();for(const c of s.running.values())c.abort();scheduler.current=null;};
  },[scope,index,enabled,actual]);
  useEffect(()=>{
    const s=scheduler.current;if(!s||!enabled)return;
    const desired=new Map(results.filter(item=>!!directEpisode(item,index)).map(item=>[sourceSampleKey(item,index),item]));
    for(const key of s.pending.keys())if(!desired.has(key))s.pending.delete(key);
    for(const [key,c] of s.running)if(!desired.has(key))c.abort();
    for(const [key,item] of desired)if((!s.running.has(key)||s.running.get(key)?.signal.aborted)&&!s.pending.has(key)&&!freshSample(s.samples[key]))s.pending.set(key,item);
    // Let the initial details and native images start first. Further candidates are incremental.
    const timer=setTimeout(()=>s.pump(),300);
    return()=>clearTimeout(timer);
  },[signature,scope,index,enabled,revision,actual]);
  return useMemo(()=>enabled&&state?.scope===scope&&state.session===actual&&state.index===index?Object.fromEntries(Object.entries(state.samples).filter(([,v])=>freshSample(v))):EMPTY_SAMPLES,[enabled,state,scope,actual,index,revision]);
}
export function rankDirect<T extends SearchResult>(items:T[],samples:Record<string,DirectSample>,index:number):T[]{
  const score=(item:T)=>{
    const raw=samples[sourceSampleKey(item,index)],sample=freshSample(raw)?raw:undefined;
    if(sample?.status==="ok"&&Number.isFinite(sample.speedMBps)&&sample.speedMBps!>0)return [0,-sample.speedMBps!,sample.responseMs??Number.MAX_SAFE_INTEGER];
    if(sample?.status==="ok")return [1,0,sample.responseMs??Number.MAX_SAFE_INTEGER];
    if(!sample&&directEpisode(item,index))return [2,0,0];
    return [3,0,0];
  };
  return items.map((item,index)=>({item,index,score:score(item)})).sort((a,b)=>a.score[0]-b.score[0]||a.score[1]-b.score[1]||a.score[2]-b.score[2]||a.index-b.index).map(x=>x.item);
}
