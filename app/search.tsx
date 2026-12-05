import Toast from "react-native-toast-message";
import React, { useState, useRef, useEffect, useMemo } from "react";
import { View, TextInput, StyleSheet, Alert, Keyboard, TouchableOpacity } from "react-native";
import { ThemedView } from "@/components/ThemedView";
import { ThemedText } from "@/components/ThemedText";
import VideoCard from "@/components/VideoCard";
import VideoLoadingAnimation from "@/components/VideoLoadingAnimation";
import { api, SearchResult } from "@/services/api";
import useAuthStore from "@/stores/authStore";
import { Search, QrCode } from "lucide-react-native";
import { StyledButton } from "@/components/StyledButton";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { RemoteControlModal } from "@/components/RemoteControlModal";
import { useSettingsStore } from "@/stores/settingsStore";
import { useRouter,useLocalSearchParams } from "expo-router";
import {useIsFocused} from "@react-navigation/native";
import { Colors } from "@/constants/Colors";
import CustomScrollView from "@/components/CustomScrollView";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { getCommonResponsiveStyles } from "@/utils/ResponsiveStyles";
import ResponsiveNavigation from "@/components/navigation/ResponsiveNavigation";
import ResponsiveHeader from "@/components/navigation/ResponsiveHeader";
import TVTopNav, { useTVNav } from "@/components/tv/TVTopNav";
import { DeviceUtils } from "@/utils/DeviceUtils";
import {groupSearchWorks,SearchWork} from "@/utils/tvSearchWorks";
import {createSelectionHandoff} from "@/services/tvSelectionHandoff";
import {readCatalogRelink,confirmCatalogRelink,resetCatalogRelink,readCatalogAssociation} from "@/services/tvCatalogAssociation";
import Logger from '@/utils/Logger';

const logger = Logger.withTag('SearchScreen');

export default function SearchScreen() {
  const {initialQuery,relinkToken}=useLocalSearchParams<{initialQuery?:string;relinkToken?:string}>();
  const relink=readCatalogRelink(relinkToken);
  const [relinkCandidate,setRelinkCandidate]=useState<SearchResult|null>(null);
  const focused=useIsFocused();
  const base=useSettingsStore(s=>s.apiBaseUrl),signedIn=useAuthStore(s=>s.isLoggedIn);
  const sessionKey=api.sessionScopeKey;
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [submittedQuery,setSubmittedQuery]=useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textInputRef = useRef<TextInput>(null);
  const searchController = useRef<AbortController | null>(null);
  useEffect(() => () => searchController.current?.abort(), []);
  useEffect(()=>{if(!focused){searchController.current?.abort();setLoading(false);}},[focused]);
  useEffect(()=>{searchController.current?.abort();setResults([]);setRelinkCandidate(null);setLoading(false);setError(null);},[base,signedIn,sessionKey]);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const { showModal: showRemoteModal, lastMessage, messageNonce, targetPage, clearMessage } = useRemoteControlStore();
  const { remoteInputEnabled } = useSettingsStore();
  const router = useRouter();
  const tvNav = useTVNav("search", signedIn);

  // 响应式布局配置
  const responsiveConfig = useResponsiveLayout();
  const commonStyles = getCommonResponsiveStyles(responsiveConfig);
  const { deviceType, spacing } = responsiveConfig;

  useEffect(() => {
    if (lastMessage && targetPage === 'search') {
      logger.debug("Received remote input:", lastMessage);
      setKeyword(lastMessage);
      void handleSearch(lastMessage);
      clearMessage(); // Clear the message after processing
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMessage, messageNonce, targetPage]);

  // useEffect(() => {
  //   // Focus the text input when the screen loads
  //   const timer = setTimeout(() => {
  //     textInputRef.current?.focus();
  //   }, 200);
  //   return () => clearTimeout(timer);
  // }, []);

  const handleSearch = async (searchText?: string) => {
    const term = (typeof searchText === "string" ? searchText : keyword).trim();
    if (!term.trim()) {
      Keyboard.dismiss();
      return;
    }
    Keyboard.dismiss();
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setResults([]);
    setRelinkCandidate(null);
    setSubmittedQuery(term.trim());
    setLoading(true);
    setError(null);
    try {
      const response = await api.searchVideos(term, controller.signal, items => {
        if (!controller.signal.aborted && searchController.current === controller) setResults(items);
      });
      if (controller.signal.aborted || searchController.current !== controller) return;
      if (response.results.length > 0) {
        setResults(response.results);
        if (response.partial) Toast.show({ type: "info", text1: "部分来源搜索未完成" });
      } else {
        setError(response.partial ? "部分来源不可用，请稍后重试" : "没有找到相关内容");
      }
    } catch (err) {
      if (controller.signal.aborted || searchController.current !== controller) return;
      setError("搜索未完整完成，请稍后重试。");
      logger.info("Search failed:", err);
    } finally {
      if (searchController.current === controller && !controller.signal.aborted) setLoading(false);
    }
  };

  useEffect(()=>{if(typeof initialQuery==="string"&&initialQuery.trim()){setKeyword(initialQuery);void handleSearch(initialQuery);}},[initialQuery,relinkToken]);
  const onSearchPress = () => handleSearch();

  const handleQrPress = () => {
    if (!remoteInputEnabled) {
      Alert.alert("远程输入未启用", "请先在设置页面中启用远程输入功能", [
        { text: "取消", style: "cancel" },
        { text: "去设置", onPress: () => router.push("/settings") },
      ]);
      return;
    }
    showRemoteModal('search');
  };

  const renderItem = ({ item }: { item: SearchResult; index: number }) => (
    <VideoCard
      id={item.id.toString()}
      source={item.source}
      title={item.title}
      poster={item.poster}
      year={item.year}
      sourceName={item.source_name}
      api={api}
    />
  );

  const grouped=deviceType==="tv"&&api.isLibreTV;
  const works=useMemo(()=>grouped?groupSearchWorks(results,submittedQuery):[],[grouped,results,submittedQuery]);
  const selecting=grouped&&!!relink;
  const chooseRelink=()=>{
    if(!relinkToken||!relinkCandidate)return;
    const selected=results.find(x=>x.source===relinkCandidate.source&&String(x.id)===String(relinkCandidate.id)&&x.title===relinkCandidate.title);
    if(!selected?.episodes?.length){setRelinkCandidate(null);setError("该候选已不可用，请重新选择");return;}
    if(confirmCatalogRelink(relinkToken,selected))router.back();else setError("关联请求已失效，请返回影片详情重新操作");
  };
  const renderRelink=({item}:{item:SearchResult;index:number})=><VideoCard id={String(item.id)} source={item.source} title={item.title} poster={item.poster} year={item.year||"年份未知"} sourceName={item.source_name} workSummary={(relinkCandidate?.source===item.source&&String(relinkCandidate.id)===String(item.id)?"✓ 待确认 · ":"")+(item.type_name||"类型未知")+" · "+(item.episodes?.length?"可播放":"暂无片源")} onWorkSelect={()=>setRelinkCandidate(item)} api={api}/>;
  const renderWork=({item:work}:{item:SearchWork;index:number})=>(
    <VideoCard id={String(work.item.id)} source={work.item.source} title={work.item.title}
      poster={work.item.poster} year={work.item.year||"年份未知"} mediaType={work.identity?.type}
      searchWork createHandoff={()=>createSelectionHandoff("search",work.item)} workSummary={work.identity?(work.identity.type==="movie"?"电影":"剧集")+" · "+work.sourceCount+" 个来源":"待确认 · "+(work.item.type_name||work.item.source_name)} api={api}/>
  );

  // 动态样式
  const dynamicStyles = createResponsiveStyles(deviceType, spacing);

  const renderSearchContent = () => (
    <>
      <View style={dynamicStyles.searchContainer}>
        <TouchableOpacity
          activeOpacity={1}
          style={[
            dynamicStyles.inputContainer,
            {
              borderColor: isInputFocused ? Colors.dark.primary : "transparent",
            },
          ]}
          onPress={() => textInputRef.current?.focus()}
        >
          <TextInput
            ref={textInputRef}
            style={dynamicStyles.input}
            placeholder="搜索电影、剧集..."
            placeholderTextColor="#888"
            value={keyword}
            onChangeText={setKeyword}
            onSubmitEditing={onSearchPress}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            returnKeyType="search"
          />
        </TouchableOpacity>
        <StyledButton style={dynamicStyles.searchButton} onPress={onSearchPress}>
          <Search size={deviceType === 'mobile' ? 20 : 24} color="white" />
        </StyledButton>
        {deviceType !== 'mobile' && (
          <StyledButton style={dynamicStyles.qrButton} onPress={handleQrPress}>
            <QrCode size={deviceType === 'tv' ? 24 : 20} color="white" />
          </StyledButton>
        )}
      </View>

      {selecting&&<View style={{paddingHorizontal:24,paddingVertical:12,gap:12}}>
        <ThemedText style={{fontSize:24,fontWeight:"600"}}>重新搜索关联 · {relink.title}</ThemedText>
        <ThemedText>逐条显示来源，请核对海报、年份和类型，选中后确认关联。</ThemedText>
        {relinkCandidate&&<ThemedText>待确认：{relinkCandidate.title} · {relinkCandidate.year||"年份未知"} · {relinkCandidate.type_name||"类型未知"} · {relinkCandidate.source_name}</ThemedText>}
        <View style={{flexDirection:"row",gap:20}}>
          {relinkCandidate&&<StyledButton text="确认关联" disabled={!relinkCandidate.episodes?.length} onPress={chooseRelink}/>}
          {readCatalogAssociation(relink)&&<StyledButton text="恢复自动匹配" onPress={()=>{if(relinkToken&&resetCatalogRelink(relinkToken))router.back();}}/>}
          <StyledButton text="取消" onPress={()=>router.back()}/>
        </View>
      </View>}
      {grouped&&!selecting&&works.length>0&&<ThemedText>找到 {works.length} 部候选作品 · 请选择影片</ThemedText>}
      {loading && results.length > 0 && <ThemedText>正在继续搜索其他来源…</ThemedText>}
      {error && results.length > 0 && <ThemedText style={dynamicStyles.errorText}>{error}</ThemedText>}
      {loading && results.length === 0 ? (
        <VideoLoadingAnimation showProgressBar={false} />
      ) : error && results.length === 0 ? (
        <View style={[commonStyles.center, { flex: 1 }]}>
          <ThemedText style={dynamicStyles.errorText}>{error}</ThemedText>
        </View>
      ) : (
        <CustomScrollView
          data={selecting?results:grouped?works:results}
          renderItem={selecting?renderRelink:grouped?renderWork:renderItem}
          keyExtractor={selecting?(item:SearchResult)=>JSON.stringify([item.source,item.id]):grouped?(item:SearchWork)=>item.key:undefined}
          loading={loading && results.length === 0}
          error={results.length ? null : error}
          emptyMessage="输入关键词开始搜索"
        />
      )}
      <RemoteControlModal />
    </>
  );

  if(relinkToken&&!relink)return <ThemedView style={[commonStyles.safeContainer,commonStyles.center]}>
    <ThemedText>重新关联请求已失效，请返回详情重新操作。</ThemedText>
    <StyledButton text="返回" hasTVPreferredFocus onPress={()=>router.back()}/>
  </ThemedView>;
  const content = (
    <ThemedView style={[commonStyles.container, dynamicStyles.container]}>
      {deviceType === 'tv' && <TVTopNav nav={tvNav} signedIn={signedIn} standalone />}
      {renderSearchContent()}
    </ThemedView>
  );

  // 根据设备类型决定是否包装在响应式导航中
  if (deviceType === 'tv') {
    return content;
  }

  return (
    <ResponsiveNavigation>
      <ResponsiveHeader title="搜索" showBackButton />
      {content}
    </ResponsiveNavigation>
  );
}

const createResponsiveStyles = (deviceType: string, spacing: number) => {
  const isMobile = deviceType === 'mobile';
  const minTouchTarget = DeviceUtils.getMinTouchTargetSize();

  return StyleSheet.create({
    container: {
      flex: 1,
      paddingTop: deviceType === 'tv' ? 28 : 0,
    },
    searchContainer: {
      flexDirection: "row",
      paddingHorizontal: spacing,
      marginBottom: spacing,
      alignItems: "center",
      paddingTop: isMobile ? spacing / 2 : 0,
    },
    inputContainer: {
      flex: 1,
      height: isMobile ? minTouchTarget : 50,
      backgroundColor: "#2c2c2e",
      borderRadius: isMobile ? 8 : 8,
      marginRight: spacing / 2,
      borderWidth: 2,
      borderColor: "transparent",
      justifyContent: "center",
    },
    input: {
      flex: 1,
      paddingHorizontal: spacing,
      color: "white",
      fontSize: isMobile ? 16 : 18,
    },
    searchButton: {
      width: isMobile ? minTouchTarget : 50,
      height: isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: isMobile ? 8 : 8,
      marginRight: deviceType !== 'mobile' ? spacing / 2 : 0,
    },
    qrButton: {
      width: isMobile ? minTouchTarget : 50,
      height: isMobile ? minTouchTarget : 50,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: isMobile ? 8 : 8,
    },
    errorText: {
      color: "red",
      fontSize: isMobile ? 14 : 16,
      textAlign: "center",
    },
  });
};
