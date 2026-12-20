import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { type State, type RecordRow, type Mutation, type Kind, validate } from "./model";
export const EMPTY: State = { records: [], pending: [], cursor: 0 };
let dbPromise: Promise<IDBDatabase> | undefined;
function db() {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("caffeine-tracker-v1", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("accounts");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}
export async function readState(owner: string): Promise<State> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction("accounts", "readonly"),
      r = tx.objectStore("accounts").get(owner);
    r.onsuccess = () => resolve(r.result ?? structuredClone(EMPTY));
    r.onerror = () => reject(r.error);
  });
}
export async function writeState(owner: string, state: State) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction("accounts", "readwrite");
    tx.objectStore("accounts").put(state, owner);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
export async function clearState(owner: string) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const tx = d.transaction("accounts", "readwrite");
    tx.objectStore("accounts").delete(owner);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
export async function locked<T>(owner: string, fn: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request("caffeine-" + owner, fn);
  throw new Error("This browser needs an update to safely save and synchronize data.");
}
export function queueChange(state: State, record: RecordRow): State {
  const next = structuredClone(state);
  const i = next.records.findIndex((r) => r.id === record.id);
  if (i < 0) next.records.push(record);
  else next.records[i] = record;
  next.pending.push({
    id: crypto.randomUUID(),
    record: structuredClone(record),
    expected: record.revision,
  });
  return next;
}
export function acceptMutation(state: State, mutation: Mutation, remote: RecordRow): State {
  const next = structuredClone(state);
  next.pending = next.pending.filter((m) => m.id !== mutation.id);
  const later = next.pending.filter((m) => m.record.id === remote.id);
  later.forEach((m) => {
    m.expected = remote.revision;
    m.record.revision = remote.revision;
  });
  const i = next.records.findIndex((r) => r.id === remote.id);
  if (i >= 0)
    next.records[i] = later.length
      ? { ...later[later.length - 1].record, revision: remote.revision }
      : remote;
  else next.records.push(remote);
  return next;
}
export function mergeRemote(state: State, rows: RecordRow[]): State {
  const next = structuredClone(state);
  const pendingIds = new Set(
    [...next.pending, ...(next.rejected ?? [])].map((mutation) => mutation.record.id),
  );
  const positions = new Map(next.records.map((record, index) => [record.id, index]));
  for (const row of rows) {
    if (!pendingIds.has(row.id)) {
      const index = positions.get(row.id);
      if (index === undefined) {
        positions.set(row.id, next.records.length);
        next.records.push(row);
      } else if (next.records[index].revision <= row.revision) {
        next.records[index] = row;
      }
    }
    next.cursor = Math.max(next.cursor, row.revision);
  }
  return next;
}
export class Conflict extends Error {
  constructor(
    public mutation: Mutation,
    public remote: RecordRow | null,
    public latest: RecordRow = mutation.record,
    public lastId = mutation.id,
  ) {
    super("This entry changed on another device. Choose which version to keep.");
  }
}
export function resolveConflict(s: State, conflict: Conflict, keep: boolean) {
  const id = conflict.mutation.record.id;
  const edits = s.pending.filter((m) => m.record.id === id);
  const remote = conflict.remote;
  if (
    edits[0]?.id !== conflict.mutation.id ||
    edits.at(-1)?.id !== conflict.lastId ||
    (remote && remote.id !== id && s.pending.some((m) => m.record.id === remote.id))
  )
    throw Error("This entry changed again. Sync to compare the latest versions.");
  const fresh = {
    ...s,
    pending: s.pending.filter((m) => m.record.id !== id),
    records: s.records.filter((r) => r.id !== id && r.id !== remote?.id),
  };
  if (remote) fresh.records.push(remote);
  return keep
    ? queueChange(fresh, {
        ...conflict.latest,
        id: remote?.id ?? id,
        revision: remote?.revision ?? 0,
      })
    : fresh;
}
// Legacy accounts can have several profile rows in different cache orders.
// Prefer an unsent edit, then use the same ordering as the database.
export function activeProfile(state: State) {
  const local = state.pending.findLast((m) => m.record.kind === "profile" && !m.record.deleted);
  if (local) return local.record;
  let latest: RecordRow | undefined;
  for (const row of state.records) {
    if (row.kind !== "profile" || row.deleted) continue;
    if (
      !latest ||
      row.revision > latest.revision ||
      (row.revision === latest.revision && row.id > latest.id)
    )
      latest = row;
  }
  return latest;
}
export function stageChanges(state: State, rows: RecordRow[], demo = false): State {
  const records = new Map(state.records.map((r) => [r.id, r]));
  const pending = state.pending.slice();
  const oldProfile = activeProfile(state);
  const ids = new Set<string>();
  const rejected = new Set(state.rejected?.map((m) => m.record.id));
  for (const input of rows) {
    const id = input.kind === "profile" ? (oldProfile?.id ?? input.id) : input.id;
    const prior = records.get(id);
    if (ids.has(id) || (prior && prior.kind !== input.kind))
      throw Error("This backup conflicts with an existing record. Nothing was imported.");
    ids.add(id);
    const record = { ...input, id, revision: prior?.revision ?? 0 };
    records.set(id, record);
    if (!demo) pending.push({ id: crypto.randomUUID(), record, expected: record.revision });
    rejected.delete(id);
  }
  return {
    ...state,
    records: Array.from(records.values()),
    pending,
    rejected: state.rejected?.filter((m) => rejected.has(m.record.id)),
  };
}
export async function retainPending(id: string) {
  await locked(id, async () => {
    const s = await readState(id);
    if (!s.pending.length && !s.rejected?.length) return clearState(id);
    const ids = new Set([...s.pending, ...(s.rejected ?? [])].map((m) => m.record.id));
    await writeState(id, { ...s, cursor: 0, records: s.records.filter((r) => ids.has(r.id)) });
  });
}
// Older builds permanently parked drinks rejected by the one-minute clock check.
// Retry those once. Later rejections need an explicit retry or a fresh edit.
function canRetry(m: NonNullable<State["rejected"]>[number], manual: boolean) {
  const { kind, data } = m.record;
  return (
    manual ||
    (m.rejectedAt === undefined &&
      (kind === "caffeine" || kind === "energy") &&
      validate(kind, data) &&
      "at" in data &&
      Date.parse(data.at) <= Date.now())
  );
}
function requeueRejected(state: State, manual: boolean): State {
  const pending = state.pending.slice();
  const queued = new Set(pending.map((m) => m.record.id));
  const rejected = state.rejected?.filter((m) => {
    if (queued.has(m.record.id) || !canRetry(m, manual)) return true;
    // Preserve the mutation ID for receipt lookup, and the expected revision for conflicts.
    pending.push({ id: m.id, record: m.record, expected: m.expected });
    queued.add(m.record.id);
    return false;
  });
  return { ...state, pending, rejected };
}
export async function synchronize(
  client: SupabaseClient,
  owner: string,
  onProgress: (s: State) => void,
  signal: AbortSignal = new AbortController().signal,
  retryRejected = false,
) {
  const check = async () => {
    signal.throwIfAborted();
    const { data, error } = await client.auth.getSession();
    if (error || data.session?.user.id !== owner) throw Error("Session changed");
    signal.throwIfAborted();
  };
  const commit = async (update: (s: State) => State) =>
    locked(owner, async () => {
      signal.throwIfAborted();
      const next = update(await readState(owner));
      signal.throwIfAborted();
      await writeState(owner, next);
      if (!signal.aborted) onProgress(next);
      return next;
    });
  if (!navigator.locks) throw Error("Web Locks are required to sync.");
  // Serialize sync workers across tabs, without blocking local edits during network I/O.
  return navigator.locks.request("caffeine-sync-" + owner, { signal }, async () => {
    let s = await readState(owner);
    if (s.rejected?.some((m) => canRetry(m, retryRejected))) {
      await check();
      s = await commit((current) => requeueRejected(current, retryRejected));
    }
    const requestSignal = () => AbortSignal.any([signal, AbortSignal.timeout(20000)]);
    while (s.pending.length) {
      const m = s.pending[0];
      await check();
      const { data, error } = await client
        .rpc("save_journal_entry", {
          journal_owner: owner,
          mutation_id: m.id,
          record_id: m.record.id,
          record_kind: m.record.kind,
          record_data: m.record.data,
          expected_revision: m.expected,
          is_deleted: m.record.deleted,
        })
        .abortSignal(requestSignal());
      await check();
      if (error) {
        if (
          !["22P02", "22007", "22008", "22003", "23514"].includes(error.code) &&
          !["Invalid record", "Record type cannot change", "Invalid mutation"].includes(
            error.message,
          )
        )
          throw error;
        s = await commit((current) => {
          if (current.pending[0]?.id !== m.id) return current;
          const pending = current.pending.slice(1);
          const rejected = pending.some((edit) => edit.record.id === m.record.id)
            ? current.rejected
            : [...(current.rejected ?? []), { ...m, rejectedAt: Date.now() }];
          return { ...current, pending, rejected };
        });
        continue;
      }
      if (data.conflict) {
        const current = await readState(owner),
          edits = current.pending.filter((edit) => edit.record.id === m.record.id);
        if (edits[0]?.id !== m.id) {
          s = current;
          continue;
        }
        const last = edits.at(-1)!;
        throw new Conflict(m, data.record, last.record, last.id);
      }
      s = await commit((current) =>
        current.pending[0]?.id === m.id ? acceptMutation(current, m, data.record) : current,
      );
    }
    for (;;) {
      await check();
      const { data, error } = await client
        .from("records")
        .select("id,kind,data,revision,deleted")
        .eq("owner_id", owner)
        .gt("revision", s.cursor)
        .order("revision")
        .limit(500)
        .abortSignal(requestSignal());
      if (error) throw error;
      await check();
      const rows = data as RecordRow[];
      s = await commit((current) => mergeRemote(current, rows));
      if (rows.length < 500) return s;
    }
  });
}
let auth: SupabaseClient | null = null;
export async function getClient() {
  if (auth) return auth;
  let config: any;
  try {
    const r = await fetch("/api/config", { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error();
    config = await r.json();
    localStorage.setItem("caffeine-public-config", JSON.stringify(config));
  } catch {
    config = JSON.parse(localStorage.getItem("caffeine-public-config") ?? "{}");
  }
  if (!config.url || !config.key) return null;
  if (auth) return auth;
  auth = createClient(config.url, config.key, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return auth;
}
export function exportBackup(state: State) {
  const profileId = activeProfile(state)?.id;
  return JSON.stringify(
    {
      app: "caffeine-tracker",
      version: 1,
      exportedAt: new Date().toISOString(),
      records: state.records
        .filter((r) => !r.deleted && (r.kind !== "profile" || r.id === profileId))
        .map(({ id, kind, data }) => ({ id, kind, data })),
    },
    null,
    2,
  );
}
export function parseBackup(text: string): RecordRow[] {
  const b = JSON.parse(text);
  if (
    b.app !== "caffeine-tracker" ||
    b.version !== 1 ||
    !Array.isArray(b.records) ||
    b.records.length > 50000
  )
    throw new Error("This is not a supported Caffeine Tracker backup.");
  const ids = new Set<string>();
  const fields: Record<Kind, string[]> = {
    profile: [
      "units",
      "age",
      "height",
      "weight",
      "timezone",
      "bedtime",
      "peakTime",
      "dailyMax",
      "activeMin",
      "activeMax",
      "bedtimeMax",
      "halfLife",
      "modelVersion",
      "onboarded",
      "theme",
    ],
    favorite: ["name", "perServing", "serving", "category"],
    caffeine: [
      "name",
      "perServing",
      "serving",
      "category",
      "quantity",
      "at",
      "preset",
      "id",
      "source",
    ],
    energy: ["note", "rating", "at"],
  };
  let profiles = 0;
  return b.records.map((r: any) => {
    if (
      typeof r?.id !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(r.id) ||
      ids.has(r.id.toLowerCase()) ||
      !validate(r.kind as Kind, r.data) ||
      Object.keys(r.data).some((k) => !fields[r.kind as Kind].includes(k)) ||
      new TextEncoder().encode(JSON.stringify(r.data)).length > 15000
    )
      throw new Error("The backup contains an invalid or duplicate record.");
    ids.add(r.id.toLowerCase());
    if (r.kind === "profile" && ++profiles > 1)
      throw new Error("A backup may contain only one profile.");
    if ((r.kind === "energy" || r.kind === "caffeine") && Date.parse(r.data.at) > Date.now())
      throw new Error("A backup cannot contain future consumption or energy logs.");
    return { id: r.id.toLowerCase(), kind: r.kind, data: r.data, revision: 0, deleted: false };
  });
}
export function csvEscape(value: unknown) {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function exportCSV(state: State, kind: "caffeine" | "energy") {
  const keys =
    kind === "caffeine"
      ? ["at", "name", "perServing", "quantity", "serving"]
      : ["at", "rating", "note"];
  return [
    keys.join(","),
    ...state.records
      .filter((r) => r.kind === kind && !r.deleted)
      .map((r) => keys.map((k) => csvEscape((r.data as any)[k])).join(",")),
  ].join("\r\n");
}
