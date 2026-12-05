import React from "react";
import { Modal, View, StyleSheet } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useRemoteControlStore } from "@/stores/remoteControlStore";
import { ThemedView } from "./ThemedView";
import { ThemedText } from "./ThemedText";
import { StyledButton } from "./StyledButton";
import { TVPlayerModal } from "./tv/TVPlayerModal";
import { isNativeTV } from "./tv/TVFocusGate";

export const RemoteControlModal: React.FC = () => {
  const { isModalVisible, hideModal, serverUrl, pairingUrl, pairingCode, refreshPairing, error } =
    useRemoteControlStore();

  if (!isModalVisible) {
    return null;
  }

  const body = (
    <View style={styles.modalContainer}>
      <ThemedView style={styles.modalContent}>
        <ThemedText style={styles.title}>手机扫码配对输入</ThemedText>
        <View style={styles.qrContainer}>
          {pairingUrl ? (
            <QRCode value={pairingUrl} size={200} backgroundColor="white" color="black" />
          ) : (
            <ThemedText style={styles.statusText}>{error ? `错误: ${error}` : "正在生成临时配对码..."}</ThemedText>
          )}
        </View>
        {pairingCode ? (
          <View style={styles.pinBadge}>
            <ThemedText style={styles.pinText}>临时配对码：{pairingCode}（5 分钟内有效）</ThemedText>
          </View>
        ) : null}
        <ThemedText style={styles.instructions}>
          使用手机扫描上方二维码即可直接配对发送文本；或访问 {serverUrl || "局域网地址"} 输入上方 6 位临时配对码。
        </ThemedText>
        <View style={styles.buttonRow}>
          {serverUrl ? (
            <StyledButton text="刷新配对码" onPress={() => refreshPairing()} style={styles.secondaryButton} />
          ) : null}
          <StyledButton
            text="关闭"
            onPress={hideModal}
            hasTVPreferredFocus={isNativeTV}
            style={styles.button}
            variant="primary"
          />
        </View>
      </ThemedView>
    </View>
  );

  if (isNativeTV) {
    return <TVPlayerModal onClose={hideModal}>{body}</TVPlayerModal>;
  }

  return (
    <Modal animationType="fade" transparent={true} visible={isModalVisible} onRequestClose={hideModal}>
      {body}
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.7)",
  },
  modalContent: {
    width: "85%",
    maxWidth: 460,
    padding: 24,
    borderRadius: 16,
    alignItems: "center",
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    marginBottom: 12,
    paddingTop: 6,
  },
  qrContainer: {
    width: 220,
    height: 220,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#f0f0f0",
    borderRadius: 10,
    marginBottom: 14,
  },
  statusText: {
    textAlign: "center",
    fontSize: 16,
    color: "#111827",
    paddingHorizontal: 12,
  },
  pinBadge: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(96, 165, 250, 0.16)",
    borderWidth: 1,
    borderColor: "rgba(96, 165, 250, 0.36)",
    marginBottom: 12,
  },
  pinText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#93C5FD",
  },
  instructions: {
    textAlign: "center",
    marginBottom: 20,
    fontSize: 15,
    color: "#ccc",
  },
  buttonRow: {
    flexDirection: "row",
    width: "100%",
    gap: 12,
  },
  secondaryButton: {
    flex: 1,
  },
  button: {
    flex: 1,
  },
});
