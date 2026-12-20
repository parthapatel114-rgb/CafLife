"use client";
import { useEffect, useMemo, useState, useRef } from "react";
import {
  Coffee,
  CalendarRange,
  Minus,
  ChevronsUpDown,
  ChartNoAxesColumn,
  Settings,
  ChevronRight,
  Plus,
  Moon,
  Activity,
  SlidersHorizontal,
  ArrowUpRight,
  ArrowRight,
  RefreshCw,
  Trash2,
  Pencil,
  Download,
  Upload,
  LogOut,
  Check,
  Info,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogAction,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Progress } from "@/components/ui/progress";
import { Field, Choice } from "./fields";
import { DrinkName, ServingSize, ServingHint } from "./drink-lookup";
import { drinkMatches } from "@/lib/servings";
import { Appearance, ThemeSwitch, useThemes } from "./appearance";
import { Wordmark, DrinkIcon } from "./coffee-art";
import { Welcome } from "./welcome";
import { Curve } from "./curve";
import { ProfileForm } from "./profile-form";
import { useTracker } from "@/hooks/use-tracker";
import {
  amountAt,
  timeline,
  belowTime,
  consumed,
  dailyTotals,
  dayKey,
  formatTime,
  nextClock,
  localInput,
  presets,
  HOUR,
  validate,
  type Caffeine,
  type Favorite,
  type DrinkCategory,
  type RecordRow,
} from "@/lib/model";
import { exportBackup, exportCSV, parseBackup } from "@/lib/store";
const favoriteKey = (favorite: Favorite) =>
  [
    favorite.name.trim().toLowerCase(),
    favorite.category ?? "Other",
    favorite.perServing,
    favorite.serving.trim().toLowerCase(),
  ].join("|");
// Keep preset metadata and previous entry timestamps out of a new journal entry.
function fromFavorite(item: Favorite): Favorite {
  return {
    name: item.name,
    category: item.category,
    perServing: item.perServing,
    serving: item.serving,
  };
}
const newDrink = (): Caffeine => ({
  name: "",
  perServing: NaN,
  quantity: 1,
  serving: "",
  category: "Coffee",
  at: new Date().toISOString(),
});
// Production CSS optimization folds `translate: none` into `transform`, which
// leaves Tailwind's individual translation active. Inline resets keep both
// independent properties intact for all modal types without changing primitives.
const popupStyle = { translate: "none", transform: "none" } as const;
function download(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type })),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Tracker() {
  const t = useTracker();
  // A stable shell prevents build-time dates from hydrating in the wrong zone.
  if (!t.ready)
    return (
      <div className="loading-shell" role="status">
        <Coffee size={28} /> Opening CafLife…
      </div>
    );
  return <Journal key={t.user?.id ?? (t.demo ? "sample" : "guest")} t={t} />;
}
function Journal({ t }: { t: ReturnType<typeof useTracker> }) {
  const p = t.profile;
  const themes = useThemes(t.user?.id ?? "local", p.theme);
  const [choosePlan, setChoosePlan] = useState(true),
    [editPlan, setEditPlan] = useState(false);
  const [saveAlso, setSaveAlso] = useState(false);
  const [editRevision, setEditRevision] = useState<number>();
  const [tab, setTab] = useState("today"),
    [now, setNow] = useState(Date.now()),
    [modal, setModal] = useState<null | "caffeine" | "profile" | "install" | "account">(null),
    [drink, setDrink] = useState<Caffeine>(newDrink),
    [editing, setEditing] = useState<string | undefined>(),
    [scenario, setScenario] = useState<Caffeine>(() => ({
      ...newDrink(),
      at: new Date(Date.now() + HOUR).toISOString(),
    })),
    [message, setMessage] = useState(""),
    [formError, setFormError] = useState(""),
    [busy, setBusy] = useState(false),
    [undo, setUndo] = useState<RecordRow | null>(null),
    [confirm, setConfirm] = useState<{
      label: string;
      danger?: boolean;
      title: string;
      description: string;
      action: () => Promise<void>;
    } | null>(null),
    [days, setDays] = useState("7"),
    [selectedDate, setSelectedDate] = useState(""),
    [offlineReady, setOfflineReady] = useState(false),
    [update, setUpdate] = useState<ServiceWorker | null>(null);
  const { coffeeRows, favorites, uniqueFavorites, entries } = useMemo(() => {
    const records = t.state.records.filter((row) => !row.deleted);
    const coffeeRows = records.filter((row) => row.kind === "caffeine");
    const favorites = records.filter((row) => row.kind === "favorite");
    const seen = new Set<string>();
    const uniqueFavorites = favorites.filter((row) => {
      const key = favoriteKey(row.data as Favorite);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return {
      coffeeRows,
      favorites,
      uniqueFavorites,
      entries: coffeeRows.map((row) => row.data as Caffeine),
    };
  }, [t.state.records]);
  const drinks = useMemo(
    () => drinkMatches(uniqueFavorites.map((r) => r.data as Favorite)),
    [uniqueFavorites],
  );
  const totalsByDay = useMemo(() => dailyTotals(entries, p.timezone), [entries, p.timezone]);
  const today = dayKey(now, p.timezone),
    current = amountAt(entries, now, p.halfLife),
    total = totalsByDay.get(today) ?? 0;
  const bed = useMemo(() => nextClock(now, p.bedtime, p.timezone), [now, p.bedtime, p.timezone]),
    atBed = amountAt(entries, bed, p.halfLife),
    below = useMemo(
      () => belowTime(entries, now, p.bedtimeMax, p.halfLife),
      [entries, now, p.bedtimeMax, p.halfLife],
    );
  const weightKg = p.weight ? (p.units === "imperial" ? p.weight / 2.20462262 : p.weight) : null;
  const enabled = t.demo || !!t.user;
  const rejectedCount = t.state.rejected?.length ?? 0;
  const unsyncedCount = t.state.pending.length + rejectedCount;
  useEffect(() => {
    if (tab === "settings" && t.user && !t.conflict) void t.sync();
  }, [tab, t.user, t.sync, t.conflict]);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const id = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  useEffect(() => {
    if (
      t.user &&
      t.loaded &&
      !p.onboarded &&
      !localStorage.getItem(`caflife-onboarding:${t.user.id}`)
    )
      setModal("profile");
    else if (p.onboarded) setModal((m) => (m === "profile" ? null : m));
  }, [t.user, t.loaded, p.onboarded]);
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !("serviceWorker" in navigator) ||
      location.hostname === "localhost"
    )
      return;
    let active = true;
    navigator.serviceWorker
      .register(
        "/sw.js?build=" + encodeURIComponent(process.env.NEXT_PUBLIC_CAF_BUILD ?? "local"),
        { updateViaCache: "none" },
      )
      .then((reg) => {
        void navigator.serviceWorker.ready.then((r) => {
          if (active && r.active?.scriptURL.includes("build=")) setOfflineReady(true);
        });
        if (reg.waiting) setUpdate(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const sw = reg.installing;
          sw?.addEventListener("statechange", () => {
            if (active && sw.state === "installed" && navigator.serviceWorker.controller)
              setUpdate(sw);
          });
        });
      })
      .catch(() =>
        setMessage("Offline installation is unavailable. You can still use the app online."),
      );
    return () => {
      active = false;
    };
  }, []);

  const run = async (fn: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setFormError("");
    try {
      await fn();
      if (success) setMessage(success);
    } catch (e) {
      setMessage((e as Error).message);
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const requireAccess = () => {
    if (!enabled) {
      setModal("account");
      return false;
    }
    return true;
  };
  const openDrink = (row?: RecordRow, fav?: Favorite) => {
    if (!requireAccess()) return;
    setEditing(row?.id);
    setEditRevision(row?.revision);
    setSaveAlso(false);
    setDrink(
      row
        ? (row.data as Caffeine)
        : fav
          ? {
              ...fromFavorite(fav),
              quantity: 1,
              preset: "id" in fav && typeof fav.id === "string" ? fav.id : "favorite",
              at: new Date().toISOString(),
            }
          : newDrink(),
    );
    setFormError("");
    setModal("caffeine");
  };
  const remove = async (row: RecordRow) => {
    await t.change(row.kind, row.data, row.id, true, row.revision);
    setUndo(row);
    setMessage("Entry removed.");
  };
  const saveFavorite = async (drinkToSave: Caffeine) => {
    const key = favoriteKey(drinkToSave);
    if (favorites.some((row) => favoriteKey(row.data as Favorite) === key)) {
      setMessage("This drink is already saved.");
      return false;
    }
    await t.change("favorite", fromFavorite(drinkToSave));
    return true;
  };
  const saveDrink = async () => {
    if (!validate("caffeine", drink) || !drink.serving.trim())
      throw new Error("Enter a name, a valid dose, serving quantity, and time.");
    await t.change("caffeine", drink, editing, false, editRevision);
    setModal(null);
    if (!editing && saveAlso) {
      try {
        const saved = await saveFavorite(drink);
        setMessage(saved ? "Drink logged and saved." : "Drink logged. Already in saved drinks.");
      } catch {
        setMessage("Drink logged. Couldn’t add it to saved drinks.");
      }
    } else setMessage(t.demo ? "Sample entry saved for this preview." : "Caffeine logged.");
  };
  const removeFavorite = async (row: RecordRow) => {
    const key = favoriteKey(row.data as Favorite);
    await Promise.all(
      favorites
        .filter((candidate) => favoriteKey(candidate.data as Favorite) === key)
        .map((candidate) => t.change("favorite", candidate.data, candidate.id, true)),
    );
    setMessage("Saved drink removed.");
  };
  const profileId = t.profileRow?.id;
  const waitingForProfile = !!t.user && !t.loaded && !profileId;
  const openProfile = () => {
    if (!requireAccess()) return;
    if (waitingForProfile) {
      setMessage("Connect and sync to check for saved preferences first.");
      return;
    }
    setModal("profile");
  };
  const profileRevision = t.profileRow?.revision ?? 0;
  const saveProfile = async (value: typeof p, revision = profileRevision) => {
    await t.change("profile", value, profileId, false, revision);
    if (t.user) localStorage.setItem(`caflife-onboarding:${t.user.id}`, "complete");
    setMessage(t.demo ? "Sample preferences updated." : "Preferences saved.");
  };
  const downloadBackup = () =>
    download("caffeine-backup-" + today + ".json", exportBackup(t.state));
  const requestLogout = () =>
    setConfirm({
      label: t.demo ? "Leave preview" : "Sign out",
      title: t.demo ? "Leave the sample preview?" : "Sign out on this device?",
      description: t.demo
        ? "Sample changes will be discarded."
        : t.state.pending.length || t.state.rejected?.length
          ? "Unsynced changes will stay on this device for this account. Sign back in to recover them or export a backup before clearing browser data."
          : "Your local journal cache will be cleared. Your synced records remain in your account.",
      action: async () => {
        await t.logout();
        setModal(null);
        setTab("today");
      },
    });
  const showModel = () => {
    setTab("settings");
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".model-explainer")?.focus());
  };
  const timezoneNow = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const journal = (date: string) => {
    const rows = coffeeRows
      .filter((r) => dayKey(Date.parse((r.data as Caffeine).at), p.timezone) === date)
      .sort((a, b) => Date.parse((b.data as Caffeine).at) - Date.parse((a.data as Caffeine).at));
    return rows.length ? (
      <div className="journal">
        {rows.map((row) => {
          const c = row.data as Caffeine;
          return (
            <div className="journal-row" key={row.id}>
              <DrinkIcon drink={c} />
              <div className="journal-copy">
                <strong>{c.name}</strong>
                <p>
                  {formatTime(Date.parse(c.at), p.timezone)}
                  <span className="dot-separator">·</span>
                  {c.quantity} × {c.serving}
                </p>
              </div>
              <span className="journal-dose">{Math.round(c.perServing * c.quantity)} mg</span>
              <details
                className="journal-actions"
                name="journal-actions"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.currentTarget.open = false;
                    e.currentTarget.querySelector("summary")?.focus();
                  }
                }}
              >
                <summary aria-label={"Actions for " + c.name}>
                  <ChevronRight size={18} />
                </summary>
                <div>
                  <Button
                    variant="ghost"
                    aria-label={"Repeat " + c.name}
                    onClick={() => openDrink(undefined, c)}
                  >
                    <Plus size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={"Edit " + c.name}
                    onClick={() => openDrink(row)}
                  >
                    <Pencil size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={"Delete " + c.name}
                    onClick={() => void run(() => remove(row))}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              </details>
            </div>
          );
        })}
      </div>
    ) : (
      <div className="empty-state">
        <Coffee size={28} />
        <h3>No drinks logged</h3>
        <p>Logged drinks will appear here.</p>
        {date === today ? (
          <Button variant="outline" onClick={() => openDrink()}>
            <Plus /> Log a drink
          </Button>
        ) : (
          <Button variant="outline" onClick={() => setSelectedDate("")}>
            Back to today
          </Button>
        )}
      </div>
    );
  };
  const scenarioTime = Date.parse(scenario.at);
  const outsideWindow =
    scenarioTime < Math.floor(now / 60000) * 60000 || scenarioTime >= now + 24 * HOUR;
  const validScenario =
    validate("caffeine", scenario) && scenario.serving.trim().length > 0 && !outsideWindow;
  const forecastBase = useMemo(
    () => timeline(entries, now, 289, p.halfLife),
    [entries, now, p.halfLife],
  );
  const planned = useMemo(
    () => (validScenario ? [...entries, scenario] : entries),
    [entries, scenario, validScenario],
  );
  const plannedBed = amountAt(planned, bed, p.halfLife);
  const scenarioTotal = validScenario ? consumed(planned, Date.parse(scenario.at), p.timezone) : 0;
  const forecast = useMemo(() => {
    if (!validScenario) return { peak: now, value: 0, overlap: 0 };
    const pts = Array.from({ length: 289 }, (_, i) => ({
      t: now + i * 300000,
      v: forecastBase[i] + amountAt([scenario], now + i * 300000, p.halfLife),
    }));
    const max = pts.reduce((a, b) => (a.v > b.v ? a : b));
    return {
      peak: max.t,
      value: max.v,
      overlap:
        pts
          .slice(0, -1)
          .filter(
            (x) =>
              p.activeMin !== null &&
              p.activeMax !== null &&
              x.v >= p.activeMin &&
              x.v <= p.activeMax,
          ).length * 5,
    };
  }, [forecastBase, scenario, validScenario, now, p.halfLife, p.activeMin, p.activeMax]);
  const summaryDays = useMemo(
    () =>
      Array.from({ length: Number(days) }, (_, i) => {
        const d = new Date(today + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() - i);
        return d.toISOString().slice(0, 10);
      }),
    [days, today],
  );
  const loggedDays = summaryDays.map((day) => ({
    day,
    total: totalsByDay.get(day) ?? 0,
  }));
  const barsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = barsRef.current;
    if (!bars || tab !== "history") return;
    const target = bars.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!target) {
      bars.scrollLeft = bars.scrollWidth;
      return;
    }
    const adjust = target.getBoundingClientRect().left - bars.getBoundingClientRect().left;
    if (adjust < 0 || adjust + target.offsetWidth > bars.clientWidth)
      bars.scrollLeft += adjust + (target.offsetWidth - bars.clientWidth) / 2;
  }, [tab, days, today, selectedDate]);
  const historyScale = Math.max(1, p.dailyMax ?? 0, ...loggedDays.map((d) => d.total));
  const weekSummary = useMemo(() => {
    const dayAtOffset = (offset: number) => {
      const d = new Date(today + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() - offset);
      return d.toISOString().slice(0, 10);
    };
    const amountForDay = (day: string) => totalsByDay.get(day) ?? 0;
    const current = Array.from({ length: 7 }, (_, i) => amountForDay(dayAtOffset(i))),
      previous = Array.from({ length: 7 }, (_, i) => amountForDay(dayAtOffset(i + 7))),
      total = current.reduce((sum, value) => sum + value, 0),
      previousTotal = previous.reduce((sum, value) => sum + value, 0);
    let streak = 0;
    while (totalsByDay.has(dayAtOffset(streak))) streak += 1;
    return {
      total,
      previousTotal,
      hadPrevious: previous.some((_, i) => totalsByDay.has(dayAtOffset(i + 7))),
      average: total / 7,
      previousAverage: previousTotal / 7,
      daysLogged: current.filter((_, i) => totalsByDay.has(dayAtOffset(i))).length,
      streak,
      highest: Math.max(...current),
    };
  }, [totalsByDay, today]);
  const quickOptions = [
    ...uniqueFavorites.map((r) => ({ key: r.id, item: r.data as Favorite })),
    ...presets
      .filter(
        (item) =>
          item.id !== "custom" &&
          !uniqueFavorites.some((r) => favoriteKey(r.data as Favorite) === favoriteKey(item)),
      )
      .map((item) => ({ key: item.id, item })),
  ].slice(0, 5);
  const timeField = (value: Caffeine, set: (v: Caffeine) => void, planning: boolean) => (
    <Field
      label={planning ? "Drink time" : "Consumed date & time"}
      type="datetime-local"
      required
      min={planning ? localInput(now) : undefined}
      max={planning ? localInput(now + 24 * HOUR - 60000) : localInput(Date.now())}
      value={Number.isFinite(Date.parse(value.at)) ? localInput(Date.parse(value.at)) : ""}
      onChange={(e) =>
        set({
          ...value,
          at:
            e.target.value && Number.isFinite(Date.parse(e.target.value))
              ? new Date(e.target.value).toISOString()
              : "",
        })
      }
      hint={
        planning && timezoneNow === p.timezone
          ? undefined
          : "Device time zone · " + timezoneNow + "."
      }
    />
  );
  const adjustPlan = (change: number) =>
    setScenario({
      ...scenario,
      quantity: Math.min(100, Math.max(0.5, (scenario.quantity || 0) + change)),
    });
  const drinkFields = (value: Caffeine, set: (v: Caffeine) => void, planning = false) => (
    <>
      <div className="form-grid drink-details">
        <DrinkName value={value} set={set} drinks={drinks} />
        <Choice
          label="Drink type"
          value={value.category ?? "Other"}
          onChange={(category) =>
            set({
              ...value,
              category: category as DrinkCategory,
              preset: undefined,
            })
          }
          options={[
            { value: "Coffee", label: "Coffee" },
            { value: "Tea", label: "Tea" },
            { value: "Energy drink", label: "Energy drink" },
            { value: "Soda", label: "Soda" },
            { value: "Other", label: "Other" },
          ]}
        />
        <ServingSize value={value} set={set} drinks={drinks} />
        <Field
          label="mg per serving"
          type="number"
          required
          min="0"
          max="10000"
          step="any"
          value={Number.isNaN(value.perServing) ? "" : value.perServing}
          onChange={(e) =>
            set({
              ...value,
              preset: undefined,
              perServing: e.target.value === "" ? NaN : Number(e.target.value),
            })
          }
        />
        <Field
          label="Servings"
          type="number"
          required
          min=".01"
          max="100"
          step="any"
          value={Number.isNaN(value.quantity) ? "" : value.quantity}
          onChange={(e) =>
            set({
              ...value,
              quantity: e.target.value === "" ? NaN : Number(e.target.value),
            })
          }
        />
      </div>
      {timeField(value, set, planning)}
      <ServingHint value={value} drinks={drinks} />
    </>
  );
  return (
    <div className="app-shell">
      <a href="#journal-main" className="skip">
        Skip to content
      </a>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(String(v));
          window.scrollTo({ top: 0, behavior: "instant" });
        }}
      >
        <header className="topbar">
          <div className="bar-inner">
            <Wordmark />
            <TabsList className="bottom-nav" aria-label="Main navigation">
              {[
                { value: "today", label: "Today", Icon: Activity },
                { value: "planner", label: "Planner", Icon: CalendarRange },
                { value: "history", label: "History", Icon: ChartNoAxesColumn },
                { value: "settings", label: "Settings", Icon: Settings },
              ].map(({ value, label, Icon }) => (
                <TabsTrigger key={value} value={value}>
                  <Icon size={20} />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            <div className="header-actions">
              <ThemeSwitch manager={themes} />
              <span className="status" role="status" data-sample={t.demo || undefined}>
                <span
                  className={
                    "status-dot " +
                    (t.error || t.conflict
                      ? "issue-dot"
                      : t.demo || t.status !== "All changes saved"
                        ? "sample-dot"
                        : "")
                  }
                />
                {t.status}
              </span>
              {t.demo && (
                <button className="exit-preview" onClick={requestLogout}>
                  Exit preview
                </button>
              )}
              <Button
                variant="ghost"
                className="account-button"
                aria-label={t.user ? "Account" : "Sign in to your account"}
                onClick={() => {
                  setFormError("");
                  setModal("account");
                }}
              >
                {t.user ? (
                  <span className="avatar">{t.user.email?.slice(0, 1).toUpperCase()}</span>
                ) : (
                  <>
                    <span>Sign in</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </header>
        <main className="workspace" id="journal-main" tabIndex={-1}>
          {!enabled && tab !== "today" && tab !== "settings" && (
            <div className="notice guest-notice">
              Sign in to keep your journal or explore the sample.
              <Button variant="outline" onClick={t.startDemo}>
                Try sample <ArrowRight />
              </Button>
            </div>
          )}
          {t.loginNotice && (
            <div role="alert" className="notice error">
              {t.loginNotice}
              <Button
                onClick={() => {
                  t.dismissLoginNotice();
                  setModal("account");
                }}
              >
                Try again
              </Button>
            </div>
          )}
          {t.error && (
            <div className="notice error" role="alert">
              {t.error}
              {t.user && t.status === "Sign-in needed" ? (
                <Button variant="outline" disabled={busy} onClick={() => void run(t.login)}>
                  Sign in again
                </Button>
              ) : t.user ? (
                <Button
                  variant="outline"
                  disabled={t.status === "Syncing"}
                  onClick={() => void t.sync(true)}
                >
                  Retry sync
                </Button>
              ) : (
                <Button variant="outline" onClick={() => location.reload()}>
                  Reload
                </Button>
              )}
            </div>
          )}
          {update && (
            <div className="notice">
              An app update is ready.
              <Button
                variant="outline"
                onClick={() => {
                  update.postMessage("ACTIVATE_UPDATE");
                  navigator.serviceWorker.addEventListener(
                    "controllerchange",
                    () => location.reload(),
                    { once: true },
                  );
                }}
              >
                Update app
              </Button>
            </div>
          )}
          {enabled && timezoneNow !== p.timezone && (
            <div className="notice">
              Your device is in {timezoneNow}. Your journal uses {p.timezone}.
              <Button
                variant="outline"
                onClick={() => void run(() => saveProfile({ ...p, timezone: timezoneNow }))}
              >
                Use device time zone
              </Button>
            </div>
          )}
          <TabsContent value="today">
            {!enabled ? (
              <Welcome
                configured={t.configured}
                busy={busy}
                login={() => void run(t.login)}
                preview={t.startDemo}
              />
            ) : (
              <>
                <div className="page-heading today-heading">
                  <div>
                    <h1>Today</h1>
                    <span>
                      {new Intl.DateTimeFormat("en-US", {
                        timeZone: p.timezone,
                        weekday: "long",
                        month: "short",
                        day: "numeric",
                      }).format(now)}
                    </span>
                  </div>
                  <Button className="primary desktop-log" onClick={() => openDrink()}>
                    <Plus />
                    Log drink
                  </Button>
                </div>
                <section className="card overview">
                  <div className="plot">
                    <div className="stat-label">
                      Active caffeine{" "}
                      <button
                        aria-label="How estimates work"
                        className="hint-button"
                        onClick={showModel}
                      >
                        <Info size={16} />
                      </button>
                    </div>
                    <div className="big-number" data-large={current >= 999.5 || undefined}>
                      {Math.round(current)} <small>mg</small>
                      {weightKg && (
                        <span className="small">{(current / weightKg).toFixed(2)} mg/kg</span>
                      )}
                    </div>
                    <Curve entries={entries} profile={p} now={now} />
                  </div>
                  <div className="facts">
                    <section className="intake-card">
                      <div className="stat-label">
                        <Coffee size={18} />
                        Daily intake
                      </div>
                      <h2>
                        {Math.round(total)} <small>mg</small>
                      </h2>
                      {p.dailyMax !== null ? (
                        <>
                          {p.dailyMax > 0 && (
                            <Progress
                              className="intake-progress"
                              value={Math.min(100, (total / p.dailyMax) * 100)}
                              aria-label="Daily caffeine maximum used"
                            />
                          )}
                          <p className={total > p.dailyMax ? "warning" : ""}>
                            {total > p.dailyMax
                              ? Math.round(total - p.dailyMax) +
                                " mg over " +
                                p.dailyMax +
                                " mg limit"
                              : "of " + p.dailyMax + " mg limit"}
                          </p>
                        </>
                      ) : (
                        <button className="text-button" onClick={openProfile}>
                          Set daily limit <ArrowUpRight size={14} />
                        </button>
                      )}
                    </section>
                    <section className="sleep-card">
                      <div className="stat-label">
                        <Moon size={18} />
                        At bedtime
                      </div>
                      <h2>
                        {Math.round(atBed)} <small>mg</small>
                      </h2>
                      <p>{formatTime(bed, p.timezone)} estimate</p>
                      {p.bedtimeMax === null ? (
                        <button className="text-button" onClick={openProfile}>
                          Set bedtime limit <ArrowUpRight size={14} />
                        </button>
                      ) : p.bedtimeMax === 0 ? (
                        <p>Target · 0 mg</p>
                      ) : (
                        <details className="bed-info">
                          <summary className={atBed > p.bedtimeMax ? "warning" : "good"}>
                            {atBed > p.bedtimeMax ? "Above" : "Within"} {p.bedtimeMax} mg limit
                          </summary>
                          <span className="small">
                            {below === null
                              ? "Below limit beyond 72 hours"
                              : below <= now
                                ? "Below limit now"
                                : "Below limit " +
                                  new Intl.DateTimeFormat("en-US", {
                                    timeZone: p.timezone,
                                    weekday: "short",
                                  }).format(below) +
                                  " at " +
                                  formatTime(below, p.timezone)}
                          </span>
                        </details>
                      )}
                    </section>
                  </div>
                </section>
                <section className="journal-card">
                  <div className="row">
                    <h2>Drink log</h2>
                    <button
                      className="text-button"
                      onClick={() => {
                        setSelectedDate("");
                        setTab("history");
                        window.scrollTo(0, 0);
                      }}
                    >
                      History <ChevronRight size={15} />
                    </button>
                  </div>
                  {journal(today)}
                </section>
                <section className="quick-log">
                  <h2>Quick log</h2>

                  <div className="quick-list">
                    {quickOptions.map(({ key, item }) => (
                      <button type="button" key={key} onClick={() => openDrink(undefined, item)}>
                        <DrinkIcon drink={item} />
                        <span>
                          {item.name}
                          <small>{item.serving}</small>
                        </span>
                        <strong>{item.perServing} mg</strong>
                        <ChevronRight size={16} />
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}
          </TabsContent>
          <TabsContent value="planner">
            <div className="page-heading">
              <h1>Planner</h1>
            </div>
            <div className="planner-grid">
              <section className="plan-fields" data-choosing={choosePlan || undefined}>
                {!choosePlan && (
                  <button type="button" className="plan-choice" onClick={() => setChoosePlan(true)}>
                    <DrinkIcon drink={scenario} />
                    <span>
                      {scenario.name || "Custom drink"}
                      <small>
                        {Number.isFinite(scenario.perServing) ? scenario.perServing : "—"} mg ·{" "}
                        {scenario.serving}
                      </small>
                    </span>
                    <ChevronsUpDown size={18} />
                  </button>
                )}
                {choosePlan && (
                  <>
                    <div className="row">
                      <h2>Choose a drink</h2>
                      {scenario.name && (
                        <button className="text-button" onClick={() => setChoosePlan(false)}>
                          Cancel
                        </button>
                      )}
                    </div>
                    <div className="quick-preset-row" role="group" aria-label="Preset drinks">
                      {presets
                        .filter((preset) => preset.id !== "custom")
                        .map((preset) => (
                          <button
                            type="button"
                            key={preset.id}
                            aria-pressed={scenario.preset === preset.id}
                            onClick={() => {
                              setChoosePlan(false);
                              setEditPlan(false);
                              setScenario({
                                ...fromFavorite(preset),
                                quantity: 1,
                                at: scenario.at,
                                preset: preset.id,
                              });
                            }}
                          >
                            <DrinkIcon drink={preset} />
                            {preset.name}
                          </button>
                        ))}
                    </div>
                    <button
                      className="text-button"
                      onClick={() => {
                        setScenario({ ...newDrink(), at: scenario.at });
                        setChoosePlan(false);
                        setEditPlan(true);
                      }}
                    >
                      <Plus size={16} />
                      Custom drink
                    </button>
                  </>
                )}
                {!choosePlan && (
                  <>
                    {editPlan ? (
                      <div className="form-stack">{drinkFields(scenario, setScenario, true)}</div>
                    ) : (
                      <>
                        <div className="row plan-quantity">
                          <label htmlFor="plan-servings">Servings</label>
                          <div className="step">
                            <button
                              aria-label="Decrease servings"
                              onClick={() => adjustPlan(-0.5)}
                              disabled={scenario.quantity <= 0.5}
                            >
                              <Minus size={17} />
                            </button>
                            <input
                              id="plan-servings"
                              type="number"
                              value={Number.isFinite(scenario.quantity) ? scenario.quantity : ""}
                              min=".01"
                              max="100"
                              step="any"
                              onChange={(e) =>
                                setScenario({
                                  ...scenario,
                                  quantity: e.currentTarget.valueAsNumber,
                                })
                              }
                            />
                            <button
                              aria-label="Increase servings"
                              onClick={() => adjustPlan(0.5)}
                              disabled={scenario.quantity >= 100}
                            >
                              <Plus size={17} />
                            </button>
                          </div>
                        </div>
                        {timeField(scenario, setScenario, true)}
                      </>
                    )}
                    <div className="row plan-total">
                      <button className="text-button" onClick={() => setEditPlan(!editPlan)}>
                        {editPlan ? "Done" : "Edit details"}
                      </button>
                      <strong>
                        {validScenario
                          ? Math.round(scenario.perServing * scenario.quantity) + " mg total"
                          : "Check drink details"}
                      </strong>
                    </div>
                  </>
                )}
                {outsideWindow && (
                  <p role="alert" className="error">
                    Choose a time within the next 24 hours to see a forecast.
                  </p>
                )}
                <Button
                  variant="outline"
                  className="full-width"
                  disabled={!validScenario || choosePlan}
                  onClick={() => {
                    if (!requireAccess()) return;
                    setConfirm({
                      title: "Log this drink as consumed?",
                      label: "Log drink",
                      description:
                        Date.parse(scenario.at) > Date.now()
                          ? "This drink is planned for the future. Confirming records it as consumed now."
                          : "This will add the drink to your journal at the selected time.",
                      action: async () => {
                        await t.change("caffeine", {
                          ...scenario,
                          at:
                            Date.parse(scenario.at) > Date.now()
                              ? new Date().toISOString()
                              : scenario.at,
                        });
                        setScenario({
                          ...newDrink(),
                          at: new Date(Date.now() + HOUR).toISOString(),
                        });
                        setChoosePlan(true);
                        setEditPlan(false);
                        setMessage("Planned drink added to your journal.");
                      },
                    });
                  }}
                >
                  <Plus />I drank this
                </Button>
              </section>
              <div>
                <section className="card chart-card planner-chart">
                  <h2 className="stat-label">At bedtime · {formatTime(bed, p.timezone)}</h2>
                  <div className="comparison" aria-live="polite">
                    {Math.round(atBed)} mg{" "}
                    {validScenario && (
                      <>
                        <ArrowRight size={18} />
                        <span>{Math.round(plannedBed)} mg</span>
                      </>
                    )}
                  </div>
                  {validScenario && p.bedtimeMax !== null && (
                    <span className={plannedBed > p.bedtimeMax ? "warning" : "good"}>
                      {plannedBed > p.bedtimeMax ? "Above" : "Within"} {p.bedtimeMax} mg limit
                    </span>
                  )}
                  <Curve
                    planning
                    entries={entries}
                    profile={p}
                    now={now}
                    scenario={validScenario ? scenario : undefined}
                  />
                </section>
                {validScenario ? (
                  <div className="planner-metrics">
                    <section className="card">
                      <span className="eyebrow">Peak · next 24 hours</span>
                      <h2>{formatTime(forecast.peak, p.timezone)}</h2>
                      <p>{Math.round(forecast.value)} mg with this drink</p>
                    </section>
                    <section className="card">
                      <span className="eyebrow">Daily total</span>
                      <h2>{Math.round(scenarioTotal)} mg</h2>
                      <p>
                        {p.dailyMax === null
                          ? "Daily maximum not set"
                          : scenarioTotal > p.dailyMax
                            ? "Exceeds your " + p.dailyMax + " mg maximum"
                            : "Within your " + p.dailyMax + " mg maximum"}
                      </p>
                    </section>
                    <section className="card">
                      <span className="eyebrow">In preferred range</span>
                      <h2>
                        {p.activeMin === null || p.activeMax === null
                          ? "Not set"
                          : (forecast.overlap / 60).toFixed(1) + " h"}
                      </h2>
                      <p>Over the next 24 hours</p>
                    </section>
                  </div>
                ) : (
                  <p className="small">Choose a drink to compare estimates.</p>
                )}
              </div>
            </div>
            <p className="model-note">
              Food, sleep, medications, and individual biology can change how caffeine affects you.
              This planner does not recommend a dose.
            </p>
          </TabsContent>
          <TabsContent value="history">
            <div className="page-heading">
              <div>
                <h1>History</h1>
              </div>
              <div className="period" role="group" aria-label="Summary period">
                {["7", "30"].map((n) => (
                  <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
                    {n} days
                  </button>
                ))}
              </div>
            </div>
            <section className="card history-bars">
              <div className="dashboard-grid history-stats">
                <section className="card">
                  <span className="eyebrow">Daily average</span>
                  <h2>
                    {Math.round(loggedDays.reduce((s, d) => s + d.total, 0) / Number(days))}{" "}
                    <small>mg</small>
                  </h2>
                </section>
                <section className="card">
                  <span className="eyebrow">Days over limit</span>
                  <h2>
                    {p.dailyMax === null
                      ? "—"
                      : loggedDays.filter((d) => d.total > p.dailyMax!).length}{" "}
                    <small>/ {days}</small>
                  </h2>
                  <p>
                    {p.dailyMax === null
                      ? "Set a daily maximum in Settings"
                      : "Limit · " + p.dailyMax + " mg"}
                  </p>
                </section>
              </div>
              <div ref={barsRef} className={days === "30" ? "bar-list long-period" : "bar-list"}>
                {[...loggedDays].reverse().map((d) => (
                  <button
                    key={d.day}
                    aria-label={
                      d.day +
                      ": " +
                      Math.round(d.total) +
                      " milligrams" +
                      (p.dailyMax !== null && d.total > p.dailyMax
                        ? "; exceeds maximum limit"
                        : "") +
                      "; view journal"
                    }
                    className={p.dailyMax !== null && d.total > p.dailyMax ? "over-limit" : ""}
                    aria-pressed={(selectedDate || today) === d.day}
                    onClick={() => {
                      setSelectedDate(d.day);
                      document.getElementById("history-day")?.focus();
                    }}
                  >
                    <span className="bar-value">{d.total ? Math.round(d.total) : "–"}</span>
                    <span className="bar-track">
                      <span
                        style={{
                          height: (d.total / historyScale) * 100 + "%",
                        }}
                      />
                    </span>
                    {p.dailyMax !== null && d.total > p.dailyMax && (
                      <span className="bar-over">Over</span>
                    )}
                    <span className="bar-label">
                      {days === "7"
                        ? new Intl.DateTimeFormat("en-US", {
                            weekday: "short",
                            timeZone: "UTC",
                          }).format(new Date(d.day + "T12:00:00Z"))
                        : d.day.slice(8)}
                    </span>
                  </button>
                ))}
              </div>
              <p className="small">{days === "30" && "Scroll across the chart for more days. "}</p>
              <details className="chart-details">
                <summary>Daily totals · {p.timezone}</summary>
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Consumed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loggedDays.map((d) => (
                      <tr key={d.day}>
                        <td>{d.day}</td>
                        <td>{Math.round(d.total)} mg</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </section>
            <div className="lower-grid">
              <section className="card">
                <div className="row journal-heading" id="history-day" tabIndex={-1}>
                  <h2>Daily journal</h2>
                  <Field
                    label="Journal date"
                    type="date"
                    value={selectedDate || today}
                    onChange={(e) => setSelectedDate(e.target.value)}
                  />
                </div>
                {journal(selectedDate || today)}
              </section>
            </div>
            <section className="weekly-summary">
              <div className="row">
                <div>
                  <h2>Last 7 days</h2>
                </div>
                <span className="streak-badge">
                  <Activity size={15} /> Current streak: {weekSummary.streak} day
                  {weekSummary.streak === 1 ? "" : "s"}
                </span>
              </div>
              <div className="weekly-grid">
                <div>
                  <span className="small">Total caffeine</span>
                  <strong>{Math.round(weekSummary.total)} mg</strong>
                </div>
                <div>
                  <span className="small">Daily average</span>
                  <strong>{Math.round(weekSummary.average)} mg</strong>
                </div>
                <div>
                  <span className="small">Days logged</span>
                  <strong>{weekSummary.daysLogged} of 7</strong>
                </div>
              </div>
              <p className="small weekly-change">
                {!weekSummary.hadPrevious
                  ? "No earlier week to compare yet."
                  : weekSummary.total === weekSummary.previousTotal
                    ? "The same as the previous 7 days."
                    : weekSummary.total > weekSummary.previousTotal
                      ? `${Math.round(weekSummary.total - weekSummary.previousTotal)} mg more than the previous 7 days.`
                      : `${Math.round(weekSummary.previousTotal - weekSummary.total)} mg less than the previous 7 days.`}
              </p>
            </section>
          </TabsContent>
          <TabsContent value="settings">
            <div className="page-heading">
              <div>
                <h1>Settings</h1>
              </div>
            </div>
            <Appearance manager={themes} />
            <div className="settings-grid">
              <section className="card">
                {waitingForProfile ? (
                  <p role="status">
                    Waiting for your saved preferences. Connect and sync before setting up your
                    profile.
                  </p>
                ) : enabled ? (
                  <ProfileForm profile={p} revision={profileRevision} onSave={saveProfile} />
                ) : (
                  <div className="empty-state">
                    <SlidersHorizontal />
                    <h2>Set up your profile</h2>
                    <p>Sign in to save your preferences, or explore them in the sample preview.</p>
                    <Button onClick={() => setModal("account")}>Account & sign-in</Button>
                    <Button variant="outline" onClick={t.startDemo}>
                      Try sample
                    </Button>
                  </div>
                )}
              </section>
              <aside className="settings-aside">
                <section className="card">
                  <h2>Account</h2>
                  <p className="section-description">
                    {t.user?.email ?? (t.demo ? "Temporary sample preview" : "Google sign-in")}
                  </p>
                  {!t.configured && (
                    <p className="setup-note">
                      Account sync is not connected yet. The app needs its Supabase project and
                      Google OAuth provider configured before personal accounts can be used.
                    </p>
                  )}
                  <div className="form-stack">
                    {t.user ? (
                      <>
                        <Button
                          variant="outline"
                          disabled={t.status === "Syncing"}
                          onClick={() => void t.sync(true)}
                        >
                          <RefreshCw />
                          {t.error || rejectedCount ? "Retry sync" : "Sync now"} · {unsyncedCount}{" "}
                          pending
                        </Button>
                        <Button variant="outline" onClick={requestLogout}>
                          <LogOut />
                          Sign out
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="outline"
                        onClick={() => void run(t.login)}
                        disabled={!t.configured || busy}
                      >
                        Continue with Google
                      </Button>
                    )}
                  </div>
                </section>
                <section className="card">
                  <h2>Install the app</h2>
                  <p className="section-description">Open this app from your iPhone Home Screen.</p>
                  <p className="small offline-state">
                    {offlineReady
                      ? "Offline access ready"
                      : "Offline access hasn’t been confirmed yet."}
                  </p>
                  <Button variant="outline" onClick={() => setModal("install")}>
                    <Plus />
                    Install on iPhone
                  </Button>
                </section>
                <section className="card">
                  <h2>Your data</h2>
                  <p className="section-description">
                    Back up your journal or move a previous backup into this account.
                  </p>
                  <div className="form-stack">
                    <Button variant="outline" disabled={!enabled} onClick={downloadBackup}>
                      <Download />
                      Export full backup
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!enabled}
                      onClick={() =>
                        download("caffeine-logs.csv", exportCSV(t.state, "caffeine"), "text/csv")
                      }
                    >
                      <Download />
                      Export caffeine CSV
                    </Button>

                    {!!t.state.rejected?.length && (
                      <>
                        <p role="alert">
                          {rejectedCount === 1 ? "1 change is" : `${rejectedCount} changes are`}{" "}
                          saved only on this device. Retry sync, edit the entry or export a recovery
                          file.
                        </p>
                        <ul>
                          {t.state.rejected.map(({ record: r }) => (
                            <li key={r.id}>
                              {r.kind} · {"name" in r.data ? r.data.name : r.id}
                            </li>
                          ))}
                        </ul>
                        <Button
                          variant="outline"
                          onClick={() =>
                            download(
                              "caflife-recovery.json",
                              JSON.stringify(t.state.rejected, null, 2),
                            )
                          }
                        >
                          Export recovery file
                        </Button>
                      </>
                    )}
                    <label className={"file-button " + (!enabled ? "disabled" : "")}>
                      <Upload size={16} />
                      Import JSON backup
                      <input
                        type="file"
                        accept=".json,application/json"
                        disabled={!enabled}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          try {
                            if (file.size > 10_000_000)
                              throw new Error("Choose a backup smaller than 10 MB.");
                            const imported = parseBackup(await file.text());
                            setConfirm({
                              title: "Import this backup?",
                              label: "Import backup",
                              description:
                                "Merge " +
                                imported.length +
                                " records into your journal. Matching IDs are replaced and imported preferences replace your current preferences. Export a backup first if needed.",
                              action: async () => {
                                await t.importRows(imported);
                                setMessage(
                                  t.demo
                                    ? "Backup loaded for this preview."
                                    : `${imported.length} entries imported locally. Check sync status for progress.`,
                                );
                              },
                            });
                          } catch (e) {
                            setMessage((e as Error).message);
                          }
                        }}
                      />
                    </label>
                    {t.user && (
                      <Button
                        variant="destructive"
                        onClick={() =>
                          setConfirm({
                            title: "Permanently delete your account?",
                            label: "Delete my account",
                            danger: true,
                            description:
                              "This removes your profile, journal, saved drinks, and Google-linked app account. It cannot be undone. Your Google account itself is unaffected.",
                            action: async () => {
                              await t.removeAccount();
                              setMessage("Account deleted.");
                            },
                          })
                        }
                      >
                        <Trash2 />
                        Delete my account
                      </Button>
                    )}
                  </div>
                </section>
                <section className="card">
                  <h2>Saved drinks</h2>
                  {uniqueFavorites.length ? (
                    uniqueFavorites.map((r) => {
                      const f = r.data as Favorite;
                      return (
                        <div className="favorite-row" key={r.id}>
                          <div>
                            <strong>{f.name}</strong>
                            <p className="small">
                              {f.category ? f.category + " · " : ""}
                              {f.perServing} mg · {f.serving}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            aria-label={"Remove saved drink " + f.name}
                            onClick={() =>
                              setConfirm({
                                title: "Remove saved drink?",
                                label: "Remove drink",
                                danger: true,
                                description:
                                  f.name +
                                  " will leave your saved drinks. Your logged servings stay in the journal.",
                                action: () => removeFavorite(r),
                              })
                            }
                          >
                            <Trash2 size={16} />
                          </Button>
                        </div>
                      );
                    })
                  ) : (
                    <p className="section-description">
                      Save a drink from the caffeine logger to see it here.
                    </p>
                  )}
                </section>
                <section tabIndex={-1} className="card model-explainer">
                  <h2>How estimates work</h2>
                  <p>
                    We add each drink’s estimated absorption and gradual clearance. The starting
                    half-life is five hours. Absorption uses a fixed rate of 4 per hour. Each
                    drink’s estimated peak is scaled to its labeled dose. Peak times are calculated
                    from your logs.
                  </p>
                  <p>
                    Age and height do not change this model. Weight is used only to display mg/kg.
                    Food, medications, pregnancy, smoking, and individual biology can change actual
                    caffeine kinetics.
                  </p>

                  <a
                    href="https://www.ncbi.nlm.nih.gov/books/NBK223808/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Read the caffeine pharmacology source ↗
                  </a>
                </section>
              </aside>
            </div>
          </TabsContent>
          <footer className="page-footer">
            <span>CafLife · Caffeine levels are estimates.</span>
            <button onClick={showModel}>About estimates</button>
          </footer>
        </main>
      </Tabs>
      <Dialog
        open={modal !== null}
        onOpenChange={(open) => {
          if (!open) setModal(null);
        }}
      >
        <DialogContent
          style={popupStyle}
          className={"app-dialog " + (modal === "profile" ? "wide-dialog" : "")}
        >
          <DialogTitle>
            {modal === "caffeine"
              ? editing
                ? "Edit caffeine entry"
                : "Log caffeine"
              : modal === "profile"
                ? "Set preferences"
                : modal === "install"
                  ? "Install CafLife"
                  : "Account"}
          </DialogTitle>
          <DialogDescription>
            {modal === "caffeine"
              ? editing
                ? "Update the drink details below."
                : "Choose a drink or enter your own."
              : modal === "profile"
                ? "Set up your routine. Personal measurements and targets are optional."
                : modal === "install"
                  ? "Install CafLife on your iPhone."
                  : t.user
                    ? "Manage your journal on this device."
                    : "Sign in with Google to save and sync your own data."}
          </DialogDescription>
          {modal === "caffeine" && (
            <form
              className="form-stack drink-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(saveDrink);
              }}
            >
              {!editing && (
                <>
                  {uniqueFavorites.length > 0 && (
                    <div>
                      <p className="eyebrow">SAVED</p>
                      <div className="quick-preset-row">
                        {uniqueFavorites.map((r) => (
                          <button
                            type="button"
                            key={r.id}
                            aria-label={`Use saved ${
                              (r.data as Favorite).category ?? "drink"
                            }: ${(r.data as Favorite).name}`}
                            onClick={() =>
                              setDrink({
                                ...drink,
                                ...fromFavorite(r.data as Favorite),
                                preset: "favorite",
                              })
                            }
                          >
                            <DrinkIcon drink={r.data as Favorite} />
                            {(r.data as Favorite).name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
              {!editing && (
                <div className="quick-preset-row" role="group" aria-label="Drink presets">
                  {presets
                    .filter((x) => x.id !== "custom")
                    .map((x) => (
                      <button
                        type="button"
                        key={x.id}
                        aria-pressed={drink.preset === x.id}
                        onClick={() =>
                          setDrink({
                            ...drink,
                            ...fromFavorite(x),
                            preset: x.id,
                          })
                        }
                      >
                        <DrinkIcon drink={x} />
                        {x.name}
                      </button>
                    ))}
                </div>
              )}
              {drinkFields(drink, setDrink)}
              <div className="scenario-dose">
                <span>Total caffeine</span>
                <strong>
                  {Number.isFinite(drink.perServing * drink.quantity)
                    ? Math.round(drink.perServing * drink.quantity)
                    : "—"}{" "}
                  mg
                </strong>
              </div>
              {formError && (
                <p className="error" role="alert">
                  {formError}
                </p>
              )}
              {!editing && (
                <label className="save-also">
                  <input
                    type="checkbox"
                    checked={saveAlso}
                    onChange={(e) => setSaveAlso(e.target.checked)}
                  />{" "}
                  Also save this drink for next time
                </label>
              )}
              <Button type="submit" disabled={busy} className="primary full-width">
                <Check />
                {busy
                  ? "Saving…"
                  : editing
                    ? "Save changes"
                    : saveAlso
                      ? "Log and save"
                      : "Log only"}
              </Button>
            </form>
          )}

          {modal === "profile" && (
            <ProfileForm
              profile={p}
              revision={profileRevision}
              onSave={saveProfile}
              onDone={() => setModal(null)}
            />
          )}
          {modal === "install" && (
            <div className="install-steps">
              <p>
                <strong>1</strong> Open this app’s HTTPS link in Safari.
              </p>
              <p>
                <strong>2</strong> Tap Share, then Add to Home Screen. In newer Safari versions,
                Share may be in the More menu.
              </p>
              <p>
                <strong>3</strong> Keep “Open as Web App” enabled if shown, then tap Add.
              </p>
              <div className="notice">
                Open CafLife online and wait for offline access to be ready. Changes sync when you
                reconnect.
              </div>
            </div>
          )}
          {modal === "account" && (
            <div className="form-stack">
              {t.user ? (
                <>
                  <p>{t.user.email}</p>
                  <p className="small">
                    {unsyncedCount} pending {unsyncedCount === 1 ? "change" : "changes"} on this
                    device.
                    {!!t.state.rejected?.length && " Review unsynced changes in Settings."}
                  </p>
                  <Button
                    variant="outline"
                    disabled={busy || t.status === "Syncing"}
                    onClick={() =>
                      void run(async () => {
                        const ok = await t.sync(true);
                        setMessage(
                          ok ? "All changes saved." : "Check the sync status before signing out.",
                        );
                        setModal(null);
                      })
                    }
                  >
                    <RefreshCw />
                    Sync now
                  </Button>
                  <Button variant="outline" onClick={requestLogout}>
                    <LogOut />
                    Sign out
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    className="primary"
                    disabled={!t.configured || busy}
                    onClick={() => void run(t.login)}
                  >
                    Continue with Google
                  </Button>
                  {!t.configured && (
                    <p className="setup-note">
                      Google sign-in is awaiting Supabase and Google OAuth setup. Personal account
                      saving is unavailable until that connection is configured.
                    </p>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      t.startDemo();
                      setModal(null);
                    }}
                  >
                    Explore sample preview
                  </Button>
                  <p className="small">
                    Sample data is temporary and never becomes part of your caffeine history.
                  </p>
                </>
              )}
              {formError && (
                <p role="alert" className="error">
                  {formError}
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!confirm}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
      >
        <AlertDialogContent style={popupStyle}>
          <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
          <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className={confirm?.danger ? "danger-action" : ""}
              onClick={() =>
                void run(async () => {
                  await confirm?.action();
                  setConfirm(null);
                })
              }
            >
              {busy ? "Working…" : confirm?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={!!t.conflict}>
        <DialogContent style={popupStyle} className="app-dialog" showCloseButton={false}>
          <DialogTitle>One entry, two versions.</DialogTitle>
          <DialogDescription>
            This record changed on another device. Compare the versions before choosing.
          </DialogDescription>
          <div className="conflict-versions">
            <div>
              <h3>This device</h3>
              <pre>
                {t.conflict?.latest.deleted
                  ? "Deleted"
                  : JSON.stringify(t.conflict?.latest.data, null, 2)}
              </pre>
            </div>
            <div>
              <h3>Synced version</h3>
              <pre>
                {t.conflict?.remote?.deleted
                  ? "Deleted"
                  : (JSON.stringify(t.conflict?.remote?.data, null, 2) ?? "No saved record")}
              </pre>
            </div>
          </div>
          <Button disabled={busy} onClick={() => void run(() => t.resolve(true))}>
            Keep this device’s version
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void run(() => t.resolve(false))}
          >
            Use synced version
          </Button>
        </DialogContent>
      </Dialog>
      {message && (
        <div className="toast" role="status">
          <span>{message}</span>
          {undo && message === "Entry removed." && (
            <button
              onClick={() =>
                void run(async () => {
                  await t.change(undo.kind, undo.data, undo.id);
                  setUndo(null);
                  setMessage("Entry restored.");
                })
              }
            >
              Undo
            </button>
          )}
          <button
            aria-label="Dismiss notification"
            onClick={() => {
              setMessage("");
              setUndo(null);
            }}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
