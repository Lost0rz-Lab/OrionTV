// LibreTV /douban-catalog currently accepts a maximum starting offset of 480.
// This is a server contract limit, not a claim that the upstream catalog is exhausted.
export function catalogContinuation(start:number,next:number,count:number,upstreamMore:boolean,libreTV:boolean){
 const valid=Number.isSafeInteger(next)&&next>start&&count>0&&upstreamMore;
 const limited=valid&&libreTV&&next>480;
 return {more:valid&&!limited,limited};
}
