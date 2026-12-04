jest.mock("@react-native-async-storage/async-storage",()=>({getItem:jest.fn(async()=>null),setItem:jest.fn(async()=>{}),removeItem:jest.fn(async()=>{})}));
jest.mock("../storageConfig",()=>({storageConfig:{scope:"test",scopedKey:(key:string)=>"test:"+key}}));
jest.mock("../api",()=>({api:{isLibreTV:true}}));

import {parsePlaylist,safeDirectURL,sampleLabel} from "../directBenchmark";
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
