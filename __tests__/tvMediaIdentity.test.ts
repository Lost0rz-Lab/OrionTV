import {explicitMediaType,matchesCatalogIdentity,validCatalogIdentity} from "../utils/tvMediaIdentity";
test("catalog identity preserves year and rejects explicit type conflicts",()=>{
 const i=validCatalogIdentity("同名","movie","2020","123456")!;
 expect(matchesCatalogIdentity({title:"同名",year:"2020",type_name:"剧情片"},i)).toBe(true);
 expect(matchesCatalogIdentity({title:"同名",year:"2024",type_name:"剧情片"},i)).toBe(false);
 expect(matchesCatalogIdentity({title:"同名",year:"2020",type_name:"国产剧"},i)).toBe(false);
 expect(matchesCatalogIdentity({title:"同名",year:"",type_name:"剧情片"},i)).toBe(false);
 expect(matchesCatalogIdentity({title:"同名",year:"2020"},i)).toBe(false);
 expect(explicitMediaType("")).toBeUndefined();
 expect(validCatalogIdentity("同名","movie","未知","123456")).toBeUndefined();
});
