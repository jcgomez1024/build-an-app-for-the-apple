// Shadow-only capture guards. Each rule is something that must not happen.
// Nothing here is keyed to a case id or to one transcript's wording.
import { applyEnchiladaOrder, applyQuesoTortaSpoken } from "./readback-pass.js";
import { applyMenudoPata } from "./list-repair.js";

type Turn = { speaker?: string; text?: string };
const fold = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const NUM: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const num = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUM[fold(w)] || 0);
const caller = (turns: Turn[]) => (turns || []).filter((t) => !t.speaker || t.speaker === "caller");
const DISH = "tacos?|taquitos?|quesadillas?|gorditas?|tortas?|burritos?|sopesazos?|sopes?|menudos?|fajitas?";

const MEAT: Array<[string, RegExp]> = [
  ["milanesa", /\bmilanesa\b|\bempanizad/],
  ["bistec", /\b(?:bistec|asada|steak)\b/],
  ["prensado", /\bprensad/],
  ["duro", /\bduro\b|\bpork\s+rinds\b/],
  ["chorizo", /\bchorizo\b/],
  ["pollo", /\b(?:pollo|chicken)\b/],
  ["pastor", /\b(?:al\s*)?pastor\b/],
  ["carnitas", /\bcarnitas\b/],
  ["cabeza", /\bcabeza\b/],
  ["lengua", /\blengua\b/],
  ["tripa", /\btripa\b/],
  ["costilla", /\bcostilla\b/],
  ["buche", /\bbuche\b/],
  ["nopales", /\bnopal/],
  ["deshebrada", /\bdeshebrad|\bcebrad/],
];
const meatKey = (text: string) => MEAT.find(([, re]) => re.test(fold(text)))?.[0] || "";

function optionNamed(item: any, groupRe: RegExp, pick: (name: string) => boolean): { step: string; option: string } | null {
  for (const group of item?.modifierGroups || []) {
    if (!groupRe.test(String(group?.name || ""))) continue;
    const name = (group.options || []).map((option: any) => typeof option === "string" ? option : String(option?.name || "")).find((option: string) => pick(option) && !/^(\*\*\*)?extra\b/i.test(option));
    if (name) return { step: String(group.name), option: name };
  }
  return null;
}
function menuItem(menu: any[], re: RegExp) {
  return (menu || []).find((item) => re.test(String(item?.id || "")) && !/combo|fiesta|pack|meal/i.test(String(item?.id || "")));
}
function meatMod(item: any, key: string) {
  const re = MEAT.find(([k]) => k === key)?.[1];
  if (!re || !item) return null;
  return optionNamed(item, /carne|meat/i, (name) => re.test(fold(name)) && !/salsa|tortilla|extra/i.test(name));
}
function lineMeatKeys(line: any): string[] {
  return (line?.modifiers || []).map((mod: any) => meatKey(String(mod.option || ""))).filter(Boolean);
}
function familyOf(id: string): string {
  const s = String(id || "");
  if (/^sq-taco-/.test(s) && !/dorados/.test(s)) return "taco";
  if (/^sq-qd-|^sq-quesadilla-/.test(s)) return "quesadilla";
  if (/^sq-torta-/.test(s)) return "torta";
  if (/^sq-burrito-/.test(s)) return "burrito";
  if (/^sq-gordita-/.test(s)) return "gordita";
  if (/sopesaso/.test(s)) return "sope";
  if (/^sq-menudo/.test(s)) return "menudo";
  if (/fajitas-elvis/.test(s)) return "fajita";
  return "";
}
function replaceMeat(line: any, item: any, key: string, drop: string) {
  const mod = meatMod(item, key);
  if (!mod) return false;
  const before = JSON.stringify(line.modifiers || []);
  line.modifiers = (line.modifiers || []).filter((row: any) => {
    const found = meatKey(String(row.option || ""));
    if (!found || !/carne|meat/i.test(String(row.step || ""))) return true;
    return found !== drop;
  });
  if (!(line.modifiers || []).some((row: any) => row.option === mod.option)) line.modifiers.push(mod);
  return JSON.stringify(line.modifiers || []) !== before;
}

const familyKey = (word: string) => {
  const family = word.replace(/s$/, "").replace(/taquito/, "taco").replace(/sopesazo/, "sope");
  if (family.startsWith("taco")) return "taco";
  if (family.startsWith("quesadilla")) return "quesadilla";
  if (family.startsWith("gordita")) return "gordita";
  if (family.startsWith("torta")) return "torta";
  if (family.startsWith("burrito")) return "burrito";
  if (family.startsWith("sope")) return "sope";
  if (family.startsWith("menudo")) return "menudo";
  if (family.startsWith("fajita")) return "fajita";
  return "";
};
/** A correction on the next caller turn must not leave the earlier count.
 *  A count from somewhere else in the call must not rewrite a different line. */
function countsOnTheirLines(cart: any[], turns: Turn[]): boolean {
  const absolute = new Map<string, number>();
  const extra = new Map<string, number>();
  let pending: { key: string; n: number } | null = null;
  const numWord = `\\d+|${Object.keys(NUM).join("|")}`;
  for (const turn of caller(turns)) {
    const text = fold(turn.text || "");
    const named = [...text.matchAll(new RegExp(`\\b(${numWord})\\s+(${DISH})\\b`, "g"))];
    const more = [...text.matchAll(new RegExp(`\\b(${numWord})\\s+(?:more|mas)\\s+(${DISH})\\b`, "g"))];
    if (more.length) {
      for (const match of more) {
        const key = familyKey(match[2]);
        const n = num(match[1]);
        if (key && n) extra.set(key, (extra.get(key) || 0) + n);
      }
      pending = null;
      continue;
    }
    if (!named.length && pending) {
      const otras = text.match(new RegExp(`\\botr[ao]s?\\s+(${numWord})\\b`));
      const fix = text.match(new RegExp(`\\b(?:serian|digo|mejor)\\b(?:\\s+\\w+){0,3}\\s+(${numWord})\\b`));
      const quit = /\bquit(?:a|as|en)\s+una\b/.test(text);
      if (otras) extra.set(pending.key, (extra.get(pending.key) || 0) + (num(otras[1]) || 0));
      else if (fix) absolute.set(pending.key, num(fix[1]) || pending.n);
      else if (quit) absolute.set(pending.key, Math.max(1, pending.n - 1));
      pending = null;
      continue;
    }
    pending = named.length ? { key: familyKey(named[named.length - 1][2]), n: num(named[named.length - 1][1]) } : null;
    if (pending && !pending.key) pending = null;
  }
  let changed = false;
  for (const [key, n] of absolute) {
    if (extra.has(key)) continue;
    const lines = cart.filter((line) => familyOf(line.itemId) === key);
    if (lines.length !== 1 || (Number(lines[0].quantity) || 1) === n || n < 1 || n > 30) continue;
    lines[0].quantity = n;
    changed = true;
  }
  for (const [key, n] of extra) {
    const lines = cart.filter((line) => familyOf(line.itemId) === key);
    if (lines.length !== 1) continue;
    const current = Number(lines[0].quantity) || 1;
    const base = absolute.get(key);
    const want = base != null ? base + n : current;
    if (want > current && want <= 30) { lines[0].quantity = want; changed = true; }
  }
  return changed;
}

/** Flour / de harina must not ring comal when flour is the only tortilla the caller said. */
function harinaQuesadilla(cart: any[], turns: Turn[], menu: any[]): boolean {
  const blob = caller(turns).map((t) => fold(t.text || "")).join(" ");
  if (!/\bquesadillas?\b/.test(blob) || !/\bharina\b|\bflour\b/.test(blob) || /\bdorad|\baceite\b|\bfrita/.test(blob)) return false;
  if (/\bcomal\b|\bhomemade\b|\btaquer|\bstreet\b/.test(blob)) return false;
  const item = menuItem(menu, /^sq-quesadilla-/);
  if (!item) return false;
  const flour = optionNamed(item, /tortilla/i, (name) => /\(QHR\)|harina|flour/i.test(name));
  if (!flour) return false;
  let changed = false;
  const lines = cart.filter((line) => /^sq-quesadilla-/.test(String(line.itemId)));
  for (const line of lines) {
    const mods = line.modifiers || [];
    if (mods.some((row: any) => /\(QHR\)|harina|flour/i.test(String(row.option || "")))) continue;
    if (mods.some((row: any) => /\(QST\)|\(QCO\)|taquer|street|comal|homemade/i.test(String(row.option || "")))) {
      line.modifiers = [...mods.filter((row: any) => !/tortilla/i.test(String(row.step || "")) && !/\(QCO\)|\(QST\)|comal|taquer|street/i.test(String(row.option || ""))), flour];
      changed = true;
    }
  }
  if (!lines.length && !cart.some((line) => /quesadilla|\(QHR\)|\(QCO\)|\(QST\)/i.test(JSON.stringify(line)))) {
    const key = meatKey(blob);
    const mod = key ? meatMod(item, key) : null;
    const n = num((blob.match(new RegExp(`\\b(\\d+|${Object.keys(NUM).join("|")})\\s+quesadillas?\\b`)) || [])[1] || "") || 1;
    if (mod) { cart.push({ itemId: item.id, quantity: n, modifiers: [flour, mod] }); changed = true; }
  }
  return changed;
}

/** Prensado, including chicharrón prensado, must not ring duro on that same dish. */
function prensadoNotDuro(cart: any[], turns: Turn[], menu: any[]): boolean {
  const about = (family: string, word: RegExp) => caller(turns).some((t) => {
    const text = fold(t.text || "");
    return new RegExp(`\\b${family}`).test(text) && word.test(text);
  });
  let changed = false;
  for (const line of cart) {
    if (!lineMeatKeys(line).includes("duro")) continue;
    const family = familyOf(line.itemId);
    if (caller(turns).some((t) => /\bduros?\b/.test(fold(t.text || "")))) continue;
    if (!family || !about(family, /\bprensad/) || about(family, /\bduros?\b/)) continue;
    const item = (menu || []).find((row) => row.id === line.itemId) || menuItem(menu, new RegExp(family));
    if (replaceMeat(line, item, "prensado", "duro")) changed = true;
  }
  return changed;
}

/** A side of rice must not become the filling, and milanesa must not become a different dish. */
function milanesaAndSideRice(cart: any[], turns: Turn[], menu: any[]): boolean {
  const text = caller(turns).map((t) => fold(t.text || "")).join(" ");
  const tortaSaid = /\btortas?\b/.test(text);
  const quesadillaSaid = /\bquesadillas?\b|\bdorad/.test(text);
  const milanesa = /\bmilanesa\b|\bempanizad/.test(text);
  const sideRice = /\b(?:porcion|platito|lado|side)\s+de\s+arroz\b|\b(?:arroz|rice)\s+(?:aparte|on the side)\b/.test(text);
  let changed = false;
  if (tortaSaid && milanesa && !quesadillaSaid) {
    for (let i = cart.length - 1; i >= 0; i--) {
      if (/^sq-(?:qd-|quesadilla-)/.test(String(cart[i].itemId))) { cart.splice(i, 1); changed = true; }
    }
    const torta = menuItem(menu, /^sq-torta-/);
    const meat = torta ? meatMod(torta, "milanesa") : null;
    const style = torta ? optionNamed(torta, /torta options/i, (name) => /\(TO\)/.test(name)) : null;
    const deluxe = /\bcon\s+todo\b|\blechuga\b|\bjitomate\b/.test(text)
      ? optionNamed(torta, /deluxe/i, (name) => /DELUXE \(Lechuga/i.test(name)) : null;
    const existing = cart.find((line) => /^sq-torta-/.test(String(line.itemId)));
    if (torta && meat && existing && !lineMeatKeys(existing).includes("milanesa")) {
      if (replaceMeat(existing, torta, "milanesa", "pollo")) changed = true;
      if (deluxe && !(existing.modifiers || []).some((mod: any) => /DELUXE \(Lechuga/i.test(String(mod.option || "")))) {
        existing.modifiers.push(deluxe);
        changed = true;
      }
    } else if (torta && meat && !existing) {
      cart.push({ itemId: torta.id, quantity: 1, modifiers: [style, meat, deluxe].filter(Boolean) });
      changed = true;
    }
  }
  if (sideRice && !cart.some((line) => /sides-arroz-rice/.test(String(line.itemId)) && !/frijol/.test(String(line.itemId)))) {
    const side = (menu || []).find((item) => item.id === "sq-sides-arroz-rice-26S6E6") || menuItem(menu, /sides-arroz-rice/);
    if (side) {
      cart.push({ itemId: side.id, quantity: 1, modifiers: [] });
      changed = true;
    }
    for (const line of cart) {
      if (/sides-arroz/.test(String(line.itemId))) continue;
      const before = (line.modifiers || []).length;
      line.modifiers = (line.modifiers || []).filter((mod: any) => !/con arroz|with rice/i.test(String(mod.option || "")));
      if ((line.modifiers || []).length !== before) changed = true;
    }
  }
  return changed;
}

/** Meat named on fajitas must not be copied onto a later quesadilla. */
function fajitaMeatStays(cart: any[], turns: Turn[], menu: any[]): boolean {
  const fajitaTurn = caller(turns).find((t) => /\bfajitas?\b/.test(fold(t.text || "")));
  const qdTurn = caller(turns).find((t) => /\bquesadillas?\b/.test(fold(t.text || "")) && !/\bfajitas?\b/.test(fold(t.text || "")));
  if (!fajitaTurn) return false;
  const fajitaKey = meatKey(fajitaTurn.text || "");
  if (!fajitaKey) return false;
  let changed = false;
  const fajita = menuItem(menu, /fajitas-elvis/);
  const meat = fajita ? meatMod(fajita, fajitaKey) : null;
  if (fajita && meat && !cart.some((line) => /fajitas-elvis/.test(String(line.itemId)))) {
    cart.push({ itemId: fajita.id, quantity: 1, modifiers: [meat] });
    changed = true;
  }
  if (!qdTurn) return changed;
  let qdKey = meatKey(qdTurn.text || "");
  if (!qdKey || qdKey === fajitaKey) {
    const at = turns.indexOf(qdTurn);
    const staff = turns.slice(at + 1).find((t) => t.speaker === "staff" && /\bquesadillas?\b/i.test(String(t.text || "")));
    const staffKey = staff ? meatKey(staff.text || "") : "";
    const denied = staff && turns.slice(turns.indexOf(staff) + 1).some((t) => t.speaker === "caller" && /\bno\b/i.test(String(t.text || "")) && new RegExp(staffKey).test(fold(t.text || "")));
    if (staffKey && staffKey !== fajitaKey && !denied) qdKey = staffKey;
  }
  if (!qdKey || qdKey === fajitaKey) return changed;
  const item = menuItem(menu, /^sq-quesadilla-/);
  for (const line of cart) {
    if (!/^sq-quesadilla-/.test(String(line.itemId))) continue;
    const keys = lineMeatKeys(line);
    if (keys.length === 1 && keys[0] === fajitaKey && replaceMeat(line, item, qdKey, fajitaKey)) changed = true;
  }
  return changed;
}

const BURRITO_TODO = ["Frijoles Refritos / Refried Beans", "Arroz / Rice", "Queso Fresco / Cheese", "Crema / Sour Cream", "Cebolla / Onion", "Cilantro"];
/** A spoken burrito count must not shrink, and "con todo" must not drop the included fillings. */
function burritoCountAndTodo(cart: any[], turns: Turn[], menu: any[]): boolean {
  const text = caller(turns).map((t) => fold(t.text || "")).join(" ");
  if (!/\bburritos?\b/.test(text)) return false;
  const mentions = [...text.matchAll(new RegExp(`\\b(\\d+|${Object.keys(NUM).join("|")})\\s+burritos?\\b`, "g"))];
  if (mentions.length !== 1) return false;
  const n = num(mentions[0][1]);
  const lines = cart.filter((line) => /^sq-burrito-/.test(String(line.itemId)));
  const item = menuItem(menu, /^sq-burrito-/);
  if (!item || !n) return false;
  let changed = false;
  let line = lines[0];
  if (!line && lines.length === 0) {
    const key = meatKey(text);
    const meat = key ? meatMod(item, key) : null;
    line = { itemId: item.id, quantity: n, modifiers: meat ? [meat] : [] };
    cart.push(line);
    changed = true;
  }
  if (!line || lines.length > 1) return changed;
  if ((Number(line.quantity) || 1) !== n) { line.quantity = n; changed = true; }
  if (/\bgrandes?\b/.test(text)) {
    const size = optionNamed(item, /size/i, (name) => /grande/i.test(name));
    if (size && !(line.modifiers || []).some((mod: any) => /grande/i.test(String(mod.option || "")))) {
      line.modifiers = [...(line.modifiers || []).filter((mod: any) => !/size/i.test(String(mod.step || ""))), size];
      changed = true;
    }
  }
  if (/\bcon\s+todo\b|\bwith\s+everything\b/.test(text) && !/\bsin\s+todo\b/.test(text)) {
    for (const option of BURRITO_TODO) {
      if ((line.modifiers || []).some((mod: any) => String(mod.option) === option)) continue;
      line.modifiers = [...(line.modifiers || []), { step: "(C) Burrito Options", option }];
      changed = true;
    }
  }
  return changed;
}

/** "Media docena" of tortillas must not ring a dozen. The style is the one said with the tortillas. */
function mediaDocena(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (const turn of caller(turns)) {
    const text = fold(turn.text || "");
    if (!/\bmedia\s+docena\b/.test(text) || !/\btortillas?\b/.test(text)) continue;
    const style = /\bharina\b|\bflour\b/.test(text) ? "harina" : /\btaquer|\bstreet\b/.test(text) ? "taquera" : "comal";
    let swapped = false;
    for (const line of cart) {
      const id = String(line.itemId || "");
      if (!/tortilla/.test(id) || !/12-x/.test(id)) continue;
      const six = (menu || []).find((item) => String(item.id || "").includes(`6-x-tortilla-${style}`));
      if (six) { line.itemId = six.id; line.quantity = 1; swapped = true; changed = true; }
    }
    if (!swapped && !cart.some((line) => /tortilla/.test(String(line.itemId)) && String(line.itemId).includes(`6-x-tortilla-${style}`))) {
      const six = (menu || []).find((item) => String(item.id || "").includes(`6-x-tortilla-${style}`));
      if (six) { cart.push({ itemId: six.id, quantity: 1, modifiers: [] }); changed = true; }
    }
  }
  return changed;
}

/** A spoken sope count and its meat must not be left off, and "serían N" must not keep the earlier count. */
function sopesSpoken(cart: any[], turns: Turn[], menu: any[]): boolean {
  const item = menuItem(menu, /sopesaso/);
  if (!item) return false;
  const blob = caller(turns).map((t) => fold(t.text || "")).join(" ");
  if (!/\bsope/.test(blob)) return false;
  let changed = false;
  let pending = 0;
  for (const turn of caller(turns)) {
    const text = fold(turn.text || "");
    const match = text.match(new RegExp(`\\b(\\d+|${Object.keys(NUM).join("|")})\\s+sopes(?:azos?|asos?)?\\b`));
    const key = /\bsope/.test(text) ? meatKey(text) : "";
    if (match && key) {
      pending = num(match[1]) || pending;
      const meat = meatMod(item, key);
      if (meat && pending && !cart.some((row) => /sopesaso|sope/i.test(String(row.itemId)))) {
        cart.push({ itemId: item.id, quantity: pending, modifiers: [meat] });
        changed = true;
      }
    }
    const fix = text.match(/\b(?:serian|digo)\b(?:\s+\w+){0,3}\s+(\d+|dos|tres|cuatro|cinco|seis|siete|ocho)\b/);
    if (fix && pending && !/\b(?:tacos?|quesadillas?|burritos?|tortas?|gorditas?|sopes)/.test(text)) pending = num(fix[1]) || pending;
  }
  const lines = cart.filter((row) => /sopesaso/.test(String(row.itemId)));
  if (pending && lines.length === 1 && (Number(lines[0].quantity) || 1) !== pending) {
    lines[0].quantity = pending;
    changed = true;
  }
  return changed;
}

/** A taquito the caller counted as one must not inherit another line's count, and a yes to taquero must not leave the tortilla blank. */
function taquitoCount(cart: any[], turns: Turn[], menu: any[]): boolean {
  const text = caller(turns).map((t) => fold(t.text || "")).join(" ");
  const one = /\b(?:un|una)\s+taquitos?\b/.test(text);
  const more = new RegExp(`\\b(?:\\d+|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\\s+taquitos?\\b`).test(text);
  if (!one || more) return false;
  const taco = menuItem(menu, /^sq-taco-/);
  const lines = cart.filter((line) => /^sq-taco-/.test(String(line.itemId)));
  if (lines.length !== 1) return false;
  let changed = false;
  if ((Number(lines[0].quantity) || 1) !== 1) { lines[0].quantity = 1; changed = true; }
  const agreed = turns.some((t, i) => t.speaker === "staff" && /\btaquer/i.test(String(t.text || "")) && /[?¿]/.test(String(t.text || ""))
    && turns.slice(i + 1).some((n) => (!n.speaker || n.speaker === "caller") && /^(?:si|sip|yes|yeah|claro)\b/.test(fold(n.text || ""))));
  if (agreed && taco) {
    const style = optionNamed(taco, /tortilla/i, (name) => /\(TST\)|taquer|street/i.test(name));
    if (style && !(lines[0].modifiers || []).some((mod: any) => /taquer|street|\(TST\)/i.test(String(mod.option || "")))) {
      lines[0].modifiers = [...(lines[0].modifiers || []).filter((mod: any) => !/tortilla/i.test(String(mod.step || ""))), style];
      changed = true;
    }
  }
  return changed;
}

/** Runs after the other shadow repairs. */
export function applyCaptureMustNot(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  applyQuesoTortaSpoken(cart, turns as any);
  applyMenudoPata(cart, turns as any);
  applyEnchiladaOrder(cart, turns as any);
  if (countsOnTheirLines(cart, turns)) changed = true;
  if (harinaQuesadilla(cart, turns, menu)) changed = true;
  if (prensadoNotDuro(cart, turns, menu)) changed = true;
  if (milanesaAndSideRice(cart, turns, menu)) changed = true;
  if (fajitaMeatStays(cart, turns, menu)) changed = true;
  if (burritoCountAndTodo(cart, turns, menu)) changed = true;
  if (mediaDocena(cart, turns, menu)) changed = true;
  if (sopesSpoken(cart, turns, menu)) changed = true;
  if (taquitoCount(cart, turns, menu)) changed = true;
  return changed;
}
