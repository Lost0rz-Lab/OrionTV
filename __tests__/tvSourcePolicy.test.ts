import {chooseMeasuredSource,exactPlaybackIdentity,exactPlaybackEpisodes,freshSample} from "../utils/tvSourcePolicy";
const a={source:"a",id:"1",title:"作品",year:"2026",type_name:"国产剧",episodes:["a1","a2"]};
const b={...a,source:"b",id:"2",episodes:["b1","b2"]},now=1000000;
test("measured recommendation requires matching work, episode and fresh throughput",()=>{
 const get=(x:typeof a,i:number)=>({status:"ok",speedMBps:x.source==="b"&&i===1?8:1,at:now});
 expect(chooseMeasuredSource(a,[a,b],1,get,now)).toBe(b);
 expect(chooseMeasuredSource(a,[{...b,year:"2025"}],1,get,now)).toBeUndefined();
 expect(chooseMeasuredSource(a,[{...b,episodes:["b1"]}],1,get,now)).toBeUndefined();
 expect(chooseMeasuredSource(a,[b],2,get,now)).toBeUndefined();
 expect(chooseMeasuredSource(a,[b],1,()=>({status:"ok",speedMBps:9,at:now-600000}),now)).toBeUndefined();
 expect(chooseMeasuredSource(a,[b],1,()=>({status:"ok",at:now}),now)).toBeUndefined();
 expect(freshSample({status:"ok",at:now+1},now)).toBe(false);
});
test("same title is insufficient for cached playback",()=>{
 expect(exactPlaybackIdentity(a,"a","1","作品")).toBe(true);
 expect(exactPlaybackIdentity(a,"b","1","作品")).toBe(false);
 expect(exactPlaybackIdentity(a,"a","2","作品")).toBe(false);
});

test("same-source different-id episodes are never used for exact playback",()=>{
 const other={...a,id:"9",episodes:["other1","other2"]};
 expect(exactPlaybackEpisodes(a,"a","1","作品")).toBe(a.episodes);
 expect(exactPlaybackEpisodes(other,"a","1","作品")).toEqual([]);
 expect(exactPlaybackEpisodes(a,"a","1","其他")).toEqual([]);
 expect(exactPlaybackEpisodes(null,"a","1","作品")).toEqual([]);
});

test("explicit equivalent categories share the measured recommendation policy",()=>{
 const movie={...a,type_name:"电影",episodes:["a1"]};
 const other={...b,type_name:"剧情片",episodes:["b1"]};
 expect(chooseMeasuredSource(movie,[other],0,()=>({status:"ok",speedMBps:8,at:now}),now)).toBe(other);
 expect(chooseMeasuredSource(movie,[{...other,type_name:""}],0,()=>({status:"ok",speedMBps:8,at:now}),now)).toBeUndefined();
});
