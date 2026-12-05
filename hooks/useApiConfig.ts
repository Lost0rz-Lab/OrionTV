import { useSettingsStore } from "@/stores/settingsStore";
import type { ServerConfig } from "@/services/api";

export type ApiConfigState = "unconfigured" | "validating" | "invalid" | "valid";

export interface ApiConfigStatus {
  state: ApiConfigState;
  isConfigured: boolean;
  isValidating: boolean;
  isValid: boolean | null;
  error: string | null;
  needsConfiguration: boolean;
}

export interface ApiConfigSnapshot {
  apiBaseUrl: string;
  serverConfig: ServerConfig | null;
  isLoadingServerConfig: boolean;
  serverConfigError: string | null;
}

export const deriveApiConfigStatus = ({
  apiBaseUrl,
  serverConfig,
  isLoadingServerConfig,
  serverConfigError,
}: ApiConfigSnapshot): ApiConfigStatus => {
  const isConfigured = Boolean(apiBaseUrl.trim());

  if (!isConfigured) {
    return {
      state: "unconfigured",
      isConfigured: false,
      needsConfiguration: true,
      isValidating: false,
      isValid: false,
      error: null,
    };
  }

  if (isLoadingServerConfig || (!serverConfig && !serverConfigError)) {
    return {
      state: "validating",
      isConfigured: true,
      needsConfiguration: false,
      isValidating: true,
      isValid: null,
      error: null,
    };
  }

  if (serverConfig && !serverConfigError) {
    return {
      state: "valid",
      isConfigured: true,
      needsConfiguration: false,
      isValidating: false,
      isValid: true,
      error: null,
    };
  }

  return {
    state: "invalid",
    isConfigured: true,
    needsConfiguration: false,
    isValidating: false,
    isValid: false,
    error: serverConfigError || "服务器配置验证失败，请检查设置",
  };
};

// The settings store owns the single configuration request. Consumers only observe it.
export const useApiConfig = (): ApiConfigStatus => {
  const { apiBaseUrl, serverConfig, isLoadingServerConfig, serverConfigError } = useSettingsStore();
  return deriveApiConfigStatus({
    apiBaseUrl,
    serverConfig,
    isLoadingServerConfig,
    serverConfigError,
  });
};

export const getApiConfigErrorMessage = (status: ApiConfigStatus): string => {
  switch (status.state) {
    case "unconfigured":
      return "请点击右上角设置按钮，配置您的服务器地址";
    case "validating":
      return "正在验证服务器配置...";
    case "invalid":
      return status.error || "服务器配置验证失败，请检查设置";
    case "valid":
      return "";
  }
};
