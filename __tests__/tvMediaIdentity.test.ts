import {explicitMediaType,matchesCatalogIdentity,validCatalogIdentity,normalizedMediaYear,recoverCatalogIdentity} from "../utils/tvMediaIdentity";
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

test("catalog accepts provider release date fragments without weakening year matching",()=>{
 expect(normalizedMediaYear("2024-03-")).toBe("2024");
 expect(normalizedMediaYear("2024-03-15")).toBe("2024");
 expect(normalizedMediaYear(2024)).toBe("2024");
 expect(normalizedMediaYear("2024/2025")).toBeUndefined();
 expect(normalizedMediaYear("")).toBeUndefined();
 const i=validCatalogIdentity("同名","movie","2024-03-","123456")!;
 expect(matchesCatalogIdentity({title:"同名",year:"2024",type_name:"电影"},i)).toBe(true);
 expect(matchesCatalogIdentity({title:"同名",year:"2025",type_name:"电影"},i)).toBe(false);
});
test("missing catalog year recovers only from matching exact subject identity",()=>{
 const data={id:"123456",title:"同名",year:"2024"};
 expect(recoverCatalogIdentity("同名","movie","123456",data)?.year).toBe("2024");
 expect(recoverCatalogIdentity("同名","movie","123456",{...data,id:"123457"})).toBeUndefined();
 expect(recoverCatalogIdentity("同名","movie","123456",{...data,title:"其他"})).toBeUndefined();
 expect(recoverCatalogIdentity("同名","movie","123456",{...data,year:""})).toBeUndefined();
});
