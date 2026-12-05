import React, { createContext, useCallback, useContext, useMemo, useState, useRef, useEffect } from "react";
import { findNodeHandle, Platform, TVFocusGuideView, View, ViewProps } from "react-native";
import { FocusRow, FocusSlot, slotKey, verticalMountedTarget, reconcileFocusNodes } from "@/utils/tvNavigation";

type Registry = { rows: FocusRow[]; nodes: Record<string, number>; register: (key: string, tag: number | null) => void };
const Scope = createContext<Registry | null>(null);
const Slot = createContext<FocusSlot | null>(null);

function reconcileFocusRows(previous: FocusRow[], next: FocusRow[]): FocusRow[] {
  if (
    previous.length === next.length &&
    previous.every((row, idx) => row.key === next[idx].key && row.count === next[idx].count)
  ) {
    return previous;
  }
  return next;
}

// Keep native handles in a screen-local registry, never share across routes.
export function TVFocusScope({ rows, children }: { rows: FocusRow[]; children: React.ReactNode }) {
  const [nodes, setNodes] = useState<Record<string, number>>({});
  const live = useRef<Record<string, number>>({});
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const stableRowsRef = useRef<FocusRow[]>(rows);
  const stableRows = reconcileFocusRows(stableRowsRef.current, rows);
  stableRowsRef.current = stableRows;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (pending.current !== null) {
        clearTimeout(pending.current);
        pending.current = null;
      }
    };
  }, []);

  const register = useCallback((key: string, tag: number | null) => {
    if (tag === null) {
      if (!(key in live.current)) return;
      delete live.current[key];
    } else {
      if (live.current[key] === tag) return;
      live.current[key] = tag;
    }
    if (pending.current !== null || !mounted.current) return;
    // Pressable can clear/reassign refs on rerender. Updating React state
    // synchronously here creates a commit/ref/setState feedback loop.
    pending.current = setTimeout(() => {
      pending.current = null;
      if (!mounted.current) return;
      const snapshot = { ...live.current };
      setNodes((previous) => reconcileFocusNodes(previous, snapshot));
    }, 0);
  }, []);

  const value = useMemo(() => ({ rows: stableRows, nodes, register }), [stableRows, nodes, register]);
  return <Scope.Provider value={Platform.isTV ? value : null}>{children}</Scope.Provider>;
}

export function TVFocusCell({ row, index, children }: { row: string; index: number; children: React.ReactNode }) {
  const slot = useMemo(() => ({ row, index }), [row, index]);
  return <Slot.Provider value={slot}>{children}</Slot.Provider>;
}

export function useTVFocusTarget(forwarded?: React.ForwardedRef<View>) {
  const registry = useContext(Scope),
    slot = useContext(Slot);
  const register = registry?.register;
  const key = slot ? slotKey(slot) : undefined;
  const ref = useCallback(
    (view: View | null) => {
      if (key && register) register(key, view ? findNodeHandle(view) : null);
      if (typeof forwarded === "function") forwarded(view);
      else if (forwarded) forwarded.current = view;
    },
    [key, register, forwarded]
  );
  const target = (direction: -1 | 1) => {
    if (!registry || !slot) return undefined;
    return verticalMountedTarget(registry.rows, slot, direction, registry.nodes);
  };
  return { ref, nextFocusUp: target(-1), nextFocusDown: target(1) };
}

// A full-width native focus guide covers gaps in incomplete rows. Directional
// destinations on each real Pressable additionally route to the intended cell.
export function TVFocusRow({ children, style, ...props }: ViewProps) {
  if (!Platform.isTV || !TVFocusGuideView)
    return (
      <View style={style} {...props}>
        {children}
      </View>
    );
  return (
    <TVFocusGuideView autoFocus style={style} {...props}>
      {children}
    </TVFocusGuideView>
  );
}
