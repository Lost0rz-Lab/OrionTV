import React, { useState, useRef, useEffect } from "react";
import { Modal, View, TextInput, StyleSheet, ActivityIndicator, Alert, Keyboard, InteractionManager, Platform, Pressable, TVFocusGuideView } from "react-native";
import { usePathname, useRouter } from "expo-router";
import Toast from "react-native-toast-message";
import useAuthStore from "@/stores/authStore";
import { useSettingsStore } from "@/stores/settingsStore";
import useHomeStore from "@/stores/homeStore";
import { api } from "@/services/api";
import { LoginCredentialsManager } from "@/services/storage";
import { ThemedView } from "./ThemedView";
import { ThemedText } from "./ThemedText";
import { StyledButton } from "./StyledButton";

const LoginModal = () => {
  const { isLoginModalVisible, hideLoginModal, checkLoginStatus, loginLibreTV } = useAuthStore();
  const { serverConfig, apiBaseUrl } = useSettingsStore();
  const { refreshPlayRecords } = useHomeStore();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState("");
  const submitting = useRef(false);
  const tvOS = Platform.OS === "ios" && Platform.isTV;
  const usernameInputRef = useRef<TextInput>(null);
  const passwordInputRef = useRef<TextInput>(null);
  const pathname = usePathname();
  const router=useRouter();
  const isSettingsPage = pathname.includes("settings");

  const [isModalReady, setIsModalReady] = useState(false);
  const initialTVFocus=useRef(false);
  useEffect(()=>{if(!isLoginModalVisible||isSettingsPage)initialTVFocus.current=false;},[isLoginModalVisible,isSettingsPage]);

  // Load saved credentials when modal opens
  useEffect(() => {
    if (isLoginModalVisible && !isSettingsPage) {
            // 先确保键盘状态清理
      if (!tvOS) Keyboard.dismiss();
      setStatus("");

      const loadCredentials = async () => {
        if (api.isLibreTV) { setUsername(""); setPassword(""); return; }
        const savedCredentials = await LoginCredentialsManager.get();
        if (savedCredentials) {
          setUsername(savedCredentials.username);
          setPassword(savedCredentials.password);
        }
      };
      loadCredentials();

      // 延迟设置 Modal 就绪状态
      const readyTimeout = setTimeout(() => {
        setIsModalReady(true);
      }, 300);

      return () => {
        clearTimeout(readyTimeout);
        setIsModalReady(false);
      };
    }
  }, [isLoginModalVisible, isSettingsPage, tvOS]);

  const isPasswordOnlyAuth = api.isLibreTV || serverConfig?.StorageType === "localstorage";

  // Focus management with better TV remote handling
  useEffect(() => {
    if (isModalReady && isLoginModalVisible && !isSettingsPage && (!tvOS || !initialTVFocus.current)) {
      const isUsernameVisible = !isPasswordOnlyAuth;

      // Use a small delay to ensure the modal is fully rendered
      const focusTimeout = setTimeout(() => {
        const input=isUsernameVisible?usernameInputRef.current:passwordInputRef.current;
        if(input){if(tvOS)initialTVFocus.current=true;input.focus();}
      }, 300);

      return () => clearTimeout(focusTimeout);
    }
  }, [isModalReady, isLoginModalVisible, isPasswordOnlyAuth, isSettingsPage, tvOS]);

  // 清理 effect - 确保 Modal 关闭时清理所有状态
  useEffect(() => {
    return () => {
      Keyboard.dismiss();
      setIsModalReady(false);
    };
  }, []);

  const handleLogin = async () => {
    if (submitting.current) return;
    const isLocalStorage = isPasswordOnlyAuth;
    if (!password || (!isLocalStorage && !username)) {
      setStatus(isLocalStorage ? "请输入密码" : "请输入用户名和密码");
      return;
    }
    submitting.current = true;
    setIsLoading(true);
    setStatus("正在验证密码…");
    if (!tvOS) Keyboard.dismiss();
    try {
      if (api.isLibreTV) {
        await loginLibreTV(password, () => setStatus("密码已提交，正在验证会话…"));
        setPassword("");
      } else {
        const result = await api.login(isLocalStorage ? undefined : username, password);
        if (!result.ok) throw new Error("服务器未确认登录");
        await checkLoginStatus(apiBaseUrl);
        if (!useAuthStore.getState().isLoggedIn) throw new Error("会话验证失败，请重试");
        const saveOutcome =
          typeof LoginCredentialsManager.saveWithStatus === "function"
            ? await LoginCredentialsManager.saveWithStatus({ username, password })
            : { status: "ok" as const };
        if (saveOutcome.status === "write_failed") {
          Toast.show({ type: "error", text1: "登录成功，但安全凭据保存失败，重启后可能需要重新登录" });
        }
      }
      hideLoginModal();
      setIsModalReady(false);
      Toast.show({ type: "success", text1: "登录成功" });
      // Refresh data after authentication; never make it a condition for dismissing the login dialog.
      void refreshPlayRecords().catch(() => {});
      if (!tvOS) InteractionManager.runAfterInteractions(() => {
        Alert.alert("免责声明", "本应用仅提供影视信息搜索服务，所有内容均来自第三方网站。本站不存储任何视频资源，不对任何内容的准确性、合法性、完整性负责。", [{ text: "确定" }]);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "登录请求失败";
      setStatus(message);
      if (!api.isLibreTV) useAuthStore.getState().showLoginModal();
    } finally {
      submitting.current = false;
      setIsLoading(false);
    }
  };

  // Handle navigation between inputs using returnKeyType
  const handleUsernameSubmit = () => {
    passwordInputRef.current?.focus();
  };

  const FocusContainer = tvOS ? TVFocusGuideView : View;
  const dialog = (
      <FocusContainer style={styles.overlay} {...(tvOS ? { autoFocus:true, trapFocusUp: true, trapFocusDown: true, trapFocusLeft: true, trapFocusRight: true } : {})}>
        <ThemedView style={[styles.container,tvOS&&styles.tvContainer]}>
          <ThemedText style={[styles.title,tvOS&&styles.tvTitle]}>需要登录</ThemedText>
          <ThemedText style={[styles.subtitle,tvOS&&styles.tvSubtitle]}>服务器需要验证您的身份</ThemedText>
          {!isPasswordOnlyAuth && (
            <TextInput
              ref={usernameInputRef}
              style={[styles.input,tvOS&&styles.tvInput]}
              placeholder="请输入用户名"
              placeholderTextColor="#888"
              value={username}
              onChangeText={setUsername}
              returnKeyType="next"
              onSubmitEditing={handleUsernameSubmit}
              blurOnSubmit={false}
            />
          )}
          <TextInput
            ref={passwordInputRef}
            style={[styles.input,tvOS&&styles.tvInput]}
            placeholder="请输入密码"
            placeholderTextColor="#888"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            returnKeyType="go"
            // tvOS keyboard Return only finishes text entry; the explicit button submits.
            onSubmitEditing={tvOS ? () => passwordInputRef.current?.blur() : handleLogin}
          />
          {status ? <ThemedText style={styles.status}>{status}</ThemedText> : null}
          {tvOS ? (
            <Pressable accessibilityRole="button" accessibilityLabel="登录" focusable
              onPress={handleLogin} style={({ focused }) => [styles.tvButton, focused && styles.tvFocused]}>
              {({ focused }) => (
                <ThemedText style={[styles.tvButtonText, styles.tvPrimaryText, focused && styles.tvFocusedText]}>{isLoading ? "登录中…" : "登录"}</ThemedText>
              )}
            </Pressable>
          ) : <StyledButton
            text={isLoading ? "" : "登录"}
            onPress={handleLogin}
            disabled={isLoading}
            style={styles.button}
            hasTVPreferredFocus={!serverConfig || isPasswordOnlyAuth}
          >
            {isLoading && <ActivityIndicator color="#fff" />}
          </StyledButton>}
          {tvOS&&<Pressable accessibilityRole="button" accessibilityLabel="返回设置" focusable onPress={()=>router.push("/settings")} style={({focused})=>[styles.tvSettingsButton,focused&&styles.tvFocused]}>{({ focused }) => <ThemedText style={[styles.tvButtonText, focused && styles.tvFocusedText]}>返回设置</ThemedText>}</Pressable>}
        </ThemedView>
      </FocusContainer>
  );
  // UIKit modal presentation can steal the focus engine from the app scene on tvOS.
  // Keep the dialog in the existing scene; non-tvOS retains the native modal.
  if (tvOS) return isLoginModalVisible && !isSettingsPage ? <View style={styles.tvOverlay}>{dialog}</View> : null;
  return <Modal transparent visible={isLoginModalVisible && !isSettingsPage} animationType="fade" onRequestClose={hideLoginModal}>{dialog}</Modal>;
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    justifyContent: "center",
    alignItems: "center",
  },
  container: {
    width: "80%",
    maxWidth: 400,
    padding: 24,
    borderRadius: 12,
    alignItems: "center",
  },
  title: {
    fontSize: 22,
    fontWeight: "bold",
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: "#ccc",
    marginBottom: 20,
    textAlign: "center",
  },
  input: {
    width: "100%",
    height: 50,
    backgroundColor: "#333",
    borderRadius: 8,
    paddingHorizontal: 16,
    color: "#fff",
    fontSize: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#555",
  },
  status: { color: "#fff", fontSize: 16, textAlign: "center", marginBottom: 12 },
  tvContainer:{width:"56%",maxWidth:780,padding:44,borderRadius:26,backgroundColor:"rgba(18, 22, 32, 0.96)",borderWidth:1,borderColor:"rgba(255, 255, 255, 0.14)"},
  tvTitle:{fontSize:36,lineHeight:44,fontWeight:"800",color:"#FFFFFF"},
  tvSubtitle:{fontSize:22,lineHeight:30,color:"#94A3B8"},
  tvInput:{height:68,fontSize:26,borderRadius:16,backgroundColor:"rgba(255, 255, 255, 0.08)",borderColor:"rgba(255, 255, 255, 0.16)",paddingHorizontal:22},
  tvOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 999 },
  tvButton: { width: "100%", minHeight: 64, borderRadius: 999, borderWidth: 2, borderColor: "rgba(255,255,255,0.20)", backgroundColor: "rgba(255, 255, 255, 0.88)", justifyContent: "center", alignItems: "center" },
  tvFocused: { borderColor: "#FFFFFF", backgroundColor: "#FFFFFF", transform: [{ scale: 1.02 }] },
  tvSettingsButton:{width:"100%",minHeight:60,borderRadius:999,borderWidth:2,borderColor:"rgba(255,255,255,0.12)",backgroundColor:"rgba(255,255,255,0.08)",marginTop:14,justifyContent:"center",alignItems:"center"},
  tvButtonText: { color: "#F1F5F9", fontSize: 24, lineHeight:32, fontWeight: "700" },
  tvPrimaryText: { color: "#0B0D13" },
  tvFocusedText: { color: "#0B0D13" },
  button: {
    width: "100%",
    height: 50,
  },
});

export default LoginModal;
