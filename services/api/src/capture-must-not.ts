// Shadow-only corrections. A repair may change a line the caller ordered.
// It must not add a line because a word was heard somewhere in the call.
type Turn = { speaker?: string; text?: string };
const fold = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const NUM: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const num = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUM[fold(w)] || 0);
const ASK = /[?¿]|\b(?:tienen|tienes|tiene|hacen|hace|hay|cuesta|cuestan|cuanto|precio)\b/;
const orderedCaller = (turns: Turn[]) => (turns || []).filter((t) => (!t.speaker || t.speaker === "caller") && !ASK.test(fold(t.text || "")));
const DISH = "tacos?|taquitos?|quesadillas?|gorditas?|tortas?|burritos?|sopesazos?|sopes?|menudos?|fajitas?";

const MEAT: Array<[string, RegExp]> = [
  ["milanesa", /\bmilanesa\b|\bempanizad/],
  ["bistec", /\b(?:bistec|asada|steak)\b/],
  ["prensado", /\bprensad/],
  ["duro", /\bduros?\b|\bpork\s+rinds\b/],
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
  ["deshebrada", /\bdeshebrad/],
];
const meatKey = (text: string) => MEAT.find(([, re]) => re.test(fold(text)))?.[0] || "";

function optionNamed(item: any, groupRe: RegExp, pick: (name: string) => boolean): { step: string; option: string } | null {
  for (const group of item?.modifierGroups || []) {
    if (!groupRe.test(String(group?.name || ""))) continue;
    const options = (group.options || []).map((option: any) => typeof option === "string" ? { name: option, priceDeltaCents: 0 } : option);
    const hit = options.find((option: any) => pick(String(option?.name || "")) && !/^(\*\*\*)?extra\b/i.test(String(option?.name || "")));
    if (hit) return { step: String(group.name), option: String(hit.name) };
  }
  return null;
}
function lineItem(menu: any[], line: any) {
  return (menu || []).find((item) => item?.id === line?.itemId) || null;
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
  if (/menudo/.test(s)) return "menudo";
  if (/fajita/.test(s)) return "fajita";
  return "";
}
function familyKey(word: string) {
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
}
function dishIn(text: string) {
  const match = fold(text).match(new RegExp(`\\b(${DISH})\\b`));
  return match ? familyKey(match[1]) : "";
}

/** A count said for one item must not change a different line. "Mejor N" updates only the dish just named. */
function countsOnTheirLines(cart: any[], turns: Turn[]): boolean {
  let pending: { key: string; n: number } | null = null;
  const absolute = new Map<string, number>();
  const numWord = `\\d+|${Object.keys(NUM).join("|")}`;
  const fixOf = (text: string) => text.match(new RegExp(`\\b(?:serian|digo|mejor)\\b(?:\\s+\\w+){0,3}\\s+(${numWord})\\b`));
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    const named = [...text.matchAll(new RegExp(`\\b(${numWord})\\s+(${DISH})\\b`, "g"))];
    const here = dishIn(text);
    const fix = fixOf(text);
    const quit = /\bquit(?:a|as|en)\s+una\b/.test(text);
    const namesMeat = MEAT.some(([, re]) => re.test(text));
    const onlyDish = named.length === 1 ? familyKey(named[0][2]) : "";
    if (fix && !namesMeat && (onlyDish || (!named.length && !here && pending))) {
      const key = onlyDish || pending!.key;
      absolute.set(key, num(fix[1]) || (pending?.n || 0));
      pending = { key, n: num(fix[1]) || pending?.n || 0 };
      continue;
    }
    if (!named.length && pending && !here) {
      if (quit) absolute.set(pending.key, Math.max(1, pending.n - 1));
      pending = null;
      continue;
    }
    pending = named.length === 1 ? { key: familyKey(named[0][2]), n: num(named[0][1]) } : null;
    if (pending && !pending.key) pending = null;
  }
  let changed = false;
  for (const [key, n] of absolute) {
    const lines = cart.filter((line) => familyOf(line.itemId) === key);
    if (lines.length !== 1 || !n || n > 30 || (Number(lines[0].quantity) || 1) === n) continue;
    lines[0].quantity = n;
    changed = true;
  }
  return changed;
}

/** A tortilla said for one dish must not be replaced by a tortilla said for another. */
function tortillaOnItsDish(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (const turn of orderedCaller(turns)) {
    for (const text of fold(turn.text || "").split(/[.;]|\by\b/)) {
    const family = dishIn(text);
    if (family !== "quesadilla" && family !== "taco") continue;
    const flour = /\bharina\b|\bflour\b/.test(text);
    const corn = /\bcomal\b|\bhomemade\b|\bmaiz\b/.test(text);
    const street = /\btaquer|\bstreet\b/.test(text);
    if ([flour, corn, street].filter(Boolean).length !== 1) continue;
    const key = meatKey(text);
    const familyLines = cart.filter((line) => familyOf(line.itemId) === family);
    for (const line of familyLines) {
      const meats = lineMeatKeys(line);
      if (key) { if (meats.length && !meats.includes(key)) continue; }
      else if (familyLines.length !== 1) continue;
      const item = lineItem(menu, line);
      if (!item) continue;
      const code = flour ? "harina|flour|\\(QHR\\)|\\(THR\\)" : corn ? "comal|homemade|maiz|\\(QCO\\)|\\(TCO\\)" : "taquer|street|\\(QST\\)|\\(TST\\)";
      const pick = optionNamed(item, /tortilla/i, (name) => new RegExp(code, "i").test(name));
      if (!pick) continue;
      const mods = line.modifiers || [];
      const same = flour ? /harina|flour|QHR|THR/i : corn ? /comal|homemade|maiz|QCO|TCO/i : /taquer|street|QST|TST/i;
      if (mods.some((row: any) => same.test(String(row.option || "")))) continue;
      const hadOther = mods.some((row: any) => /tortilla/i.test(String(row.step || "")));
      if (!hadOther) continue;
      line.modifiers = [...mods.filter((row: any) => !/tortilla/i.test(String(row.step || ""))), pick];
      changed = true;
    }
    }
  }
  return changed;
}

/** Prensado must not stay duro on the dish that turn ordered as prensado. */
function prensadoNotDuro(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (orderedCaller(turns).some((turn) => /\bduros?\b/.test(fold(turn.text || "")))) return false;
  let changed = false;
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    const family = dishIn(text);
    if (!family || !/\bprensad/.test(text)) continue;
    for (const line of cart) {
      if (familyOf(line.itemId) !== family || !lineMeatKeys(line).includes("duro")) continue;
      const item = lineItem(menu, line);
      const mod = item && meatMod(item, "prensado");
      if (!mod) continue;
      line.modifiers = (line.modifiers || []).filter((row: any) => meatKey(String(row.option || "")) !== "duro");
      if (!(line.modifiers || []).some((row: any) => row.option === mod.option)) line.modifiers.push(mod);
      changed = true;
    }
  }
  return changed;
}

/** Milanesa said for a torta must not stay plain chicken on that torta. Rice said as a side is not that torta's filling. */
function milanesaOnItsTorta(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    if (dishIn(text) !== "torta" || !/\bmilanesa\b|\bempanizad/.test(text)) continue;
    const key = meatKey(text) === "milanesa" ? "milanesa" : "";
    if (!key) continue;
    for (const line of cart) {
      if (familyOf(line.itemId) !== "torta" || lineMeatKeys(line).includes("milanesa")) continue;
      if (lineMeatKeys(line).length && !lineMeatKeys(line).includes("pollo")) continue;
      const item = lineItem(menu, line);
      const mod = item && meatMod(item, "milanesa");
      if (!mod) continue;
      line.modifiers = (line.modifiers || []).filter((row: any) => meatKey(String(row.option || "")) !== "pollo");
      line.modifiers.push(mod);
      changed = true;
    }
  }
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    if (!/\b(?:porcion|platito|lado|side)\s+de\s+arroz\b|\b(?:arroz|rice)\s+(?:aparte|on the side)\b/.test(text)) continue;
    for (const line of cart) {
      if (familyOf(line.itemId) !== "torta" || !lineMeatKeys(line).includes("milanesa")) continue;
      const before = (line.modifiers || []).length;
      line.modifiers = (line.modifiers || []).filter((mod: any) => !/con arroz|with rice/i.test(String(mod.option || "")));
      if ((line.modifiers || []).length !== before) changed = true;
    }
  }
  return changed;
}

/** Fajita meat must not remain the meat of a quesadilla whose own order named a different meat. An unavailable fajita is not added. */
function fajitaMeatStaysOffQuesadilla(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    if (dishIn(text) !== "quesadilla") continue;
    const key = meatKey(text);
    if (!key) continue;
    for (const line of cart) {
      if (familyOf(line.itemId) !== "quesadilla") continue;
      const meats = lineMeatKeys(line);
      if (meats.length !== 1 || meats[0] === key) continue;
      const fajitaMeat = orderedCaller(turns).some((other) => dishIn(other.text || "") === "fajita" && meatKey(other.text || "") === meats[0]);
      if (!fajitaMeat) continue;
      const item = lineItem(menu, line);
      const mod = item && meatMod(item, key);
      if (!mod) continue;
      line.modifiers = (line.modifiers || []).filter((row: any) => meatKey(String(row.option || "")) !== meats[0]);
      line.modifiers.push(mod);
      changed = true;
    }
  }
  return changed;
}

/** "Con todo" and "grande" apply only to the dish named in that turn, and only to a line of that meat. */
function styleOnItsDish(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  let pending = "";
  let pendingMeat = "";
  const grandeMeats = new Set<string>();
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    if (dishIn(text) === "burrito" && /\bgrandes?\b|\blarge\b/.test(text)) {
      const keys = MEAT.filter(([, re]) => re.test(text)).map(([key]) => key);
      if (keys.length === 1) grandeMeats.add(keys[0]);
      else grandeMeats.add("*");
    }
  }
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    const family = dishIn(text);
    const todo = /\bcon\s+todo\b|\bwith\s+everything\b/.test(text);
    const grande = /\bgrandes?\b|\blarge\b/.test(text);
    if (family && !todo && !grande) { pending = family; pendingMeat = meatKey(text); continue; }
    const target = family || pending;
    if (!target || (!todo && !grande)) { if (family) { pending = family; pendingMeat = meatKey(text); } continue; }
    const key = meatKey(text) || (family ? "" : pendingMeat);
    if (family) { pending = family; pendingMeat = meatKey(text); }
    for (const line of cart) {
      if (familyOf(line.itemId) !== target) continue;
      const meats = lineMeatKeys(line);
      if (key && meats.length && !meats.includes(key)) continue;
      const item = lineItem(menu, line);
      if (!item) continue;
      if (grande && target === "burrito") {
        const size = optionNamed(item, /size/i, (name) => /grande/i.test(name));
        if (size && !(line.modifiers || []).some((mod: any) => mod.option === size.option)) {
          line.modifiers = [...(line.modifiers || []).filter((mod: any) => !/size/i.test(String(mod.step || ""))), size];
          changed = true;
        }
      }
      if (todo && target === "burrito") {
        const group = (item.modifierGroups || []).find((entry: any) => /burrito\s+options/i.test(String(entry?.name || "")) && !/salsa/i.test(String(entry?.name || "")));
        for (const option of group?.options || []) {
          const name = String(option?.name || option || "");
          const price = Number(option?.priceDeltaCents) || 0;
          if (!name || price > 0 || /^double\b/i.test(name) || /extra/i.test(name)) continue;
          if ((line.modifiers || []).some((mod: any) => mod.option === name)) continue;
          line.modifiers = [...(line.modifiers || []), { step: String(group.name), option: name }];
          changed = true;
        }
      }
    }
  }
  if (grandeMeats.size && !grandeMeats.has("*")) {
    for (const line of cart) {
      if (familyOf(line.itemId) !== "burrito") continue;
      const meats = lineMeatKeys(line);
      if (!meats.length || meats.some((meat) => grandeMeats.has(meat))) continue;
      if (!(line.modifiers || []).some((mod: any) => /grande/i.test(String(mod.option || "")))) continue;
      const item = lineItem(menu, line);
      const regular = item && optionNamed(item, /size/i, (name) => /regular/i.test(name));
      if (!regular) continue;
      line.modifiers = [...(line.modifiers || []).filter((mod: any) => !/size/i.test(String(mod.step || ""))), regular];
      changed = true;
    }
  }
  return changed;
}

/** A dozen pack becomes a media docena only for the tortilla line, in the style said with those tortillas. */
function mediaDocena(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (const turn of orderedCaller(turns)) {
    const text = fold(turn.text || "");
    if (!/\bmedia\s+docena\b/.test(text) || !/\btortillas?\b/.test(text) || dishIn(text)) continue;
    const style = /\bharina\b|\bflour\b/.test(text) ? "harina" : /\btaquer|\bstreet\b/.test(text) ? "taquera" : "comal";
    for (const line of cart) {
      const id = String(line.itemId || "");
      if (!/tortilla/.test(id) || !/12-x/.test(id)) continue;
      const six = (menu || []).find((item) => String(item?.id || "").includes(`6-x-tortilla-${style}`));
      if (!six || six.id === line.itemId) continue;
      line.itemId = six.id;
      changed = true;
    }
  }
  return changed;
}

/** Runs after the other shadow repairs. Never pushes a line. */
export function applyCaptureMustNot(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  if (countsOnTheirLines(cart, turns)) changed = true;
  if (tortillaOnItsDish(cart, turns, menu)) changed = true;
  if (prensadoNotDuro(cart, turns, menu)) changed = true;
  if (milanesaOnItsTorta(cart, turns, menu)) changed = true;
  if (fajitaMeatStaysOffQuesadilla(cart, turns, menu)) changed = true;
  if (styleOnItsDish(cart, turns, menu)) changed = true;
  if (mediaDocena(cart, turns, menu)) changed = true;
  return changed;
}
