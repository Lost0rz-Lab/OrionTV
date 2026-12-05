import { create } from "zustand";
import { remoteControlService, PAIRING_TTL_MS } from "@/services/remoteControlService";
import Logger from "@/utils/Logger";

const logger = Logger.withTag("RemoteControlStore");

interface RemoteControlState {
  isServerRunning: boolean;
  serverUrl: string | null;
  pairingUrl: string | null;
  pairingCode: string | null;
  pairingExpiresAt: number | null;
  error: string | null;
  startServer: () => Promise<void>;
  stopServer: () => void;
  refreshPairing: (ttlMs?: number) => void;
  invalidatePairing: () => void;
  isModalVisible: boolean;
  showModal: (targetPage?: string) => void;
  hideModal: () => void;
  lastMessage: string | null;
  messageNonce: number;
  targetPage: string | null;
  setMessage: (message: string, targetPage?: string) => void;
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
  error: null,
  isModalVisible: false,
  lastMessage: null,
  messageNonce: 0,
  targetPage: null,

  startServer: async () => {
    if (get().isServerRunning && remoteControlService.isRunning()) {
      if (!remoteControlService.getPairingInfo()) {
        get().refreshPairing();
      }
      return;
    }
    if (storeStartInflight) {
      return storeStartInflight;
    }

    const epoch = ++storeLifecycleEpoch;
    remoteControlService.init({
      onMessage: (message: string) => {
        // Never log remote input message plaintext.
        logger.debug("Received paired remote message", { length: message.length });
        const currentState = get();
        set({
          lastMessage: message,
          messageNonce: currentState.messageNonce + 1,
          targetPage: currentState.targetPage,
        });
      },
      onHandshake: () => {
        logger.debug("Paired handshake completed");
        set({ isModalVisible: false });
      },
    });

    const run = (async () => {
      try {
        const url = await remoteControlService.startServer();
        if (epoch !== storeLifecycleEpoch || !remoteControlService.isRunning()) {
          return;
        }
        const pairing = remoteControlService.getPairingInfo() ?? remoteControlService.issuePairing(PAIRING_TTL_MS);
        logger.info("Remote control server active");
        set({
          isServerRunning: true,
          serverUrl: url,
          pairingUrl: pairing?.pairingUrl ?? null,
          pairingCode: pairing?.pairingCode ?? null,
          pairingExpiresAt: pairing?.expiresAt ?? null,
          error: null,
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
      isModalVisible: false,
    });
  },

  refreshPairing: (ttlMs = PAIRING_TTL_MS) => {
    const info = remoteControlService.issuePairing(ttlMs);
    set({
      pairingUrl: info?.pairingUrl ?? null,
      pairingCode: info?.pairingCode ?? null,
      pairingExpiresAt: info?.expiresAt ?? null,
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

  showModal: (targetPage?: string) => {
    if (remoteControlService.isRunning()) {
      const info = remoteControlService.issuePairing(PAIRING_TTL_MS);
      set({
        isModalVisible: true,
        targetPage,
        pairingUrl: info?.pairingUrl ?? null,
        pairingCode: info?.pairingCode ?? null,
        pairingExpiresAt: info?.expiresAt ?? null,
      });
    } else {
      set({ isModalVisible: true, targetPage });
      void get().startServer();
    }
  },

  hideModal: () => set({ isModalVisible: false, targetPage: null }),

  setMessage: (message: string, targetPage?: string) => {
    set((state) => ({
      lastMessage: message,
      messageNonce: state.messageNonce + 1,
      targetPage: targetPage ?? state.targetPage,
    }));
  },

  clearMessage: () => {
    set({ lastMessage: null, targetPage: null });
  },
}));
