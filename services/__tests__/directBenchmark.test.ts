jest.mock("@react-native-async-storage/async-storage",()=>({getItem:jest.fn(async()=>null),setItem:jest.fn(async()=>{}),removeItem:jest.fn(async()=>{})}));
jest.mock("../storageConfig",()=>({storageConfig:{scope:"test",scopedKey:(key:string)=>"test:"+key}}));
jest.mock("../api",()=>({api:{isLibreTV:true,baseURL:"https://tv.example.org/orion"}}));
jest.mock("react-native",()=>({Platform:{isTV:true},NativeModules:{OrionDirectProbe:{sample:jest.fn()}}}));

import {benchmarkDirect,createDirectBenchmarkSession,parsePlaylist,safeDirectURL,sampleLabel,sourceSampleKey} from "../directBenchmark";
import {NativeModules} from "react-native";
import {rankDirect} from "../../hooks/useDirectSamples";
import {api,type SearchResult} from "../api";
test("direct samples never use the proxy endpoint or a private literal address",()=>{
  for(const url of ["http://cdn.example.com/a.m3u8","https://127.0.0.1/a.m3u8",
    "https://10.0.0.3/a.m3u8","https://user:pass@cdn.example.com/a.m3u8",
    "https://cdn.example.com/media-proxy?x=1","https://cdn.example.com/orion/api/play",
    "https://tv.local/a.m3u8","https://cdn.example.com:8443/a.m3u8"])
    expect(safeDirectURL(url)).toBeUndefined();
  expect(safeDirectURL("https://cdn.example.com/a.m3u8")).toBe("https://cdn.example.com/a.m3u8");
});
test("HLS master selects a real HD variant and media playlist selects a content segment",()=>{
  const master="#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10000000,RESOLUTION=3840x2160\n4k.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080\nhd/index.m3u8";
  expect(parsePlaylist(master,"https://cdn.example.com/root/main.m3u8")).toEqual({
    url:"https://cdn.example.com/root/hd/index.m3u8",resolution:"1080P",kind:"playlist"});
  const media="#EXTM3U\n"+[0,1,2,3,4,5].map(i=>"#EXTINF:6,\n"+i+".ts").join("\n");
  expect(parsePlaylist(media,"https://cdn.example.com/root/hd/index.m3u8")).toEqual({
    url:"https://cdn.example.com/root/hd/3.ts",kind:"segment"});
  expect(()=>parsePlaylist("<html>error</html>","https://cdn.example.com/a")).toThrow();
  expect(()=>parsePlaylist("#EXTM3U\n#EXTINF:6,\nhttp://127.0.0.1/private.ts","https://cdn.example.com/a")).toThrow();
});
test("speed display distinguishes actual sampled throughput from failure and small samples",()=>{
  expect(sampleLabel({status:"ok",speedMBps:2.5,responseMs:100,resolution:"1080P",at:1})).toBe("1080P · 100ms · 2.50 MB/s");
  expect(sampleLabel({status:"ok",responseMs:120,at:1})).toBe("120ms · 样本过小");
  expect(sampleLabel({status:"failed",at:1})).toBe("直连失败");
  expect(sampleLabel({status:"unavailable",at:1})).toBe("无 HTTPS 直连");
});

const directItem=(id:string)=>({source:"test",id,title:"fixture",episodes:["https://cdn.example.com/"+id+".mp4"],directEpisodes:["https://cdn.example.com/"+id+".mp4"]} as SearchResult);
test("new visit or manual refresh samples again; discovery updates reuse same session",async()=>{
 const native=NativeModules.OrionDirectProbe.sample as jest.Mock;
 native.mockReset().mockResolvedValue({bytes:196608,elapsedMs:100,responseMs:20,url:"https://cdn.example.com/a.mp4"});
 const item=directItem("a"),first=createDirectBenchmarkSession();
 await Promise.all([benchmarkDirect(item,0,undefined,first),benchmarkDirect(item,0,undefined,first)]);
 await benchmarkDirect(item,0,undefined,first);
 expect(native).toHaveBeenCalledTimes(1);
 await benchmarkDirect(item,0,undefined,createDirectBenchmarkSession());
 expect(native).toHaveBeenCalledTimes(2);
});
test("rejects configured API origin on direct URLs and post-redirect sample URLs",async()=>{
 expect(safeDirectURL(new URL("/clip.mp4",api.baseURL).href)).toBeUndefined();
 const native=NativeModules.OrionDirectProbe.sample as jest.Mock;
 native.mockReset().mockResolvedValue({bytes:196608,elapsedMs:80,responseMs:15,url:new URL("/clip.mp4",api.baseURL).href});
 const res=await benchmarkDirect(directItem("hop"),0,undefined,createDirectBenchmarkSession());
 expect(res.status).toBe("failed");
});
test("direct sorting updates with fresh results and leaves unsampled and failed sources behind",()=>{
 const a=directItem("a"),b=directItem("b"),c=directItem("c"),d=directItem("d"),e=directItem("e");
 const at=Date.now(),samples={
  [sourceSampleKey(a)]:{status:"ok" as const,speedMBps:1,responseMs:20,at},
  [sourceSampleKey(b)]:{status:"ok" as const,speedMBps:5,responseMs:40,at},
  [sourceSampleKey(d)]:{status:"failed" as const,at},
  [sourceSampleKey(e)]:{status:"ok" as const,responseMs:10,at}};
 expect(rankDirect([a,c,d,e,b],samples,0)).toEqual([b,a,e,c,d]);
 expect(rankDirect([a,c,d,e,b],{...samples,[sourceSampleKey(c)]:{status:"ok",speedMBps:8,at}},0)).toEqual([c,b,a,e,d]);
});

test("cancelled native probe releases the slot and is not cached",async()=>{
 const bridge=NativeModules.OrionDirectProbe;
 let rejectPending!:(e:Error)=>void;
 bridge.sampleCancelable=jest.fn(()=>new Promise((_resolve,reject)=>{rejectPending=reject;}));
 bridge.cancelSample=jest.fn(()=>rejectPending(Error("cancelled")));
 const c=new AbortController(),session=createDirectBenchmarkSession(),item=directItem("cancel");
 try{
   const pending=benchmarkDirect(item,0,c.signal,session);
   c.abort();
   await expect(pending).resolves.toMatchObject({status:"unavailable"});
   expect(bridge.cancelSample).toHaveBeenCalledTimes(1);
   expect(session.memory.size).toBe(0);expect(session.inflight.size).toBe(0);
 }finally{delete bridge.sampleCancelable;delete bridge.cancelSample;}
});
