import { test } from "node:test";
import assert from "node:assert/strict";
import {
  available,
  builtins,
  decode,
  hex,
  loadThemes,
  palette,
  ratio,
  readFile,
  safeTheme,
} from "../lib/themes";

test("both built-ins have readable text, chart colors and primary actions", () => {
  assert.deepEqual(
    builtins.map((t) => t.mode),
    ["light", "dark"],
  );
  for (const b of builtins) {
    const { vars, issues } = palette(b);
    assert.deepEqual(issues, []);
    assert.ok(ratio(vars.primary, vars.on) >= 4.5);
    assert.ok(ratio(vars.control, vars.background) >= 3);
    assert.equal(
      new Set([vars.paper, vars.background, vars.panel, vars.field, vars.selected]).size,
      5,
    );
    for (const shade of [vars.panel, vars.field, vars.selected]) {
      assert.ok(ratio(vars.foreground, shade) >= 4.5);
      assert.ok(ratio(vars.quiet, shade) >= 4.5);
      assert.ok(ratio(vars.primary, shade) >= 4.5);
    }
    assert.ok(ratio(vars.control, vars.field) >= 3);
    assert.deepEqual(decode(b), b);
  }
});
test("JSON accepts LearnHarness keys and only retains known hex values", () => {
  const theme = readFile(
    "\ufeff" +
      JSON.stringify({
        ...builtins[1],
        colors: { ...builtins[1].colors, accent: "#aBc", unused: "unused" },
        extra: "discard",
      }),
  );
  assert.equal(theme.colors.accent, "#aabbcc");
  assert.ok(!("extra" in theme) && !("unused" in theme.colors));
  assert.equal(hex("#8110"), null);
  for (const bad of [
    null,
    [],
    { ...theme, mode: "system" },
    { ...theme, name: " " },
    { ...theme, colors: { ...theme.colors, text: "red" } },
    { ...theme, colors: { ...theme.colors, background: "var(--x)" } },
    { ...theme, colors: {} },
  ])
    assert.throws(() => decode(bad));
  assert.throws(() => readFile("not json"), /Invalid JSON/);
});
test("low contrast remains a draft until repaired", () => {
  const b = builtins[0],
    draft = { ...b, colors: { ...b.colors, accent: "#ffffff" } };
  assert.equal(safeTheme(draft), null);
  const status = palette(draft);
  assert.deepEqual(status.issues, ["accent"]);
  assert.ok(safeTheme({ ...draft, colors: status.fixed }));
  assert.ok(palette({ ...b, colors: { ...b.colors, surface: "#000000" } }).unfixable);
});
test("broken or duplicate browser themes cannot replace built-ins", () => {
  const b = builtins[0],
    my = { ...b, name: "New" };
  assert.deepEqual(loadThemes("!"), { custom: [], active: null });
  assert.deepEqual(loadThemes(JSON.stringify({ custom: [null, b, my, my], active: "gone" })), {
    custom: [my],
    active: null,
  });
  assert.equal(available("new", [my]), "new (2)");
});
