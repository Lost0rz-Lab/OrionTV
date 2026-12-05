import TCPHttpServer, { HttpRequest, HttpResponse } from "./tcpHttpServer";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("RemoteControl");

export const PAIRING_TTL_MS = 5 * 60 * 1000;
export const MAX_MESSAGE_LENGTH = 1024;
export const MAX_PIN_FAILURES = 5;

export interface PairingSessionInfo {
  serverUrl: string;
  pairingUrl: string;
  pairingCode: string;
  expiresAt: number;
}

let fallbackCounter = 0;

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const cryptoObj = (globalThis as any)?.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(bytes);
    return bytes;
  }
  // Fallback when WebCrypto is absent in older test runtimes; mixes high-res timer + counter + Math.random.
  let state = (Date.now() ^ ((++fallbackCounter) * 0x9e3779b1)) >>> 0;
  for (let i = 0; i < length; i++) {
    const perf = typeof performance !== "undefined" ? Math.floor(performance.now() * 1000) : 0;
    state = (Math.imul(state ^ perf ^ Math.floor(Math.random() * 0xffffffff), 1664525) + 1013904223) >>> 0;
    bytes[i] = (state >>> ((i % 4) * 8)) & 0xff;
  }
  return bytes;
}

function generateHexToken(byteLength = 16): string {
  const bytes = randomBytes(byteLength);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function generateNumericPin(): string {
  const bytes = randomBytes(4);
  const num = (((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0) % 1000000;
  return num.toString().padStart(6, "0");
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

function securityHeaders(contentType: string): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  };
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
      <p class="hint">请输入电视端显示的 6 位临时配对码（5 分钟内有效）</p>
      <input id="pin" inputmode="numeric" maxlength="6" placeholder="6 位数字配对码" />
      <button onclick="pairDevice()">验证配对</button>
    </div>
    <div id="input-panel" class="${initialSessionToken ? "" : "hidden"}">
      <h3>向电视发送文本</h3>
      <p class="hint">已建立受保护局域网临时配对会话</p>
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
      setStatus(msg || "配对已过期，请重新输入电视端配对码", false);
    }
    window.addEventListener("DOMContentLoaded", () => {
      if (sessionToken) {
        fetch("/handshake", {
          method: "POST",
          headers: { "X-Orion-Token": sessionToken }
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code })
      }).then(async r => {
        const data = await r.json().catch(() => ({}));
        if (r.ok && data.token) {
          sessionToken = data.token;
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
        headers: {
          "Content-Type": "application/json",
          "X-Orion-Token": sessionToken
        },
        body: JSON.stringify({ message: value })
      }).then(async r => {
        if (r.status === 401) {
          showUnpairedUI("配对会话已过期，请重新配对");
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
    <h3>配对链接无效或已过期</h3>
    <p>请在电视端重新打开扫码窗口获取最新二维码，或直接访问根地址输入最新 6 位配对码。</p>
  </div>
</body>
</html>`;

export class RemoteControlService {
  private httpServer: TCPHttpServer;
  private onMessage: (message: string) => void = () => {};
  private onHandshake: () => void = () => {};
  private serverUrl: string | null = null;
  private qrToken: string | null = null;
  private pinCode: string | null = null;
  private pairingExpiresAt = 0;
  private pinFailures = 0;
  private sessionTokens = new Map<string, number>();

  constructor(httpServer?: TCPHttpServer) {
    this.httpServer = httpServer ?? new TCPHttpServer();
    this.setupRequestHandler();
  }

  private pruneExpiredState(now = Date.now()) {
    if (this.pairingExpiresAt > 0 && now >= this.pairingExpiresAt) {
      this.qrToken = null;
      this.pinCode = null;
      this.pairingExpiresAt = 0;
      this.pinFailures = 0;
    }
    for (const [token, expiresAt] of this.sessionTokens.entries()) {
      if (now >= expiresAt) {
        this.sessionTokens.delete(token);
      }
    }
  }

  private mintSessionToken(now = Date.now()): string {
    const token = generateHexToken(16);
    const expiresAt = this.pairingExpiresAt > now ? this.pairingExpiresAt : now + PAIRING_TTL_MS;
    if (this.sessionTokens.size >= 8) {
      const oldest = this.sessionTokens.keys().next().value;
      if (oldest) this.sessionTokens.delete(oldest);
    }
    this.sessionTokens.set(token, expiresAt);
    return token;
  }

  private verifySessionToken(candidate: string | undefined, now = Date.now()): boolean {
    this.pruneExpiredState(now);
    if (!candidate || candidate.length < 16 || candidate.length > 128 || !/^[a-f0-9]+$/i.test(candidate)) {
      return false;
    }
    let matched = false;
    for (const [activeToken, expiresAt] of this.sessionTokens.entries()) {
      if (now < expiresAt && timingSafeEqualStrings(candidate, activeToken)) {
        matched = true;
      }
    }
    return matched;
  }

  public issuePairing(ttlMs: number = PAIRING_TTL_MS): PairingSessionInfo | null {
    if (!this.httpServer.getIsRunning() || !this.serverUrl) {
      return null;
    }
    const safeTtl = Math.max(1000, Math.min(ttlMs, 30 * 60 * 1000));
    const now = Date.now();
    this.qrToken = generateHexToken(16);
    this.pinCode = generateNumericPin();
    this.pairingExpiresAt = now + safeTtl;
    this.pinFailures = 0;
    this.sessionTokens.clear();

    return {
      serverUrl: this.serverUrl,
      pairingUrl: `${this.serverUrl}/?pair=${this.qrToken}`,
      pairingCode: this.pinCode,
      expiresAt: this.pairingExpiresAt,
    };
  }

  public getPairingInfo(): PairingSessionInfo | null {
    const now = Date.now();
    this.pruneExpiredState(now);
    if (!this.httpServer.getIsRunning() || !this.serverUrl || !this.qrToken || !this.pinCode) {
      return null;
    }
    return {
      serverUrl: this.serverUrl,
      pairingUrl: `${this.serverUrl}/?pair=${this.qrToken}`,
      pairingCode: this.pinCode,
      expiresAt: this.pairingExpiresAt,
    };
  }

  public invalidatePairing() {
    this.qrToken = null;
    this.pinCode = null;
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
            !this.qrToken ||
            now >= this.pairingExpiresAt ||
            !timingSafeEqualStrings(pairParam, this.qrToken)
          ) {
            return {
              statusCode: 401,
              headers: securityHeaders("text/html; charset=utf-8"),
              body: getInvalidPairingHTML(),
            };
          }
          const sessionToken = this.mintSessionToken(now);
          return {
            statusCode: 200,
            headers: securityHeaders("text/html; charset=utf-8"),
            body: getRemotePageHTML(sessionToken),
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
        if (!this.pinCode || now >= this.pairingExpiresAt) {
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "配对码已过期，请在电视端刷新配对码" }),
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
              headers: securityHeaders("application/json; charset=utf-8"),
              body: JSON.stringify({ error: "配对错误次数过多，当前配对码已失效，请在电视端重新生成" }),
            };
          }
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "配对码不正确" }),
          };
        }

        this.pinFailures = 0;
        const sessionToken = this.mintSessionToken(now);
        this.onHandshake();
        return {
          statusCode: 200,
          headers: securityHeaders("application/json; charset=utf-8"),
          body: JSON.stringify({ status: "ok", token: sessionToken, expiresAt: this.pairingExpiresAt }),
        };
      }

      if (request.method === "POST" && pathname === "/handshake") {
        const token = request.headers["x-orion-token"];
        if (!this.verifySessionToken(token)) {
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8"),
            body: JSON.stringify({ error: "Unauthorized" }),
          };
        }
        this.onHandshake();
        return {
          statusCode: 200,
          headers: securityHeaders("application/json; charset=utf-8"),
          body: JSON.stringify({ status: "ok" }),
        };
      }

      if (request.method === "POST" && pathname === "/message") {
        const token = request.headers["x-orion-token"];
        if (!this.verifySessionToken(token)) {
          return {
            statusCode: 401,
            headers: securityHeaders("application/json; charset=utf-8"),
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

        this.onMessage(trimmed);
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
    this.httpServer.setRequestHandler((request) => this.handleHttpRequest(request));
  }

  public init(actions: { onMessage: (message: string) => void; onHandshake: () => void }) {
    this.onMessage = actions.onMessage;
    this.onHandshake = actions.onHandshake;
  }

  public async startServer(): Promise<string> {
    logger.debug("[RemoteControl] Attempting to start server...");
    try {
      const url = await this.httpServer.start();
      this.serverUrl = url;
      if (!this.getPairingInfo()) {
        this.issuePairing();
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
    this.serverUrl = null;
    this.httpServer.stop();
  }

  public isRunning(): boolean {
    return this.httpServer.getIsRunning();
  }
}

export const remoteControlService = new RemoteControlService();
