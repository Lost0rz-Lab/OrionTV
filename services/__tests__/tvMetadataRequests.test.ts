import {requestTVMetadata} from "../tvMetadataRequests";
import {redactUrlForLog, sanitizeLogArg} from "../../utils/Logger";
import {RemoteControlService, MAX_MESSAGE_LENGTH, remoteControlService} from "../remoteControlService";
import TCPHttpServer, {tryExtractHttpRequest, MAX_HEADER_BYTES} from "../tcpHttpServer";
import {useRemoteControlStore} from "../../stores/remoteControlStore";
test("same scoped key coalesces consumers and preserves request for remaining consumer",async()=>{
 const a=new AbortController(),b=new AbortController();let finish!:(value:string)=>void,underlying!:AbortSignal;
 const load=jest.fn((signal:AbortSignal)=>{underlying=signal;return new Promise<string>(resolve=>{finish=resolve;});});
 const first=requestTVMetadata("scope","one","test",load,a.signal);
 const second=requestTVMetadata("scope","one","test",load,b.signal);
 const aborted=expect(first).rejects.toThrow("METADATA_CANCELLED");
 await Promise.resolve();a.abort();await aborted;
 expect(load).toHaveBeenCalledTimes(1);expect(underlying.aborted).toBe(false);
 finish("value");await expect(second).resolves.toMatchObject({data:"value"});
 await expect(requestTVMetadata("scope","one","test",load,new AbortController().signal)).resolves.toMatchObject({data:"value"});
 expect(load).toHaveBeenCalledTimes(1);
});
test("last consumer cancels underlying request; cancelled work is not cached",async()=>{
 const a=new AbortController();let underlying!:AbortSignal,finish!:(value:string)=>void;
 const load=jest.fn((signal:AbortSignal)=>{underlying=signal;return new Promise<string>(resolve=>{finish=resolve;});});
 const first=requestTVMetadata("scope","two","test",load,a.signal);
 const aborted=expect(first).rejects.toThrow("METADATA_CANCELLED");await Promise.resolve();a.abort();await aborted;
 expect(underlying.aborted).toBe(true);finish("stale");
 await expect(requestTVMetadata("scope","two","test",async()=>"fresh",new AbortController().signal)).resolves.toMatchObject({data:"fresh"});
});
test("metadata never reuses cache across scope or namespace",async()=>{
 const c=new AbortController();
 await requestTVMetadata("a","three","art",async()=>"a",c.signal);
 await expect(requestTVMetadata("b","three","art",async()=>"b",c.signal)).resolves.toMatchObject({data:"b"});
 await expect(requestTVMetadata("a","three","subject",async()=>"subject",c.signal)).resolves.toMatchObject({data:"subject"});
});

test("Logger sanitizes sensitive URLs and object properties", () => {
 expect(redactUrlForLog("https://tv.example.org/orion/api/play")).not.toContain("/api/play");
 const out = sanitizeLogArg({ user: "alice", pairingUrl: "https://example.org" }) as Record<string, unknown>;
 expect(out.user).toBe("alice");
 expect(out.pairingUrl).not.toBe("https://example.org");
});

test("RemoteControl enforces pairing session, TTL, invalidation, message bounds, and stop-during-start", async () => {
 jest.useFakeTimers().setSystemTime(10000);
 try {
  let running = false;
  const fakeHttp = {
   setRequestHandler: jest.fn(),
   start: jest.fn(async () => { running = true; return "https://example.org"; }),
   stop: jest.fn(() => { running = false; }),
   getIsRunning: jest.fn(() => running),
  } as any;
  const svc = new RemoteControlService(fakeHttp);
  const received: string[] = [];
  let handshakes = 0;
  svc.init({ onMessage: (m) => received.push(m), onHandshake: () => { handshakes += 1; } });
  await svc.startServer();
  const pairing = svc.issuePairing(5000)!;
  expect(pairing.pairingCode).toHaveLength(6);

  expect(svc.handleHttpRequest({ method: "POST", url: "/handshake", headers: {}, body: "" }).statusCode).toBe(401);
  expect(svc.handleHttpRequest({ method: "POST", url: "/message", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "hi" }) }).statusCode).toBe(401);
  expect(handshakes).toBe(0);
  expect(received).toEqual([]);

  const paired = svc.handleHttpRequest({
   method: "POST",
   url: "/pair",
   headers: { "content-type": "application/json" },
   body: JSON.stringify({ code: pairing.pairingCode }),
  });
  expect(paired.statusCode).toBe(200);
  expect(handshakes).toBe(1);
  const hdrs = { "content-type": "application/json", "x-orion-token": JSON.parse(paired.body).token };

  expect(svc.handleHttpRequest({ method: "POST", url: "/message", headers: hdrs, body: JSON.stringify({ message: " 银河护卫队 " }) }).statusCode).toBe(200);
  expect(received).toEqual(["银河护卫队"]);
  expect(svc.handleHttpRequest({ method: "POST", url: "/message", headers: hdrs, body: JSON.stringify({ message: 123 }) }).statusCode).toBe(400);
  expect(svc.handleHttpRequest({ method: "POST", url: "/message", headers: hdrs, body: JSON.stringify({ message: "x".padEnd(MAX_MESSAGE_LENGTH + 2, "x") }) }).statusCode).toBe(413);

  jest.advanceTimersByTime(6000);
  expect(svc.getPairingInfo()).toBeNull();
  expect(svc.handleHttpRequest({ method: "POST", url: "/message", headers: hdrs, body: JSON.stringify({ message: "late" }) }).statusCode).toBe(401);

  svc.issuePairing(30000);
  svc.invalidatePairing();
  expect(svc.getPairingInfo()).toBeNull();
  svc.stopServer();

  expect(tryExtractHttpRequest(new Uint8Array(MAX_HEADER_BYTES + 2)).statusCode).toBe(431);

  let releaseStart!: (u: string) => void;
  jest.spyOn(remoteControlService, "startServer").mockImplementationOnce(() => new Promise((r) => { releaseStart = r; }));
  jest.spyOn(remoteControlService, "isRunning").mockReturnValue(false);
  jest.spyOn(remoteControlService, "stopServer").mockImplementation(() => {});
  useRemoteControlStore.getState().stopServer();
  const inflight = useRemoteControlStore.getState().startServer();
  useRemoteControlStore.getState().stopServer();
  releaseStart("https://example.org");
  await inflight;
  expect(useRemoteControlStore.getState().isServerRunning).toBe(false);
  expect(useRemoteControlStore.getState().error).toBeNull();
 } finally {
  jest.useRealTimers();
  jest.restoreAllMocks();
 }
});

test("TCPHttpServer coalesces duplicate starts, cancels stop-during-start, caps concurrency, and times out idle sockets", async () => {
 let releaseNet!: (v: any) => void;
 const race = new TCPHttpServer({
  fetchNetworkState: () => new Promise((r) => { releaseNet = r; }),
  createServer: (() => ({ on: () => {}, listen: (_o: any, cb: any) => cb?.(), close: () => {} })) as any,
 });
 const pending = race.start();
 race.stop();
 releaseNet({ type: "wifi", details: { ipAddress: "tv-host.example" } });
 await expect(pending).rejects.toThrow("SERVER_STOPPED");
 expect(race.getIsRunning()).toBe(false);

 const created: any[] = [];
 const makeSocket = () => {
  const handlers: Record<string, ((...a: any[]) => void)[]> = {};
  const sock = {
   writes: [] as string[],
   destroyed: false,
   on(ev: string, fn: (...a: any[]) => void) { (handlers[ev] ||= []).push(fn); return sock; },
   write(s: string) { sock.writes.push(s); return true; },
   end() { for (const fn of handlers.close || []) fn(); },
   destroy() { sock.destroyed = true; for (const fn of handlers.close || []) fn(); },
  };
  return sock;
 };
 const srv = new TCPHttpServer({
  maxConnections: 2,
  socketTimeoutMs: 25,
  fetchNetworkState: async () => ({ type: "wifi", details: { ipAddress: "tv-host.example" } } as any),
  createServer: ((onConn: any) => {
   const inst = { closed: false, onConn, on: () => inst, listen: (_o: any, cb: any) => cb?.(), close() { inst.closed = true; } };
   created.push(inst);
   return inst;
  }) as any,
 });
 const [u1, u2] = await Promise.all([srv.start(), srv.start()]);
 expect(u1).toBe(u2);
 expect(created).toHaveLength(1);

 const s1 = makeSocket(), s2 = makeSocket(), s3 = makeSocket();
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
