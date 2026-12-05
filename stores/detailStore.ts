import { create } from "zustand";
import { SearchResult, api } from "@/services/api";
import {readSelectionHandoff} from "@/services/tvSelectionHandoff";
import { getResolutionFromM3U8 } from "@/services/m3u8";
import { useSettingsStore } from "@/stores/settingsStore";
import { FavoriteManager } from "@/services/storage";
import Logger from "@/utils/Logger";
import {CatalogIdentity, explicitMediaType, matchesCatalogIdentity, sameMediaTitle, sameSourceWork} from "@/utils/tvMediaIdentity";

const logger = Logger.withTag('DetailStore');
let favoriteVersion=0;
const favoritePending=new Map<string,number>();
const validDoubanKey=(id?:string)=>typeof id==="string"&&/^\d{4,15}$/.test(id)?id:undefined;
const favoriteKey=(source:string,id:string|number,doubanId?:string)=>{
  const d=validDoubanKey(doubanId);
  return JSON.stringify([api.sessionScopeKey,d?"douban":source,d||String(id)]);
};
async function isWorkFavorited(source:string,id:string|number,ctx?:FavoriteRouteContext|null):Promise<boolean>{
  const d=validDoubanKey(ctx?.doubanId);
  if(!d)return FavoriteManager.isFavorited(source,String(id));
  if(await FavoriteManager.isFavorited("douban",d))return true;
  return FavoriteManager.isFavorited(source,String(id));
}

export type FavoriteRouteContext = { doubanId?: string; mediaType?: "movie" | "tv"; cover?: string; year?: string };
export type SearchResultWithResolution = SearchResult & { resolution?: string | null };

interface DetailState {
  q: string | null;
  sessionScope: string;
  favContext: FavoriteRouteContext | null;
  searchResults: SearchResultWithResolution[];
  sources: { source: string; source_name: string; resolution: string | null | undefined }[];
  detail: SearchResultWithResolution | null;
  loading: boolean;
  error: string | null;
  allSourcesLoaded: boolean;
  sourceSearchPartial: boolean;
  controller: AbortController | null;
  isFavorited: boolean;
  failedSources: Set<string>; // 记录失败的source列表

  init: (q: string, preferredSource?: string, id?: string, identity?:CatalogIdentity, sourceOnly?:boolean,forceRefresh?:boolean,candidateToken?:string,favContext?:FavoriteRouteContext) => Promise<void>;
  setDetail: (detail: SearchResultWithResolution) => Promise<void>;
  abort: () => void;
  toggleFavorite: () => Promise<void>;
  markSourceAsFailed: (source: string, reason: string) => void;
  getNextAvailableSource: (currentSource: string, episodeIndex: number) => SearchResultWithResolution | null;
}

const useDetailStore = create<DetailState>((set, get) => ({
  q: null,
  sessionScope:"",
  favContext: null,
  searchResults: [],
  sources: [],
  detail: null,
  loading: true,
  error: null,
  allSourcesLoaded: false,
  sourceSearchPartial: false,
  controller: null,
  isFavorited: false,
  failedSources: new Set(),

  init: async (q, preferredSource, id, identity, sourceOnly=false,forceRefresh=false,candidateToken,favContext) => {
    const perfStart = performance.now();
    logger.info(`[PERF] DetailStore.init START - q: ${q}, preferredSource: ${preferredSource}, id: ${id}`);
    
    const { controller: oldController } = get();
    if (oldController) {
      oldController.abort();
    }
    const newController = new AbortController();
    const signal = newController.signal;
    const resolvedFavContext:FavoriteRouteContext|null=favContext||identity?{
      doubanId:validDoubanKey(favContext?.doubanId||identity?.doubanId),
      mediaType:favContext?.mediaType||identity?.type,
      cover:favContext?.cover,
      year:favContext?.year||identity?.year,
    }:null;

    set({
      q,
      sessionScope:api.sessionScopeKey,
      favContext:resolvedFavContext,
      loading: true,
      searchResults: [],
      detail: null,
      error: null,
      allSourcesLoaded: false,
      sourceSearchPartial: false,
      failedSources: new Set(),
      sources: [],
      isFavorited: false,
      controller: newController,
    });

    const { videoSource } = useSettingsStore.getState();
    const base = api.baseURL,session=api.sessionScopeKey;
    const current = () => !signal.aborted && get().controller === newController && api.baseURL === base&&api.sessionScopeKey===session;
    // LibreTV search already exposes progressive results. Never await the
    // full multi-source/pagination crawl before rendering a playable detail.
    if (api.isLibreTV) {
      let selected: SearchResult | undefined;
      let favoriteIdentity = "";
      const exactRequested = !!preferredSource && preferredSource !== "douban" && !!id;
      const enabled = (x: SearchResult) => videoSource.enabledAll || videoSource.sources[x.source];
      const playable = (x: SearchResult) => Array.isArray(x.episodes) && x.episodes.length > 0;
      const matches = (x: SearchResult) => sameMediaTitle(x.title, q) && enabled(x) && (!identity || matchesCatalogIdentity(x,identity));
      const sameWork = sameSourceWork;
      const publish = (items: SearchResult[]) => {
        if (!current()) return;
        const candidates = items.filter(matches);
        if (!selected) selected = candidates.find(playable);
        if (!selected) return;
        const primary = selected;
        const unique = new Map<string, SearchResult>([[primary.source, primary]]);
        const compatible = candidates.filter(item=>sameWork(item,primary));
        const idsBySource = new Map<string,Set<string>>([[primary.source,new Set([String(primary.id)])]]);
        for(const item of compatible){
          const ids=idsBySource.get(item.source)||new Set<string>();
          ids.add(String(item.id));idsBySource.set(item.source,ids);
        }
        const ambiguous=Array.from(idsBySource.values()).some(ids=>ids.size>1);
        // A late same-source collision invalidates cross-source metadata-only matching.
        // Exact routes may retain their selected ID; catalog routes must not pick one arbitrarily.
        if(ambiguous&&!exactRequested){
          set({searchResults:[],sources:[],detail:null,loading:false,isFavorited:false,error:"存在同名作品冲突，请从搜索结果选择具体影片"});
          return;
        }
        if(!sourceOnly&&!ambiguous)for (const item of compatible) {
          if (playable(item)&&!unique.has(item.source)) unique.set(item.source,item);
        }
        const results = Array.from(unique.values());
        set(state => {
          const active = state.detail && results.find(x => x.source === state.detail?.source && String(x.id) === String(state.detail?.id));
          const detail = (active && playable(active) ? active : results.find(playable)) || primary;
          return {
            searchResults: results,
            sources: results.map(x => ({source:x.source,source_name:x.source_name,resolution:undefined})),
            detail,
            ...(state.detail?.source!==detail.source||String(state.detail?.id)!==String(detail.id)?{isFavorited:false}:{}),
            loading: false, error: null,
          };
        });
        const shown = get().detail;
        const favTrackKey = shown ? (validDoubanKey(resolvedFavContext?.doubanId) ? "douban:" + validDoubanKey(resolvedFavContext?.doubanId) : shown.source + ":" + shown.id) : "";
        if (shown && favoriteIdentity !== favTrackKey) {
          favoriteIdentity = favTrackKey;
          const key=favoriteKey(shown.source,shown.id,resolvedFavContext?.doubanId),version=++favoriteVersion;
          if(favoritePending.has(key))return;
          void isWorkFavorited(shown.source, shown.id, resolvedFavContext).then(isFavorited => {
            if (version===favoriteVersion&&current() && get().detail?.source === shown.source && String(get().detail?.id) === String(shown.id))
              set({isFavorited});
          }).catch(() => {});
        }
      };
      let deadline: ReturnType<typeof setTimeout> | undefined;
      let timedOut = false;
      let abortDiscovery: (() => void) | undefined;
      try {
        // Bound detail discovery as a whole. Partial confirmed sources survive.
        const discovery = (async () => {
          if (exactRequested) {
            const seed=forceRefresh?undefined:readSelectionHandoff(candidateToken,"search",preferredSource!,id!,q)?.selected;
            const cached=(forceRefresh?undefined:api.readSearchSnapshot(q))?.find(x=>x.source===preferredSource&&String(x.id)===String(id)&&matches(x)&&playable(x));
            const exact = seed&&matches(seed)&&playable(seed)?seed:cached||await api.getVideoDetail(preferredSource!, id!, signal);
            if (!current()) return;
            if (String(exact.id) !== String(id) || exact.source !== preferredSource || !sameMediaTitle(exact.title, q) || (identity&&!matchesCatalogIdentity(exact,identity))) throw new Error("DETAIL_ID_MISMATCH");
            selected = {...exact, episodes:exact.episodes || [], year:exact.year || ""} as SearchResult;
            publish([selected]);
            if(sourceOnly){if(!playable(selected))set({error:"该候选暂无可播放片源"});return;}
          }
          const snapshot=forceRefresh?undefined:api.readSearchSnapshot(q);
          const result = snapshot?{results:snapshot,partial:false}:await api.searchVideos(q, signal, publish);
          if (!current()) return;
          if (!selected) {
            selected = result.results.filter(matches).find(playable);
          }
          publish(result.results);
          if (current()) set({sourceSearchPartial: Boolean(result.partial)});
        })();
        await Promise.race([discovery, new Promise<void>(resolve => {
          deadline = setTimeout(() => {
            if (current()) {
              timedOut = true;
              set({loading:false,allSourcesLoaded:true,sourceSearchPartial:true,
                error:get().detail ? null : "片源搜索超时，请重试"});
              newController.abort();
            }
            resolve();
          }, 30000);
        }), new Promise<void>(resolve => {
          abortDiscovery = () => resolve();
          if (signal.aborted) abortDiscovery();
          else signal.addEventListener("abort", abortDiscovery, {once:true});
        })]);
        if (current() && !get().detail?.episodes.length && !get().error) set({error:"未找到可播放片源，请重试"});
      } catch (error) {
        if (current()) set({sourceSearchPartial:true,
          error:get().detail ? null : error instanceof Error&&error.message==="DETAIL_ID_MISMATCH" ? "影片身份不一致，请返回重新选择" : "片源搜索失败，请检查网络后重试"});
      } finally {
        if (deadline !== undefined) clearTimeout(deadline);
        if (abortDiscovery) signal.removeEventListener("abort", abortDiscovery);
        if (current() || (timedOut && get().controller === newController && api.baseURL === base))
          set({loading:false,allSourcesLoaded:true});
      }
      return;
    }


    const processAndSetResults = async (results: SearchResult[], merge = false) => {
      const resolutionStart = performance.now();
      logger.info(`[PERF] Resolution detection START - processing ${results.length} sources`);
      
      const unique = api.isLibreTV ? Array.from(new Map(results.map(r => [r.source, r])).values()) : results;
      const resultsWithResolution = await Promise.all(
        unique.map(async (searchResult) => {
          let resolution;
          const m3u8Start = performance.now();
          try {
            if (searchResult.episodes && searchResult.episodes.length > 0) {
              resolution = await getResolutionFromM3U8(searchResult.episodes[0], signal);
            }
          } catch (e) {
            if ((e as Error).name !== "AbortError") {
              logger.info(`Failed to get resolution for ${searchResult.source_name}`, e);
            }
          }
          const m3u8End = performance.now();
          logger.info(`[PERF] M3U8 resolution for ${searchResult.source_name}: ${(m3u8End - m3u8Start).toFixed(2)}ms (${resolution || 'failed'})`);
          return { ...searchResult, resolution };
        })
      );
      
      const resolutionEnd = performance.now();
      logger.info(`[PERF] Resolution detection COMPLETE - took ${(resolutionEnd - resolutionStart).toFixed(2)}ms`);

      if (signal.aborted) return;

      set((state) => {
        const existingSources = new Set(state.searchResults.map((r) => r.source));
        const newResults = resultsWithResolution.filter((r) => !existingSources.has(r.source));
        const finalResults = merge ? [...state.searchResults, ...newResults] : resultsWithResolution;

        return {
          searchResults: finalResults,
          sources: finalResults.map((r) => ({
            source: r.source,
            source_name: r.source_name,
            resolution: r.resolution,
          })),
          detail: state.detail ?? finalResults[0] ?? null,
        };
      });
    };

    try {
      // Original Orion server compatibility.
      if (preferredSource && id) {
        const searchPreferredStart = performance.now();
        logger.info(`[PERF] API searchVideo (preferred) START - source: ${preferredSource}, query: "${q}"`);
        
        let preferredResult: SearchResult[] = [];
        let preferredSearchError: any = null;
        
        try {
          const response = await api.searchVideo(q, preferredSource, signal);
          preferredResult = response.results;
        } catch (error) {
          preferredSearchError = error;
          logger.error(`[ERROR] API searchVideo (preferred) FAILED - source: ${preferredSource}, error:`, error);
        }
        
        const searchPreferredEnd = performance.now();
        logger.info(`[PERF] API searchVideo (preferred) END - took ${(searchPreferredEnd - searchPreferredStart).toFixed(2)}ms, results: ${preferredResult.length}, error: ${!!preferredSearchError}`);
        
        if (signal.aborted) return;
        
        // 检查preferred source结果
        if (preferredResult.length > 0) {
          logger.info(`[SUCCESS] Preferred source "${preferredSource}" found ${preferredResult.length} results for "${q}"`);
          await processAndSetResults(preferredResult, false);
          set({ loading: false });
        } else {
          // 降级策略：preferred source失败时立即尝试所有源
          if (preferredSearchError) {
            logger.warn(`[FALLBACK] Preferred source "${preferredSource}" failed with error, trying all sources immediately`);
          } else {
            logger.warn(`[FALLBACK] Preferred source "${preferredSource}" returned 0 results for "${q}", trying all sources immediately`);
          }
          
          // 立即尝试所有源，不再依赖后台搜索
          const fallbackStart = performance.now();
          logger.info(`[PERF] FALLBACK search (all sources) START - query: "${q}"`);
          
          try {
            const { results: allResults } = await api.searchVideos(q);
            const fallbackEnd = performance.now();
            logger.info(`[PERF] FALLBACK search END - took ${(fallbackEnd - fallbackStart).toFixed(2)}ms, total results: ${allResults.length}`);
            
            const filteredResults = allResults.filter(item => item.title === q);
            logger.info(`[FALLBACK] Filtered results: ${filteredResults.length} matches for "${q}"`);
            
            if (filteredResults.length > 0) {
              logger.info(`[SUCCESS] FALLBACK search found results, proceeding with ${filteredResults[0].source_name}`);
              await processAndSetResults(filteredResults, false);
              set({ loading: false });
            } else {
              logger.error(`[ERROR] FALLBACK search found no matching results for "${q}"`);
              set({ 
                error: `未找到 "${q}" 的播放源，请检查标题或稍后重试`,
                loading: false 
              });
            }
          } catch (fallbackError) {
            logger.error(`[ERROR] FALLBACK search FAILED:`, fallbackError);
            set({ 
              error: `搜索失败：${fallbackError instanceof Error ? fallbackError.message : '网络错误，请稍后重试'}`,
              loading: false 
            });
          }
        }
        
        // 后台搜索（如果preferred source成功的话）
        if (preferredResult.length > 0) {
          const searchAllStart = performance.now();
          logger.info(`[PERF] API searchVideos (background) START`);
          
          try {
            const { results: allResults } = await api.searchVideos(q);
            
            const searchAllEnd = performance.now();
            logger.info(`[PERF] API searchVideos (background) END - took ${(searchAllEnd - searchAllStart).toFixed(2)}ms, results: ${allResults.length}`);
            
            if (signal.aborted) return;
            await processAndSetResults(allResults.filter(item => item.title === q), true);
          } catch (backgroundError) {
            logger.warn(`[WARN] Background search failed, but preferred source already succeeded:`, backgroundError);
          }
        }
      } else {
        // Standard navigation: fetch resources, then fetch details one by one
        const resourcesStart = performance.now();
        logger.info(`[PERF] API getResources START - query: "${q}"`);
        
        try {
          const allResources = await api.getResources(signal);
          
          const resourcesEnd = performance.now();
          logger.info(`[PERF] API getResources END - took ${(resourcesEnd - resourcesStart).toFixed(2)}ms, resources: ${allResources.length}`);
          
          const enabledResources = videoSource.enabledAll
            ? allResources
            : allResources.filter((r) => videoSource.sources[r.key]);

          logger.info(`[PERF] Enabled resources: ${enabledResources.length}/${allResources.length}`);
          
          if (enabledResources.length === 0) {
            logger.error(`[ERROR] No enabled resources available for search`);
            set({ 
              error: "没有可用的视频源，请检查设置或联系管理员",
              loading: false 
            });
            return;
          }

          let firstResultFound = false;
          let totalResults = 0;
          const searchPromises = enabledResources.map(async (resource) => {
            try {
              const searchStart = performance.now();
              const { results } = await api.searchVideo(q, resource.key, signal);
              const searchEnd = performance.now();
              logger.info(`[PERF] API searchVideo (${resource.name}) took ${(searchEnd - searchStart).toFixed(2)}ms, results: ${results.length}`);
              
              if (results.length > 0) {
                totalResults += results.length;
                logger.info(`[SUCCESS] Source "${resource.name}" found ${results.length} results for "${q}"`);
                await processAndSetResults(results, true);
                if (!firstResultFound) {
                  set({ loading: false }); // Stop loading indicator on first result
                  firstResultFound = true;
                  logger.info(`[SUCCESS] First result found from "${resource.name}", stopping loading indicator`);
                }
              } else {
                logger.warn(`[WARN] Source "${resource.name}" returned 0 results for "${q}"`);
              }
            } catch (error) {
              logger.error(`[ERROR] Failed to fetch from ${resource.name}:`, error);
            }
          });

          await Promise.all(searchPromises);
          
          // 检查是否找到任何结果
          if (totalResults === 0) {
            logger.error(`[ERROR] All sources returned 0 results for "${q}"`);
            set({ 
              error: `未找到 "${q}" 的播放源，请尝试其他关键词或稍后重试`,
              loading: false 
            });
          } else {
            logger.info(`[SUCCESS] Standard search completed, total results: ${totalResults}`);
          }
        } catch (resourceError) {
          logger.error(`[ERROR] Failed to get resources:`, resourceError);
          set({ 
            error: `获取视频源失败：${resourceError instanceof Error ? resourceError.message : '网络错误，请稍后重试'}`,
            loading: false 
          });
          return;
        }
      }

      const favoriteCheckStart = performance.now();
      const finalState = get();
      
      // 最终检查：如果所有搜索都完成但仍然没有结果
      if (finalState.searchResults.length === 0 && !finalState.error) {
        logger.error(`[ERROR] All search attempts completed but no results found for "${q}"`);
        set({ error: `未找到 "${q}" 的播放源，请检查标题拼写或稍后重试` });
      } else if (finalState.searchResults.length > 0) {
        logger.info(`[SUCCESS] DetailStore.init completed successfully with ${finalState.searchResults.length} sources`);
      }

      if (finalState.detail) {
        const { source, id } = finalState.detail;
        logger.info(`[INFO] Checking favorite status for source: ${source}, id: ${id}`);
        try {
          const isFavorited = await isWorkFavorited(source, id.toString(), finalState.favContext);
          set({ isFavorited });
          logger.info(`[INFO] Favorite status: ${isFavorited}`);
        } catch (favoriteError) {
          logger.warn(`[WARN] Failed to check favorite status:`, favoriteError);
        }
      } else {
        logger.warn(`[WARN] No detail found after all search attempts for "${q}"`);
      }
      
      const favoriteCheckEnd = performance.now();
      logger.info(`[PERF] Favorite check took ${(favoriteCheckEnd - favoriteCheckStart).toFixed(2)}ms`);
      
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        logger.error(`[ERROR] DetailStore.init caught unexpected error:`, e);
        const errorMessage = e instanceof Error ? e.message : "获取数据失败";
        set({ error: `搜索失败：${errorMessage}` });
      } else {
        logger.info(`[INFO] DetailStore.init aborted by user`);
      }
    } finally {
      if (!signal.aborted) {
        set({ loading: false, allSourcesLoaded: true });
        logger.info(`[INFO] DetailStore.init cleanup completed`);
      }
      
      const perfEnd = performance.now();
      logger.info(`[PERF] DetailStore.init COMPLETE - total time: ${(perfEnd - perfStart).toFixed(2)}ms`);
    }
  },

  setDetail: async (detail) => {
    const { source, id } = detail;
    if(api.isLibreTV&&(get().sessionScope!==api.sessionScopeKey||!get().searchResults.some(x=>x.source===source&&String(x.id)===String(id)&&x.title===detail.title)))return;
    const {controller,detail:previous,favContext}=get(),base=api.baseURL;
    const same=previous?.source===source&&String(previous.id)===String(id);
    const sharedDouban=validDoubanKey(favContext?.doubanId);
    set({detail,...(!same&&!sharedDouban?{isFavorited:false}:{})});
    if(same||sharedDouban)return;
    const session=api.sessionScopeKey,key=favoriteKey(source,id),version=++favoriteVersion;
    if(favoritePending.has(key))return;
    try{
      const isFavorited = await FavoriteManager.isFavorited(source, id.toString());
      if(version===favoriteVersion&&session===api.sessionScopeKey&&get().controller===controller&&api.baseURL===base&&get().detail?.source===source&&String(get().detail?.id)===String(id))set({isFavorited});
    }catch(error){logger.warn("Favorite read failed after source selection",error);}
  },

  abort: () => {
    get().controller?.abort();
  },

  toggleFavorite: async () => {
    const { detail, favContext } = get();
    if (!detail||api.isLibreTV&&get().sessionScope!==api.sessionScopeKey) return;
    const base=api.baseURL,session=api.sessionScopeKey;

    const { source, id, title, poster, source_name, episodes, year, type_name } = detail;
    const doubanKey = validDoubanKey(favContext?.doubanId);
    const resolvedType = favContext?.mediaType || explicitMediaType(type_name);
    const favoriteItem = {
      cover: (doubanKey && favContext?.cover) ? favContext.cover : poster,
      title,
      poster,
      source_name: doubanKey ? "豆瓣" : source_name,
      total_episodes: episodes.length,
      search_title: get().q!,
      year: favContext?.year || year || "",
      ...(resolvedType ? { mediaType: resolvedType } : {}),
      ...(doubanKey ? { doubanId: doubanKey } : {}),
    };

    const targetSource = doubanKey ? "douban" : source;
    const targetId = doubanKey || id.toString();
    const key=favoriteKey(source,id,doubanKey),version=++favoriteVersion;
    favoritePending.set(key,version);
    try{
      let newIsFavorited: boolean;
      if (doubanKey) {
        const hasDouban = await FavoriteManager.isFavorited("douban", doubanKey);
        const hasSource = !hasDouban && await FavoriteManager.isFavorited(source, id.toString());
        if (hasDouban || hasSource) {
          if (hasDouban) await FavoriteManager.remove("douban", doubanKey);
          if (hasSource) await FavoriteManager.remove(source, id.toString());
          newIsFavorited = false;
        } else {
          await FavoriteManager.save("douban", doubanKey, favoriteItem);
          newIsFavorited = true;
        }
      } else {
        newIsFavorited = await FavoriteManager.toggle(targetSource, targetId, favoriteItem);
      }
      if(favoritePending.get(key)===version&&session===api.sessionScopeKey&&api.baseURL===base&&get().detail?.source===source&&String(get().detail?.id)===String(id))set({isFavorited:newIsFavorited});
    }catch(error){logger.warn("Favorite toggle failed",error);}
    finally{if(favoritePending.get(key)===version)favoritePending.delete(key);}
  },

  markSourceAsFailed: (source: string, reason: string) => {
    const { failedSources } = get();
    const newFailedSources = new Set(failedSources);
    newFailedSources.add(source);
    
    logger.warn(`[SOURCE_FAILED] Marking source "${source}" as failed due to: ${reason}`);
    logger.info(`[SOURCE_FAILED] Total failed sources: ${newFailedSources.size}`);
    
    set({ failedSources: newFailedSources });
  },

  getNextAvailableSource: (currentSource: string, episodeIndex: number) => {
    const { searchResults, failedSources } = get();
    
    logger.info(`[SOURCE_SELECTION] Looking for alternative to "${currentSource}" for episode ${episodeIndex + 1}`);
    logger.info(`[SOURCE_SELECTION] Failed sources: [${Array.from(failedSources).join(', ')}]`);
    
    // 过滤掉当前source和已失败的sources
    const availableSources = searchResults.filter(result => 
      result.source !== currentSource && 
      !failedSources.has(result.source) &&
      result.episodes && 
      result.episodes.length > episodeIndex
    );
    
    logger.info(`[SOURCE_SELECTION] Available sources: ${availableSources.length}`);
    availableSources.forEach(source => {
      logger.info(`[SOURCE_SELECTION] - ${source.source} (${source.source_name}): ${source.episodes?.length || 0} episodes`);
    });
    
    if (availableSources.length === 0) {
      logger.error(`[SOURCE_SELECTION] No available sources for episode ${episodeIndex + 1}`);
      return null;
    }
    
    // 优先选择有高分辨率的source
    const sortedSources = availableSources.sort((a, b) => {
      const aResolution = a.resolution || '';
      const bResolution = b.resolution || '';
      
      // 优先级: 1080p > 720p > 其他 > 无分辨率
      const resolutionPriority = (res: string) => {
        if (res.includes('1080')) return 4;
        if (res.includes('720')) return 3;
        if (res.includes('480')) return 2;
        if (res.includes('360')) return 1;
        return 0;
      };
      
      return resolutionPriority(bResolution) - resolutionPriority(aResolution);
    });
    
    const selectedSource = sortedSources[0];
    logger.info(`[SOURCE_SELECTION] Selected fallback source: ${selectedSource.source} (${selectedSource.source_name}) with resolution: ${selectedSource.resolution || 'unknown'}`);
    
    return selectedSource;
  },
}));

export const sourcesSelector = (state: DetailState) => state.sources;
export default useDetailStore;
export const episodesSelectorBySource = (source: string) => (state: DetailState) =>
  state.searchResults.find((r) => r.source === source)?.episodes || [];
