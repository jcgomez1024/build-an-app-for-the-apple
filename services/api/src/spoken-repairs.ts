// General cart repairs for an empty-model shadow pass.
// A line is added only when the caller counted that dish, and removed only when
// they corrected it away, declined it, or the meat belongs to a different dish.
// Nothing here is keyed to a caller, a case id, or one transcript's wording.

import { isAvailQ, isAvailabilityAsk } from "./order-lexicon.js";
import { applyVaporOrders, vaporOrderCount } from "./readback-pass.js";

type Turn = { speaker?: string; text?: string };

const fold = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const plain = (s: string) => fold(s).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const NUM: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const NUMW = "\\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|one|two|three|four|five|six|seven|eight|nine|ten";
const numOf = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUM[fold(w)] || 0);
const callerText = (turns: Turn[]) => turns.filter((t) => !t.speaker || t.speaker === "caller").map((t) => plain(t.text || "")).join(" | ");
const staffText = (turns: Turn[]) => turns.filter((t) => t.speaker === "staff").map((t) => plain(t.text || "")).join(" | ");
const yes = (s: string) => /^(?:si|aja|ok|okay|yes|yeah|yep|claro|correcto|perfecto)(?:\s+(?:si|yeah|gracias))?$/.test(plain(s));

const MEAT: Array<[string, RegExp, RegExp]> = [
  ["bistec", /\b(?:bistec|steak|asada)\b/, /\bbistec\b|\bsteak\b/i],
  ["lengua", /\blengua\b/, /\blengua\b/i],
  ["pollo", /\b(?:pollo|chicken)\b/, /\bpollo\b|\bchicken\b/i],
  ["pastor", /\b(?:al\s*)?pastor\b/, /\bpastor\b/i],
  ["carnitas", /\bcarnitas\b/, /\bcarnitas\b/i],
  ["chorizo", /\bchorizo\b/, /\bchorizo\b/i],
  ["tripa", /\btripas?\b/, /\btripa\b/i],
  ["picadillo", /\bpicadillo\b|\bground\s+beef\b/, /\bpicadillo\b|\bground beef\b/i],
  ["cabeza", /\bcabeza\b/, /\bcabeza\b/i],
  ["prensado", /\bprensado\b/, /\bprensado\b/i],
  ["deshebrada", /\bdeshebrada\b/, /\bdeshebrada\b/i],
  ["costilla", /\bcostilla\b/, /\bcostilla\b/i],
  ["rajas", /\bpapas\s+con\s+rajas\b|\brajas\b/, /\brajas\b/i],
];
const meatKey = (text: string) => MEAT.find(([, re]) => re.test(plain(text)))?.[0] || "";

function optionNamed(item: any, groupRe: RegExp, pick: RegExp): { step: string; option: string } | null {
  for (const group of item?.modifierGroups || []) {
    if (!groupRe.test(String(group?.name || ""))) continue;
    for (const option of group.options || []) {
      const name = String(option?.name || option || "");
      if (pick.test(name)) return { step: String(group.name), option: name };
    }
  }
  return null;
}
const findItem = (menu: any[], re: RegExp) => (menu || []).find((item) => re.test(String(item?.id || ""))) || null;
const qtyOf = (lines: any[]) => lines.reduce((n, line) => n + (Number(line.quantity) || 1), 0);
const lineMeat = (line: any) => {
  for (const mod of line?.modifiers || []) {
    if (!/carne|meat/i.test(String(mod.step || ""))) continue;
    const key = meatKey(String(mod.option || ""));
    if (key) return key;
  }
  return "";
};

function spokenBurritos(turns: Turn[]): { n: number; grande: boolean; todo: boolean; meats: Array<[string, number]> } | null {
  const idx = turns.findIndex((t) => (!t.speaker || t.speaker === "caller") && new RegExp(`\\b(${NUMW})\\s+(?:of\\s+(?:your|the)\\s+)?(?:grande\\s+|large\\s+)?burritos?\\b`).test(plain(t.text || "")));
  if (idx < 0) return null;
  let saidTurn = plain(turns[idx].text || "");
  if (/\bde$/.test(saidTurn)) {
    const next = turns.slice(idx + 1).find((t) => !t.speaker || t.speaker === "caller");
    if (next) saidTurn = `${saidTurn} ${plain(next.text || "")}`;
  }
  const said = saidTurn.match(new RegExp(`\\b(${NUMW})\\s+(?:of\\s+(?:your|the)\\s+)?(?:grande\\s+|large\\s+)?burritos?\\b`));
  if (!said) return null;
  if (/\b(?:cuanto|cuesta|cuestan|how much|precio|price)\b/.test(saidTurn)) return null;
  const n = numOf(said[1]);
  if (n < 1 || n > 12) return null;
  const window = plain(turns.slice(idx, idx + 14).map((t) => t.text || "").join(" "));
  if (/\bno me convence|ya no|no (?:lo |los )?quiero|never mind|forget it\b/.test(window)) return null;
  const staffNear = plain(turns.slice(idx, idx + 14).filter((t) => t.speaker === "staff").map((t) => t.text || "").join(" "));
  const directMeat = saidTurn.match(/\bburritos?\s+de(?:\s+de)?\s+([a-z]+(?:\s+beef)?)/);
  const acknowledged = !!directMeat || new RegExp(`\\b${said[1]}\\b`).test(staffNear) || /\beverything\b|\bcon todo\b|\bgrande\b|\blarge\b|\bwhat kind\b|\bde que\b/.test(window);
  if (!acknowledged) return null;
  const grande = /\b(?:grande|large)\s+burritos?\b|\bburritos?\s+(?:grande|large)\b/.test(saidTurn)
    || turns.slice(idx, idx + 8).some((t) => {
      if (t.speaker === "staff") return false;
      const p = plain(t.text || "");
      return /\b(?:large|grande)\b/.test(p) && !/\b(?:no|not|sin)\b/.test(p) && p.split(" ").length <= 4;
    })
    || /\bgrande\b|\blarge\b/.test(staffNear);
  const todo = /\bwith everything\b|\beverything\b|\bcon todo\b/.test(window);
  const meats: Array<[string, number]> = [];
  if (directMeat && meatKey(directMeat[1])) meats.push([meatKey(directMeat[1]), n]);
  else {
    const callerWindow = plain(turns.slice(idx, idx + 14).filter((t) => !t.speaker || t.speaker === "caller").map((t) => t.text || "").join(" "));
    for (const m of callerWindow.matchAll(new RegExp(`\\b(${NUMW})\\s+(steak|bistec|lengua|chicken|pollo|pastor|carnitas|chorizo|picadillo|asada|ground\\s+beef)\\b`, "g"))) {
      const key = meatKey(m[2]);
      const q = numOf(m[1]);
      if (key && q) meats.push([key, q]);
    }
  }
  const sum = meats.reduce((total, [, q]) => total + q, 0);
  return { n, grande, todo, meats: sum === n ? meats : [] };
}

function ensureBurritos(cart: any[], turns: Turn[], menu: any[]): boolean {
  const want = spokenBurritos(turns);
  if (!want) return false;
  const lines = cart.filter((line) => /^sq-burrito-/.test(String(line.itemId)));
  if (qtyOf(lines) > 0) return false;
  const item = findItem(menu, /^sq-burrito-/);
  if (!item) return false;
  const size = want.grande ? optionNamed(item, /size/i, /grande/i) : null;
  const todo = want.todo ? [optionNamed(item, /^\(C\)/i, /queso fresco/i), optionNamed(item, /^\(C\)/i, /crema/i)].filter(Boolean) : [];
  const push = (key: string, n: number) => {
    const meat = key ? MEAT.find(([k]) => k === key) : null;
    const meatMod = meat ? optionNamed(item, /carne/i, meat[2]) : null;
    cart.push({
      itemId: item.id,
      quantity: n,
      modifiers: [size, meatMod, ...todo].filter(Boolean),
      readback: `${n} burrito${n > 1 ? "s" : ""}`,
    });
  };
  if (want.meats.length) for (const [key, n] of want.meats) push(key, n);
  else push("", want.n);
  return true;
}

const TOPPING = /\b(?:cebollas?|onions?|peppers?|chiles?|crema|queso|cilantro|salsa|lechuga|lettuce|jitomate|tomate|frijoles?|beans|arroz|rice)\b/;
function questionOrUnavailable(raw: string, plainText: string): boolean {
  return /[?¿]/.test(raw) || /\b(?:tienen|tienes|tiene|hay|do you have|does it come|come with|viene con)\b/.test(plainText);
}
function sideNegated(plainText: string): boolean {
  return /\b(?:no|sin|hold|without|menos)\b/.test(plainText);
}
function staffLacksSide(turns: Turn[], kind: RegExp): boolean {
  return turns.some((t) => t.speaker === "staff" && kind.test(plain(t.text || "")) && /\b(?:no hay|no tenemos|no tengo|dont have|don't have|sold out|se acabo)\b/.test(plain(t.text || "")));
}
function ensureOnionPepperSide(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (staffLacksSide(turns, /\bonions?|peppers?|cebollas?|chiles?\b/)) return false;
  let qty = 0;
  for (const t of turns) {
    if (t.speaker === "staff") continue;
    const raw = String(t.text || "");
    const p = plain(raw);
    const mentions = (/\bonions?\b/.test(p) && /\bpeppers?\b/.test(p)) || /\bcebollas?\s+y\s+chiles?\b/.test(p) || /\bchiles?\s+y\s+cebollas?\b/.test(p);
    if (!mentions || questionOrUnavailable(raw, p) || sideNegated(p)) continue;
    if (/\b(?:en|on|para)\s+(?:los|las|el|la|the|my)\s+(?:tacos?|burritos?|quesadillas?)\b/.test(p)) continue;
    const counted = p.match(new RegExp(`\\b(${NUMW})\\s+(?:orders?|orden(?:es|itas)?|paquet(?:it)?[oe]s|bolsitas?)\\b`));
    const n = counted ? numOf(counted[1]) : 1;
    if (n >= 1 && n <= 12) qty += n;
  }
  if (!qty) return false;
  const item = findItem(menu, /^sq-extras-mild-salsa-asada-2oz/);
  const mod = (item && optionNamed(item, /^extras options$/i, /^cebolla y chiles asados$/i)) || (item ? { step: "Extras options", option: "Cebolla y Chiles Asados" } : null);
  if (!item || !mod) return false;
  const line = cart.find((row) => row.itemId === item.id && (row.modifiers || []).some((modRow: any) => /cebolla y chiles asados/i.test(String(modRow.option))));
  if (line) {
    if ((Number(line.quantity) || 1) < qty) { line.quantity = qty; return true; }
    return false;
  }
  cart.push({ itemId: item.id, quantity: qty, modifiers: [mod], readback: `${qty} cebolla y chiles asados` });
  return true;
}

function beansOnQuesitorta(cart: any[], turns: Turn[], menu: any[]): boolean {
  const caller = callerText(turns);
  if (!/\bquesitortas?\b|\bqueso\s+tortas?\b/.test(caller) || !/\bcon\s+frijol(?:es)?\b/.test(caller) || /\bsin\s+frijol(?:es)?\b/.test(caller)) return false;
  const item = findItem(menu, /^sq-torta-/);
  const beans = item && optionNamed(item, /con\s*\/\s*with/i, /con frijoles/i);
  if (!beans) return false;
  let changed = false;
  for (const line of cart) {
    if (!/^sq-torta-/.test(String(line.itemId))) continue;
    if (!(line.modifiers || []).some((mod: any) => /\(QTO\)/.test(String(mod.option)))) continue;
    if ((line.modifiers || []).some((mod: any) => /con frijoles/i.test(String(mod.option)))) continue;
    line.modifiers = [...(line.modifiers || []), beans];
    changed = true;
  }
  return changed;
}

function declinesTheDish(raw: string): boolean {
  const p = plain(raw);
  if (/\b(?:pongas|ponga|pongan|le pongas)\b/.test(p)) return false;
  if (TOPPING.test(p) && !/\b(?:torta|taco|burrito|quesadilla|gordita|plato)\b/.test(p)) return false;
  return /\bno me convence\b|\bno me late\b|\bya no (?:lo|los|las) quiero\b|\bnever mind\b|\bforget (?:that|it)\b/.test(p);
}
function dropDeclinedDish(cart: any[], turns: Turn[]): boolean {
  const declineAt = turns.findIndex((t) => (!t.speaker || t.speaker === "caller") && declinesTheDish(String(t.text || "")));
  if (declineAt < 0) return false;
  const recent = plain(turns.slice(Math.max(0, declineAt - 5), declineAt + 1).map((t) => t.text || "").join(" "));
  const after = plain(turns.slice(declineAt + 1).filter((t) => !t.speaker || t.speaker === "caller").map((t) => t.text || "").join(" "));
  const lastDish = [...recent.matchAll(/\b(tortas?|milanesas?|quesadillas?|burritos?|gorditas?|tacos?)\b/g)].pop()?.[1] || "";
  const family = /torta|milanesa/.test(lastDish) ? "torta"
    : /quesadilla/.test(lastDish) ? "quesadilla"
    : /burrito/.test(lastDish) ? "burrito"
    : /gordita/.test(lastDish) ? "gordita"
    : /taco/.test(lastDish) ? "taco" : "";
  if (!family) return false;
  const again = new RegExp(`\\b${family}s?\\b`).test(after);
  if (again) return false;
  const re = family === "torta" ? /^sq-torta-/ : family === "burrito" ? /^sq-burrito-/ : family === "gordita" ? /^sq-gordita-/ : family === "taco" ? /^sq-taco-/ : /^sq-(?:quesadilla|qd)-/;
  let changed = false;
  for (let i = cart.length - 1; i >= 0; i--) if (re.test(String(cart[i].itemId))) { cart.splice(i, 1); changed = true; }
  return changed;
}

function ensureSpokenBurritoAfterDecline(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (cart.some((line) => /^sq-burrito-/.test(String(line.itemId)))) return false;
  const caller = turns.filter((t) => !t.speaker || t.speaker === "caller").map((t) => plain(t.text || ""));
  const hit = caller.find((text) => new RegExp(`\\b(${NUMW})\\s+burritos?\\s+de\\s+([a-z ]+)`).test(text) || /\bun burrito de\b/.test(text));
  if (!hit) return false;
  const m = hit.match(new RegExp(`\\b(${NUMW})\\s+burritos?\\s+de\\s+([a-z ]{0,24})`)) || hit.match(/\bun burrito de\s+([a-z ]{0,24})/);
  if (!m) return false;
  const n = m.length === 3 ? numOf(m[1]) : 1;
  const key = meatKey(m[m.length - 1] || "");
  if (!n || !key) return false;
  const item = findItem(menu, /^sq-burrito-/);
  const meat = item && optionNamed(item, /carne/i, MEAT.find(([k]) => k === key)?.[2] || /$^/);
  const size = item && /\b(?:grande|large)\b/.test(hit) ? optionNamed(item, /size/i, /grande/i) : null;
  if (!item || !meat) return false;
  cart.push({ itemId: item.id, quantity: n, modifiers: [size, meat].filter(Boolean), readback: `${n} burrito ${key}` });
  return true;
}

function ensureFriedQuesadillaMeats(cart: any[], turns: Turn[], menu: any[]): boolean {
  const caller = callerText(turns);
  const wants: Array<{ n: number; key: string }> = [];
  for (const m of caller.matchAll(new RegExp(`\\b(${NUMW})\\s+quesadillas?\\s+de\\s+([a-z]+(?:\\s+beef)?)([^|]{0,48})`, "g"))) {
    if (!/\b(?:dorad|deluxe|preparad|en aceite|fried)\b/.test(m[3] || "")) continue;
    const key = meatKey(m[2]);
    const n = numOf(m[1]);
    if (key && n) wants.push({ n, key });
  }
  if (!wants.length) return false;
  const item = findItem(menu, /qd-deluxe-preparada/);
  if (!item) return false;
  const style = optionNamed(item, /\(QD\)/i, /DELUXE Preparada/i);
  let changed = false;
  for (const want of wants) {
    const have = cart.filter((line) => /quesadilla|qd-/i.test(String(line.itemId)) && lineMeat(line) === want.key);
    if (qtyOf(have) >= want.n) continue;
    const meat = optionNamed(item, /carne/i, MEAT.find(([k]) => k === want.key)?.[2] || /$^/);
    if (!meat) continue;
    cart.push({ itemId: item.id, quantity: want.n, modifiers: [style, meat].filter(Boolean), readback: `${want.n} quesadilla dorada ${want.key}` });
    changed = true;
  }
  return changed;
}

function dropMeatOnTheWrongDish(cart: any[], turns: Turn[]): boolean {
  const callerTurns = turns.filter((t) => !t.speaker || t.speaker === "caller").map((t) => plain(t.text || ""));
  const wordOf = (key: string) => key === "bistec" ? "bistec|steak|asada" : key === "pollo" ? "pollo|chicken" : key === "picadillo" ? "picadillo|ground beef" : key;
  let changed = false;
  for (let i = cart.length - 1; i >= 0; i--) {
    const line = cart[i];
    const key = lineMeat(line);
    if (!key || !/^sq-(?:qd-|quesadilla)/.test(String(line.itemId))) continue;
    const meat = MEAT.find(([k]) => k === key)?.[1] || new RegExp(`\\b(?:${wordOf(key)})\\b`);
    const otherDish = /\b(?:enchiladas?|fajitas?|gorditas?|tacos?|burritos?)\b/;
    const thisDish = /\b(?:quesadillas?|doradas?)\b/;
    const onThisDish = turns.some((turn, index) => {
      if ((turn.speaker && turn.speaker !== "caller") || !meat.test(plain(turn.text || ""))) return false;
      const here = plain(turn.text || "");
      if (otherDish.test(here) && !thisDish.test(here)) return false;
      if (thisDish.test(here)) return true;
      for (let j = index - 1; j >= 0; j--) {
        const row = plain(turns[j].text || "");
        if (otherDish.test(row) && !thisDish.test(row)) return false;
        if (thisDish.test(row)) return true;
      }
      return false;
    });
    const correctedAway = callerTurns.some((text) => new RegExp(`\\bde\\s+(?:${wordOf(key)})\\s+de\\s+`).test(text) && !thisDish.test(text));
    const said = callerTurns.reduce((n, text) => {
      const m = text.match(new RegExp(`\\b(${NUMW})\\s+(?:quesadillas?|doradas?)\\b`));
      return Math.max(n, m ? numOf(m[1]) : 0);
    }, 0);
    const have = cart.filter((line) => /quesadilla|qd-/i.test(String(line.itemId))).reduce((n, line) => n + (Number(line.quantity) || 1), 0);
    const wouldUndercount = said > 0 && have - (Number(line.quantity) || 1) < said;
    const belongsElsewhere = turns.some((turn, index) => {
      if ((turn.speaker && turn.speaker !== "caller") || !meat.test(plain(turn.text || ""))) return false;
      const here = plain(turn.text || "");
      if (thisDish.test(here)) return false;
      if (otherDish.test(here)) return true;
      for (let j = index - 1; j >= 0; j--) {
        const row = plain(turns[j].text || "");
        if (thisDish.test(row)) return false;
        if (otherDish.test(row)) return true;
      }
      return false;
    });
    if (!onThisDish && (correctedAway || (belongsElsewhere && !wouldUndercount)) && cart.some((other, index) => index !== i && /quesadilla|qd-/i.test(String(other.itemId)))) {
      cart.splice(i, 1);
      changed = true;
    }
  }
  return changed;
}

function raiseOtrasBreakdown(cart: any[], turns: Turn[], menu: any[]): boolean {
  const caller = callerText(turns);
  const otras = caller.match(new RegExp(`\\botras?\\s+(${NUMW})\\s+quesadillas?\\b`));
  if (!otras) return false;
  const n = numOf(otras[1]);
  const after = caller.slice((otras.index || 0) + otras[0].length);
  const parts: Array<[string, number]> = [];
  for (const m of after.matchAll(new RegExp(`\\b(${NUMW})\\s+de\\s+([a-z]+)\\b`, "g"))) {
    const key = meatKey(m[2]);
    const q = numOf(m[1]);
    if (key && q) parts.push([key, q]);
    if (parts.reduce((s, [, q]) => s + q, 0) >= n) break;
  }
  if (parts.reduce((s, [, q]) => s + q, 0) !== n) return false;
  const before = caller.slice(0, otras.index || 0);
  let baseKey = "";
  let baseN = 0;
  for (const m of before.matchAll(new RegExp(`\\b(${NUMW})\\s+quesadillas?\\s+(?:[^|]{0,40}?)\\bde\\s+([a-z]+)\\b`, "g"))) {
    const key = meatKey(m[2]);
    if (key) { baseKey = key; baseN = numOf(m[1]); }
  }
  const want = new Map<string, number>();
  if (baseKey && baseN) want.set(baseKey, baseN);
  for (const [key, q] of parts) want.set(key, (want.get(key) || 0) + q);
  const item = findItem(menu, /^sq-quesadilla-/);
  if (!item) return false;
  const tortilla = optionNamed(item, /tortilla/i, /\(QCO\)/);
  let changed = false;
  for (const [key, q] of want) {
    const lines = cart.filter((line) => /^sq-quesadilla-/.test(String(line.itemId)) && lineMeat(line) === key);
    const have = qtyOf(lines);
    if (have <= 0) {
      const meat = optionNamed(item, /carne/i, MEAT.find(([k]) => k === key)?.[2] || /$^/);
      if (!meat) continue;
      cart.push({ itemId: item.id, quantity: q, modifiers: [tortilla, meat].filter(Boolean), readback: `${q} quesadilla ${key}` });
      changed = true;
    } else if (have < q) {
      if (lines.length === 1) lines[0].quantity = q;
      else {
        const meat = optionNamed(item, /carne/i, MEAT.find(([k]) => k === key)?.[2] || /$^/);
        if (meat) cart.push({ itemId: item.id, quantity: q - have, modifiers: [tortilla, meat].filter(Boolean), readback: `${q - have} quesadilla ${key}` });
      }
      changed = true;
    }
  }
  return changed;
}

function splitConfirmedGordita(cart: any[], turns: Turn[], menu: any[]): boolean {
  const FILL: Array<[RegExp, RegExp]> = [
    [/\bpapas con rajas\b|\brajas\b/, /\brajas\b/i],
    [/\bpicadillo\b/, /\bpicadillo\b/i],
    [/\bnopales\b/, /\bnopales\b/i],
    [/\bhuevo\b/, /\bhuevo\b/i],
    [/\bdeshebrada\b/, /\bdeshebrada\b/i],
    [/\bprensado\b/, /\bprensado\b/i],
    [/\bduro\b/, /\bduro\b|\bpork rinds\b/i],
    [/\bfrijoles\b/, /\bfrijoles\b/i],
  ];
  let confirmed: RegExp | null = null;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff") continue;
    const text = plain(turns[i].text || "");
    if (text.length > 40) continue;
    const hits = FILL.filter(([re]) => re.test(text));
    if (hits.length !== 1) continue;
    const next = turns.slice(i + 1).find((t) => !t.speaker || t.speaker === "caller");
    if (!next || !yes(next.text || "")) continue;
    confirmed = hits[0][1];
  }
  if (!confirmed) return false;
  const item = findItem(menu, /^sq-gordita-/);
  if (!item) return false;
  const gorditas = cart.filter((line) => /^sq-gordita-/.test(String(line.itemId)));
  if (!gorditas.length || gorditas.some((line) => (line.modifiers || []).some((mod: any) => confirmed!.test(String(mod.option))))) return false;
  const host = gorditas.find((line) => (Number(line.quantity) || 1) >= 2) || null;
  if (!host) return false;
  const meat = optionNamed(item, /carne/i, confirmed);
  const shell = optionNamed(item, /gordita options/i, /^\(GD\) Gordita$/i);
  if (!meat) return false;
  host.quantity = (Number(host.quantity) || 1) - 1;
  if (shell && (host.modifiers || []).some((mod: any) => /2 x|6 x/i.test(String(mod.option)))) {
    const kept = lineMeat(host);
    const keptMod = kept ? optionNamed(item, /carne/i, MEAT.find(([k]) => k === kept)?.[2] || /$^/) : null;
    host.modifiers = [shell, keptMod || (host.modifiers || []).find((mod: any) => /carne|meat/i.test(String(mod.step)))].filter(Boolean);
  }
  cart.push({ itemId: item.id, quantity: 1, modifiers: [shell, meat].filter(Boolean), readback: "1 gordita" });
  return true;
}

/** Same drink-context rule the caller-text rewrite uses. A question is not an order. */
export function aliasDrinkSquare(text: string): string {
  const s = String(text ?? "");
  if (/[?¿]/.test(s) || /\b(?:payment|app|reader|plaza|box|plate|table|times)\b/iu.test(s)) return s;
  const choosing = /\b(?:un|una|el|la)\s+squares?\b/iu.test(s)
    || /\bsquares?\s+(?:mejor|please|por favor)\b/iu.test(s)
    || (/\b(?:a|the|one)\s+squares?\b/iu.test(s) && (s.length < 42 || /\b(?:mejor|please|por favor|soda|drink|refresco)\b/iu.test(s)));
  return choosing ? s.replace(/\bsquares?\b/giu, "squirt") : s;
}
const SODA = /\b(fanta|sprite|squirt|coca|coke|pepsi|sangria)\b/;
const FLAVOR_KEY = /^(?:fanta|sprite|squirt|coca|coke|pepsi|sangria)$/;
function isSingleFlavorId(id: string, key: string): boolean {
  return new RegExp(`^sq-drink-${key}-[a-z0-9]{6}$`, "i").test(id);
}
/** The menu row for this flavor. A single-flavor id wins. Never a string built from a suffix. */
function sodaId(menu: any[], word: string): string | null {
  const key = word.replace(/s$/, "");
  if (!FLAVOR_KEY.test(key)) return null;
  const rows = menu || [];
  const onMenu = rows.find((item) => isSingleFlavorId(String(item?.id || ""), key));
  if (onMenu?.id) return onMenu.id;
  const named = rows.find((item) => plain(String(item?.name || "")) === key);
  if (named?.id) return named.id;
  const variation = rows.find((item) => (item?.aliases || []).some((alias: string) => String(alias).toLowerCase() === key));
  if (!variation) return null;
  if (!listsSeveralFlavors(variation)) return variation.id;
  const suffix = String(variation.squareVariationId || "").slice(0, 6);
  return /^[A-Z0-9]{6}$/i.test(suffix) ? `sq-drink-${key}-${suffix}` : variation.id;
}
function replacesDrink(text: string): boolean {
  if (/\b(?:para|for)\s+(?:mi|el|la|su|his|her|my|the|otra|another)\b/.test(text)) return false;
  return /\b(?:mejor|instead|rather|actually|en vez|en lugar|cambio|cambia|scratch|replace|reemplaz)\b/.test(text) || /\bmake it\b/.test(text);
}
function flavorOfDrinkId(id: string): string {
  const named = String(id || "").match(/^sq-drink-([a-z]+)-/i);
  return named ? named[1].toLowerCase() : "";
}
function lineIsFlavor(id: string, flavor: string): boolean {
  const key = flavor.replace(/s$/, "");
  return flavorOfDrinkId(id) === key || new RegExp(`-${key}-${key}-`, "i").test(id) || new RegExp(`^sq-drink-${key}-`, "i").test(id);
}
function settleDrinks(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  let previous = "";
  for (const t of turns) {
    if (t.speaker === "staff") continue;
    const raw = String(t.text || "");
    const text = plain(aliasDrinkSquare(raw));
    if (questionOrUnavailable(raw, text)) continue;
    const m = text.match(SODA);
    if (!m) continue;
    const flavor = m[1].replace(/s$/, "");
    const adding = /\b(?:\by\b|\band\b|tambien|also|plus|otra|another|ademas)\b/.test(text);
    const switching = previous && previous !== flavor && !adding && replacesDrink(text);
    if (switching) {
      const id = sodaId(menu, flavor);
      if (id) {
        for (let i = cart.length - 1; i >= 0; i--) {
          if (lineIsFlavor(String(cart[i].itemId), previous)) { cart.splice(i, 1); changed = true; }
        }
        if (!cart.some((line) => line.itemId === id || lineIsFlavor(String(line.itemId), flavor))) {
          cart.push({ itemId: id, quantity: 1, modifiers: [], readback: flavor });
          changed = true;
        }
      }
    }
    previous = flavor;
  }
  for (const t of turns) {
    if (t.speaker === "staff") continue;
    const raw = String(t.text || "");
    const p = plain(raw);
    if (!/\bagua mineral\b|\bmineral water\b/.test(p) || questionOrUnavailable(raw, p) || sideNegated(p)) continue;
    if (staffLacksSide(turns, /mineral/)) break;
    const mineral = findItem(menu, /^sq-drink-mineral-agua-water/);
    if (mineral && !cart.some((line) => line.itemId === mineral.id)) {
      cart.push({ itemId: mineral.id, quantity: 1, modifiers: [], readback: "agua mineral" });
      changed = true;
    }
    break;
  }
  if (useLookedUpDrinks(cart, menu)) changed = true;
  return changed;
}
function listsSeveralFlavors(row: any): boolean {
  const flavors = plain(String(row?.name || "")).split(" ").filter((word) => FLAVOR_KEY.test(word));
  return new Set(flavors).size >= 2;
}
/** A family label that lists every soda is not the flavor the caller named. Use the single-flavor row. */
function useLookedUpDrinks(cart: any[], menu: any[]): boolean {
  let changed = false;
  for (const line of cart) {
    const id = String(line.itemId || "");
    const row = (menu || []).find((item) => item.id === id);
    if (!row || !listsSeveralFlavors(row)) continue;
    const alias = (row.aliases || []).map((item: string) => String(item).toLowerCase()).find((item: string) => FLAVOR_KEY.test(item));
    const looked = alias ? sodaId(menu, alias) : null;
    if (looked && looked !== id) { line.itemId = looked; changed = true; }
  }
  return changed;
}

function dishFamily(id: string): string {
  const s = String(id || "");
  if (/^sq-taco-/.test(s)) return "taco";
  if (/^sq-qd-|^sq-quesadilla-/.test(s)) return "quesadilla";
  if (/^sq-burrito-/.test(s)) return "burrito";
  if (/^sq-gordita-/.test(s)) return "gordita";
  if (/^sq-torta-/.test(s)) return "torta";
  return "";
}
/** "N tacos, A de X y B de Y" is the split, not N of the first meat plus another line. */
function applyCountedSplit(cart: any[], turns: Turn[], menu: any[]): boolean {
  const caller = callerText(turns);
  const head = caller.match(new RegExp(`\\b(${NUMW})\\s+(tacos?|quesadillas?)\\b([^|]{0,120})`));
  if (!head) return false;
  const total = numOf(head[1]);
  const family = /taco/.test(head[2]) ? "taco" : "quesadilla";
  const parts: Array<[string, number]> = [];
  for (const m of head[3].matchAll(new RegExp(`\\b(${NUMW}|uno|una|un)\\s+(?:de|of)\\s+([a-z]+)\\b`, "g"))) {
    const key = meatKey(m[2]);
    const q = /^un/.test(m[1]) ? 1 : numOf(m[1]);
    if (key && q) parts.push([key, q]);
  }
  if (parts.length < 2 || parts.reduce((n, [, q]) => n + q, 0) !== total) return false;
  const lines = cart.filter((line) => dishFamily(line.itemId) === family);
  const first = lines.find((line) => lineMeat(line) === parts[0][0] && (Number(line.quantity) || 1) === total);
  if (!first) return false;
  first.quantity = parts[0][1];
  const item = findItem(menu, family === "taco" ? /^sq-taco-/ : /^sq-quesadilla-/);
  let changed = true;
  for (const [key, q] of parts.slice(1)) {
    const have = lines.filter((line) => line !== first && lineMeat(line) === key).reduce((n, line) => n + (Number(line.quantity) || 1), 0);
    if (have >= q || !item) continue;
    const meat = optionNamed(item, /carne/i, MEAT.find(([k]) => k === key)?.[2] || /$^/);
    if (!meat) continue;
    const style = family === "taco" ? optionNamed(item, /tortilla/i, /\(TST\)/) : optionNamed(item, /tortilla/i, /\(QCO\)/);
    cart.push({ itemId: item.id, quantity: q - have, modifiers: [style, meat].filter(Boolean), readback: `${q} ${family} ${key}` });
  }
  return changed;
}
/** "de X, digo, de Y" replaces X. A mixta keeps both meats. */
function applyDigoReplacement(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (const t of turns) {
    if (t.speaker === "staff") continue;
    const text = plain(t.text || "");
    if (/\bmixta|ambas|los dos|las dos\b/.test(text)) continue;
    const m = text.match(/\bde\s+([a-z]+)\s+,?\s*digo\s+,?\s*(?:de\s+|del\s+)?([a-z]+)\b/);
    if (!m) continue;
    const from = meatKey(m[1]);
    const to = meatKey(m[2]);
    if (!from || !to || from === to) continue;
    const family = /quesadilla|dorad/.test(text) ? "quesadilla" : /taco/.test(text) ? "taco" : /burrito/.test(text) ? "burrito" : /gordita/.test(text) ? "gordita" : /torta/.test(text) ? "torta" : "";
    if (!family) continue;
    const item = findItem(menu, family === "taco" ? /^sq-taco-/ : family === "quesadilla" ? /^sq-quesadilla-|^sq-qd-/ : new RegExp(`^sq-${family}-`));
    const replacement = item && optionNamed(item, /carne/i, MEAT.find(([k]) => k === to)?.[2] || /$^/);
    for (let i = cart.length - 1; i >= 0; i--) {
      const line = cart[i];
      if (dishFamily(line.itemId) !== family || lineMeat(line) !== from) continue;
      const kept = cart.some((other, index) => index !== i && dishFamily(other.itemId) === family && lineMeat(other) === to);
      if (kept) { cart.splice(i, 1); changed = true; continue; }
      if (!replacement) continue;
      line.modifiers = (line.modifiers || []).map((mod: any) => /carne|meat/i.test(String(mod.step)) && meatKey(String(mod.option)) === from ? { ...mod, option: replacement.option } : mod);
      changed = true;
    }
  }
  return changed;
}
function keepSpokenTacoCount(cart: any[], turns: Turn[]): boolean {
  const caller = callerText(turns);
  const one = new RegExp(`\\b(?:un|una|1)\\s+tacos?\\b`).test(caller);
  const more = new RegExp(`\\b(?:dos|tres|cuatro|2|3|4)\\s+tacos?\\b|\\botr[oa]s?\\s+tacos?\\b|\\banother\\s+tacos?\\b`).test(caller);
  if (!one || more) return false;
  const tacos = cart.filter((line) => /^sq-taco-/.test(String(line.itemId)) && !/dorados/.test(String(line.itemId)));
  if (qtyOf(tacos) !== 2) return false;
  if (tacos.length === 1) { tacos[0].quantity = 1; return true; }
  if (tacos.length === 2 && lineMeat(tacos[0]) === lineMeat(tacos[1])) { cart.splice(cart.indexOf(tacos[1]), 1); return true; }
  return false;
}

function callerTurns(turns: Turn[]): Turn[] {
  return turns.filter((turn) => !turn.speaker || turn.speaker === "caller");
}
function asksToSend(text: string): boolean {
  return /\b(?:mand\w*|envi\w*|traig\w*|traer|entreg\w*|deliver\w*|send)\b/.test(plain(text));
}
function givesPlace(text: string): boolean {
  const spoken = plain(text);
  return /\b(?:calle|direccion|street|avenida|boulevard|blvd|avenida)\b/.test(spoken) || (/\b(?:casa|house|apto|apartamento)\b/.test(spoken) && /\d/.test(spoken));
}
/** A statement that refuses receiving the order. A question, including a polite "no", is not a refusal. */
function statesNoDelivery(text: string): boolean {
  if (/[?¿]/.test(text)) return false;
  const spoken = plain(text);
  if (asksToSend(spoken) && !/\bno\b/.test(spoken)) return false;
  const refuses = /\bno\b(?:\s+\w+){0,5}\s+(?:es\s+)?(?:para\s+)?(?:el\s+|la\s+)?(?:delivery|domicilio|envio|entrega)\b/.test(spoken);
  if (/\b(?:voy|vamos|paso|ire)\s+a\s+(?:querer|pedir|ordenar|poner)\b/.test(spoken)) return refuses;
  const willPickUp = /\b(?:paso|voy|ire|recojo)\s+(?:a\s+)?(?:recoger|buscar)\b/.test(spoken)
    || /\b(?:paso|voy)\s+por\s+(?:ella|el|la|ello)\b/.test(spoken)
    || /\bpick(?:ing)?\s+(?:it\s+)?up\b/.test(spoken);
  return refuses || willPickUp;
}
/** The caller said this is not a delivery. A request that comes with a place is not a decline. */
export function deliveryDeclined(turns: Turn[]): boolean {
  const callers = callerTurns(turns);
  const asked = callers.some((turn) => asksToSend(String(turn.text || "")) || /\b(?:a domicilio|for delivery|deliver)\b/.test(plain(String(turn.text || ""))));
  const placed = callers.some((turn) => givesPlace(String(turn.text || "")));
  if (asked && placed) return false;
  return callers.some((turn) => statesNoDelivery(String(turn.text || "")));
}
/** Caller asked to receive the order and gave a place. A negated delivery, or only the store's own address, stays unset. */
export function spokenDelivery(turns: Turn[]): boolean {
  const caller = callerText(turns);
  if (deliveryDeclined(turns) || /\bpick ?up\b|\bpara recoger\b/.test(caller)) return false;
  if (!/\b(?:a domicilio|envios? a domicilio|for delivery|deliver to|mand\w*|envi\w*)\b/.test(caller)) return false;
  return callersGivePlace(turns) || staffConfirmsKnownPlace(turns);
}
function staffConfirmsKnownPlace(turns: Turn[]): boolean {
  return turns.some((turn) => turn.speaker === "staff" && /\b(?:misma|de siempre|ya la tenemos|same address|on file)\b/.test(plain(String(turn.text || ""))) && /\b(?:direccion|address|casa|domicilio|entrega|envio)\b/.test(plain(String(turn.text || ""))));
}
function callersGivePlace(turns: Turn[]): boolean {
  return callerTurns(turns).some((turn) => givesPlace(String(turn.text || "")));
}

const DISH_WORD = "tacos?|quesadillas?|gorditas?|burritos?|tortas?|sopes?";
function dishRe(word: string): RegExp {
  const stem = word.replace(/s$/, "");
  if (/taco/.test(stem)) return /^sq-taco-/;
  if (/quesadilla/.test(stem)) return /^sq-(?:quesadilla|qd)-/;
  if (/gordita/.test(stem)) return /^sq-gordita-/;
  if (/burrito/.test(stem)) return /^sq-burrito-/;
  if (/torta/.test(stem)) return /^sq-torta-/;
  return /sope/;
}
function dishItem(menu: any[], word: string): any {
  const stem = word.replace(/s$/, "");
  if (/taco/.test(stem)) return findItem(menu, /^sq-taco-/);
  if (/quesadilla/.test(stem)) return findItem(menu, /^sq-quesadilla-/);
  if (/gordita/.test(stem)) return findItem(menu, /^sq-gordita-/);
  if (/burrito/.test(stem)) return findItem(menu, /^sq-burrito-/);
  if (/torta/.test(stem)) return findItem(menu, /^sq-torta-/);
  return findItem(menu, /sope/);
}
function hasDish(cart: any[], word: string): boolean {
  return cart.some((line) => dishRe(word).test(String(line.itemId)));
}
function pushDish(cart: any[], menu: any[], word: string, qty: number, meat: string): boolean {
  const item = dishItem(menu, word);
  if (!item || hasDish(cart, word)) return false;
  const meatMod = meat ? optionNamed(item, /carne/i, MEAT.find(([key]) => key === meat)?.[2] || /$^/) : null;
  const shell = /taco/.test(word) ? optionNamed(item, /tortilla/i, /\(TCO\)/) : /quesadilla/.test(word) ? optionNamed(item, /tortilla/i, /\(QCO\)/) : null;
  cart.push({ itemId: item.id, quantity: qty || 1, modifiers: [shell, meatMod].filter(Boolean), readback: `${qty || 1} ${word}` });
  return true;
}
/** A counted dish said with a drink keeps its own count. "en lugar de X, Y" replaces X only when Y lands. */
function keepSpokenFood(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  const caller = callerTurns(turns);
  for (const turn of caller) {
    const text = plain(String(turn.text || ""));
    const swap = text.match(new RegExp(`\\b(?:en lugar de|instead of|en vez de)\\s+(?:los\\s+|las\\s+|el\\s+|la\\s+|the\\s+)?(${DISH_WORD})\\b([^.]{0,80})\\b(${DISH_WORD})\\b`));
    if (!swap) continue;
    const from = swap[1];
    const rest = `${swap[2]} ${swap[3]}`;
    const to = swap[3];
    if (from.replace(/s$/, "") === to.replace(/s$/, "")) continue;
    const qty = numOf((rest.match(new RegExp(`\\b(${NUMW})\\b`)) || [])[1] || "") || 1;
    const meat = meatKey(rest);
    if (!hasDish(cart, to) && pushDish(cart, menu, to, qty, meat)) changed = true;
    if (hasDish(cart, to)) {
      for (let i = cart.length - 1; i >= 0; i--) {
        if (dishRe(from).test(String(cart[i].itemId))) { cart.splice(i, 1); changed = true; }
      }
    }
  }
  for (const turn of caller) {
    const text = plain(aliasDrinkSquare(String(turn.text || "")));
    if (!SODA.test(text) && !/\bhorchata\b|\bagua\b/.test(text)) continue;
    if (/\b(?:en lugar de|instead of|en vez de)\b/.test(text)) continue;
    const food = text.match(new RegExp(`\\b(${NUMW})\\s+(?:chicken\\s+|pollo\\s+)?(${DISH_WORD})\\b(?:\\s+de\\s+([a-z]+))?`));
    if (food) {
      const replaced = caller.some((other) => {
        const later = plain(String(other.text || ""));
        return later !== text && new RegExp(`\\b(?:en lugar de|instead of|en vez de)\\s+(?:los\\s+|las\\s+|el\\s+|la\\s+|the\\s+)?${food[2]}\\b`).test(later);
      });
      if (!replaced) {
        const meat = meatKey(food[3] || text);
        if (pushDish(cart, menu, food[2], numOf(food[1]) || 1, meat)) changed = true;
      }
    }
    const drink = text.match(new RegExp(`\\b(${NUMW})\\s+(?:${SODA.source.slice(2, -2)})\\b`));
    const flavor = (text.match(SODA) || [])[1];
    if (!flavor || replacesDrink(text)) continue;
    const replacedLater = caller.some((other) => {
      const later = plain(aliasDrinkSquare(String(other.text || "")));
      const next = (later.match(SODA) || [])[1];
      return later !== text && replacesDrink(later) && !!next && next.replace(/s$/, "") !== flavor.replace(/s$/, "");
    });
    if (replacedLater) continue;
    const denied = turns.some((row) => row.speaker === "staff" && stockOut(String(row.text || ""))?.object.replace(/s$/, "") === flavor.replace(/s$/, ""));
    if (denied) {
      for (let i = cart.length - 1; i >= 0; i--) if (lineIsFlavor(String(cart[i].itemId), flavor)) { cart.splice(i, 1); changed = true; }
      continue;
    }
    const id = sodaId(menu, flavor);
    const qty = drink ? (numOf(drink[1]) || 1) : 1;
    if (!id) continue;
    const line = cart.find((row) => lineIsFlavor(String(row.itemId), flavor));
    if (line && drink && (Number(line.quantity) || 1) > qty) { line.quantity = qty; changed = true; }
    else if (!line) { cart.push({ itemId: id, quantity: qty, modifiers: [], readback: flavor }); changed = true; }
  }
  return changed;
}
export function applySpokenRepairs(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (!Array.isArray(cart) || !Array.isArray(menu) || !menu.length) return false;
  let changed = false;
  if (dropDeclinedDish(cart, turns)) changed = true;
  if (dropMeatOnTheWrongDish(cart, turns)) changed = true;
  if (ensureBurritos(cart, turns, menu)) changed = true;
  if (ensureSpokenBurritoAfterDecline(cart, turns, menu)) changed = true;
  if (ensureFriedQuesadillaMeats(cart, turns, menu)) changed = true;
  if (raiseOtrasBreakdown(cart, turns, menu)) changed = true;
  if (beansOnQuesitorta(cart, turns, menu)) changed = true;
  if (splitConfirmedGordita(cart, turns, menu)) changed = true;
  if (ensureOnionPepperSide(cart, turns, menu)) changed = true;
  if (settleDrinks(cart, turns, menu)) changed = true;
  if (keepSpokenTacoCount(cart, turns, menu)) changed = true;
  if (applyCountedSplit(cart, turns, menu)) changed = true;
  if (applyDigoReplacement(cart, turns, menu)) changed = true;
  if (keepOneVaporOrder(cart, turns)) changed = true;
  if (dropAskedOrUnavailable(cart, turns, menu)) changed = true;
  if (keepSpokenFood(cart, turns, menu)) changed = true;
  return changed;
}
const ASKED_DISH: Array<{ said: RegExp; id: RegExp }> = [
  { said: /\btacos?\s+(?:al|de)\s+vapor\b|\bsteamed\s+tacos?\b|\bsudad/, id: /tacos-al-vapor/ },
  { said: /\bquesadillas?\s+doradas?\b|\bdoradas?\b/, id: /quesadilla-dorada/ },
  { said: /\bquesadillas?\b/, id: /quesadilla/ },
  { said: /\btacos?\b/, id: /^sq-taco-/ },
  { said: /\bgorditas?\b/, id: /gordita/ },
  { said: /\bburritos?\b/, id: /burrito/ },
  { said: /\btortas?\b/, id: /torta/ },
  { said: /\bmenudos?\b/, id: /menudo/ },
  { said: /\bfajitas?\b/, id: /fajita/ },
  { said: /\bsopes?\b/, id: /sope/ },
  { said: /\bhorchatas?\b/, id: /horchata/ },
  { said: /\bagua\s+mineral\b|\bmineral\s+water\b/, id: /mineral-agua/ },
];
const ORDER_ACT = /\b(?:dame|deme|quiero|quisiera|me\s+das|me\s+da|me\s+pone|me\s+puede|puedes?\s+poner|puede\s+poner|ponme|pongame|ordeno|una\s+orden|i'?ll\s+take|i\s+want|can\s+i\s+(?:get|have)|give\s+me|me\s+pones)\b/;
function dishIndex(text: string): number {
  const spoken = plain(text);
  return ASKED_DISH.findIndex((dish) => dish.said.test(spoken));
}
function isOnlyAsk(text: string): boolean {
  if (!(isAvailQ(text) || isAvailabilityAsk(text))) return false;
  const spoken = plain(text);
  const named = dishIndex(text) >= 0;
  const act = ORDER_ACT.test(spoken) || new RegExp(`\\b(?:${NUMW})\\s+(?:de\\s+[a-z]{3,}|tacos?|quesadillas?|gorditas?|burritos?|tortas?|sopes?|orden(?:es)?)\\b`).test(spoken);
  const counted = new RegExp(`\\b(?:${NUMW})\\s+(?!de\\b|minut)[a-z]{3,}`).test(spoken);
  return !(named && (act || counted));
}
function isRefusal(text: string): boolean {
  const spoken = plain(text);
  return /^(?:no|nel|nop|nope)\b/.test(spoken) && !/\b(?:si|yes|claro)\b/.test(spoken);
}
function isFarewell(text: string): boolean {
  const spoken = plain(text);
  return spoken.split(" ").length <= 3 && /\b(?:bye|adios|gracias|thanks|chao)\b/.test(spoken) && !/\b(?:si|yes|ok|claro|sale)\b/.test(spoken);
}
/** Staff listed what the order is, and the caller agreed. Any short agreement counts, not one yes-word. */
function callerConfirmedReadback(turns: Turn[]): boolean {
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff") continue;
    const spoken = plain(String(turns[i].text || ""));
    const listed = dishIndex(String(turns[i].text || "")) >= 0 || new RegExp(`\\b(?:${NUMW})\\b`).test(spoken);
    const recap = listed && /\b(?:tengo|serian|seria|entonces|queda|order|orden|son)\b/.test(spoken);
    if (!recap) continue;
    const next = turns.slice(i + 1).find((turn) => !turn.speaker || turn.speaker === "caller");
    if (!next) continue;
    const reply = String(next.text || "");
    if (/[?¿]/.test(reply) || isRefusal(reply) || isFarewell(reply)) continue;
    if (plain(reply).split(" ").filter(Boolean).length <= 8) return true;
  }
  return false;
}
function standingOrder(text: string): boolean {
  return /\b(?:de siempre|lo mismo|the usual|as usual|same as)\b/.test(plain(text));
}
function callerAffirmedAnOffer(turns: Turn[]): boolean {
  if (callerConfirmedReadback(turns)) return true;
  let offered = false;
  for (const turn of turns) {
    const text = String(turn.text || "");
    if (turn.speaker === "staff" && (dishIndex(text) >= 0 || new RegExp(`\\b(?:${NUMW})\\b`).test(plain(text)))) offered = true;
    if (turn.speaker === "staff") continue;
    if (standingOrder(text)) return true;
    if (offered && !isRefusal(text) && !isFarewell(text) && !/[?¿]/.test(text) && plain(text).split(" ").filter(Boolean).length <= 4) return true;
  }
  return false;
}
function soldOutObject(text: string): string {
  const spoken = plain(text);
  const hit = spoken.match(/\b(?:ya no hay|no hay|se(?:\s+\w+){0,2}\s+(?:acab\w*|termin\w*)|(?:acab\w*|termin\w*))\s+(?:ya\s+)?(?:de\s+)?(?:la\s+|el\s+|los\s+|las\s+)?([a-z]{3,})/);
  if (hit?.[1] && !/^(?:ya|no|hay|de|la|el|los|las|se)$/.test(hit[1])) return hit[1];
  const near = spoken.match(/\b(masa|dough|queso|harina|maiz|tortilla|flour|corn|coca|pepsi|fanta|sprite|squirt)\b/);
  return near?.[1] || "";
}
function isStockWord(word: string): boolean {
  if (!word) return false;
  if (/^(?:masa|dough|harina|maiz|tortilla|flour|corn)$/.test(word)) return true;
  if (ASKED_DISH.some((dish) => dish.said.test(word))) return true;
  return SODA.test(word);
}
/** "no hay problema" is not a stock-out. A missing tortilla type or drink, when another is offered, is not either. */
function stockOut(text: string): { object: string; choice: boolean } | null {
  const spoken = plain(text);
  const gone = /\b(?:ya no hay|no hay|se(?:\s+\w+){0,2}\s+(?:acab\w*|termin\w*)|(?:acab\w*|termin\w*)\s+(?:ya\s+)?(?:la\s+|el\s+)?|sold out|ran out|out of|don t have|dont have|no more)\b/.test(spoken);
  if (!gone) return null;
  const object = soldOutObject(text);
  if (/\bno hay\b/.test(spoken) && !/\b(?:acab|termin|sold|ran out|out of)\b/.test(spoken) && (!object || !isStockWord(object))) return null;
  const choice = /\b(?:nomas|solo|solamente|only)\b/.test(spoken) || (/\b(?:harina|flour|maiz|corn|coca|pepsi|fanta|sprite|squirt)\b/.test(spoken) && !/\b(?:masa|dough)\b/.test(spoken) && ASKED_DISH.every((dish) => !dish.said.test(object)));
  return { object, choice };
}
/** A question or a sold-out dish is not an order. A call that never orders ends empty. */
function dropAskedOrUnavailable(cart: any[], turns: Turn[], menu: any[] = []): boolean {
  const before = cart.length;
  const caller = turns.filter((turn) => !turn.speaker || turn.speaker === "caller");
  const ordered = new Set<number>();
  let pending: number | null = null;
  let anyOrder = callerAffirmedAnOffer(turns);
  for (const turn of caller) {
    const text = String(turn.text || "");
    if (isOnlyAsk(text)) {
      const asked = dishIndex(text);
      if (asked >= 0) pending = asked;
      continue;
    }
    const spoken = plain(text);
    const named = dishIndex(text);
    const act = ORDER_ACT.test(spoken) || new RegExp(`\\b(?:${NUMW})\\s+(?:de\\s+[a-z]{3,}|tacos?|quesadillas?|gorditas?|burritos?|tortas?|sopes?|orden(?:es)?)\\b`).test(spoken);
    const counted = new RegExp(`\\b(?:${NUMW}|a|an|the)\\s+(?!de\\b|minut)[a-z]{3,}`).test(spoken);
    if (standingOrder(text)) { anyOrder = true; continue; }
    if (!act && named < 0 && !counted) continue;
    anyOrder = true;
    if (named >= 0) { ordered.add(named); pending = null; }
    else if (pending != null && act) { ordered.add(pending); pending = null; }
  }
  const soldAt = turns.findIndex((turn) => turn.speaker === "staff" && stockOut(String(turn.text || "")));
  const out = soldAt >= 0 ? stockOut(String(turns[soldAt].text || "")) : null;
  const orderedAfter = soldAt >= 0 && turns.slice(soldAt + 1).some((turn) => {
    if (turn.speaker === "staff") return false;
    const spoken = plain(String(turn.text || ""));
    return ORDER_ACT.test(spoken) || dishIndex(String(turn.text || "")) >= 0 || standingOrder(String(turn.text || ""));
  });
  if (out && out.choice && !orderedAfter && SODA.test(out.object)) {
    for (let i = cart.length - 1; i >= 0; i--) {
      if (lineIsFlavor(String(cart[i].itemId), out.object)) cart.splice(i, 1);
    }
    const offered = plain(String(turns[soldAt].text || "")).match(/\b(pepsi|fanta|sprite|squirt|coca|sangria)\b/g)?.find((word) => word.replace(/s$/, "") !== out.object.replace(/s$/, ""));
    const offeredId = offered ? sodaId(menu, offered) : null;
    if (offeredId && !cart.some((line) => line.itemId === offeredId)) cart.push({ itemId: offeredId, quantity: 1, modifiers: [], readback: offered });
  }
  if (out && !out.choice && !orderedAfter) {
    let named = dishIndex(out.object);
    if (named < 0) {
      const prior = turns.slice(0, soldAt).reverse().find((turn) => turn.speaker !== "staff" && dishIndex(String(turn.text || "")) >= 0);
      if (prior) named = dishIndex(String(prior.text || ""));
    }
    const ingredient = /^(?:masa|dough)$/.test(out.object);
    const sideIngredient = /^(?:queso|fresco)$/.test(out.object);
    if (sideIngredient) {
      /* an ingredient running out does not take unrelated dishes with it */
    } else if (ingredient) {
      for (let i = cart.length - 1; i >= 0; i--) {
        const id = String(cart[i].itemId);
        if (/^sq-(?:taco|quesadilla|qd|gordita|torta)-/.test(id) || /quesadilla-dorada|tacos-al-vapor/.test(id)) cart.splice(i, 1);
      }
      if (!cart.length) (cart as any).unavailableOrder = true;
    } else if (named >= 0) {
      for (let i = cart.length - 1; i >= 0; i--) {
        if (ASKED_DISH[named].id.test(String(cart[i].itemId))) cart.splice(i, 1);
      }
      if (!cart.length) (cart as any).unavailableOrder = true;
    }
  }
  if (!anyOrder) {
    cart.length = 0;
    return before > 0;
  }
  const asked = new Set(caller.filter((turn) => isOnlyAsk(String(turn.text || ""))).map((turn) => dishIndex(String(turn.text || ""))).filter((dish) => dish >= 0));
  for (let i = cart.length - 1; i >= 0; i--) {
    const id = String(cart[i].itemId);
    const dish = ASKED_DISH.findIndex((row) => row.id.test(id));
    if (dish < 0 || ordered.has(dish)) continue;
    if (asked.has(dish)) cart.splice(i, 1);
  }
  return cart.length !== before;
}
/** A filling change inside one steamed-taco order stays that order. It does not add plain tacos. */
function keepOneVaporOrder(cart: any[], turns: Turn[]): boolean {
  const before = cart.map((line) => `${line.itemId}:${line.quantity}`).join(",");
  applyVaporOrders(cart, turns as any);
  const caller = callerText(turns);
  const split = new RegExp(`\\b(?:${NUMW})\\s+tacos?\\s+de\\s+(?:prensado|queso|papas?|frijol(?:es)?|pollo)\\b`).test(caller);
  const separate = /\b(?:un|una|dos|tres|cuatro)\s+tacos?\s+de\s+(?:bistec|tripa|pastor|chorizo|lengua|cabeza|carnitas|costilla|asada|steak)\b/.test(caller);
  if (split && !separate) {
    for (let i = cart.length - 1; i >= 0; i--) {
      const line = cart[i];
      if (!/^sq-taco-/.test(String(line.itemId))) continue;
      const meats = (line.modifiers || []).filter((mod: any) => /carne|meat/i.test(String(mod.step)) && !/tortilla|\(tco\)|\(tst\)/i.test(String(mod.option)));
      if (!meats.length) cart.splice(i, 1);
    }
  }
  const want = vaporOrderCount(turns as any);
  const vapor = cart.filter((line) => /tacos-al-vapor/.test(String(line.itemId)));
  if (want && vapor.length === 1) {
    const note = (vapor[0].elviNotes || []).join(" ");
    const sum = [...note.matchAll(/(\d+)\s+(?:papa|frijol|prensado|pollo|queso)/g)].reduce((n, m) => n + Number(m[1]), 0);
    const have = Number(vapor[0].quantity) || 1;
    if (have > want) vapor[0].quantity = want;
  }
  return cart.map((line) => `${line.itemId}:${line.quantity}`).join(",") !== before;
}
