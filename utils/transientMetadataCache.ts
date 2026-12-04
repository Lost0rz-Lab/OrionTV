// Memory-only LRU with absolute TTL. Reads never extend expiration.
export class TransientMetadataCache<T> {
  private readonly entries = new Map<string,{value:T;expiresAt:number}>();
  constructor(private readonly maxEntries:number,private readonly ttlMs:number,private readonly now:()=>number=Date.now) {
    if(!Number.isInteger(maxEntries)||maxEntries<1||!Number.isFinite(ttlMs)||ttlMs<=0)throw new Error("Invalid cache limits");
  }
  private prune() {const now=this.now();for(const [key,entry] of this.entries)if(entry.expiresAt<=now)this.entries.delete(key);}
  get(key:string):T|undefined {this.prune();const entry=this.entries.get(key);if(!entry)return undefined;this.entries.delete(key);this.entries.set(key,entry);return entry.value;}
  set(key:string,value:T):void {this.prune();this.entries.delete(key);this.entries.set(key,{value,expiresAt:this.now()+this.ttlMs});while(this.entries.size>this.maxEntries)this.entries.delete(this.entries.keys().next().value!);}
  clear():void {this.entries.clear();}
}
