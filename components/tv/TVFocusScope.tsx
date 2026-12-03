import React,{createContext,useCallback,useContext,useMemo,useState} from "react";
import {findNodeHandle,Platform,TVFocusGuideView,View,ViewProps} from "react-native";
import {FocusRow,FocusSlot,slotKey,verticalTarget} from "@/utils/tvNavigation";

type Registry={rows:FocusRow[];nodes:Record<string,number>;register:(key:string,tag:number|null)=>void};
const Scope=createContext<Registry|null>(null);
const Slot=createContext<FocusSlot|null>(null);

// Keep native handles in a screen-local registry, never share across routes.
export function TVFocusScope({rows,children}:{rows:FocusRow[];children:React.ReactNode}) {
  const [nodes,setNodes]=useState<Record<string,number>>({});
  const register=useCallback((key:string,tag:number|null)=>{
    setNodes(prev=>{
      if(tag===null){if(!(key in prev))return prev;const next={...prev};delete next[key];return next;}
      return prev[key]===tag?prev:{...prev,[key]:tag};
    });
  },[]);
  const value=useMemo(()=>({rows,nodes,register}),[rows,nodes,register]);
  return <Scope.Provider value={Platform.isTV?value:null}>{children}</Scope.Provider>;
}
export function TVFocusCell({row,index,children}:{row:string;index:number;children:React.ReactNode}) {
  const slot=useMemo(()=>({row,index}),[row,index]);
  return <Slot.Provider value={slot}>{children}</Slot.Provider>;
}
export function useTVFocusTarget(forwarded?:React.ForwardedRef<View>) {
  const registry=useContext(Scope),slot=useContext(Slot);
  const register=registry?.register;
  const key=slot?slotKey(slot):undefined;
  const ref=useCallback((view:View|null)=>{
    if(key && register)register(key,view?findNodeHandle(view):null);
    if(typeof forwarded==="function")forwarded(view);
    else if(forwarded)forwarded.current=view;
  },[key,register,forwarded]);
  const target=(direction:-1|1)=>{
    if(!registry||!slot)return undefined;
    const next=verticalTarget(registry.rows,slot,direction);
    return next?registry.nodes[slotKey(next)]:undefined;
  };
  return {ref,nextFocusUp:target(-1),nextFocusDown:target(1)};
}
// A full-width native focus guide covers gaps in incomplete rows. Directional
// destinations on each real Pressable additionally route to the intended cell.
export function TVFocusRow({children,style,...props}:ViewProps) {
  if(!Platform.isTV||!TVFocusGuideView)return <View style={style} {...props}>{children}</View>;
  return <TVFocusGuideView autoFocus style={style} {...props}>{children}</TVFocusGuideView>;
}
