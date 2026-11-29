import { staffQuantity } from "./caller-count.js";
// brenda1 (CA6995b9c, Oct 30 12:14 PM ET): per-turn guards + staff read-back end-pass for English staff-answered calls.
const DISH = /\b(?:tacos?|quesadillas?|burritos?|tortas?|gorditas?|huaraches?|sopes?|pozole|menudo|mole|platillos?|enchiladas?|tamales?|tostadas?|nachos?|birria|pambazos?|flautas?|doradas?|chiles?\s+rellenos?|combos?|aguas?|horchata|jamaica|jarritos?|sodas?|drinks?)\b/iu;
const COUNT = /\b(?:\d+|one|two|three|four|five|six|un[oa]?|dos|tres|cuatro|cinco|seis)\b/iu;
/** "this is the Elvis, right?" / "¿es Cocina Elvis?" — confirming the restaurant, not ordering. */
export function restaurantConfirm(text: string): boolean {
  const t = String(text || "");
  return /\b(?:is\s+this|this\s+is|es|aqu[ií]\s+es|hablo\s+(?:a|con))\s+(?:the\s+|la\s+|el\s+)?(?:cocina\s+)?elvis\b/iu.test(t) && !DISH.test(t) && !COUNT.test(t.replace(/\bone\s+sec/iu, ""));
}
const SALSA_W = /\b(?:salsas?|sauces?|green|verdes?|red|rojas?|avocado|aguacate|guacamole|mild|medium|hot|picante)\b/iu;
/** "as far as the salsa… two green, one red, and the avocado salsa" — side salsas only, no dish. */
export function salsaOnlyTurn(text: string): boolean {
  const t = String(text || "");
  if (!SALSA_W.test(t) || DISH.test(t)) return false;
  // "Sin salsa, y dos de picadillo" still orders the meat. The salsa words are a note, not the whole turn.
  if (/\b(?:\d+|dos|tres|cuatro|cinco|seis|siete|ocho|una?|one|two|three|four|five|six)\s+de\s+\p{L}/iu.test(t)) return false;
  if (/\b(?:me\s+pones|me\s+pone|ponme|dame|deme|quiero|quisiera)\b/iu.test(t)) return false;
  return true;
}
/** Answer to staff's sides/toppings question ("Rice and beans is fine?" → "yeah, not too much rice") or a "more lengua" aside — changes, never a new dish. */
export function sideAnswerTurn(text: string, lastStaff: string): boolean {
  const t = String(text || "");
  if (DISH.test(t)) return false;
  if (/\b(?:a\s+lot\s+of|more|extra|m[aá]s)\s+(?:of\s+(?:the\s+)?)?(?:lengua|tripas?|bistec|steak|asada|pastor|carnitas|chorizo|pollo|chicken|cabeza|buche|barbacoa|meat|carne)\b/iu.test(t) && !COUNT.test(t)) return true;
  return /\b(?:rice|beans|deluxe|lettuce|pickles?|sour\s+cream|everything|arroz|frijol(?:es)?|lechuga|crema|con\s+todo)\b/iu.test(lastStaff || "") && !COUNT.test(t);
}
const FLAVORS: Array<[RegExp, string]> = [
  [/\b(?:green|verdes?)\b/iu, "Medium Salsa Verde 2oz"],
  [/\b(?:red|rojas?|hot)\b/iu, "Hot Salsa Roja 2oz"],
  [/\b(?:avocado|aguacate|guacamole)\b/iu, "Guacamole Salsa 2oz"],
  [/\b(?:mild|asada)\b/iu, "Mild Salsa Asada 2oz"],
  [/\b(?:tomato|tomate)\b/iu, "Mild Salsa Tomato 2oz"],
];
const NUMS: Record<string, number> = { one: 1, a: 1, an: 1, un: 1, una: 1, uno: 1, two: 2, dos: 2, three: 3, tres: 3, four: 4, cuatro: 4, five: 5, cinco: 5 };
const num = (w: string) => NUMS[w.toLowerCase()] ?? (Number(w) || 0);
/** Side salsas the caller listed ("two green, one red, and maybe two avocado"): per flavor, the largest count said (repeats aren't more). */
export function sideSalsas(turns: Array<{ speaker: string; text: string }>): Array<{ option: string; quantity: number }> {
  const out = new Map<string, number>();
  let ctx = false;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const x = String(t.text || "");
    if (/\b(?:salsas?|sauces?)\b/iu.test(x)) ctx = true;
    if (!ctx || DISH.test(x)) continue;
    // nearest count said before each flavor in the turn ("maybe, two, avocado slices" → 2); none → 1
    let n = 0;
    for (const w of x.split(/[^\p{L}\d]+/u).filter(Boolean)) {
      if (/^(?:\d+|one|two|three|four|five|un[oa]?|dos|tres|cuatro|cinco)$/iu.test(w)) { n = num(w); continue; }
      const f = FLAVORS.find(([re]) => re.test(w));
      if (!f) continue;
      out.set(f[1], Math.max(out.get(f[1]) || 0, n || 1)); n = 0;
    }
  }
  return [...out].map(([option, quantity]) => ({ option, quantity }));
}
const s0 = (turns: Array<{ speaker: string; text: string }>, i: number) => turns.slice(Math.max(0, i - 1), i + 1).map((t) => t.text).join(" ");
const DELUXE = { step: "(E) DELUXE Options", option: "DELUXE (Lechuga/Lettuce,Pico,Crema/Sour Cream) (+$0.75)" };
/** Staff read-back / accepted offers on burritos: deluxe, rice, beans, "just a little bit of rice". */
export function applyBurritoReadback(cart: any[], turns: Array<{ speaker: string; text: string }>): boolean {
  const bur = cart.filter((l) => /burrito/i.test(String(l.itemId)));
  if (!bur.length) return false;
  let deluxe = false, rice = false, beans = false, light = false;
  const first = turns.findIndex((t) => /\bburritos?\b/iu.test(t.text));
  if (first < 0) return false;
  for (let i = first; i < turns.length; i++) {
    const t = turns[i]; if (t.speaker !== "staff") continue;
    // only staff lines about the burrito (offer right after it, or a read-back that names it)
    if (!/\bburritos?\b|\bdeluxe\b|\bwith\s+everything\b|\bis\s+fine\b/iu.test(s0(turns, i))) continue;
    const nextCaller = turns.slice(i + 1).find((u) => u.speaker === "caller")?.text || "";
    const declined = /^\W*(?:no|nah|nope)\b/iu.test(nextCaller);
    const s = t.text;
    if (/\bdeluxe\b/iu.test(s) && !declined) deluxe = true;
    if (/\brice\b|\barroz\b/iu.test(s) && !declined) rice = true;
    if (/\bbeans\b|\bfrijol/iu.test(s) && !declined) beans = true;
    if (/\b(?:little\s+bit\s+of|light|poco(?:\s+de)?|not\s+too\s+much)\s+(?:rice|arroz)\b/iu.test(s)) light = true;
  }
  for (const t of turns) if (t.speaker === "caller" && /\b(?:not\s+too\s+much|little\s+bit\s+of|light|less|poco(?:\s+de)?|poquito\s+de)\s+(?:rice|arroz)\b/iu.test(t.text)) light = true;
  let changed = false;
  for (const l of bur) {
    const mods: any[] = l.modifiers = l.modifiers || [];
    const has = (re: RegExp) => mods.some((m) => re.test(String(m.option)));
    if (deluxe && !has(/DELUXE/i)) { mods.push({ ...DELUXE }); changed = true; }
    if (rice && !has(/Arroz/i)) { mods.push({ step: "(C) Burrito Options", option: "Arroz / Rice" }); changed = true; }
    if (beans && !has(/Frijoles/i)) { mods.push({ step: "(C) Burrito Options", option: "Frijoles Refritos / Refried Beans" }); changed = true; }
    // a rice "filling" picked as the meat by the model is not the side
    if (light) { l.elviNotes = [...new Set([...(l.elviNotes || []), "poco arroz / light rice"])]; changed = true; }
  }
  return changed;
}
/** Staff read-back "two homemade quesadilla, tripa, salsa verde" → that dish's salsa preference. */
export function applyReadbackSalsaPref(cart: any[], turns: Array<{ speaker: string; text: string }>): void {
  const staff = turns.filter((t) => t.speaker === "staff").map((t) => t.text).join(" ");
  for (const m of staff.matchAll(/\b(quesadillas?|tacos?|gorditas?|tortas?|burritos?)\b([^.]{0,80}?)\bsalsa\s+(verde|roja|asada)\b/giu)) {
    if (/\b(?:quesadillas?|tacos?|gorditas?|tortas?|burritos?)\b/iu.test(m[2])) continue;
    const dish = m[1].toLowerCase().replace(/s$/, "");
    const opt = m[3].toLowerCase() === "verde" ? "Medium Salsa Verde" : m[3].toLowerCase() === "roja" ? "Hot Salsa Roja" : "Mild Salsa Asada";
    for (const l of cart) {
      if (!new RegExp(`sq-${dish}`, "i").test(String(l.itemId))) continue;
      const mods: any[] = l.modifiers = (l.modifiers || []).filter((x: any) => !/^(?:Mild Salsa Asada|Hot Salsa Roja|Medium Salsa Verde|Mild Salsa Tomato)$/i.test(String(x.option)));
      mods.push({ step: "(I) Salsa Preferencia / Preference", option: opt });
    }
  }
}

// ---- marina1 (CAb3acddf, Oct 30 12:03 PM ET, Spanish delivery): 3 birria de chivo, 2×5 tacos taqueros de asada, 3 horchatas, 2 jamaicas.
type T = Array<{ speaker: string; text: string }>;
const N: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const nOf = (w: string) => N[w.toLowerCase()] ?? (Number(w) || 0);
const NW = "(\\d+|una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce)";
const YES_NEXT = /^\W*(?:s[ií]|yes|ok(?:ay)?|correcto|eso|as[ií]\s+es|claro)(?![\p{L}])/iu;
/** Staff "serían cuatro pozoles" (menudo/birria the same) that the next caller affirms is that soup's total. 0 if none. */
export function affirmedStaffSoupQty(turns: T, dish: string): number {
  const re = new RegExp(`\\bser[ií]an?\\s+${NW}\\s+(?:[oó]rdenes?\\s+de\\s+)?${dish}s?\\b`, "iu");
  let n = 0;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i]; if (t.speaker !== "staff") continue;
    const m = t.text.match(re); if (!m) continue;
    const k = nOf(m[1]); if (k < 1 || k > 30) continue;
    const next = turns.slice(i + 1).find((u) => u.speaker === "caller");
    if (!next || !YES_NEXT.test(next.text)) continue;
    n = k;
  }
  return n;
}
/** Staff confirms the caller's count ("Tres, tres de birria" → "Tres órdenes de birria"): that dish's total is that count.
 *  "serían N pozoles/menudos/birrias" plus the caller's sí is the same replacement, not another N bowls. */
export function applyStaffOrderCount(cart: any[], turns: T): void {
  for (let i = 1; i < turns.length; i++) {
    const t = turns[i]; if (t.speaker !== "staff") continue;
    const m = t.text.match(new RegExp(`^\\W*${NW}\\s+[oó]rden(?:es)?\\s+de\\s+(birria|menudo|pozole|barbacoa)\\b`, "iu"));
    if (!m) continue;
    const n = nOf(m[1]), prev = turns.slice(Math.max(0, i - 2), i).filter((u) => u.speaker === "caller").map((u) => u.text).join(" ");
    if (n < 1 || !new RegExp(`\\b${m[1]}\\b`, "iu").test(prev)) continue; // the caller said that number
    const ls = cart.filter((l) => String(l.itemId).toLowerCase().startsWith(`sq-${m[2].toLowerCase()}`));
    if (!ls.length) continue;
    ls[0].quantity = n; for (const l of ls.slice(1)) cart.splice(cart.indexOf(l), 1);
  }
  for (const dish of ["birria", "menudo", "pozole"]) {
    const n = affirmedStaffSoupQty(turns, dish); if (!n) continue;
    const ls = cart.filter((l) => String(l.itemId).toLowerCase().startsWith(`sq-${dish}`));
    if (!ls.length && dish === "pozole") {
      const all = turns.map((t) => t.text).join(" ");
      const off = turns.some((t) => t.speaker === "staff" && /\bno\s+(?:tengo|tenemos|hay)\b/iu.test(t.text) && /pozole/iu.test(t.text));
      const verdeOnly = /\bverdes?\b/iu.test(all) && !/\brojos?\b|\bpuerco\b/iu.test(all);
      if (!off && !verdeOnly && /pozole/iu.test(all)) cart.push({ itemId: "sq-pozole-rojo-red-pozole-DQ7X4J", quantity: n, modifiers: [], readback: "pozole rojo" });
      continue;
    }
    if (!ls.length) continue;
    const sum = ls.reduce((a, l) => a + (Number(l.quantity) || 1), 0);
    const decided = staffQuantity(turns, dish, null, n, sum, "", cart);
    if (sum === decided.quantity && ls.length === 1) {
      if (decided.flag) {
        const flags = (cart as any).readbackFlags || [];
        const token = `quantity:${String(ls[0].itemId || "")}`;
        if (!flags.includes(token)) flags.push(token);
        (cart as any).readbackFlags = flags;
      }
      continue;
    }
    if (!decided.flag || decided.quantity !== sum) {
      ls[0].quantity = decided.quantity; for (const l of ls.slice(1)) cart.splice(cart.indexOf(l), 1);
    }
    if (decided.flag) {
      const flags = (cart as any).readbackFlags || [];
      const token = `quantity:${String(ls[0].itemId || "")}`;
      if (!flags.includes(token)) flags.push(token);
      (cart as any).readbackFlags = flags;
    }
  }
}
/** A plate whose item already includes tortillas (birria "y tortillas de comal", menudo con tortillas) — separate tortilla orders the caller never asked for are its tortillas. */
export function dropIncludedTortillas(cart: any[], turns: T): void {
  if (!cart.some((l) => /^sq-(?:birria|menudo|pozole)/i.test(String(l.itemId)) && /tortillas/i.test(String(l.itemId)))) return;
  if (turns.some((t) => t.speaker === "caller" && /\btortillas?\b/iu.test(t.text))) return;
  for (let i = cart.length - 1; i >= 0; i--) if (/^sq-tortillas/i.test(String(cart[i].itemId))) cart.splice(i, 1);
}
/** "Que sean tres de horchata y dos de Jamaica" — the caller's final restatement sets the totals per agua. */
export function applyDrinkRestatement(cart: any[], turns: T): void {
  // alexvoc1: a caller turn listing counts for 2+ flavors ("tres de horchata y dos de Jamaica") restates totals too.
  const PAIR = new RegExp(`\\b${NW}\\s+(?:de\\s+)?(?:horchata|jamaica|tamarindo|pi[ñn]a|mel[oó]n|lim[oó]n)s?\\b`, "giu");
  const KW = /\b(?:que\s+sean|ser[ií]an|en\s+total|total)\b/iu;
  const last = [...turns].reverse().find((t) => t.speaker === "caller" && /\b(?:horchata|jamaica|tamarindo|pi[ñn]a|mel[oó]n|lim[oó]n)\b/iu.test(t.text) && (KW.test(t.text) || (t.text.match(PAIR) || []).length >= 2));
  if (!last) return;
  const tail = KW.test(last.text) ? last.text.slice(last.text.search(KW)) : last.text;
  for (const m of tail.matchAll(new RegExp(`\\b${NW}\\s+(?:de\\s+)?(horchata|jamaica|tamarindo|pi[ñn]a|mel[oó]n|lim[oó]n)s?\\b`, "giu"))) {
    const n = nOf(m[1]), key = m[2].toLowerCase().replace("ñ", "n").replace(/[óò]/, "o");
    const ls = cart.filter((l) => new RegExp(`agua-fresca-${key}`, "i").test(String(l.itemId)));
    if (!ls.length || n < 1) continue;
    ls[0].quantity = n; for (const l of ls.slice(1)) cart.splice(cart.indexOf(l), 1);
  }
}
const TACO_ID = "sq-taco-TAR7L5";
const TMEAT: Array<[RegExp, string]> = [[/asada|bistec/iu, "Bistec / Steak"], [/pastor/iu, "Alpastor / Roasted Pork"], [/chorizo/iu, "Chorizo / Mexican Sausage"], [/lengua/iu, "Lengua / Beef Tongue (+$0.50)"]];
/** Tacos only staff confirmed ("Cinco de asada." … "otra orden de cinco tacos") when Elvi has none: add them; chiquitos/taquero → TST, comal → TCO. */
export function addStaffConfirmedTacos(cart: any[], turns: T): void {
  if (cart.some((l) => /taco/i.test(String(l.itemId)))) return;
  const all = turns.map((t) => t.text).join(" ");
  if (!/\btacos?\b/iu.test(all)) return;
  let meat = "", total = 0;
  // joseluis1 (CA244be9): "N de chorizo" is tacos only while tacos are the dish being talked about — a staff menu list
  // ("hay tacos, quesadillas, tortas, sopesazos…") isn't, and "¿Los dos de chorizo?" after "dos sopes" is the sopes.
  const DISH = /\b(tacos?|quesadillas?|qd|tortas?|burritos?|sopes(?:a[sz]os?)?|sopesazos?|huaraches?|guaraches?|gorditas?|tostadas?|enchiladas?|pambazos?|tamales?|flautas?)\b/giu;
  let lastDish = "";
  for (const t of turns) {
    const ds = [...t.text.matchAll(DISH)].map((x) => x[1].toLowerCase());
    if (ds.length >= 3) continue; // a menu list
    const m0 = t.speaker === "staff" ? t.text.match(new RegExp(`\\b${NW}\\s+(?:tacos?\\s+)?de\\s+(asada|bistec|pastor|chorizo|lengua)\\b`, "iu")) : null;
    const before = m0 ? [...t.text.slice(0, m0.index! + m0[0].length).matchAll(DISH)].map((x) => x[1].toLowerCase()) : [];
    const ctx = before.length ? before[before.length - 1] : lastDish;
    if (ds.length) lastDish = ds[ds.length - 1];
    if (t.speaker !== "staff") continue;
    if (m0 && ctx && !/^tacos?$/.test(ctx)) continue;
    const m = t.text.match(new RegExp(`\\b${NW}\\s+(?:tacos?\\s+)?de\\s+(asada|bistec|pastor|chorizo|lengua)\\b`, "iu"));
    if (m) { const mm = TMEAT.find(([re]) => re.test(m[2])); if (mm) { meat = mm[1]; total += nOf(m[1]); } continue; }
    const o = t.text.match(new RegExp(`\\botra\\s+orden\\s+de\\s+${NW}\\s+tacos?\\b`, "iu"));
    if (o && meat) total += nOf(o[1]);
  }
  if (!meat || total < 1) return;
  const street = /\b(?:chiquitos?|taquer[oa]s?|street|peque[ñn]os?)\b/iu.test(turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" "));
  cart.push({ itemId: TACO_ID, quantity: total, modifiers: [{ step: "(A) T Tortilla Options", option: street ? "(TST) Taco Taquero / Street Taco" : "(TCO) Taco Comal / Homemade (+$1.00)" }, { step: "(B) T Carnes / Meats Opciones", option: meat }] });
}
// larry2 (CA04884ea, Oct 30 12:42 PM ET): English staff read-back "So I got your two onions and peppers, two street tacos,
// two burrito grande, steak, rice and beans, deluxe, and then eight quesadilla flour steak and your quesadillas. One homemade.
// And one flower." → ring read-back lines the cart is missing (side, grande burritos, plain quesadillas by tortilla).
const QID = "sq-quesadilla-HLT6CR", BID = "sq-burrito-TGWBEN", XID = "sq-extras-mild-salsa-asada-2oz-T6PGNT";
const EN = "(\\d+|one|two|three|four|five|six)";
const BMEAT: Array<[RegExp, string]> = [[/steak/iu, "Bistec / Steak"], ...TMEAT, [/chicken|pollo/iu, "Pollo / Chicken"], [/carnitas/iu, "Carnitas / Fried Pork"]];
export function staffReadback(turns: T): string {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.speaker !== "staff" || !/\b(?:so\s+)?i\s+(?:got|have)\s+(?:your|you)\b/iu.test(t.text)) continue;
    let s = t.text; for (let j = i + 1; j < turns.length && turns[j].speaker === "staff"; j++) s += " " + turns[j].text;
    return s;
  }
  return "";
}
export function applyEnglishReadback(cart: any[], turns: T): void {
  const rb = staffReadback(turns); if (!rb) return;
  const side = rb.match(new RegExp(`\\b${EN}\\s+(?:grilled\\s+)?onions?\\s+(?:and|&)\\s+peppers?\\b`, "iu"));
  const had = side && cart.find((l) => l.itemId === XID && (l.modifiers || []).some((m: any) => /cebolla y chiles asados/i.test(String(m.option))));
  if (had) {
    const staffQty = nOf(side![1]) || Number(had.quantity) || 0;
    const itemText = (had.modifiers || []).map((m: any) => m.option).join(" ");
    const decided = staffQuantity(turns, "", null, staffQty, Number(had.quantity) || 0, itemText, cart);
    had.quantity = decided.quantity || had.quantity;
    if (decided.flag) {
      const flags = (cart as any).readbackFlags || [];
      const token = `quantity:${String(had.itemId || "")}`;
      if (!flags.includes(token)) flags.push(token);
      (cart as any).readbackFlags = flags;
    }
  }
  else if (side) cart.push({ itemId: XID, quantity: nOf(side[1]) || 1, modifiers: [{ step: "Extras options", option: "Cebolla y Chiles Asados" }] });
  const bur = rb.match(new RegExp(`\\b${EN}\\s+(?:burritos?\\s+grandes?|grande\\s+burritos?)\\b([^.]*)`, "iu"));
  if (bur && !cart.some((l) => l.itemId === BID)) {
    const rest = bur[2].split(/\band\s+then\b/iu)[0];
    const mods: any[] = [{ step: "(A) Burrito Size", option: "Grande '12 (+$3.00)" }];
    const mm = BMEAT.find(([re]) => re.test(rest)); if (mm) mods.push({ step: "(B) Burrito Carne Options", option: mm[1] });
    if (/\brice\b/iu.test(rest)) mods.push({ step: "(C) Burrito Options", option: "Arroz / Rice" });
    if (/\bbeans\b/iu.test(rest)) mods.push({ step: "(C) Burrito Options", option: "Frijoles Refritos / Refried Beans" });
    if (/\bdeluxe\b/iu.test(rest)) mods.push({ ...DELUXE });
    cart.push({ itemId: BID, quantity: nOf(bur[1]) || 1, modifiers: mods });
  }
  // "your quesadillas. One homemade. And one flower." — plain quesadillas listed by tortilla only
  const qs = rb.match(/\byour\s+quesadillas?\b[.,]?((?:\s*(?:and\s+)?(?:\d+|one|two|three|four)\s+(?:homemade|comal|flour|flower|harina|street)\b[.,]?)+)/iu);
  if (qs) {
    const qn = cart.filter((l) => l.itemId === QID).reduce((a, l) => a + (l.quantity || 1), 0);
    const plain = [...qs[1].matchAll(/(\d+|one|two|three|four)\s+(homemade|comal|flour|flower|harina|street)/giu)];
    const want = plain.reduce((a, m) => a + nOf(m[1]), 0);
    const told = turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" ").match(new RegExp(`\\b${EN}\\s+(?:of\\s+(?:the|your)\\s+)?quesadillas?\\b`, "giu")) || [];
    const callerTotal = told.reduce((a, s) => a + nOf(s.split(/\s+/)[0]), 0);
    if (want && qn + want <= Math.max(callerTotal, qn + want))
      for (const m of plain) {
        const w = m[2].toLowerCase(); const opt = /flour|flower|harina/.test(w) ? "(QHR) Quesadilla Harina / Flour (+$0.75)" : /street/.test(w) ? "(QST) Quesadilla Taquera / Street Quesadilla" : "(QCO) Quesadilla Comal / Homemade (+$1.00)";
        cart.push({ itemId: QID, quantity: nOf(m[1]) || 1, modifiers: [{ step: "(A) Q Tortilla Options", option: opt }] });
      }
  }
}

// alexvoc1 (CA12e9407, Oct 30 12:55 PM ET): "¿ahí va?" … "ahorita la llevamos ya pa allá. Entonces fueron las tres birrias…" —
// a status / confirmation call about an order already placed, with no new-order words from the caller.
// manuel1 (CAe49b30, 2:02 PM ET): "Ahí va todo, ¿verdad?" on a real enchiladas order fired the old classifier and lost the
// whole order. A false status call loses an order, so: strong delivery-status phrase required, and ANY ordering language,
// staff order-taking question, or food / counted menu item from the caller → NOT a status call. When unsure → normal order.
const STATUS = /\b(?:ya\s+va\s+(?:pa|para)\s+all[aá]|(?:la|se\s+la|te\s+la|se\s+lo)\s+llevamos|ya\s+(?:viene|sali[oó]|va\s+en\s+camino)|va\s+en\s+camino|on\s+(?:its|it's|the)\s+way|already\s+(?:left|out\s+for\s+delivery)|where'?s\s+my\s+(?:order|food)|d[oó]nde\s+(?:va|est[aá])\s+mi\s+(?:orden|pedido|comida))\b/iu;
const NEW_ORDER = /\b(?:quiero|quisiera|prepar\w*|una\s+orden|[oó]rden(?:es)?\s+de|me\s+(?:da|das|de|des|pone|pones|puede|puedes|podr[ií]a|regala|haces|hace|manda|mandas)|p[oó]n(?:me|ga|gan|le)|dame|deme|agr[eé]g\w*|a[ñn]ad\w*|tambi[eé]n\s+(?:quiero|me)|para\s+llevar|to\s+go|pick\s*-?\s*up|i\s+(?:want|need|would\s+like)|i'?d\s+like|i'?ll\s+(?:have|take|get)|can\s+i\s+(?:get|have|order)|could\s+i\s+(?:get|have)|let\s+me\s+(?:get|have)|(?:put\s+in|place)\s+an?\s+order|order|ordenar|hacer\s+(?:un|una)\s+(?:orden|pedido)|pedir|pedido\s+nuevo|otr[ao]\s+orden|regulares|preparad\w*|con\s+todo)\b/iu;
const STAFF_ORDERING = /\b(?:qu[eé]\s+(?:le|te)\s+(?:vamos\s+a\s+dar|damos|doy|sirvo|pongo)|de\s+qu[eé]\s+(?:se\s+)?(?:las?|los?|te|le)\s+(?:pongo|vamos)|qu[eé]\s+(?:va|vas)\s+a\s+(?:querer|ordenar|llevar)|algo\s+m[aá]s|a\s+qu[eé]\s+nombre|tu\s+nombre|su\s+nombre|le\s+pongo|vienen\s+(?:seis|cinco|tres|\d+)|preparad[ao]s\s+o\s+regular|what\s+can\s+i\s+(?:get|do)\s+for\s+you|what\s+would\s+you\s+like|anything\s+else|name\s+(?:for|on)\s+the\s+order)\b/iu;
const FOOD_W = /\b(?:tacos?|quesadillas?|qd|doradas?|burritos?|tortas?|quesitortas?|gorditas?|huaraches?|sopes?|pozole|menudo|mole|platillos?|enchiladas?|tamales?|tostadas?|nachos?|birrias?|pambazos?|flautas?|chiles?\s+rellenos?|combos?|chilaquiles|coctel|c[oó]ctel|caldo|consom[eé])\b/iu;
const ITEM_COUNT = /\b(?:\d+|un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|diez|one|two|three|four|five|six)\s+(?:de\s+)?(?:\p{L}+\s+)?(?:tacos?|quesadillas?|doradas?|burritos?|tortas?|gorditas?|enchiladas?|aguas?|horchatas?|jamaicas?|sodas?|cocas?|jarritos?|birrias?|[oó]rden(?:es)?|bistec|pastor|chorizo|prensado|pollo|carnitas|duro)\b/iu;
// a staff recap of the order already placed ("Entonces fueron las tres birrias, diez tacos, tres aguas…")
const STAFF_RECAP = /\b(?:fueron|eran|era)\s+(?:las?|los?)\b|\b(?:your|su|tu)\s+(?:order|orden|pedido)\s+(?:was|fue|ya)\b/iu;
export function isStatusFollowUpCall(turns: Array<{ speaker: string; text: string; end?: number }>): boolean {
  const dur = Math.max(0, ...turns.map((t) => Number(t.end) || 0));
  if (!(dur > 0 && dur <= 120)) return false;
  if (!turns.some((t) => STATUS.test(t.text))) return false;
  const caller = turns.filter((t) => t.speaker === "caller");
  if (caller.some((t) => NEW_ORDER.test(t.text) || FOOD_W.test(t.text))) return false;
  // maria3: an add-on callback ("agrégame…", "se me olvidó…", "acabo de hacer una orden… ¿me pueden adherir…?") is an order, never status
  if (caller.some((t) => /\b(?:agr[eé]g\w*|a[ñn]ad\w*|adher\w*|tambi[eé]n\s+quiero|se\s+me\s+olvid\w*|add\s+(?:to|on)\b|forgot\s+to\s+(?:add|order))/iu.test(t.text))) return false;
  if (turns.some((t) => t.speaker === "staff" && STAFF_ORDERING.test(t.text))) return false;
  // counted menu items from the caller only pass when staff first recapped the order already placed (drink-count confirmation)
  const recapAt = turns.findIndex((t) => t.speaker === "staff" && STAFF_RECAP.test(t.text) && STATUS.test(t.text));
  for (let i = 0; i < turns.length; i++) if (turns[i].speaker === "caller" && ITEM_COUNT.test(turns[i].text) && (recapAt < 0 || i < recapAt)) return false;
  return true;
}

// vapor1 (CA331ca94, Oct 30 1:53 PM ET, Víctor): "dos órdenes de tacos al vapor … uno de papa, uno de frijol y tres de prensado,
// y luego cuatro de prensado y uno de frijoles" → 2 × Tacos al Vapor (5 each, per-order filling mix), never Taco de Comal.
export const VAPOR_ID = "sq-tacos-al-vapor-steamed-tacos-QYJLW5";
export const VAPOR_WORDS = /\btacos?\s+(?:al|de)\s+vapor\b|\bal\s+vapor\b|\bde\s+vapor\b|\bsudad[oi]s?\b|\bde\s+canasta\b|\bsteamed\s+tacos?\b/iu;
const VFILL: Array<[RegExp, string, string]> = [[/^papas?$/iu, "Papas / Potatoes", "papa"], [/^frijol(?:es)?$/iu, "Frijoles / Beans", "frijol"],
  [/^prensados?$/iu, "Prensado / Pork", "prensado"], [/^pollo$/iu, "Pollo / Chicken", "pollo"], [/^queso$/iu, "Queso / Cheese", "queso"]];
const VNUM: Record<string, number> = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, diez: 10 };
const vn = (w: string) => VNUM[w.toLowerCase()] ?? (Number(w) || 0);
const VPAIR = /\b(\d{1,2}|un[oa]?|dos|tres|cuatro|cinco)\s+(?:de\s+)?(papas?|frijol(?:es)?|prensados?|pollo|queso)\b/giu;
const VPAIR2 = /\b(prensados?|papas?|frijol(?:es)?|pollo|queso)\s+(\d{1,2}|un[oa]?|dos|tres|cuatro|cinco)\b(?!\s+de)/giu;
function vaporChunks(text: string): Array<Array<[string, number]>> | null {
  const pairs: Array<{ i: number; f: string; n: number }> = [];
  for (const m of text.matchAll(VPAIR)) pairs.push({ i: m.index!, f: m[2], n: vn(m[1]) });
  for (const m of text.matchAll(VPAIR2)) if (!pairs.some((p) => Math.abs(p.i - m.index!) < 12)) pairs.push({ i: m.index!, f: m[1], n: vn(m[2]) });
  pairs.sort((a, b) => a.i - b.i);
  const out: Array<Array<[string, number]>> = []; let cur: Array<[string, number]> = [], sum = 0;
  for (const p of pairs) {
    const f = VFILL.find(([re]) => re.test(p.f)); if (!f || !p.n) return null;
    const ex = cur.find((c) => c[0] === f[1]); if (ex) ex[1] += p.n; else cur.push([f[1], p.n]); sum += p.n;
    if (sum === 5) { out.push(cur); cur = []; sum = 0; } else if (sum > 5) return null;
  }
  return cur.length || !out.length ? null : out;
}
const VORDEN = /\b(\d{1,2}|un[oa]?|dos|tres|cuatro|cinco|seis)\s+[oó]rden(?:es)?(?![\p{L}])/giu;
const VOTHER = /\b(?:birrias?|menudos?|po[sz]oles?|enchiladas?|quesadillas?|gorditas?|tortas?|burritos?|moles?|tamales?|sopes?|huaraches?|platillos?|tacos?\s+(?:de\s+)?(?:bistec|asada|pastor|chorizo|carnitas|lengua|tripas?|cabeza|pollo|suadero))\b/iu;
const VMIX = /\b(?:surtid[oa]s?|mezclad[oa]s?|mixt[oa]s?|revuelt[oa]s?|uno\s+de\s+cada|one\s+of\s+each)\b/iu;
/** Vapor is the open dish when the caller brought it up and has not since named a different dish. */
function vaporOpenAt(turns: T, i: number): boolean {
  let open = false;
  for (let k = 0; k <= i && k < turns.length; k++) {
    const t = turns[k];
    if (t.speaker !== "caller") continue;
    if (VAPOR_WORDS.test(t.text)) open = true;
    else if (VOTHER.test(t.text)) open = false;
  }
  return open;
}
export function vaporOrderCount(turns: T): number {
  let n = 0;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.speaker !== "caller") continue;
    const open = vaporOpenAt(turns, i);
    VORDEN.lastIndex = 0;
    for (const m of t.text.matchAll(VORDEN)) {
      const phrase = t.text.slice(Math.max(0, (m.index || 0) - 16), (m.index || 0) + m[0].length + 48);
      if (VOTHER.test(phrase) && !VAPOR_WORDS.test(phrase)) continue;
      // same-turn "dos órdenes de tacos al vapor", or "dos órdenes así surtidas" once vapor is the open dish
      if (VAPOR_WORDS.test(t.text) || VAPOR_WORDS.test(phrase) || (open && !VOTHER.test(t.text))) n = Math.max(n, vn(m[1]));
    }
  }
  return n;
}
/** "surtidas" / "mezcladas" on a vapor order is one of each filling (5 tacos), not a catalog item named surtida. */
export function vaporMixed(turns: T): boolean {
  if (!turns.some((t) => t.speaker === "caller" && VAPOR_WORDS.test(t.text))) return false;
  for (let i = 0; i < turns.length; i++) {
    if (!VMIX.test(turns[i].text)) continue;
    const near = `${turns[i - 1]?.text || ""} ${turns[i].text}`;
    if (/(?:^|[^\p{L}])[oó]rden(?:es)?(?![\p{L}])/iu.test(near) && (VAPOR_WORDS.test(near) || vaporOpenAt(turns, i))) return true;
  }
  return false;
}
/** Live + replay: rebuild Tacos al Vapor orders (5 per order) from the latest turn whose filling counts split into whole orders. */
export function applyVaporOrders(cart: any[], turns: T): void {
  // only when the CALLER orders vapor (a staff special-of-the-day list is not an order)
  if (!turns.some((t) => t.speaker === "caller" && VAPOR_WORDS.test(t.text))) return;
  const want = vaporOrderCount(turns);
  let groups: Array<Array<[string, number]>> | null = null;
  for (let i = turns.length - 1; i >= 0 && !groups; i--) {
    const g = vaporChunks(turns[i].text); if (g && (!want || g.length === want)) groups = g;
  }
  if (!groups) {
    const g = vaporChunks(turns.map((t) => t.text).join(" ")); if (g && (!want || g.length === want)) groups = g;
  }
  const fillRe = /papa|potato|frijol|bean|prensado|pork|pollo|chicken|queso|cheese/i;
  const said = turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" ");
  const tortSaid = /\b(?:comal|harina|flour|taquer[oa]s?|street|dorad[oa]s?|hech[oa]s?\s+a\s+mano)\b/iu.test(said);
  for (let i = cart.length - 1; i >= 0; i--) {
    const l = cart[i]; if (l.itemId === VAPOR_ID) { if (groups || want) cart.splice(i, 1); continue; }
    if (tortSaid || !/^sq-taco-/i.test(String(l.itemId))) continue;
    const meats = (l.modifiers || []).map((m: any) => String(m.option)).filter((o: string) => !/^\s*\(T\w*\)|tortilla|salsa|cebolla|cilantro/i.test(o));
    if (meats.every((o: string) => fillRe.test(o))) cart.splice(i, 1);
  }
  const step = "(A) Tacos al Vapor Carne Options (ONLINE)";
  if (groups) for (const g0 of groups) {
    const g = [...g0].sort((a, b) => VFILL.findIndex(([, x]) => x === a[0]) - VFILL.findIndex(([, x]) => x === b[0]));
    const note = "vapor: " + g.map(([o, n]) => `${n} ${VFILL.find(([, x]) => x === o)![2]}`).join(", ");
    cart.push({ itemId: VAPOR_ID, quantity: 1, modifiers: g.slice(0, 3).map(([o]) => ({ step, option: o })), elviNotes: [note] });
  }
  else if (want && vaporMixed(turns)) {
    // marta-vapor (CA1de52ae): "dos órdenes así surtidas" after tacos al vapor = qty N, one of each filling. No surtida SKU.
    const fills = VFILL.map(([, o]) => o);
    cart.push({ itemId: VAPOR_ID, quantity: want, modifiers: fills.map((o) => ({ step, option: o })), elviNotes: ["vapor: " + VFILL.map(([, , w]) => `1 ${w}`).join(", ")] });
  }
  else if (want) {
    // chui1: "una orden de tacos al vapor" / "de" / "pollo, por favor" — fillings named without counts after the vapor ask.
    const ci = turns.findIndex((t) => t.speaker === "caller" && VAPOR_WORDS.test(t.text));
    const after = turns.slice(ci).filter((t) => t.speaker === "caller").slice(0, 4).map((t) => t.text).join(" ");
    const named = VFILL.filter(([, , w]) => new RegExp(`\\b(?:de|con|y|,)\\s+${w === "frijol" ? "frijol(?:es)?" : w === "papa" ? "papas?" : w === "prensado" ? "prensados?" : w}\\b`, "iu").test(after.replace(/[.¿?!]+/g, " ")));
    const fills = named.map(([, o]) => o);
    const note = fills.length === 1 ? [`vapor: 5 ${named[0][2]}`] : fills.length ? [`vapor: ${named.map(([, , w]) => w).join(", ")}`] : [];
    cart.push({ itemId: VAPOR_ID, quantity: want, modifiers: fills.slice(0, 3).map((o) => ({ step, option: o })), ...(note.length ? { elviNotes: note } : {}) });
  }
}
/** Live: once vapor is the open dish, "N órdenes" (surtidas or bare) adds those orders instead of "Listo." / "Dos de qué." */
export function liveVaporOrder(r: any, input: any) {
  const hist: any[] = input?.history || [];
  const tx = String(input?.transcript || "");
  if (!tx) return r;
  const turns: T = [
    ...hist.map((h) => ({ speaker: h.role === "assistant" || h.role === "staff" ? "staff" : "caller", text: String(h.text || "") })),
    { speaker: "caller", text: tx },
  ];
  if (!vaporOrderCount(turns)) return r;
  const draft: any[] = ((input?.cart || []) as any[]).map((l) => ({ ...l, modifiers: [...(l.modifiers || [])], ...(l.elviNotes ? { elviNotes: [...l.elviNotes] } : {}) }));
  const before = draft.filter((l) => l.itemId === VAPOR_ID).reduce((n, l) => n + (Number(l.quantity) || 1), 0);
  applyVaporOrders(draft, turns);
  const lines = draft.filter((l) => l.itemId === VAPOR_ID);
  const after = lines.reduce((n, l) => n + (Number(l.quantity) || 1), 0);
  if (!after || after <= before) return r;
  const acts = (Array.isArray(r?.actions) ? r.actions : []).filter((a: any) => a?.type !== "add_item" || (a.itemId !== VAPOR_ID && !/^sq-taco-/i.test(String(a.itemId))));
  for (const l of lines) acts.push({ type: "add_item", itemId: VAPOR_ID, quantity: l.quantity, modifiers: l.modifiers || [], ...(l.elviNotes ? { elviNotes: l.elviNotes } : {}) });
  const es = input?.language !== "en";
  const mix = vaporMixed(turns);
  const reply = es
    ? `${after} ${after > 1 ? "órdenes" : "orden"} de tacos al vapor${mix ? " surtidas" : ""}. ¿Algo más?`
    : `${after} steamed taco ${after > 1 ? "orders" : "order"}${mix ? ", mixed" : ""}. Anything else?`;
  return { ...r, actions: acts, reply };
}

// chui1 (CA95e4264e): "quesadilla dorada de bistec" + "Supreme" — supreme/suprema = DELUXE Preparada (catalog: "(QD) DELUXE Preparada").
const QD_REG = "sq-qd-quesadilla-dorada-qd-regular-dorada-T5STUH", QD_DLX = "sq-qd-quesadilla-dorada-qd-deluxe-preparada-ZZAV3L";
export function applyQdSupreme(cart: any[], turns: T): void {
  const said = turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" ");
  if (!/\bsuprem[ea]s?\b|\bpreparad[ao]s?\b|\bdeluxe\b/iu.test(said) || /\bregular(?:es)?\b/iu.test(said)) return;
  const qd = cart.filter((l) => l.itemId === QD_REG); if (qd.length !== 1 || cart.some((l) => l.itemId === QD_DLX)) return;
  qd[0].itemId = QD_DLX;
  for (const m of qd[0].modifiers || []) if (/REGULAR Dorada/i.test(String(m.option))) m.option = "(QD) DELUXE Preparada";
  if (qd[0].readback) qd[0].readback = String(qd[0].readback).replace(/\bregular\b/i, "DELUXE");
}

// vapor1: "una quesitoto de chorizo" / "quesitorta" / "queso torta de X" → (QTO) Queso Torta with the meat, when the cart lacks it.
const TORTA_ID = "sq-torta-4GNTTE";
const QT_MEAT: Array<[RegExp, string]> = [[/^(?:bistec|asada|steak)$/iu, "Bistec / Steak"], [/^chorizo$/iu, "Chorizo / Mexican Sausage"], [/^pollo|chicken$/iu, "Pollo / Chicken"],
  [/^(?:al\s*)?pastor$/iu, "Alpastor / Roasted Pork"], [/^carnitas$/iu, "Carnitas / Pulled Pork"], [/^buche$/iu, "Buche / Pork Stomach"], [/^tripas?$/iu, "Tripa / Beef Tripe"],
  [/^lengua$/iu, "Lengua / Beef Tongue"], [/^cabeza$/iu, "Cabeza / Beef Head"], [/^prensado$/iu, "Prensado / Spicy Pork"], [/^milanesa$/iu, "Milanesa / Breaded Steak"]];
const QTO_MODS = (meat: string) => [{ step: "(A) Torta Options", option: "(QTO) Queso Torta (+$0.50)" }, { step: "(B) Q Carnes / Meats", option: meat }];
const isPlainTorta = (l: any) => String(l.itemId).startsWith("sq-torta-") && !(l.modifiers || []).some((x: any) => /QTO/.test(String(x.option)));
const isQuesoTorta = (l: any, meat: string) => String(l.itemId).startsWith("sq-torta-") && (l.modifiers || []).some((x: any) => /QTO/.test(String(x.option))) && (l.modifiers || []).some((x: any) => String(x.option) === meat);
/** "quesitorta" / "que si torta" is a queso torta. It must not stay a plain torta and must not be left off. */
export function applyQuesoTortaSpoken(cart: any[], turns: T): void {
  const add = (qty: number, meat: string) => {
    if (cart.some((l) => isQuesoTorta(l, meat))) return;
    const plain = cart.find((l) => isPlainTorta(l) && (l.modifiers || []).some((x: any) => String(x.option) === meat));
    if (plain) {
      plain.modifiers = QTO_MODS(meat);
      if ((Number(plain.quantity) || 1) < qty) plain.quantity = qty;
      return;
    }
    // A torta already on the cart is not a second queso torta.
    if (cart.some((l) => String(l.itemId || "").startsWith("sq-torta-"))) return;
    cart.push({ itemId: TORTA_ID, quantity: qty, modifiers: QTO_MODS(meat) });
  };
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.speaker !== "caller") continue;
    for (const m of t.text.matchAll(/\b(\d{1,2}|un[oa]?|dos|tres|cuatro)?\s*(?:quesitort[ao]s?|quesitot[ao]s?|queso\s*tortas?)\s+de\s+(al\s+pastor|\p{L}+)/giu)) {
      const meat = QT_MEAT.find(([re]) => re.test(m[2]))?.[1]; if (!meat) continue;
      add(m[1] ? vn(m[1]) || 1 : 1, meat);
    }
    if (!/\bque\s+si\s+tortas?\b|\bquesitort[ao]s?\b|\bqueso\s*tortas?\b/iu.test(t.text)) continue;
    const meatWord = (t.text.match(/\btortas?\s+de\s+(al\s+pastor|\p{L}+)/iu) || [])[1];
    const meat = meatWord ? QT_MEAT.find(([re]) => re.test(meatWord))?.[1] : undefined;
    if (!meat) continue;
    let qty = vn((t.text.match(/\b(\d{1,2}|un[oa]?|dos|tres|cuatro|cinco|seis)\s+tortas?\b/iu) || [])[1] || "") || 0;
    if (!qty) {
      const ask = turns.slice(i + 1).find((row) => row.speaker === "staff" && /\bquesitort/iu.test(row.text));
      const answer = ask ? turns.slice(turns.indexOf(ask) + 1).find((row) => row.speaker === "caller") : undefined;
      qty = vn((String(answer?.text || "").match(/\b(\d{1,2}|un[oa]?|dos|tres|cuatro|cinco|seis)\b/iu) || [])[1] || "") || 1;
    }
    add(qty, meat);
  }
}

// manuel1 (CAe49b30): "una orden de enchiladas … tres de chorizo y tres de prensado" → staff "No [hay/tengo] chorizo, solamente queso,
// papa, frijoles, pollo y prensado" → "las seis de prensado" → 1 Orden de Enchiladas (6), all prensado. A filling the staff named
// for the enchiladas ("la orden de enchilada, la seis de prensado") never becomes a stray dorada / taco line.
export const ENCH_ID = "sq-enchiladas-orden-de-enchiladas-6-6QOYJ5";
const EFILL: Array<[RegExp, string, string]> = [[/^queso$/iu, "Queso / Cheese", "queso"], [/^papas?$/iu, "Papas / Potatoes", "papa"], [/^frijol(?:es)?$/iu, "Frijol / Beans", "frijol"],
  [/^pollo$/iu, "Pollo / Chicken", "pollo"], [/^prensados?$/iu, "Prensado / Pork", "prensado"]];
const DISHES = /\b(enchiladas?|quesadillas?|doradas?|tacos?|gorditas?|tortas?|burritos?|sopes?|huaraches?)\b/giu;
const dishKey = (w: string) => /^enchil/i.test(w) ? "enchilada" : /^(?:quesadill|dorad)/i.test(w) ? "quesadilla" : w.toLowerCase().replace(/s$/, "");
const lineDish = (id: string) => /enchilad/i.test(id) ? "enchilada" : /^sq-(?:qd|quesadilla)/i.test(id) ? "quesadilla" : (id.match(/^sq-([a-z]+)/i)?.[1] || "").replace(/s$/, "");
function mergedTurns(turns: T): Array<{ speaker: string; text: string }> {
  const out: Array<{ speaker: string; text: string }> = [];
  for (const t of turns) { const l = out[out.length - 1]; if (l && l.speaker === t.speaker) l.text += " " + t.text; else out.push({ speaker: t.speaker, text: t.text }); }
  return out;
}
/** meat word → dishes it was attached to (nearest dish word before it in the same merged turn) */
function meatDishes(turns: T, meat: RegExp): Set<string> {
  const out = new Set<string>();
  for (const t of mergedTurns(turns)) {
    const dishes = [...t.text.matchAll(DISHES)].map((m) => ({ i: m.index!, k: dishKey(m[1]) }));
    for (const m of t.text.matchAll(new RegExp(meat.source, "giu"))) { const d = dishes.filter((x) => x.i < m.index!).pop(); if (d) out.add(d.k); }
  }
  return out;
}
export function applyEnchiladaOrder(cart: any[], turns: T): void {
  const callerT = turns.filter((t) => t.speaker === "caller");
  const asked = callerT.find((t) => /\benchiladas?\b/iu.test(t.text));
  const laterOrden = asked ? callerT.find((t) => /\b(?:una?\s+)?[oó]rden(?:es)?\s+de\b/iu.test(t.text) && !/[?¿]/.test(t.text) && /\b(?:queso|pollo|papa|frijol|prensado)\b/iu.test(t.text)) : undefined;
  const ordered = callerT.find((t) => /\benchiladas?\b/iu.test(t.text) && /\b(?:orden(?:es)?|prepar\w*|quiero|me\s+(?:da|das|pones?|puedes)|dame|\d+|un[ao]?|dos|tres)\b/iu.test(t.text) && !/\b(?:tienen|tienes|hay|cuesta|precio)\b/iu.test(t.text)) || laterOrden;
  if (!ordered) return;
  if (turns.some((t) => t.speaker === "staff" && /\benchiladas?\b/iu.test(t.text) && /\b(?:hasta\s+ma[ñn]ana|no\s+(?:hay|tenemos|hicimos|hicieron)|se\s+acabaron)\b/iu.test(t.text))) return;
  const nOrd = Math.max(1, ...callerT.map((t) => t.text.match(/\b(\d|un[ao]?|dos|tres)\s+[oó]rden(?:es)?\s+de\s+enchiladas?\b/iu)).filter(Boolean).map((m) => vn(m![1])));
  // fillings the staff said they don't have ("No, tengo chorizo, solamente…" is ASR for "no tengo")
  const gone = new Set<string>();
  for (const t of turns) if (t.speaker === "staff") for (const m of t.text.matchAll(/\bno,?\s+(?:tengo|hay|tenemos|me\s+queda)\s+(?:de\s+)?(\p{L}+)/giu)) gone.add(m[1].toLowerCase());
  // latest turn after the enchilada order whose filling counts make whole orders of 6 (or "las seis / todas de X")
  const start = turns.indexOf(ordered); let mix: Array<[string, number]> | null = null;
  for (let i = turns.length - 1; i >= start && !mix; i--) {
    const tx = turns[i].text;
    const all = tx.match(/\b(?:las?|los?)\s+(?:seis|6|doce|12|todas?)\s+(?:de\s+)?(\p{L}+)/iu);
    if (all) { const f = EFILL.find(([re]) => re.test(all[1])); if (f) { mix = [[f[1], 6 * nOrd]]; break; } }
    const pairs = [...tx.matchAll(/\b(\d{1,2}|un[oa]?|dos|tres|cuatro|cinco|seis)\s+(?:de\s+)?(\p{L}+)/giu)];
    const got: Array<[string, number]> = []; let ok = false, sum = 0;
    for (const p of pairs) {
      if (/^(?:orden(?:es)?|enchiladas?)$/iu.test(p[2])) continue;
      const f = EFILL.find(([re]) => re.test(p[2])); if (!f || gone.has(p[2].toLowerCase())) { ok = false; got.length = 0; break; }
      got.push([f[1], vn(p[1])]); sum += vn(p[1]); ok = true;
    }
    if (ok && sum === 6 * nOrd && /\benchilad|\bde\s+(?:queso|papa|frijol|pollo|prensado)/iu.test(tx)) mix = got;
  }
  const ex = cart.find((l) => l.itemId === ENCH_ID);
  const step = "(A) Enchiladas Carne Options (ONLINE)";
  const keepOther = (ex?.modifiers || []).filter((m: any) => m.step !== step && !/Carne Options/i.test(String(m.step)));
  const mods = mix ? mix.map(([o]) => ({ step, option: o })) : (ex?.modifiers || []).filter((m: any) => !gone.has(String(m.option).split(" / ")[0].toLowerCase()));
  const note = mix ? ["enchiladas: " + mix.map(([o, n]) => `${n} ${EFILL.find(([, x]) => x === o)![2]}`).join(", ")] : [];
  if (ex) { ex.modifiers = [...mods, ...keepOther]; ex.quantity = nOrd; if (note.length) ex.elviNotes = [...(ex.elviNotes || []).filter((n: string) => !/^enchiladas:/.test(n)), ...note]; }
  else cart.push({ itemId: ENCH_ID, quantity: nOrd, modifiers: mods, ...(note.length ? { elviNotes: note } : {}) });
  // a filling only ever attached to the enchiladas is not another dish's meat
  for (let i = cart.length - 1; i >= 0; i--) {
    const l = cart[i]; if (l.itemId === ENCH_ID) continue; const d = lineDish(String(l.itemId)); if (!d) continue;
    const meats = (l.modifiers || []).map((m: any) => String(m.option)).filter((o: string) => /Carnes|Meats/i.test("") || /\//.test(o)).map((o: string) => o.split(" / ")[0].trim().toLowerCase());
    const fill = meats.find((m: string) => EFILL.some(([re]) => re.test(m))); if (!fill || meats.length > 1) continue;
    const ds = meatDishes(turns, new RegExp(String.raw`\b${fill}\w*\b`));
    if (ds.has("enchilada") && !ds.has(d)) cart.splice(i, 1);
  }
  // "dos quesadillas doradas … de chicharrón duro" → the one QD meat line carries the caller's count
  const qn = Math.max(0, ...callerT.map((t) => t.text.match(/\b(\d|un[ao]?|dos|tres|cuatro|cinco|seis)\s+(?:quesadillas?\s+|qd\s+(?:regular\s+|deluxe\s+)?)?doradas?\b/iu)).filter(Boolean).map((m) => vn(m![1])));
  const qd = cart.filter((l) => /^sq-qd-/i.test(String(l.itemId)));
  if (qn && qd.length === 1 && qd[0].quantity < qn) qd[0].quantity = qn;
}

// daniel-cancel1 (CA175d967, Nov 1 8:40 AM ET): "quisiera cancelar el pedido de Daniel, los dos menudos" → staff "Cancelarlo… está
// bien". A callback cancelling an earlier order is never a new order: empty cart, no auto-accept, no final ticket.
const CANCEL_RE = /\b(?:cancel(?:ar(?:lo|la)?|a|e|o)?|cancell?(?:ing)?|anular)\b[^.?!]{0,25}?\b(?:(?:el|la|mi|su|my|the|our|this|that)\s+)?(?:pedido|orden|order|ordencita|pedidito)\b|\b(?:cancel(?:ar)?(?:lo|la)?)\b[^.?!]{0,10}$|\b(?:ya no (?:quiero|voy a querer) (?:el|la|mi) (?:pedido|orden))\b/i;
const NEW_ORDER_AFTER = /\b(?:y (?:mejor|ahora) (?:quiero|me da|deme|ponme|pongame)|en vez de eso|instead|(?:and|but) (?:i(?:'d| would)? (?:want|like)|can i get|give me)|quiero ordenar|quisiera ordenar|para ordenar otra|place (?:a|an) (?:new )?order)\b/i;
export function isCancelOrderCall(turns: Array<{ speaker: string; text: string }>): boolean {
  const caller = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || ""));
  const i = caller.findIndex((t) => CANCEL_RE.test(t)); if (i < 0) return false;
  const after = caller.slice(i).join(" ").slice(caller[i].search(CANCEL_RE));
  return !NEW_ORDER_AFTER.test(after);
}
// juanFollow1 (CAb6491f): a callback about an order already placed ("he cargado un menudo, pero no me preguntaron mi
// dirección", "mi pedido", "ya pedí") is like status/cancel: no new cart, no auto-accept — unless a clear new order follows.
const EXISTING_ORDER_RE = /\bno me (?:preguntaron|pidieron|tomaron)\b|\bya (?:ped[ií]|hab[ií]a (?:pedido|ordenado|encargado|llamado)|hice (?:un|el|mi) (?:pedido|orden)|orden[eé]|encargu[eé])\b|\b(?:mi|el) (?:pedido|orden)\s+(?:que|de hace|de ahorita|ya|no|est[aá]|lleg|va)\b|\b(?:ahorita|hace (?:rato|un rato|ratito)|hoy)\s+(?:he|hab[ií]a|ya)?\s*(?:cargado|pedido|ordenado|encargado)\b|\b(?:he|hab[ií]a) (?:cargado|encargado) (?:un|una|el|la|unos|unas)\b|\blo (?:ped[ií]|pegu[eé]|encargu[eé]) (?:en|a|al) nombre de\b|\b(?:i )?already (?:ordered|placed|called)\b|\bmy (?:order|food) (?:is|was|from|hasn'?t|didn'?t)\b|\b(?:they|you) didn'?t ask (?:me )?(?:for )?my address\b/i;
const NEW_ORDER_CLEAR = /\b(?:quiero|quisiera|voy a querer) (?:ordenar|pedir|hacer (?:otro|un nuevo|una nueva) (?:pedido|orden))\b|\b(?:otro|un nuevo|una nueva|otra) (?:pedido|orden)\b(?! que)|\b(?:y )?(?:aparte|tambi[eé]n) (?:me (?:pone|pones|da|das)|quiero)\b|\bnew order\b|\b(?:also|and) (?:can i get|i(?:'d| would) like)\b/i;
export function isExistingOrderCall(turns: Array<{ speaker: string; text: string }>): boolean {
  const caller = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || ""));
  const i = caller.findIndex((t) => EXISTING_ORDER_RE.test(t)); if (i < 0) return false;
  if (caller.slice(0, i).some((t) => NEW_ORDER_CLEAR.test(t) || /\b(?:me (?:pone|pones|puede poner|das|da)|quiero|quisiera|para ordenar|hacer un pedido)\b/i.test(t))) return false;
  return !caller.slice(i).some((t) => NEW_ORDER_CLEAR.test(t) || NEW_ORDER_AFTER.test(t));
}
// demi1 (CAc17d837): "this is Demi with the Dollar General" is an affiliation, not a dish, and
// "looking to speak with the restaurant in charge" is not an order. Neither may leave food in the cart.
const SAID_DISH = /\b(?:tacos?|quesadillas?|doradas?|gorditas?|tortas?|burritos?|sopes?|huaraches?|enchiladas?|tamales?|menudos?|po[sz]oles?|birrias?|platillos?|nachos|horchatas?|jarritos?|tostadas?|flautas?|mole|chilaquiles|ceviche|coctel|c[oó]ctel|vapor|sudad[oa]s?)\b/iu;
const IN_CHARGE = /\b(?:(?:speak|talk|speaking|talking)\s+(?:to|with)|(?:looking|want(?:ed)?|need(?:ed)?|trying|like|hoping)\s+to\s+(?:speak|talk)\s+(?:to|with)|(?:can|could|may)\s+i\s+(?:speak|talk)\s+(?:to|with))\s+(?:the\s*,?\s*|a\s+|your\s+)?(?:manager|owner|boss|supervisor|chef|person\s+in\s+charge|someone\s+in\s+charge|whoever(?:'s|\s+is)\s+in\s+charge|restaurant\s+in\s+charge|one\s+in\s+charge)|(?:el|la|al)\s+(?:gerente|encargad[oa]|dueñ[oa])\b|\bhablar\s+con\s+(?:el|la)\s+(?:gerente|encargad[oa]|dueñ[oa]|que\s+est[aá]\s+a\s+cargo)|\bpersona\s+(?:a\s+cargo|encargad[oa])\b|\bqui[eé]n\s+(?:est[aá]|anda)\s+a\s+cargo\b/iu;
/** "Hi, this is Demi with the Dollar General stores" — introduces an affiliation, orders nothing. */
export function isAffiliationIntro(text: string): boolean {
  const t = String(text || "");
  return /\bthis\s+is\s+\p{L}[\p{L}'’-]*\s+with\s+(?:the|a|an)\b/iu.test(t) && !SAID_DISH.test(t);
}
export function isPersonInChargePhrase(text: string): boolean {
  return IN_CHARGE.test(String(text || ""));
}
/** A turn that cannot add food: affiliation intro, or a manager request that names no dish. */
export function nonOrderCallerTurn(text: string): boolean {
  const t = String(text || "");
  if (SAID_DISH.test(t)) return false;
  return isAffiliationIntro(t) || isPersonInChargePhrase(t);
}
const TOTAL_ONLY = /\b(?:forgot to (?:get|ask)(?: for)? the total|just wanted the total|wanted the total price|how much was (?:my|the) (?:order|total)|cu[aá]nto (?:fue|era) (?:mi |el )?(?:total|pedido|orden)|se me olvid[oó] (?:pedir )?el total)\b/iu;
/** A callback that only asks what an order already cost. Staff may recite that order. Nothing new is rung. */
export function isTotalOnlyCall(turns: Array<{ speaker: string; text: string }>): boolean {
  const caller = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || ""));
  if (!TOTAL_ONLY.test(caller.join(" "))) return false;
  if (caller.some((t) => FOOD_W.test(t))) return false;
  if (caller.some((t) => NEW_ORDER.test(t) && !/\btotal\b/iu.test(t))) return false;
  return true;
}
/** The caller asked for a manager / person in charge and never named a dish. Not an order. */
export function isPersonInChargeCall(turns: Array<{ speaker: string; text: string }>): boolean {
  const caller = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || ""));
  if (!caller.some((t) => isPersonInChargePhrase(t))) return false;
  return !caller.some((t) => SAID_DISH.test(t));
}
/** Live: manager / person-in-charge request adds nothing; with no dish said, take a false cart back off. */
export function livePersonInCharge(r: any, input: any) {
  const tx = String(input?.transcript || "");
  const hist: any[] = input?.history || [];
  const caller = [...hist.filter((h) => h.role === "customer" || h.role === "user").map((h) => String(h.text || "")), tx];
  const turn = nonOrderCallerTurn(tx) || (isPersonInChargePhrase(tx) && !SAID_DISH.test(tx));
  if (!turn && !isPersonInChargeCall(caller.map((text) => ({ speaker: "caller", text })))) return r;
  if (SAID_DISH.test(tx) && !isAffiliationIntro(tx)) return r;
  let acts = (Array.isArray(r?.actions) ? r.actions : []).filter((a: any) => a?.type !== "add_item" && a?.type !== "update_item");
  const noDish = !caller.some((t) => SAID_DISH.test(t));
  if (noDish) {
    for (const l of (input?.cart || []) as any[]) if (!acts.some((a: any) => a?.type === "remove_item" && a.itemId === l.itemId)) acts.push({ type: "remove_item", itemId: l.itemId, quantity: l.quantity || 1 });
    if (isPersonInChargePhrase(caller.join(" "))) {
      const en = input?.language === "en";
      return { ...r, actions: acts, reply: en ? "I'm just the order taker. Let me get someone for you." : "Yo solo tomo la orden. Déjeme buscar a quien está a cargo." };
    }
  }
  return acts.length === (r?.actions || []).length ? r : { ...r, actions: acts };
}
/** Live: about an existing order → no adds and never "¿Algo más?" to a complaint. */
export function liveExistingOrder(r: any, input: any) {
  const hist: any[] = input?.history || [];
  const callerSaid = [...hist.filter((h) => h.role === "customer" || h.role === "user").map((h) => String(h.text || "")), String(input?.transcript || "")];
  if (!isExistingOrderCall(callerSaid.map((text) => ({ speaker: "caller", text })))) return r;
  if ((input?.cart || []).length) return r;
  const acts = (Array.isArray(r?.actions) ? r.actions : []).filter((a: any) => a?.type !== "add_item" && a?.type !== "update_item");
  const en = input?.language === "en"; const asks = /\b(?:ordenar|order|algo m[aá]s|anything else|le escucho|carrito|cart|qu[eé] le pongo)\b/i.test(String(r?.reply || ""));
  return { ...r, actions: acts, ...(asks || acts.length !== (r?.actions || []).length ? { reply: en ? "Sure, let me check on your order." : "Claro, déjeme revisar su pedido." } : {}) };
}
/** Live: the caller's turn cancels an earlier order → no item adds, and never "¿Qué le gustaría ordenar?" afterwards. */
export function liveCancelOrder(r: any, input: any) {
  const tx = String(input?.transcript || ""); const hist: any[] = input?.history || [];
  // pedro2: "entonces no quiero nada" — take everything back off, add nothing
  if (isAbandonTurn(tx)) { const rm = ((input?.cart || []) as any[]).map((l: any) => ({ type: "remove_item", itemId: l.itemId, quantity: l.quantity || 1 }));
    return { ...r, actions: [...(Array.isArray(r?.actions) ? r.actions : []).filter((a: any) => a?.type !== "add_item" && a?.type !== "update_item"), ...rm], reply: input?.language === "en" ? "Okay, no problem." : "Muy bien, no hay problema." }; }
  const callerSaid = [...hist.filter((h) => h.role === "customer" || h.role === "user").map((h) => String(h.text || "")), tx];
  if (!isCancelOrderCall(callerSaid.map((text) => ({ speaker: "caller", text })))) return r;
  const acts = (Array.isArray(r?.actions) ? r.actions : []).filter((a: any) => a?.type !== "add_item" && a?.type !== "update_item");
  const en = input?.language === "en"; const asks = /\b(?:ordenar|order|algo m[aá]s|anything else|le escucho|carrito|cart)\b/i.test(String(r?.reply || ""));
  return { ...r, actions: acts, ...(asks || acts.length !== (r?.actions || []).length ? { reply: en ? "Okay, order cancelled." : "Muy bien, pedido cancelado." } : {}) };
}

// pedro2 (CA6db6bee, Nov 1 7:52 PM ET): staff "no tengo pozole hoy" → caller "Oh, no, entonces no quiero nada" and hangs up.
// Giving up on the order ("no quiero nada", "entonces no", "mejor no", "never mind") with no new order and no name/total after
// it is no order: empty cart, no auto-accept.
const ABANDON_RE = /\bno\s+(?:quiero|queremos|voy\s+a\s+(?:querer|pedir|ordenar))\s+nada\b(?!\s+m[aá]s)|\b(?:entonces|pues|mejor)\s+no\b(?!\s+(?:me|le|lo|la|les|con|sin|tan|tanto|muy|pica|pongas?|ponga))(?:\s*(?:quiero|gracias|,|\.|!|$))|\bnever\s?mind\b|\bi\s+don'?t\s+want\s+anything\b(?!\s+else)|\bforget\s+(?:about\s+)?(?:it|the\s+order)\b/iu;
const DONE_RE = /\b(?:(?:es|ser[ií]a|seria)\s+todo|nada\s+m[aá]s|eso\s+es\s+todo|that'?s\s+(?:it|all))\b/iu;
const ORDER_AGAIN = /\b(?:me\s+(?:da|das|pones|puede[sn]?\s+dar)|deme|d[eé]me|dame|ponme|p[oó]ngame|(?<!no\s)quiero|(?<!no\s)quisiera|give\s+me|can\s+i\s+(?:get|have)|i'?ll\s+(?:have|take)|(?<!don'?t\s)i\s+want)\b/iu;
const WRAP_UP = /\b(?:a\s+qu[eé]\s+nombre|nombre\s+(?:para|de\s+la\s+orden)|your\s+name|name\s+for\s+the\s+order|ser[ií]an?\s+\$?\d|\d+\s+d[oó]lares|total\s+(?:es|is|ser[ií]a)|(?:quince|veinte|diez|\d+)\s+minutos|minutes)\b/iu;
export function isAbandonTurn(text: string): boolean { const t = String(text || ""); return ABANDON_RE.test(t) && !DONE_RE.test(t); }
export function isAbandonedOrder(turns: Array<{ speaker: string; text: string }>): boolean {
  let at = -1; turns.forEach((t, i) => { if (t.speaker === "caller" && isAbandonTurn(t.text)) at = i; });
  if (at < 0) return false;
  const after = turns.slice(at + 1);
  if (after.some((t) => t.speaker === "caller" && ORDER_AGAIN.test(String(t.text || "")))) return false;
  if (after.some((t) => t.speaker !== "caller" && WRAP_UP.test(String(t.text || "")))) return false;
  return true;
}
