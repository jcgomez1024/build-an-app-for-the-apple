import assert from "node:assert/strict";
import test from "node:test";
import { rewriteCallerText, shadowOrderFromTurns } from "../../src/call-scoring.ts";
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
const ids = (order: any) => (order.cart || []).map((line: any) => String(line.itemId));
const mods = (line: any) => (line?.modifiers || []).map((mod: any) => String(mod.option)).join(" | ");
const ofKind = (order: any, re: RegExp) => (order.cart || []).filter((line: any) => re.test(String(line.itemId)));

test("a counted burrito order keeps each meat, the stated size, and included toppings", async () => {
  const order = await shadow([
    { text: "Can I get four burritos?" },
    { speaker: "staff", text: "Four, with everything?" },
    { text: "Large." },
    { speaker: "staff", text: "What kind of meat?" },
    { text: "Three steak and one lengua." },
    { speaker: "staff", text: "Okay, three steak and one lengua." },
    { text: "That's it." },
  ]);
  const burritos = ofKind(order, /^sq-burrito-/);
  const units = (meat: RegExp) => burritos.filter((line: any) => meat.test(mods(line))).reduce((n: number, line: any) => n + (line.quantity || 1), 0);
  assert.equal(units(/bistec|steak/i), 3);
  assert.equal(units(/lengua/i), 1);
  assert.equal(burritos.every((line: any) => /grande/i.test(mods(line))), true);
  assert.equal(burritos.every((line: any) => /queso fresco/i.test(mods(line)) && /crema/i.test(mods(line))), true);
  assert.equal(burritos.some((line: any) => /deluxe/i.test(mods(line))), false);
});

test("four is not saved when nobody answered a name", async () => {
  const turns = [
    { speaker: "staff" as const, text: "What can I get for you?" },
    { speaker: "caller" as const, text: "Four burritos, large, with everything." },
    { speaker: "caller" as const, text: "Three steak and one lengua." },
  ];
  assert.equal(nameFromTranscriptInfo(turns), null);
});

test("onions and peppers ordered on their own are the grilled onion side", async () => {
  const order = await shadow([
    { text: "Two street tacos, steak." },
    { speaker: "staff", text: "Two street tacos. Anything else?" },
    { text: "And two orders of the onions and peppers, please." },
    { speaker: "staff", text: "Sure." },
  ]);
  const side = (order.cart || []).find((line: any) => /cebolla y chiles asados/i.test(mods(line)));
  assert.ok(side);
  assert.equal(side.quantity, 2);
});

test("ground beef is picadillo and pajitas are fajitas", () => {
  assert.match(rewriteCallerText("One grande burrito with ground beef."), /picadillo/i);
  assert.doesNotMatch(rewriteCallerText("A burrito with beef."), /picadillo/i);
  assert.match(rewriteCallerText("Una orden de pajitas de pollo."), /fajitas/i);
  assert.equal(rewriteCallerText("The square box by the door."), "The square box by the door.");
  assert.match(rewriteCallerText("Oh, un square mejor."), /squirt/i);
});

test("a phone answer and the word telefono are not the order name", () => {
  const turns = [
    { speaker: "staff" as const, text: "Me das tu numero de Telefono, por favor." },
    { speaker: "caller" as const, text: "Claro, es 555-0100." },
    { speaker: "staff" as const, text: "A que nombre seria la orden?" },
    { speaker: "caller" as const, text: "Eh, mira, aqui, Camilo." },
  ];
  const heard = nameFromTranscriptInfo(turns);
  assert.equal(heard?.name, "Camilo");
  assert.notEqual(heard?.name, "Telefono");
});

test("a question about toppings is not a name", () => {
  const turns = [
    { speaker: "caller" as const, text: "Que es lo que le ponen?" },
    { speaker: "staff" as const, text: "Lechuga y crema." },
    { speaker: "caller" as const, text: "No, seria todo." },
  ];
  assert.equal(nameFromTranscriptInfo(turns), null);
});

test("a sub-order label is not the ticket name when another name is confirmed", () => {
  const heard = nameFromTranscriptInfo([
    { speaker: "caller", text: "La primera orden va a ser a nombre de Kevin." },
    { speaker: "caller", text: "La otra orden va a ser para Jose." },
    { speaker: "caller", text: "Nada mas, esa orden lleva el nombre." },
    { speaker: "staff", text: "Elvira. Perfecto." },
    { speaker: "caller", text: "Aja." },
  ]);
  assert.equal(heard?.name, "Elvira");
  assert.notEqual(heard?.name, "Kevin");
});

test("two fried quesadilla meats both stay, and beans stay on a quesitorta", async () => {
  const both = await shadow([
    { text: "Me pones dos quesadillas de bistec en masa doradas deluxe." },
    { speaker: "staff", text: "Algo mas?" },
    { text: "Y dos quesadillas de picadillo doradas deluxe tambien." },
    { speaker: "staff", text: "Listo." },
  ]);
  const deluxe = ofKind(both, /qd-deluxe/);
  assert.equal(deluxe.some((line: any) => /bistec|steak/i.test(mods(line)) && line.quantity === 2), true);
  assert.equal(deluxe.some((line: any) => /picadillo/i.test(mods(line)) && line.quantity === 2), true);

  const torta = await shadow([
    { text: "Me pones dos tortas de bistec con frijol, dos quesitortas, perdon." },
    { speaker: "staff", text: "Dos quesitortas de que?" },
    { text: "Bistec con frijol." },
    { speaker: "staff", text: "Okay, Zulema, verdad?" },
    { text: "Si." },
  ]);
  const lines = ofKind(torta, /^sq-torta-/);
  assert.equal(lines.length > 0, true);
  assert.equal(lines.every((line: any) => /\(QTO\)/.test(mods(line))), true);
  assert.equal(lines.every((line: any) => /con frijoles/i.test(mods(line))), true);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "Okay, Zulema, verdad?" },
    { speaker: "caller", text: "Si." },
  ])?.name, "Zulema");
});

test("a declined dish does not stay, and the next dish does", async () => {
  const order = await shadow([
    { text: "Me puedes preparar dos tortas de milanesa?" },
    { speaker: "staff", text: "Con todo, verdad?" },
    { text: "No, no me convence." },
    { text: "Me preparas un burrito de bistec." },
    { speaker: "staff", text: "Okay." },
  ]);
  assert.equal(ids(order).some((id: string) => id.startsWith("sq-torta-")), false);
  const burrito = ofKind(order, /^sq-burrito-/);
  assert.equal(burrito.length, 1);
  assert.match(mods(burrito[0]), /bistec|steak/i);
});

test("a later meat in the same quesadilla list is not dropped or doubled", async () => {
  const order = await shadow([
    { text: "Me da dos quesadillas de lengua de maiz y una de tripa." },
    { speaker: "staff", text: "Dos de lengua y una de tripa, de comal." },
    { text: "Si." },
  ]);
  const rows = ofKind(order, /^sq-quesadilla-/);
  const units = (meat: RegExp) => rows.filter((line: any) => meat.test(mods(line))).reduce((n: number, line: any) => n + (line.quantity || 1), 0);
  assert.equal(units(/lengua/i), 2);
  assert.equal(units(/tripa/i), 1);
});
