/**
 * 统一日志管理器
 * 在开发环境输出经过敏感字段脱敏的日志，生产环境不输出业务日志
 */

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

interface LoggerOptions {
  tag?: string;
  level?: LogLevel;
}

const SENSITIVE_KEY_PATTERN =
  /^(?:password|passwd|pwd|secret|cookie|cookies|set-cookie|authcookies|sessioncookie|orion_remote_session|token|sessiontoken|session_token|pairingtoken|pairing_token|qrtoken|qr_token|pair|pairing|pairingurl|pairing_url|pairingcode|pairing_code|pincode|pin_code|authorization|bearer|x-orion-token|x-orion-remote-session|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token)$/i;

const SENSITIVE_QUERY_PARAM_PATTERN =
  /([?&](?:password|passwd|pwd|secret|cookie|session|sessionToken|session_token|token|pair|pairing|pairingToken|pairing_token|qrToken|qr_token|pairingCode|pairing_code|pinCode|pin_code|key|ticket|auth|sig|signature|access_token|refresh_token)=)[^&#\s"'<>]*/gi;

const COOKIE_VALUE_PATTERN =
  /((?:__Host-lt_session|orion_remote_session|sessionToken|pairingToken|qrToken|session|auth|token)\s*=\s*)[A-Za-z0-9_./+=-]+/gi;

const HEADER_SECRET_PATTERN =
  /((?:Set-Cookie|Cookie|Authorization|X-Orion-Remote-Session|X-Orion-Token)\s*:\s*)[^\r\n,;]+/gi;

const BEARER_TOKEN_PATTERN = /\b(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi;

const JSON_SECRET_PATTERN =
  /(['"](?:password|passwd|pwd|secret|cookie|sessionCookie|authCookies|orion_remote_session|token|sessionToken|session_token|pairingToken|pairing_token|qrToken|qr_token|pair|pairingUrl|pairingCode|pinCode|authorization|x-orion-remote-session|x-orion-token|accessToken|access_token|refreshToken|refresh_token)['"]\s*:\s*)(['"])[^'"]*\2/gi;

const URL_IN_TEXT_PATTERN = /https?:\/\/[^\s"'<>)+]+/gi;

export function redactUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const hasAuth = Boolean(parsed.username || parsed.password);
    const hasQuery = Boolean(parsed.search);
    const hasHash = Boolean(parsed.hash);
    const sensitivePath =
      parsed.pathname.includes("/api/play") ||
      parsed.pathname.includes("/media-proxy") ||
      parsed.pathname.includes("/image-proxy") ||
      /\.(?:m3u8|m3u|ts)$/i.test(parsed.pathname);

    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";

    let safe = parsed.toString().replace(/\/$/, parsed.pathname === "/" ? "/" : "");
    if (hasAuth) {
      safe = safe.replace("://", "://[REDACTED]@");
    }
    if (sensitivePath) {
      return `${parsed.origin}/[REDACTED_MEDIA_PATH]`;
    }
    if (hasQuery || hasHash) {
      return `${safe}?[REDACTED]`;
    }
    return safe;
  } catch {
    return rawUrl
      .replace(/https?:\/\/[^/\s@]+@/gi, "https://[REDACTED]@")
      .replace(SENSITIVE_QUERY_PARAM_PATTERN, "$1[REDACTED]");
  }
}

export function redactSensitiveString(input: string): string {
  if (!input) return input;
  return input
    .replace(JSON_SECRET_PATTERN, "$1$2[REDACTED]$2")
    .replace(HEADER_SECRET_PATTERN, "$1[REDACTED]")
    .replace(BEARER_TOKEN_PATTERN, "$1[REDACTED]")
    .replace(COOKIE_VALUE_PATTERN, "$1[REDACTED]")
    .replace(SENSITIVE_QUERY_PARAM_PATTERN, "$1[REDACTED]")
    .replace(URL_IN_TEXT_PATTERN, (matched) => redactUrlForLog(matched));
}

export function sanitizeLogArg(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactSensitiveString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Error) {
    return `${value.name}: ${redactSensitiveString(value.message)}`;
  }
  if (depth >= 4) return "[REDACTED_OBJECT]";
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLogArg(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = sanitizeLogArg(v, depth + 1);
      }
    }
    return out;
  }
  return redactSensitiveString(String(value));
}

class LoggerClass {
  private minLevel: LogLevel = LogLevel.DEBUG;

  setMinLevel(level: LogLevel): void {
    if (__DEV__) {
      this.minLevel = level;
    }
  }

  private formatMessage(level: string, tag: string | undefined, message: any, ...args: any[]): void {
    if (!__DEV__) return;

    const timestamp = new Date().toISOString().slice(11, 23);
    const prefix = tag ? `[${timestamp}][${level}][${tag}]` : `[${timestamp}][${level}]`;
    const safeMessage = sanitizeLogArg(message);
    const safeArgs = args.map((arg) => sanitizeLogArg(arg));

    switch (level) {
      case "DEBUG":
        console.log(prefix, safeMessage, ...safeArgs);
        break;
      case "INFO":
        console.info(prefix, safeMessage, ...safeArgs);
        break;
      case "WARN":
        console.warn(prefix, safeMessage, ...safeArgs);
        break;
      case "ERROR":
        console.error(prefix, safeMessage, ...safeArgs);
        break;
    }
  }

  debug(message: any, ...args: any[]): void;
  debug(options: LoggerOptions, message: any, ...args: any[]): void;
  debug(optionsOrMessage: LoggerOptions | any, message?: any, ...args: any[]): void {
    if (!__DEV__ || this.minLevel > LogLevel.DEBUG) return;
    if (typeof optionsOrMessage === "object" && optionsOrMessage !== null && optionsOrMessage.tag !== undefined) {
      const options = optionsOrMessage as LoggerOptions;
      this.formatMessage("DEBUG", options.tag, message, ...args);
    } else {
      this.formatMessage("DEBUG", undefined, optionsOrMessage, message, ...args);
    }
  }

  info(message: any, ...args: any[]): void;
  info(options: LoggerOptions, message: any, ...args: any[]): void;
  info(optionsOrMessage: LoggerOptions | any, message?: any, ...args: any[]): void {
    if (!__DEV__ || this.minLevel > LogLevel.INFO) return;
    if (typeof optionsOrMessage === "object" && optionsOrMessage !== null && optionsOrMessage.tag !== undefined) {
      const options = optionsOrMessage as LoggerOptions;
      this.formatMessage("INFO", options.tag, message, ...args);
    } else {
      this.formatMessage("INFO", undefined, optionsOrMessage, message, ...args);
    }
  }

  warn(message: any, ...args: any[]): void;
  warn(options: LoggerOptions, message: any, ...args: any[]): void;
  warn(optionsOrMessage: LoggerOptions | any, message?: any, ...args: any[]): void {
    if (!__DEV__ || this.minLevel > LogLevel.WARN) return;
    if (typeof optionsOrMessage === "object" && optionsOrMessage !== null && optionsOrMessage.tag !== undefined) {
      const options = optionsOrMessage as LoggerOptions;
      this.formatMessage("WARN", options.tag, message, ...args);
    } else {
      this.formatMessage("WARN", undefined, optionsOrMessage, message, ...args);
    }
  }

  error(message: any, ...args: any[]): void;
  error(options: LoggerOptions, message: any, ...args: any[]): void;
  error(optionsOrMessage: LoggerOptions | any, message?: any, ...args: any[]): void {
    if (!__DEV__ || this.minLevel > LogLevel.ERROR) return;
    if (typeof optionsOrMessage === "object" && optionsOrMessage !== null && optionsOrMessage.tag !== undefined) {
      const options = optionsOrMessage as LoggerOptions;
      this.formatMessage("ERROR", options.tag, message, ...args);
    } else {
      this.formatMessage("ERROR", undefined, optionsOrMessage, message, ...args);
    }
  }

  withTag(tag: string): LoggerClass {
    const taggedLogger = new LoggerClass();
    taggedLogger.minLevel = this.minLevel;

    const originalDebug = taggedLogger.debug.bind(taggedLogger);
    const originalInfo = taggedLogger.info.bind(taggedLogger);
    const originalWarn = taggedLogger.warn.bind(taggedLogger);
    const originalError = taggedLogger.error.bind(taggedLogger);

    taggedLogger.debug = (message: any, ...args: any[]) => originalDebug({ tag }, message, ...args);
    taggedLogger.info = (message: any, ...args: any[]) => originalInfo({ tag }, message, ...args);
    taggedLogger.warn = (message: any, ...args: any[]) => originalWarn({ tag }, message, ...args);
    taggedLogger.error = (message: any, ...args: any[]) => originalError({ tag }, message, ...args);

    return taggedLogger;
  }
}

export const Logger = new LoggerClass();
export default Logger;
