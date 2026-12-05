import TcpSocket from 'react-native-tcp-socket';
import NetInfo from '@react-native-community/netinfo';
import Logger from '@/utils/Logger';

const logger = Logger.withTag('TCPHttpServer');

const PORT = 12346;
const MAX_REQUEST_BYTES = 64 * 1024;

interface HttpRequest {
  method: string;
  url: string;
  headers: { [key: string]: string };
  body: string;
}

interface HttpResponse {
  statusCode: number;
  headers: { [key: string]: string };
  body: string;
}

type RequestHandler = (request: HttpRequest) => HttpResponse | Promise<HttpResponse>;

function findHeaderBoundary(buf: Uint8Array): number {
  for (let i = 0; i <= buf.length - 4; i++) {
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
  if (typeof chunk === 'string') {
    return new TextEncoder().encode(chunk);
  }
  return chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
}

export function tryExtractHttpRequest(buffer: Uint8Array): {
  complete: boolean;
  malformed?: boolean;
  request?: HttpRequest;
} {
  const headerEnd = findHeaderBoundary(buffer);
  if (headerEnd < 0) {
    return { complete: false };
  }
  const decoder = new TextDecoder('utf-8');
  const headerText = decoder.decode(buffer.subarray(0, headerEnd));
  const lines = headerText.split('\r\n');
  const requestLine = (lines[0] || '').split(' ');
  if (requestLine.length < 3) {
    return { complete: true, malformed: true };
  }
  const method = requestLine[0];
  const url = requestLine[1];
  const headers: { [key: string]: string } = {};
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const colonIndex = line.indexOf(':');
    if (colonIndex > 0) {
      const key = line.substring(0, colonIndex).trim().toLowerCase();
      const value = line.substring(colonIndex + 1).trim();
      headers[key] = value;
    }
  }
  const rawLength = headers['content-length'];
  let contentLength = 0;
  if (rawLength !== undefined) {
    const parsed = Number.parseInt(rawLength, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_REQUEST_BYTES) {
      return { complete: true, malformed: true };
    }
    contentLength = parsed;
  }
  const bodyStart = headerEnd + 4;
  if (buffer.length - bodyStart < contentLength) {
    return { complete: false };
  }
  const body = contentLength > 0 ? decoder.decode(buffer.subarray(bodyStart, bodyStart + contentLength)) : '';
  return {
    complete: true,
    request: { method, url, headers, body },
  };
}

class TCPHttpServer {
  private server: TcpSocket.Server | null = null;
  private isRunning = false;
  private requestHandler: RequestHandler | null = null;

  constructor() {
    this.server = null;
  }

  private formatHttpResponse(response: HttpResponse): string {
    const statusTexts: { [key: number]: string } = {
      200: 'OK',
      400: 'Bad Request',
      404: 'Not Found',
      413: 'Payload Too Large',
      500: 'Internal Server Error',
    };

    const statusText = statusTexts[response.statusCode] || 'Unknown';
    const headers = {
      'Content-Length': new TextEncoder().encode(response.body).length.toString(),
      'Connection': 'close',
      ...response.headers,
    };

    let httpResponse = `HTTP/1.1 ${response.statusCode} ${statusText}\r\n`;
    for (const [key, value] of Object.entries(headers)) {
      httpResponse += `${key}: ${value}\r\n`;
    }
    httpResponse += '\r\n';
    httpResponse += response.body;
    return httpResponse;
  }

  public setRequestHandler(handler: RequestHandler) {
    this.requestHandler = handler;
  }

  public async start(): Promise<string> {
    const netState = await NetInfo.fetch();
    let ipAddress: string | null = null;

    if (netState.type === 'wifi' || netState.type === 'ethernet') {
      ipAddress = (netState.details as any)?.ipAddress ?? null;
    }

    if (!ipAddress) {
      throw new Error('无法获取IP地址，请确认设备已连接到WiFi或以太网。');
    }

    if (this.isRunning) {
      logger.debug('[TCPHttpServer] Server is already running.');
      return `http://${ipAddress}:${PORT}`;
    }

    return new Promise((resolve, reject) => {
      try {
        this.server = TcpSocket.createServer((socket: TcpSocket.Socket) => {
          logger.debug('[TCPHttpServer] Client connected');

          let requestBytes: Uint8Array = new Uint8Array(0);
          let handled = false;

          socket.on('data', async (data: string | Buffer) => {
            if (handled) return;
            requestBytes = appendBytes(requestBytes, toBytes(data as unknown as string | Uint8Array));

            if (requestBytes.length > MAX_REQUEST_BYTES) {
              handled = true;
              socket.write(
                this.formatHttpResponse({
                  statusCode: 413,
                  headers: { 'Content-Type': 'text/plain' },
                  body: 'Payload Too Large',
                })
              );
              socket.end();
              requestBytes = new Uint8Array(0);
              return;
            }

            const parsed = tryExtractHttpRequest(requestBytes);
            if (!parsed.complete) {
              return;
            }

            handled = true;
            try {
              if (!parsed.malformed && parsed.request && this.requestHandler) {
                const response = await this.requestHandler(parsed.request);
                socket.write(this.formatHttpResponse(response));
              } else {
                socket.write(
                  this.formatHttpResponse({
                    statusCode: 400,
                    headers: { 'Content-Type': 'text/plain' },
                    body: 'Bad Request',
                  })
                );
              }
            } catch (error) {
              logger.info('[TCPHttpServer] Error handling request:', error);
              socket.write(
                this.formatHttpResponse({
                  statusCode: 500,
                  headers: { 'Content-Type': 'text/plain' },
                  body: 'Internal Server Error',
                })
              );
            }

            socket.end();
            requestBytes = new Uint8Array(0);
          });

          socket.on('error', (error: Error) => {
            logger.info('[TCPHttpServer] Socket error:', error);
          });

          socket.on('close', () => {
            logger.debug('[TCPHttpServer] Client disconnected');
          });
        });

        this.server.listen({ port: PORT, host: '0.0.0.0' }, () => {
          logger.debug(`[TCPHttpServer] Server listening on ${ipAddress}:${PORT}`);
          this.isRunning = true;
          resolve(`http://${ipAddress}:${PORT}`);
        });

        this.server.on('error', (error: Error) => {
          logger.info('[TCPHttpServer] Server error:', error);
          this.isRunning = false;
          reject(error);
        });
      } catch (error) {
        logger.info('[TCPHttpServer] Failed to start server:', error);
        reject(error);
      }
    });
  }

  public stop() {
    if (this.server && this.isRunning) {
      this.server.close();
      this.server = null;
      this.isRunning = false;
      logger.debug('[TCPHttpServer] Server stopped');
    }
  }

  public getIsRunning(): boolean {
    return this.isRunning;
  }
}

export default TCPHttpServer;
