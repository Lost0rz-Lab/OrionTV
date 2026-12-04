import AsyncStorage from "@react-native-async-storage/async-storage";
import {api} from "../api";
import {PlayRecordManager} from "../storage";
import {storageConfig} from "../storageConfig";
jest.mock("@react-native-async-storage/async-storage",()=>({
 __esModule:true,default:{getItem:jest.fn(),setItem:jest.fn(),removeItem:jest.fn()}
}));
jest.mock("../../utils/Logger",()=>({__esModule:true,default:{withTag:()=>({info:jest.fn(),error:jest.fn()})}}));
const disk=new Map<string,string>();
const scope="https://tv.example.org/orion:viewer";
const history=()=>storageConfig.scopedKey("mytv_play_records");
const prefs=()=>storageConfig.scopedKey("mytv_player_settings");
const favorite=()=>storageConfig.scopedKey("mytv_favorites");
beforeEach(()=>{
 disk.clear();jest.clearAllMocks();
 storageConfig.setScope(scope);storageConfig.setStorageType("localstorage");
 (AsyncStorage.getItem as jest.Mock).mockImplementation(async(k:string)=>disk.get(k)??null);
 (AsyncStorage.setItem as jest.Mock).mockImplementation(async(k:string,v:string)=>{disk.set(k,v);});
 (AsyncStorage.removeItem as jest.Mock).mockImplementation(async(k:string)=>{disk.delete(k);});
 disk.set(history(),JSON.stringify({"a+1":{title:"one"},"a+2":{title:"two"}}));
 disk.set(prefs(),JSON.stringify({"a+1":{playbackRate:1.5,introEndTime:45}}));
 disk.set(favorite(),JSON.stringify({"a+1":{title:"one"}}));
});
afterEach(()=>{jest.restoreAllMocks();storageConfig.setScope("");storageConfig.setStorageType(undefined);});
test("delete a single history record, keeping preferences and favorites byte identical",async()=>{
 const before=[disk.get(prefs()),disk.get(favorite())];
 await PlayRecordManager.removeHistory("a","1");
 expect(await PlayRecordManager.getHistory()).toEqual({"a+2":{title:"two"}});
 expect([disk.get(prefs()),disk.get(favorite())]).toEqual(before);
});
test("clear only current storage scope",async()=>{
 const before=[disk.get(prefs()),disk.get(favorite())];
 const other="mytv_play_records:"+encodeURIComponent("other");
 disk.set(other,"{\"b+1\":{}}");
 await PlayRecordManager.clearHistory();
 expect(await PlayRecordManager.getHistory()).toEqual({});
 expect(disk.get(other)).toBe("{\"b+1\":{}}");
 expect([disk.get(prefs()),disk.get(favorite())]).toEqual(before);
});
test("corrupt or unreadable history is not reported as empty",async()=>{
 disk.set(history(),"");
 await expect(PlayRecordManager.getHistory()).rejects.toThrow();
 await expect(PlayRecordManager.removeHistory("a","1")).rejects.toThrow();
 expect(disk.get(history())).toBe("");
 (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(Error("disk failure"));
 await expect(PlayRecordManager.getHistory()).rejects.toThrow("disk failure");
});
test("non-local storage deletion requires successful acknowledgement",async()=>{
 storageConfig.setStorageType("redis");
 const spy=jest.spyOn(api,"deletePlayRecord").mockResolvedValue({success:false});
 await expect(PlayRecordManager.removeHistory("a","1")).rejects.toThrow("HISTORY_DELETE_FAILED");
 expect(spy).toHaveBeenCalledWith("a+1");
 await expect(PlayRecordManager.clearHistory()).rejects.toThrow("HISTORY_CLEAR_FAILED");
 expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
});
