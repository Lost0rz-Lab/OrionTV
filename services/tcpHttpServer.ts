// LAN HTTP transport boundary: serves cleartext HTTP on LAN port 12346 (no TLS on raw RFC1918 IP).
// Protects framing, payload/header bounds, socket concurrency/timeouts, and paired session headers
// against unpaired callers and browser CSRF, not against active/passive attackers on an untrusted Wi-Fi.
import type TcpSocket from "react-native-tcp-socket";
import type { NetInfoState } from "@react-native-community/netinfo";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("TCPHttpServer");

export const PORT = 12346;
export const MAX_HEADER_BYTES = 8 * 1024;
export const MAX_BODY_BYTES = 8 * 1024;
export const MAX_REQUEST_BYTES = MAX_HEADER_BYTES + MAX_BODY_BYTES;
export const MAX_HEADER_COUNT = 32;
export const MAX_CONCURRENT_CONNECTIONS = 8;
export const SOCKET_TIMEOUT_MS = 5000;

export interface HttpRequest {
  method: string;
  url: string;
  headers: { [key: string]: string };
  body: string;
}

export interface HttpResponse {
  statusCode: number;
  headers: { [key: string]: string };
  body: string;
}

type RequestHandler = (request: HttpRequest) => HttpResponse | Promise<HttpResponse>;

const ALLOWED_METHODS = new Set(["GET", "POST", "HEAD", "OPTIONS"]);
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9a-zA-Z]+$/;
const CONTROL_CHAR_RE = /[\x00-\x08\x0a-\x1f\x7f]/;

function findHeaderBoundary(buf: Uint8Array, limit: number): number {
  const scanEnd = Math.min(buf.length - 4, limit);
  for (let i = 0; i <= scanEnd; i++) {
    if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) {
      return i;
    }
  }
  return -1;
}

function appendBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return b;
  const merged = new Uint8Array(a.length + b.length);
  merged.set(a, 0);
  merged.set(b, a.length);
  return merged;
}

function toBytes(chunk: string | Uint8Array): Uint8Array {
  if (typeof chunk === "string") {
    return new TextEncoder().encode(chunk);
  }
  return chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
}

export function tryExtractHttpRequest(buffer: Uint8Array): {
  complete: boolean;
  malformed?: boolean;
  statusCode?: number;
  request?: HttpRequest;
} {
  const headerEnd = findHeaderBoundary(buffer, MAX_HEADER_BYTES);
  if (headerEnd < 0) {
    if (buffer.length > MAX_HEADER_BYTES) {
      return { complete: true, malformed: true, statusCode: 431 };
    }
    return { complete: false };
  }

  let headerText: string;
  const strictDecoder = new TextDecoder("utf-8", { fatal: true });
  try {
    headerText = strictDecoder.decode(buffer.subarray(0, headerEnd));
  } catch {
    return { complete: true, malformed: true, statusCode: 400 };
  }

  const lines = headerText.split("\r\n");
  if (lines.length === 0 || lines.length - 1 > MAX_HEADER_COUNT) {
    return { complete: true, malformed: true, statusCode: 431 };
  }

  const requestLine = (lines[0] || "").split(" ");
  if (requestLine.length !== 3) {
    return { complete: true, malformed: true, statusCode: 400 };
  }

  const [method, url, version] = requestLine;
  if (!/^[A-Z]{3,10}$/.test(method)) {
    return { complete: true, malformed: true, statusCode: 400 };
  }
  if (!ALLOWED_METHODS.has(method)) {
    return { complete: true, malformed: true, statusCode: 405 };
  }
  if (
    !url ||
    url.length > 512 ||
    !url.startsWith("/") ||
    /[\x00-\x20\x7f]/.test(url) ||
    url.includes("..")
  ) {
    return { complete: true, malformed: true, statusCode: 400 };
  }
  if (!/^HTTP\/1\.[01]$/.test(version)) {
    return { complete: true, malformed: true, statusCode: 400 };
  }

  const headers: { [key: string]: string } = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) {
      return { complete: true, malformed: true, statusCode: 400 };
    }
    const rawKey = line.substring(0, colonIndex);
    if (rawKey !== rawKey.trim() || !HEADER_NAME_RE.test(rawKey)) {
      return { complete: true, malformed: true, statusCode: 400 };
    }
    const key = rawKey.toLowerCase();
    const value = line.substring(colonIndex + 1).trim();
    if (value.length > 2048 || CONTROL_CHAR_RE.test(value)) {
      return { complete: true, malformed: true, statusCode: 400 };
    }
    if (key === "transfer-encoding") {
      return { complete: true, malformed: true, statusCode: 400 };
    }
    if (key === "content-length" && headers[key] !== undefined && headers[key] !== value) {
      return { complete: true, malformed: true, statusCode: 400 };
    }
    headers[key] = value;
  }

  const rawLength = headers["content-length"];
  let contentLength = 0;
  if (rawLength !== undefined) {
    if (!/^\d{1,6}$/.test(rawLength)) {
      return { complete: true, malformed: true, statusCode: 400 };
    }
    const parsed = Number.parseInt(rawLength, 10);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return { complete: true, malformed: true, statusCode: 400 };
    }
    if (parsed > MAX_BODY_BYTES) {
      return { complete: true, malformed: true, statusCode: 413 };
    }
    contentLength = parsed;
  }

  if ((method === "GET" || method === "HEAD" || method === "OPTIONS") && contentLength > 0) {
    return { complete: true, malformed: true, statusCode: 400 };
  }

  const bodyStart = headerEnd + 4;
  const availableBodyBytes = buffer.length - bodyStart;
  if (availableBodyBytes < contentLength) {
    return { complete: false };
  }
  if (availableBodyBytes > contentLength) {
    // Disallow HTTP pipelining/trailing smuggled bytes on single-shot LAN control connections.
    return { complete: true, malformed: true, statusCode: 400 };
  }

  let body = "";
  if (contentLength > 0) {
    try {
      body = strictDecoder.decode(buffer.subarray(bodyStart, bodyStart + contentLength));
    } catch {
      return { complete: true, malformed: true, statusCode: 400 };
    }
  }

  return {
    complete: true,
    request: { method, url, headers, body },
  };
}

export interface TCPHttpServerOptions {
  maxConnections?: number;
  socketTimeoutMs?: number;
  fetchNetworkState?: () => Promise<Pick<NetInfoState, "type" | "details">>;
  createServer?: (onConnection: (socket: TcpSocket.Socket) => void) => TcpSocket.Server;
}

function defaultFetchNetworkState(): Promise<Pick<NetInfoState, "type" | "details">> {
  // Lazy-load native NetInfo only when the server actually starts.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require("@react-native-community/netinfo");
  const netInfo = mod?.default ?? mod;
  return netInfo.fetch();
}

function defaultCreateServer(onConnection: (socket: TcpSocket.Socket) => void): TcpSocket.Server {
  // Lazy-load react-native-tcp-socket so platforms/tests without NativeModules.Sockets never crash at import time.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require("react-native-tcp-socket");
  const tcp = mod?.default ?? mod;
  if (!tcp || typeof tcp.createServer !== "function") {
    throw new Error("当前运行环境不支持局域网 TCP 服务");
  }
  return tcp.createServer(onConnection);
}

class TCPHttpServer {
  private server: TcpSocket.Server | null = null;
  private isRunning = false;
  private boundUrl: string | null = null;
  private startPromise: Promise<string> | null = null;
  private lifecycleGeneration = 0;
  private requestHandler: RequestHandler | null = null;
  private activeSockets = new Set<TcpSocket.Socket>();
  private socketTimers = new Map<TcpSocket.Socket, ReturnType<typeof setTimeout>>();
  private readonly maxConnections: number;
  private readonly socketTimeoutMs: number;
  private readonly fetchNetworkState: () => Promise<Pick<NetInfoState, "type" | "details">>;
  private readonly createServerFn: (onConnection: (socket: TcpSocket.Socket) => void) => TcpSocket.Server;

  constructor(options: TCPHttpServerOptions = {}) {
    this.maxConnections = options.maxConnections ?? MAX_CONCURRENT_CONNECTIONS;
    this.socketTimeoutMs = options.socketTimeoutMs ?? SOCKET_TIMEOUT_MS;
    this.fetchNetworkState = options.fetchNetworkState ?? defaultFetchNetworkState;
    this.createServerFn = options.createServer ?? defaultCreateServer;
  }

  private formatHttpResponse(response: HttpResponse): string {
    const statusTexts: { [key: number]: string } = {
      200: "OK",
      204: "No Content",
      400: "Bad Request",
      401: "Unauthorized",
      403: "Forbidden",
      404: "Not Found",
      405: "Method Not Allowed",
      408: "Request Timeout",
      413: "Payload Too Large",
      415: "Unsupported Media Type",
      429: "Too Many Requests",
      431: "Request Header Fields Too Large",
      500: "Internal Server Error",
      503: "Service Unavailable",
    };

    const statusText = statusTexts[response.statusCode] || "Unknown";
    const headers: Record<string, string> = {
      "Content-Length": new TextEncoder().encode(response.body).length.toString(),
      Connection: "close",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...response.headers,
    };

    let httpResponse = `HTTP/1.1 ${response.statusCode} ${statusText}\r\n`;
    for (const [key, value] of Object.entries(headers)) {
      const safeValue = String(value).replace(/[\r\n]/g, "");
      httpResponse += `${key}: ${safeValue}\r\n`;
    }
    httpResponse += "\r\n";
    httpResponse += response.body;
    return httpResponse;
  }

  private clearSocketTimer(socket: TcpSocket.Socket) {
    const timer = this.socketTimers.get(socket);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.socketTimers.delete(socket);
    }
  }

  private releaseSocket(socket: TcpSocket.Socket, destroy = false) {
    this.clearSocketTimer(socket);
    this.activeSockets.delete(socket);
    if (destroy) {
      try {
        if (typeof (socket as any).destroy === "function") {
          (socket as any).destroy();
        } else {
          socket.end();
        }
      } catch {
        // Ignore teardown errors on already-closed sockets.
      }
    }
  }

  private safeWriteAndClose(socket: TcpSocket.Socket, response: HttpResponse) {
    try {
      socket.write(this.formatHttpResponse(response));
      socket.end();
    } catch {
      this.releaseSocket(socket, true);
    }
  }

  public setRequestHandler(handler: RequestHandler) {
    this.requestHandler = handler;
  }

  public getActiveConnectionCount(): number {
    return this.activeSockets.size;
  }

  public async start(): Promise<string> {
    if (this.isRunning && this.boundUrl) {
      return this.boundUrl;
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    const generation = ++this.lifecycleGeneration;
    const pending = this.performStart(generation);
    this.startPromise = pending;
    try {
      return await pending;
    } finally {
      if (this.startPromise === pending) {
        this.startPromise = null;
      }
    }
  }

  private async performStart(generation: number): Promise<string> {
    const netState = await this.fetchNetworkState();
    if (generation !== this.lifecycleGeneration) {
      throw new Error("SERVER_STOPPED");
    }

    let ipAddress: string | null = null;
    if (netState.type === "wifi" || netState.type === "ethernet") {
      ipAddress = (netState.details as any)?.ipAddress ?? null;
    }

    if (!ipAddress) {
      throw new Error("无法获取IP地址，请确认设备已连接到WiFi或以太网。");
    }

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const finishResolve = (url: string) => {
        if (settled) return;
        settled = true;
        resolve(url);
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      try {
        const createdServer = this.createServerFn((socket: TcpSocket.Socket) => {
          if (!this.isRunning || generation !== this.lifecycleGeneration) {
            this.releaseSocket(socket, true);
            return;
          }

          if (this.activeSockets.size >= this.maxConnections) {
            this.safeWriteAndClose(socket, {
              statusCode: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
              body: "Service Unavailable",
            });
            this.releaseSocket(socket, true);
            return;
          }

          this.activeSockets.add(socket);
          let requestBytes: Uint8Array = new Uint8Array(0);
          let handled = false;

          const timeoutId = setTimeout(() => {
            if (!handled) {
              handled = true;
              this.safeWriteAndClose(socket, {
                statusCode: 408,
                headers: { "Content-Type": "text/plain; charset=utf-8" },
                body: "Request Timeout",
              });
            }
            this.releaseSocket(socket, true);
          }, this.socketTimeoutMs);
          if (typeof (timeoutId as any)?.unref === "function") {
            (timeoutId as any).unref();
          }
          this.socketTimers.set(socket, timeoutId);

          socket.on("data", async (data: string | Buffer) => {
            if (handled) return;
            if (!this.isRunning || generation !== this.lifecycleGeneration) {
              handled = true;
              this.releaseSocket(socket, true);
              return;
            }

            requestBytes = appendBytes(requestBytes, toBytes(data as unknown as string | Uint8Array));

            if (requestBytes.length > MAX_REQUEST_BYTES) {
              handled = true;
              this.clearSocketTimer(socket);
              this.safeWriteAndClose(socket, {
                statusCode: 413,
                headers: { "Content-Type": "text/plain; charset=utf-8" },
                body: "Payload Too Large",
              });
              requestBytes = new Uint8Array(0);
              return;
            }

            const parsed = tryExtractHttpRequest(requestBytes);
            if (!parsed.complete) {
              return;
            }

            handled = true;
            this.clearSocketTimer(socket);
            try {
              if (!parsed.malformed && parsed.request && this.requestHandler) {
                const response = await this.requestHandler(parsed.request);
                this.safeWriteAndClose(socket, response);
              } else {
                const statusCode = parsed.statusCode || 400;
                this.safeWriteAndClose(socket, {
                  statusCode,
                  headers: { "Content-Type": "text/plain; charset=utf-8" },
                  body: statusCode === 413 ? "Payload Too Large" : "Bad Request",
                });
              }
            } catch (error) {
              logger.info("[TCPHttpServer] Error handling request:", error);
              this.safeWriteAndClose(socket, {
                statusCode: 500,
                headers: { "Content-Type": "text/plain; charset=utf-8" },
                body: "Internal Server Error",
              });
            } finally {
              requestBytes = new Uint8Array(0);
            }
          });

          socket.on("error", (error: Error) => {
            logger.info("[TCPHttpServer] Socket error:", error);
            this.releaseSocket(socket, true);
          });

          socket.on("close", () => {
            this.releaseSocket(socket, false);
          });
        });

        this.server = createdServer;

        createdServer.on("error", (error: Error) => {
          logger.info("[TCPHttpServer] Server error:", error);
          if (this.server === createdServer) {
            this.server = null;
            this.isRunning = false;
            this.boundUrl = null;
          }
          finishReject(error);
        });

        createdServer.listen({ port: PORT, host: "0.0.0.0" }, () => {
          if (generation !== this.lifecycleGeneration || this.server !== createdServer) {
            try {
              createdServer.close();
            } catch {
              // Ignore close error on cancelled server.
            }
            finishReject(new Error("SERVER_STOPPED"));
            return;
          }
          const url = `http://${ipAddress}:${PORT}`;
          this.isRunning = true;
          this.boundUrl = url;
          logger.debug(`[TCPHttpServer] Server listening on port ${PORT}`);
          finishResolve(url);
        });
      } catch (error) {
        logger.info("[TCPHttpServer] Failed to start server:", error);
        if (this.server) {
          try {
            this.server.close();
          } catch {
            // Ignore cleanup failure.
          }
          this.server = null;
        }
        this.isRunning = false;
        this.boundUrl = null;
        finishReject(error instanceof Error ? error : new Error("Failed to start server"));
      }
    });
  }

  public stop() {
    this.lifecycleGeneration++;
    this.startPromise = null;
    this.isRunning = false;
    this.boundUrl = null;

    for (const socket of Array.from(this.activeSockets)) {
      this.releaseSocket(socket, true);
    }
    this.activeSockets.clear();
    this.socketTimers.clear();

    if (this.server) {
      const target = this.server;
      this.server = null;
      try {
        target.close();
      } catch {
        // Ignore close error on half-open server.
      }
      logger.debug("[TCPHttpServer] Server stopped");
    }
  }

  public getIsRunning(): boolean {
    return this.isRunning;
  }
}

export default TCPHttpServer;
