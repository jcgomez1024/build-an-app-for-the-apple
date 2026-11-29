import assert from "node:assert/strict";
import test from "node:test";
import { shadowOrderFromTurns } from "../../src/call-scoring.ts";
import { frozenPhoneMenu } from "../../src/phone-menu.ts";
import { nameFromTranscriptInfo } from "../../src/order-name.ts";
import { addressesIn, detectAddress } from "../../src/delivery.ts";

const menu = frozenPhoneMenu();
const run: any = async () => ({ actions: [], reply: "" });
run.menu = () => menu;

async function order(lines: Array<[string, string]>) {
  const turns = lines.map(([speaker, text], n) => ({ speaker, text, language: "es", start: n, end: n + 1 }));
  return shadowOrderFromTurns(turns as any, run) as any;
}
const opts = (line: any) => (line?.modifiers || []).map((mod: any) => String(mod.option)).join(" | ");

test("an agreed gordita stays on the cart", async () => {
  const result = await order([
    ["caller", "Quiero cuatro gorditas de costilla."],
    ["staff", "Cuatro gorditas de costilla, ¿verdad?"],
    ["caller", "Sí, así es."],
  ]);
  const line = (result.cart || []).find((row: any) => /gordita/.test(String(row.itemId)));
  assert.ok(line);
  assert.equal(line.quantity, 4);
  assert.match(opts(line), /Costilla/);
  assert.equal(result.noOrder, undefined);
});

test("a repeated readback does not add a second taco line", async () => {
  const result = await order([
    ["caller", "Dame dos tacos de harina de lengua."],
    ["staff", "Dos tacos de harina de lengua."],
    ["caller", "Sí, dos tacos de harina de lengua."],
  ]);
  const tacos = (result.cart || []).filter((row: any) => /^sq-taco-/.test(String(row.itemId)));
  assert.equal(tacos.length, 1);
  assert.equal(tacos[0].quantity, 2);
});

test("a question about an item adds nothing", async () => {
  const result = await order([
    ["caller", "¿Tienen horchata?"],
    ["staff", "Sí, tenemos horchata."],
    ["caller", "¿Qué trae el mole?"],
  ]);
  assert.equal((result.cart || []).length, 0);
});

test("regular after a pata question is not con pata and is not an empty order", async () => {
  const result = await order([
    ["caller", "Un menudo, por favor."],
    ["staff", "¿Lo prefiere con pata, o regular?"],
    ["caller", "Regular."],
    ["staff", "Un menudo regular."],
    ["caller", "Sí."],
  ]);
  assert.equal(result.noOrder, undefined);
  assert.equal((result.cart || []).length, 1);
  assert.match(String(result.cart[0].itemId), /menudo/);
  assert.doesNotMatch(String(result.cart[0].itemId), /con-pata/);
});

test("a flour answer updates the quesadilla instead of adding a second line", async () => {
  const result = await order([
    ["caller", "Dos quesadillas de pollo."],
    ["staff", "¿De comal o de harina?"],
    ["caller", "De harina."],
  ]);
  const lines = (result.cart || []).filter((row: any) => /quesadilla/.test(String(row.itemId)));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].quantity, 2);
  assert.match(opts(lines[0]), /Harina|Flour/);
  assert.match(opts(lines[0]), /Pollo/);
});

test("an opening total is split across the meats that follow", async () => {
  const result = await order([
    ["caller", "Cinco quesadillas en total."],
    ["caller", "Una de pastor, una de pollo y tres de lengua."],
  ]);
  const lines = (result.cart || []).filter((row: any) => /quesadilla/.test(String(row.itemId)));
  const qty = (meat: RegExp) => lines.filter((line: any) => meat.test(opts(line))).reduce((sum: number, line: any) => sum + line.quantity, 0);
  assert.equal(qty(/pastor/i), 1);
  assert.equal(qty(/pollo/i), 1);
  assert.equal(qty(/lengua/i), 3);
  assert.equal(lines.reduce((sum: number, line: any) => sum + line.quantity, 0), 5);
});

test("a count does not carry onto the next dish", async () => {
  const result = await order([["caller", "Dos tacos de comal de pollo y una quesadilla de bistec."]]);
  const taco = (result.cart || []).find((row: any) => /^sq-taco-/.test(String(row.itemId)));
  const quesadilla = (result.cart || []).find((row: any) => /^sq-quesadilla-/.test(String(row.itemId)));
  assert.equal(taco?.quantity, 2);
  assert.equal(quesadilla?.quantity, 1);
  assert.match(opts(quesadilla), /Bistec/);
});

test("bistec con chorizo stays one quesadilla", async () => {
  const result = await order([["caller", "Una quesadilla de comal de bistec con chorizo."]]);
  const lines = result.cart || [];
  assert.equal(lines.length, 1);
  assert.match(opts(lines[0]), /Bistec/);
  assert.match(opts(lines[0]), /Chorizo/);
});

test("a meat answer fills the empty taco", async () => {
  const result = await order([
    ["caller", "Dos tacos de comal."],
    ["staff", "¿De qué carne?"],
    ["caller", "De tripa."],
  ]);
  const taco = (result.cart || []).find((row: any) => /^sq-taco-/.test(String(row.itemId)));
  assert.equal(taco?.quantity, 2);
  assert.match(opts(taco), /Tripa/);
});

test("an agreed sope keeps the count and the meat", async () => {
  const result = await order([
    ["caller", "Dame cuatro sopes de costilla."],
    ["staff", "Cuatro sopes de costilla."],
    ["caller", "Sí."],
  ]);
  const line = (result.cart || []).find((row: any) => /sope/.test(String(row.itemId)));
  assert.ok(line);
  assert.equal(line.quantity, 4);
  assert.match(opts(line), /Costilla/);
  assert.equal(result.noOrder, undefined);
});

test("a delivery address keeps the apartment and leaves the phone out", async () => {
  const result = await order([
    ["caller", "Para entregar a domicilio."],
    ["caller", "Es el 1482 de la calle Magnolia, apartamento 4B."],
    ["staff", "1482 Magnolia, apartamento 4B."],
    ["caller", "Sí, correcto. Mi número es 614 555 0199."],
  ]);
  const address = String(result.address || "");
  assert.match(address, /1482/);
  assert.match(address, /Magnolia/i);
  assert.match(address, /4b/i);
  assert.doesNotMatch(address, /614|555|0199/);
});

test("taquitos keep the second meat in the same sentence", async () => {
  const result = await order([["caller", "Seis taquitos de cabeza y dos de lengua."]]);
  const tacos = (result.cart || []).filter((row: any) => /^sq-taco-/.test(String(row.itemId)));
  const qty = (meat: RegExp) => tacos.filter((line: any) => meat.test(opts(line))).reduce((sum: number, line: any) => sum + line.quantity, 0);
  assert.equal(qty(/Cabeza/), 6);
  assert.equal(qty(/Lengua/), 2);
});

test("a tortilla said for another dish does not move onto the taquitos", async () => {
  const result = await order([["caller", "Tres taquitos de lengua y una quesadilla de harina de pollo."]]);
  const taco = (result.cart || []).find((row: any) => /^sq-taco-/.test(String(row.itemId)) && /Lengua/.test(opts(row)));
  const quesadilla = (result.cart || []).find((row: any) => /quesadilla/.test(String(row.itemId)) && /Pollo/.test(opts(row)));
  assert.ok(taco);
  assert.equal(taco.quantity, 3);
  assert.doesNotMatch(opts(taco), /Harina|Flour/);
  assert.ok(quesadilla);
  assert.match(opts(quesadilla), /Harina|Flour/);
});

test("a yes to the taquero question takes the taquitos off hold", async () => {
  const result = await order([
    ["caller", "Dos taquitos de costilla."],
    ["staff", "¿Los quieres taqueros?"],
    ["caller", "Sí."],
  ]);
  const taco = (result.cart || []).find((row: any) => /^sq-taco-/.test(String(row.itemId)));
  assert.equal(taco?.quantity, 2);
  assert.match(opts(taco), /Street|Taquero/);
  assert.equal((taco?.elviNotes || []).some((note: string) => /tortilla/i.test(note)), false);
});

test("live name and address callers stay on the 17bcf7e result", () => {
  assert.equal(nameFromTranscriptInfo([{ speaker: "staff", text: "¿A nombre de quién?" }, { speaker: "caller", text: "Hola, Fermín." }] as any), null);
  assert.equal(nameFromTranscriptInfo([{ speaker: "staff", text: "¿Su nombre?" }, { speaker: "caller", text: "Mande, Fermín." }] as any), null);
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Me llamo Fermín." }] as any)?.name, "Fermín");
  assert.equal(nameFromTranscriptInfo([{ speaker: "caller", text: "Un taco de pastor." }, { speaker: "staff", text: "Oye, Luis, ¿ya está el pedido?" }] as any)?.name, "Luis");
  assert.deepEqual(addressesIn("Es el 1482 de la calle Magnolia, apartamento 4B."), []);
  assert.equal(detectAddress([{ speaker: "caller", text: "123 Main St apt 2", start: 1 }] as any).address?.full, "123 Main St Apt 2");
});

test("a greeting before a name keeps the name on the shadow order", async () => {
  const hola = await order([["caller", "Un taco de pollo."], ["staff", "¿A nombre de quién?"], ["caller", "Hola, Fermín."]]);
  assert.equal(hola.customerName, undefined);
  const mande = await order([["caller", "Un taco de pollo."], ["staff", "¿Su nombre?"], ["caller", "Mande, Fermín."]]);
  assert.equal(mande.customerName, "Fermín");
});

test("a filler does not replace a name already given", async () => {
  const result = await order([
    ["caller", "Un taco de pastor."],
    ["caller", "Me llamo Nuria."],
    ["staff", "Nuria, muy bien."],
    ["caller", "Muchísimas gracias, ponga eso."],
  ]);
  assert.equal(result.customerName, "Nuria");
  const place = await order([
    ["caller", "Un taco de pastor."],
    ["caller", "Me llamo Carlos."],
    ["staff", "¿A nombre de quién?"],
    ["caller", "Allá en Carlos."],
  ]);
  assert.equal(place.customerName, "Carlos");
  const askedAfter = await order([
    ["caller", "Me llamo Carlos."],
    ["staff", "¿Su nombre?"],
    ["caller", "Oscar."],
  ]);
  assert.equal(askedAfter.customerName, "Oscar");
});

test("a bare count answers the staff question", async () => {
  const result = await order([
    ["staff", "¿Cuántas gorditas de pollo?"],
    ["caller", "Cuatro."],
    ["caller", "Sí."],
  ]);
  const line = (result.cart || []).find((row: any) => /gordita/.test(String(row.itemId)));
  assert.ok(line);
  assert.equal(line.quantity, 4);
  assert.match(opts(line), /Pollo/);
});

test("a milanesa platillo with the tortilla and side answered is not empty", async () => {
  const result = await order([
    ["caller", "Un platillo de milanesa."],
    ["staff", "¿Con tortillas de comal?"],
    ["caller", "Sí, de comal."],
    ["staff", "¿Arroz y frijoles?"],
    ["caller", "Sí."],
  ]);
  const line = (result.cart || []).find((row: any) => /platillo-de-guisado/.test(String(row.itemId)));
  assert.ok(line);
  assert.match(opts(line), /Corn/);
  assert.match(opts(line), /Arroz/);
  assert.match(opts(line), /Milanesa/);
  assert.equal((line.elviNotes || []).some((note: string) => /^milanesa$/i.test(note)), false);
});

test("de queso closes the enchilada option", async () => {
  const result = await order([
    ["caller", "Dos enchiladas."],
    ["staff", "¿De queso o de pollo?"],
    ["caller", "De queso."],
  ]);
  const line = (result.cart || []).find((row: any) => /enchilada/.test(String(row.itemId)));
  assert.ok(line);
  assert.match(opts(line), /Queso/);
  assert.equal(line.validation, undefined);
  assert.equal((line.elviNotes || []).some((note: string) => /confirmar/i.test(note)), false);
});

test("taquitos do not take the tortilla of the other tacos", async () => {
  const result = await order([["caller", "Tres taquitos de cabeza y dos tacos de harina de pollo."]]);
  const cabeza = (result.cart || []).find((row: any) => /^sq-taco-/.test(String(row.itemId)) && /Cabeza/.test(opts(row)));
  const pollo = (result.cart || []).find((row: any) => /^sq-taco-/.test(String(row.itemId)) && /Pollo/.test(opts(row)));
  assert.equal(cabeza?.quantity, 3);
  assert.doesNotMatch(opts(cabeza), /Harina|Flour/);
  assert.equal(pollo?.quantity, 2);
  assert.match(opts(pollo), /Harina|Flour/);
});

test("horchata stays horchata, fried stays off comal, and burrito con todo is the fillings", async () => {
  const drink = await order([["caller", "Quiero una agua de horchata."]]);
  assert.match(String(drink.cart[0]?.itemId), /horchata/);
  assert.doesNotMatch(String(drink.cart[0]?.itemId), /water|embotellada|bottle/);
  const fried = await order([["caller", "Una quesadilla frita de pollo."]]);
  assert.match(String(fried.cart[0]?.itemId), /dorada/);
  assert.doesNotMatch(String(fried.cart[0]?.itemId), /^sq-quesadilla-/);
  const burrito = await order([["caller", "Un burrito de carne asada con todo."]]);
  const line = burrito.cart[0];
  assert.match(String(line.itemId), /burrito/);
  assert.match(opts(line), /Arroz/);
  assert.match(opts(line), /Frijoles/);
  assert.doesNotMatch(opts(line), /DELUXE|\+\$0\.75/);
});

test("a kitchen shout is not the order name, and a confirmed name stays", async () => {
  const shouted = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿A nombre de quién?"],
    ["caller", "Gracias."],
    ["staff", "Oye, Luis, ¿ya está el pedido?"],
  ]);
  assert.notEqual(shouted.customerName, "Luis");
  assert.notEqual(shouted.customerName, "Gracias");
  const named = await order([
    ["caller", "Dos tacos de pollo."],
    ["caller", "Para entregar, 1482 de la calle Magnolia."],
    ["staff", "¿A nombre de quién?"],
    ["caller", "Ramiro."],
    ["staff", "Ramiro, muy bien."],
    ["staff", "Oye, Luis, ¿ya está el pedido?"],
  ]);
  assert.equal(named.customerName, "Ramiro");
});

test("a greeting word is a name only when it is a person's name, and a no-order call has none", async () => {
  const fermin = await order([["caller", "Hola, Fermín."], ["caller", "Un taco de pastor."]]);
  assert.equal(fermin.customerName, undefined);
  const leaks = ["Tienen", "Tengo", "Necesito", "Perdón", "Podría", "Vamos", "Estoy", "Cuánto", "Ahorita", "Mañana", "Entonces", "Pues", "Oiga", "Hello", "Please", "Orden", "Nuevo", "Llevar", "Recoger", "Hoy", "Delivery", "Pickup", "Nosotros", "Comer", "También", "Quisiera", "Correcto", "Porque"];
  for (const word of leaks) {
    for (const frame of [`Hola, ${word}.`, `Mande, ${word}.`]) {
      const junk = await order([["caller", frame], ["caller", "Un taco de pastor."]]);
      assert.notEqual(junk.customerName, word, frame);
    }
  }
  const soyNuria = await order([["caller", "Soy Nuria."], ["caller", "Un taco de pastor."]]);
  assert.equal(soyNuria.customerName, "Nuria");
  const paraDelivery = await order([["caller", "Es para delivery."], ["caller", "Un taco de pastor."]]);
  assert.notEqual(paraDelivery.customerName, "Delivery");
  const asking = await order([["caller", "Hola, Fermín."], ["caller", "¿Tienen mole?"]]);
  assert.equal(asking.customerName, undefined);
});

test("a name volunteered with an explicit cue is the order name", async () => {
  const hi = await order([["caller", "Hi, this is Marcus, two tacos de pollo."]]);
  assert.equal(hi.customerName, "Marcus");
  const asked = await order([
    ["caller", "Two tacos de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Marcus."],
  ]);
  assert.equal(asked.customerName, "Marcus");
  const fragment = await order([["caller", "Un taco de pollo."], ["caller", "That S."]]);
  assert.equal(fragment.customerName, undefined);
});

test("a cue word is not the name, and a short real name still is", async () => {
  const leaks = ["It's okay.", "It's the same.", "It's for pickup.", "Yes, it's correct.", "It's a large order.", "This is correct.", "It's fine."];
  for (const cue of leaks) {
    const junk = await order([["caller", "Un taco de pastor."], ["caller", cue]]);
    assert.ok(!/^(?:It's|Its|This|For|Okay|Same|Pickup|Correct|Fine|Large|Order)$/.test(String(junk.customerName || "")), cue);
  }
  for (const [cue, expect] of [["Sal.", "Sal"], ["Ed.", "Ed"], ["Dan.", "Dan"], ["Al.", "Al"], ["Will.", "Will"], ["Tomás.", "Tomás"]]) {
    const named = await order([
      ["caller", "Un taco de pollo."],
      ["staff", "¿Su nombre?"],
      ["caller", cue],
    ]);
    assert.equal(named.customerName, expect, cue);
  }
  const unclear = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "It's okay."],
  ]);
  assert.equal(unclear.customerName, undefined);
});

test("a volunteered name is kept, and a greeting alone is not", async () => {
  const unasked = await order([["caller", "Hi, this is Rosa, four steak tacos on corn tortilla."]]);
  assert.equal(unasked.customerName, "Rosa");
  const para = await order([["caller", "Cuatro tacos de asada para Lupita y para Pedro."]]);
  assert.equal(para.customerName, "Lupita y Pedro");
  const greeted = await order([["caller", "Hola, Karen."], ["caller", "Un taco de pollo."]]);
  assert.equal(greeted.customerName, undefined);
  const hey = await order([["caller", "Hey, Karen."], ["caller", "Un burrito de pollo."]]);
  assert.equal(hey.customerName, undefined);
  const karen = await order([
    ["caller", "Hola, Karen."],
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre para la orden?"],
    ["caller", "Karen."],
  ]);
  assert.equal(karen.customerName, "Karen");
  for (const name of ["Vincent", "Brent", "Marco", "Nena", "Vivian", "Javier", "Irving", "Shelly"]) {
    const named = await order([
      ["caller", "Un burrito de pollo."],
      ["staff", "¿Su nombre?"],
      ["caller", name + "."],
    ]);
    assert.equal(named.customerName, name, name);
  }
  const full = await order([
    ["caller", "Una gordita de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "María de los Ángeles."],
  ]);
  assert.equal(full.customerName, "María de los Ángeles");
  const group = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿A nombre de quién?"],
    ["caller", "Lupita y Pedro."],
  ]);
  assert.equal(group.customerName, "Lupita y Pedro");
  assert.notEqual(group.customerName, "Lupita");
  assert.notEqual(group.customerName, "Pedro");
  const dish = await order([
    ["caller", "Una horchata."],
    ["staff", "¿Su nombre?"],
    ["caller", "Horchata."],
  ]);
  assert.equal(dish.customerName, undefined);
  const pay = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Zelle."],
  ]);
  assert.equal(pay.customerName, undefined);
  const card = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Con tarjeta."],
  ]);
  assert.notEqual(card.customerName, "Tarjeta");
  const used = await order([
    ["caller", "Quiero una pizza y un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Pizza."],
  ]);
  assert.equal(used.customerName, undefined);
  const blank = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "It's okay."],
  ]);
  assert.equal(blank.customerName, undefined);
});

test("a name question is recognized, and the answer is kept whole", async () => {
  const asks = [
    "¿Nombre?",
    "Name?",
    "¿Cómo te llamas?",
    "¿Para quién va a ser?",
    "¿Quién la recoge?",
    "¿Quién eres?",
    "¿Con quién hablo?",
    "¿Apellido?",
    "Last name?",
    "What's the name?",
    "Who's it for?",
    "Under what name?",
    "Name for your order?",
    "Can I get a name?",
    "Who's picking it up?",
  ];
  for (const ask of asks) {
    const named = await order([
      ["caller", "Un burrito de pollo."],
      ["staff", ask],
      ["caller", "Nayeli."],
    ]);
    assert.equal(named.customerName, "Nayeli", ask);
  }
  const dish = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Cómo se llama ese platillo?"],
    ["caller", "Mole."],
  ]);
  assert.equal(dish.customerName, undefined);
  const later = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Sí."],
    ["caller", "Percival."],
  ]);
  assert.equal(later.customerName, "Percival");
  const correct = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "No, de Rocío."],
  ]);
  assert.equal(correct.customerName, "Rocío");
  const thanks = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Thanks Karen, it's Percival."],
  ]);
  assert.equal(thanks.customerName, "Percival");
  const hey = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Hey, Ander."],
  ]);
  assert.equal(hey.customerName, undefined);
  const spelled = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Eesha, two Es."],
  ]);
  assert.equal(spelled.customerName, "Eesha");
  const letters = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "I A N Ian."],
  ]);
  assert.notEqual(letters.customerName, "I A N Ian");
  assert.equal(letters.customerName, "Ian");
  const read = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Jalino."],
    ["staff", "Chalino, ¿verdad?"],
    ["caller", "Sí."],
  ]);
  assert.equal(read.customerName, "Chalino");
  const restated = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "De José."],
    ["staff", "Josue. Muy bien, dame unos quince minutos."],
  ]);
  assert.equal(restated.customerName, "Josue");
  const doubled = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "Can I get a name?"],
    ["caller", "Nope, that'll be it. Esha,"],
    ["caller", "two Es, two Es S H A."],
  ]);
  assert.equal(doubled.customerName, "Eesha");
  const stutter = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "Al nombre de Luis, ¿verdad?"],
    ["caller", "No, de, de, de, de Martín."],
  ]);
  assert.equal(stutter.customerName, "Martín");
  const repeatedCue = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Al nombre de quién?"],
    ["caller", "A nombre, a nombre de Gustavo."],
  ]);
  assert.equal(repeatedCue.customerName, "Gustavo");
  const dishCheck = await order([
    ["caller", "Dos tacos."],
    ["staff", "Taqueros, ¿verdad?"],
    ["caller", "Sí, por favor."],
  ]);
  assert.equal(dishCheck.customerName, undefined);
  const number = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿A qué nombre sería la orden?"],
    ["caller", "One."],
  ]);
  assert.equal(number.customerName, undefined);
  const saidEarlier = await order([
    ["caller", "Un taco de pollo para Martín."],
    ["staff", "¿Su nombre?"],
    ["caller", "Martín."],
  ]);
  assert.equal(saidEarlier.customerName, "Martín");
  const spelledOut = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "Can I get your name?"],
    ["caller", "Joe."],
    ["caller", "J O E L."],
    ["staff", "Jane, okay, Joey."],
  ]);
  assert.equal(spelledOut.customerName, "Joel");
  const aside = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Me daría el nombre para su orden?"],
    ["staff", "Hoy dijimos delivery, ¿verdad?"],
    ["caller", "Héctor."],
  ]);
  assert.equal(aside.customerName, "Héctor");
  const different = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿A qué nombre sería la orden?"],
    ["caller", "A nombre de Carlos."],
    ["staff", "Pablo, muy bien."],
  ]);
  assert.equal(different.customerName, "Carlos");
  const accent = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Noé."],
    ["staff", "Noe. Muy bien, Noe."],
  ]);
  assert.equal(accent.customerName, "Noé");
  const accepted = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "Can I get your name for the order?"],
    ["caller", "Nikki?"],
    ["staff", "Nicky?"],
    ["caller", "Yes."],
  ]);
  assert.equal(accepted.customerName, "Nicky");
  const mine = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "My name's Sean."],
  ]);
  assert.equal(mine.customerName, "Sean");
  const ryan = await order([
    ["caller", "Four steak quesadillas."],
    ["staff", "Give me your name, please."],
    ["caller", "Nope. Ryan."],
    ["caller", "My name's Sean, so it'll be under Ryan."],
  ]);
  assert.equal(ryan.customerName, "Ryan");
  const quentin = await order([
    ["caller", "Two tacos."],
    ["staff", "Name on the order?"],
    ["caller", "Quentin."],
    ["caller", "It's for Desmond."],
  ]);
  assert.equal(quentin.customerName, "Quentin");
  const anselmo = await order([["caller", "Ay Karen, a nombre de Anselmo."], ["caller", "Un taco de pollo."]]);
  assert.equal(anselmo.customerName, "Anselmo");
  const priced = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Winifred, ¿cuánto va a ser?"],
  ]);
  assert.equal(priced.customerName, "Winifred");
  const usted = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Cómo se llama usted?"],
    ["caller", "Winifred."],
  ]);
  assert.equal(usted.customerName, "Winifred");
  const under = await order([
    ["caller", "Dos tacos de pollo."],
    ["staff", "What name should I put it under?"],
    ["caller", "Winifred."],
  ]);
  assert.equal(under.customerName, "Winifred");
  const afterOrder = await order([["caller", "Two tacos de pollo for Winifred."]]);
  assert.equal(afterOrder.customerName, "Winifred");
  const garbled = ["¿Cuánto res?", "¿Cómo?", "¿Cuánto es?", "What?", "Sorry?", "Correct.", "Heavy."];
  for (const cue of garbled) {
    const junk = await order([["caller", "Un taco de pollo."], ["staff", "¿Su nombre?"], ["caller", cue]]);
    assert.equal(junk.customerName, undefined, cue);
  }
  const phrases = ["Es mi esposa.", "Para mi hijo.", "Es para encargar.", "Sería todo.", "This is it.", "Yo otra vez.", "My wife.", "Comer aquí."];
  for (const cue of phrases) {
    const junk = await order([["caller", cue], ["caller", "Un taco de pollo."]]);
    assert.equal(junk.customerName, undefined, cue);
  }
  const cues = await order([["caller", "Ponlo a nombre de Herminia."]]);
  assert.equal(cues.customerName, "Herminia");
  const esName = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Es Gabriel."],
  ]);
  assert.equal(esName.customerName, "Gabriel");
  const repeated = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Cristian."],
    ["staff", "Christian, muy bien."],
    ["caller", "Cristian."],
  ]);
  assert.equal(repeated.customerName, "Cristian");
  const surname = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Oscar."],
    ["staff", "¿Apellido?"],
    ["caller", "Martínez."],
  ]);
  assert.equal(surname.customerName, "Oscar Martínez");
  const deGroup = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Para quién?"],
    ["caller", "Nayeli y de Anacleto."],
  ]);
  assert.equal(deGroup.customerName, "Nayeli y Anacleto");
  const pair = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Para quién?"],
    ["caller", "Itzel y para Rigoberto."],
  ]);
  assert.equal(pair.customerName, "Itzel y Rigoberto");
  const both = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Nayeli and Anacleto."],
  ]);
  assert.equal(both.customerName, "Nayeli and Anacleto");
  for (const word of ["Rocío", "Rosario"]) {
    const named = await order([
      ["caller", "Un burrito de pollo."],
      ["staff", "¿Su nombre?"],
      ["caller", `${word}.`],
    ]);
    assert.equal(named.customerName, word, word);
  }
  for (const word of ["Este.", "Pues.", "Sale.", "Órale.", "Sure.", "Hold on.", "Para llevar.", "Pickup.", "Twenty minutes.", "Es todo.", "Card."]) {
    const junk = await order([
      ["caller", "Un burrito de pollo."],
      ["staff", "¿Su nombre?"],
      ["caller", word],
    ]);
    assert.equal(junk.customerName, undefined, word);
  }
});

test("a read-back needs a name attempt, and another order does not replace the caller", async () => {
  const serious = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Okay. You serious? Yeah."],
    ["staff", "Oscar. Ok, Oscar."],
  ]);
  assert.equal(serious.customerName, undefined);
  const fuller = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Rigoberta."],
    ["staff", "Roberta, muy bien."],
  ]);
  assert.equal(fuller.customerName, "Rigoberta");
  const closing = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "No, that would be everything."],
    ["caller", "Marisol."],
  ]);
  assert.equal(closing.customerName, "Marisol");
  const request = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Ah, bueno, ¿me puede agregar un taco?"],
    ["staff", "¿Marisol?"],
    ["caller", "Sí."],
  ]);
  assert.equal(request.customerName, "Marisol");
  const denied = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "¿Trus?"],
    ["staff", "¿Bruno?"],
    ["caller", "No."],
  ]);
  assert.equal(denied.customerName, undefined);
  const accepted = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "¿Trus?"],
    ["staff", "¿Bruno?"],
    ["caller", "Sí."],
  ]);
  assert.equal(accepted.customerName, "Bruno");
  for (const cue of ["Es para que lo anoten.", "Soy la que habló ayer.", "Para el de la esquina.", "A nombre de mi primo.", "Gonna be pickup.", "My first time ordering."]) {
    const junk = await order([["caller", cue], ["caller", "Un taco de pollo."]]);
    assert.equal(junk.customerName, undefined, cue);
  }
  const ofelia = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Gracias Laura, Ofelia."],
  ]);
  assert.equal(ofelia.customerName, "Ofelia");
  const fragment = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Lo, papas con nopales."],
  ]);
  assert.notEqual(fragment.customerName, "Lo");
  const article = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "El Chaparro."],
  ]);
  assert.equal(article.customerName, "Chaparro");
  const esau = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "No, that's Esau."],
  ]);
  assert.equal(esau.customerName, "Esau");
  const daughter = await order([["caller", "Es para Anselmo, mi hija lo va a recoger."], ["caller", "Un taco de pollo."]]);
  assert.equal(daughter.customerName, "Anselmo");
  const pepper = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Pepper."],
  ]);
  assert.equal(pepper.customerName, undefined);
  const fresa = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Fresa."],
  ]);
  assert.equal(fresa.customerName, undefined);
  const barbacoa = await order([
    ["caller", "Un burrito de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Barbacoa."],
  ]);
  assert.equal(barbacoa.customerName, undefined);
  const lone = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "¿qué dice?"],
  ]);
  assert.equal(lone.customerName, undefined);
});

test("a name after other words is kept, and a phrase fragment is not a name", async () => {
  const mid = await order([
    ["caller", "Son dos tortas. A nombre de Lorena."],
  ]);
  assert.equal(mid.customerName, "Lorena");
  const pickup = await order([
    ["caller", "Dos tortas de bistec."],
    ["caller", "Para recoger a nombre de Nestor."],
  ]);
  assert.equal(pickup.customerName, "Nestor");
  const askedTomas = await order([
    ["caller", "Un taco de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "Tomás."],
  ]);
  assert.equal(askedTomas.customerName, "Tomás");
  const fragments = ["Soy Mucha Molestia.", "Mucho gusto.", "Un momento.", "No entiendo.", "Buenos días."];
  for (const cue of fragments) {
    const junk = await order([
      ["caller", "Un taco de pastor."],
      ["staff", "¿Su nombre?"],
      ["caller", cue],
    ]);
    assert.ok(!/^(?:Mucha|Mucho|Molestia|Momento|Entiendo|Hasta|Buenos)$/.test(String(junk.customerName || "")), cue);
  }
  for (const cue of ["It's hacer.", "This is called.", "For avenue.", "It's nunca.", "Soy comí.", "It's pidió.", "It's looking.", "It's wanna.", "It's totally.", "It's cool.", "It's Hello.", "It's Okay.", "Por favor.", "It's Buen día."]) {
    const junk = await order([["caller", "Un taco de pastor."], ["caller", cue]]);
    assert.ok(!/^(?:It's|Its|This|For|Soy|Para|Es|Hello|Okay|Favor)$/.test(String(junk.customerName || "")), cue);
  }
});

test("a verb, a courtesy phrase, or a street word is not the customer name", async () => {
  const everyday = ["Give", "Avenue", "Número", "Tel", "Same", "What", "Adentro"];
  for (const word of everyday) {
    const asked = await order([
      ["caller", "Un taco de pastor."],
      ["staff", "¿Su nombre?"],
      ["caller", `${word}.`],
    ]);
    assert.equal(asked.customerName, undefined, word);
  }
  const keptWords = ["Debiste", "Encargar", "Saber", "Dígame", "Espere"];
  for (const word of keptWords) {
    const asked = await order([
      ["caller", "Un taco de pastor."],
      ["staff", "¿Su nombre?"],
      ["caller", `${word}.`],
    ]);
    assert.equal(asked.customerName, word, word);
    const framed = await order([["caller", `Es para ${word}.`], ["caller", "Un taco de pastor."]]);
    if (word === "Encargar") assert.notEqual(framed.customerName, word, `para ${word}`);
    else assert.equal(framed.customerName, word, `para ${word}`);
  }
  const courtesy = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿Su nombre?"],
    ["caller", "Mucho gusto."],
  ]);
  assert.equal(courtesy.customerName, undefined);
  const kept = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿Su nombre?"],
    ["caller", "Yesenia."],
  ]);
  assert.equal(kept.customerName, "Yesenia");
  const pork = await order([
    ["caller", "Quiero un platillo de milanesa de puerco."],
    ["staff", "¿De comal, con arroz y frijoles?"],
    ["caller", "Sí."],
  ]);
  assert.equal(pork.validation, "unresolved");
  assert.doesNotMatch(opts(pork.cart.find((row: any) => /platillo/i.test(String(row.itemId)))), /Milanesa Pollo/);
});

test("an answer to the name question keeps an uncommon name, and a greeting does not", async () => {
  const answer = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿Su nombre?"],
    ["caller", "Rosalba."],
  ]);
  assert.equal(answer.customerName, "Rosalba");
  const surname = await order([
    ["caller", "Una gordita de pollo."],
    ["staff", "¿Su apellido?"],
    ["caller", "Paredes."],
  ]);
  assert.equal(surname.customerName, "Paredes");
  const called = await order([["caller", "My name is Dana."], ["caller", "Un taco de pastor."]]);
  assert.equal(called.customerName, "Dana");
  const intro = await order([["caller", "This is Marcus."], ["caller", "Un burrito de bistec."]]);
  assert.equal(intro.customerName, "Marcus");
  const clause = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿A nombre de quién?"],
    ["caller", "Elena, y es para recoger."],
  ]);
  assert.equal(clause.customerName, "Elena");
  const glued = await order([["caller", "Hola, Marco, tres gorditas de pollo de comal."]]);
  assert.notEqual(glued.customerName, "Marco Tres Gorditas de Pollo de Comal");
  assert.ok(!String(glued.customerName || "").includes("Gordita"));
  const hello = await order([
    ["staff", "Hello."],
    ["caller", "Lupita."],
    ["caller", "Un taco de pastor."],
  ]);
  assert.notEqual(hello.customerName, "Lupita");
  const none = await order([["caller", "Soy Renato."], ["caller", "¿Tienen horchata?"]]);
  assert.equal(none.customerName, "Renato");
});

test("fajitas without a known meat stay unresolved, and a platter tortilla is the included one", async () => {
  const plain = await order([["caller", "Unas fajitas."], ["staff", "¿De comal?"], ["caller", "Sí."]]);
  const plainLine = plain.cart.find((row: any) => /fajita/i.test(String(row.itemId)));
  assert.equal(plain.validation, "unresolved");
  assert.equal(plainLine?.validation, "unresolved");
  const shrimp = await order([["caller", "Unas fajitas de camarón."]]);
  assert.equal(shrimp.validation, "unresolved");
  assert.doesNotMatch(opts(shrimp.cart.find((row: any) => /fajita/i.test(String(row.itemId)))), /Pollo|Bistec|Milanesa/);
  const beef = await order([
    ["caller", "Quiero un platillo de milanesa de res."],
    ["staff", "¿De comal, con arroz y frijoles?"],
    ["caller", "Sí."],
  ]);
  const beefLine = beef.cart.find((row: any) => /platillo/i.test(String(row.itemId)));
  assert.equal(beef.validation, "unresolved");
  assert.doesNotMatch(opts(beefLine), /Milanesa Pollo/);
  assert.doesNotMatch(opts(beefLine), /EXTRA 3 x/);
  assert.match(opts(beefLine), /3 x \(Corn\) Corn Tortilla/);
});

test("a lowercase name is kept, and a closing does not replace it", async () => {
  const hello = await order([["caller", "hola, fermín"], ["caller", "Un taco de pastor."]]);
  assert.equal(hello.customerName, undefined);
  const called = await order([["caller", "me llamo ximena"], ["caller", "Una gordita de pollo."]]);
  assert.equal(called.customerName, "Ximena");
  const pickup = await order([["caller", "para fermín"], ["caller", "Un taco de pastor."]]);
  assert.equal(pickup.customerName, "Fermín");
  const full = await order([
    ["caller", "Una gordita de pollo."],
    ["staff", "¿Su nombre?"],
    ["caller", "maría de los ángeles."],
  ]);
  assert.equal(full.customerName, "María de los Ángeles");
  const laura = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿A nombre de quién?"],
    ["caller", "Laura."],
    ["caller", "Muchísimas gracias."],
  ]);
  assert.equal(laura.customerName, "Laura");
});

test("a closing next to a name does not replace the name", async () => {
  const laura = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿A nombre de quién?"],
    ["caller", "Es para Laura, muchísimas gracias."],
  ]);
  assert.equal(laura.customerName, "Laura");
  const ernesto = await order([["caller", "Ponga Ernesto."], ["caller", "Un taco de pastor."]]);
  assert.equal(ernesto.customerName, undefined);
});

test("a bare count after cuantas or cuantos sets the one line", async () => {
  const four = await order([
    ["caller", "Una gordita de pollo."],
    ["staff", "¿Cuántas?"],
    ["caller", "Cuatro."],
  ]);
  assert.equal(four.cart.find((row: any) => /gordita/i.test(String(row.itemId)))?.quantity, 4);
  const five = await order([
    ["caller", "Un taco de pastor."],
    ["staff", "¿Cuántos?"],
    ["caller", "Cinco."],
  ]);
  assert.equal(five.cart.find((row: any) => /^sq-taco-/.test(String(row.itemId)))?.quantity, 5);
});

test("fajitas and a yes to a platter are not an empty cart", async () => {
  const fajitas = await order([["caller", "Unas fajitas de bistec."]]);
  const fajitaLine = fajitas.cart.find((row: any) => /fajita/i.test(String(row.itemId)));
  assert.match(opts(fajitaLine), /Bistec|Steak/);
  assert.equal(fajitaLine.validation, undefined);
  const asked = await order([["caller", "¿Puedes preparar unas fajitas de pollo?"]]);
  assert.match(opts(asked.cart.find((row: any) => /fajita/i.test(String(row.itemId)))), /Pollo|Chicken/);
  const plate = await order([
    ["caller", "Quiero un platillo."],
    ["staff", "¿De comal, con arroz y frijoles?"],
    ["caller", "Sí."],
  ]);
  assert.ok(plate.cart.some((row: any) => /platillo/i.test(String(row.itemId))));
});

test("a street period is dropped, bottled water is water, and one burrito is not empty", async () => {
  const street = await order([
    ["caller", "Para entregar a domicilio."],
    ["caller", "Es el 900 de la calle Magnolia., apartamento 2."],
  ]);
  assert.equal(street.address, "900 Magnolia St Apartamento 2");
  assert.doesNotMatch(String(street.address), /\.\s/);
  const water = await order([["caller", "Una botella de agua."]]);
  assert.match(String(water.cart[0]?.itemId), /water-bottle/);
  assert.doesNotMatch(String(water.cart[0]?.itemId), /horchata/);
  const plain = await order([["caller", "Un burrito de bistec."]]);
  assert.equal(plain.cart.length, 1);
  assert.match(String(plain.cart[0].itemId), /burrito/);
  const deluxe = await order([["caller", "Un burrito deluxe de pollo."]]);
  assert.match(String(deluxe.cart[0]?.itemId), /burrito/);
  assert.match(opts(deluxe.cart[0]), /DELUXE|Deluxe/);
});

test("a name said like a question stays, and a phrase that is not a name does not", async () => {
  const rising = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "¿Xiomara?"],
  ]);
  assert.equal(rising.customerName, "Xiomara");
  const risingLong = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Bartholomew?"],
  ]);
  assert.equal(risingLong.customerName, "Bartholomew");
  const afterPardon = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "¿Perdón? Ah, Hermínia."],
  ]);
  assert.equal(afterPardon.customerName, "Hermínia");
  const echoed = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Won."],
    ["staff", "Juan."],
  ]);
  assert.equal(echoed.customerName, "Juan");
  const both = await order([
    ["staff", "¿Juan Torres?"],
    ["caller", "Sí."],
  ]);
  assert.equal(both.customerName, "Juan Torres");
  const recognized = await order([
    ["staff", "Buenas tardes, Agustín."],
    ["caller", "Quiero tres tacos de pollo."],
  ]);
  assert.equal(recognized.customerName, "Agustín");
  const deniedGreeting = await order([
    ["staff", "Buenas tardes, Agustín."],
    ["caller", "No soy Agustín."],
    ["caller", "La otra orden es para Sandro."],
  ]);
  assert.equal(deniedGreeting.customerName, undefined);
  const titled = await order([
    ["staff", "Buenas tardes, joven."],
    ["caller", "Quiero tres tacos de pollo."],
  ]);
  assert.equal(titled.customerName, undefined);
  for (const phrase of ["así es", "ya sabe", "right", "yep", "kinda", "okey dokey", "ahí nomás", "pos ya", "ese mero", "bien tostadito", "doble tortilla", "al ratito llego", "media hora paso", "nah we're good", "the folks upstairs", "my roommates", "our crew", "cliente frecuente"]) {
    const junk = await order([
      ["caller", "Una quesadilla de queso."],
      ["staff", "¿Su nombre?"],
      ["caller", phrase],
    ]);
    assert.equal(junk.customerName, undefined, phrase);
  }
  const neighbor = await order([["caller", "Soy el vecino."], ["caller", "Una quesadilla de queso."]]);
  assert.equal(neighbor.customerName, undefined);
  const pepper = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Pepper."],
  ]);
  assert.equal(pepper.customerName, undefined);
  const fresa = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Fresa."],
  ]);
  assert.equal(fresa.customerName, undefined);
  const simon = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Simón."],
  ]);
  assert.equal(simon.customerName, "Simón");
  for (const word of ["Gallo", "Pastor", "Olive", "Bueno", "Cash", "Flautas", "Atole", "Pepino", "Ventana", "Lunes", "Dinero", "Hammer", "Exacto", "Gotcha"]) {
    const everyday = await order([
      ["caller", "Una quesadilla de queso."],
      ["staff", "¿Su nombre?"],
      ["caller", word + "."],
    ]);
    assert.equal(everyday.customerName, undefined, word);
  }
  const nombre = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Nombre?"],
    ["caller", "Sí."],
  ]);
  assert.equal(nombre.customerName, undefined);
  const shop = await order([
    ["staff", "Cocina Elvis."],
    ["caller", "Una quesadilla de queso."],
  ]);
  assert.notEqual(shop.customerName, "Cocina");
  assert.notEqual(shop.customerName, "Elvis");
  const clear = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Nova."],
    ["staff", "Nora."],
  ]);
  assert.equal(clear.customerName, "Nova");
  const gideon = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "Under Gideon?"],
    ["caller", "Yup."],
  ]);
  assert.equal(gideon.customerName, "Gideon");
  const handoff = await order([
    ["staff", "Buenas tardes, Agustín."],
    ["caller", "No soy Agustín, soy Remedios."],
  ]);
  assert.equal(handoff.customerName, "Remedios");
  const niece = await order([
    ["caller", "Es para Alexandra, mi nieto lo va a recoger."],
  ]);
  assert.equal(niece.customerName, "Alexandra");
  const syllables = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Mar-ee-oh."],
    ["staff", "Mario."],
  ]);
  assert.equal(syllables.customerName, "Mario");
  for (const word of ["Brad", "Flor", "Fran", "Trish", "Blas", "Rosa", "Dulce", "Rey", "Domingo", "Margarita", "Mora"]) {
    const kept = await order([
      ["caller", "Una quesadilla de queso."],
      ["staff", "¿Su nombre?"],
      ["caller", `¿${word}?`],
    ]);
    assert.equal(kept.customerName, word, word);
  }
  const guero = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "El Güero."],
  ]);
  assert.equal(guero.customerName, "Güero");
  const soon = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Dentro de poco."],
  ]);
  assert.equal(soon.customerName, undefined);
  const got = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "Under Rhonda?"],
    ["caller", "You got it."],
  ]);
  assert.equal(got.customerName, "Rhonda");
  const whose = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "Whose name is it under?"],
    ["caller", "Brad."],
  ]);
  assert.equal(whose.customerName, "Brad");
  const put = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "Who should I put this under?"],
    ["caller", "Flor."],
  ]);
  assert.equal(put.customerName, "Flor");
  const wife = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "His wife."],
  ]);
  assert.equal(wife.customerName, undefined);
  const daughter = await order([
    ["staff", "Buenas tardes, Agustín."],
    ["caller", "No, le habla la hija."],
  ]);
  assert.equal(daughter.customerName, undefined);
  const split = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Fer-nan-do."],
    ["staff", "Fernando."],
  ]);
  assert.equal(split.customerName, "Fernando");
  const ana = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "¿Su nombre?"],
    ["caller", "Ana."],
    ["staff", "Juana."],
  ]);
  assert.equal(ana.customerName, "Ana");
  const jay = await order([["caller", "This is Jay for three tacos."]]);
  assert.equal(jay.customerName, "Jay");
  const barnaby = await order([["caller", "I'm Barnaby."], ["caller", "The other order is for Quentin."]]);
  assert.equal(barnaby.customerName, "Barnaby");
  const pickup = await order([["caller", "Es para Teófila, ahorita viene."]]);
  assert.equal(pickup.customerName, "Teófila");
  const make = await order([["caller", "Make it Ximena."]]);
  assert.equal(make.customerName, "Ximena");
  const youAre = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "And you are?"],
    ["caller", "Joan."],
  ]);
  assert.equal(youAre.customerName, "Joan");
  const making = await order([
    ["caller", "Una quesadilla de queso."],
    ["staff", "Who am I making this for?"],
    ["caller", "Jay."],
  ]);
  assert.equal(making.customerName, "Jay");
});
