import {verticalTarget,verticalMountedTarget,heroItems,supportedShelves,reconcileFocusNodes} from "../tvNavigation";
test("vertical focus works on uneven rows without geometric alignment",()=>{
  const rows=[{key:"hero",count:5},{key:"empty",count:0},{key:"resume",count:2},{key:"movies",count:9}];
  expect(verticalTarget(rows,{row:"hero",index:4},1)).toEqual({row:"resume",index:0});
  expect(verticalTarget(rows,{row:"hero",index:1},1)).toEqual({row:"resume",index:1});
  expect(verticalTarget(rows,{row:"movies",index:8},-1)).toEqual({row:"resume",index:0});
  expect(verticalTarget(rows,{row:"resume",index:1},-1)).toEqual({row:"hero",index:1});
  expect(verticalTarget(rows,{row:"movies",index:0},1)).toBeUndefined();
  expect(verticalTarget(rows,{row:"missing",index:0},1)).toBeUndefined();
});
test("recommendation rows only use server-advertised categories",()=>{
  const rows=supportedShelves({movie:["热门","豆瓣高分"],tv:["热门","纪录片"]});
  expect(rows.map(r=>r.key)).toEqual(["movie-hot","tv-hot","movie-high","documentary"]);
  expect(supportedShelves()).toEqual([]);
});
test("hero mixes movie, series and high-rated recommendations with stable deduplication",()=>{
  const item=(title:string,poster="poster")=>({title,poster});
  const result=heroItems({"movie-hot":[item("A"),item("B"),item("C")],
    "tv-hot":[item("D"),item("A"),item("E")],"movie-high":[item("F"),item("G",""),item("H")]});
  expect(result.map(i=>i.title)).toEqual(["A","D","F","B","C"]);
  expect(heroItems({})).toEqual([]);
});

test("native ref detach and reattach with unchanged handles does not publish another render",()=>{
  const prior={"nav:0":11,"nav:1":12};
  const live={...prior};
  delete (live as Partial<typeof live>)["nav:0"];
  live["nav:0"]=11;
  expect(reconcileFocusNodes(prior,live)).toBe(prior);
  expect(reconcileFocusNodes(prior,{"nav:0":11})).toEqual({"nav:0":11});
  expect(reconcileFocusNodes(prior,{"nav:0":21,"nav:1":12})).not.toBe(prior);
});

// Keep the existing exact workflow's focused regression lane inclusive of V2 policies.
import "../../__tests__/transientMetadataCache.test";
import "../../__tests__/tvMediaIdentity.test";
import "../../__tests__/tvResume.test";
import "../../__tests__/tvSourcePolicy.test";

import {catalogContinuation} from "../tvCatalogPolicy";
test("catalog stops before requesting an unsupported LibreTV page and reports the limit",()=>{
 expect(catalogContinuation(456,480,24,true,true)).toEqual({more:true,limited:false});
 expect(catalogContinuation(480,504,24,true,true)).toEqual({more:false,limited:true});
 expect(catalogContinuation(480,504,24,true,false)).toEqual({more:true,limited:false});
 expect(catalogContinuation(0,0,24,true,true)).toEqual({more:false,limited:false});
 expect(catalogContinuation(0,24,0,true,true)).toEqual({more:false,limited:false});
 expect(catalogContinuation(0,24,24,false,true)).toEqual({more:false,limited:false});
});

import {decodeMediaArtwork} from "../tvArtworkContract";
test("artwork contract rejects mismatched identity and external image origins",()=>{
 const base={status:"matched",tmdbId:12,mediaType:"movie",title:"Example",year:"2020"};
 expect(decodeMediaArtwork({...base,cast:[null,{name:"A",portrait:"https://image.tmdb.org/t/p/w185/a.jpg"},{name:"B",portrait:"https://other.example/a.jpg"}]},"movie","Example","2020").cast)
   .toEqual([{name:"A",character:undefined,portrait:"https://image.tmdb.org/t/p/w185/a.jpg"},{name:"B",character:undefined,portrait:undefined}]);
 expect(()=>decodeMediaArtwork(base,"tv","Example","2020")).toThrow("ARTWORK_IDENTITY_MISMATCH");
 expect(decodeMediaArtwork({status:"disabled"},"movie","Example","2020")).toEqual({status:"disabled"});
});

import {paletteFromPixels,neutralPalette} from "../tvArtworkPalette";
test("artwork palette follows real warm and cool pixels and ignores transparent borders",()=>{
 const red=paletteFromPixels([0,0,0,0,180,48,36,255,180,48,36,255,255,255,255,255]);
 const blue=paletteFromPixels([36,100,180,255,36,100,180,255]);
 expect(red.base).toBe("#52221d");
 expect(blue.base).toBe("#1d3552");
 expect(red.panel).not.toBe(blue.panel);
 expect(paletteFromPixels([0,0,0,0,255,255,255,255])).toEqual(neutralPalette);
 expect(paletteFromPixels([NaN,1,1,255])).toEqual(neutralPalette);
});
test("collapsed source row precedes the compact episode grid",()=>{
 const rows=[{key:"actions",count:3},{key:"source-controls",count:1},{key:"episode0",count:10},{key:"episode1",count:2}];
 expect(verticalTarget(rows,{row:"actions",index:2},1)).toEqual({row:"source-controls",index:0});
 expect(verticalTarget(rows,{row:"source-controls",index:0},1)).toEqual({row:"episode0",index:0});
 expect(verticalTarget(rows,{row:"episode0",index:8},1)).toEqual({row:"episode1",index:0});
});

// Resume/favorite routes use explicit record data, not fabricated progress on favorites.
test("favorite row can navigate back to the shared nav from a short row",()=>{
 const rows=[{key:"nav",count:8},{key:"favorites0",count:9},{key:"favorites1",count:1}];
 expect(verticalTarget(rows,{row:"favorites0",index:8},-1)).toEqual({row:"nav",index:0});
 expect(verticalTarget(rows,{row:"favorites0",index:8},1)).toEqual({row:"favorites1",index:0});
});

import {catalogOnFocus,posterChoice} from "../tvPresentationPolicy";
test("catalog keeps loaded pages on detail return and resumes only interrupted work",()=>{
 const loaded={key:"movie",next:48,more:true,loading:false,error:false,items:[1,2]};
 expect(catalogOnFocus(loaded,"movie")).toEqual({reset:false,loadAt:null});
 expect(catalogOnFocus({...loaded,loading:true},"movie")).toEqual({reset:false,loadAt:48});
 expect(catalogOnFocus(loaded,"tv")).toEqual({reset:true,loadAt:0});
 expect(catalogOnFocus({...loaded,items:[],next:0,more:false},"movie")).toEqual({reset:false,loadAt:null});
});
test("artwork fallback does not conflate independent poster failures",()=>{
 expect(posterChoice("tmdb","large","original",false,false)).toBe("tmdb");
 expect(posterChoice("tmdb","large","original",true,false)).toBe("large");
 expect(posterChoice("tmdb","large","original",true,true)).toBe("original");
 expect(posterChoice(undefined,"large","original",false,true)).toBe("original");
});

import {channelForFeed,channelFeed,channelAvailable} from "../tvChannels";
import {heroMinHeight} from "../tvPresentationPolicy";
test("channel identity is distinct from provider type and never falls back to another feed",()=>{
 expect(channelForFeed("tv","日本动画")).toBe("anime");
 expect(channelForFeed("tv","纪录片")).toBe("documentary");
 expect(channelForFeed("tv","国产剧")).toBe("tv");
 expect(channelFeed("anime")).toEqual({label:"动漫",type:"tv",tag:"日本动画"});
 expect(channelAvailable("documentary",{movie:["热门"],tv:["热门"]})).toBe(false);
 expect(channelAvailable("tv",{movie:[],tv:["热门"]})).toBe(true);
});
test("portrait-only hero is smaller than a loaded landscape hero",()=>{
 expect(heroMinHeight(1080,false)).toBe(562);
 expect(heroMinHeight(1080,true)).toBe(756);
 expect(heroMinHeight(1080,false,true)).toBeLessThan(heroMinHeight(1080,true,true));
});

import {appendCatalogPage,nearCatalogEnd,CatalogProgress,catalogAutoFill} from "../tvCatalogPaging";
test("catalog continues short legacy pages and stops on explicit empty page",()=>{
 const blank:CatalogProgress<{id:string;title:string}>={items:[],next:0,more:true,noGrowth:0};
 const page=appendCatalogPage(blank,0,{list:[{id:"1",title:"one"}],nextStart:1,hasMore:false},true);
 expect(page.more).toBe(true);expect(page.next).toBe(1);
 expect(appendCatalogPage(page,1,{list:[],nextStart:25,hasMore:false},true).endReason).toBe("empty");
});
test("catalog pins provider, rejects stalled cursors, bounds duplicate pages",()=>{
 const blank:CatalogProgress<{id:string;title:string}>={items:[],next:0,more:true,noGrowth:0};
 const item={id:"1",title:"one"};
 const a=appendCatalogPage(blank,0,{list:[item],nextStart:1,pagination:2,provider:"mobile",hasMore:true},true);
 expect(()=>appendCatalogPage(a,1,{list:[item],nextStart:2,pagination:2,provider:"legacy",hasMore:true},true)).toThrow("CATALOG_PROVIDER_CHANGED");
 expect(()=>appendCatalogPage(a,1,{list:[item],nextStart:1,pagination:2,provider:"mobile"},true)).toThrow("INVALID_CATALOG_CURSOR");
 const b=appendCatalogPage(a,1,{list:[item],nextStart:2,pagination:2,provider:"mobile",hasMore:true},true);
 const c=appendCatalogPage(b,2,{list:[item],nextStart:3,pagination:2,provider:"mobile",hasMore:true},true);
 expect(c.items).toEqual([item]);expect(c.endReason).toBe("duplicate");
 expect(appendCatalogPage(a,480,{list:[{id:"2",title:"two"}],nextStart:481,pagination:2,provider:"mobile",hasMore:false,endReason:"limit"},true).endReason).toBe("limit");
});
test("prefetch begins in the final two rows",()=>{
 expect(nearCatalogEnd(2,5)).toBe(false);expect(nearCatalogEnd(3,5)).toBe(true);
 expect(nearCatalogEnd(0,0)).toBe(false);
});

test("catalog limits unattended initial requests and continues one duplicate page",()=>{
 expect(catalogAutoFill(24,0,1)).toBe(true);
 expect(catalogAutoFill(24,0,12)).toBe(false);
 expect(catalogAutoFill(72,1,4)).toBe(true);
 expect(catalogAutoFill(72,0,4)).toBe(false);
});
test("stable paging rejects contradictory terminal metadata and version changes",()=>{
 const blank:CatalogProgress<{id:string;title:string}>={items:[],next:0,more:true,noGrowth:0};
 expect(()=>appendCatalogPage(blank,0,{list:[],nextStart:0,pagination:2,provider:"mobile",hasMore:true},true)).toThrow("INVALID_CATALOG_END");
 const item={id:"1",title:"one"};
 expect(()=>appendCatalogPage(blank,0,{list:[item],nextStart:25,pagination:2,provider:"mobile",hasMore:true},true)).toThrow("INVALID_CATALOG_CURSOR");
 const old=appendCatalogPage(blank,0,{list:[item],nextStart:1,hasMore:false},true);
 expect(()=>appendCatalogPage(old,1,{list:[item],nextStart:2,pagination:2,provider:"mobile",hasMore:true},true)).toThrow("CATALOG_CONTRACT_CHANGED");
});

import {continueSpecialty,catalogRequestKey} from "../tvCatalogPaging";
test("specialty switches only on mobile empty, retaining items across legacy offset zero",()=>{
 const blank:CatalogProgress<{id:string;title:string}>={items:[],next:0,more:true,noGrowth:0};
 const primary=Array.from({length:21},(_,i)=>({id:String(i+1),title:"mobile "+i}));
 const mobile=appendCatalogPage(blank,0,{list:primary,nextStart:21,pagination:2,provider:"mobile",hasMore:true},true);
 const end=appendCatalogPage(mobile,21,{list:[],nextStart:21,pagination:2,provider:"mobile",hasMore:false,endReason:"empty"},true);
 const secondary=continueSpecialty(end,"anime",true);
 expect(secondary.provider).toBe("legacy");expect(secondary.next).toBe(0);expect(secondary.more).toBe(true);
 const legacy=Array.from({length:24},(_,i)=>({id:String(i+11),title:"legacy "+i}));
 const combined=appendCatalogPage(secondary,0,{list:legacy,nextStart:24,pagination:2,provider:"legacy",hasMore:true},true);
 expect(combined.items).toHaveLength(34);
 expect(combined.items.slice(0,21)).toEqual(primary);
 expect(combined.next).toBe(24);
 expect(continueSpecialty(end,"documentary",true).provider).toBe("legacy");
 expect(continueSpecialty(end,"movie",true)).toBe(end);
 expect(continueSpecialty(end,"tv",true)).toBe(end);
 expect(continueSpecialty(end,"anime",false)).toBe(end);
 const done=appendCatalogPage(combined,24,{list:[],nextStart:24,pagination:2,provider:"legacy",hasMore:false,endReason:"empty"},true);
 expect(continueSpecialty(done,"anime",true)).toBe(done);
 expect(catalogRequestKey(1,0,"mobile")).not.toBe(catalogRequestKey(1,0,"legacy"));
 expect(catalogRequestKey(1,0)).not.toBe(catalogRequestKey(1,0,"legacy"));
});
test("observed specialty coverage is reproducible with distinct independent offsets",()=>{
 for(const [channel,primaryCount,overlap,expected] of [["anime",21,11,130],["documentary",24,0,144]] as const){
  const blank:CatalogProgress<{id:string;title:string}>={items:[],next:0,more:true,noGrowth:0};
  const items=(start:number,n:number)=>Array.from({length:n},(_,i)=>({id:String(start+i),title:"fixture "+(start+i)}));
  let state=appendCatalogPage(blank,0,{list:items(1,primaryCount),nextStart:primaryCount,pagination:2,provider:"mobile",hasMore:true},true);
  state=continueSpecialty(appendCatalogPage(state,primaryCount,{list:[],nextStart:primaryCount,pagination:2,provider:"mobile",hasMore:false,endReason:"empty"},true),channel,true);
  const legacy=[...items(1,overlap),...items(primaryCount+1,120-overlap)];
  for(let offset=0;offset<120;offset+=24){
   state=continueSpecialty(appendCatalogPage(state,offset,{list:legacy.slice(offset,offset+24),nextStart:offset+24,pagination:2,provider:"legacy",hasMore:true},true),channel,true);
  }
  expect(state.items.length).toBe(expected);expect(state.more).toBe(true);
 }
});

test("virtualized adjacent row falls back only within that row or to native traversal",()=>{
 const rows=[{key:"a",count:8},{key:"b",count:8},{key:"c",count:8}];
 expect(verticalMountedTarget(rows,{row:"a",index:6},1,{"b:0":10,"b:6":16})).toBe(16);
 expect(verticalMountedTarget(rows,{row:"a",index:6},1,{"b:1":11,"c:6":26})).toBe(11);
 expect(verticalMountedTarget(rows,{row:"a",index:6},1,{"c:6":26})).toBeUndefined();
});

import {nativePlayerAction} from "../tvPlayerRemotePolicy";
test("native tvOS remote routes ended taps and began long presses exactly once",()=>{
  for(const event of ["select","left","right","longLeft","longRight","up","down"]){
    const phase=event.startsWith("long")?0:1;
    expect(nativePlayerAction(event,phase,true,false,false)).toBe("none");
    expect(nativePlayerAction(event,phase,true,true,true)).toBe("none");
  }
  expect(nativePlayerAction("select",1,false,false,false)).toBe("none");
  expect(nativePlayerAction("down",1,false,false,false)).toBe("show");
  expect(nativePlayerAction("up",1,false,false,false)).toBe("show");
  expect(nativePlayerAction("right",1,false,false,false)).toBe("seekForward");
  expect(nativePlayerAction("left",1,true,true,false)).toBe("seekBackward");
  expect(nativePlayerAction("right",0,true,true,false)).toBe("none");
  expect(nativePlayerAction("longRight",0,true,true,false)).toBe("seekForward");
  expect(nativePlayerAction("longRight",1,true,true,false)).toBe("none");
  expect(nativePlayerAction("playPause",1,true,false,false)).toBe("toggle");
  expect(nativePlayerAction("playPause",1,true,false,true)).toBe("none");
  expect(nativePlayerAction("swipeRight",undefined,true,false,false)).toBe("none");
});
