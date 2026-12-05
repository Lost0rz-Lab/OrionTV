import {initializePlayback} from "../initializePlayback";
import type {AVPlaybackStatus} from "expo-av";
const loaded=(positionMillis=0)=>({isLoaded:true,positionMillis} as AVPlaybackStatus);
test("resume positioning completes before playback is started",async()=>{
 let finish!:(value:AVPlaybackStatus)=>void;
 const video={setPositionAsync:jest.fn(()=>new Promise<AVPlaybackStatus>(resolve=>{finish=resolve;})),playAsync:jest.fn(async()=>loaded(5000)),pauseAsync:jest.fn(async()=>loaded(5000))};
 const work=initializePlayback(video,loaded(),5000,()=>true,()=>true);
 expect(video.setPositionAsync).toHaveBeenCalledWith(5000);expect(video.playAsync).not.toHaveBeenCalled();
 finish(loaded(5000));await expect(work).resolves.toEqual(loaded(5000));expect(video.playAsync).toHaveBeenCalledTimes(1);
});
test("stale generation after positioning cannot start playback",async()=>{
 let current=true;
 const video={setPositionAsync:jest.fn(async()=>{current=false;return loaded(1000);}),playAsync:jest.fn(async()=>loaded()),pauseAsync:jest.fn(async()=>loaded())};
 await expect(initializePlayback(video,loaded(),1000,()=>current,()=>true)).resolves.toBeUndefined();
 expect(video.playAsync).not.toHaveBeenCalled();
});
test("explicit zero skips seeking and background does not start video",async()=>{
 const video={setPositionAsync:jest.fn(async()=>loaded()),playAsync:jest.fn(async()=>loaded()),pauseAsync:jest.fn(async()=>loaded())};
 await expect(initializePlayback(video,loaded(),0,()=>true,()=>false)).resolves.toEqual(loaded());
 expect(video.setPositionAsync).not.toHaveBeenCalled();expect(video.playAsync).not.toHaveBeenCalled();
});
test("background during start pauses the same instance",async()=>{
 let foreground=true;
 const video={setPositionAsync:jest.fn(async()=>loaded()),playAsync:jest.fn(async()=>{foreground=false;return loaded(1);}),pauseAsync:jest.fn(async()=>loaded(2))};
 await expect(initializePlayback(video,loaded(),0,()=>true,()=>foreground)).resolves.toEqual(loaded(2));
 expect(video.pauseAsync).toHaveBeenCalledTimes(1);
});
