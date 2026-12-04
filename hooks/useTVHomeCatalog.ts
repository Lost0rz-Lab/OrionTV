import {useCallback,useEffect,useRef,useState} from "react";
import {useIsFocused} from "@react-navigation/native";
import {api} from "@/services/api";
import {PlayRecordManager} from "@/services/storage";
import {storageConfig} from "@/services/storageConfig";
import {useSettingsStore} from "@/stores/settingsStore";
import useAuthStore from "@/stores/authStore";
import type {RowItem} from "@/stores/homeStore";
import {supportedShelves,Shelf} from "@/utils/tvNavigation";

export type ShelfState={items:RowItem[];loading:boolean;error:boolean;next:number;more:boolean;loadedAt?:number};
type Catalog={scope:string;rows:Record<string,ShelfState>;records:RowItem[]};
const blank: ShelfState={items:[],loading:false,error:false,next:0,more:true};
const PAGE=16, MAX=64;
export function useTVHomeCatalog(){
  const focused=useIsFocused();
  const base=useSettingsStore(s=>s.apiBaseUrl);
  const categories=useSettingsStore(s=>s.serverConfig?.Categories);
  const signedIn=useAuthStore(s=>s.isLoggedIn);
  const scope=signedIn?JSON.stringify([base,api.sessionScopeKey,storageConfig.scope]):"";
  const definitions=supportedShelves(categories);
  const signature=definitions.map(d=>d.key).join(",");
  const [catalog,setCatalog]=useState<Catalog>({scope:"",rows:{},records:[]});
  const generation=useRef(0);
  const active=useRef("");
  const busy=useRef(new Map<string,AbortController>());
  const stateRef=useRef(catalog);
  stateRef.current=catalog;
  const valid=useCallback((key:string,gen:number)=>active.current===key&&generation.current===gen&&
    useAuthStore.getState().isLoggedIn&&api.baseURL===base&&JSON.stringify([base,api.sessionScopeKey,storageConfig.scope])===key,[base]);
  const load=useCallback(async(shelf:Shelf,key:string,gen:number,next:number)=>{
    if(!focused||!valid(key,gen))return;
    const request=gen+":"+shelf.key;
    if(busy.current.has(request))return;
    const controller=new AbortController();busy.current.set(request,controller);
    setCatalog(prev=>prev.scope!==key?prev:{...prev,rows:{...prev.rows,[shelf.key]:{...(prev.rows[shelf.key]||blank),loading:true,error:false}}});
    try{
      const result=await api.getDoubanData(shelf.type,shelf.tag,PAGE,next,controller.signal);
      if(controller.signal.aborted||!valid(key,gen))return;
      const page=result.list.map(item=>({...item,id:item.id||item.title,doubanId:item.id,mediaType:shelf.type,source:"douban"})) as RowItem[];
      setCatalog(prev=>{
        if(prev.scope!==key)return prev;
        const old=prev.rows[shelf.key]||blank;
        const items=Array.from(new Map([...(next===0?[]:old.items),...page].map(item=>[item.id,item])).values()).slice(0,MAX);
        const cursor=result.nextStart??next+page.length;
        return {...prev,rows:{...prev.rows,[shelf.key]:{items,loading:false,error:false,next:cursor,loadedAt:Date.now(),
          more:(result.hasMore??page.length===PAGE)&&cursor>next&&items.length<MAX}}};
      });
    }catch{
      if(!controller.signal.aborted&&valid(key,gen))setCatalog(prev=>prev.scope!==key?prev:{...prev,rows:{...prev.rows,[shelf.key]:{...(prev.rows[shelf.key]||blank),loading:false,error:true}}});
    }finally{busy.current.delete(request);}
  },[valid,focused]);
  useEffect(()=>{
    const gen=++generation.current;
    active.current=scope;
    setCatalog(prev=>prev.scope===scope?{...prev,rows:Object.fromEntries(Object.entries(prev.rows).map(([k,v])=>[k,{...v,loading:false}]))}:{scope,rows:{},records:[]});
    if(!scope||!signature||!focused)return;
    // Retain loaded shelves on return; start hot movie and TV first, then other shelves.
    const queue=supportedShelves(categories).filter(s=>{const row=stateRef.current.scope===scope?stateRef.current.rows[s.key]:undefined;return !row?.items.length||row.next<=PAGE&&Date.now()-(row.loadedAt||0)>5*60000;});
    const worker=async()=>{while(queue.length&&valid(scope,gen)){const shelf=queue.shift()!;await load(shelf,scope,gen,0);}};
    void Promise.all([worker(),worker()]);
    return ()=>{if(generation.current===gen){generation.current++;active.current="";for(const controller of busy.current.values())controller.abort();busy.current.clear();}};
  },[scope,signature,load,valid,focused]);
  const recordGeneration=useRef(0);
  const refreshRecords=useCallback(async()=>{
    const gen=generation.current,revision=++recordGeneration.current;
    if(!scope||!valid(scope,gen))return;
    try{
      const records=await PlayRecordManager.getAll();
      if(!valid(scope,gen)||recordGeneration.current!==revision)return;
      const items=Object.entries(records).map(([key,record])=>{
        const separator=key.indexOf("+");
        const source=separator>0?key.slice(0,separator):"",id=separator>0?key.slice(separator+1):"";
        return {...record,source,id,poster:record.cover,progress:record.total_time>0?record.play_time/record.total_time:0,
          episodeIndex:record.index,totalEpisodes:record.total_episodes,sourceName:record.source_name,lastPlayed:record.save_time};
      }).filter(item=>item.id&&item.source&&item.progress>0&&item.progress<1)
      .sort((a,b)=>(b.lastPlayed||0)-(a.lastPlayed||0)).slice(0,24) as RowItem[];
      setCatalog(prev=>prev.scope===scope?{...prev,records:items}:prev);
    }catch{/* A local history error must not suppress recommendations. */}
  },[scope,valid]);
  useEffect(()=>{if(focused)void refreshRecords();},[focused,refreshRecords]);
  const more=useCallback((shelf:Shelf)=>{
    const row=stateRef.current.scope===scope?stateRef.current.rows[shelf.key]:undefined;
    if(!scope||row?.loading||row?.more===false&&!row?.error)return;
    void load(shelf,scope,generation.current,row?.next||0);
  },[scope,load]);
  const refreshShelf=useCallback((shelf:Shelf)=>{if(scope)void load(shelf,scope,generation.current,0);},[scope,load]);
  return {definitions,rows:catalog.scope===scope?catalog.rows:{},records:catalog.scope===scope?catalog.records:[],more,refreshShelf,refreshRecords,signedIn};
}
