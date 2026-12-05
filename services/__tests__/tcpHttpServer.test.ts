import TCPHttpServer, {
  MAX_BODY_BYTES,
  MAX_HEADER_BYTES,
  MAX_HEADER_COUNT,
  tryExtractHttpRequest,
} from "../tcpHttpServer";

const encode = (raw: string) => new TextEncoder().encode(raw);

describe("TCPHttpServer HTTP boundary and socket lifecycle", () => {
  test("enforces header size, header count, body size, Transfer-Encoding, relative path, and method limits", () => {
    expect(tryExtractHttpRequest(new Uint8Array(MAX_HEADER_BYTES + 2)).statusCode).toBe(431);

    const crlf = "\r\n";
    const manyHeaders =
      "GET / HTTP/1.1" +
      crlf +
      Array.from({ length: MAX_HEADER_COUNT + 2 }, (_, i) => `X-Item-${i}: v`).join(crlf) +
      crlf +
      crlf;
    expect(tryExtractHttpRequest(encode(manyHeaders)).statusCode).toBe(431);

    const hugeContentLength =
      "POST /message HTTP/1.1" + crlf + `Content-Length: ${MAX_BODY_BYTES + 10}` + crlf + crlf;
    expect(tryExtractHttpRequest(encode(hugeContentLength)).statusCode).toBe(413);

    const chunked =
      "POST /message HTTP/1.1" + crlf + "Transfer-Encoding: chunked" + crlf + crlf + "0" + crlf + crlf;
    expect(tryExtractHttpRequest(encode(chunked)).statusCode).toBe(400);

    const parentSegment = ["", "alpha", "..", "beta"].join("/");
    const relativeReq = `GET ${parentSegment} HTTP/1.1` + crlf + "Host: tv" + crlf + crlf;
    expect(tryExtractHttpRequest(encode(relativeReq)).statusCode).toBe(400);

    const trailing =
      "POST /pair HTTP/1.1" + crlf + "Content-Length: 2" + crlf + crlf + "{}EXTRA";
    expect(tryExtractHttpRequest(encode(trailing)).statusCode).toBe(400);

    const unsupportedMethod = "DELETE / HTTP/1.1" + crlf + "Host: tv" + crlf + crlf;
    expect(tryExtractHttpRequest(encode(unsupportedMethod)).statusCode).toBe(405);
  });

  test("coalesces duplicate starts, cancels stop-during-start, caps concurrency, and times out idle sockets", async () => {
    let releaseNet!: (v: any) => void;
    const race = new TCPHttpServer({
      fetchNetworkState: () => new Promise((r) => { releaseNet = r; }),
      createServer: (() => ({ on: () => {}, listen: (_o: any, cb: any) => cb?.(), close: () => {} })) as any,
    });
    const pending = race.start();
    race.stop();
    releaseNet({ type: "wifi", details: { ipAddress: "tv.example.org" } });
    await expect(pending).rejects.toThrow("SERVER_STOPPED");
    expect(race.getIsRunning()).toBe(false);

    const created: any[] = [];
    const makeSocket = () => {
      const handlers: Record<string, ((...a: any[]) => void)[]> = {};
      const sock = {
        writes: [] as string[],
        destroyed: false,
        on(ev: string, fn: (...a: any[]) => void) {
          (handlers[ev] ||= []).push(fn);
          return sock;
        },
        write(s: string) {
          sock.writes.push(s);
          return true;
        },
        end() {
          for (const fn of handlers.close || []) fn();
        },
        destroy() {
          sock.destroyed = true;
          for (const fn of handlers.close || []) fn();
        },
      };
      return sock;
    };

    const srv = new TCPHttpServer({
      maxConnections: 2,
      socketTimeoutMs: 25,
      fetchNetworkState: async () => ({ type: "wifi", details: { ipAddress: "tv.example.org" } } as any),
      createServer: ((onConn: any) => {
        const inst = {
          closed: false,
          onConn,
          on: () => inst,
          listen: (_o: any, cb: any) => cb?.(),
          close() {
            inst.closed = true;
          },
        };
        created.push(inst);
        return inst;
      }) as any,
    });

    const [u1, u2] = await Promise.all([srv.start(), srv.start()]);
    expect(u1).toBe(u2);
    expect(created).toHaveLength(1);

    const s1 = makeSocket(),
      s2 = makeSocket(),
      s3 = makeSocket();
    created[0].onConn(s1);
    created[0].onConn(s2);
    created[0].onConn(s3);
    expect(s3.writes[0]).toContain("503 Service Unavailable");
    expect(s3.destroyed).toBe(true);
    expect(srv.getActiveConnectionCount()).toBe(2);

    await new Promise((r) => setTimeout(r, 55));
    expect(s1.writes[0]).toContain("408 Request Timeout");
    expect(srv.getActiveConnectionCount()).toBe(0);

    const s4 = makeSocket();
    created[0].onConn(s4);
    srv.stop();
    expect(s4.destroyed).toBe(true);
    expect(created[0].closed).toBe(true);
  });
});
