import {api,SearchResult} from "../api";
import {catalogOrigin,beginCatalogRelink,confirmCatalogRelink,readCatalogAssociation,resetCatalogRelink,catalogAssociationPolicy} from "../tvCatalogAssociation";
jest.mock("@react-native-async-storage/async-storage",()=>({getItem:jest.fn(),setItem:jest.fn(),removeItem:jest.fn()}));
const origin=catalogOrigin("123456","Test","movie")!;
const candidate:SearchResult={id:"42",source:"a",title:"Test",year:"2024",type_name:"电影",source_name:"A",poster:"",episodes:["https://example.org/a.mp4"]};
test("manual association is exact, isolated by catalog identity and can be corrected or reset",()=>{
 api.setBaseUrl("https://one.example.org/orion");
 const token=beginCatalogRelink(origin);
 expect(readCatalogAssociation(origin)).toBeUndefined();
 expect(confirmCatalogRelink(token,candidate)).toBe(true);
 expect(readCatalogAssociation(origin)).toEqual({revision:expect.any(Number),source:"a",id:"42",title:"Test",year:"2024",type:"movie"});
 expect(readCatalogAssociation({...origin,id:"999999"})).toBeUndefined();
 const correction=beginCatalogRelink(origin);
 expect(confirmCatalogRelink(correction,{...candidate,id:"43",source:"b"})).toBe(true);
 expect(readCatalogAssociation(origin)?.id).toBe("43");
 expect(resetCatalogRelink(beginCatalogRelink(origin))).toBe(true);
 expect(readCatalogAssociation(origin)).toBeUndefined();
});
test("unplayable selection and stale session cannot commit",()=>{
 api.setBaseUrl("https://one.example.org/orion");
 const token=beginCatalogRelink(origin);
 expect(confirmCatalogRelink(token,{...candidate,episodes:[]})).toBe(false);
 api.setBaseUrl("https://two.example.org/orion");
 expect(confirmCatalogRelink(token,candidate)).toBe(false);
 expect(readCatalogAssociation(origin)).toBeUndefined();
});

test("confirming the same candidate again invalidates the previous detail route",()=>{
 api.setBaseUrl("https://repeat.example.org/orion");
 expect(confirmCatalogRelink(beginCatalogRelink(origin),candidate)).toBe(true);
 const first=readCatalogAssociation(origin)!;
 expect(confirmCatalogRelink(beginCatalogRelink(origin),candidate)).toBe(true);
 const second=readCatalogAssociation(origin)!;
 expect(second.id).toBe(first.id);expect(second.revision).toBeGreaterThan(first.revision);
});

test("association is a work confirmation, not a source preference",()=>{
 api.setBaseUrl("https://multi.example.org/orion");
 expect(confirmCatalogRelink(beginCatalogRelink(origin),candidate)).toBe(true);
 const policy=catalogAssociationPolicy(readCatalogAssociation(origin));
 expect(policy).toEqual({identity:{title:"Test",year:"2024",type:"movie",doubanId:undefined},sourceOnly:false,initialSourcePinned:false});
 expect(catalogAssociationPolicy(undefined)).toEqual({identity:undefined,sourceOnly:false,initialSourcePinned:false});
});
