export type NativePlayerAction="none"|"show"|"toggle"|"seekBackward"|"seekForward";
export function nativePlayerAction(event:string,keyAction:number|undefined,controls:boolean,progress:boolean,modal:boolean):NativePlayerAction {
  if(modal)return "none";
  // RNTV 0.74 tap recognizers emit only Ended (1); long presses
  // emit Began (0) and Ended (1). Act exactly once per gesture.
  const long=event.startsWith("long");
  if(long?keyAction!==0:keyAction!==undefined&&keyAction!==1)return "none";
  // Select is dispatched by the focused native Pressable, never a second global action.
  if(event==="playPause")return "toggle";
  if(!controls&&(event==="down"||event==="up"))return "show";
  if(controls&&!progress)return "none";
  if(event==="left"||event==="longLeft")return "seekBackward";
  if(event==="right"||event==="longRight")return "seekForward";
  return "none";
}
