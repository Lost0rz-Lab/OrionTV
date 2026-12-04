import {TransientMetadataCache} from "../utils/transientMetadataCache";
describe("transient metadata cache",()=>{
  test("absolute TTL, LRU limit and explicit clear",()=>{
    let now=0;const c=new TransientMetadataCache<number>(2,100,()=>now);
    c.set("a",1);c.set("b",2);expect(c.get("a")).toBe(1);
    c.set("c",3);expect(c.get("b")).toBeUndefined();
    now=99;expect(c.get("a")).toBe(1);
    now=100;expect(c.get("a")).toBeUndefined();
    c.set("d",4);c.clear();expect(c.get("d")).toBeUndefined();
  });
});
