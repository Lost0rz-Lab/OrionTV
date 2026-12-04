import React from "react";
import {Pressable,StyleSheet,Text,View,ViewStyle,StyleProp} from "react-native";
import {useTVFocusTarget} from "./TVFocusScope";

export default function TVCinematicButton({label,onPress,primary=false,selected=false,preferred=false,disabled=false,style,children,onFocus}:{label:string;onPress:()=>void;primary?:boolean;selected?:boolean;preferred?:boolean;disabled?:boolean;style?:StyleProp<ViewStyle>;children?:React.ReactNode;onFocus?:()=>void}){
 const target=useTVFocusTarget();
 return <Pressable {...target} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} hasTVPreferredFocus={preferred&&!disabled}
   onPress={onPress} onFocus={onFocus} style={({focused})=>[s.button,primary&&s.primary,selected&&s.selected,style,focused&&(children?s.cardFocused:s.focused),disabled&&s.disabled]}>
   {({focused})=>children||<Text numberOfLines={1} style={[s.text,(focused||primary)&&s.dark]}>{label}</Text>}
 </Pressable>;
}
const s=StyleSheet.create({button:{minHeight:48,minWidth:96,paddingHorizontal:20,paddingVertical:12,borderRadius:22,borderWidth:2,borderColor:"transparent",backgroundColor:"rgba(255,255,255,.13)",alignItems:"center",justifyContent:"center"},primary:{backgroundColor:"#ededf0"},selected:{borderColor:"#aaa"},focused:{backgroundColor:"#fff",borderColor:"#fff",transform:[{scale:1.04}]},cardFocused:{borderColor:"#fff",transform:[{scale:1.04}]},disabled:{opacity:.4},text:{color:"#f4f4f4",fontSize:19,fontWeight:"600"},dark:{color:"#121216"}});
