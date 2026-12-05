import React,{useState} from "react";
import {ActivityIndicator,Image,StyleSheet,Text,View,useWindowDimensions} from "react-native";
import {FontAwesome} from "@expo/vector-icons";
import {api} from "@/services/api";
import TVCinematicButton from "./TVCinematicButton";
import {TVFocusScope,TVFocusCell,TVFocusRow} from "./TVFocusScope";

type Props={title:string;mediaType?:string;poster?:string;recovering:boolean;onSearch:()=>void;onBack:()=>void};
const rows=[{key:"actions",count:2}];

// Stable TV-specific recovery layout. This component never selects a work or starts playback.
export default function TVCatalogRecovery({title,mediaType,poster,recovering,onSearch,onBack}:Props){
 const {width,height}=useWindowDimensions();
 const [failedPoster,setFailedPoster]=useState("");
 const art=poster&&/^https:\/\//i.test(poster)&&poster!==failedPoster?poster:undefined;
 const compact=width<900||height<=720;
 const posterWidth=compact?132:220;
 return <View style={[s.screen,{paddingHorizontal:compact?32:64,paddingVertical:compact?16:44}]}>
   <TVFocusScope rows={rows}>
     <View style={[s.panel,{maxWidth:1120,padding:compact?24:44}]}>
       <View style={[s.heading,compact&&{marginBottom:16}]}>
         <Text style={s.eyebrow}>推荐影片 · 信息确认</Text>
         <Text style={[s.headingTitle,compact&&{fontSize:26,marginTop:4}]} numberOfLines={2}>确认影片信息</Text>
       </View>
       <View style={[s.info,{columnGap:compact?24:40}]}>
         <View style={[s.poster,{width:posterWidth,height:posterWidth*1.5}]}>
           {art?<Image source={api.getImageSource(art)} resizeMode="cover" style={s.art} onError={()=>setFailedPoster(art)}/>:<FontAwesome name="film" size={44} color="#64748B"/>}
         </View>
         <View style={s.copy}>
           <Text style={[s.title,compact&&{fontSize:32}]} numberOfLines={2}>{title}</Text>
           <Text style={[s.meta,compact&&{marginTop:8}]}>{mediaType==="movie"?"电影":mediaType==="tv"?"剧集":"推荐影片"} · 年份待确认</Text>
           <View style={[s.status,compact&&{marginTop:16,padding:12,minHeight:96}]}>
             <View style={s.statusIcon}>
               {recovering?<ActivityIndicator color="#FFFFFF" size="small"/>:<FontAwesome name="info-circle" size={22} color="#94A3B8"/>}
             </View>
             <View style={s.statusText}>
               <Text style={s.statusTitle}>{recovering?"正在确认影片信息":"暂时无法确认影片信息"}</Text>
               <Text style={s.description} numberOfLines={3}>{recovering?"正在补齐上映年份，以区分同名作品。":"推荐信息缺少可靠年份，暂不自动匹配播放来源。"}</Text>
             </View>
           </View>
         </View>
       </View>
       <View style={[s.footer,compact&&{marginTop:18,paddingTop:16}]}>
         <Text style={[s.hint,compact&&{marginBottom:12}]}>也可以直接按片名搜索，并从结果中选择正确的作品。</Text>
         <TVFocusRow style={s.actions}>
           <TVFocusCell row="actions" index={0}><TVCinematicButton label="搜索并选择影片" primary preferred onPress={onSearch} style={s.search}/></TVFocusCell>
           <TVFocusCell row="actions" index={1}><TVCinematicButton label="返回" onPress={onBack} style={s.back}/></TVFocusCell>
         </TVFocusRow>
       </View>
     </View>
   </TVFocusScope>
 </View>;
}
const s=StyleSheet.create({
 screen:{flex:1,backgroundColor:"#0B0D13",alignItems:"center",justifyContent:"center"},
 panel:{width:"100%",borderRadius:26,backgroundColor:"rgba(20, 24, 34, 0.94)",borderWidth:1,borderColor:"rgba(255, 255, 255, 0.14)"},
 heading:{marginBottom:26},
 eyebrow:{color:"#94A3B8",fontSize:18,fontWeight:"600",letterSpacing:1},
 headingTitle:{color:"#FFFFFF",fontSize:34,fontWeight:"800",marginTop:8},
 info:{flexDirection:"row",alignItems:"center"},
 poster:{backgroundColor:"#191E2B",borderRadius:16,overflow:"hidden",alignItems:"center",justifyContent:"center",borderWidth:1,borderColor:"rgba(255,255,255,0.12)"},
 art:{width:"100%",height:"100%"},
 copy:{flex:1,minWidth:0},
 title:{fontSize:42,fontWeight:"800",color:"#FFFFFF"},
 meta:{fontSize:21,color:"#94A3B8",marginTop:12},
 status:{flexDirection:"row",alignItems:"flex-start",marginTop:24,padding:20,minHeight:112,borderRadius:18,backgroundColor:"rgba(255, 255, 255, 0.06)",borderWidth:1,borderColor:"rgba(255, 255, 255, 0.10)"},
 statusIcon:{width:32,height:28,alignItems:"center",justifyContent:"center",marginRight:10},
 statusText:{flex:1,minWidth:0},
 statusTitle:{fontSize:23,fontWeight:"700",color:"#F8FAFC",marginBottom:8},
 description:{color:"#CBD5E1",fontSize:20,lineHeight:29},
 footer:{borderTopWidth:1,borderTopColor:"rgba(255, 255, 255, 0.10)",marginTop:30,paddingTop:24},
 hint:{fontSize:20,lineHeight:28,color:"#94A3B8",marginBottom:20},
 actions:{flexDirection:"row",alignItems:"center",columnGap:20},
 search:{minWidth:240,minHeight:56},
 back:{minWidth:120,minHeight:56},
});
