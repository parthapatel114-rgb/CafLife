"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  defaults,
  validate,
  type State,
  type RecordRow,
  type Kind,
  type Profile,
} from "@/lib/model";
import {
  getClient,
  readState,
  writeState,
  clearState,
  locked,
  activeProfile,
  stageChanges,
  retainPending,
  resolveConflict,
  synchronize,
  Conflict,
  EMPTY,
} from "@/lib/store";
export function useTracker() {
  const [state, setState] = useState<State>(structuredClone(EMPTY)),
    [user, setUser] = useState<User | null>(null),
    [client, setClient] = useState<SupabaseClient | null>(null),
    [ready, setReady] = useState(false),
    [status, setStatus] = useState("Loading"),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState<Conflict | null>(null),
    [demo, setDemo] = useState(false),
    [loaded, setLoaded] = useState(false),
    [loginNotice, setLoginNotice] = useState("");
  const owner = useRef<string | null>(null),
    controller = useRef(new AbortController());
  const activeSync = useRef<Promise<boolean> | null>(null);
  const stateRef = useRef(state);
  const publish = useCallback((s: State) => {
    stateRef.current = s;
    setState(s);
  }, []);
  const sync = useCallback(
    async (retryRejected = false): Promise<boolean> => {
      const id = user?.id;
      if (!client || !id || owner.current !== id) return false;
      if (!navigator.onLine) {
        setStatus("Offline");
        return false;
      }
      if (activeSync.current) return activeSync.current;
      const signal = controller.current.signal;
      const run = async () => {
        setStatus("Syncing");
        setError("");
        try {
          const previous = new Set(stateRef.current.rejected?.map((m) => m.id));
          const next = await synchronize(client, id, publish, signal, retryRejected);
          if (signal.aborted) return false;
          setConflict(null);
          setLoaded(true);
          if (next.rejected?.length) {
            const count = next.rejected.length;
            setStatus(count === 1 ? "1 unsynced change" : `${count} unsynced changes`);
            if (retryRejected || next.rejected.some((m) => !previous.has(m.id)))
              setError("Some changes are saved only on this device. Review them in Settings.");
            return false;
          }
          if (next.pending.length) {
            setStatus("Pending changes");
            return false;
          }
          setStatus("All changes saved");
          return true;
        } catch (e) {
          if (signal.aborted) return false;
          if (e instanceof Conflict) {
            setConflict(e);
            setStatus("Needs attention");
          } else {
            const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
            if (!navigator.onLine) {
              setStatus("Offline");
            } else if (["42P01", "42883", "PGRST202", "PGRST205"].includes(code)) {
              setStatus("Sync unavailable");
              setError(
                "CafLife’s sync service is unavailable. Changes are saved on this device. Retry later.",
              );
            } else if (
              code === "PGRST301" ||
              code === "PGRST303" ||
              (e instanceof Error && e.message === "Session changed")
            ) {
              setStatus("Sign-in needed");
              setError("Sign in again with the same Google account to sync your local changes.");
            } else {
              setStatus("Sync failed");
              setError("Changes are saved on this device. Check your connection and retry sync.");
            }
          }
          return false;
        } finally {
          if (!signal.aborted) activeSync.current = null;
        }
      };
      return (activeSync.current = run());
    },
    [client, user, publish],
  );
  useEffect(() => {
    let active = true,
      unsubscribe = () => {};
    const fail = () => {
      if (!active) return;
      setStatus("Storage unavailable");
      setError("Could not load your journal. Allow browser storage, then reload.");
      setReady(true);
    };
    const init = async () => {
      const query = new URLSearchParams(location.search),
        fragment = new URLSearchParams(location.hash.slice(1));
      const callback = ["code", "error", "error_description", "error_code"].some(
        (k) => query.has(k) || fragment.has(k),
      );
      const c = await getClient();
      if (!active) return;
      setClient(c);
      if (!c) {
        setStatus("Preview");
        setReady(true);
        if (callback) setLoginNotice("Sign-in is unavailable. Reload and try again.");
        return;
      }
      const { error: initError } = await c.auth.initialize();
      if (!active) return;
      let initial = true;
      const apply = async (u: User | null) => {
        if (!active) return;
        if (initial) {
          initial = false;
          if (callback) {
            if (!u || initError || query.has("error") || fragment.has("error"))
              setLoginNotice("Google sign-in didn’t finish. Try again in the same browser.");
            for (const k of ["code", "error", "error_code", "error_description", "sb", "flow_id"])
              query.delete(k);
            history.replaceState(
              history.state,
              "",
              location.pathname + (query.size ? "?" + query : ""),
            );
          }
        } else if ((u?.id ?? null) === owner.current) return;
        const last = owner.current ?? localStorage.getItem("caffeine-last-owner");
        controller.current.abort();
        const ctrl = (controller.current = new AbortController());
        activeSync.current = null;
        owner.current = u?.id ?? null;
        setReady(false);
        setLoaded(false);
        setError("");
        setConflict(null);
        setUser(null);
        setDemo(false);
        publish(structuredClone(EMPTY));
        if (!u) {
          localStorage.removeItem("caffeine-last-owner");
          localStorage.removeItem("caffeine-cached-identity");
          setStatus("Signed out");
          setReady(true);
        }
        if (last && last !== u?.id) await retainPending(last);
        if (!u || !active || ctrl.signal.aborted) return;
        const saved = await readState(u.id);
        if (!active || ctrl.signal.aborted) return;
        localStorage.setItem("caffeine-last-owner", u.id);
        localStorage.setItem(
          "caffeine-cached-identity",
          JSON.stringify({ id: u.id, email: u.email }),
        );
        publish(saved);
        setUser(u);
        setReady(true);
        setStatus(navigator.onLine ? "Ready to sync" : "Offline");
      };
      const sub = c.auth.onAuthStateChange((event, session) => {
        if (event === "TOKEN_REFRESHED") return;
        // Do not await Supabase operations within its auth lock.
        void (async () => {
          const offline =
            event === "INITIAL_SESSION" && !navigator.onLine && !session
              ? JSON.parse(localStorage.getItem("caffeine-cached-identity") ?? "null")
              : null;
          await apply(session?.user ?? offline ?? null);
        })().catch(fail);
      });
      unsubscribe = () => sub.data.subscription.unsubscribe();
    };
    void init().catch(fail);
    return () => {
      active = false;
      controller.current.abort();
      unsubscribe();
    };
  }, [publish]);
  useEffect(() => {
    if (user) void sync();
    const online = () => void sync(),
      offline = () => {
        if (user) setStatus("Offline");
      };
    const focus = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", focus);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [user, sync]);
  // Give pending writes two chances to recover while this tab stays open.
  const retryCount = useRef(0);
  useEffect(() => {
    if (!user || !state.pending.length) {
      retryCount.current = 0;
      return;
    }
    if (status !== "Sync failed" && status !== "Sync unavailable") return;
    const wait = [15000, 60000][retryCount.current];
    if (!wait) return;
    const timer = window.setTimeout(() => {
      retryCount.current++;
      void sync();
    }, wait);
    return () => window.clearTimeout(timer);
  }, [user, status, state.pending.length, sync]);
  const own = user?.id;
  const token = controller.current.signal;
  const ensureOwner = () => {
    if (!own || owner.current !== own || token.aborted)
      throw Error("Account changed. Reopen your journal.");
    return own;
  };
  const save = async (update: (s: State) => State) => {
    if (demo) {
      if (token.aborted || owner.current) throw Error("Preview ended.");
      publish(update(stateRef.current));
      return;
    }
    const id = ensureOwner();
    await locked(id, async () => {
      const s = await readState(id);
      ensureOwner();
      const next = update(s);
      await writeState(id, next);
      ensureOwner();
      publish(next);
    });
    setStatus(navigator.onLine ? "Pending changes" : "Offline");
    // A write arriving during the final pull must get its own push.
    const running = activeSync.current;
    if (running)
      void running.then(() => {
        if (!token.aborted && stateRef.current.pending.length) void sync();
      });
    else void sync();
  };
  const change = async (
    kind: Kind,
    data: RecordRow["data"],
    id?: string,
    deleted = false,
    revision?: number,
  ) => {
    if (!validate(kind, data)) throw Error("Check the values in this entry.");
    if (!deleted && "at" in data && Date.parse(data.at) > Date.now())
      throw Error("Future entries belong in the Planner.");
    const rid =
      id ??
      (kind === "profile" ? activeProfile(stateRef.current)?.id : undefined) ??
      crypto.randomUUID();
    await save((s) => {
      const existing = s.records.find((r) => r.id === rid);
      if (kind === "profile" && activeProfile(s)?.id !== id && revision !== undefined)
        throw Error("Preferences changed. Sync and reopen them before saving.");
      if (revision !== undefined && (existing?.revision ?? 0) !== revision)
        throw Error("This entry changed. Reopen it to review the latest version.");
      return stageChanges(s, [{ kind, id: rid, data, deleted, revision: 0 }], demo);
    });
    return rid;
  };
  const importRows = (rows: RecordRow[]) => save((s) => stageChanges(s, rows, demo));
  const startDemo = () => {
    const now = Date.now();
    if (owner.current || token.aborted) return;
    controller.current.abort();
    controller.current = new AbortController();
    setDemo(true);
    setStatus("Sample preview");
    publish({
      cursor: 0,
      pending: [],
      records: [
        {
          id: crypto.randomUUID(),
          kind: "profile",
          revision: 0,
          deleted: false,
          data: {
            ...defaults(),
            dailyMax: 250,
            activeMin: 40,
            activeMax: 120,
            bedtimeMax: 25,
            onboarded: true,
          },
        },
        {
          id: crypto.randomUUID(),
          kind: "caffeine",
          revision: 0,
          deleted: false,
          data: {
            name: "Brewed coffee",
            perServing: 96,
            quantity: 1,
            serving: "8 fl oz / 237 mL",
            at: new Date(now - 5 * 3600000).toISOString(),
            preset: "coffee",
          },
        },
        {
          id: crypto.randomUUID(),
          kind: "caffeine",
          revision: 0,
          deleted: false,
          data: {
            name: "Espresso",
            perServing: 63,
            quantity: 1,
            serving: "1 shot / 30 mL",
            at: new Date(now - 2 * 3600000).toISOString(),
            preset: "espresso",
          },
        },
      ],
    });
  };
  const login = async () => {
    if (!client)
      throw new Error("Google sign-in is not configured yet. See the setup note in Settings.");
    if (!navigator.onLine) throw new Error("Connect to the internet to sign in.");
    // The legacy Vercel alias requires team SSO. Start PKCE on the public origin.
    if (location.hostname === "caf-life-parth-3f43.vercel.app") {
      location.replace("https://caf-life-flax.vercel.app/");
      return;
    }
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + "/" },
    });
    if (error) throw error;
  };
  const logout = async () => {
    if (demo) {
      controller.current.abort();
      controller.current = new AbortController();
      setDemo(false);
      publish(structuredClone(EMPTY));
      setStatus(client ? "Signed out" : "Preview");
      return;
    }
    if (!client) return;
    ensureOwner();
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw error;
  };
  const resolve = async (keep: boolean) => {
    if (!conflict) return;
    try {
      await save((s) => resolveConflict(s, conflict, keep));
      setConflict(null);
    } catch (e) {
      setConflict(null);
      void sync();
      throw e;
    }
  };
  const removeAccount = async () => {
    if (!client) throw Error("Sign in first.");
    const id = ensureOwner();
    const { error } = await client
      .rpc("delete_journal_account", { journal_owner: id })
      .abortSignal(token);
    if (error) throw error;
    ensureOwner();
    controller.current.abort();
    await locked(id, () => clearState(id));
    localStorage.removeItem("caflife-onboarding:" + id);
    if (owner.current === id) {
      localStorage.removeItem("caffeine-last-owner");
      localStorage.removeItem("caffeine-cached-identity");
      setUser(null);
      publish(structuredClone(EMPTY));
      setStatus("Signed out");
      await client.auth.signOut({ scope: "local" });
    }
  };
  const profileRow = activeProfile(state);
  const profile = (profileRow?.data ?? defaults()) as Profile;
  return {
    state,
    profileRow,
    profile,
    user,
    ready,
    loaded,
    loginNotice,
    dismissLoginNotice: () => setLoginNotice(""),
    importRows,
    status,
    error,
    conflict,
    demo,
    configured: !!client,
    change,
    sync,
    startDemo,
    login,
    logout,
    resolve,
    removeAccount,
  };
}
