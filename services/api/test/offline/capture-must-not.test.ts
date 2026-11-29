import assert from "node:assert/strict";
import test from "node:test";
import { shadowOrderFromTurns } from "../../src/call-scoring.ts";
import { nameFromTranscriptInfo } from "../../src/order-name.ts";
import { frozenPhoneMenu } from "../../src/phone-menu.ts";

const menu = frozenPhoneMenu();
const previous = process.env.ELVI_SHADOW_READBACK_CONFIRM_ONLY;
test.before(() => { delete process.env.ELVI_SHADOW_READBACK_CONFIRM_ONLY; });
test.after(() => {
  if (previous === undefined) delete process.env.ELVI_SHADOW_READBACK_CONFIRM_ONLY;
  else process.env.ELVI_SHADOW_READBACK_CONFIRM_ONLY = previous;
});

async function shadow(lines: Array<{ speaker?: "caller" | "staff"; text: string }>) {
  const run: any = async () => ({ actions: [], reply: "" });
  run.menu = () => menu;
  const turns = lines.map((line, n) => ({ speaker: line.speaker || "caller", text: line.text, language: "es", start: n, end: n + 1 }));
  return shadowOrderFromTurns(turns as any, run) as Promise<any>;
}
const mods = (line: any) => JSON.stringify(line?.modifiers || []);
const ids = (order: any) => (order.cart || []).map((line: any) => String(line.itemId));
const named = (cart: any[], re: RegExp) => cart.find((line) => re.test(String(line.itemId)));

test("a price or availability question must not add a line", async () => {
  const price = await shadow([{ text: "Oye, ¿cuánto cuestan dos burritos de pollo?" }]);
  assert.equal(ids(price).some((id: string) => /burrito/.test(id)), false);
  const have = await shadow([{ text: "¿Ustedes hacen quesadillas de harina?" }]);
  assert.equal(ids(have).some((id: string) => /quesadilla/.test(id)), false);
  const sold = await shadow([
    { text: "¿Tienen fajitas de res esta noche?" },
    { speaker: "staff", text: "No, las fajitas se acabaron." },
    { text: "Está bien, gracias." },
  ]);
  assert.equal(ids(sold).some((id: string) => /fajita/.test(id)), false);
});

test("a word heard somewhere must not add a line the caller did not order", async () => {
  const order = await shadow([
    { text: "Me das cuatro tacos de bistec." },
    { speaker: "staff", text: "¿También un burrito de pollo?" },
    { text: "No, nada más los tacos." },
  ]);
  assert.equal(ids(order).some((id: string) => /burrito|fajita|menudo/.test(id)), false);
  const aside = await shadow([
    { text: "Quiero dos tacos de pollo." },
    { text: "Mi cuñado preguntó si hacen tortas de milanesa, pero yo no quiero torta." },
  ]);
  assert.equal(ids(aside).some((id: string) => /torta|quesadilla|fajita/.test(id)), false);
});

test("a count for one item must not change a different line", async () => {
  const extra = await shadow([
    { text: "Cinco tacos de bistec de maíz." },
    { text: "Y un taquito de pollo para probar." },
  ]);
  const bistec = (extra.cart || []).find((line: any) => /^sq-taco-/.test(String(line.itemId)) && /Bistec|Asada|Steak/i.test(mods(line)));
  if (bistec) assert.equal(bistec.quantity, 5);
  const dozen = await shadow([
    { text: "Dos sopes de chorizo." },
    { text: "Y media docena de tortillas de comal, por favor." },
  ]);
  const sope = named(dozen.cart || [], /sopesaso/);
  if (sope) assert.equal(sope.quantity, 2);
  const fixed = await shadow([
    { text: "Dos sopes de chorizo." },
    { text: "Mejor tres." },
  ]);
  const updated = named(fixed.cart || [], /sopesaso/);
  assert.ok(updated, "the sope the caller ordered has to stay on the cart");
  assert.equal(updated.quantity, 3);
  assert.equal((fixed.cart || []).some((line: any) => familyOfTest(line) === "taco" && line.quantity === 3), false);
});

test("con todo or grande said for one dish must not land on another", async () => {
  const order = await shadow([
    { text: "Dos tacos de pastor con todo." },
    { text: "Y un burrito de bistec, regular." },
  ]);
  const burrito = named(order.cart || [], /^sq-burrito-/);
  if (burrito) {
    assert.doesNotMatch(mods(burrito), /Grande/);
    assert.equal(/Crema/.test(mods(burrito)) && /Queso Fresco/.test(mods(burrito)), false);
  }
  const wrongMeat = await shadow([
    { text: "Un burrito de pollo grande con todo." },
    { text: "Y otro burrito de bistec, sencillito." },
  ]);
  const bistec = (wrongMeat.cart || []).find((line: any) => /^sq-burrito-/.test(String(line.itemId)) && /Bistec|Asada|Steak/i.test(mods(line)));
  if (bistec) {
    assert.doesNotMatch(mods(bistec), /Grande/);
    assert.equal(/Crema/.test(mods(bistec)) && /Queso Fresco/.test(mods(bistec)), false);
  }
});

test("a tortilla said for one dish must not be overwritten by another dish", async () => {
  const order = await shadow([
    { text: "Tres tacos de pollo de maíz." },
    { text: "Y una quesadilla de harina de bistec." },
  ]);
  const taco = named(order.cart || [], /^sq-taco-/);
  if (taco && /tortilla/i.test(mods(taco))) assert.doesNotMatch(mods(taco), /Harina|Flour|THR/);
  const qd = (order.cart || []).find((line: any) => /^sq-quesadilla-|^sq-qd-/.test(String(line.itemId)));
  if (qd && /tortilla/i.test(mods(qd))) assert.match(mods(qd), /Harina|Flour|QHR/);
});

test("a greeting or an address is not the caller's name", () => {
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Hola, Teodoro." },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Hola, Marcos, quiero tres tacos de pollo." },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Oye, Marisol." },
  ]), null);
  const answered = nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Con quién hablo?" },
    { speaker: "caller", text: "Buenas, Ramiro." },
  ]);
  assert.equal(answered?.name, "Ramiro");
});

test("a yes or bueno before a product must not become the name", () => {
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Si, Coca de lata." },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Algo más?" },
    { speaker: "caller", text: "Bueno, una agua de horchata." },
  ]), null);
});

test("a food or flavor answer is not the name, and a real given name is kept", () => {
  for (const word of ["Pepper.", "Fresa.", "Mango.", "Guayaba."]) {
    assert.equal(nameFromTranscriptInfo([
      { speaker: "staff", text: "¿A nombre de quién?" },
      { speaker: "caller", text: word },
    ]), null, word);
  }
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Soy Rosa." }])?.name, "Rosa");
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Me llamo Dulce." }])?.name, "Dulce");
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Me llamo Reina." }])?.name, "Reina");
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "A nombre de Domingo." }])?.name, "Domingo");
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Al nombre de Margarita." }])?.name, "Margarita");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Tu nombre?" },
    { speaker: "caller", text: "Perla." },
  ])?.name, "Perla");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Tu nombre?" },
    { speaker: "caller", text: "Luz." },
  ])?.name, "Luz");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Tu nombre?" },
    { speaker: "caller", text: "Paloma." },
  ])?.name, "Paloma");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Tu nombre?" },
    { speaker: "caller", text: "Cielo." },
  ])?.name, "Cielo");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Tu nombre?" },
    { speaker: "caller", text: "Ramiro." },
  ])?.name, "Ramiro");
});

test("a leading filler must not stay on the saved name", () => {
  const pero = nameFromTranscriptInfo([
    { speaker: "staff", text: "¿A nombre de quién va?" },
    { speaker: "caller", text: "Pero Ramiro." },
  ]);
  assert.equal(pero?.name, "Ramiro");
});

test("a staff name check must not depend on one wording", () => {
  const para = nameFromTranscriptInfo([
    { speaker: "staff", text: "¿El pedido queda para Lucía?" },
    { speaker: "caller", text: "Sí." },
  ]);
  assert.equal(para?.name, "Lucía");
  const nombre = nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Tu nombre es Mateo?" },
    { speaker: "caller", text: "Claro." },
  ]);
  assert.equal(nombre?.name, "Mateo");
});

function familyOfTest(line: any): string {
  const id = String(line?.itemId || "");
  if (/^sq-taco-/.test(id)) return "taco";
  return "";
}
