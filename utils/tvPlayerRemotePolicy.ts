export type NativePlayerAction="none"|"show"|"toggle"|"seekBackward"|"seekForward";
export function nativePlayerAction(event:string,keyAction:number|undefined,controls:boolean,progress:boolean,modal:boolean):NativePlayerAction {
  if(modal||keyAction===1)return "none";
  // Select is dispatched by the focused native Pressable, never a second global action.
  if(event==="playPause")return "toggle";
  if(!controls&&(event==="down"||event==="up"))return "show";
  if(controls&&!progress)return "none";
  if(event==="left"||event==="longLeft")return "seekBackward";
  if(event==="right"||event==="longRight")return "seekForward";
  return "none";
}
