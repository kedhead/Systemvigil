import { useEffect, useState } from "react";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type DocumentReference,
  type Query,
} from "@react-native-firebase/firestore";
import type { Component, ComponentGroup, Incident, Maintenance } from "@systemvigil/core";
import { db } from "./firebase";
import { useMe } from "./session";

type Q = Query;
type D = DocumentReference;

export interface Live<T> {
  data: T;
  loading: boolean;
  error: string | null;
}

/** Realtime list. Security rules let members read their own org. */
function useLiveList<T>(make: () => Q, deps: unknown[]): Live<T[]> {
  const [s, set] = useState<Live<T[]>>({ data: [], loading: true, error: null });
  useEffect(
    () =>
      onSnapshot(
        make(),
        (snap) => set({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as T), loading: false, error: null }),
        (e) => set((p) => ({ ...p, loading: false, error: e.message })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    deps,
  );
  return s;
}

function useLiveDoc<T>(make: () => D, deps: unknown[]): Live<T | null> {
  const [s, set] = useState<Live<T | null>>({ data: null, loading: true, error: null });
  useEffect(
    () =>
      onSnapshot(
        make(),
        (snap) => set({ data: snap.exists() ? ({ id: snap.id, ...(snap.data() as object) } as T) : null, loading: false, error: null }),
        (e) => set((p) => ({ ...p, loading: false, error: e.message })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    deps,
  );
  return s;
}

function usePagePath() {
  const me = useMe();
  return { key: `${me.org.id}/${me.page.id}`, base: `orgs/${me.org.id}/pages/${me.page.id}` };
}

export function useComponents() {
  const { key, base } = usePagePath();
  return useLiveList<Component>(() => query(collection(db(), `${base}/components`), orderBy("order")), [key]);
}

export function useGroups() {
  const { key, base } = usePagePath();
  return useLiveList<ComponentGroup>(() => query(collection(db(), `${base}/groups`), orderBy("order")), [key]);
}

/** Open incidents, internal ones included (the app is for the team). */
export function useOpenIncidents() {
  const { key, base } = usePagePath();
  return useLiveList<Incident>(() => query(collection(db(), `${base}/incidents`), where("status", "!=", "resolved")), [key]);
}

export function useRecentIncidents(n = 10) {
  const { key, base } = usePagePath();
  return useLiveList<Incident>(() => query(collection(db(), `${base}/incidents`), orderBy("createdAt", "desc"), limit(n)), [key, n]);
}

export function useActiveMaintenances() {
  const { key, base } = usePagePath();
  return useLiveList<Maintenance>(() => query(collection(db(), `${base}/maintenances`), where("status", "in", ["scheduled", "in_progress"])), [key]);
}

export function useIncident(id: string) {
  const { key, base } = usePagePath();
  return useLiveDoc<Incident>(() => doc(db(), `${base}/incidents/${id}`), [key, id]);
}

export function useMaintenance(id: string) {
  const { key, base } = usePagePath();
  return useLiveDoc<Maintenance>(() => doc(db(), `${base}/maintenances/${id}`), [key, id]);
}
