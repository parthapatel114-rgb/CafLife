import test from "node:test";
import assert from "node:assert/strict";
import {
  activeDrink,
  drinkMatches,
  findDrink,
  renameDrink,
  resizeDrink,
  servingOptions,
} from "../lib/servings";
import type { Caffeine } from "../lib/model";
const blank: Caffeine = {
  name: "",
  serving: "",
  perServing: NaN,
  quantity: 2,
  at: "2025-12-01T03:12:00Z",
  category: "Coffee",
};
const drinks = drinkMatches([]);
test("Explicit label sizes override standard sizes only when supported", () => {
  assert.equal(renameDrink(blank, "Red Bull 12oz", drinks).perServing, 114);
  assert.equal(renameDrink(blank, "Espresso 2 shots", drinks).perServing, 126);
  assert.equal(renameDrink(blank, "Coffee 355 mL", drinks).perServing, 144);
  assert.ok(Number.isNaN(renameDrink(blank, "Coffee 5oz", drinks).perServing));
  const alsoSaved = drinkMatches([
    { name: "Red Bull", category: "Energy drink", serving: "My glass", perServing: 43 },
  ]);
  assert.equal(renameDrink(blank, "Red Bull", alsoSaved).perServing, 43);
  const preset = renameDrink(blank, "Red Bull", drinks);
  assert.equal(resizeDrink(preset, "12 oz", activeDrink(preset, alsoSaved)).perServing, 114);
});
test("Names match whole drinks, preserve time and count, and clear stale estimates", () => {
  const can = renameDrink(blank, "RED-BULL", drinks);
  assert.equal(can.serving, "8.4 fl oz / 250 mL");
  assert.equal(can.category, "Energy drink");
  const large = resizeDrink(can, "16 fl oz / 473 mL", findDrink(can.name, drinks));
  assert.equal(large.perServing, 151);
  assert.equal(large.at, blank.at);
  assert.equal(large.quantity, 2);
  const unknown = renameDrink(large, "Red Bull special recipe", drinks);
  assert.ok(Number.isNaN(unknown.perServing));
  assert.equal(unknown.serving, "");
  const user = { ...unknown, perServing: 0, serving: "My mug" };
  assert.equal(renameDrink(user, "Coffee", drinks).perServing, 0);
  assert.equal(renameDrink(user, "Brewed coffee", drinks, true).perServing, 96);
});
test("Only offer estimates for supported sizes and avoid compounding volume changes", () => {
  const coffee = renameDrink(blank, "coffee", drinks);
  const match = findDrink(coffee.name, drinks);
  assert.equal(resizeDrink(coffee, "12 fl oz / 355 mL", match).perServing, 144);
  assert.ok(Number.isNaN(resizeDrink(coffee, "My cup", match).perServing));
  const latte = renameDrink(blank, "latte", drinks);
  assert.equal(latte.serving, "16 fl oz / 473 mL");
  assert.ok(
    Number.isNaN(resizeDrink(latte, "12 fl oz / 355 mL", findDrink(latte.name, drinks)).perServing),
  );
  const espresso = renameDrink(blank, "espresso", drinks);
  assert.equal(
    resizeDrink(espresso, "2 shots / 60 mL", findDrink(espresso.name, drinks)).perServing,
    126,
  );
});
test("Saved recipes take precedence and ambiguous sizes require a choice", () => {
  const saved = {
    name: "Coffee",
    serving: "Half mug",
    perServing: 36,
    category: "Coffee" as const,
  };
  const one = drinkMatches([saved]);
  assert.equal(renameDrink(blank, "coffee", one).perServing, 36);
  const many = drinkMatches([saved, { ...saved, serving: "Full mug", perServing: 72 }]);
  const ambiguous = renameDrink(blank, "coffee", many);
  assert.equal(ambiguous.serving, "");
  assert.ok(Number.isNaN(ambiguous.perServing));
  const recipe = findDrink("coffee", many);
  assert.equal(servingOptions(ambiguous, recipe)[0].serving, "Half mug");
  assert.equal(resizeDrink(ambiguous, "Full mug", recipe).perServing, 72);
});
