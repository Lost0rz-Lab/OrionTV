import { DarkTheme, DefaultTheme, ThemeProvider } from "@react-navigation/native";
import { useFonts } from "expo-font";
import { Stack, usePathname } from "expo-router";
import { TVFocusGate, isNativeTV } from "@/components/tv/TVFocusGate";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Platform, StyleSheet, NativeModules, TVEventControl } from "react-native";
import Toast from "react-native-toast-message";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { useSettingsStore } from "@/stores/settingsStore";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import LoginModal from "@/components/LoginModal";
import useAuthStore from "@/stores/authStore";
import { useUpdateStore, initUpdateStore } from "@/stores/updateStore";
import { UpdateModal } from "@/components/UpdateModal";
import { UPDATE_CONFIG } from "@/constants/UpdateConfig";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { SettingsManager } from "@/services/storage";
import Logger from '@/utils/Logger';

const logger = Logger.withTag('RootLayout');

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = "dark";
  const [loaded, error] = useFonts({
    SpaceMono: require("../assets/fonts/SpaceMono-Regular.ttf"),
  });
  const loadSettings=useSettingsStore(s=>s.loadSettings),remoteInputEnabled=useSettingsStore(s=>s.remoteInputEnabled),apiBaseUrl=useSettingsStore(s=>s.apiBaseUrl);
  const startServer=useRemoteControlStore(s=>s.startServer),stopServer=useRemoteControlStore(s=>s.stopServer);
  const checkLoginStatus=useAuthStore(s=>s.checkLoginStatus);
  const loginVisible=useAuthStore(s=>s.isLoginModalVisible);
  const pathname=usePathname();
  const loginBlocksFocus=isNativeTV&&loginVisible&&!pathname.includes("settings");
  const checkForUpdate=useUpdateStore(s=>s.checkForUpdate),lastCheckTime=useUpdateStore(s=>s.lastCheckTime);
  const responsiveConfig = useResponsiveLayout();

  useEffect(()=>{
    if(!isNativeTV)return;
    // Native focused controls own Select; the root gesture recognizers must not cancel their touches.
    TVEventControl.disableGestureHandlersCancelTouches();
    return ()=>TVEventControl.enableGestureHandlersCancelTouches();
  },[]);

  useEffect(() => {
    const initializeApp = async () => {
      const fixture = NativeModules.OrionSessionCookies?.homeFixtureBase;
      if (typeof fixture === "string" && /^https:\/\/127\.0\.0\.1:\d+\/orion$/.test(fixture)) {
        await SettingsManager.save({apiBaseUrl:fixture});
        await loadSettings();
        await useAuthStore.getState().loginLibreTV("fixture-only",()=>{});
      } else await loadSettings();
    };
    void initializeApp().catch(error=>logger.error("App initialization failed",error));
    if(Platform.OS==="android")initUpdateStore(); // Android-only update state
  }, [loadSettings]);

  useEffect(() => {
    if (!NativeModules.OrionSessionCookies?.homeFixtureBase) checkLoginStatus(apiBaseUrl);
  }, [apiBaseUrl, checkLoginStatus]);

  useEffect(() => {
    if (Platform.isTV || loaded || error) {
      SplashScreen.hideAsync();
      if (error) {
        logger.warn(`Error in loading fonts: ${error}`);
      }
    }
  }, [loaded, error]);

  // 检查更新
  useEffect(() => {
    if (loaded && UPDATE_CONFIG.AUTO_CHECK && Platform.OS === 'android') {
      // 检查是否需要自动检查更新
      const shouldCheck = Date.now() - lastCheckTime > UPDATE_CONFIG.CHECK_INTERVAL;
      if (shouldCheck) {
        checkForUpdate(true); // 静默检查
      }
    }
  }, [loaded, lastCheckTime, checkForUpdate]);

  useEffect(() => {
    // 只有在非手机端才启动远程控制服务器
    if (remoteInputEnabled && responsiveConfig.deviceType !== "mobile") {
      startServer();
    } else {
      stopServer();
    }
    return ()=>{stopServer();};
  }, [remoteInputEnabled, startServer, stopServer, responsiveConfig.deviceType]);

  if (!Platform.isTV && !loaded && !error) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider value={colorScheme === "dark" ? DarkTheme : DefaultTheme}>
        <TVFocusGate style={styles.container} blocked={loginBlocksFocus}>
          <Stack>
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="movies" options={{ headerShown: false }} />
            <Stack.Screen name="tv-shows" options={{ headerShown: false }} />
            <Stack.Screen name="detail" options={{ headerShown: false }} />
            {Platform.OS !== "web" && <Stack.Screen name="play" options={{ headerShown: false }} />}
            <Stack.Screen name="search" options={{ headerShown: false }} />
            <Stack.Screen name="live" options={{ headerShown: false }} />
            <Stack.Screen name="settings" options={{ headerShown: false }} />
            <Stack.Screen name="favorites" options={{ headerShown: false }} />
            <Stack.Screen name="+not-found" />
          </Stack>
        </TVFocusGate>
        <Toast />
        <LoginModal />
        <UpdateModal />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
