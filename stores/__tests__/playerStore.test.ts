import player from "../playerStore";
import detailStore from "../detailStore";
import {api,SearchResult} from "../../services/api";
import {PlayRecordManager} from "../../services/storage";
import {createSelectionHandoff} from "../../services/tvSelectionHandoff";

jest.mock("../../services/api",()=>({api:{isLibreTV:true,baseURL:"https://tv.example.org/orion",sessionScopeKey:"session-1",getVideoDetail:jest.fn()}}));
jest.mock("../../services/storageConfig",()=>({storageConfig:{scope:"viewer",getStorageType:()=>"localstorage"}}));
jest.mock("../../services/directBenchmark",()=>({directEpisode:()=>undefined}));
jest.mock("../../services/storage",()=>({PlayRecordManager:{get:jest.fn(async()=>null),getWithSettings:jest.fn(async()=>[null,null]),save:jest.fn(async()=>{})},PlayerSettingsManager:{get:jest.fn(async()=>null),save:jest.fn(async()=>{})}}));
jest.mock("../detailStore",()=>({__esModule:true,default:{getState:jest.fn()},episodesSelectorBySource:()=>()=>[]}));
jest.mock("react-native-toast-message",()=>({__esModule:true,default:{show:jest.fn()}}));
jest.mock("../../utils/Logger",()=>({__esModule:true,default:{withTag:()=>({info:jest.fn(),warn:jest.fn(),error:jest.fn(),debug:jest.fn()})}}));
const movie=(id:string,title:string):SearchResult&{id:string}=>({id,title,source:"a",source_name:"a",poster:"",year:"2024",type_name:"电影",episodes:["https://cdn.example.org/"+id+".mp4"]});
beforeEach(()=>{
 player.getState().reset();jest.clearAllMocks();
 (detailStore.getState as jest.Mock).mockReturnValue({sessionScope:api.sessionScopeKey,detail:null,searchResults:[]});
});
afterEach(()=>player.getState().reset());
test("reset aborts pending exact playback lookup and prevents late state writes",async()=>{
 let finish!:(item:ReturnType<typeof movie>)=>void;
 (api.getVideoDetail as jest.Mock).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const work=player.getState().loadVideo({source:"a",id:"1",title:"old",episodeIndex:0});
 player.getState().reset();
 finish(movie("1","old"));await work;
 expect(player.getState().episodes).toEqual([]);expect(player.getState().playbackDetail).toBeNull();
});
test("selected playback is isolated from shared detail changes",async()=>{
 const selected=movie("1","selected");
 (detailStore.getState as jest.Mock).mockReturnValue({sessionScope:api.sessionScopeKey,detail:selected,searchResults:[selected]});
 await player.getState().loadVideo({source:"a",id:"1",title:"selected",episodeIndex:0,playbackToken:createSelectionHandoff("play",selected)});
 (detailStore.getState as jest.Mock).mockReturnValue({sessionScope:api.sessionScopeKey,detail:movie("2","other"),searchResults:[]});
 expect(player.getState().playbackDetail?.id).toBe("1");
 expect(player.getState().episodes[0].url).toContain("1.mp4");
 expect(api.getVideoDetail).not.toHaveBeenCalled();
 expect(PlayRecordManager.getWithSettings).toHaveBeenCalledWith("a","1");
});

test("A-B-A episode switching advances the generation even when the URL returns",async()=>{
 const selected={...movie("1","selected"),episodes:["https://cdn.example.org/a.mp4","https://cdn.example.org/b.mp4"]};
 (detailStore.getState as jest.Mock).mockReturnValue({sessionScope:api.sessionScopeKey,detail:selected,searchResults:[selected]});
 await player.getState().loadVideo({source:"a",id:"1",title:"selected",episodeIndex:0,position:0,playbackToken:createSelectionHandoff("play",selected)});
 const first=player.getState().playbackGeneration;
 player.getState().playEpisode(1);player.getState().playEpisode(0);
 expect(player.getState().playbackGeneration).toBe(first+2);
 player.getState().failPlayback(first,"stale");
 expect(player.getState().playbackError).toBeNull();
});
test("timeout invalidates pending exact detail",async()=>{
 let finish!:(item:ReturnType<typeof movie>)=>void;
 (api.getVideoDetail as jest.Mock).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 const work=player.getState().loadVideo({source:"a",id:"1",title:"old",episodeIndex:0});
 player.getState().failPlayback(player.getState().playbackGeneration,"timeout");
 finish(movie("1","old"));await work;
 expect(player.getState().playbackError).toBe("timeout");
 expect(player.getState().playbackDetail).toBeNull();
});

test("playback never adds candidates from unrelated detail store",async()=>{
 const selected=movie("1","selected"),other={...selected,source:"b",id:"2"};
 (detailStore.getState as jest.Mock).mockReturnValue({sessionScope:api.sessionScopeKey,detail:selected,searchResults:[selected,other]});
 await player.getState().loadVideo({source:"a",id:"1",title:"selected",episodeIndex:0,position:0,playbackToken:createSelectionHandoff("play",selected)});
 expect(player.getState().playbackSources.map(x=>x.source)).toEqual(["a"]);
 expect(player.getState().initialPosition).toBe(0);
 expect(PlayRecordManager.getWithSettings).not.toHaveBeenCalled();
});
test("final record survives a subsequent unloaded status",async()=>{
 const selected=movie("1","selected");
 await player.getState().loadVideo({source:"a",id:"1",title:"selected",episodeIndex:0,position:0,playbackToken:createSelectionHandoff("play",selected)});
 player.getState().handlePlaybackStatusUpdate({isLoaded:true,positionMillis:51000,durationMillis:100000,isPlaying:true} as any);
 player.getState().handlePlaybackStatusUpdate({isLoaded:false,error:"fixture"});
 player.getState().reset();
 expect(PlayRecordManager.save).toHaveBeenLastCalledWith("a","1",expect.objectContaining({play_time:51}));
});

test("retry refreshes exact target after the original handoff expires",async()=>{
 const selected=movie("1","selected");
 jest.useFakeTimers().setSystemTime(1000);
 try{
  await player.getState().loadVideo({source:"a",id:"1",title:"selected",episodeIndex:0,position:0,playbackToken:createSelectionHandoff("play",selected)});
  player.getState().failPlayback(player.getState().playbackGeneration,"timeout");
  jest.advanceTimersByTime(60000);
  (api.getVideoDetail as jest.Mock).mockResolvedValueOnce({...selected,episodes:["https://cdn.example.org/refreshed.mp4"]});
  await player.getState().retryPlayback();
  expect(api.getVideoDetail).toHaveBeenCalledWith("a","1",expect.anything());
  expect(player.getState().episodes[0].url).toContain("refreshed.mp4");
  expect(player.getState().playbackError).toBeNull();
 }finally{jest.useRealTimers();}
});
test("invalid handoff cannot authorize retry",async()=>{
 await player.getState().loadVideo({source:"a",id:"1",title:"selected",episodeIndex:0,playbackToken:"invalid"});
 expect(player.getState().playbackTarget).toBeNull();
 await player.getState().retryPlayback();
 expect(api.getVideoDetail).not.toHaveBeenCalled();
});
