import { create } from "zustand";
import {
  remoteControlService,
  PAIRING_TTL_MS,
  RemoteInputTarget,
  PairingSessionInfo,
} from "@/services/remoteControlService";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("RemoteControlStore");

const CSPRNG_ERROR_MESSAGE = "安全随机数不可用，已禁止生成配对凭证";

function resolvePairingError(): string | null {
  return remoteControlService.getLastError() === "CSPRNG_UNAVAILABLE" ? CSPRNG_ERROR_MESSAGE : null;
}

function toPairingPatch(info: PairingSessionInfo | null) {
  const csprngError = resolvePairingError();
  return {
    pairingUrl: info?.pairingUrl ?? null,
    pairingCode: info?.pairingCode ?? null,
    pairingExpiresAt: info?.expiresAt ?? null,
    ...(csprngError ? { error: csprngError } : {}),
  };
}

interface RemoteControlState {
  isServerRunning: boolean;
  serverUrl: string | null;
  pairingUrl: string | null;
  pairingCode: string | null;
  pairingExpiresAt: number | null;
  activeTarget: RemoteInputTarget | null;
  error: string | null;
  startServer: () => Promise<void>;
  stopServer: () => void;
  bindTarget: (target: RemoteInputTarget) => void;
  unbindTarget: (target: RemoteInputTarget) => void;
  refreshPairing: (ttlMs?: number) => void;
  invalidatePairing: () => void;
  isModalVisible: boolean;
  showModal: (targetPage?: RemoteInputTarget) => void;
  hideModal: () => void;
  lastMessage: string | null;
  messageNonce: number;
  targetPage: RemoteInputTarget | null;
  setMessage: (message: string, targetPage?: RemoteInputTarget) => void;
  clearMessage: () => void;
}

let storeLifecycleEpoch = 0;
let storeStartInflight: Promise<void> | null = null;

export const useRemoteControlStore = create<RemoteControlState>((set, get) => ({
  isServerRunning: false,
  serverUrl: null,
  pairingUrl: null,
  pairingCode: null,
  pairingExpiresAt: null,
  activeTarget: null,
  error: null,
  isModalVisible: false,
  lastMessage: null,
  messageNonce: 0,
  targetPage: null,

  startServer: async () => {
    if (get().isServerRunning && remoteControlService.isRunning()) {
      const currentTarget = get().activeTarget;
      if (currentTarget && !remoteControlService.getPairingInfo()) {
        get().refreshPairing();
      }
      return;
    }
    if (storeStartInflight) {
      return storeStartInflight;
    }

    const epoch = ++storeLifecycleEpoch;
    remoteControlService.init({
      onMessage: (message: string, target: RemoteInputTarget) => {
        // Never log remote input message plaintext.
        logger.debug("Received paired remote message", { length: message.length, target });
        const currentState = get();
        if (currentState.activeTarget !== target) {
          return;
        }
        set({
          lastMessage: message,
          messageNonce: currentState.messageNonce + 1,
          targetPage: target,
        });
      },
      onHandshake: (target: RemoteInputTarget) => {
        logger.debug("Paired handshake completed", { target });
        const info = remoteControlService.getPairingInfo();
        set((state) =>
          state.activeTarget === target
            ? {
                isModalVisible: false,
                pairingUrl: info?.pairingUrl ?? null,
                pairingCode: info?.pairingCode ?? null,
                pairingExpiresAt: info?.expiresAt ?? null,
              }
            : state
        );
      },
    });

    const run = (async () => {
      try {
        const url = await remoteControlService.startServer();
        if (epoch !== storeLifecycleEpoch || !remoteControlService.isRunning()) {
          return;
        }
        const activeTarget = get().activeTarget;
        const pairing = activeTarget
          ? remoteControlService.getPairingInfo() ?? remoteControlService.issuePairing(PAIRING_TTL_MS, activeTarget)
          : null;
        const csprngError = resolvePairingError();
        logger.info("Remote control server active");
        set({
          isServerRunning: true,
          serverUrl: url,
          pairingUrl: pairing?.pairingUrl ?? null,
          pairingCode: pairing?.pairingCode ?? null,
          pairingExpiresAt: pairing?.expiresAt ?? null,
          error: csprngError,
        });
      } catch (err) {
        if (epoch !== storeLifecycleEpoch || (err instanceof Error && err.message === "SERVER_STOPPED")) {
          return;
        }
        const errorMessage = "启动失败，请确认设备已连接局域网后重试。";
        logger.error("Failed to start server:", errorMessage);
        set({
          isServerRunning: false,
          serverUrl: null,
          pairingUrl: null,
          pairingCode: null,
          pairingExpiresAt: null,
          error: errorMessage,
        });
      }
    })();

    storeStartInflight = run;
    try {
      await run;
    } finally {
      if (storeStartInflight === run) {
        storeStartInflight = null;
      }
    }
  },

  stopServer: () => {
    storeLifecycleEpoch++;
    storeStartInflight = null;
    remoteControlService.stopServer();
    set({
      isServerRunning: false,
      serverUrl: null,
      pairingUrl: null,
      pairingCode: null,
      pairingExpiresAt: null,
      activeTarget: null,
      isModalVisible: false,
      lastMessage: null,
      targetPage: null,
      error: null,
    });
  },

  bindTarget: (target: RemoteInputTarget) => {
    const info = remoteControlService.setActiveTarget(target);
    set((state) => ({
      activeTarget: target,
      targetPage: state.targetPage === target ? state.targetPage : null,
      lastMessage: state.targetPage === target ? state.lastMessage : null,
      ...toPairingPatch(info),
    }));
  },

  unbindTarget: (target: RemoteInputTarget) => {
    if (get().activeTarget !== target && remoteControlService.getActiveTarget() !== target) {
      return;
    }
    remoteControlService.setActiveTarget(null);
    set((state) => ({
      activeTarget: null,
      isModalVisible: false,
      pairingUrl: null,
      pairingCode: null,
      pairingExpiresAt: null,
      lastMessage: state.targetPage === target ? null : state.lastMessage,
      targetPage: state.targetPage === target ? null : state.targetPage,
    }));
  },

  refreshPairing: (ttlMs = PAIRING_TTL_MS) => {
    const target = get().activeTarget;
    if (!target) {
      return;
    }
    const info = remoteControlService.issuePairing(ttlMs, target);
    set({
      ...toPairingPatch(info),
      ...(info ? { error: null } : {}),
    });
  },

  invalidatePairing: () => {
    remoteControlService.invalidatePairing();
    set({
      pairingUrl: null,
      pairingCode: null,
      pairingExpiresAt: null,
    });
  },

  showModal: (targetPage: RemoteInputTarget = "search") => {
    const info = remoteControlService.setActiveTarget(targetPage);
    if (remoteControlService.isRunning()) {
      const fresh = info ?? remoteControlService.issuePairing(PAIRING_TTL_MS, targetPage);
      set({
        isModalVisible: true,
        activeTarget: targetPage,
        targetPage: null,
        lastMessage: null,
        ...toPairingPatch(fresh),
      });
    } else {
      set({
        isModalVisible: true,
        activeTarget: targetPage,
        targetPage: null,
        lastMessage: null,
      });
      void get().startServer();
    }
  },

  // Closing the QR dialog must NOT wipe activeTarget while the user remains on the target screen.
  hideModal: () => set({ isModalVisible: false }),

  setMessage: (message: string, targetPage?: RemoteInputTarget) => {
    const resolvedTarget = targetPage ?? get().activeTarget;
    if (!resolvedTarget) return;
    set((state) => ({
      lastMessage: message,
      messageNonce: state.messageNonce + 1,
      targetPage: resolvedTarget,
    }));
  },

  clearMessage: () => {
    set({ lastMessage: null, targetPage: null });
  },
}));
