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
  const order: any = await shadowOrderFromTurns(turns as any, run);
  return order;
}
const mods = (line: any) => JSON.stringify(line?.modifiers || []);
const named = (cart: any[], re: RegExp) => cart.find((line) => re.test(String(line.itemId)));

test("que si torta must not ring a plain torta", async () => {
  const order = await shadow([
    { text: "Quiero cuatro tacos de pollo y dos tortas de pollo, que si torta." },
    { speaker: "staff", text: "¿Cuántas quesitortas?" },
    { text: "Dos." },
  ]);
  const torta = named(order.cart, /^sq-torta-/);
  assert.ok(torta);
  assert.equal(torta.quantity, 2);
  assert.match(mods(torta), /QTO/);
  assert.match(mods(torta), /Pollo/);
  assert.equal(order.cart.filter((line: any) => /^sq-torta-/.test(line.itemId) && !/QTO/.test(mods(line))).length, 0);
});

test("a confirmed menudo con pata must not stay the regular bowl", async () => {
  const order = await shadow([
    { text: "Me prepara un menudo con pata." },
    { speaker: "staff", text: "Listo, el menudo con pata." },
    { text: "Sí." },
  ]);
  assert.ok(order.cart.some((line: any) => /menudo-con-pata/.test(String(line.itemId))));
  assert.equal(order.cart.some((line: any) => String(line.itemId) === "sq-menudo-menudo-con-tortillas-4-ZSRUX4"), false);
});

test("de harina must not ring a comal quesadilla", async () => {
  const order = await shadow([{ text: "Ponme dos quesadillas de harina de pollo." }]);
  const line = named(order.cart, /^sq-quesadilla-/);
  assert.ok(line);
  assert.equal(line.quantity, 2);
  assert.match(mods(line), /QHR|Harina|Flour/);
  assert.doesNotMatch(mods(line), /QCO|Comal/);
  assert.match(mods(line), /Pollo/);
});

test("chicharrón prensado must not ring duro", async () => {
  const order = await shadow([{ text: "Una quesadilla de comal de chicharrón prensado." }]);
  const line = order.cart.find((row: any) => /prensado|duro/i.test(mods(row)));
  assert.ok(line);
  assert.match(mods(line), /Prensado/);
  assert.doesNotMatch(mods(line), /Duro/);
});

test("serían tres must not leave the earlier sope count", async () => {
  const order = await shadow([
    { text: "Me pones dos sopes de chorizo." },
    { text: "Serían tres, por favor." },
  ]);
  const line = named(order.cart, /sopesaso/);
  assert.ok(line);
  assert.equal(line.quantity, 3);
  assert.match(mods(line), /Chorizo/);
});

test("a count for tortillas must not become the taco count", async () => {
  const order = await shadow([
    { text: "Seis tortillas extras y un taquito de pollo." },
    { speaker: "staff", text: "¿Taquero?" },
    { text: "Sí." },
  ]);
  const taco = named(order.cart, /^sq-taco-/);
  assert.ok(taco);
  assert.equal(taco.quantity, 1);
  assert.match(mods(taco), /TST|Taquero|Street/);
});

test("con todo on burritos must not drop the count or the included fillings", async () => {
  const order = await shadow([
    { text: "Van tres burritos de pollo, grandes." },
    { speaker: "staff", text: "¿Con todo?" },
    { text: "Sí, con todo." },
  ]);
  const line = named(order.cart, /^sq-burrito-/);
  assert.ok(line);
  assert.equal(line.quantity, 3);
  assert.match(mods(line), /Grande/);
  assert.match(mods(line), /Crema/);
  assert.match(mods(line), /Queso Fresco/);
});

test("fajita meat must not be copied onto the quesadilla", async () => {
  const order = await shadow([
    { text: "Unas fajitas de pollo, por favor." },
    { speaker: "staff", text: "¿De qué?" },
    { text: "De pollo. Y dos quesadillas de bistec." },
  ]);
  const fajita = named(order.cart, /fajitas-elvis/);
  const qd = order.cart.filter((line: any) => /^sq-quesadilla-|^sq-qd-/.test(String(line.itemId)));
  assert.ok(fajita);
  assert.match(mods(fajita), /Pollo/);
  assert.ok(qd.length);
  assert.equal(qd.every((line: any) => !/Pollo/.test(mods(line)) || /Bistec/.test(mods(line))), true);
  assert.match(qd.map(mods).join(" "), /Bistec/);
});

test("milanesa must not be replaced by rice as the filling", async () => {
  const order = await shadow([
    { text: "Una torta de pollo empanizado, con lechuga y todo." },
    { text: "Y una porción de arroz aparte." },
  ]);
  const torta = named(order.cart, /^sq-torta-/);
  assert.ok(torta);
  assert.match(mods(torta), /Milanesa/);
  assert.equal(order.cart.some((line: any) => /^sq-(?:qd-|quesadilla-)/.test(String(line.itemId))), false);
  assert.ok(order.cart.some((line: any) => /sides-arroz-rice/.test(String(line.itemId)) && !/frijol/.test(String(line.itemId))));
});

test("una orden after a question must not leave the enchiladas off", async () => {
  const order = await shadow([
    { text: "¿Tienen enchiladas hoy?" },
    { speaker: "staff", text: "Sí, tenemos." },
    { text: "Entonces una orden de tres de queso y tres de pollo." },
  ]);
  const line = named(order.cart, /enchiladas-orden/);
  assert.ok(line);
  assert.match(mods(line), /Queso/);
  assert.match(mods(line), /Pollo/);
});

test("media docena of tortillas must not ring a dozen", async () => {
  const order = await shadow([{ text: "Me pones media docena de tortillas de comal." }]);
  const line = order.cart.find((row: any) => /tortilla/.test(String(row.itemId)));
  assert.ok(line);
  assert.match(String(line.itemId), /6-x-tortilla-comal/);
  assert.doesNotMatch(String(line.itemId), /12-x/);
});

test("greeting words and food answers must not be saved as the name", () => {
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "Buenos días." },
    { speaker: "caller", text: "Buenos días. Al nombre de Rosa." },
  ])?.name, "Rosa");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Soy Reina." },
  ])?.name, "Reina");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Me llamo Dulce." },
  ])?.name, "Dulce");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Tu nombre?" },
    { speaker: "caller", text: "Pepper." },
  ])?.name, undefined);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "What name?" },
    { speaker: "caller", text: "Fresa." },
  ])?.name, undefined);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Hola, Marco." },
    { speaker: "caller", text: "¿A cómo está la horchata?" },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Eres tú, verdad, Domingo?" },
    { speaker: "caller", text: "Pero sí." },
  ])?.name, "Domingo");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "A nombre de Margarita." },
    { speaker: "staff", text: "Okay, give me a few minutes." },
  ])?.name, "Margarita");
});

test("a staff diminutive must not replace the name already used", () => {
  const heard = nameFromTranscriptInfo([
    { speaker: "staff", text: "Pedro." },
    { speaker: "caller", text: "Sí, bueno." },
    { speaker: "staff", text: "Okay, Pedrito." },
  ]);
  assert.equal(heard?.name, "Pedro");
});
