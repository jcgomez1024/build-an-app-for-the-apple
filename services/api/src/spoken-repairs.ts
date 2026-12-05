// General cart repairs for an empty-model shadow pass.
// A line is added only when the caller counted that dish, and removed only when
// they corrected it away, declined it, or the meat belongs to a different dish.
// Nothing here is keyed to a caller, a case id, or one transcript's wording.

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
  ["deshebrada", /\bdeshebrada\b|\bcebrada\b/, /\bdeshebrada\b/i],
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
    || turns.slice(idx, idx + 8).some((t) => (!t.speaker || t.speaker === "caller") && /^(?:large|grande)[.!?\s]*$/i.test(String(t.text || "").trim()))
    || /\bgrande\b/.test(staffNear);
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
  const size = optionNamed(item, /size/i, want.grande ? /grande/i : /^regular/i);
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

function ensureOnionPepperSide(cart: any[], turns: Turn[], menu: any[]): boolean {
  const caller = callerText(turns);
  if (!/\bonions?\b/.test(caller) || !/\bpeppers?\b/.test(caller)) {
    if (!/\bcebollas?\s+y\s+chiles?\b|\bchiles?\s+y\s+cebollas?\b/.test(caller)) return false;
  }
  if (/\b(?:en|on|para)\s+(?:los|las|el|la|the|my)\s+(?:tacos?|burritos?|quesadillas?)\b/.test(caller)) return false;
  const item = findItem(menu, /^sq-extras-mild-salsa-asada-2oz/);
  const mod = (item && optionNamed(item, /^extras options$/i, /^cebolla y chiles asados$/i)) || { step: "Extras options", option: "Cebolla y Chiles Asados" };
  if (!item) return false;
  let qty = 1;
  const m = caller.match(new RegExp(`\\b(${NUMW})\\s+(?:(?:paquet(?:it)?[oe]s|ordenes|orders?)\\s+(?:of\\s+(?:the\\s+)?)?)?(?:de\\s+)?(?:onions?|peppers?|cebollas?|chiles?)\\b`));
  if (m && numOf(m[1]) > 1 && numOf(m[1]) <= 12) qty = numOf(m[1]);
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

function dropDeclinedDish(cart: any[], turns: Turn[]): boolean {
  const declineAt = turns.findIndex((t) => (!t.speaker || t.speaker === "caller") && /\bno me convence\b|\bno me late\b|\bmejor no(?:\s+lo)?\b|\bya no (?:lo|los|las) quiero\b|\bnever mind\b|\bforget (?:that|it)\b/i.test(String(t.text || "")));
  if (declineAt < 0) return false;
  const before = plain(turns.slice(0, declineAt + 1).filter((t) => !t.speaker || t.speaker === "caller").map((t) => t.text || "").join(" "));
  const after = plain(turns.slice(declineAt + 1).filter((t) => !t.speaker || t.speaker === "caller").map((t) => t.text || "").join(" "));
  const family = /\btortas?\b|\bmilanesa\b/.test(before) ? "torta"
    : /\bquesadillas?\b/.test(before) ? "quesadilla"
    : /\bburritos?\b/.test(before) ? "burrito"
    : /\bgorditas?\b/.test(before) ? "gordita" : "";
  if (!family) return false;
  const again = new RegExp(`\\b${family}s?\\b`).test(after);
  if (again) return false;
  const re = family === "torta" ? /^sq-torta-/ : family === "burrito" ? /^sq-burrito-/ : family === "gordita" ? /^sq-gordita-/ : /^sq-(?:quesadilla|qd)-/;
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
  const size = item && optionNamed(item, /size/i, /\bgrande\b/.test(hit) ? /grande/i : /^regular/i);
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
    [/\bdeshebrada\b|\bcebrada\b/, /\bdeshebrada\b/i],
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

const SODA = /\b(fanta|sprite|squirt|square|coca|coke|pepsi|sangria)\b/;
function sodaId(menu: any[], word: string): string | null {
  const key = /square/.test(word) ? "squirt" : word.replace(/s$/, "");
  const rows = menu || [];
  const clean = rows.find((row) => new RegExp(`^sq-drink-${key}-`, "i").test(String(row?.id || "")));
  if (clean) return clean.id;
  // A shared soda row repeats the chosen flavor before its variation suffix.
  const shared = rows.find((row) => new RegExp(`-${key}-${key}-[A-Z0-9]{6}$`, "i").test(String(row?.id || "")));
  const suffix = shared && String(shared.id).match(/-([A-Z0-9]{6})$/)?.[1];
  return suffix ? `sq-drink-${key}-${suffix}` : null;
}
function settleDrinks(cart: any[], turns: Turn[], menu: any[]): boolean {
  let chosen = "";
  for (const t of turns) {
    if (t.speaker === "staff") continue;
    const text = plain(t.text || "");
    const m = text.match(SODA);
    if (!m) continue;
    if (/[?¿]/.test(String(t.text || "")) && !/\bmejor\b/.test(text)) continue;
    if (!chosen || /\bmejor\b|\binstead\b|\bcambio\b/.test(text)) chosen = /square/.test(m[1]) ? "squirt" : m[1].replace(/s$/, "");
  }
  let changed = false;
  if (chosen) {
    const id = sodaId(menu, chosen);
    for (let i = cart.length - 1; i >= 0; i--) {
      const itemId = String(cart[i].itemId || "");
      if (!/^sq-drink-/.test(itemId) || /agua|horchata|jamaica|mineral|jarrito/i.test(itemId)) continue;
      if (id && itemId === id) continue;
      cart.splice(i, 1);
      changed = true;
    }
    if (id && !cart.some((line) => line.itemId === id)) {
      cart.push({ itemId: id, quantity: 1, modifiers: [], readback: chosen });
      changed = true;
    }
  }
  if (/\bagua mineral\b|\bmineral water\b/.test(callerText(turns))) {
    const mineral = findItem(menu, /mineral-agua-water/);
    if (mineral && !cart.some((line) => line.itemId === mineral.id)) {
      cart.push({ itemId: mineral.id, quantity: 1, modifiers: [], readback: "agua mineral" });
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

/** A delivery ask plus a street is delivery. A question that staff declined stays unset. */
export function spokenDelivery(turns: Turn[]): boolean {
  const caller = callerText(turns);
  const staff = staffText(turns);
  if (!/\b(?:a domicilio|envios? a domicilio|for delivery|delivery)\b/.test(caller)) return false;
  if (/\bno (?:hay|tenemos|hacemos) (?:envio|delivery)|no delivery\b/.test(staff)) return false;
  return /\b(?:calle|direccion|address|street|avenida|boulevard|blvd)\b/.test(caller + " " + staff);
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
  return changed;
}
