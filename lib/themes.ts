export type Theme = {
  name: string;
  mode: "light" | "dark";
  colors: Record<
    | "background"
    | "surface"
    | "border"
    | "text"
    | "textMuted"
    | "accent"
    | "bold"
    | "italic"
    | "code"
    | "error"
    | "success"
    | "warning",
    string
  >;
};
export type ColorKey = keyof Theme["colors"];
export const builtins: Theme[] = [
  {
    name: "White coffee",
    mode: "light",
    colors: {
      background: "#f5f1eb",
      surface: "#ffffff",
      border: "#dfd5ca",
      text: "#281e19",
      textMuted: "#675950",
      accent: "#71432c",
      bold: "#39261d",
      italic: "#32746b",
      code: "#a84d23",
      error: "#ab3025",
      success: "#346549",
      warning: "#924e0c",
    },
  },
  {
    name: "Dark espresso",
    mode: "dark",
    colors: {
      background: "#171413",
      surface: "#292320",
      border: "#51443c",
      text: "#fff9f1",
      textMuted: "#d6c8ba",
      accent: "#eabe95",
      bold: "#ffebd6",
      italic: "#86c9b5",
      code: "#ffb176",
      error: "#ffa096",
      success: "#a4d8ad",
      warning: "#ffc46f",
    },
  },
];
export const keys = Object.keys(builtins[0].colors) as ColorKey[];
export const labels = {
  background: "Page",
  surface: "Surface",
  border: "Dividers",
  text: "Text",
  textMuted: "Secondary text",
  accent: "Accent",
  bold: "Numbers",
  italic: "Curve",
  code: "Chart marker",
  error: "Error",
  success: "Success",
  warning: "Warning",
};
export function hex(s: unknown) {
  return typeof s === "string" && /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(s)
    ? (s.length === 4
        ? "#" +
          s
            .slice(1)
            .split("")
            .map((c) => c + c)
            .join("")
        : s
      ).toLowerCase()
    : null;
}
export function decode(input: unknown): Theme {
  const v = input as Theme;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw Error("Choose a JSON theme object.");
  if (
    typeof v.name !== "string" ||
    !v.name.trim() ||
    v.name.trim().length > 48 ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(v.name)
  )
    throw Error("Use a theme name of 1 to 48 characters.");
  if (!["light", "dark"].includes(v.mode)) throw Error("Set mode to light or dark.");
  const colors = {} as Theme["colors"];
  for (const k of keys) {
    const value = hex(v.colors?.[k]);
    if (!value) throw Error("Use #RGB or #RRGGBB for colors." + k + ".");
    colors[k] = value;
  }
  return { name: v.name.trim(), mode: v.mode, colors };
}
function rgb(s: string) {
  return hex(s)!
    .slice(1)
    .match(/../g)!
    .map((pair) => parseInt(pair, 16));
}
function mix(a: string, b: string, t: number) {
  const end = rgb(b);
  return (
    "#" +
    rgb(a)
      .map((v, i) =>
        Math.round(v * (1 - t) + end[i] * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function lum(s: string) {
  return rgb(s).reduce((sum, v, i) => {
    const x = v / 255;
    return (
      sum + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
    );
  }, 0);
}
export function ratio(a: string, b: string) {
  const x = lum(a) + 0.05,
    y = lum(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}
function tune(value: string, backgrounds: string[], minimum: number) {
  const passes = (v: string) => backgrounds.every((bg) => ratio(v, bg) >= minimum);
  if (passes(value)) return value;
  for (let i = 1; i <= 100; i++)
    for (const end of ["#ffffff", "#000000"]) {
      const c = mix(value, end, i / 100);
      if (passes(c)) return c;
    }
  return null;
}
export function palette(v: Theme) {
  const c = v.colors;
  const issues: ColorKey[] = [],
    bg = [c.background, c.surface];
  const wash = mix(c.surface, c.accent, 0.16),
    track = mix(c.surface, c.text, 0.105),
    fog = mix(c.surface, c.background, 0.7);
  // Let derived tints back off when a custom palette has little contrast to spare.
  const tint = (target: string, amount: number, inks: string[]) => {
    for (let t = amount; t > 0; t -= 0.01) {
      const shade = mix(c.surface, target, t);
      if (inks.every((ink) => ratio(ink, shade) >= 4.5)) return shade;
    }
    return c.surface;
  };
  const panel = tint(c.accent, 0.095, [c.text, c.textMuted, c.bold, c.warning, c.error, c.accent]);
  const field = tint(c.background, 0.65, [c.text, c.textMuted]);
  let unfixable = false;
  const tc = { ...c };
  for (const k of keys.slice(3)) {
    const backgrounds = k === "italic" || k === "code" ? [c.surface] : bg;
    const min = k === "italic" || k === "code" ? 3 : 4.5;
    const val = tune(c[k], backgrounds, min);
    if (val !== c[k]) issues.push(k);
    if (val) tc[k] = val;
    else unfixable = true;
  }
  const on = ratio(c.accent, "#ffffff") >= 4.5 ? "#ffffff" : "#100b07";
  const edge = tune(mix(c.surface, c.text, 0.5), [...bg, track, field], 3) || c.text;
  const vars = {
    "danger-ink": ratio(c.error, "#ffffff") >= 4.5 ? "#ffffff" : "#000000",
    background: c.surface,
    panel,
    field,
    selected: tint(c.accent, 0.18, [c.text, c.accent, c.textMuted]),
    foreground: c.text,
    "muted-foreground": c.textMuted,
    primary: c.accent,
    "primary-foreground": ratio(on, c.accent) >= 4.5 ? on : "#000000",
    secondary: wash,
    muted: track,
    border: c.border,
    control: edge,
    chart: c.italic,
    gold: c.warning,
    leaf: mix(c.surface, c.success, 0.08),
    paper: c.background,
    white: c.surface,
    ink: c.text,
    quiet: c.textMuted,
    line: c.border,
    sea: c.accent,
    curve: c.italic,
    marker: c.code,
    number: c.bold,
    good: c.success,
    wash,
    track,
    warn: c.warning,
    danger: c.error,
    on: ratio(on, c.accent) >= 4.5 ? on : "#000000",
    edge,
    fog,
    ring: c.accent,
    bubble: tune(c.accent, [wash], 4.5) || c.text,
    subtle: tune(c.textMuted, [track, fog, c.background, c.surface], 4.5) || c.text,
  };
  return { vars, issues, fixed: tc, unfixable };
}
export function safeTheme(v: unknown) {
  try {
    const theme = decode(v);
    return palette(theme).issues.length ? null : theme;
  } catch {
    return null;
  }
}
export function available(s: string, others: Theme[]) {
  let name = s;
  for (let j = 2; others.some((x) => x.name.toLowerCase() === name.toLowerCase()); j++) {
    const suffix = " (" + j + ")";
    name = s.slice(0, 48 - suffix.length).trimEnd() + suffix;
  }
  return name;
}
export function readFile(text: string) {
  let json;
  try {
    json = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    throw Error("Invalid JSON. Choose an exported theme file.");
  }
  return decode(json);
}
export function downloadTheme(v: Theme) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(decode(v), null, 2) + "\n"], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download =
    (v.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "caflife-theme") + ".json";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
export function themeStyle(v: Theme) {
  return Object.fromEntries(Object.entries(palette(v).vars).map(([k, value]) => ["--" + k, value]));
}
export type Library = { custom: Theme[]; active: string | null };
export function loadThemes(raw: string | null): Library {
  const empty = { custom: [], active: null };
  try {
    const data = JSON.parse(raw || "null");
    if (!Array.isArray(data?.custom)) return empty;
    const custom: Theme[] = [];
    for (const item of data.custom) {
      const entry = safeTheme(item);
      if (entry && available(entry.name, [...builtins, ...custom]) === entry.name)
        custom.push(entry);
    }
    return {
      custom,
      active: builtins.concat(custom).some((t) => t.name === data.active) ? data.active : null,
    };
  } catch {
    return empty;
  }
}
