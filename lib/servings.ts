import { presets, type Caffeine, type Favorite } from "./model";

export type Size = { serving: string; perServing: number };
export type DrinkMatch = Favorite & {
  id: string;
  source?: string;
  aliases?: string[];
  sizes?: Size[];
};

const ounces = (oz: number) => oz + " fl oz / " + Math.round(oz * 29.57353) + " mL";
const shots = (n: number) => n + (n === 1 ? " shot" : " shots") + " / " + n * 30 + " mL";
const cups = [8, 10, 12, 16, 20, 24];
const reference = presets.find((p) => p.id === "coffee")!.source;
const colaSource = presets.find((p) => p.id === "cola")!.source;

const extras: DrinkMatch[] = [
  {
    id: "instant",
    name: "Instant coffee",
    category: "Coffee",
    serving: ounces(8),
    perServing: 62,
    source: reference,
  },
  {
    id: "decaf",
    name: "Decaf coffee",
    aliases: ["decaf", "decaffeinated coffee"],
    category: "Coffee",
    serving: ounces(8),
    perServing: 1,
    source: reference,
  },
  {
    id: "double",
    name: "Double espresso",
    aliases: ["doppio", "double shot"],
    category: "Coffee",
    serving: shots(2),
    perServing: 126,
    source: reference,
  },
  {
    id: "diet",
    name: "Diet Coke",
    category: "Soda",
    serving: ounces(12),
    perServing: 46,
    source: colaSource,
  },
  {
    id: "monster",
    name: "Monster Energy Original",
    aliases: ["monster", "monster energy", "monster original"],
    category: "Energy drink",
    serving: ounces(16),
    perServing: 160,
    source: "https://www.monsterenergy.com/en-us/energy-drinks/monster-energy/original-green/",
  },
  {
    id: "celsius",
    name: "Celsius",
    category: "Energy drink",
    serving: ounces(12),
    perServing: 200,
    source: "https://www.celsius.com/essential-facts/",
  },
];
const cafe: [string, string, number, string][] = [
  ["latte", "Latte", 150, "407/hot"],
  ["iced-latte", "Iced latte", 150, "407/iced"],
  ["cappuccino", "Cappuccino", 150, "409/hot"],
  ["iced-americano", "Iced americano", 225, "406/iced"],
  ["iced-coffee", "Iced coffee", 185, "2123863/iced"],
  ["cold-brew", "Cold brew", 205, "2121255/iced"],
];
const catalog: DrinkMatch[] = [
  ...presets.filter((p) => p.id !== "custom").map((p) => ({ ...p })),
  ...extras,
  ...cafe.map(([id, name, perServing, path]): DrinkMatch => ({
    id,
    name: "Starbucks " + name,
    aliases: [name],
    category: "Coffee",
    serving: ounces(16),
    perServing,
    source: "https://www.starbucks.com/menu/product/" + path + "/nutrition",
  })),
];
const aliases: Record<string, string[]> = {
  coffee: ["coffee", "black coffee", "drip coffee", "filter coffee"],
  espresso: ["single espresso", "espresso shot"],
  cola: ["coke", "coca cola"],
  redbull: ["red bull energy drink"],
};
for (const drink of catalog) {
  if (aliases[drink.id]) drink.aliases = aliases[drink.id];
  if (["coffee", "tea", "green", "instant", "decaf", "cola", "diet"].includes(drink.id)) {
    const base = drink.category === "Soda" ? 12 : 8;
    drink.sizes = cups.map((oz) => ({
      serving: ounces(oz),
      perServing: Math.round(((drink.perServing * oz) / base) * 10) / 10,
    }));
  } else if (["espresso", "double"].includes(drink.id)) {
    drink.sizes = [1, 2, 3, 4].map((n) => ({ serving: shots(n), perServing: n * 63 }));
  } else if (drink.id === "redbull") {
    // Use the manufacturer's per-can amounts instead of a volume conversion.
    drink.sizes = [
      { serving: drink.serving, perServing: 80 },
      { serving: ounces(12), perServing: 114 },
      { serving: ounces(16), perServing: 151 },
      { serving: ounces(20), perServing: 198 },
    ];
  }
}

export function keyForName(value: string) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}
export function drinkMatches(favorites: Favorite[]) {
  // A saved recipe is more specific than a generic estimate of the same name.
  const saved = new Map<string, DrinkMatch>();
  for (const favorite of favorites) {
    if (!favorite.serving.trim()) continue;
    const key = keyForName(favorite.name);
    const existing = saved.get(key);
    const size = { serving: favorite.serving, perServing: favorite.perServing };
    if (existing) existing.sizes!.push(size);
    else
      saved.set(key, {
        ...favorite,
        category: favorite.category ?? "Other",
        id: "favorite",
        sizes: [size],
      });
  }
  return [...saved.values(), ...catalog];
}
// Compare only complete label sizes. "12 oz" can select a can, "12" cannot.
function matchesSize(text: string, size: Size) {
  const normalize = (s: string) => s.toLowerCase().replace(/\s/g, "").replace("floz", "oz");
  return (
    size.serving === text ||
    size.serving.split(" / ").some((part) => normalize(part) === normalize(text))
  );
}
const sizedName = /^(.+?)\s+(\d+(?:\.\d+)?\s*(?:fl\s*oz|oz|ml|shots?))$/i;
export function findDrink(name: string, drinks: DrinkMatch[]) {
  const exact = (text: string) => {
    const key = keyForName(text);
    if (!key) return;
    return drinks.find((d) => [d.name, ...(d.aliases ?? [])].some((n) => keyForName(n) === key));
  };
  const direct = exact(name);
  if (direct) return direct;
  const parts = name.trim().match(sizedName);
  if (!parts) return;
  const drink = exact(parts[1]);
  if (!drink) return;
  const sizes = (drink.sizes ?? [drink]).filter((s) => matchesSize(parts[2], s));
  if (sizes.length === 1) return { ...drink, ...sizes[0] };
}
export function activeDrink(value: Caffeine, drinks: DrinkMatch[]) {
  // Preset buttons explicitly select the catalog version even when the user
  // has saved a recipe with the same name.
  return catalog.find((d) => d.id === value.preset) ?? findDrink(value.name, drinks);
}
export function renameDrink(
  value: Caffeine,
  name: string,
  drinks: DrinkMatch[],
  selected = false,
): Caffeine {
  const match = findDrink(name, drinks);
  const auto = !!value.preset;
  if (match && (selected || auto || (!value.serving && !Number.isFinite(value.perServing)))) {
    if (!selected && keyForName(value.name) === keyForName(name)) return { ...value, name };
    const ambiguous =
      match.id === "favorite" &&
      match.sizes!.length > 1 &&
      keyForName(match.name) === keyForName(name);
    return {
      ...value,
      name,
      preset: match.id,
      category: match.category ?? "Other",
      serving: ambiguous ? "" : match.serving,
      perServing: ambiguous ? NaN : match.perServing,
    };
  }
  if (auto && keyForName(value.name) !== keyForName(name))
    return { ...value, name, preset: undefined, serving: "", perServing: NaN };
  return { ...value, name };
}
export function servingOptions(value: Caffeine, match?: DrinkMatch): Size[] {
  const available =
    match && match.category === value.category
      ? (match.sizes ?? [{ serving: match.serving, perServing: match.perServing }])
      : [];
  if (available.length > 1 && match?.id !== "favorite") return available;
  const labels =
    value.category === "Other"
      ? ["1 serving", "1 tablet", "1 scoop", "1 packet"]
      : [
          ...cups.map(ounces),
          "250 mL",
          "330 mL",
          "500 mL",
          ...(value.category === "Coffee" ? [shots(1), shots(2)] : ["1 can", "1 bottle"]),
        ];
  return [
    ...available,
    ...labels
      .filter((s) => !available.some((x) => x.serving === s))
      .map((serving) => ({ serving, perServing: NaN })),
  ];
}
export function resizeDrink(value: Caffeine, serving: string, match?: DrinkMatch): Caffeine {
  const parts = value.name.trim().match(sizedName);
  if (
    parts &&
    match &&
    keyForName(match.name) !== keyForName(value.name) &&
    matchesSize(parts[2], value) &&
    !matchesSize(parts[2], { serving, perServing: 0 })
  )
    value = { ...value, name: parts[1] };
  const options = servingOptions(value, match).filter(
    (s) => Number.isFinite(s.perServing) && matchesSize(serving, s),
  );
  const dose = options.length === 1 ? options[0].perServing : NaN;
  if (match && Number.isFinite(dose))
    return { ...value, serving, perServing: dose, preset: match.id };
  return {
    ...value,
    serving,
    preset: undefined,
    perServing: value.preset ? NaN : value.perServing,
  };
}
