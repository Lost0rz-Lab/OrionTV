/**
 * 局域网扫码远程输入服务安全边界说明：
 * 1. 传输层边界：局域网内采用明文 HTTP（http://<LAN-IP>:12346），因移动浏览器默认拒绝私有 IP 自签 TLS 证书。
 *    本机制防范未配对第三方设备调用、跨站请求伪造（强制自定义头 X-Orion-Remote-Session + 拒绝 OPTIONS 预检 +
 *    SameSite=Strict Cookie）、配对码暴力枚举（5 次失败锁定）、二维码 URL 重放（一次性消费令牌）以及跨页面输入串扰
 *    （配对与会话严格绑定当前激活的 targetPage），但不防范已接入同一不可信局域网广播域的被动嗅探或中间人攻击。
 *    在公共/不可信 Wi-Fi 环境下应在设置中关闭「启用远程输入」。
 * 2. 随机数边界：仅允许使用 CSPRNG（WebCrypto crypto.getRandomValues 或 tvOS 原生 Security.framework SecRandomCopyBytes），
 *    严禁回退至 Math.random、时间戳或计数器；当安全随机数不可用时显式拒绝签发任何配对或会话凭证。
 */
import { NativeModules } from "react-native";
import TCPHttpServer, { HttpRequest, HttpResponse } from "./tcpHttpServer";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("RemoteControl");

export const PAIRING_TTL_MS = 5 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 60 * 1000;
export const REMOTE_SESSION_HEADER = "x-orion-remote-session";
export const REMOTE_SESSION_COOKIE = "orion_remote_session";
export const MAX_MESSAGE_LENGTH = 1024;
export const MAX_PIN_FAILURES = 5;

export type RemoteInputTarget = "search" | "settings";
export type SecureRandomSource = (byteLength: number) => Uint8Array | null;

export interface PairingSessionInfo {
  serverUrl: string;
  pairingUrl: string | null;
  pairingCode: string | null;
  expiresAt: number;
  sessionTtlMs: number;
  target: RemoteInputTarget;
}

interface ActiveSessionRecord {
  expiresAt: number;
  target: RemoteInputTarget;
}

export interface RemoteControlServiceOptions {
  httpServer?: TCPHttpServer;
  randomSource?: SecureRandomSource;
}

type NativeRandomBridge = {
  randomBytesHexSync?: (count: number) => string | null;
  randomBytesHex?: (count: number) => Promise<string>;
};

function decodeStrictHex(hex: unknown, expectedByteLength: number): Uint8Array | null {
  if (
    typeof hex !== "string" ||
    hex.length !== expectedByteLength * 2 ||
    !/^[0-9a-f]+$/i.test(hex)
  ) {
    return null;
  }
  const out = new Uint8Array(expectedByteLength);
  for (let i = 0; i < expectedByteLength; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function defaultSecureRandomBytes(
  length: number,
  asyncEntropyPool?: number[]
): Uint8Array | null {
  if (!Number.isInteger(length) || length <= 0 || length > 256) {
    return null;
  }

  const cryptoObj = (globalThis as unknown as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } })?.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    try {
      const bytes = new Uint8Array(length);
      cryptoObj.getRandomValues(bytes);
      return bytes;
    } catch {
      // Fall through to native OS CSPRNG bridge if WebCrypto throws.
    }
  }

  const bridge = NativeModules?.OrionSessionCookies as NativeRandomBridge | undefined;
  if (bridge && typeof bridge.randomBytesHexSync === "function") {
    try {
      const hex = bridge.randomBytesHexSync(length);
      const decoded = decodeStrictHex(hex, length);
      if (decoded) {
        return decoded;
      }
    } catch {
      // Fall through to pre-primed async SecRandomCopyBytes buffer if available.
    }
  }

  if (asyncEntropyPool && asyncEntropyPool.length >= length) {
    const slice = asyncEntropyPool.splice(0, length);
    return Uint8Array.from(slice);
  }

  return null;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

function parseCookieHeader(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const rawPart of parts) {
    const eq = rawPart.indexOf("=");
    if (eq <= 0) continue;
    const k = rawPart.slice(0, eq).trim();
    if (k === name) {
      return rawPart.slice(eq + 1).trim();
    }
  }
  return undefined;
}

function securityHeaders(
  contentType: string,
  extraHeaders?: Record<string, string>
): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    ...extraHeaders,
  };
}

function buildSessionCookieHeader(sessionToken: string | null, maxAgeSeconds: number): string {
  if (!sessionToken || maxAgeSeconds <= 0) {
    return `${REMOTE_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`;
  }
  return `${REMOTE_SESSION_COOKIE}=${sessionToken}; Path=/; Max-Age=${Math.floor(maxAgeSeconds)}; HttpOnly; SameSite=Strict`;
}

const getRemotePageHTML = (initialSessionToken: string | null) => {
  const bootTokenLiteral = initialSessionToken ? JSON.stringify(initialSessionToken) : "null";
  return `<!DOCTYPE html>
<html>
<head>
  <title>OrionTV Remote</title>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
  <meta name="referrer" content="no-referrer">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background-color: #0B0D13; color: #F8FAFC; }
    h3 { margin: 0 0 8px 0; font-size: 20px; }
    p.hint { margin: 0 0 18px 0; font-size: 13px; color: #94A3B8; text-align: center; }
    #container { display: flex; flex-direction: column; align-items: stretch; width: 90%; max-width: 400px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); border-radius: 16px; padding: 24px; box-sizing: border-box; }
    input { width: 100%; padding: 14px; font-size: 16px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.16); background-color: rgba(0,0,0,0.35); color: white; margin-bottom: 14px; box-sizing: border-box; }
    button { width: 100%; padding: 14px; font-size: 16px; font-weight: 700; border: none; border-radius: 10px; background-color: #FFFFFF; color: #0B0D13; cursor: pointer; }
    button:active { opacity: 0.85; }
    #status { margin-top: 12px; font-size: 13px; color: #F87171; text-align: center; min-height: 18px; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div id="container">
    <div id="pair-panel" class="${initialSessionToken ? "hidden" : ""}">
      <h3>输入电视配对码</h3>
      <p class="hint">请输入电视端当前页面显示的 6 位一次性配对码（5 分钟内有效）</p>
      <input id="pin" inputmode="numeric" maxlength="6" placeholder="6 位数字配对码" />
      <button onclick="pairDevice()">验证配对</button>
    </div>
    <div id="input-panel" class="${initialSessionToken ? "" : "hidden"}">
      <h3>向电视发送文本</h3>
      <p class="hint">已建立局域网临时配对会话（切页或关闭后自动失效）</p>
      <input id="text" maxlength="1024" placeholder="请输入搜索词或配置地址..." />
      <button onclick="send()">发送</button>
    </div>
    <div id="status"></div>
  </div>
  <script>
    let sessionToken = ${bootTokenLiteral};
    if (window.history && window.history.replaceState && window.location.search) {
      window.history.replaceState(null, "", "/");
    }
    function setStatus(msg, ok) {
      const el = document.getElementById("status");
      el.style.color = ok ? "#34D399" : "#F87171";
      el.textContent = msg || "";
    }
    function showPairedUI() {
      document.getElementById("pair-panel").classList.add("hidden");
      document.getElementById("input-panel").classList.remove("hidden");
    }
    function showUnpairedUI(msg) {
      sessionToken = null;
      document.getElementById("input-panel").classList.add("hidden");
      document.getElementById("pair-panel").classList.remove("hidden");
      setStatus(msg || "配对已失效，请在电视端当前输入页面重新配对", false);
    }
    window.addEventListener("DOMContentLoaded", () => {
      if (sessionToken) {
        fetch("/handshake", {
          method: "POST",
          credentials: "same-origin",
          headers: { "X-Orion-Remote-Session": sessionToken }
        }).then(r => {
          if (!r.ok) showUnpairedUI("配对凭证已失效，请重新扫码或输入配对码");
        }).catch(() => setStatus("无法连接电视服务", false));
      }
    });
    function pairDevice() {
      const code = (document.getElementById("pin").value || "").trim();
      if (!/^\\d{6}$/.test(code)) {
        setStatus("请输入 6 位数字配对码", false);
        return;
      }
      fetch("/pair", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code })
      }).then(async r => {
        const data = await r.json().catch(() => ({}));
        if (r.ok && data.sessionToken) {
          sessionToken = data.sessionToken;
          document.getElementById("pin").value = "";
          setStatus("配对成功", true);
          showPairedUI();
        } else {
          setStatus(data.error || "配对失败，请核对电视端配对码", false);
        }
      }).catch(() => setStatus("网络请求失败", false));
    }
    function send() {
      if (!sessionToken) {
        showUnpairedUI();
        return;
      }
      const input = document.getElementById("text");
      const value = (input.value || "").trim();
      if (!value) return;
      fetch("/message", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Orion-Remote-Session": sessionToken
        },
        body: JSON.stringify({ message: value })
      }).then(async r => {
        if (r.status === 401) {
          showUnpairedUI("配对会话已失效或电视已离开目标页面，请重新配对");
          return;
        }
        if (!r.ok) {
          const data = await r.json().catch(() => ({}));
          setStatus(data.error || "发送失败", false);
          return;
        }
        input.value = "";
        setStatus("已发送至电视", true);
      }).catch(() => setStatus("发送失败，请检查局域网连接", false));
    }
  </script>
</body>
</html>`;
};

const getInvalidPairingHTML = () => `<!DOCTYPE html>
<html>
<head>
  <title>OrionTV Remote</title>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="referrer" content="no-referrer">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #0B0D13; color: #F8FAFC; padding: 24px; box-sizing: border-box; text-align: center; }
    .card { max-width: 380px; padding: 24px; border-radius: 16px; background: rgba(255,255,255,0.06); border: 1px solid rgba(248,113,113,0.35); }
    h3 { color: #F87171; margin: 0 0 10px 0; }
    p { color: #CBD5E1; font-size: 14px; line-height: 1.5; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h3>配对链接已使用、无效或已过期</h3>
    <p>二维码令牌仅限单次扫码使用。请在电视端当前输入页面刷新配对码，或直接访问根地址输入最新 6 位配对码。</p>
  </div>
</body>
</html>`;

export class RemoteControlService {
  private httpServer: TCPHttpServer;
  private randomSource?: SecureRandomSource;
  private asyncEntropyPool: number[] = [];
  private onMessage: (message: string, target: RemoteInputTarget) => void = () => {};
  private onHandshake: (target: RemoteInputTarget) => void = () => {};
  private serverUrl: string | null = null;
  private activeTarget: RemoteInputTarget | null = null;
  private pairingTarget: RemoteInputTarget | null = null;
  private qrToken: string | null = null;
  private qrTokenConsumed = false;
  private pinCode: string | null = null;
  private pairingExpiresAt = 0;
  private pinFailures = 0;
  private lastError: string | null = null;
  private sessionTokens = new Map<string, ActiveSessionRecord>();

  constructor(httpServerOrOptions?: TCPHttpServer | RemoteControlServiceOptions) {
    if (httpServerOrOptions instanceof TCPHttpServer) {
      this.httpServer = httpServerOrOptions;
    } else {
      this.httpServer = httpServerOrOptions?.httpServer ?? new TCPHttpServer();
      this.randomSource = httpServerOrOptions?.randomSource;
    }
    this.setupRequestHandler();
  }

  private async primeNativeEntropy(minBytes = 96): Promise<void> {
    if (this.randomSource) return;
    const cryptoObj = (globalThis as unknown as { crypto?: { getRandomValues?: unknown } })?.crypto;
    if (cryptoObj && typeof cryptoObj.getRandomValues === "function") return;

    const bridge = NativeModules?.OrionSessionCookies as NativeRandomBridge | undefined;
    if (bridge && typeof bridge.randomBytesHexSync === "function") return;
    if (!bridge || typeof bridge.randomBytesHex !== "function") return;
    if (this.asyncEntropyPool.length >= minBytes) return;

    try {
      const needed = Math.min(256, Math.max(64, minBytes - this.asyncEntropyPool.length));
      const hex = await bridge.randomBytesHex(needed);
      const decoded = decodeStrictHex(hex, needed);
      if (decoded) {
        for (let i = 0; i < decoded.length; i++) {
          this.asyncEntropyPool.push(decoded[i]);
        }
      }
    } catch {
      // Entropy unavailability is surfaced deterministically when credential generation runs.
    }
  }

  private requireRandomBytes(byteLength: number): Uint8Array {
    const bytes = this.randomSource
      ? this.randomSource(byteLength)
      : defaultSecureRandomBytes(byteLength, this.asyncEntropyPool);
    if (!bytes || !(bytes instanceof Uint8Array) || bytes.length !== byteLength) {
      throw new Error("CSPRNG_UNAVAILABLE");
    }
    return bytes;
  }

  private generateHexToken(byteLength = 16): string {
    const bytes = this.requireRandomBytes(byteLength);
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(16).padStart(2, "0");
    }
    return out;
  }

  private generateNumericPin(): string {
    // Rejection sampling below 4_294_000_000 (largest multiple of 1_000_000 < 2^32) eliminates modulo bias.
    const limit = 4294000000;
    for (let attempt = 0; attempt < 16; attempt++) {
      const bytes = this.requireRandomBytes(4);
      const uint32 = (((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0);
      if (uint32 < limit) {
        return (uint32 % 1000000).toString().padStart(6, "0");
      }
    }
    throw new Error("CSPRNG_UNAVAILABLE");
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public getActiveTarget(): RemoteInputTarget | null {
    return this.activeTarget;
  }

  public setActiveTarget(target: RemoteInputTarget | null): PairingSessionInfo | null {
    if (this.activeTarget !== target) {
      // Switching or leaving an input target page immediately revokes prior pairing and sessions.
      this.invalidatePairing();
      this.activeTarget = target;
    }
    if (target && this.httpServer.getIsRunning() && this.serverUrl) {
      return this.getPairingInfo() ?? this.issuePairing(PAIRING_TTL_MS, target);
    }
    return null;
  }

  private pruneExpiredState(now = Date.now()) {
    if (this.pairingExpiresAt > 0 && now >= this.pairingExpiresAt) {
      this.qrToken = null;
      this.qrTokenConsumed = false;
      this.pinCode = null;
      this.pairingTarget = null;
      this.pairingExpiresAt = 0;
      this.pinFailures = 0;
    }
    for (const [token, record] of this.sessionTokens.entries()) {
      if (now >= record.expiresAt || (this.activeTarget !== null && record.target !== this.activeTarget)) {
        this.sessionTokens.delete(token);
      }
    }
  }

  private mintSessionToken(target: RemoteInputTarget, now = Date.now()): { token: string; expiresAt: number } {
    const token = this.generateHexToken(16);
    const expiresAt = now + SESSION_TTL_MS;
    if (this.sessionTokens.size >= 8) {
      const oldest = this.sessionTokens.keys().next().value;
      if (oldest) this.sessionTokens.delete(oldest);
    }
    this.sessionTokens.set(token, { expiresAt, target });
    return { token, expiresAt };
  }

  private verifyRequestSession(request: HttpRequest, now = Date.now()): ActiveSessionRecord | null {
    this.pruneExpiredState(now);
    if (!this.activeTarget) {
      return null;
    }

    const headerToken = request.headers[REMOTE_SESSION_HEADER];
    if (
      !headerToken ||
      headerToken.length < 32 ||
      headerToken.length > 128 ||
      !/^[a-f0-9]+$/i.test(headerToken)
    ) {
      return null;
    }

    const cookieToken = parseCookieHeader(request.headers["cookie"], REMOTE_SESSION_COOKIE);
    if (cookieToken !== undefined && !timingSafeEqualStrings(cookieToken, headerToken)) {
      return null;
    }

    let matchedRecord: ActiveSessionRecord | null = null;
    for (const [activeToken, record] of this.sessionTokens.entries()) {
      const equal = timingSafeEqualStrings(headerToken, activeToken);
      if (equal && now < record.expiresAt && record.target === this.activeTarget) {
        matchedRecord = record;
      }
    }
    return matchedRecord;
  }

  public issuePairing(
    ttlMs: number = PAIRING_TTL_MS,
    target?: RemoteInputTarget
  ): PairingSessionInfo | null {
    const resolvedTarget = target ?? this.activeTarget;
    if (!this.httpServer.getIsRunning() || !this.serverUrl || !resolvedTarget) {
      return null;
    }

    if (this.activeTarget !== resolvedTarget) {
      this.activeTarget = resolvedTarget;
    }

    const safeTtl = Math.max(1000, Math.min(ttlMs, 30 * 60 * 1000));
    const now = Date.now();
    try {
      const nextQrToken = this.generateHexToken(16);
      const nextPinCode = this.generateNumericPin();
      this.qrToken = nextQrToken;
      this.qrTokenConsumed = false;
      this.pinCode = nextPinCode;
      this.pairingTarget = resolvedTarget;
      this.pairingExpiresAt = now + safeTtl;
      this.pinFailures = 0;
      this.lastError = null;
      // Rotating pairing credentials immediately revokes any previously paired sessions.
      this.sessionTokens.clear();

      return {
        serverUrl: this.serverUrl,
        pairingUrl: `${this.serverUrl}/?pair=${this.qrToken}`,
        pairingCode: this.pinCode,
        expiresAt: this.pairingExpiresAt,
        sessionTtlMs: SESSION_TTL_MS,
        target: resolvedTarget,
      };
    } catch (error) {
      this.invalidatePairing();
      this.lastError = error instanceof Error ? error.message : "CSPRNG_UNAVAILABLE";
      logger.error("[RemoteControl] Refusing to issue pairing credentials: CSPRNG unavailable");
      return null;
    }
  }

  public getPairingInfo(): PairingSessionInfo | null {
    const now = Date.now();
    this.pruneExpiredState(now);
    if (
      !this.httpServer.getIsRunning() ||
      !this.serverUrl ||
      !this.activeTarget ||
      this.pairingTarget !== this.activeTarget ||
      this.pairingExpiresAt <= now ||
      (!this.qrToken && !this.pinCode)
    ) {
      return null;
    }
    return {
      serverUrl: this.serverUrl,
      pairingUrl: this.qrToken && !this.qrTokenConsumed ? `${this.serverUrl}/?pair=${this.qrToken}` : null,
      pairingCode: this.pinCode,
      expiresAt: this.pairingExpiresAt,
      sessionTtlMs: SESSION_TTL_MS,
      target: this.pairingTarget,
    };
  }

  public invalidatePairing() {
    this.qrToken = null;
    this.qrTokenConsumed = false;
    this.pinCode = null;
    this.pairingTarget = null;
    this.pairingExpiresAt = 0;
    this.pinFailures = 0;
    this.sessionTokens.clear();
  }

  public handleHttpRequest(request: HttpRequest): HttpResponse {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(request.url, "http://127.0.0.1");
    } catch {
      return {
        statusCode: 400,
        headers: securityHeaders("application/json; charset=utf-8"),
        body: JSON.stringify({ error: "Invalid request URL" }),
      };
    }

    const pathname = parsedUrl.pathname;
    // Never log query strings (which carry ?pair=...) or request bodies.
    logger.debug("[RemoteControl] Received request:", request.method, pathname);

    try {
      if (request.method === "GET" && pathname === "/") {
        const now = Date.now();
        this.pruneExpiredState(now);
        const pairParam = parsedUrl.searchParams.get("pair");
        if (pairParam !== null) {
          if (
            !this.activeTarget ||
            this.pairingTarget !== this.activeTarget ||
            !this.qrToken ||
            this.qrTokenConsumed ||
            now >= this.pairingExpiresAt ||
            !timingSafeEqualStrings(pairParam, this.qrToken)
          ) {
            return {
              statusCode: 401,
              headers: securityHeaders("text/html; charset=utf-8", {
                "Set-Cookie": buildSessionCookieHeader(null, 0),
              }),
              body: getInvalidPairingHTML(),
            };
          }

          let minted: { token: string; expiresAt: number };
          try {
            minted = this.mintSessionToken(this.pairingTarget, now);
          } catch {
            this.lastError = "CSPRNG_UNAVAILABLE";
            return {
              statusCode: 503,
              headers: securityHeaders("text/html; charset=utf-8"),
              body: getInvalidPairingHTML(),
            };
          }

          // Strict one-time QR token consumption: prevent replay via browser history or URL capture.
          this.qrToken = null;
          this.qrTokenConsumed = true;
          this.pinCode = null;

          return {
            statusCode: 200,
            headers: securityHeaders("text/html; charset=utf-8", {
              "Set-Cookie": buildSessionCookieHeader(minted.token, SESSION_TTL_MS / 1000),
            }),
            body: getRemotePageHTML(minted.token),
          };
        }

        return {
          statusCode: 200,
          headers: securityHeaders("text/html; charset=utf-8"),
          body: getRemotePageHTML(null),
        };
      }

      if (request.method === "POST" && pathname === "/pair") {
        const contentType = (request.headers["content-type"] || "").toLowerCase();
        if (!contentType.startsWith("application/json")) {
          return {
            statusCode: 415,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Unsupported Media Type" }),
          };
        }

        const now = Date.now();
        this.pruneExpiredState(now);
        if (
          !this.activeTarget ||
          this.pairingTarget !== this.activeTarget ||
          !this.pinCode ||
          now >= this.pairingExpiresAt
        ) {
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8", {
              "Set-Cookie": buildSessionCookieHeader(null, 0),
            }),
            body: JSON.stringify({ error: "配对码不可用或已过期，请在电视端当前输入页面刷新配对码" }),
          };
        }

        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(request.body || "{}");
        } catch {
          return {
            statusCode: 400,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Invalid JSON" }),
          };
        }

        const code =
          typeof parsedBody === "object" && parsedBody !== null && !Array.isArray(parsedBody)
            ? (parsedBody as Record<string, unknown>).code
            : undefined;
        if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
          return {
            statusCode: 400,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Invalid pairing code format" }),
          };
        }

        if (!timingSafeEqualStrings(code, this.pinCode)) {
          this.pinFailures += 1;
          if (this.pinFailures >= MAX_PIN_FAILURES) {
            this.invalidatePairing();
            return {
              statusCode: 429,
              headers: securityHeaders("application/json; charset=utf-8", {
                "Set-Cookie": buildSessionCookieHeader(null, 0),
              }),
              body: JSON.stringify({ error: "配对错误次数过多，当前配对码已失效，请在电视端重新生成" }),
            };
          }
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "配对码不正确" }),
          };
        }

        const target = this.pairingTarget;
        let minted: { token: string; expiresAt: number };
        try {
          minted = this.mintSessionToken(target, now);
        } catch {
          this.lastError = "CSPRNG_UNAVAILABLE";
          return {
            statusCode: 503,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "电视端安全随机数不可用，禁止签发会话凭证" }),
          };
        }

        this.pinFailures = 0;
        this.pinCode = null;
        this.qrToken = null;
        this.qrTokenConsumed = true;
        this.onHandshake(target);

        return {
          statusCode: 200,
          headers: securityHeaders("application/json; charset=utf-8", {
            "Set-Cookie": buildSessionCookieHeader(minted.token, SESSION_TTL_MS / 1000),
          }),
          body: JSON.stringify({
            status: "ok",
            sessionToken: minted.token,
            expiresAt: minted.expiresAt,
            target,
          }),
        };
      }

      if (request.method === "POST" && pathname === "/handshake") {
        const session = this.verifyRequestSession(request);
        if (!session) {
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8", {
              "Set-Cookie": buildSessionCookieHeader(null, 0),
            }),
            body: JSON.stringify({ error: "Unauthorized" }),
          };
        }
        this.onHandshake(session.target);
        return {
          statusCode: 200,
          headers: securityHeaders("application/json; charset=utf-8"),
          body: JSON.stringify({ status: "ok", target: session.target }),
        };
      }

      if (request.method === "POST" && pathname === "/message") {
        const session = this.verifyRequestSession(request);
        if (!session) {
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8", {
              "Set-Cookie": buildSessionCookieHeader(null, 0),
            }),
            body: JSON.stringify({ error: "Unauthorized" }),
          };
        }

        const contentType = (request.headers["content-type"] || "").toLowerCase();
        if (!contentType.startsWith("application/json")) {
          return {
            statusCode: 415,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Unsupported Media Type" }),
          };
        }

        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(request.body || "{}");
        } catch {
          logger.info("[RemoteControl] Failed to parse message JSON");
          return {
            statusCode: 400,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Invalid JSON" }),
          };
        }

        if (typeof parsedBody !== "object" || parsedBody === null || Array.isArray(parsedBody)) {
          return {
            statusCode: 400,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Invalid payload object" }),
          };
        }

        const rawMessage = (parsedBody as Record<string, unknown>).message;
        if (typeof rawMessage !== "string" || rawMessage.includes("\u0000")) {
          return {
            statusCode: 400,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Message must be a valid string" }),
          };
        }

        if (rawMessage.length > MAX_MESSAGE_LENGTH) {
          return {
            statusCode: 413,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Message exceeds maximum length" }),
          };
        }

        const trimmed = rawMessage.trim();
        if (!trimmed) {
          return {
            statusCode: 400,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Message must not be empty" }),
          };
        }

        this.onMessage(trimmed, session.target);
        return {
          statusCode: 200,
          headers: securityHeaders("application/json; charset=utf-8"),
          body: JSON.stringify({ status: "ok" }),
        };
      }

      if (request.method === "OPTIONS") {
        // Explicitly reject cross-origin preflight requests from untrusted browser tabs.
        return {
          statusCode: 403,
          headers: securityHeaders("text/plain; charset=utf-8"),
          body: "Forbidden",
        };
      }

      return {
        statusCode: 404,
        headers: securityHeaders("text/plain; charset=utf-8"),
        body: "Not Found",
      };
    } catch (error) {
      logger.info("[RemoteControl] Request handler error:", error);
      return {
        statusCode: 500,
        headers: securityHeaders("application/json; charset=utf-8"),
        body: JSON.stringify({ error: "Internal Server Error" }),
      };
    }
  }

  private setupRequestHandler() {
    this.httpServer.setRequestHandler(async (request) => {
      await this.primeNativeEntropy(64);
      return this.handleHttpRequest(request);
    });
  }

  public init(actions: {
    onMessage: (message: string, target: RemoteInputTarget) => void;
    onHandshake: (target: RemoteInputTarget) => void;
  }) {
    this.onMessage = actions.onMessage;
    this.onHandshake = actions.onHandshake;
  }

  public async startServer(): Promise<string> {
    logger.debug("[RemoteControl] Attempting to start server...");
    try {
      await this.primeNativeEntropy(96);
      const url = await this.httpServer.start();
      this.serverUrl = url;
      this.lastError = null;
      if (this.activeTarget && !this.getPairingInfo()) {
        this.issuePairing(PAIRING_TTL_MS, this.activeTarget);
      }
      logger.debug("[RemoteControl] Server started successfully");
      return url;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to start server";
      if (message !== "SERVER_STOPPED") {
        logger.info("[RemoteControl] Failed to start server:", message);
      }
      throw new Error(message);
    }
  }

  public stopServer() {
    logger.debug("[RemoteControl] Stopping server...");
    this.invalidatePairing();
    this.activeTarget = null;
    this.serverUrl = null;
    this.lastError = null;
    this.asyncEntropyPool = [];
    this.httpServer.stop();
  }

  public isRunning(): boolean {
    return this.httpServer.getIsRunning();
  }
}

export const remoteControlService = new RemoteControlService();
