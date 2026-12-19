"use client";
import { useState, useEffect, useRef, type CSSProperties } from "react";
import {
  Check,
  CheckCircle2,
  Download,
  Upload,
  Pencil,
  Plus,
  Trash2,
  Moon,
  Sun,
} from "lucide-react";
import {
  builtins,
  decode,
  hex,
  keys,
  labels,
  palette,
  themeStyle,
  available,
  downloadTheme,
  readFile,
  loadThemes,
  type ColorKey,
  type Library,
  type Theme,
} from "@/lib/themes";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog";

export function useThemes(owner: string, preference: "dark" | "light" | "system") {
  const storageKey = "caflife.palette.v1." + owner;
  const [library, setLibrary] = useState<Library>({ custom: [], active: null });
  const [system, setSystem] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme:dark)");
    function update() {
      setSystem(media.matches);
    }
    update();
    media.addEventListener("change", update);
    try {
      setLibrary(loadThemes(localStorage.getItem(storageKey)));
    } catch {
      setFailed(true);
    }
    return () => media.removeEventListener("change", update);
  }, [storageKey]);
  const list = builtins.concat(library.custom);
  const fallback = builtins[preference === "dark" || (preference === "system" && system) ? 1 : 0];
  const active = list.find((t) => t.name === library.active) ?? fallback;
  useEffect(() => {
    const root = document.documentElement,
      style = themeStyle(active);
    const meta = document.querySelector('meta[name="theme-color"]'),
      original = meta?.getAttribute("content");
    root.classList.toggle("dark", active.mode === "dark");
    root.style.colorScheme = active.mode;
    for (const [key, value] of Object.entries(style)) root.style.setProperty(key, value);
    meta?.setAttribute("content", active.colors.background);
    return () => {
      for (const key of Object.keys(style)) root.style.removeProperty(key);
      root.classList.remove("dark");
      root.style.removeProperty("color-scheme");
      if (original) meta?.setAttribute("content", original);
    };
  }, [active]);
  function update(next: Library) {
    setLibrary(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  return {
    list,
    active,
    library,
    failed,
    update,
    select: (theme: Theme | null) => update({ ...library, active: theme?.name ?? null }),
  };
}
type Manager = ReturnType<typeof useThemes>;
export function ThemeSwitch({ manager: m }: { manager: Manager }) {
  const dark = m.active.mode === "dark";
  return (
    <button
      className="theme-switch"
      aria-label={dark ? "Use light mode" : "Use dark mode"}
      onClick={() => m.select(builtins[dark ? 0 : 1])}
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

const popup = { translate: "none", transform: "none" };
type Draft = { source: Theme; original?: Theme; imported?: boolean };
export function Appearance({ manager: m }: { manager: Manager }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const custom = m.library.custom.includes(m.active);
  function save(v: Theme) {
    const themes = draft?.original
      ? m.library.custom.map((t) => (t === draft.original ? v : t))
      : [...m.library.custom, v];
    m.update({ custom: themes, active: v.name });
    setDraft(null);
    setError("");
    setFeedback("Applied " + v.name + ".");
  }
  function start(d: Draft) {
    setError("");
    setFeedback("");
    setDraft(d);
  }
  async function importFile(f: File) {
    setFeedback("");
    setError("");
    try {
      if (f.size > 32768) throw Error("Choose a JSON file under 32 KB.");
      const theme = readFile(await f.text());
      start({ source: { ...theme, name: available(theme.name, m.list) }, imported: true });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="appearance" aria-label="Appearance">
      <div className="theme-top">
        <h2>Appearance</h2>
        <button
          className="theme-link"
          onClick={() => start({ source: { ...m.active, name: available("My theme", m.list) } })}
        >
          <Plus size={16} />
          New theme
        </button>
      </div>
      <div className="themes-grid">
        {m.list.map((t) => (
          <button
            key={t.name}
            className="palette"
            aria-pressed={t === m.active}
            onClick={() => {
              m.select(t);
              setFeedback("");
              setError("");
            }}
          >
            <span
              className="chip-preview"
              aria-hidden="true"
              style={themeStyle(t) as CSSProperties}
            >
              <span className="letter">Aa</span>
              <span className="swatches">
                {["surface", "textMuted", "italic", "accent"].map((k) => (
                  <i key={k} style={{ backgroundColor: t.colors[k as ColorKey] }} />
                ))}
              </span>
            </span>
            <span className="palette-title">
              <span>{t.name}</span>
              {t === m.active ? <CheckCircle2 /> : t.mode === "dark" ? <Moon /> : <Sun />}
            </span>
          </button>
        ))}
      </div>
      <div className="theme-actions">
        {custom && (
          <button
            className="theme-secondary"
            onClick={() => start({ source: m.active, original: m.active })}
          >
            <Pencil />
            Edit theme
          </button>
        )}
        <button onClick={() => file.current?.click()}>
          <Upload />
          Import JSON
        </button>
        <input
          ref={file}
          type="file"
          hidden
          accept=".json,application/json"
          aria-label="Theme JSON"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void importFile(f);
          }}
        />
        <button onClick={() => downloadTheme(m.active)}>
          <Download />
          Export JSON
        </button>
        {custom && (
          <button
            className="theme-danger"
            aria-label="Delete theme"
            onClick={() => setRemoving(true)}
          >
            <Trash2 />
            Delete
          </button>
        )}
      </div>
      <div role="status" id="theme-notice" className={error || m.failed ? "problem" : ""}>
        {error || (m.failed ? "Storage unavailable. Export your theme before leaving." : feedback)}
      </div>
      <div className="theme-scope">
        <span>Saved in this browser.</span>
        {m.library.active && (
          <button
            onClick={() => {
              m.select(null);
              setError("");
              setFeedback("");
            }}
          >
            Use profile default
          </button>
        )}
      </div>
      {draft && (
        <ThemeEditor draft={draft} list={m.list} save={save} cancel={() => setDraft(null)} />
      )}
      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent className="app-dialog" style={popup}>
          <DialogTitle>Delete {m.active.name}?</DialogTitle>
          <DialogDescription>
            This removes the theme from this browser and restores your profile default.
          </DialogDescription>
          <div className="row">
            <button className="theme-secondary" onClick={() => setRemoving(false)}>
              Cancel
            </button>
            <button
              className="theme-danger"
              onClick={() => {
                m.update({ active: null, custom: m.library.custom.filter((t) => t !== m.active) });
                setRemoving(false);
                setFeedback("Theme deleted.");
              }}
            >
              Delete theme
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
function ThemeEditor({
  draft,
  list,
  save,
  cancel,
}: {
  draft: Draft;
  list: Theme[];
  save: (v: Theme) => void;
  cancel: () => void;
}) {
  const [data, set] = useState(draft.source);
  const modeDrafts = useRef<Partial<Record<Theme["mode"], Theme["colors"]>>>({});
  function switchMode(mode: Theme["mode"]) {
    modeDrafts.current[data.mode] = data.colors;
    set({
      ...data,
      mode,
      colors: modeDrafts.current[mode] ?? builtins[mode === "dark" ? 1 : 0].colors,
    });
  }
  const [error, setError] = useState("");
  const invalid = keys.filter((k) => !hex(data.colors[k]));
  const validColors = { ...data.colors };
  for (const k of keys) validColors[k] = hex(data.colors[k]) || draft.source.colors[k];
  const preview = { ...data, colors: validColors };
  const { issues, unfixable, fixed } = palette(preview);
  const valid = invalid.length === 0 && issues.length === 0;
  function field(k: ColorKey) {
    return (
      <div className="tone-pair" key={k}>
        <label htmlFor={"tone-" + k}>{labels[k]}</label>
        <input
          type="color"
          value={validColors[k]}
          aria-label={"Pick " + labels[k]}
          onChange={(e) => set({ ...data, colors: { ...data.colors, [k]: e.target.value } })}
        />
        <input
          id={"tone-" + k}
          type="text"
          value={data.colors[k]}
          maxLength={7}
          aria-invalid={invalid.includes(k) || issues.includes(k)}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => set({ ...data, colors: { ...data.colors, [k]: e.target.value } })}
        />
      </div>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent className="editor" style={popup}>
        <div className="dialoghead">
          <DialogTitle>
            {draft.original ? "Edit theme" : draft.imported ? "Import theme" : "New theme"}
          </DialogTitle>
        </div>
        <DialogDescription className="sr-only">
          Choose colors or enter hex codes. Preview before saving.
        </DialogDescription>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            try {
              const theme = decode(data);
              if (
                available(
                  theme.name,
                  list.filter((t) => t !== draft.original),
                ) !== theme.name
              )
                throw Error("That name is in use. Choose another.");
              save(theme);
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <div className="edit-body">
            <div className="edit-base">
              <label>
                Theme name
                <input
                  required
                  maxLength={48}
                  value={data.name}
                  onChange={(e) => {
                    set({ ...data, name: e.target.value });
                    setError("");
                  }}
                />
              </label>
              <label>
                Mode
                <select
                  value={data.mode}
                  onChange={(e) => switchMode(e.target.value as Theme["mode"])}
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              <div
                className="draft-preview"
                style={themeStyle(preview) as CSSProperties}
                aria-hidden="true"
              >
                <div className="mini-inside">
                  <small>Active caffeine</small>
                  <b>113 mg</b>
                  <svg viewBox="0 0 180 54" preserveAspectRatio="none" fill="none">
                    <path
                      d="M1 48Q18 48 22 23T74 33Q82 -8 111 12"
                      stroke="var(--curve)"
                      strokeWidth="3"
                    />
                    <path
                      d="M111 12Q137 30 179 38"
                      stroke="var(--curve)"
                      strokeWidth="2.5"
                      strokeDasharray="5 5"
                    />
                    <circle cx="111" cy="12" fill="var(--marker)" r="5" />
                  </svg>
                </div>
                <span className="draft-label">+ Log drink</span>
              </div>
              <div className="check-row" role="status">
                {invalid.length ? (
                  <span className="feedback">
                    Use a hex color for {labels[invalid[0]]}, like #a0522d.
                  </span>
                ) : issues.length ? (
                  <>
                    <span className="feedback">
                      {unfixable
                        ? "Choose similar brightness for Page and Surface."
                        : "Low contrast · " + issues.map((k) => labels[k]).join(", ")}
                    </span>
                    {!unfixable && (
                      <button type="button" onClick={() => set({ ...data, colors: fixed })}>
                        Improve contrast
                      </button>
                    )}
                  </>
                ) : (
                  <span className="positive">
                    <Check size={16} />
                    Contrast checked
                  </span>
                )}
              </div>
            </div>
            <div className="edit-fields">
              {keys.slice(0, 6).map(field)}
              <details>
                <summary>Chart and status colors</summary>
                {keys.slice(6).map(field)}
              </details>
            </div>
          </div>
          {error && (
            <p role="alert" className="feedback" id="editor-msg">
              {error}
            </p>
          )}
          <div className="editor-foot">
            <button
              type="button"
              className="theme-link"
              onClick={() => {
                modeDrafts.current = {};
                set(draft.source);
                setError("");
              }}
            >
              Reset
            </button>
            <button type="button" className="theme-link" onClick={cancel}>
              Cancel
            </button>
            <button type="submit" disabled={!valid} className="theme-primary">
              Save & apply
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
