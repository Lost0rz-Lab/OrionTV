import {groupSearchWorks} from "../utils/tvSearchWorks";
import type {SearchResult} from "../services/api";
const item=(source:string,id:string,title="同名",year="2020",type_name="电影"):SearchResult=>({source,id,title,year,type_name,source_name:source,poster:"",episodes:[]});
test("separates same-name works by year and explicit type; counts sources",()=>{
 const a=item("a","1"),b=item("b","2","同名","2020","剧情片");
 const rows=groupSearchWorks([a,b,item("a","3","同名","2008"),item("a","4","同名","2020","国产剧"),item("c","5","同名外传")],"同名");
 expect(rows.map(x=>x.sourceCount)).toEqual([2,1,1,1]);
 expect(rows[0].item).toBe(a);
 expect(rows.map(x=>x.identity?.type)).toEqual(["movie","movie","tv","movie"]);
});
test("missing evidence stays separate; exact title before related; stable representative",()=>{
 const a=item("a","1"),b=item("b","2"),related=item("c","3","同名外传");
 const missing=item("a","4","同名","","电影"),unknown=item("b","5","同名","2020","");
 const first=groupSearchWorks([related,a],"同名");
 const later=groupSearchWorks([related,a,b,missing,unknown,a],"同名");
 expect(later[0].key).toBe(first[0].key);
 expect(later[0].item).toBe(a);
 expect(later.map(x=>x.sourceCount)).toEqual([2,1,1,1]);
 expect(later.slice(1,3).every(x=>!x.identity)).toBe(true);
 expect(later[3].item).toBe(related);
});

test("ambiguous same-source IDs stay independently selectable",()=>{
 const a=item("a","1"),b=item("a","2"),c=item("b","3");
 const rows=groupSearchWorks([a,b,c],"同名");
 expect(rows.map(x=>x.item.id)).toEqual(["1","2","3"]);
 expect(rows.every(x=>!x.identity&&x.sourceCount===1)).toBe(true);
});
test("empty representative is replaced by playable candidate without changing work key",()=>{
 const a=item("a","1"),b={...item("b","2"),episodes:["episode"]};
 const before=groupSearchWorks([a],"同名")[0],after=groupSearchWorks([a,b],"同名")[0];
 expect(after.key).toBe(before.key);
 expect(after.item).toBe(b);
});
