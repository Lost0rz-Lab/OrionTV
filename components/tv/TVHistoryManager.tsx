import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, FlatList, Image, StyleSheet, Text, View } from "react-native";
import { api } from "@/services/api";
import { PlayRecord, PlayRecordManager } from "@/services/storage";
import { storageConfig } from "@/services/storageConfig";
import useAuthStore from "@/stores/authStore";
import TVCinematicButton from "./TVCinematicButton";
import { TVFocusScope, TVFocusRow, TVFocusCell } from "./TVFocusScope";

type Entry = { key: string; source: string; id: string; record: PlayRecord };
type Pending = { kind: "all" } | { kind: "one"; entry: Entry };

const toEntries = (records: Record<string, PlayRecord>) =>
  Object.entries(records)
    .flatMap(([key, record]) => {
      const index = key.indexOf("+");
      return index > 0 && index < key.length - 1 && record ? [{ key, source: key.slice(0, index), id: key.slice(index + 1), record }] : [];
    })
    .sort((a, b) => (b.record.save_time || 0) - (a.record.save_time || 0));

export default function TVHistoryManager({ onClose }: { onClose: () => void }) {
  const identity = useRef({ base: api.baseURL, scope: storageConfig.scope, storageType: storageConfig.getStorageType() }).current;
  const current = useCallback(
    () =>
      useAuthStore.getState().isLoggedIn &&
      api.baseURL === identity.base &&
      storageConfig.scope === identity.scope &&
      storageConfig.getStorageType() === identity.storageType,
    [identity]
  );
  const alive = useRef(true),
    generation = useRef(0),
    mutation = useRef(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);

  const reload = useCallback(async () => {
    const g = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const records = await PlayRecordManager.getHistory();
      if (alive.current && current() && generation.current === g) setEntries(toEntries(records));
    } catch {
      if (alive.current && current() && generation.current === g) setError("读取观看历史失败");
    } finally {
      if (alive.current && current() && generation.current === g) setLoading(false);
    }
  }, [current]);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, [reload]);

  const confirm = async () => {
    if (!pending || mutation.current || !current()) return;
    mutation.current = true;
    setBusy(true);
    setError("");
    try {
      if (pending.kind === "all") await PlayRecordManager.clearHistory();
      else await PlayRecordManager.removeHistory(pending.entry.source, pending.entry.id);
      if (!alive.current || !current()) return;
      const records = await PlayRecordManager.getHistory();
      if (!alive.current || !current()) return;
      if (pending.kind === "all" ? Object.keys(records).length !== 0 : Object.prototype.hasOwnProperty.call(records, pending.entry.key))
        throw Error("HISTORY_DELETE_READBACK_FAILED");
      setEntries(toEntries(records));
      setPending(null);
    } catch {
      if (alive.current && current()) setError("删除失败，请重试");
    } finally {
      mutation.current = false;
      if (alive.current && current()) setBusy(false);
    }
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (mutation.current) return true;
      if (pending) {
        setPending(null);
        setError("");
      } else onClose();
      return true;
    });
    return () => sub.remove();
  }, [pending, onClose]);

  const controls = pending ? 2 : loading || busy ? 1 : error ? 2 : entries.length ? 2 : 1;
  const rows = [{ key: "controls", count: controls }, ...(!pending && !loading && !busy && !error ? entries.map((e) => ({ key: e.key, count: 1 })) : [])];

  return (
    <View style={s.screen}>
      <TVFocusScope rows={rows}>
        <View style={s.headerBar}>
          <View>
            <Text style={s.title}>观看历史管理</Text>
            <Text style={s.subtitle}>{entries.length > 0 ? `共 ${entries.length} 条记录 · 收藏与倍速偏好不受影响` : "管理本账号续播记录"}</Text>
          </View>
        </View>

        {pending ? (
          <View style={s.confirmCard}>
            <Text style={s.confirmTitle}>
              {pending.kind === "all" ? "确定清空全部观看历史？" : `确定移除《${pending.entry.record.title}》的续播进度？`}
            </Text>
            <Text style={s.message}>移除后将不再显示在首页「继续观看」中，收藏夹与倍速偏好仍会保留。</Text>
            {!!error && <Text style={s.errorText}>{error}</Text>}
            <TVFocusRow style={s.row}>
              <TVFocusCell row="controls" index={0}>
                <TVCinematicButton
                  label="取消"
                  preferred
                  onPress={() => {
                    if (!mutation.current) {
                      setPending(null);
                      setError("");
                    }
                  }}
                />
              </TVFocusCell>
              <TVFocusCell row="controls" index={1}>
                <TVCinematicButton primary label={busy ? "正在移除…" : "确认移除"} onPress={() => void confirm()} />
              </TVFocusCell>
            </TVFocusRow>
          </View>
        ) : (
          <>
            <TVFocusRow style={s.row}>
              <TVFocusCell row="controls" index={0}>
                <TVCinematicButton
                  primary
                  preferred
                  label="‹ 完成返回"
                  onPress={() => {
                    if (!mutation.current) onClose();
                  }}
                />
              </TVFocusCell>
              {!loading && !busy && (error || entries.length > 0) && (
                <TVFocusCell row="controls" index={1}>
                  <TVCinematicButton
                    label={error ? "重新加载" : "清空全部历史"}
                    onPress={() => (error ? void reload() : setPending({ kind: "all" }))}
                  />
                </TVFocusCell>
              )}
            </TVFocusRow>

            {loading ? (
              <View style={{ paddingVertical: 64, alignItems: "center" }}>
                <ActivityIndicator color="#FFFFFF" size="large" />
              </View>
            ) : error ? (
              <Text style={s.errorText}>{error}</Text>
            ) : (
              <FlatList
                style={{ flex: 1 }}
                data={entries}
                keyExtractor={(e) => e.key}
                removeClippedSubviews={false}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 48, gap: 12 }}
                ListEmptyComponent={<Text style={s.message}>暂无观看历史</Text>}
                renderItem={({ item }) => {
                  const pct =
                    item.record.total_time > 0
                      ? Math.min(100, Math.round((item.record.play_time / item.record.total_time) * 100))
                      : 0;
                  return (
                    <TVFocusRow style={s.entry}>
                      <Image source={api.getImageSource(item.record.cover || "")} resizeMode="cover" style={s.poster} />
                      <View style={{ flex: 1, gap: 6 }}>
                        <Text style={s.name} numberOfLines={1}>
                          {item.record.title}
                        </Text>
                        <Text style={s.meta} numberOfLines={1}>
                          {[
                            item.record.source_name,
                            item.record.year,
                            item.record.total_episodes > 1 ? `第 ${item.record.index} 集` : undefined,
                            pct > 0 ? `已观看 ${pct}%` : undefined,
                          ]
                            .filter(Boolean)
                            .join("  ·  ")}
                        </Text>
                      </View>
                      <TVFocusCell row={item.key} index={0}>
                        <TVCinematicButton label="移除" onPress={() => setPending({ kind: "one", entry: item })} />
                      </TVFocusCell>
                    </TVFocusRow>
                  );
                }}
              />
            )}
          </>
        )}
      </TVFocusScope>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#0B0D13", paddingHorizontal: 56, paddingTop: 44 },
  headerBar: { marginBottom: 20 },
  title: { color: "#FFFFFF", fontSize: 38, lineHeight: 46, fontWeight: "800" },
  subtitle: { color: "#8E98AA", fontSize: 20, lineHeight: 28, marginTop: 6 },
  row: { flexDirection: "row", gap: 14, marginBottom: 22 },
  confirmCard: {
    padding: 32,
    borderRadius: 24,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.12)",
    maxWidth: 880,
    gap: 16,
  },
  confirmTitle: { color: "#FFFFFF", fontSize: 28, lineHeight: 36, fontWeight: "700" },
  message: { color: "#CBD5E1", fontSize: 21, lineHeight: 30 },
  errorText: { color: "#F87171", fontSize: 21, lineHeight: 28 },
  entry: {
    flexDirection: "row",
    alignItems: "center",
    gap: 22,
    paddingHorizontal: 22,
    paddingVertical: 16,
    borderRadius: 18,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  poster: { width: 76, height: 114, borderRadius: 10, backgroundColor: "#1B202C" },
  name: { color: "#F8FAFC", fontSize: 25, lineHeight: 32, fontWeight: "700" },
  meta: { color: "#94A3B8", fontSize: 19, lineHeight: 26 },
});
