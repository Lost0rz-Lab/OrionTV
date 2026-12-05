import {
  MAX_MESSAGE_LENGTH,
  PAIRING_TTL_MS,
  REMOTE_SESSION_HEADER,
  RemoteControlService,
  SESSION_TTL_MS,
  remoteControlService,
} from "../remoteControlService";
import { useRemoteControlStore } from "../../stores/remoteControlStore";

function createMockHttp() {
  let running = false;
  return {
    setRequestHandler: jest.fn(),
    start: jest.fn(async () => {
      running = true;
      return "https://example.org";
    }),
    stop: jest.fn(() => {
      running = false;
    }),
    getIsRunning: jest.fn(() => running),
  } as any;
}

describe("RemoteControlService", () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test("refuses pairing when CSPRNG is unavailable without calling Math.random", async () => {
    const mathSpy = jest.spyOn(Math, "random");
    const svc = new RemoteControlService({
      httpServer: createMockHttp(),
      randomSource: () => null,
    });
    await svc.startServer();
    expect(svc.issuePairing(PAIRING_TTL_MS, "search")).toBeNull();
    expect(svc.getLastError()).toBe("CSPRNG_UNAVAILABLE");
    expect(svc.getPairingInfo()).toBeNull();
    expect(mathSpy).not.toHaveBeenCalled();

    useRemoteControlStore.getState().stopServer();
    jest.spyOn(remoteControlService, "setActiveTarget").mockReturnValue(null);
    jest.spyOn(remoteControlService, "getLastError").mockReturnValue("CSPRNG_UNAVAILABLE");
    useRemoteControlStore.getState().bindTarget("search");
    expect(useRemoteControlStore.getState().pairingCode).toBeNull();
    expect(useRemoteControlStore.getState().error).toContain("安全随机数不可用");
  });

  test("enforces one-time QR consumption, 5-attempt PIN lockout, session expiry, rotation, and target isolation", async () => {
    jest.useFakeTimers().setSystemTime(10_000);
    const svc = new RemoteControlService({ httpServer: createMockHttp() });
    const received: { msg: string; target: string }[] = [];
    let handshakes = 0;
    svc.init({
      onMessage: (msg, target) => received.push({ msg, target }),
      onHandshake: () => {
        handshakes += 1;
      },
    });
    await svc.startServer();

    // Unbound target cannot issue pairing
    expect(svc.issuePairing()).toBeNull();

    // One-time QR scan & QR replay rejection
    const qrInfo = svc.issuePairing(PAIRING_TTL_MS, "search")!;
    const qrQuery = new URL(qrInfo.pairingUrl!).search;
    const firstScan = svc.handleHttpRequest({ method: "GET", url: "/" + qrQuery, headers: {}, body: "" });
    expect(firstScan.statusCode).toBe(200);
    const replayScan = svc.handleHttpRequest({ method: "GET", url: "/" + qrQuery, headers: {}, body: "" });
    expect(replayScan.statusCode).toBe(401);

    // 5 wrong PIN attempts lock out and invalidate pairing
    const pinInfo = svc.issuePairing(PAIRING_TTL_MS, "search")!;
    const wrong = pinInfo.pairingCode === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) {
      expect(
        svc.handleHttpRequest({
          method: "POST",
          url: "/pair",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: wrong }),
        }).statusCode
      ).toBe(401);
    }
    expect(
      svc.handleHttpRequest({
        method: "POST",
        url: "/pair",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: wrong }),
      }).statusCode
    ).toBe(429);
    expect(svc.getPairingInfo()).toBeNull();

    // Valid PIN pairing, header transport contract, 5m vs 30m TTL, message bounds
    const activeInfo = svc.issuePairing(PAIRING_TTL_MS, "search")!;
    const paired = svc.handleHttpRequest({
      method: "POST",
      url: "/pair",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: activeInfo.pairingCode }),
    });
    expect(paired.statusCode).toBe(200);
    expect(handshakes).toBe(1);
    const issuedSession = JSON.parse(paired.body).sessionToken;
    const hdrs = { "content-type": "application/json", [REMOTE_SESSION_HEADER]: issuedSession };

    expect(
      svc.handleHttpRequest({
        method: "POST",
        url: "/message",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "unpaired" }),
      }).statusCode
    ).toBe(401);

    jest.advanceTimersByTime(PAIRING_TTL_MS + 30_000);
    expect(
      svc.handleHttpRequest({
        method: "POST",
        url: "/message",
        headers: hdrs,
        body: JSON.stringify({ message: " 星际穿越 " }),
      }).statusCode
    ).toBe(200);
    expect(received).toEqual([{ msg: "星际穿越", target: "search" }]);

    expect(
      svc.handleHttpRequest({
        method: "POST",
        url: "/message",
        headers: hdrs,
        body: JSON.stringify({ message: "a".repeat(MAX_MESSAGE_LENGTH + 2) }),
      }).statusCode
    ).toBe(413);

    // Session expires after SESSION_TTL_MS
    jest.advanceTimersByTime(SESSION_TTL_MS);
    expect(
      svc.handleHttpRequest({
        method: "POST",
        url: "/message",
        headers: hdrs,
        body: JSON.stringify({ message: "late" }),
      }).statusCode
    ).toBe(401);

    // Rotation revokes active session
    const rotInfo = svc.issuePairing(PAIRING_TTL_MS, "search")!;
    const rotPaired = svc.handleHttpRequest({
      method: "POST",
      url: "/pair",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: rotInfo.pairingCode }),
    });
    const rotSession = JSON.parse(rotPaired.body).sessionToken;
    svc.issuePairing(PAIRING_TTL_MS, "search");
    expect(
      svc.handleHttpRequest({
        method: "POST",
        url: "/message",
        headers: { "content-type": "application/json", [REMOTE_SESSION_HEADER]: rotSession },
        body: JSON.stringify({ message: "revoked" }),
      }).statusCode
    ).toBe(401);

    // Target-page lifecycle isolation: switching from search to settings revokes search session
    const pageInfo = svc.setActiveTarget("search")!;
    const pagePaired = svc.handleHttpRequest({
      method: "POST",
      url: "/pair",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: pageInfo.pairingCode }),
    });
    const pageSession = JSON.parse(pagePaired.body).sessionToken;
    svc.setActiveTarget("settings");
    expect(
      svc.handleHttpRequest({
        method: "POST",
        url: "/message",
        headers: { "content-type": "application/json", [REMOTE_SESSION_HEADER]: pageSession },
        body: JSON.stringify({ message: "cross-page" }),
      }).statusCode
    ).toBe(401);

    // Store hideModal preserves activeTarget; unbindTarget revokes and clears buffered message
    jest.spyOn(remoteControlService, "isRunning").mockReturnValue(true);
    jest.spyOn(remoteControlService, "setActiveTarget").mockImplementation((t) =>
      t
        ? {
            serverUrl: "https://example.org",
            pairingUrl: "https://example.org",
            pairingCode: "654321",
            expiresAt: Date.now() + 60_000,
            sessionTtlMs: SESSION_TTL_MS,
            target: t,
          }
        : null
    );
    useRemoteControlStore.getState().showModal("search");
    useRemoteControlStore.getState().hideModal();
    expect(useRemoteControlStore.getState().activeTarget).toBe("search");
    useRemoteControlStore.getState().setMessage("沙丘", "search");
    useRemoteControlStore.getState().unbindTarget("search");
    expect(useRemoteControlStore.getState().activeTarget).toBeNull();
    expect(useRemoteControlStore.getState().lastMessage).toBeNull();
  });
});
