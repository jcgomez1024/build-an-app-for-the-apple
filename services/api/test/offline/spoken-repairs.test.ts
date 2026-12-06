import assert from "node:assert/strict";
import test from "node:test";
import { rewriteCallerText, shadowOrderFromTurns } from "../../src/call-scoring.ts";
import { nameFromAnswer, nameFromTranscript, nameFromTranscriptInfo } from "../../src/order-name.ts";
import { frozenPhoneMenu } from "../../src/phone-menu.ts";
import { aliasDrinkSquare, applySpokenRepairs } from "../../src/spoken-repairs.ts";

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
const mods = (line: any) => (line?.modifiers || []).map((mod: any) => String(mod.option)).join(" | ");
const ofKind = (order: any, re: RegExp) => (order.cart || []).filter((line: any) => re.test(String(line.itemId)));

test("a stated burrito size and meat split stay on those burritos", async () => {
  const order = await shadow([
    { text: "I would like five burritos." },
    { speaker: "staff", text: "Five, with everything?" },
    { text: "Large, yes." },
    { speaker: "staff", text: "Which meats?" },
    { text: "Two chicken and three steak." },
  ]);
  const burritos = ofKind(order, /^sq-burrito-/);
  const units = (meat: RegExp) => burritos.filter((line: any) => meat.test(mods(line))).reduce((n: number, line: any) => n + (line.quantity || 1), 0);
  assert.equal(units(/pollo|chicken/i), 2);
  assert.equal(units(/bistec|steak/i), 3);
  assert.equal(burritos.every((line: any) => /grande/i.test(mods(line))), true);
  assert.equal(burritos.some((line: any) => /deluxe/i.test(mods(line))), false);
});

test("a burrito with no size said does not get a regular modifier from the repair", async () => {
  const cart: any[] = [];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Un burrito de pollo, por favor." },
    { speaker: "staff", text: "Un burrito de pollo." },
  ], menu);
  const burrito = cart.find((line) => /burrito/.test(String(line.itemId)));
  if (burrito) assert.equal(/regular/i.test(mods(burrito)), false);
});

test("refusing a topping does not remove the dish", async () => {
  const order = await shadow([
    { text: "Dos tacos de pollo, por favor." },
    { speaker: "staff", text: "Con cebolla?" },
    { text: "Mejor no le pongas cebolla." },
  ]);
  assert.equal(ofKind(order, /^sq-taco-/).reduce((n: number, line: any) => n + (line.quantity || 1), 0) >= 1, true);
});

test("a question or a no does not add the onion and pepper side", async () => {
  const asked = await shadow([
    { text: "Do you have onions and peppers?" },
    { speaker: "staff", text: "Yes we do." },
    { text: "Okay, just one taco de pollo." },
  ]);
  assert.equal((asked.cart || []).some((line: any) => /cebolla y chiles asados/i.test(mods(line))), false);
  const denied = await shadow([
    { text: "One taco de pollo, no onions, no peppers." },
  ]);
  assert.equal((denied.cart || []).some((line: any) => /cebolla y chiles asados/i.test(mods(line))), false);
});

test("ordering onions and peppers still adds that side", async () => {
  const order = await shadow([
    { text: "One taco de pollo." },
    { speaker: "staff", text: "Anything else?" },
    { text: "Yes, three orders of onions and peppers." },
  ]);
  const side = (order.cart || []).find((line: any) => /cebolla y chiles asados/i.test(mods(line)));
  assert.ok(side);
  assert.equal(side.quantity, 3);
});

test("approved drink and meat aliases stay on one path", () => {
  assert.equal(aliasDrinkSquare("Oh, un square mejor."), rewriteCallerText("Oh, un square mejor."));
  assert.equal(aliasDrinkSquare("Do you have a square?"), "Do you have a square?");
  assert.match(rewriteCallerText("A grande burrito with ground beef."), /picadillo/i);
  assert.doesNotMatch(rewriteCallerText("A burrito with beef."), /picadillo/i);
  assert.match(rewriteCallerText("Una orden de pajitas."), /fajitas/i);
});

test("choosing one soda does not delete another soda already ordered", () => {
  const cart = [
    { itemId: menu.find((item) => /^sq-drink-pepsi-/i.test(item.id))?.id || "sq-drink-pepsi-KEEP01", quantity: 2, modifiers: [] },
    { itemId: menu.find((item) => /^sq-drink-sprite-/i.test(item.id))?.id || "sq-drink-sprite-KEEP02", quantity: 1, modifiers: [] },
  ];
  const before = cart.map((line) => line.itemId);
  applySpokenRepairs(cart, [{ speaker: "caller", text: "Two Pepsis and a Sprite." }], menu);
  assert.deepEqual(cart.map((line) => line.itemId), before);
  assert.equal(cart.every((line) => menu.some((item) => item.id === line.itemId) || /KEEP/.test(line.itemId)), true);
});

test("a repair never invents a drink id", () => {
  const cart: any[] = [];
  applySpokenRepairs(cart, [{ speaker: "caller", text: "Un square mejor, por favor." }], menu);
  for (const line of cart) assert.ok(menu.some((item) => item.id === line.itemId), line.itemId);
});

test("negated delivery is not delivery", async () => {
  const order = await shadow([
    { text: "No es para delivery, yo paso por ella." },
    { speaker: "staff", text: "Estamos en la calle Roble." },
    { text: "Un taco de pollo." },
  ]);
  assert.notEqual(order.fulfillment, "DELIVERY");
});

test("filler, a greeting, and an ordering phrase are not the name", () => {
  assert.equal(nameFromAnswer("Absolutely"), null);
  assert.equal(nameFromAnswer("Asi"), null);
  assert.equal(nameFromAnswer("Buenas"), null);
  assert.equal(nameFromAnswer("I'm so excited"), null);
  assert.equal(nameFromAnswer("Gonna put cheese on it"), null);
  assert.equal(nameFromAnswer("Ponerla en harina"), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "What name for the order?" },
    { speaker: "caller", text: "Four." },
  ]), null);
  assert.equal(nameFromAnswer("Cocina Elvis"), null);
  assert.equal(nameFromAnswer("No problem, bye"), null);
  assert.equal(nameFromAnswer("Dos ninos"), null);
  const turns = [
    { speaker: "staff" as const, text: "What name for the order?" },
    { speaker: "caller" as const, text: "Nia." },
    { speaker: "caller" as const, text: "Absolutely." },
  ];
  assert.equal(nameFromTranscriptInfo(turns)?.name, "Nia");
});

test("a phone number is not the name", () => {
  const heard = nameFromTranscriptInfo([
    { speaker: "staff", text: "Me das tu numero de telefono?" },
    { speaker: "caller", text: "555-0144." },
    { speaker: "staff", text: "A que nombre?" },
    { speaker: "caller", text: "Eh, mira, aqui, Nia." },
  ]);
  assert.equal(heard?.name, "Nia");
});

test("a sub-order label is not the ticket when another name is confirmed", () => {
  const heard = nameFromTranscriptInfo([
    { speaker: "caller", text: "La primera orden va a ser a nombre de Omar." },
    { speaker: "caller", text: "La otra orden va a ser para Luz." },
    { speaker: "caller", text: "Nada mas, esa orden lleva el nombre." },
    { speaker: "staff", text: "Nia." },
    { speaker: "caller", text: "Aja." },
  ]);
  assert.equal(heard?.name, "Nia");
});

test("a group count is not copied onto the first meat", () => {
  const cart = [{
    itemId: "sq-taco-TAR7L5",
    quantity: 4,
    modifiers: [
      { step: "(A) T Tortilla Options", option: "(TST) Taco Taquero / Street Taco" },
      { step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" },
    ],
  }];
  applySpokenRepairs(cart, [{ speaker: "caller", text: "Four tacos, three of pollo y one de steak." }], menu);
  const pollo = cart.filter((line) => /pollo|chicken/i.test(mods(line))).reduce((n, line) => n + (line.quantity || 1), 0);
  const steak = cart.filter((line) => /bistec|steak/i.test(mods(line))).reduce((n, line) => n + (line.quantity || 1), 0);
  assert.equal(pollo, 3);
  assert.equal(steak, 1);
});

test("an availability question does not leave that dish, and a call with no order stays empty", async () => {
  const asked = await shadow([
    { text: "¿Tienes gorditas?" },
    { speaker: "staff", text: "Sí, tenemos." },
    { text: "Ah, gracias. Bye." },
  ]);
  assert.equal((asked.cart || []).length, 0);
  const english = await shadow([
    { text: "Do you have burritos?" },
    { speaker: "staff", text: "Yes we do." },
    { text: "Thank you." },
  ]);
  assert.equal((english.cart || []).length, 0);
});

test("a sold-out dish is not added when the caller orders something else", async () => {
  const order = await shadow([
    { text: "¿Tienes menudo?" },
    { speaker: "staff", text: "No hay, se acabó." },
    { text: "Entonces dame dos tacos de pollo." },
  ]);
  assert.equal(ofKind(order, /menudo/).length, 0);
  assert.equal(ofKind(order, /^sq-taco-/).reduce((n: number, line: any) => n + (line.quantity || 1), 0) >= 1, true);
});

test("a verb or a question word is not the customer name", () => {
  for (const word of ["Puedes", "Puedo", "Tienes", "Quiero", "Quisiera", "Podemos"]) {
    const turns = [
      { speaker: "staff" as const, text: "¿A nombre de quién?" },
      { speaker: "caller" as const, text: word },
    ];
    assert.equal(nameFromTranscriptInfo(turns)?.name || null, null, word);
    assert.equal(nameFromTranscript(turns), null, word);
  }
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿A nombre de quién?" },
    { speaker: "caller", text: "Quiero, me llamo Nia." },
  ])?.name, "Nia");
  for (const phrase of ["Tres Tacos", "Two Tacos", "4 burritos"]) {
    assert.equal(nameFromAnswer(phrase), null, phrase);
    assert.equal(nameFromTranscriptInfo([
      { speaker: "staff", text: "¿Tu nombre?" },
      { speaker: "caller", text: phrase },
    ])?.name || null, null, phrase);
  }
});

test("a readback the caller accepts is still an order", () => {
  const keep = (caller: string) => {
    const cart = [{ itemId: "sq-taco-TAR7L5", quantity: 2, modifiers: [{ step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" }] }];
    applySpokenRepairs(cart, [
      { speaker: "staff", text: "Te tengo dos tacos de pollo." },
      { speaker: "caller", text: caller },
    ], menu);
    assert.equal(cart.length, 1, caller);
    assert.equal(cart[0].quantity, 2, caller);
  };
  keep("Va, así está.");
  keep("Lo de siempre.");
});

test("a polite question is not a delivery refusal", async () => {
  const order = await shadow([
    { text: "¿No me lo pueden mandar a la calle Roble 18?" },
    { speaker: "staff", text: "Sí, lo mandamos." },
    { text: "Un taco de pollo." },
  ]);
  assert.equal(order.fulfillment, "DELIVERY");
});

test("a drink swap keeps the new drink and drops the old one", () => {
  const pepsi = menu.find((item) => /^sq-drink-pepsi-/i.test(item.id));
  const sprite = menu.find((item) => /sprite/i.test(item.id) && /drink/i.test(item.id));
  assert.ok(pepsi && sprite);
  const cart = [{ itemId: pepsi!.id, quantity: 1, modifiers: [] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "A pepsi." },
    { speaker: "caller", text: "Actually a sprite instead." },
  ], menu);
  assert.equal(cart.some((line) => /pepsi/i.test(line.itemId)), false);
  assert.equal(cart.some((line) => /sprite/i.test(line.itemId)), true);
});

test("a courtesy no-hay and a missing option do not empty the order", () => {
  const taco = { itemId: "sq-taco-TAR7L5", quantity: 2, modifiers: [{ step: "(A) T Tortilla Options", option: "(TCO) Taco Comal / Homemade" }, { step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" }] };
  const idiom: any[] = [{ ...taco }];
  applySpokenRepairs(idiom, [
    { speaker: "caller", text: "Dos tacos de pollo." },
    { speaker: "staff", text: "No hay problema." },
  ], menu);
  assert.equal(idiom.length, 1);
  const choice: any[] = [{ ...taco }];
  applySpokenRepairs(choice, [
    { speaker: "caller", text: "Dos tacos de pollo." },
    { speaker: "staff", text: "No hay tortillas de harina, nomás de maíz." },
  ], menu);
  assert.equal(choice.length, 1);
  assert.equal(choice[0].itemId, taco.itemId);
});

test("ordering with voy a querer is not a pickup refusal", async () => {
  const order = await shadow([
    { text: "Voy a querer dos tacos de pollo, ¿me los pueden mandar a la calle Roble 18?" },
  ]);
  assert.equal(order.fulfillment, "DELIVERY");
});

test("scratch that replaces the drink without a fixed phrase", () => {
  const pepsi = menu.find((item) => /^sq-drink-pepsi-/i.test(item.id));
  const fanta = menu.find((item) => (item.aliases || []).some((alias: string) => String(alias).toLowerCase() === "fanta"));
  assert.ok(pepsi && fanta);
  const cart = [{ itemId: pepsi!.id, quantity: 1, modifiers: [] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "A pepsi." },
    { speaker: "caller", text: "Scratch that, make it a Fanta." },
  ], menu);
  assert.equal(cart.some((line) => line.itemId === pepsi!.id), false);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].itemId, fanta!.id);
  assert.equal(cart[0].quantity || 1, 1);
  assert.equal(menu.some((item) => item.id === cart[0].itemId), true);
});

test("square uses the menu squirt row and not a second copy of the old drink", () => {
  const pepsi = menu.find((item) => /^sq-drink-pepsi-/i.test(item.id));
  const squirt = menu.find((item) => (item.aliases || []).some((alias: string) => String(alias).toLowerCase() === "squirt"));
  assert.ok(pepsi && squirt);
  const cart = [{ itemId: pepsi!.id, quantity: 1, modifiers: [] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "A pepsi." },
    { speaker: "caller", text: "Oh, un square mejor." },
  ], menu);
  assert.equal(cart.some((line) => line.itemId === pepsi!.id), false);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].itemId, squirt!.id);
  assert.equal(cart[0].quantity || 1, 1);
  assert.equal(menu.some((item) => item.id === cart[0].itemId), true);
});

test("a staff-only name is not saved, and a confirmed question is", () => {
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Dos tacos de pollo." },
    { speaker: "staff", text: "Gracias, Lorenzo." },
  ])?.name || null, null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Dos tacos de pollo." },
    { speaker: "staff", text: "Muy bien, Mónica." },
  ])?.name || null, null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿Juan?" },
    { speaker: "caller", text: "Sí." },
  ])?.name, "Juan");
  assert.equal(nameFromAnswer("Carlos, perdón, Nia."), "Nia");
  assert.equal(nameFromAnswer("Kim, I mean Kimberly."), "Kimberly");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "Is this Kayla?" },
    { speaker: "caller", text: "Yes it is." },
  ])?.name, "Kayla");
  assert.equal(nameFromAnswer("Four."), null);
});

test("an item that sold out, with no other order, does not stay", () => {
  const cart: any[] = [{ itemId: "sq-quesadilla-HLT6CR", quantity: 1, modifiers: [{ step: "(B) Q Carnes / Meats", option: "Pollo / Chicken" }] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Me das una quesadilla de pollo." },
    { speaker: "staff", text: "Se terminó la masa, ya no hay." },
    { speaker: "caller", text: "Ah, bueno. Gracias." },
  ], menu);
  assert.equal(cart.length, 0);
  assert.equal(cart.unavailableOrder, true);
});

test("a steamed taco filling change stays one order and does not add plain tacos", async () => {
  const order = await shadow([
    { text: "Me das una orden de tacos al vapor, solo de queso." },
    { speaker: "staff", text: "Cinco de queso. ¿Algo más?" },
    { text: "Ponme dos tacos de prensado y tres de queso, en esa orden." },
  ]);
  const vapor = ofKind(order, /tacos-al-vapor/);
  assert.equal(vapor.length, 1);
  assert.equal(vapor[0].quantity || 1, 1);
  assert.match(mods(vapor[0]), /prensado/i);
  assert.match(mods(vapor[0]), /queso/i);
  assert.equal(ofKind(order, /^sq-taco-/).length, 0);
});

test("digo replaces the first meat", () => {
  const cart = [{
    itemId: "sq-taco-TAR7L5",
    quantity: 1,
    modifiers: [
      { step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" },
    ],
  }];
  applySpokenRepairs(cart, [{ speaker: "caller", text: "Un taco de pollo, digo, de steak." }], menu);
  assert.equal(cart.some((line) => /pollo|chicken/i.test(mods(line))), false);
  assert.equal(cart.some((line) => /bistec|steak/i.test(mods(line))), true);
});

test("choosing the plain fried quesadilla does not leave it deluxe", () => {
  const cart: any[] = [{
    itemId: "sq-qd-quesadilla-dorada-qd-deluxe-preparada-ZZAV3L",
    quantity: 2,
    modifiers: [
      { step: "(QD) Quesadilla Dorada options", option: "(QD) DELUXE Preparada" },
      { step: "(B) Q Carnes / Meats", option: "Bistec / Steak" },
    ],
  }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Two fried quesadillas, steak, the plain ones." },
    { speaker: "staff", text: "Deluxe?" },
    { speaker: "caller", text: "No. A small rice on the side." },
  ], menu);
  assert.equal(/deluxe|preparada/i.test(String(cart.find((line) => /quesadilla-dorada|sq-qd-/.test(String(line.itemId)))?.itemId)), false);
  assert.equal(cart.some((line) => /arroz|rice/.test(String(line.itemId)) && !/frijole|beans|grande/.test(String(line.itemId))), true);
});

test("answering regular to the foot question keeps that menudo count", () => {
  const cart: any[] = [{ itemId: "sq-menudo-con-pata-menudo-32oz-y-tortillas-4-JOVEZG", quantity: 1, modifiers: [] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Four menudos, please." },
    { speaker: "staff", text: "¿Con pata o regular?" },
    { speaker: "caller", text: "Regular." },
  ], menu);
  assert.equal(cart.filter((line) => /menudo/.test(String(line.itemId))).length, 1);
  const bowl = cart.find((line) => /menudo/.test(String(line.itemId)));
  assert.match(String(bowl.itemId), /menudo-con-tortillas/);
  assert.equal(bowl.quantity, 4);
});

test("counting earlier orders does not replace the quantity just asked for", () => {
  const cart: any[] = [{ itemId: "sq-quesadilla-HLT6CR", quantity: 6, modifiers: [{ step: "(B) Q Carnes / Meats", option: "Pollo / Chicken" }] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Add two chicken quesadillas." },
    { speaker: "caller", text: "I already had one, two, three, so that is six orders." },
  ], menu);
  assert.equal(cart[0].quantity, 2);
});

test("a name after a food word is kept, and a staff nickname or the word any is not", () => {
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Queso, de Paloma." },
  ])?.name, "Paloma");
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "Any, you want deluxe or regular?" },
    { speaker: "caller", text: "Regular." },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "Mike, you want a burrito?" },
    { speaker: "caller", text: "Yes, steak." },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "What name for the order?" },
    { speaker: "caller", text: "Any." },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "Listo, Kenzo." },
    { speaker: "caller", text: "Thanks." },
  ]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "That is all. Ah, Paloma." },
    { speaker: "staff", text: "What name for the order?" },
    { speaker: "caller", text: "Okay thanks." },
  ])?.name, "Paloma");
});

test("a taco already on the cart is not added again", () => {
  const cart: any[] = [{
    itemId: "sq-taco-TAR7L5",
    quantity: 1,
    modifiers: [
      { step: "B", option: "Carnitas / Pulled Pork" },
      { step: "A", option: "(TCO) Tortilla Comal / Homemade" },
    ],
  }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "And one taco de carnitas." },
    { speaker: "staff", text: "Comal, right?" },
    { speaker: "caller", text: "Yes." },
  ], menu);
  assert.equal(cart.filter((line) => /^sq-taco-/.test(String(line.itemId))).length, 1);
});

test("remembering a past order in the same breath as a new one keeps the cart", () => {
  const cart: any[] = [{ itemId: "sq-taco-TAR7L5", quantity: 2, modifiers: [{ step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" }] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "The last order was fine, and two tacos please." },
  ], menu);
  assert.equal(cart.some((line) => /taco/.test(String(line.itemId))), true);
});

test("asking whether chips and pico are available does not add them when staff says no", () => {
  const cart: any[] = [{ itemId: "sq-taco-TAR7L5", quantity: 1, modifiers: [{ step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" }] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "One chicken taco." },
    { speaker: "caller", text: "Do you have pico de gallo with chips?" },
    { speaker: "staff", text: "No, we don't have that today." },
  ], menu);
  assert.equal(cart.some((line) => /^sq-dips-/.test(String(line.itemId))), false);
});

test("a large rice already ordered is not joined by a small rice", () => {
  const cart: any[] = [
    { itemId: "sq-taco-TAR7L5", quantity: 2, modifiers: [{ step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" }] },
    { itemId: "sq-sides-grande-arroz-rice-QPUFQG", quantity: 1, modifiers: [] },
  ];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Two tacos and un arroz grande." },
  ], menu);
  assert.equal(cart.filter((line) => /arroz|rice/.test(String(line.itemId))).length, 1);
  assert.match(String(cart.find((line) => /arroz|rice/.test(String(line.itemId))).itemId), /grande/);
});

test("a meat staff said is gone is not added as a late taco", () => {
  const cart: any[] = [];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Do you have carnitas?" },
    { speaker: "staff", text: "No hay carnitas hoy." },
    { speaker: "caller", text: "Then one taco de carnitas." },
  ], menu);
  assert.equal(cart.filter((line) => /taco/.test(String(line.itemId)) && /carnitas/i.test(mods(line))).length, 0);
});

test("a sauce that is out does not remove the tacos already ordered", () => {
  const cart: any[] = [{
    itemId: "sq-taco-TAR7L5",
    quantity: 3,
    modifiers: [
      { step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" },
      { step: "(C)", option: "Medium Salsa Verde 2oz" },
    ],
  }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "Three chicken tacos." },
    { speaker: "staff", text: "No hay salsa verde." },
  ], menu);
  assert.equal(cart.filter((line) => /^sq-taco-/.test(String(line.itemId))).reduce((n, line) => n + (line.quantity || 1), 0), 3);
});

test("rice being out does not remove a torta that was ordered", () => {
  const cart: any[] = [{
    itemId: "sq-torta-4GNTTE",
    quantity: 1,
    modifiers: [{ step: "(C)", option: "Arroz / Rice" }, { step: "(B)", option: "Pollo / Chicken" }],
  }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "One chicken torta." },
    { speaker: "staff", text: "No hay arroz." },
  ], menu);
  assert.equal(cart.some((line) => /^sq-torta-/.test(String(line.itemId))), true);
});

test("sold-out wording removes only the meat that was named", () => {
  const phrases = [
    "Ya se acabó el pollo.",
    "Se nos acabó el pollo.",
    "Se terminó el pollo.",
    "No nos queda pollo.",
    "Ya no queda pollo.",
    "Está agotado el pollo.",
    "La carne de pollo está agotada.",
  ];
  for (const phrase of phrases) {
    const cart: any[] = [
      { itemId: "sq-torta-4GNTTE", quantity: 1, modifiers: [{ step: "(B)", option: "Pollo / Chicken" }] },
      { itemId: "sq-taco-TAR7L5", quantity: 2, modifiers: [{ step: "(B) T Carnes / Meats Opciones", option: "Alpastor / Roasted Pork" }] },
    ];
    applySpokenRepairs(cart, [
      { speaker: "caller", text: "A chicken torta and two pastor tacos." },
      { speaker: "staff", text: phrase },
    ], menu);
    assert.equal(cart.some((line) => /^sq-torta-/.test(String(line.itemId))), false, phrase);
    assert.equal(cart.filter((line) => /^sq-taco-/.test(String(line.itemId))).reduce((n, line) => n + (line.quantity || 1), 0), 2, phrase);
  }
});

test("repeating a staff address as a question is not the order name", () => {
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Two chicken tacos." },
    { speaker: "staff", text: "Luma, you want deluxe or regular?" },
    { speaker: "caller", text: "Regular. Luma?" },
  ]), null);
});

test("food that just finished cooking, or a denied shortage, stays on the cart", () => {
  const start = () => [
    { itemId: "sq-taco-TAR7L5", quantity: 2, modifiers: [{ step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" }] },
    { itemId: "sq-sides-arroz-rice-26S6E6", quantity: 1, modifiers: [] },
  ];
  for (const phrase of [
    "El pollo se terminó de cocinar, ya está listo.",
    "No se nos acaba el pollo, ¿quiere más?",
    "El arroz se terminó de cocinar.",
  ]) {
    const cart = start();
    applySpokenRepairs(cart, [
      { speaker: "caller", text: "Two chicken tacos and a rice." },
      { speaker: "staff", text: phrase },
    ], menu);
    assert.equal(cart.some((line) => /^sq-taco-/.test(String(line.itemId))), true, phrase);
    assert.equal(cart.some((line) => /arroz-rice/.test(String(line.itemId)) && !/frijole/.test(String(line.itemId))), true, phrase);
  }
  const gone: any[] = start();
  applySpokenRepairs(gone, [
    { speaker: "caller", text: "Two chicken tacos and a rice." },
    { speaker: "staff", text: "Ya se acabó el pollo." },
  ], menu);
  assert.equal(gone.some((line) => /^sq-taco-/.test(String(line.itemId))), false);
  assert.equal(gone.some((line) => /arroz-rice/.test(String(line.itemId))), true);
});

test("a later no replaces the name given first", () => {
  assert.equal(nameFromTranscriptInfo([
    { speaker: "staff", text: "¿A nombre de quién?" },
    { speaker: "caller", text: "Paloma." },
    { speaker: "staff", text: "Paloma, okay." },
    { speaker: "caller", text: "No, Luma." },
  ])?.name, "Luma");
});

test("me llevo and voy a querer are a new order even if the last one was fine", () => {
  const cart: any[] = [{ itemId: "sq-taco-TAR7L5", quantity: 2, modifiers: [{ step: "(B) T Carnes / Meats Opciones", option: "Pollo / Chicken" }] }];
  applySpokenRepairs(cart, [
    { speaker: "caller", text: "The previous order was fine, me llevo dos tacos de pollo." },
  ], menu);
  assert.equal(cart.some((line) => /taco/.test(String(line.itemId))), true);
  const again: any[] = [{ itemId: "sq-taco-TAR7L5", quantity: 1, modifiers: [{ step: "(B)", option: "Pollo / Chicken" }] }];
  applySpokenRepairs(again, [
    { speaker: "caller", text: "Last time was fine. Voy a querer dos tacos, and I need a torta." },
  ], menu);
  assert.equal(again.some((line) => /taco/.test(String(line.itemId))), true);
});

test("a count then a menu meat is not a name, and a staff address after the order is not either", () => {
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Tres, de Carnitas." }]), null);
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Queso, de Paloma." }])?.name, "Paloma");
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Queso, de Carnitas." }]), null);
  assert.equal(nameFromTranscriptInfo([
    { speaker: "caller", text: "Two fried quesadillas, steak." },
    { speaker: "staff", text: "Kenzo, you want deluxe or regular?" },
    { speaker: "caller", text: "Regular." },
  ]), null);
});
