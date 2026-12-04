export type Candidate={source:string;id:string|number;title:string;year?:string;type_name?:string;episodes:string[]};
export type Sample={status:string;speedMBps?:number;responseMs?:number;at:number};
export const DIRECT_SAMPLE_TTL=600000;
export function freshSample(s:Sample|undefined,now=Date.now()){return !!s&&Number.isFinite(s.at)&&s.at<=now&&now-s.at<DIRECT_SAMPLE_TTL;}
export function chooseMeasuredSource<T extends Candidate>(selected:T|undefined,items:T[],index:number,getSample:(x:T,index:number)=>Sample|undefined,now=Date.now()):T|undefined{
 if(!selected||!selected.year||!selected.type_name||!Number.isInteger(index)||index<0)return;
 return items.filter(x=>x.title===selected.title&&x.year===selected.year&&x.type_name===selected.type_name&&x.episodes.length===selected.episodes.length&&!!x.episodes[index])
 .map(item=>({item,sample:getSample(item,index)}))
 .filter(x=>freshSample(x.sample,now)&&x.sample?.status==="ok"&&Number.isFinite(x.sample.speedMBps)&&x.sample.speedMBps!>0)
 .sort((a,b)=>b.sample!.speedMBps!-a.sample!.speedMBps!||(a.sample!.responseMs??Infinity)-(b.sample!.responseMs??Infinity))[0]?.item;
}
export function exactPlaybackIdentity(x:{source:string;id:string|number;title:string}|null|undefined,source:string,id:string,title:string){return !!x&&x.source===source&&String(x.id)===String(id)&&x.title===title;}

// Read episodes only from the exact selected record, never the first record sharing its source.
export function exactPlaybackEpisodes(x:{source:string;id:string|number;title:string;episodes:string[]}|null|undefined,source:string,id:string,title:string):string[]{
 return x&&exactPlaybackIdentity(x,source,id,title)&&Array.isArray(x.episodes)?x.episodes:[];
}
