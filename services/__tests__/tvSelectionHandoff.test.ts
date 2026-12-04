import {api,SearchResult} from "../api";
import {createSelectionHandoff,readSelectionHandoff} from "../tvSelectionHandoff";
jest.mock("@react-native-async-storage/async-storage",()=>({getItem:jest.fn(),setItem:jest.fn(),removeItem:jest.fn()}));
const item:SearchResult={id:"42",source:"a",title:"Test",year:"2024",type_name:"电影",source_name:"A",poster:"",episodes:["https://example.org/a.mp4"]};
test("handoff checks kind, exact identity and auth epoch; snapshots cannot mutate originals",()=>{
 api.setBaseUrl("https://one.example.org/orion");
 const token=createSelectionHandoff("play",item);
 expect(readSelectionHandoff(token,"search","a","42","Test")).toBeUndefined();
 expect(readSelectionHandoff(token,"play","a","43","Test")).toBeUndefined();
 const result=readSelectionHandoff(token,"play","a","42","Test");
 result!.selected.episodes[0]="changed";
 expect(readSelectionHandoff(token,"play","a","42","Test")?.selected.episodes[0]).toBe(item.episodes[0]);
 api.setBaseUrl("https://two.example.org/orion");
 expect(readSelectionHandoff(token,"play","a","42","Test")).toBeUndefined();
});
test("handoff expires without falling back to another record",()=>{
 jest.useFakeTimers().setSystemTime(1000);
 try{const token=createSelectionHandoff("search",item);
 jest.advanceTimersByTime(45000);
 expect(readSelectionHandoff(token,"search","a","42","Test")).toBeUndefined();}
 finally{jest.useRealTimers();}
});
