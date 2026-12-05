export type FocusRow = { key: string; count: number };
export type FocusSlot = { row: string; index: number };

// Prefer the same column in the adjacent nonempty row; fall back to its first item.
export function verticalTarget(rows: FocusRow[], slot: FocusSlot, direction: -1 | 1): FocusSlot | undefined {
  const start = rows.findIndex(r => r.key === slot.row);
  if (start < 0) return undefined;
  for (let i = start + direction; i >= 0 && i < rows.length; i += direction) {
    if (rows[i].count > 0) return { row: rows[i].key, index: slot.index < rows[i].count ? slot.index : 0 };
  }
  return undefined;
}
export const slotKey = (slot: FocusSlot) => slot.row + ":" + slot.index;
// Prefer the intended column, otherwise a mounted cell in the adjacent row.
// If the entire row is virtualized, leave native focus traversal in control.
export function verticalMountedTarget(rows:FocusRow[],slot:FocusSlot,direction:-1|1,nodes:Record<string,number>):number|undefined{
 const next=verticalTarget(rows,slot,direction);if(!next)return;
 const exact=nodes[slotKey(next)];if(exact!==undefined)return exact;
 const count=rows.find(r=>r.key===next.row)?.count||0;
 for(let i=0;i<count;i++){const tag=nodes[slotKey({row:next.row,index:i})];if(tag!==undefined)return tag;}
}

export type Shelf = { key: string; title: string; type: "movie" | "tv"; tag: string };
export const SHELVES: Shelf[] = [
  {key:"movie-hot",title:"热门电影",type:"movie",tag:"热门"},
  {key:"tv-hot",title:"热门剧集",type:"tv",tag:"热门"},
  {key:"movie-high",title:"豆瓣高分",type:"movie",tag:"豆瓣高分"},
  {key:"cn-tv",title:"国产剧",type:"tv",tag:"国产剧"},
  {key:"anime",title:"日本动画",type:"tv",tag:"日本动画"},
  {key:"documentary",title:"纪录片",type:"tv",tag:"纪录片"}
];
export function supportedShelves(categories?: {movie:string[];tv:string[]}): Shelf[] {
  return categories ? SHELVES.filter(s => Array.isArray(categories[s.type]) && categories[s.type].includes(s.tag)) : [];
}
export function heroItems<T extends {title:string;poster:string}>(shelves: Record<string,T[]>): T[] {
  const result:T[]=[]; const seen=new Set<string>();
  for(let i=0;i<5 && result.length<5;i++) {
    for(const key of ["movie-hot","tv-hot","movie-high"]) {
      const item=shelves[key]?.[i];
      if(item?.poster && !seen.has(item.title)) {seen.add(item.title);result.push(item);}
      if(result.length===5) break;
    }
  }
  return result;
}

// Native Pressable refs may detach and reattach during the same commit.
// Publish only a changed final snapshot, never the transient ref events.
export function reconcileFocusNodes(previous: Record<string,number>, live: Record<string,number>): Record<string,number> {
  const keys=Object.keys(live);
  return keys.length===Object.keys(previous).length && keys.every(key=>previous[key]===live[key])
    ? previous : {...live};
}
