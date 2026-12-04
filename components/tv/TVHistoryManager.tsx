import React,{useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,BackHandler,FlatList,Image,StyleSheet,Text,View} from "react-native";
import {api} from "@/services/api";
import {PlayRecord,PlayRecordManager} from "@/services/storage";
import {storageConfig} from "@/services/storageConfig";
import useAuthStore from "@/stores/authStore";
import {StyledButton} from "@/components/StyledButton";
import {TVFocusScope,TVFocusRow,TVFocusCell} from "./TVFocusScope";
type Entry={key:string;source:string;id:string;record:PlayRecord};
type Pending={kind:"all"}|{kind:"one";entry:Entry};
const toEntries=(records:Record<string,PlayRecord>)=>Object.entries(records).flatMap(([key,record])=>{
 const index=key.indexOf("+");
 return index>0&&index<key.length-1&&record?[{key,source:key.slice(0,index),id:key.slice(index+1),record}]:[];
}).sort((a,b)=>(b.record.save_time||0)-(a.record.save_time||0));

export default function TVHistoryManager({onClose}:{onClose:()=>void}){
 const identity=useRef({base:api.baseURL,scope:storageConfig.scope,storageType:storageConfig.getStorageType()}).current;
 const current=useCallback(()=>useAuthStore.getState().isLoggedIn&&api.baseURL===identity.base&&storageConfig.scope===identity.scope&&storageConfig.getStorageType()===identity.storageType,[identity]);
 const alive=useRef(true),generation=useRef(0),mutation=useRef(false);
 const [entries,setEntries]=useState<Entry[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [pending,setPending]=useState<Pending|null>(null);
 const reload=useCallback(async()=>{
   const g=++generation.current;setLoading(true);setError("");
   try{
     const records=await PlayRecordManager.getHistory();
     if(alive.current&&current()&&generation.current===g)setEntries(toEntries(records));
   }catch{if(alive.current&&current()&&generation.current===g)setError("读取观看历史失败");}
   finally{if(alive.current&&current()&&generation.current===g)setLoading(false);}
 },[current]);
 useEffect(()=>{alive.current=true;void reload();return()=>{alive.current=false;generation.current++;};},[reload]);
 const confirm=async()=>{
   if(!pending||mutation.current||!current())return;
   mutation.current=true;setBusy(true);setError("");
   try{
     if(pending.kind==="all")await PlayRecordManager.clearHistory();
     else await PlayRecordManager.removeHistory(pending.entry.source,pending.entry.id);
     if(!alive.current||!current())return;
     const records=await PlayRecordManager.getHistory();
     if(!alive.current||!current())return;
     if(pending.kind==="all"?Object.keys(records).length!==0:Object.prototype.hasOwnProperty.call(records,pending.entry.key))throw Error("HISTORY_DELETE_READBACK_FAILED");
     setEntries(toEntries(records));setPending(null);
   }catch{if(alive.current&&current())setError("删除失败，请重试");}
   finally{mutation.current=false;if(alive.current&&current())setBusy(false);}
 };
 useEffect(()=>{const sub=BackHandler.addEventListener("hardwareBackPress",()=>{if(mutation.current)return true;if(pending){setPending(null);setError("");}else onClose();return true;});return()=>sub.remove();},[pending,onClose]);
 const controls=pending?2:loading||busy?1:error?2:entries.length?2:1;
 const rows=[{key:"controls",count:controls},...(!pending&&!loading&&!busy&&!error?entries.map(e=>({key:e.key,count:1})):[])];
 return <View style={s.screen}><TVFocusScope rows={rows}>
   <Text style={s.title}>观看历史管理</Text>
   {pending?<><Text style={s.message}>{pending.kind==="all"?"清空当前存储范围内的全部观看记录？":"删除《"+pending.entry.record.title+"》的观看记录？"} 续播进度将被移除，收藏和播放器偏好保留。</Text>
     {!!error&&<Text style={s.message}>{error}</Text>}
     <TVFocusRow style={s.row}><TVFocusCell row="controls" index={0}><StyledButton text="取消" onPress={()=>{if(!mutation.current){setPending(null);setError("");}}} hasTVPreferredFocus/></TVFocusCell><TVFocusCell row="controls" index={1}><StyledButton text={busy?"正在删除…":"确认删除"} onPress={()=>void confirm()}/></TVFocusCell></TVFocusRow>
   </>:<>
    <TVFocusRow style={s.row}><TVFocusCell row="controls" index={0}><StyledButton text="完成" onPress={()=>{if(!mutation.current)onClose();}} hasTVPreferredFocus/></TVFocusCell>
     {!loading&&!busy&&(error||entries.length>0)&&<TVFocusCell row="controls" index={1}><StyledButton text={error?"重新加载":"清空全部历史"} onPress={()=>error?void reload():setPending({kind:"all"})}/></TVFocusCell>}</TVFocusRow>
    {loading?<ActivityIndicator color="#fff"/>:error?<Text style={s.message}>{error}</Text>:<FlatList style={{flex:1}} data={entries} keyExtractor={e=>e.key} removeClippedSubviews={false} contentContainerStyle={{paddingBottom:32}} ListEmptyComponent={<Text style={s.message}>暂无观看历史</Text>} renderItem={({item})=><TVFocusRow style={s.entry}>
      <Image source={api.getImageSource(item.record.cover||"")} resizeMode="contain" style={s.poster}/>
      <View style={{flex:1}}><Text style={s.name} numberOfLines={1}>{item.record.title}</Text><Text style={s.message} numberOfLines={1}>{[item.record.source_name,item.record.year,item.record.total_episodes>1?"第 "+item.record.index+" 集":""].filter(Boolean).join(" · ")}</Text></View>
      <TVFocusCell row={item.key} index={0}><StyledButton text="删除" onPress={()=>setPending({kind:"one",entry:item})}/></TVFocusCell>
    </TVFocusRow>}/>}
   </>}
 </TVFocusScope></View>;
}
const s=StyleSheet.create({screen:{flex:1,backgroundColor:"#101014",padding:48},title:{color:"#fff",fontSize:40,fontWeight:"700",marginBottom:16},row:{flexDirection:"row",gap:12,marginBottom:16},message:{color:"#ddd",fontSize:20,marginVertical:6},entry:{flexDirection:"row",alignItems:"center",gap:20,paddingVertical:12,borderBottomWidth:1,borderBottomColor:"#333"},poster:{width:72,height:108,borderRadius:6},name:{color:"#fff",fontSize:26,fontWeight:"600"}});
