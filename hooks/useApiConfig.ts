import { useSettingsStore } from '@/stores/settingsStore';

export interface ApiConfigStatus {
  isConfigured: boolean;
  isValidating: boolean;
  isValid: boolean | null;
  error: string | null;
  needsConfiguration: boolean;
}

// The settings store owns the single configuration request. Consumers only observe it.
export const useApiConfig = (): ApiConfigStatus => {
  const { apiBaseUrl, serverConfig, isLoadingServerConfig, serverConfigError } = useSettingsStore();
  const isConfigured = Boolean(apiBaseUrl.trim());
  return {
    isConfigured,
    needsConfiguration: !isConfigured,
    isValidating: isLoadingServerConfig,
    isValid: isConfigured ? (isLoadingServerConfig ? null : Boolean(serverConfig)) : false,
    error: serverConfigError,
  };
};

export const getApiConfigErrorMessage = (status: ApiConfigStatus): string => {
  if (status.needsConfiguration) {
    return '请点击右上角设置按钮，配置您的服务器地址';
  }

  if (status.error) {
    return status.error;
  }

  if (status.isValidating) {
    return '正在验证服务器配置...';
  }

  if (status.isValid === false) {
    return '服务器配置验证失败，请检查设置';
  }

  return '加载失败，请重试';
};