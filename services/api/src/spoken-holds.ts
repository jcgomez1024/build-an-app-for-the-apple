// Shadow-only holds. A repair may correct a line the caller already ordered.
// It may add a side or a filling only when the caller asked for that thing,
// and it may remove a line only when the caller did not order it.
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
const callers = (turns: Turn[]) => turns.filter((t) => !t.speaker || t.speaker === "caller");
const yes = (s: string) => /^(?:si|aja|ok|okay|yes|yeah|yep|ya|claro|correcto|perfecto|simon)(?:\b|\s)/.test(plain(s));

const MEATS: Array<[string, RegExp]> = [
  ["nopales", /\bnopal/],
  ["deshebrada", /\bdeshebrad/],
  ["picadillo", /\bpicadillo\b|\bground\s+beef\b/],
  ["carnitas", /\bcarnitas\b/],
  ["pastor", /\b(?:al\s*)?pastor\b/],
  ["bistec", /\b(?:bistec|steak|asada)\b/],
  ["pollo", /\b(?:pollo|chicken)\b/],
  ["chorizo", /\bchorizo\b/],
  ["tripa", /\btripas?\b/],
  ["lengua", /\blengua\b/],
  ["cabeza", /\bcabeza\b/],
  ["costilla", /\bcostillas?\b/],
  ["buche", /\bbuches?\b|\babuche\b/],
  ["prensado", /\bprensad/],
  ["duro", /\bduros?\b|\bpork\s+rinds?\b/],
];
const meatKey = (text: string) => MEATS.find(([, re]) => re.test(plain(text)))?.[0] || "";

const pickRe = (re: RegExp) => (re.flags.includes("i") ? re : new RegExp(re.source, re.flags + "i"));
function optionNamed(item: any, groupRe: RegExp, pick: RegExp): { step: string; option: string } | null {
  pick = pickRe(pick);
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
const lineMeats = (line: any) => (line?.modifiers || [])
  .filter((mod: any) => /carne|meat/i.test(String(mod.step || "")))
  .map((mod: any) => meatKey(String(mod.option || "")))
  .filter(Boolean);
const familyQty = (cart: any[], re: RegExp) => cart.filter((line) => re.test(String(line.itemId))).reduce((n, line) => n + (Number(line.quantity) || 1), 0);

function nextCaller(turns: Turn[], index: number): Turn | undefined {
  return turns.slice(index + 1).find((turn) => !turn.speaker || turn.speaker === "caller");
}

/** "The regular", a declined preparada, or a readback of regulares. A deluxe question the caller did not take stays regular. */
function choseRegularDorada(turns: Turn[]): boolean {
  let regular = false;
  let deluxe = false;
  const styleAsk = (text: string) => /\b(?:preparad|deluxe|regulares)\b/.test(plain(text)) && /\b(?:quesadill|dorad|fried|aceite)\b/.test(plain(text));
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    const text = String(turn.text || "");
    const spoken = plain(text);
    if (!turn.speaker || turn.speaker === "caller") {
      const aboutFried = /\b(?:fried|dorad|aceite|quesadill)\b/.test(spoken);
      const saysRegular = /\b(?:the regular|regulares|normales|plain|asi como esta|as is)\b/.test(spoken)
        || (aboutFried && /\bregular\b/.test(spoken) && !/\bregular\s+size\b/.test(spoken));
      const saysDeluxe = /\b(?:preparad|deluxe|con todo|with everything)\b/.test(spoken) && !/\b(?:no|not|sin|without)\b/.test(spoken);
      if (aboutFried && saysRegular && !saysDeluxe) regular = true;
      if (aboutFried && saysDeluxe && !saysRegular) deluxe = true;
      continue;
    }
    if (!styleAsk(text) && !/^\s*regulares?\s*[.!]?\s*$/i.test(text) && !/\bdeluxe\s*\?/i.test(text)) continue;
    const reply = nextCaller(turns, i);
    if (!reply) continue;
    const answer = plain(String(reply.text || ""));
    const words = answer.split(" ").filter(Boolean);
    const takesRegular = /\b(?:regulares|regular|normales|plain|asi como esta|nomas|as is)\b/.test(answer) && !/\bregular\s+size\b/.test(answer);
    const takesDeluxe = /\b(?:preparad|deluxe|con todo|with everything)\b/.test(answer) && !/\b(?:no|not|sin|without)\b/.test(answer);
    const shortYes = words.length <= 2 && /^(?:si|yes|yeah|yep|ok|okay|claro|aja|ya)$/.test(words[0] || "");
    const askedDeluxe = /\b(?:preparad|deluxe)\b/.test(spoken) && !/\bregulares\b/.test(spoken);
    if (takesRegular && !takesDeluxe) regular = true;
    else if (takesDeluxe && !takesRegular) deluxe = true;
    else if (shortYes && askedDeluxe && !regular) deluxe = true;
    else if (/^\s*regulares?\s*[.!]?\s*$/i.test(text) && (shortYes || takesRegular)) regular = true;
    if (/\b(?:doradas|quesadillas)\s+regulares\b/.test(spoken) && (shortYes || yes(answer))) regular = true;
  }
  return regular && !deluxe;
}

function regularDorada(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (!choseRegularDorada(turns)) return false;
  const item = findItem(menu, /^sq-qd-quesadilla-dorada-qd-regular/);
  if (!item) return false;
  const style = optionNamed(item, /quesadilla dorada options/i, /REGULAR Dorada/i);
  let changed = false;
  for (const line of cart) {
    if (!/deluxe|preparada/i.test(String(line.itemId))) continue;
    if (!/quesadilla-dorada|^sq-qd-/.test(String(line.itemId))) continue;
    line.itemId = item.id;
    if (style) {
      line.modifiers = [
        style,
        ...(line.modifiers || []).filter((mod: any) => !/\(QD\)/i.test(String(mod.option || "")) && !/dorada options/i.test(String(mod.step || ""))),
      ];
    }
    changed = true;
  }
  return changed;
}

/** "¿Con pata o regular?" answered "regular" is the plain menudo, at the count the caller gave. */
function menudoRegularAnswer(cart: any[], turns: Turn[], menu: any[]): boolean {
  let chosen = false;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff") continue;
    const spoken = plain(String(turns[i].text || ""));
    if (!/\bcon pata\b/.test(spoken) || !/\b(?:regular|normal)\b/.test(spoken)) continue;
    const reply = nextCaller(turns, i);
    if (!reply) continue;
    const answer = plain(String(reply.text || ""));
    if (/\bcon pata\b/.test(answer)) continue;
    if (/\b(?:regular|normal|sin pata)\b/.test(answer)) chosen = true;
  }
  if (!chosen) return false;
  const said = callers(turns).map((turn) => plain(String(turn.text || ""))).join(" ");
  if (/\bcon pata\b/.test(said) && !/\b(?:regular|normal|sin pata)\b/.test(said)) return false;
  const count = said.match(new RegExp(`\\b(${NUMW})\\s+menudos?\\b`));
  const n = count ? numOf(count[1]) : 0;
  const regular = findItem(menu, /^sq-menudo-menudo-con-tortillas/);
  if (!regular) return false;
  const lines = cart.filter((line) => /menudo/i.test(String(line.itemId)));
  if (!lines.length) return false;
  let changed = false;
  if (lines.length === 1) {
    if (lines[0].itemId !== regular.id) { lines[0].itemId = regular.id; changed = true; }
    if (n >= 1 && n <= 12 && (Number(lines[0].quantity) || 1) !== n) { lines[0].quantity = n; changed = true; }
    return changed;
  }
  const tortilla = lines.flatMap((line) => line.modifiers || []).find((mod: any) => /tortilla/i.test(String(mod.step || "")));
  const at = cart.indexOf(lines[0]);
  for (const line of lines) cart.splice(cart.indexOf(line), 1);
  cart.splice(at, 0, { itemId: regular.id, quantity: n || lines.reduce((q, line) => q + (Number(line.quantity) || 1), 0), modifiers: tortilla ? [tortilla] : [], readback: "menudo" });
  return true;
}

/** A call about food that already arrived is not a new order. A fresh "me pones" still is. */
function alreadyReceived(turns: Turn[]): boolean {
  const said = callers(turns).map((turn) => plain(String(turn.text || ""))).join(" ");
  const past = /\b(?:me mandaste|te mande|me trajeron|me llego|ya me lo dieron|mi plato fallo|salio bien|lo que me llev)\b/.test(said);
  const fresh = /\b(?:quiero hacer una orden|quisiera|me pones|me pone|pongame|ponme|dame|deme|can i get|i want|place an order)\b/.test(said);
  return past && !fresh;
}
function dropAlreadyReceived(cart: any[], turns: Turn[]): boolean {
  if (!cart.length || !alreadyReceived(turns)) return false;
  cart.length = 0;
  return true;
}

/** An availability question that staff says no to does not leave that dish on the cart. */
function dropRefusedAsk(cart: any[], turns: Turn[]): boolean {
  const rows: Array<{ ask: RegExp; id: RegExp }> = [
    { ask: /\btacos?\s+sudados?\b|\btacos?\s+(?:al|de)\s+vapor\b|\bsteamed\s+tacos?\b/, id: /tacos-al-vapor/ },
  ];
  let changed = false;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker === "staff") continue;
    const spoken = plain(String(turns[i].text || ""));
    const raw = String(turns[i].text || "");
    const asking = /[?¿]/.test(raw) || /\b(?:si tiene|si hay|tienes|tienen|tiene|hay)\b/.test(spoken);
    if (!asking) continue;
    const row = rows.find((entry) => entry.ask.test(spoken));
    if (!row) continue;
    const staff = turns.slice(i + 1).find((turn) => turn.speaker === "staff");
    if (!staff) continue;
    const reply = plain(String(staff.text || ""));
    const refused = /\b(?:no|nel|solamente|solo los|nomas los|no tenemos|no hay|not today|only on)\b/.test(reply);
    if (!refused) continue;
    const later = plain(turns.slice(i + 1).filter((turn) => turn.speaker !== "staff").map((turn) => turn.text || "").join(" "));
    if (row.ask.test(later) && /\b(?:me pones|dame|quiero|ponme)\b/.test(later)) continue;
    for (let k = cart.length - 1; k >= 0; k--) {
      if (row.id.test(String(cart[k].itemId))) { cart.splice(k, 1); changed = true; }
    }
  }
  return changed;
}

/** "Unas cebollitas" confirmed asada is the grilled onion-and-chile side, not a salsa. */
function cebollaAsadaSide(cart: any[], turns: Turn[], menu: any[]): boolean {
  let want = false;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker === "staff") continue;
    const spoken = plain(String(turns[i].text || ""));
    if (/\bcebollitas?\s+asadas?\b/.test(spoken) && !/\b(?:no|sin)\b/.test(spoken)) { want = true; break; }
    if (!/\b(?:echa|pon|poner|agrega|unas?)\b/.test(spoken) || !/\bcebollitas?\b/.test(spoken)) continue;
    if (/\bsalsa\b/.test(spoken)) continue;
    const staff = turns.slice(i + 1).find((turn) => turn.speaker === "staff");
    if (!staff || !/\bcebollitas?\s+asadas?\b/.test(plain(String(staff.text || "")))) continue;
    const reply = nextCaller(turns, turns.indexOf(staff));
    if (reply && yes(String(reply.text || "")) && !/\b(?:no|nel)\b/.test(plain(String(reply.text || "")))) want = true;
  }
  if (!want) return false;
  const item = findItem(menu, /^sq-extras-cebolla-y-chiles-asados/) || findItem(menu, /^sq-extras-mild-salsa-asada-2oz/);
  if (!item) return false;
  if (cart.some((line) => /cebolla-y-chiles-asados/.test(String(line.itemId)) || (line.modifiers || []).some((row: any) => /cebolla y chiles asados/i.test(String(row.option))))) return false;
  const mod = /cebolla-y-chiles-asados/.test(String(item.id)) ? null : { step: "Extras options", option: "Cebolla y Chiles Asados" };
  cart.push({ itemId: item.id, quantity: 1, modifiers: mod ? [mod] : [], readback: "cebolla asada" });
  return true;
}

/** Pico de gallo with chips is the dips line. It does not rewrite a dish already on the cart. */
function picoWithChips(cart: any[], turns: Turn[], menu: any[]): boolean {
  const said = callers(turns).map((turn) => plain(String(turn.text || ""))).join(" ");
  const staff = turns.filter((turn) => turn.speaker === "staff").map((turn) => plain(String(turn.text || ""))).join(" ");
  const asked = (/\bpico\b/.test(said) && /\bchips\b/.test(said)) || /\bpico de gallo con chips\b/.test(staff);
  if (!asked || /\bno\b[^.]{0,12}\bpico\b/.test(said)) return false;
  if (cart.some((line) => /^sq-dips-/.test(String(line.itemId)))) return false;
  const item = findItem(menu, /^sq-dips-/);
  if (!item) return false;
  cart.push({ itemId: item.id, quantity: 1, modifiers: [], readback: "pico de gallo con chips" });
  return true;
}

function extraLine(menu: any[], option: string): { itemId: string; modifiers: Array<{ step: string; option: string }> } | null {
  const item = findItem(menu, /^sq-extras-mild-salsa-asada-2oz/);
  if (!item) return null;
  return { itemId: item.id, modifiers: [{ step: "Extras options", option }] };
}

/** A side of rice, and sour cream ordered as its own side, stay sides. */
function spokenSides(cart: any[], turns: Turn[], menu: any[]): boolean {
  const said = callers(turns).map((turn) => plain(String(turn.text || ""))).join(" ");
  let changed = false;
  const rice = /\b(?:small rice|side of rice|side rice|un arroz|arroz pequeno|arroz chico)\b/.test(said)
    && !/\brice and beans\b|\barroz y frijol/.test(said);
  if (rice && !cart.some((line) => /sides-arroz-rice/.test(String(line.itemId)) && !/frijole/.test(String(line.itemId)))) {
    const item = findItem(menu, /^sq-sides-arroz-rice-/);
    if (item && !/and-frijole/.test(String(item.id))) {
      cart.push({ itemId: item.id, quantity: 1, modifiers: [], readback: "side rice" });
      changed = true;
    }
  }
  const cream = said.match(new RegExp(`\\b(${NUMW})\\s+(?:small\\s+)?sour\\s+creams?\\b`))
    || said.match(new RegExp(`\\b(${NUMW})\\s+cremas?\\b`));
  if (cream && !/\bcon\s+(?:la\s+)?crema\b/.test(said)) {
    const n = numOf(cream[1]);
    const extra = extraLine(menu, "Crema / Sour Cream 2oz");
    const have = cart.some((line) => (line.modifiers || []).some((mod: any) => /sour cream/i.test(String(mod.option))));
    if (extra && n >= 1 && n <= 6 && !have) {
      cart.push({ itemId: extra.itemId, quantity: n, modifiers: extra.modifiers, readback: `${n} sour cream` });
      changed = true;
    }
  }
  return changed;
}

/** A count of earlier orders ("una, dos, tres… serían siete órdenes") is not the quantity of the new line. */
function tallyIsNotQuantity(cart: any[], turns: Turn[]): boolean {
  let tally = 0;
  for (const turn of callers(turns)) {
    const spoken = plain(String(turn.text || ""));
    const counted = /(?:una|uno|dos|tres).*(?:cuatro|cinco|seis)/.test(spoken);
    const total = spoken.match(new RegExp(`\\b(?:serian|seria|son)\\s+(${NUMW})\\s+orden(?:es)?\\b`));
    if (counted && total) tally = numOf(total[1]);
  }
  if (tally < 2) return false;
  const families: Array<{ re: RegExp; word: string }> = [
    { re: /^sq-quesadilla-/, word: "quesadillas?" },
    { re: /^sq-taco-/, word: "tacos?" },
    { re: /^sq-gordita-/, word: "gorditas?" },
  ];
  const said = callers(turns).map((turn) => plain(String(turn.text || ""))).join(" ");
  let changed = false;
  for (const family of families) {
    const explicit = said.match(new RegExp(`\\b(${NUMW})\\s+${family.word}\\b`));
    const n = explicit ? numOf(explicit[1]) : 0;
    if (!n || n >= tally) continue;
    const lines = cart.filter((line) => family.re.test(String(line.itemId)));
    if (lines.length !== 1) continue;
    if ((Number(lines[0].quantity) || 1) !== tally) continue;
    lines[0].quantity = n;
    changed = true;
  }
  return changed;
}

/** "N gorditas", then one filling each, does not also ring a default meat for the opening count. */
function namedGorditas(cart: any[], turns: Turn[], menu: any[]): boolean {
  const list = callers(turns);
  const openAt = list.findIndex((turn) => new RegExp(`\\b(${NUMW})\\s+gorditas?\\b`).test(plain(String(turn.text || ""))) && !meatKey(String(turn.text || "")));
  if (openAt < 0) return false;
  const n = numOf(plain(String(list[openAt].text || "")).match(new RegExp(`\\b(${NUMW})\\s+gorditas?\\b`))?.[1] || "");
  if (n < 2 || n > 8) return false;
  const named: string[] = [];
  for (const turn of list.slice(openAt + 1)) {
    const spoken = plain(String(turn.text || ""));
    if (/\b(?:tacos?|quesadillas?|burritos?|tortas?|menudos?|horchata)\b/.test(spoken) && !/\bgorditas?\b/.test(spoken)) break;
    const key = meatKey(spoken);
    if (!key) continue;
    const count = spoken.match(new RegExp(`\\b(${NUMW})\\s+(?:de\\s+)?`));
    const q = count && numOf(count[1]) ? numOf(count[1]) : (/\buna\b/.test(spoken) || named.length < n ? 1 : 0);
    for (let i = 0; i < q && named.length < n; i++) named.push(key);
  }
  if (named.length !== n) return false;
  const gorditas = () => cart.filter((line) => /^sq-gordita-/.test(String(line.itemId)));
  if (familyQty(cart, /^sq-gordita-/) <= n && named.every((key) => gorditas().some((line) => lineMeats(line).includes(key)))) return false;
  let changed = false;
  if (familyQty(cart, /^sq-gordita-/) > n) {
    for (let i = cart.length - 1; i >= 0 && familyQty(cart, /^sq-gordita-/) > n; i--) {
      const line = cart[i];
      if (!/^sq-gordita-/.test(String(line.itemId))) continue;
      const meats = lineMeats(line);
      if (meats.length && meats.every((key: string) => !named.includes(key))) {
        cart.splice(i, 1);
        changed = true;
      }
    }
  }
  const item = findItem(menu, /^sq-gordita-/);
  if (!item) return changed;
  const style = optionNamed(item, /gordita options/i, /^\(GD\) Gordita$/i);
  for (const key of named) {
    if (gorditas().some((line) => lineMeats(line).includes(key))) continue;
    if (familyQty(cart, /^sq-gordita-/) >= n) continue;
    const meat = MEATS.find(([name]) => name === key);
    const mod = meat && optionNamed(item, /carne|meat/i, meat[1]);
    if (!mod) continue;
    cart.push({ itemId: item.id, quantity: 1, modifiers: [style, mod].filter(Boolean), readback: `gordita ${key}` });
    changed = true;
  }
  return changed;
}

/** "Un taco de … también" stays a taco. It is not dropped because a quesadilla used the same meat. */
function lateTaco(cart: any[], turns: Turn[], menu: any[]): boolean {
  let want: string[] = [];
  let street = false;
  for (const turn of callers(turns)) {
    const spoken = plain(String(turn.text || ""));
    if (/\b(?:digo|mejor|no)\b/.test(spoken)) continue;
    const match = spoken.match(/\b(?:un|una|one)\s+tacos?\s+de\s+([a-z]+(?:\s+con\s+[a-z]+)?)(?:\s+tambien)?$/);
    if (!match) continue;
    const keys = MEATS.filter(([, re]) => re.test(match[1])).map(([key]) => key);
    if (keys.length) want = keys;
  }
  if (!want.length) return false;
  const tacos = cart.filter((line) => /^sq-taco-/.test(String(line.itemId)) && !/dorados|vapor/.test(String(line.itemId)));
  const have = tacos.some((line) => want.every((key) => lineMeats(line).includes(key)));
  if (have) return false;
  street = turns.some((turn) => /\b(?:taquero|street|tortilla normal)\b/.test(plain(String(turn.text || ""))));
  const item = findItem(menu, /^sq-taco-/);
  if (!item) return false;
  const tortilla = optionNamed(item, /tortilla/i, street ? /\(TST\)/ : /\(TCO\)/);
  const mods = want.map((key) => {
    const meat = MEATS.find(([name]) => name === key);
    return meat ? optionNamed(item, /carne|meat/i, meat[1]) : null;
  }).filter(Boolean);
  if (mods.length !== want.length) return false;
  cart.push({ itemId: item.id, quantity: 1, modifiers: [tortilla, ...mods].filter(Boolean), readback: `taco ${want.join(" ")}` });
  return true;
}

/** A meat-required line left blank takes the one meat the caller answered for it. */
function fillAnsweredMeat(cart: any[], turns: Turn[], menu: any[]): boolean {
  const blank = cart.filter((line) => /^(?:sq-qd-|sq-quesadilla-|sq-taco-|sq-gordita-)/.test(String(line.itemId)) && !/vapor|dorados/.test(String(line.itemId)) && !lineMeats(line).length);
  if (blank.length !== 1) return false;
  const keys = new Set<string>();
  for (const turn of callers(turns)) {
    const spoken = plain(String(turn.text || ""));
    const match = spoken.match(/\bde\s+([a-z ]{3,24})/);
    if (!match) continue;
    const key = meatKey(match[1]);
    if (key) keys.add(key);
  }
  if (keys.size !== 1) return false;
  const key = [...keys][0];
  const line = blank[0];
  const item = findItem(menu, new RegExp(String(line.itemId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 24)))
    || findItem(menu, /^sq-qd-quesadilla-dorada/)
    || findItem(menu, /^sq-quesadilla-/)
    || findItem(menu, /^sq-taco-/);
  const meat = MEATS.find(([name]) => name === key);
  const mod = item && meat && optionNamed(item, /carne|meat/i, meat[1]);
  if (!mod) return false;
  line.modifiers = [...(line.modifiers || []), mod];
  return true;
}

export function applySpokenHolds(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (!Array.isArray(cart) || !Array.isArray(menu) || !menu.length) return false;
  let changed = false;
  if (dropAlreadyReceived(cart, turns)) changed = true;
  if (!cart.length && alreadyReceived(turns)) return changed;
  if (dropRefusedAsk(cart, turns)) changed = true;
  if (regularDorada(cart, turns, menu)) changed = true;
  if (menudoRegularAnswer(cart, turns, menu)) changed = true;
  if (tallyIsNotQuantity(cart, turns)) changed = true;
  if (namedGorditas(cart, turns, menu)) changed = true;
  if (cebollaAsadaSide(cart, turns, menu)) changed = true;
  if (picoWithChips(cart, turns, menu)) changed = true;
  if (spokenSides(cart, turns, menu)) changed = true;
  if (lateTaco(cart, turns, menu)) changed = true;
  if (fillAnsweredMeat(cart, turns, menu)) changed = true;
  return changed;
}
