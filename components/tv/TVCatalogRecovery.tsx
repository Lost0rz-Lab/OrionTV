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
     <View style={[s.panel,{maxWidth:1100,padding:compact?24:44}]}>
       <View style={[s.heading,compact&&{marginBottom:16}]}>
         <Text style={s.eyebrow}>推荐影片 · 信息确认</Text>
         <Text style={[s.headingTitle,compact&&{fontSize:26,marginTop:4}]} numberOfLines={2}>确认影片信息</Text>
       </View>
       <View style={[s.info,{columnGap:compact?24:40}]}>
         <View style={[s.poster,{width:posterWidth,height:posterWidth*1.5}]}>
           {art?<Image source={api.getImageSource(art)} resizeMode="cover" style={s.art} onError={()=>setFailedPoster(art)}/>:<FontAwesome name="film" size={44} color="#767e8c"/>}
         </View>
         <View style={s.copy}>
           <Text style={[s.title,compact&&{fontSize:32}]} numberOfLines={2}>{title}</Text>
           <Text style={[s.meta,compact&&{marginTop:8}]}>{mediaType==="movie"?"电影":mediaType==="tv"?"剧集":"推荐影片"} · 年份待确认</Text>
           <View style={[s.status,compact&&{marginTop:16,padding:12,minHeight:96}]}>
             <View style={s.statusIcon}>
               {recovering?<ActivityIndicator color="#e3e7ee" size="small"/>:<FontAwesome name="info-circle" size={22} color="#bbc2cd"/>}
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
 screen:{flex:1,backgroundColor:"#10131a",alignItems:"center",justifyContent:"center"},
 panel:{width:"100%",borderRadius:24,backgroundColor:"#1a1f28",borderWidth:1,borderColor:"#323945"},
 heading:{marginBottom:26},
 eyebrow:{color:"#a4adbb",fontSize:17,fontWeight:"500",letterSpacing:1},
 headingTitle:{color:"#f4f5f7",fontSize:32,fontWeight:"600",marginTop:8},
 info:{flexDirection:"row",alignItems:"center"},
 poster:{backgroundColor:"#242c38",borderRadius:14,overflow:"hidden",alignItems:"center",justifyContent:"center"},
 art:{width:"100%",height:"100%"},
 copy:{flex:1,minWidth:0},
 title:{fontSize:42,fontWeight:"700",color:"#f4f5f7"},
 meta:{fontSize:19,color:"#a4adbb",marginTop:12},
 status:{flexDirection:"row",alignItems:"flex-start",marginTop:24,padding:18,minHeight:112,borderRadius:14,backgroundColor:"#242b36"},
 statusIcon:{width:32,height:28,alignItems:"center",justifyContent:"center",marginRight:10},
 statusText:{flex:1,minWidth:0},
 statusTitle:{fontSize:22,fontWeight:"600",color:"#e8ebf1",marginBottom:8},
 description:{color:"#b8c0cc",fontSize:18,lineHeight:26},
 footer:{borderTopWidth:1,borderTopColor:"#363d49",marginTop:30,paddingTop:24},
 hint:{fontSize:18,lineHeight:26,color:"#b8c0cc",marginBottom:20},
 actions:{flexDirection:"row",alignItems:"center",columnGap:24},
 search:{minWidth:240,minHeight:56},
 back:{minWidth:120,minHeight:56},
});
