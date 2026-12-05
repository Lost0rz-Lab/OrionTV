import { api, SearchResult } from "../../services/api";
import detail from "../detailStore";
import {FavoriteManager} from "../../services/storage";
import {createSelectionHandoff} from "../../services/tvSelectionHandoff";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true, default: { setItem: jest.fn(), getItem: jest.fn() }
}));
jest.mock("../settingsStore", () => ({
  useSettingsStore: { getState: () => ({videoSource:{enabledAll:true,sources:{}}}) }
}));
jest.mock("../../services/storage", () => ({
  FavoriteManager: {isFavorited:jest.fn(async () => false),toggle:jest.fn(async()=>true)}
}));
jest.mock("../../utils/Logger", () => ({
  __esModule:true,default:{withTag:()=>({info:jest.fn(),warn:jest.fn(),error:jest.fn()})}
}));
const movie = (source: string, title = "Test", year = "2024", id = source): SearchResult & {id: string} => ({
  id,source,title,year,type_name:"电影",source_name:source,poster:"",
  episodes:["https://tv.example.org/orion/api/play?source="+source]
});
beforeEach(() => {api.setBaseUrl("https://tv.example.org/orion");});
afterEach(() => {detail.getState().abort();jest.restoreAllMocks();jest.useRealTimers();});

test("first playable batch renders detail before later sources resolve and preserves the user's selection", async () => {
  let progress!: (items: SearchResult[]) => void;
  let finish!: (r:{results:SearchResult[];partial?:boolean}) => void;
  jest.spyOn(api,"searchVideos").mockImplementation((_q,_s,callback) => {
    progress=callback!;
    return new Promise(resolve=>{finish=resolve;});
  });
  const work=detail.getState().init("Test","douban");
  const a=movie("a"), b=movie("b"), c=movie("c");
  progress([a]);
  expect(detail.getState().loading).toBe(false);
  expect(detail.getState().detail?.source).toBe("a");
  expect(detail.getState().allSourcesLoaded).toBe(false);
  progress([a,b,movie("wrong","Test","1999")]);
  await detail.getState().setDetail(b);
  finish({results:[a,b,c,movie("wrong","Test","1999")]});
  await work;
  expect(detail.getState().searchResults.map(x=>x.source)).toEqual(["a","b","c"]);
  expect(detail.getState().detail?.source).toBe("b");
  expect(detail.getState().allSourcesLoaded).toBe(true);
});
test("leaving and reopening ignores late progress from the old request and clears failed sources", async () => {
  let oldProgress!: (items:SearchResult[])=>void;
  let finishOld!: (r:{results:SearchResult[]})=>void;
  const search=jest.spyOn(api,"searchVideos");
  search.mockImplementationOnce((_q,_s,callback)=> {
    oldProgress=callback!;
    return new Promise(resolve=>{finishOld=resolve;});
  }).mockImplementationOnce(async(_q,_s,callback)=>{
    const result=movie("new","New");
    callback?.([result]);return {results:[result]};
  });
  const old=detail.getState().init("Test","douban");
  oldProgress([movie("old")]);
  detail.getState().markSourceAsFailed("old","network");
  await detail.getState().init("New","douban");
  await old;
  oldProgress([movie("old")]);finishOld({results:[movie("old")]});
  await Promise.resolve();
  expect(detail.getState().detail?.title).toBe("New");
  expect(detail.getState().failedSources.size).toBe(0);
});
test("timeout preserves already confirmed sources instead of returning to a blank loading screen", async () => {
  jest.useFakeTimers();
  jest.spyOn(api,"searchVideos").mockImplementation((_q,_s,progress)=>{
    progress?.([movie("a")]);
    return new Promise(()=>{});
  });
  const work=detail.getState().init("Test","douban");
  await jest.advanceTimersByTimeAsync(30000);
  await work;
  expect(detail.getState().detail?.source).toBe("a");
  expect(detail.getState().loading).toBe(false);
  expect(detail.getState().allSourcesLoaded).toBe(true);
  expect(detail.getState().sourceSearchPartial).toBe(true);
  expect(detail.getState().error).toBeNull();
});
test("timeout without confirmed sources shows a retryable failure", async () => {
  jest.useFakeTimers();
  jest.spyOn(api,"searchVideos").mockImplementation(()=>new Promise(()=>{}));
  const work=detail.getState().init("Test","douban");
  await jest.advanceTimersByTimeAsync(30000);
  await work;
  expect(detail.getState().loading).toBe(false);
  expect(detail.getState().error).toContain("超时");
});
test("exact source detail renders before discovery and does not substitute a different year", async () => {
  const a=movie("a","Test","2024","42");
  jest.spyOn(api,"getVideoDetail").mockResolvedValue({...a,id:"42"});
  let started!:()=>void;
  const ready=new Promise<void>(resolve=>{started=resolve});
  let finish!: (r:{results:SearchResult[]})=>void;
  jest.spyOn(api,"searchVideos").mockImplementation(()=>new Promise(resolve=>{finish=resolve;started();}));
  const work=detail.getState().init("Test","a","42");
  await ready;
  expect(detail.getState().detail?.id).toBe("42");
  expect(detail.getState().loading).toBe(false);
  finish({results:[movie("wrong","Test","1999"),movie("b")]});
  await work;
  expect(detail.getState().searchResults.map(x=>x.source)).toEqual(["a","b"]);
});

test("catalog only accepts explicit matching type/year and merges equivalent movie categories",async()=>{
 const a=movie("a"),b={...movie("b"),type_name:"剧情片"},unknown={...movie("unknown"),type_name:undefined},series={...movie("series"),type_name:"国产剧"};
 jest.spyOn(api,"searchVideos").mockResolvedValue({results:[unknown,series,a,b,movie("old","Test","1999")]});
 await detail.getState().init("Test","douban",undefined,{title:"Test",year:"2024",type:"movie"});
 expect(detail.getState().searchResults.map(x=>x.source)).toEqual(["a","b"]);
});
test("exact work selection rejects mismatched detail instead of falling back by title",async()=>{
 jest.spyOn(api,"getVideoDetail").mockResolvedValue(movie("a","Test","1999","42"));
 const search=jest.spyOn(api,"searchVideos");
 await detail.getState().init("Test","a","42",{title:"Test",year:"2024",type:"movie"});
 expect(detail.getState().detail).toBeNull();
 expect(detail.getState().error).toContain("身份不一致");
 expect(search).not.toHaveBeenCalled();
});

test("unconfirmed search candidate stays source-pinned even when exact detail adds metadata",async()=>{
 const a=movie("a","Test","2024","42");
 jest.spyOn(api,"getVideoDetail").mockResolvedValue(a);
 const search=jest.spyOn(api,"searchVideos");
 await detail.getState().init("Test","a","42",undefined,true);
 expect(detail.getState().searchResults.map(x=>x.id)).toEqual(["42"]);
 expect(search).not.toHaveBeenCalled();
});
test("unplayable exact result cannot report a successful detail",async()=>{
 jest.spyOn(api,"getVideoDetail").mockResolvedValue({...movie("a","Test","2024","42"),episodes:[]});
 jest.spyOn(api,"searchVideos").mockResolvedValue({results:[]});
 await detail.getState().init("Test","a","42");
 expect(detail.getState().error).toContain("未找到可播放片源");
});

test("late same-source collision invalidates catalog aggregation instead of choosing an arbitrary ID",async()=>{
 const a=movie("a","Test","2024","1"),other=movie("a","Test","2024","2");
 jest.spyOn(api,"searchVideos").mockImplementation(async(_q,_signal,progress)=>{
  progress?.([a,movie("b")]);return {results:[a,other,movie("b")]};
 });
 await detail.getState().init("Test","douban",undefined,{title:"Test",year:"2024",type:"movie"});
 expect(detail.getState().detail).toBeNull();
 expect(detail.getState().searchResults).toEqual([]);
 expect(detail.getState().error).toContain("同名作品冲突");
});
test("exact selected ID survives late collision without cross-source aggregation",async()=>{
 const a=movie("a","Test","2024","1");
 jest.spyOn(api,"getVideoDetail").mockResolvedValue(a);
 jest.spyOn(api,"searchVideos").mockResolvedValue({results:[a,movie("a","Test","2024","2"),movie("b")]});
 await detail.getState().init("Test","a","1",{title:"Test",year:"2024",type:"movie"});
 expect(detail.getState().searchResults.map(x=>x.id)).toEqual(["1"]);
});

test("complete scoped search snapshot avoids duplicate discovery",async()=>{
 const a=movie("a","Test","2024","42");
 jest.spyOn(api,"readSearchSnapshot").mockReturnValue([a,movie("b")]);
 const exact=jest.spyOn(api,"getVideoDetail"),search=jest.spyOn(api,"searchVideos");
 await detail.getState().init("Test","a","42",{title:"Test",year:"2024",type:"movie"});
 expect(detail.getState().detail?.id).toBe("42");
 expect(detail.getState().searchResults).toHaveLength(2);
 expect(exact).not.toHaveBeenCalled();expect(search).not.toHaveBeenCalled();
});

test("selected candidate handoff from broader search renders without duplicate exact detail",async()=>{
 const selected=movie("a","Test sequel","2024","42"),other=movie("b","Test sequel","2024","43");
 const token=createSelectionHandoff("search",selected);
 const exact=jest.spyOn(api,"getVideoDetail");
 jest.spyOn(api,"searchVideos").mockResolvedValue({results:[other]});
 await detail.getState().init("Test sequel","a","42",{title:"Test sequel",year:"2024",type:"movie"},false,false,token);
 expect(exact).not.toHaveBeenCalled();
 expect(detail.getState().detail?.id).toBe("42");
 expect(detail.getState().searchResults.map(x=>x.source)).toEqual(["a","b"]);
});

test("late favorite read cannot overwrite completed toggle",async()=>{
 const selected=movie("favorite");
 let finish!:(value:boolean)=>void;
 jest.spyOn(FavoriteManager,"isFavorited").mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 jest.spyOn(FavoriteManager,"toggle").mockResolvedValueOnce(true);
 jest.spyOn(api,"searchVideos").mockResolvedValueOnce({results:[selected]});
 await detail.getState().init("Test","douban");
 await detail.getState().toggleFavorite();
 finish(false);await Promise.resolve();
 expect(detail.getState().isFavorited).toBe(true);
});


test("confirmed catalog association discovers all compatible sources without pinning playback",async()=>{
 const {catalogAssociationPolicy}=require("../../services/tvCatalogAssociation") as typeof import("../../services/tvCatalogAssociation");
 const anchor=movie("a","Test","2024","42"),alternate=movie("b","Test","2024","43");
 const policy=catalogAssociationPolicy({revision:1,source:"a",id:"42",title:"Test",year:"2024",type:"movie"});
 expect(policy.initialSourcePinned).toBe(false);
 jest.spyOn(api,"getVideoDetail").mockResolvedValue(anchor);
 const search=jest.spyOn(api,"searchVideos").mockResolvedValue({results:[anchor,alternate,movie("old","Test","1999"),{...movie("series"),type_name:"国产剧"},{...movie("unknown"),year:""}]});
 await detail.getState().init("Test","a","42",policy.identity,policy.sourceOnly,true);
 expect(search).toHaveBeenCalledTimes(1);
 expect(detail.getState().searchResults.map(x=>x.source)).toEqual(["a","b"]);
 await detail.getState().setDetail(alternate);
 expect(detail.getState().detail?.id).toBe("43");
});
test("unverified catalog association still fails closed rather than mixing same-name works",async()=>{
 const {catalogAssociationPolicy}=require("../../services/tvCatalogAssociation") as typeof import("../../services/tvCatalogAssociation");
 const policy=catalogAssociationPolicy({revision:1,source:"a",id:"42",title:"Test"});
 expect(policy.sourceOnly).toBe(true);expect(policy.initialSourcePinned).toBe(true);
 jest.spyOn(api,"getVideoDetail").mockResolvedValue(movie("a","Test","2024","42"));
 const search=jest.spyOn(api,"searchVideos");
 await detail.getState().init("Test","a","42",policy.identity,policy.sourceOnly,true);
 expect(search).not.toHaveBeenCalled();expect(detail.getState().searchResults.map(x=>x.id)).toEqual(["42"]);
});
