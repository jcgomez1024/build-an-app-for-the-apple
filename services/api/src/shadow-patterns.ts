// Shadow-only repairs. Live elvi does not import this module.
import { readFileSync } from "node:fs";
import { carryoverWants } from "./carryover.js";
import { applyMenudoSinPata } from "./list-repair.js";
import { frozenPhoneMenu } from "./phone-menu.js";

/** Published given names and surnames (name-dataset ranks). A name is rank 4000 or better in an English- or Spanish-speaking country, or rank 200 or better in any country. The lists are that ranking, not words from calls. */
function loadNameFile(file: string): Set<string> {
  return new Set(readFileSync(new URL(file, import.meta.url), "utf8").split(/\s+/).filter(Boolean));
}
const GIVEN_NAMES = loadNameFile("./given-names.txt");
const SURNAMES = loadNameFile("./surnames.txt");
function isGivenName(word: string): boolean {
  return GIVEN_NAMES.has(word);
}

type Turn = { speaker?: string; text?: string };
const fold = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const NUM: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
const numOf = (w: string) => Number(w) || NUM[w] || 0;
const NUMW = "\\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez";
const YES = /^(?:si|sip|yes|yeah|claro|ok|okay)\b/;
const DISH = "gorditas?|sopes?(?:asos?)?|tacos?|quesadillas?|tortas?|burritos?|menudos?";

function oname(o: any): string {
  return typeof o === "string" ? o : String(o?.name || "");
}
function dishId(id: string, dish: string): boolean {
  if (/gordita/.test(dish)) return /gordita/.test(id);
  if (/sope/.test(dish)) return /sope/.test(id);
  if (/taco/.test(dish)) return /^sq-taco-/.test(id);
  if (/quesadilla/.test(dish)) return /quesadilla/.test(id);
  if (/torta/.test(dish)) return /^sq-torta-/.test(id);
  if (/burrito/.test(dish)) return /burrito/.test(id);
  if (/menudo/.test(dish)) return /menudo/.test(id);
  return false;
}
function meatOption(item: any, meat: string): { step: string; option: string } | null {
  const key = meat === "alpastor" ? "pastor" : meat;
  for (const group of item?.modifierGroups || []) {
    if (!/carne|meat/i.test(String(group?.name || ""))) continue;
    const name = (group.options || []).map(oname).find((option: string) => fold(option).includes(key));
    if (name) return { step: String(group.name), option: name };
  }
  return null;
}
function lineMeat(line: any): string {
  const blob = (line?.modifiers || []).map((mod: any) => fold(mod.option || "")).join(" ");
  if (/pastor/.test(blob)) return "pastor";
  if (/bistec|steak/.test(blob)) return "bistec";
  if (/chorizo/.test(blob)) return "chorizo";
  if (/pollo|chicken/.test(blob)) return "pollo";
  if (/lengua/.test(blob)) return "lengua";
  if (/tripa/.test(blob)) return "tripa";
  if (/costilla/.test(blob)) return "costilla";
  return "";
}

/** A count the caller and staff both said, and the caller agreed to, is the line's count. It does not add a second line. */
export function applyAgreedCount(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (let i = 0; i < (turns || []).length; i++) {
    if (turns[i].speaker !== "staff") continue;
    const next = turns.slice(i + 1).find((turn) => !turn.speaker || turn.speaker === "caller");
    if (!next || !YES.test(fold(next.text || ""))) continue;
    const staff = fold(turns[i].text || "");
    for (const match of staff.matchAll(new RegExp(`\\b(${NUMW})\\s+(${DISH})(?:\\s+de\\s+([a-z]+))?`, "g"))) {
      const qty = numOf(match[1]);
      const dish = match[2];
      const meat = match[3] || "";
      if (!qty) continue;
      const callerSaid = (turns || []).some((turn) => (!turn.speaker || turn.speaker === "caller") && new RegExp(`\\b${match[1]}\\s+${dish}\\b`).test(fold(turn.text || "")));
      if (!callerSaid) continue;
      const lines = (cart || []).filter((line) => dishId(String(line?.itemId || ""), dish) && !/combo/i.test(String(line?.itemId || "")));
      const have = lines.reduce((sum, line) => sum + (Number(line.quantity) || 1), 0);
      if (!lines.length || have >= qty) continue;
      lines[0].quantity = qty - (have - (Number(lines[0].quantity) || 1));
      if (meat && !lineMeat(lines[0])) {
        const item = (menu || []).find((row) => row.id === lines[0].itemId);
        const option = item && meatOption(item, meat);
        if (option) lines[0].modifiers = [...(lines[0].modifiers || []), option];
      }
      changed = true;
    }
  }
  return changed;
}

/** "Dos tacos y una quesadilla" must not give the quesadilla the taco's count. */
export function fixCarriedCount(cart: any[], turns: Turn[]): boolean {
  let changed = false;
  const re = new RegExp(`\\b(${NUMW})\\s+(${DISH})\\b[\\s\\S]{0,80}?\\by\\s+(${NUMW})\\s+(${DISH})\\b`, "g");
  for (const turn of turns || []) {
    if (turn.speaker && turn.speaker !== "caller") continue;
    const text = fold(turn.text || "");
    for (const match of text.matchAll(re)) {
      const first = numOf(match[1]);
      const secondDish = match[4];
      const second = numOf(match[3]);
      if (!first || !second || first === second || match[2] === secondDish) continue;
      const line = (cart || []).find((row) => dishId(String(row?.itemId || ""), secondDish) && (Number(row.quantity) || 1) === first);
      if (!line) continue;
      line.quantity = second;
      changed = true;
    }
  }
  return changed;
}

/** An opening total, or "tres quesadillas" then one of each meat, is not the first meat's quantity. */
export function splitOpeningTotal(cart: any[], turns: Turn[], menu: any[]): boolean {
  const wants = carryoverWants(turns as any);
  const groups = new Map<string, typeof wants>();
  for (const want of wants) {
    const key = `${want.kind}|${want.style}|${want.qd}`;
    const list = groups.get(key) || [];
    list.push(want);
    groups.set(key, list);
  }
  let changed = false;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sum = list.reduce((total, want) => total + want.n, 0);
    const kind = list[0].kind;
    const lines = (cart || []).filter((line) => {
      const id = String(line?.itemId || "");
      if (kind === "qd") return /^sq-qd-/.test(id);
      if (kind === "quesadilla") return /^sq-quesadilla-/.test(id);
      if (kind === "taco") return /^sq-taco-/.test(id);
      if (kind === "gordita") return /gordita/.test(id);
      if (kind === "torta") return /^sq-torta-/.test(id);
      if (kind === "burrito") return /burrito/.test(id);
      return false;
    });
    const have = lines.reduce((total, line) => total + (Number(line.quantity) || 1), 0);
    if (lines.length !== 1 || have !== sum) continue;
    const shell = (lines[0].modifiers || []).filter((mod: any) => !/carne|meat/i.test(String(mod.step || "")));
    const item = (menu || []).find((row) => row.id === lines[0].itemId);
    if (!item) continue;
    const built = list.map((want) => {
      const option = meatOption(item, want.meats[0]);
      if (!option) return null;
      return { ...lines[0], quantity: want.n, modifiers: [...shell, option], elviNotes: lines[0].elviNotes };
    });
    if (built.some((line) => !line)) continue;
    const at = cart.indexOf(lines[0]);
    cart.splice(at, 1, ...(built as any[]));
    changed = true;
  }
  return changed;
}

/** "¿Cuántas?" "Cuatro." must not leave the dish at quantity 1. */
export function applyBareCount(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (let i = 0; i < (turns || []).length; i++) {
    if (turns[i].speaker !== "staff" || !/\b(?:cu[aá]nt[oa]s?|how many)\b/i.test(turns[i].text || "")) continue;
    const next = turns.slice(i + 1).find((turn) => !turn.speaker || turn.speaker === "caller");
    if (!next) continue;
    const said = fold(next.text || "").replace(/[.?!,]/g, "").trim();
    const qty = numOf((said.match(new RegExp(`^(${NUMW})$`)) || [])[1] || "");
    if (!qty || qty <= 1) continue;
    const dish = (fold(turns[i].text || "").match(new RegExp(`\\b(${DISH})\\b`)) || [])[1] || "";
    if (!dish) {
      const food = (cart || []).filter((line) => !/combo|drink-|extras|tortilla|delivery/i.test(String(line?.itemId || "")));
      if (food.length === 1 && (Number(food[0].quantity) || 1) === 1) {
        food[0].quantity = qty;
        changed = true;
      }
      continue;
    }
    let lines = (cart || []).filter((line) => dishId(String(line?.itemId || ""), dish) && !/combo/i.test(String(line?.itemId || "")));
    if (!lines.length) {
      const item = (menu || []).find((row) => dishId(String(row?.id || ""), dish));
      if (!item) continue;
      const meat = (fold(turns.map((turn) => turn.text).join(" ")).match(/\b(pollo|bistec|pastor|lengua|tripa|costilla|chorizo)\b/) || [])[1] || "";
      const option = meat ? meatOption(item, meat) : null;
      const line = { itemId: item.id, quantity: qty, modifiers: option ? [option] : [] };
      cart.push(line);
      lines = [line];
      changed = true;
      continue;
    }
    const have = lines.reduce((sum, line) => sum + (Number(line.quantity) || 1), 0);
    if (have === 1 && lines.length === 1) {
      lines[0].quantity = qty;
      changed = true;
    }
  }
  return changed;
}

function findItem(menu: any[], re: RegExp): any | null {
  return (menu || []).find((row) => re.test(String(row?.id || ""))) || null;
}
function putOption(line: any, mod: { step: string; option: string } | null): void {
  if (!mod) return;
  const mods = (line.modifiers || []).filter((row: any) => row.step !== mod.step);
  if (!mods.some((row: any) => row.option === mod.option)) mods.push(mod);
  line.modifiers = mods;
}
function clearHold(line: any, pattern: RegExp): void {
  const notes = (line.elviNotes || []).filter((note: string) => !pattern.test(note));
  if (notes.length) line.elviNotes = notes;
  else delete line.elviNotes;
  if (!(line.elviNotes || []).some((note: string) => /^confirmar\b/i.test(note))) delete line.validation;
}

/** A short fajitas or platillo order, once the tortilla and side are answered, is not an empty cart. */
export function applyAnsweredPlate(cart: any[], turns: Turn[], menu: any[]): boolean {
  const callerTurns = (turns || []).filter((turn) => !turn.speaker || turn.speaker === "caller");
  const caller = callerTurns.map((turn) => fold(turn.text || "")).join(" ");
  const asking = (turn: Turn) => /[?¿]/.test(String(turn.text || "")) && /\b(?:tienen|tiene|hay|venden)\b/i.test(turn.text || "");
  const fajita = callerTurns.some((turn) => !asking(turn) && /\b(?:unas?|unos)\s+fajitas?\b|\bpreparar\s+unas?\s+fajitas?\b/.test(fold(turn.text || "")));
  const plate = callerTurns.some((turn) => !asking(turn) && /\bplatillos?\b/.test(fold(turn.text || "")) && /\b(?:un|una|unas|quiero|dame|preparar)\b/.test(fold(turn.text || "")))
    && !/\bmoles?\b|\brellenos?\b|\bfajitas?\b/.test(caller);
  const yesToPlate = (turns || []).some((turn, index) => {
    if (turn.speaker !== "staff" || !/\b(?:tortilla|comal|harina|arroz|frijol|lado)\b/i.test(turn.text || "")) return false;
    const next = turns.slice(index + 1).find((row) => !row.speaker || row.speaker === "caller");
    return !!next && /^(?:si|sip|claro|yes)\b/.test(fold(next.text || ""));
  });
  if (!fajita && !plate) return false;
  if (!fajita && !yesToPlate && !/\bcomal\b|\bharina\b|\bflour\b|\barroz\b|\bfrijol/.test(caller)) return false;
  const idRe = fajita ? /fajitas-elvis/i : /platillo-de-guisado/i;
  const clause = callerTurns.map((turn) => fold(turn.text || "")).find((text) => fajita ? /\bfajitas?\b/.test(text) : /\bplatillos?\b/.test(text)) || "";
  const item = findItem(menu, idRe);
  if (!item) return false;
  let lines = (cart || []).filter((line) => idRe.test(String(line?.itemId || "")));
  let changed = false;
  if (!lines.length) {
    const tortillaName = /\bharina\b|\bflour\b/.test(caller) ? /flour|harina/i : /corn/i;
    const sideName = /\bsolo\s+arroz\b|\bonly rice\b/.test(caller) ? /solo arroz|only rice/i : /\bsolo\s+frijol/.test(caller) ? /solo frijol|only beans/i : /arroz-rice and frijoles|rice and frijoles/i;
    const line: any = { itemId: item.id, quantity: 1, modifiers: [] };
    for (const group of item.modifierGroups || []) {
      if (/tortilla/i.test(group.name) && !/extra/i.test(group.name)) {
        const name = (group.options || []).map(oname).find((option: string) => tortillaName.test(option) && !/extra/i.test(option));
        if (name) line.modifiers.push({ step: group.name, option: name });
      }
      if (/lado|side/i.test(group.name)) {
        const name = (group.options || []).map(oname).find((option: string) => sideName.test(option));
        if (name) line.modifiers.push({ step: group.name, option: name });
      }
    }
    cart.push(line);
    lines = [line];
    changed = true;
  }
  const meatInfo = plateMeat(clause);
  if (!meatInfo.mapped) {
    for (const line of lines) {
      const hasMeat = (line.modifiers || []).some((mod: any) => /carne|meat/i.test(String(mod.step || "")));
      if (hasMeat && !meatInfo.key) continue;
      line.validation = "unresolved";
      if (!(line.elviNotes || []).includes("confirmar carne")) line.elviNotes = [...(line.elviNotes || []), "confirmar carne"];
      changed = true;
    }
    return changed;
  }
  const meat = meatInfo.key;
  for (const line of lines) {
    if ((line.modifiers || []).some((mod: any) => fold(mod.option || "").includes(meat))) {
      const notes = (line.elviNotes || []).filter((note: string) => fold(note) !== meat);
      if (notes.length) line.elviNotes = notes;
      else delete line.elviNotes;
      continue;
    }
    const mod = meatOption(item, meat);
    if (mod) {
      putOption(line, mod);
      const notes = (line.elviNotes || []).filter((note: string) => fold(note) !== meat);
      if (notes.length) line.elviNotes = notes;
      else delete line.elviNotes;
      changed = true;
      continue;
    }
    line.validation = "unresolved";
    if (!(line.elviNotes || []).includes("confirmar carne")) line.elviNotes = [...(line.elviNotes || []), "confirmar carne"];
    changed = true;
  }
  return changed;
}

const PLATE_MEAT = "bistec|asada|steak|pastor|alpastor|pollo|chicken|lengua|chorizo|carnitas|cabeza|costilla|tripas?|buche|prensado|suadero|milanesa|deshebrada|picadillo|nopales|duro";
function plateMeat(text: string): { key: string; mapped: boolean } {
  if (/\b(?:camar[oó]n(?:es)?|shrimp|gambas?)\b/.test(text)) return { key: "shrimp", mapped: false };
  if (/\bmilanesa\b/.test(text) && /\b(?:res|puerco|cerdo|ternera|carne)\b/.test(text) && !/\b(?:pollo|chicken)\b/.test(text)) return { key: "milanesa other", mapped: false };
  const found = text.match(new RegExp(`\\b(${PLATE_MEAT})\\b`));
  if (!found) return { key: "", mapped: false };
  let word = found[1];
  if (word === "asada" || word === "steak") word = "bistec";
  else if (word === "alpastor") word = "pastor";
  else if (word === "chicken") word = "pollo";
  else if (word === "tripas") word = "tripa";
  return { key: word, mapped: true };
}

/** "De queso" answers the enchilada option. The line does not stay on hold. */
export function applyEnchiladaCheese(cart: any[], turns: Turn[], menu: any[]): boolean {
  const callerTurns = (turns || []).filter((turn) => !turn.speaker || turn.speaker === "caller").map((turn) => fold(turn.text || ""));
  if (!callerTurns.some((text) => /\benchiladas?\b/.test(text)) || !callerTurns.some((text) => /\bde\s+queso\b/.test(text))) return false;
  const item = findItem(menu, /enchiladas-orden/i);
  const lines = (cart || []).filter((line) => /enchilada/i.test(String(line?.itemId || "")));
  if (!lines.length) return false;
  const host = item || (menu || []).find((row) => row.id === lines[0].itemId);
  const mod = meatOption(host, "queso") || { step: "(A) Enchiladas Carne Options (ONLINE)", option: "Queso / Cheese" };
  let changed = false;
  for (const line of lines) {
    putOption(line, mod);
    clearHold(line, /^confirmar\b.*(?:enchilada|carne)/i);
    changed = true;
  }
  return changed;
}

const BURRITO_FILLINGS = ["Frijoles Refritos / Refried Beans", "Arroz / Rice", "Queso Fresco / Cheese", "Crema / Sour Cream", "Cebolla / Onion", "Cilantro"];
/** "Con todo" on a burrito is the fillings, not the paid deluxe add-on. */
export function applyBurritoConTodo(cart: any[], turns: Turn[], menu: any[]): boolean {
  const callerTurns = (turns || []).filter((turn) => !turn.speaker || turn.speaker === "caller").map((turn) => fold(turn.text || ""));
  const caller = callerTurns.join(" ");
  const sameTurn = callerTurns.some((text) => /\bburritos?\b/.test(text) && /\bcon todo\b/.test(text));
  if (!sameTurn || /\b(?:deluxe|preparad)/.test(caller)) return false;
  const item = findItem(menu, /^sq-burrito-/i);
  if (!item) return false;
  let changed = false;
  let lines = (cart || []).filter((line) => /burrito/i.test(String(line?.itemId || "")));
  if (!lines.length) {
    const meat = (caller.match(/\b(bistec|asada|pastor|pollo|lengua|chorizo|carnitas)\b/) || [])[1];
    const key = meat === "asada" ? "bistec" : meat || "";
    const mods = [];
    if (key) {
      const option = meatOption(item, key);
      if (option) mods.push(option);
    }
    cart.push({ itemId: item.id, quantity: 1, modifiers: mods });
    lines = [cart[cart.length - 1]];
    changed = true;
  }
  const fillingGroup = (item.modifierGroups || []).find((group: any) => /burrito options/i.test(String(group?.name || "")));
  for (const line of lines) {
    const before = JSON.stringify(line.modifiers || []);
    if ((line.modifiers || []).some((mod: any) => /deluxe/i.test(String(mod.option || "")))) continue;
    for (const filling of BURRITO_FILLINGS) {
      const name = (fillingGroup?.options || []).map(oname).find((option: string) => fold(option) === fold(filling));
      if (!name) continue;
      if ((line.modifiers || []).some((mod: any) => mod.option === name)) continue;
      line.modifiers = [...(line.modifiers || []), { step: fillingGroup.name, option: name }];
    }
    if (JSON.stringify(line.modifiers || []) !== before) changed = true;
  }
  return changed;
}

/** Horchata the caller picked is not replaced by a bottle of water. Fried is not rewritten as comal. */
export function keepSpokenStyle(cart: any[], turns: Turn[], menu: any[]): boolean {
  const caller = (turns || []).filter((turn) => !turn.speaker || turn.speaker === "caller").map((turn) => fold(turn.text || "")).join(" ");
  let changed = false;
  if (/\bbotella de agua\b|\bagua embotellada\b|\bwater bottle\b/.test(caller) && !/\bhorchata\b/.test(caller)) {
    const bottle = findItem(menu, /agua-water-bottle/i);
    for (const line of cart || []) {
      if (!/horchata/i.test(String(line?.itemId || "")) || !bottle) continue;
      line.itemId = bottle.id;
      line.modifiers = [];
      changed = true;
    }
  } else if (/\bhorchata\b/.test(caller) && !/\bbotella\b|\bwater\b|\bagua embotellada\b/.test(caller)) {
    const water = (cart || []).find((line) => /water|embotellada|bottle/i.test(String(line?.itemId || "")));
    const horchata = (cart || []).find((line) => /horchata/i.test(String(line?.itemId || "")));
    if (water && !horchata) {
      const item = findItem(menu, /horchata/i);
      if (item) {
        water.itemId = item.id;
        water.modifiers = [];
        changed = true;
      }
    }
  }
  if (/\b(?:fritas?|fried)\b/.test(caller) && /\bquesadillas?\b/.test(caller) && !/\bcomal\b/.test(caller)) {
    const comal = (cart || []).filter((line) => /^sq-quesadilla-/.test(String(line?.itemId || "")) && !/dorada/.test(String(line?.itemId || "")));
    const dorada = findItem(menu, /quesadilla-dorada-qd-regular/i);
    if (comal.length && dorada) {
      for (const line of comal) {
        const meat = (line.modifiers || []).filter((mod: any) => /carne|meat/i.test(String(mod.step || "")));
        line.itemId = dorada.id;
        line.modifiers = meat;
        if (!(line.elviNotes || []).includes("confirmar regular o preparada")) line.elviNotes = [...(line.elviNotes || []), "confirmar regular o preparada"];
        line.validation = "unresolved";
      }
      changed = true;
    }
  }
  return changed;
}

const NAME_PARTICLE = /^(?:de|del|la|las|los|y|e|san|santa|da|do|das|van|von|di)$/i;
const NAME_SKIP = /^(?:yo|que|es|el|un|una|ah|eh|este|pues|a|it|is|the|nombre)$/i;
/** Words that are not a person's name: grammar, food, numbers, greetings, and the common verbs. A name is whatever is left. */
const ORDINARY = new Set(`disculpa disculpe perdon perdone buenos buenas hola mande oye oiga mira hello hi hey please porfa gracias muchisimas muchas bye adios ok okay okey si sip claro no nop yo um uh eh ah este pues entonces ahora ahorita horita manana hoy ayer tarde noche pronto luego despues antes aqui alla aqu alla cuanto cuanta cuantos cuantas donde cuando como cual quien que nuevo nueva orden pedido comida menu nombre tienen tengo tienes tiene tenemos necesitamos necesito necesita necesitan podria podrias podriamos podemos pueden puedo puedes puede vamos voy vas va estoy estas esta estamos estan ser soy eres es somos son quiero quieres quiere queremos quieren quisiera quisieras dame deme ponga ponme llevar recoger comer comemos comen como comes delivery pickup domicilio togo nosotros nos ustedes ellos ellas usted tu te me se le les lo los las con sin por para de del al un una unos unas otro otra otros otras vez tambien porque correcto listo perfecto bien mal muy mas menos todo nada algo esto eso esa ese era eran aquel aquella those this that the and for with can could would should want need have get lets let go yes yeah thank thanks sorry name food order new today tomorrow we us eat ordenar hablar llamar preparar mirar tomar comprar vender buscar esperar dejar pagar mandar enviar usar pasar quedar llegar entrar preguntar trabajar caminar hungry ready here calling calling uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa cien media one two three four five six seven eight nine ten eleven twelve fifteen twenty thirty tacos taco quesadilla quesadillas gordita gorditas burrito burritos burro burros torta tortas aceite aceites fajita fajitas platillo platillos menudo comal harina flour bistec pollo carne meat asada steak chicken tortilla tortillas extra mas otras recoger llevar hello please orden nuevo hoy delivery pickup nosotros comer nope yeah well will pick picking gonna just sir maam thank you tardes dias noches senor senora don dona bebe mama papa preparada preparadas andele andale orale orales sale vamonos verdad correcto`.split(/\s+/));
function plainName(token: string): string {
  return fold(String(token || "")).replace(/[^\p{L}]/gu, "");
}
const VERB = new Set<string>();
function addVerb(word: string): void {
  VERB.add(fold(word).replace(/[^a-z]/g, ""));
}
function conjugate(infinitive: string): void {
  addVerb(infinitive);
  const kind = infinitive.slice(-2);
  const stem = infinitive.slice(0, -2);
  const theme = kind === "ar" ? "a" : kind === "er" ? "e" : "i";
  const sub = kind === "ar" ? "e" : "a";
  const we = kind === "ar" ? "amos" : kind === "er" ? "emos" : "imos";
  for (const end of ["o", theme, theme + "s", theme + "n", we, sub, sub + "s", sub + "n", sub + "mos"]) addVerb(stem + end);
  if (kind === "ar") {
    for (const end of ["aste", "aron", "aba", "abas", "aban", "ando"]) addVerb(stem + end);
  } else {
    for (const end of ["iste", "ieron", "ia", "ias", "ian", "iendo"]) addVerb(stem + end);
  }
  addVerb(stem + (kind === "ar" ? "e" : "i"));
  for (const end of ["me", "le", "nos", "se"]) {
    addVerb(stem + theme + end);
    addVerb(stem + sub + end);
  }
  if (kind === "ir" || kind === "er") {
    addVerb(stem + "e");
    addVerb(stem + "es");
    addVerb(stem + "en");
  }
  addVerb(infinitive + "ia");
  const changed = new Set<string>();
  if (/e[^e]*$/.test(stem)) {
    changed.add(stem.replace(/e([^e]*)$/, "i$1"));
    changed.add(stem.replace(/e([^e]*)$/, "ie$1"));
  }
  if (/o[^o]*$/.test(stem)) changed.add(stem.replace(/o([^o]*)$/, "ue$1"));
  for (const swap of changed) {
    if (swap === stem) continue;
    for (const end of ["o", theme, theme + "s", theme + "n", sub, sub + "s", sub + "n"]) addVerb(swap + end);
    for (const clitic of ["me", "le", "nos", "se"]) {
      addVerb(swap + theme + clitic);
      addVerb(swap + sub + clitic);
    }
  }
  if (kind === "ir" && stem.endsWith("gu")) {
    const short = stem.slice(0, -1).replace(/e([^e]*)$/, "i$1");
    for (const end of ["o", "a", "as", "an", "amos"]) addVerb(short + end);
    for (const clitic of ["me", "le", "nos", "se"]) addVerb(short + "a" + clitic);
  } else if (kind === "ir" && /g$/.test(stem)) {
    const soft = stem.replace(/e([^e]*)$/, "i$1").replace(/g$/, "j");
    for (const end of ["o", "a", "as", "an", "amos"]) addVerb(soft + end);
  }
}
for (const infinitive of ["deber", "encargar", "esperar", "llevar", "recoger", "comer", "ordenar", "hablar", "llamar", "preparar", "mirar", "tomar", "comprar", "vender", "buscar", "dejar", "pagar", "mandar", "enviar", "usar", "pasar", "quedar", "llegar", "entrar", "preguntar", "trabajar", "caminar", "necesitar", "gustar", "molestar", "pensar", "contar", "volver", "entender", "perder", "parecer", "creer", "vivir", "escribir", "subir", "bajar", "seguir", "pedir", "servir", "dormir", "sentir", "preferir", "salir", "andar", "almorzar", "cenar", "probar", "abrir", "cerrar", "querer", "venir", "cobrar", "agregar", "cambiar", "repetir", "ayudar", "escuchar", "terminar", "confirmar", "cancelar", "avisar", "revisar", "anotar", "explicar", "contestar", "responder", "recordar", "olvidar", "empezar", "comenzar", "acabar", "corregir", "conseguir", "sugerir", "medir", "costar", "faltar", "beber", "quitar", "regresar", "reservar", "entregar", "aceptar", "rechazar", "desayunar", "cocinar", "calentar", "mezclar", "platicar", "comentar", "informar", "checar", "verificar", "indicar", "mostrar", "aprender", "imaginar", "suponer", "dudar", "celebrar", "invitar", "devolver", "prestar", "encontrar", "aguardar", "comprender", "importar", "desear", "encantar", "recomendar", "permitir", "continuar", "tardar", "durar", "parar", "alcanzar", "sobrar", "conocer", "freir", "hervir", "vestir", "convertir", "marcar", "estacionar", "manejar", "nadar", "bailar", "cantar", "llorar", "gritar", "estudiar", "lavar", "limpiar", "guardar", "cruzar", "viajar", "correr", "romper", "arreglar", "pintar", "dibujar", "enviar", "recibir", "decidir", "intentar", "lograr", "descansar", "despertar", "crecer", "nacer", "morir", "existir", "ocurrir", "suceder", "bastar", "resultar", "obedecer", "mejorar", "practicar", "compartir", "exigir", "escoger", "tratar", "volar", "jugar", "mover", "cubrir", "leer", "aprobar", "construir", "destruir", "conducir", "caer", "oir", "sonreir", "reir", "elegir", "mentir", "sentar", "pensar", "cerrar", "poder", "tener", "haber", "poner", "hacer", "decir", "traer", "estar"]) conjugate(infinitive);
for (const form of ["soy", "eres", "somos", "son", "era", "eras", "fui", "fue", "sera", "seran", "estoy", "estas", "esta", "estamos", "estan", "estaba", "voy", "vas", "va", "vamos", "van", "iba", "tengo", "tienes", "tiene", "tenemos", "tienen", "tuve", "tenia", "debiste", "debi", "vengo", "vienes", "viene", "venga", "vengan", "vine", "vino", "vimos", "quiso", "quise", "anda", "ande", "digo", "dice", "diga", "digame", "digas", "dime", "dile", "puedo", "puede", "pueda", "podria", "pude", "quiero", "quiere", "quisiera", "queria", "saber", "sabes", "sabe", "saben", "sepa", "supe", "hago", "haces", "hace", "hacemos", "hacen", "haga", "hacer", "hice", "hizo", "pongo", "pone", "ponga", "poner", "puse", "puso", "traigo", "trae", "traiga", "traje", "veo", "ves", "ve", "vi", "doy", "das", "da", "dan", "danos", "salgo", "sale", "salga", "sal", "comi", "comio", "pidio", "pido", "entiendo", "entendi", "abierto", "abierta", "cerrado", "cerrada", "traeme", "pongame", "traigame", "hagame", "tengame", "vengame", "digame", "oigame", "repitame", "seria", "iria", "haria", "diria", "tendria", "podria", "vendria", "saldría", "sabria", "cabria", "pondria"]) addVerb(form);
for (const stem of ["pong", "dig", "hag", "traig", "teng", "veng", "salg", "oig"]) {
  for (const end of ["a", "ame", "ale", "anos", "alo", "ala", "ase", "an"]) addVerb(stem + end);
}
VERB.delete("tomas");
/** A verb form that is also a given name. These stay names. */
const NAME_OK = new Set("tomas sal dan will ed al".split(" "));
for (const word of NAME_OK) VERB.delete(word);
const NOT_NAME = new Set(`${[...ORDINARY].join(" ")} give same what which where when who how this that these those take make let say tell come look know see want need here there inside outside very much many some any also just only again still already yet too really maybe sure fine great good bad big small more less other another back next now then well give gave given go went come came put set mean means right left call wait hold adentro afuera arriba abajo dentro fuera enfrente cerca lejos avenue street road drive lane court boulevard way place calle avenida camino numero tel telefono hijole hijoles molestia gusto favor permiso buen dia mucha mucho momento hasta sal letter pero misfiado aja ajá all nunca called calls looking going coming ordering wondering wanna totally cool porfavor hello okay its each every both few either neither siempre todavia jamás jamas yep yup alright anyway fine nice correct large listen takeout casa hambre sed sueno`.split(/\s+/));
/** English verb class. Inflected forms, not a scan of every -ed or -ing word. */
const ENGLISH_VERB = new Set<string>();
const ENGLISH_BASE = new Set<string>();
function addEnglish(base: string, forms: string[]): void {
  ENGLISH_BASE.add(fold(base).replace(/[^a-z]/g, ""));
  for (const form of forms) ENGLISH_VERB.add(fold(form).replace(/[^a-z]/g, ""));
}
addEnglish("order", ["orders", "ordered", "ordering"]);
addEnglish("wait", ["waits", "waited", "waiting"]);
addEnglish("call", ["calls", "called", "calling"]);
addEnglish("look", ["looks", "looked", "looking"]);
addEnglish("come", ["comes", "came", "coming"]);
addEnglish("go", ["goes", "went", "gone", "going"]);
addEnglish("give", ["gives", "gave", "given", "giving"]);
addEnglish("take", ["takes", "took", "taken", "taking"]);
addEnglish("make", ["makes", "made", "making"]);
addEnglish("get", ["gets", "got", "gotten", "getting"]);
addEnglish("say", ["says", "said", "saying"]);
addEnglish("tell", ["tells", "told", "telling"]);
addEnglish("know", ["knows", "knew", "known", "knowing"]);
addEnglish("think", ["thinks", "thought", "thinking"]);
addEnglish("eat", ["eats", "ate", "eaten", "eating"]);
addEnglish("drink", ["drinks", "drank", "drunk", "drinking"]);
addEnglish("bring", ["brings", "brought", "bringing"]);
addEnglish("pay", ["pays", "paid", "paying"]);
addEnglish("leave", ["leaves", "left", "leaving"]);
addEnglish("feel", ["feels", "felt", "feeling"]);
addEnglish("keep", ["keeps", "kept", "keeping"]);
addEnglish("hear", ["hears", "heard", "hearing"]);
addEnglish("speak", ["speaks", "spoke", "spoken", "speaking"]);
addEnglish("understand", ["understands", "understood", "understanding"]);
addEnglish("forget", ["forgets", "forgot", "forgotten", "forgetting"]);
addEnglish("hold", ["holds", "held", "holding"]);
addEnglish("find", ["finds", "found", "finding"]);
addEnglish("mean", ["means", "meant", "meaning"]);
addEnglish("put", ["puts", "putting"]);
addEnglish("let", ["lets", "letting"]);
addEnglish("be", ["am", "is", "are", "was", "were", "been", "being"]);
addEnglish("have", ["has", "had", "having"]);
addEnglish("do", ["does", "did", "done", "doing"]);
addEnglish("want", ["wants", "wanted", "wanting"]);
addEnglish("need", ["needs", "needed", "needing"]);
addEnglish("like", ["likes", "liked", "liking"]);
addEnglish("ask", ["asks", "asked", "asking"]);
addEnglish("try", ["tries", "tried", "trying"]);
addEnglish("cook", ["cooks", "cooked", "cooking"]);
addEnglish("start", ["starts", "started", "starting"]);
addEnglish("stop", ["stops", "stopped", "stopping"]);
addEnglish("finish", ["finishes", "finished", "finishing"]);
addEnglish("open", ["opens", "opened", "opening"]);
addEnglish("close", ["closes", "closed", "closing"]);
addEnglish("add", ["adds", "added", "adding"]);
addEnglish("change", ["changes", "changed", "changing"]);
addEnglish("help", ["helps", "helped", "helping"]);
addEnglish("check", ["checks", "checked", "checking"]);
addEnglish("confirm", ["confirms", "confirmed", "confirming"]);
addEnglish("cancel", ["cancels", "canceled", "cancelled", "canceling", "cancelling"]);
addEnglish("repeat", ["repeats", "repeated", "repeating"]);
addEnglish("remember", ["remembers", "remembered", "remembering"]);
addEnglish("believe", ["believes", "believed", "believing"]);
addEnglish("seem", ["seems", "seemed", "seeming"]);
addEnglish("work", ["works", "worked", "working"]);
addEnglish("talk", ["talks", "talked", "talking"]);
addEnglish("listen", ["listens", "listened", "listening"]);
addEnglish("send", ["sends", "sent", "sending"]);
addEnglish("spend", ["spends", "spent", "spending"]);
addEnglish("build", ["builds", "built", "building"]);
addEnglish("meet", ["meets", "met", "meeting"]);
addEnglish("run", ["runs", "ran", "running"]);
addEnglish("sit", ["sits", "sat", "sitting"]);
addEnglish("write", ["writes", "wrote", "written", "writing"]);
addEnglish("read", ["reads", "reading"]);
addEnglish("buy", ["buys", "bought", "buying"]);
for (const base of ["drive", "deliver", "amaze", "park", "turn", "walk", "play", "move", "show", "use", "include", "provide", "consider", "continue", "follow", "happen", "become", "begin", "learn", "study", "clean", "wash", "carry", "pick", "drop", "push", "pull", "fill", "share", "save", "serve", "cover", "offer", "accept", "refuse", "agree", "decide", "explain", "describe", "arrive", "return", "stay", "leave", "enter", "open", "close", "finish", "start", "stop", "wait", "order", "call", "look", "cook", "ask", "try", "help", "check", "talk", "listen", "work", "live", "love", "hate", "hope", "plan", "need", "want", "like", "seem", "believe", "remember", "forget", "understand", "speak", "hear", "feel", "keep", "hold", "find", "mean", "pay", "bring", "eat", "drink", "think", "know", "tell", "say", "make", "take", "give", "come", "go", "get", "have", "do", "be"]) ENGLISH_BASE.add(base);
addEnglish("drive", ["drives", "drove", "driven", "driving"]);
addEnglish("deliver", ["delivers", "delivered", "delivering"]);
addEnglish("amaze", ["amazes", "amazed", "amazing"]);
addEnglish("park", ["parks", "parked", "parking"]);
addEnglish("turn", ["turns", "turned", "turning"]);
addEnglish("walk", ["walks", "walked", "walking"]);
addEnglish("play", ["plays", "played", "playing"]);
addEnglish("move", ["moves", "moved", "moving"]);
addEnglish("show", ["shows", "showed", "shown", "showing"]);
addEnglish("use", ["uses", "used", "using"]);
addEnglish("include", ["includes", "included", "including"]);
addEnglish("provide", ["provides", "provided", "providing"]);
addEnglish("consider", ["considers", "considered", "considering"]);
addEnglish("continue", ["continues", "continued", "continuing"]);
addEnglish("follow", ["follows", "followed", "following"]);
addEnglish("happen", ["happens", "happened", "happening"]);
addEnglish("become", ["becomes", "became", "becoming"]);
addEnglish("begin", ["begins", "began", "begun", "beginning"]);
for (const word of NAME_OK) ENGLISH_VERB.delete(word);
/** Adjectives and the adverbs formed from them, plus closed adverb and pronoun classes. */
const ADJECTIVE = new Set(`spicy fresh medium mild hot cold large small good bad open done ready correct fine nice great sure same extra regular crispy fried salty sweet sour busy hungry full empty late early quick slow hard soft right wrong whole half double single plain special free total exact real warm dry wet raw cooked baked boiled grilled available delicious crunchy perfect terrible horrible different similar possible certain clear obvious basic normal final usual current simple honest probable absolute actual definite complete entire partial huge tiny thick thin heavy dark bright loud quiet cheap easy difficult true false best worst better worse big little high low fast next last first second third thirsty tired sorry angry sad glad okay cool frozen canned bottled steamed juicy bitter rare closed barato sabroso rapido amargo salado picante caliente lento caro dificil facil delicioso jugoso crocante crudo quemado sucio limpio ocupado necesario imposible diferente igual bastante demasiado temprano feo lindo pesado ligero estrecho ancho profundo alto bajo largo corto nuevo viejo joven mejor peor mayor menor seguro inseguro contento enojado cansado libre suave duro agrio fresco asado frito hervido empanizado capeado maravilloso pesimo excelente amazing awful disgusting expensive wonderful broken`.split(/\s+/));
const ADVERB = new Set(`never always already still just often seldom once twice instead anyway alright absolutely actually honestly probably definitely exactly simply usually currently totally finally normally really quickly slowly clearly certainly possibly suddenly recently especially particularly basically seriously frankly literally obviously apparently unfortunately hopefully kindly whenever wherever however somehow somewhere anywhere everywhere sometime anytime anymore meanwhile otherwise therefore thus hence away ahead apart aside aloud alike alone along around across behind below beneath beside between beyond inside outside upstairs downstairs nearby yesterday tonight sometimes rarely hardly barely nearly almost quite rather fairly pretty enough indeed perhaps surely truly deeply highly widely mostly largely greatly slightly merely directly immediately eventually originally personally completely entirely fully partly together`.split(/\s+/));
const PRONOUN = new Set("anything something nothing everything anyone someone nobody everybody anybody whatever whoever whichever none you your yours ya our they them their him she her its my mine".split(" "));
for (const word of ADJECTIVE) {
  if (word.length >= 4 && !word.endsWith("y")) ADVERB.add(word.endsWith("le") ? `${word.slice(0, -1)}y` : `${word}ly`);
}
/** Payment tenders and drinks the frozen menu does not spell. Aceite is the spoken word for the fried quesadilla. */
const ROLE = new Set("nino nina ninos ninas senora senor jefe jefa esposa esposo hijo hija hijos hijas cliente clientes senorita muchacho muchacha amigo amiga compadre comadre patron patrona dueno duena mesero mesera repartidor chofer conductor vecino vecina primo prima tio tia abuelo abuela nene nena empleado empleada persona personas gente hombre hombres mujer mujeres chico chica bebe esposos".split(" "));
const FOOD = new Set(`pizza hamburguesa hamburguesas hamburger burgers burger sushi ramen fries fry salad ensalada salads tamal tamales elote elotes lasagna lasana spaghetti pasta sandwich sandwiches hotdog hotdogs wings wing nachos empanada empanadas pupusa pupusas arepa arepas sopa sopas caldo caldos noodle noodles cereal pan bread rice beans cheese salsa chips cookie cookies cake pastel pie helado ice cream donut donuts bagel bagel croissant waffle waffles pancake pancakes bacon sausage jam jelly butter syrup ketchup mustard mayonnaise mayo vinegar oil aceite aceites arroz queso quesos frijol frijoles tortilla tortillas taco tacos horchata carnitas cerveza cervezas soda sodas jugo jugos refresco refrescos cafe cafes te tes milk leche vino vinos tequila cerveza agua aguas pepsi coke coca sprite fanta limonada lemonade coffee juice beer wine soup stew salad guacamole cebolla chile chiles crema combo deluxe menudo mole enchilada enchiladas gordita sope sopes huarache huaraches tostada tostadas pozole birria barbacoa carnitas chorizo tripa tripas lengua cabeza bistec asada pollo carne steak chicken fish pescado camaron camarones shrimp tuna atun salmon salmon lomo ribeye sirloin filete nugget nuggets taco bowl burrito bowl`.split(/\s+/));
let menuFood: Set<string> | null = null;
function menuFoodWords(): Set<string> {
  if (menuFood) return menuFood;
  const words = new Set<string>();
  const take = (value: unknown) => {
    for (const token of fold(String(value || "")).split(/[^a-z]+/)) {
      if (token.length < 3) continue;
      words.add(token);
      if (token.startsWith("al") && token.length >= 7) words.add(token.slice(2));
    }
  };
  try {
    for (const item of frozenPhoneMenu()) {
      take(item?.name);
      take(item?.nameEs);
      for (const alias of item?.aliases || []) take(alias);
      for (const group of item?.modifierGroups || []) {
        take(group?.name);
        for (const option of group?.options || []) take(option?.name);
      }
    }
  } catch { /* the catalog is optional for a bare import */ }
  words.delete("elvis");
  for (const word of NAME_OK) words.delete(word);
  menuFood = words;
  return words;
}
function inflectedOrdinary(word: string): boolean {
  if (word.length >= 9 && word.endsWith("mente") && word.slice(0, -5).length >= 4) return true;
  if (word.endsWith("ly") && word.length >= 6) {
    const stem = word.slice(0, -2);
    if (ADJECTIVE.has(stem) || ADJECTIVE.has(stem.replace(/i$/, "y"))) return true;
  }
  if (word.endsWith("ing") && word.length >= 6) {
    const stem = word.slice(0, -3);
    if (ENGLISH_BASE.has(stem) || ENGLISH_BASE.has(`${stem}e`) || (stem.length >= 4 && /(.)\1$/.test(stem) && ENGLISH_BASE.has(stem.slice(0, -1)))) return true;
  }
  if (word.endsWith("ed") && word.length >= 5) {
    const stem = word.slice(0, -2);
    if (ENGLISH_BASE.has(stem) || ENGLISH_BASE.has(`${stem}e`) || ENGLISH_BASE.has(stem.replace(/i$/, "y"))) return true;
  }
  return false;
}
function grammatical(word: string): boolean {
  if (!word) return true;
  if (NAME_OK.has(word)) return false;
  if (NOT_NAME.has(word) || VERB.has(word) || ORDINARY.has(word) || ENGLISH_VERB.has(word) || ADJECTIVE.has(word) || ADVERB.has(word) || PRONOUN.has(word) || FOOD.has(word) || ROLE.has(word) || inflectedOrdinary(word)) return true;
  if (/^(?:gon|got|wan|lem)(?:na|ta|me)$/.test(word)) return true;
  return false;
}
function isOrdinary(token: string): boolean {
  return grammatical(plainName(token));
}
const SHOP_WORD = new Set("cocina elvis".split(" "));
const ADDRESS_WORD = new Set("jefe jefa patron patrona mija mijo joven compa comadre compadre boss buddy hon babe dude bro mano carnal amor corazon parce hermano hermana senor senora senorita don dona amigo amiga".split(" "));
const EVERYDAY = new Set(`
gallo gallina gallo pastor olive oliva fresa fresas pepper peppers pepino pepinos
flauta flautas atole champurrado brownie brownies ginger jengibre basil albahaca canela coco cocos concha conchas
aguacate aguacates jitomate tomate cebolla ajo cilantro limon lima naranja manzana platano banana mango papaya
sandia melon uva durazno pera pina pina nuez almendra cacahuate elote esquite churro churros cuerno oreja
chipotle jalapeno serrano habanero poblano chile salsa guacamole frijol arroz tortilla pan bolillo telera
crema queso leche cafe te agua refresco soda jugo horchata jamaica tamarindo chocolate vainilla cajeta
pastel galleta helado nieve paleta chicle avena cereal sopa caldo consome mole adobo asada pollo
res puerco cerdo pescado camaron atun salmon huevo tocino jamon salchicha hamburguesa pizza pasta ensalada
fruta postre botana snack chips papas doritos cheetos cookie cake pie donut bagel waffle pancake bacon
sausage butter syrup ketchup mustard mayo vinegar aceite arroz queso frijol tortilla taco burrito quesadilla
gordita sope huarache tostada enchilada chimichanga fajita nachos tamal tamales pozole menudo birria barbacoa
carnitas chorizo longaniza tripa lengua cabeza buche suadero nopal nopales chilaquiles sincronizada gringa
volcan totopo masa harina azucar sal miel mermelada mantequilla requeson yogurt paleta dona pay muffin
cupcake croissant granola sandwich burger hotdog lasagna sushi ramen espresso latte cappuccino matcha
limonada naranjada smoothie malteada milkshake cerveza vino tequila mezcal pulque michelada
zarzamora frambuesa arandano blueberry strawberry raspberry blackberry grape apple orange lemon lime
banana watermelon peach pear cherry cucumber tomato onion garlic avocado lettuce carrot potato corn bean
rice flour sugar salt honey cinnamon clove cumin oregano mint vanilla cocoa cacao butter cheese cream milk
egg bread chicken steak fish shrimp tuna ham pork beef lamb turkey pickle olive pepino cucumber
ventana puerta mesa silla casa carro coche telefono celular llave bolsa caja hammer martillo clavo tornillo
door window table chair house car phone key bag box nail tool herramientas
lunes martes miercoles jueves viernes sabado monday tuesday wednesday thursday friday saturday sunday
luego ahorita orita manana hoy ayer tarde noche pronto temprano rato ratito hora minuto despues antes ahora
entonces mientras paso llego vengo voy tarde temprano poquito picante tostadito doradito
dinero cash money efectivo cambio billete moneda peso dolar penny nickel dime quarter dollar bucks
exacto totalmente totally gotcha gotchya arre andele andale va dale orale okey okie dokie yup yep
yeah nah nope kinda sorta basically literally honestly really whatever anyway alrighty problem worries
bet roger copy affirmative definitely absolutely exactly correct righto sale vale listo cierto verdad
ta bueno perfecto claro correcto
mesero mesera cajero cajera repartidor uber lyft chofer conductor vecino vecina cliente mostrador oficina
office primo prima muchacho muchacha muchachos gente roommates crew folks guy guys compa
`.split(/\s+/).filter(Boolean));
function commonWord(word: string): boolean {
  if (!word) return true;
  if (NAME_OK.has(word)) return false;
  if (SHOP_WORD.has(word) || ADDRESS_WORD.has(word) || EVERYDAY.has(word) || FOOD.has(word) || PAYMENT_WORD.has(word) || FUNCTION_WORD.has(word)) return true;
  return NOT_NAME.has(word) || ORDINARY.has(word) || ADJECTIVE.has(word) || ADVERB.has(word) || PRONOUN.has(word);
}
const CLOSED_TIME = new Set("enero febrero marzo agosto septiembre setiembre octubre noviembre diciembre january february march august september october november december primavera verano otono invierno spring summer autumn fall winter navidad christmas pascua nochebuena thanksgiving halloween easter".split(" "));
/** A reply with clause or phrase structure is not a person's name. A bare name still is. */
function phraseNotName(shape: string): boolean {
  if (/\b(?:dentro|sobre|hacia|desde|durante|mientras)\b/.test(shape)) return true;
  if (/\b(?:here|there)\b/.test(shape) && /\b(?:in|on|at|en)\b/.test(shape)) return true;
  if (/\b(?:you|we|they|i|he|she|le|les)\b/.test(shape) && /\b(?:got|get|have|has|had|do|does|did|habla|es|esta|recoge|pasa|llamo)\b/.test(shape)) return true;
  if (/^(?:his|her|their|our|my)\s+\S/.test(shape)) return true;
  if (/\byou\b/.test(shape)) return true;
  if (/^(?:no\s+)?(?:le\s+)?habla\b/.test(shape)) return true;
  const words = shape.split(/\s+/).filter(Boolean);
  if (words.length === 1 && CLOSED_TIME.has(words[0]) && !isGivenName(words[0])) return true;
  return false;
}
function courtesyPhrase(text: string): boolean {
  const said = fold(text);
  return /^(?:mucho|mucha)\s+(?:gusto|molestia)\b/.test(said)
    || /^(?:buen|buena|buenos|buenas)\s+d[ií]as?\b/.test(said)
    || /^(?:venga|anda)\b/.test(said)
    || /\bhijol/.test(said);
}
/** A name token is a word that is not grammar, food, a number, a verb, or a courtesy word. It does not have to be on a list. */
function nameToken(token: string): boolean {
  if (/^(?:i|you|we|they|he|she|it|that|what|who|let)'(?:ll|d|m|re|ve|s)$/i.test(token)) return false;
  if (/n['’]t$/i.test(token)) return false;
  const word = plainName(token);
  if (NAME_OK.has(word)) return word.length >= 2 && /[aeiouy]/i.test(word);
  if (word.length < 3 || !/[aeiouy]/i.test(word)) return false;
  return !grammatical(word) && !NAME_PARTICLE.test(token) && !NAME_SKIP.test(token);
}
function showToken(token: string): string {
  const clean = String(token || "").replace(/^[^\p{L}]+|[^\p{L}'’-]+$/gu, "");
  if (NAME_PARTICLE.test(clean)) return plainName(clean) === "del" ? "del" : clean.toLowerCase();
  if (/\p{Lu}/u.test(clean)) return clean;
  return clean.charAt(0).toLocaleUpperCase() + clean.slice(1);
}
/** Leading given name plus surnames or particles. Ordinary words stop the span. */
function nameSpan(raw: string): string | null {
  const cleaned = String(raw || "").replace(/\b(?:much[ií]simas\s+gracias|muchas\s+gracias|gracias|bye|adi[oó]s)\b.*$/iu, "");
  const parts = cleaned.replace(/[.?!,¡¿;:]+/g, " ").trim().split(/\s+/).filter(Boolean);
  let index = 0;
  while (index < parts.length && (NAME_SKIP.test(parts[index]) || NAME_PARTICLE.test(parts[index]))) index += 1;
  if (courtesyPhrase(cleaned) || index >= parts.length || !nameToken(parts[index])) return null;
  const kept = [parts[index]];
  index += 1;
  while (index < parts.length) {
    if (plainName(parts[index]) === plainName(kept[kept.length - 1])) {
      index += 1;
      continue;
    }
    if (NAME_PARTICLE.test(parts[index]) || /^(?:and|para|for)$/i.test(parts[index])) {
      const hold: string[] = [];
      while (index < parts.length && (NAME_PARTICLE.test(parts[index]) || /^(?:and|para|for)$/i.test(parts[index]))) {
        if (!/^(?:para|for)$/i.test(parts[index])) hold.push(parts[index]);
        index += 1;
      }
      if (index < parts.length && nameToken(parts[index])) {
        kept.push(...hold, parts[index]);
        index += 1;
        continue;
      }
      break;
    }
    if (nameToken(parts[index])) {
      kept.push(parts[index]);
      index += 1;
      continue;
    }
    break;
  }
  return kept.map(showToken).join(" ");
}
function phraseOk(name: string): boolean {
  if (/^all[aá]\s+en\b/i.test(name)) return false;
  return !!namePhrase(name);
}
function restAfter(raw: string, span: string): string {
  const parts = raw.replace(/[.?!,¡¿]+/g, " ").trim().split(/\s+/).filter(Boolean);
  let index = 0;
  while (index < parts.length && (NAME_SKIP.test(parts[index]) || NAME_PARTICLE.test(parts[index]))) index += 1;
  for (const token of span.split(/\s+/)) {
    while (index < parts.length && /^(?:para|for)$/i.test(parts[index] || "")) index += 1;
    if (plainName(parts[index] || "") !== plainName(token)) return parts.slice(index).join(" ");
    index += 1;
  }
  while (index < parts.length && /^(?:para|for)$/i.test(parts[index] || "")) index += 1;
  return parts.slice(index).join(" ");
}
/** A leading name. After a real cue, whatever follows is the rest of the sentence. A cue word or a phrase fragment is not kept. */
function namePhrase(raw: string, allowOrder = false): string | null {
  let text = String(raw || "").replace(/[?¿!¡.]+$/g, "").trim();
  text = text.replace(/,?\s+y\s+es\b.*$/iu, "");
  text = text.replace(/\b(?:por\s+favor|please|gracias|thanks)\b.*$/iu, "").trim();
  if (!text || courtesyPhrase(text)) return null;
  const span = nameSpan(text);
  if (!span) return null;
  const rest = restAfter(text, span);
  if (!rest || allowOrder) return span;
  return null;
}
function callerTurns(turns: Turn[]): Turn[] {
  return (turns || []).filter((turn) => !turn.speaker || turn.speaker === "caller");
}
function askedForName(turns: Turn[], index: number): boolean {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const turn = turns[cursor];
    if (!turn.speaker || turn.speaker === "caller") break;
    if (turn.speaker === "staff" && /[?¿]/.test(turn.text || "") && /\b(?:nombre|apellido|name)\b/i.test(turn.text || "")) return true;
  }
  return false;
}
function leftover(raw: string, span: string): boolean {
  const parts = raw.replace(/[.?!,¡¿]+/g, " ").trim().split(/\s+/).filter(Boolean);
  let index = 0;
  while (index < parts.length && (NAME_SKIP.test(parts[index]) || NAME_PARTICLE.test(parts[index]))) index += 1;
  for (const token of span.split(/\s+/)) {
    if (plainName(parts[index] || "") !== plainName(token)) return true;
    index += 1;
  }
  return index < parts.length;
}
const DETERMINER = /^(?:el|la|los|las|un|una|unos|unas|the|a|an)\b/i;
function destinationNames(sentence: string): string | null {
  const parts = sentence.split(/\s+y\s+(?=(?:para|for)\b)/iu);
  const names: string[] = [];
  for (const part of parts) {
    const dest = part.match(/\b(?:para|for)\s+(.+)$/iu);
    if (!dest) continue;
    const rest = dest[1].replace(/^\s+/, "");
    if (DETERMINER.test(rest)) continue;
    const span = namePhrase(rest, true);
    if (span) names.push(span);
  }
  return names.length ? names.join(" y ") : null;
}
function nameFromSentence(sentence: string, asked: boolean, later: boolean): { name: string; greeted: boolean } | null {
  if (courtesyPhrase(sentence)) return null;
  const heard = (name: string | null, greeted = false) => name ? { name, greeted } : null;
  const ticket = sentence.match(/\ba nombre de\s+(.+)$/iu);
  if (ticket) return heard(namePhrase(ticket[1], true));
  const self = sentence.match(/\b(?:me llamo|mi nombre es|my name is|this is|it'?s|i am|soy|mi apellido es)\s+(.+)$/iu);
  if (self) return heard(namePhrase(self[1], true));
  const put = sentence.match(/^(?:ponga|ponme|dame)\s+(.+)$/iu);
  if (put) return heard(namePhrase(put[1], false));
  const hello = sentence.match(/^(?:hi|hey|hello|hola|mande|buenas)\s*,?\s+(.+)$/iu);
  if (hello && !/\b(?:this is|it'?s|me llamo|soy)\b/i.test(hello[1])) return heard(namePhrase(hello[1], false), true);
  const people = destinationNames(sentence);
  if (people) return heard(people);
  const questioning = /^[¿¡]/.test(sentence) || /\?\s*$/.test(sentence);
  if (asked || (later && questioning) || /,\s*y\s+es\b/i.test(sentence)) return heard(namePhrase(sentence));
  return null;
}
function spokenName(turns: Turn[]): string | null {
  const all = turns || [];
  let callerSeen = false;
  let explicit: string | null = null;
  let greeted: string | null = null;
  for (let index = 0; index < all.length; index += 1) {
    const turn = all[index];
    if (turn.speaker && turn.speaker !== "caller") continue;
    const said = String(turn.text || "").trim();
    if (!said) continue;
    const asked = askedForName(all, index);
    const later = callerSeen;
    callerSeen = true;
    for (const sentence of said.split(/(?<=[.!?])\s+/)) {
      const found = nameFromSentence(sentence.trim(), asked, later);
      if (!found) continue;
      if (found.greeted) greeted = greeted || found.name;
      else if (!explicit) explicit = found.name;
    }
  }
  return explicit || greeted;
}
/** The live name is only the person the caller greeted, and they later gave a different name. */
function onlyGreeted(turns: Turn[], name: string): boolean {
  const head = plainName(name.split(/\s+/)[0] || "");
  if (!head) return false;
  const headRe = new RegExp(`\\b${head}\\b`, "i");
  let mentions = 0;
  let greetings = 0;
  for (const turn of turns || []) {
    if (turn.speaker && turn.speaker !== "caller") continue;
    const said = String(turn.text || "");
    if (!headRe.test(said)) continue;
    mentions += 1;
    if (new RegExp(`\\b(?:me llamo|mi nombre es|my name is|this is|it'?s|i am|soy|a nombre de|para|for)\\s+${head}\\b`, "i").test(said)) return false;
    const greet = said.match(/^(?:hi|hey|hello|hola|mande|buenas)\s*,?\s+(\S+)/i);
    if (greet && plainName(greet[1]) === head) greetings += 1;
    else return false;
  }
  return mentions > 0 && greetings === mentions;
}
function spokeFoodOrder(turns: Turn[]): boolean {
  const texts = callerTurns(turns).map((turn) => String(turn.text || ""));
  const food = /\b(?:tacos?|quesadillas?|gorditas?|burritos?|tortas?|quesitortas?|sopes?|fajitas?|platillos?|menudos?|moles?|enchiladas?|horchatas?|coctel|c[oó]ctel|camar[oó]n(?:es)?|ceviche|birrias?|nachos?|huaraches?|tamales?|tostadas?|pozoles?|rellenos?|costillas?|bistec|asada|pastor|chorizo|tripas?|buche|pollo|cabeza|lengua|carnitas|barbacoa)\b/iu;
  const order = /\b(?:me\s+pone|ponme|ponga|quiero|quer[ií]a|dame|deme|ordenar|pedido|encarg|apartar|can i get|i'?ll (?:get|take)|get (?:a|an|the|one|two|three|four)|me puede|poner|una orden)\b/iu;
  const availability = (text: string) => /[?¿]/.test(text) && /\b(?:tienen|tiene|tienes|hay|venden|do you have)\b/iu.test(text) && !order.test(text);
  const dish = (text: string) => food.test(text) || fold(text).split(/[^a-z]+/).some((word) => word.length >= 3 && (FOOD.has(word) || menuFoodWords().has(word)));
  const intro = /\b(?:this is|it'?s|me llamo|my name is|i am|soy)\b/iu;
  if (texts.some((text) => intro.test(text) && dish(text))) return true;
  const ordered = texts.filter((text) => food.test(text) && !availability(text));
  if (texts.some((text) => food.test(text)) && texts.some((text) => order.test(text))) return true;
  if (!ordered.length) return false;
  return ordered.some((text) => /\b(?:un|una|unos|unas|dos|tres|cuatro|cinco|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/iu.test(text));
}
const PAYMENT_WORD = new Set("tarjeta tarjetas efectivo credito debito propina propinas transferencia transferencias zelle venmo visa mastercard amex paypal".split(" "));
let menuBlock: Set<string> | null = null;
/** Menu tokens that name a dish. A word that occurs only after "de" (pico de gallo) is not the dish. */
function menuBlockWords(): Set<string> {
  if (menuBlock) return menuBlock;
  const tally = new Map<string, { de: number; other: number; whole: boolean }>();
  const note = (raw: unknown) => {
    const text = fold(String(raw || ""));
    const parts = text.split(/[^a-z]+/).filter(Boolean);
    const content = parts.filter((word) => word.length >= 3);
    parts.forEach((word, index) => {
      if (word.length < 3) return;
      const row = tally.get(word) || { de: 0, other: 0, whole: false };
      if (content.length === 1) row.whole = true;
      if (index > 0 && parts[index - 1] === "de") row.de += 1;
      else row.other += 1;
      tally.set(word, row);
    });
  };
  try {
    for (const item of frozenPhoneMenu()) {
      note(item?.name);
      note(item?.nameEs);
      for (const alias of item?.aliases || []) note(alias);
      for (const group of item?.modifierGroups || []) {
        note(group?.name);
        for (const option of group?.options || []) note(option?.name);
      }
    }
  } catch { /* catalog is optional for a bare import */ }
  menuBlock = new Set([...tally].filter(([, row]) => row.whole || row.other > 0).map(([word]) => word));
  menuAny = new Set(tally.keys());
  return menuBlock;
}
let menuAny: Set<string> | null = null;
/** Every catalog word, including one that only follows "de". A lone answer of one is not a name. */
function menuAnyWords(): Set<string> {
  if (!menuAny) menuBlockWords();
  return menuAny || new Set();
}
/** A staff turn that asks the caller for the order name. "¿Cómo se llama?" about a dish does not. */
function asksForOrderName(text: string): boolean {
  const said = text || "";
  if (/\bc[oó]mo\s+se\s+llama\b/iu.test(said) && !/\b(?:te\s+llamas?|su\s+nombre|tu\s+nombre|your\s+name|usted)\b/iu.test(said)) return false;
  if (/\botra\s+orden\b|\bthe other order\b|\bsiguiente\s+orden\b/iu.test(said)) return false;
  return /(?:^|[¿¡\s])(?:nombre|apellido)\b/iu.test(said)
    || /\b(?:your\s+name|last\s+name|name\s+please|name\s+for(?:\s+(?:the|your))?\s+order|name\s+on\s+the\s+order|under\s+what\s+name|what\s+name)\b/iu.test(said)
    || /(?:^|[\s¿])name\s*\?/iu.test(said)
    || /\bc[oó]mo\s+(?:te\s+llamas?|se\s+llama\s+usted)\b/iu.test(said)
    || /\bqui[eé]n\s+(?:la\s+recoge|eres|es)\b/iu.test(said)
    || /\bcon\s+qui[eé]n\s+hablo\b/iu.test(said)
    || /\bpara\s+qui[eé]n\b/iu.test(said)
    || /\bwho(?:'s|\s+is)\s+(?:it\s+for|picking(?:\s+it)?\s+up)\b/iu.test(said)
    || /\bwhat(?:'s|\s+is)\s+(?:the\s+name|your\s+name)\b/iu.test(said)
    || /\bcan\s+i\s+(?:get|have)\s+(?:a\s+|your\s+)?name\b/iu.test(said)
    || /\bunder\s+\p{L}{2,}\s*\?/iu.test(said)
    || /\bwho(?:'s|\s+is|\s+should)\b[^?]{0,40}\b(?:under|for|name)\b/iu.test(said)
    || /\bwhose\s+name\b/iu.test(said)
    || /\bwhat\s+name\s+should\b/iu.test(said)
    || /\bput\s+(?:this|it)\s+under\b/iu.test(said)
    || /\band you are\b/iu.test(said)
    || /\byou are\s*\?/iu.test(said)
    || /\bwho am i\b/iu.test(said)
    || /\bmaking this for\b/iu.test(said)
    || readBackName(said) !== null
    || /\s/.test(questionedName(said) || "");
}
/** A capitalized name immediately before "¿verdad?". A dish, a payment word, or "sí" is not one. */
function readBackName(staff: string): string | null {
  const match = String(staff || "").match(/\b(\p{Lu}[\p{L}'’.-]{1,}(?:\s+\p{Lu}[\p{L}'’.-]{1,}){0,2})\s*,\s*¿?\s*verdad\b/u);
  return match ? personName(match[1]) : null;
}
/** Staff restates the name and moves on ("Josue. Muy bien"). A question is not a restatement. */
function confirmedReadBack(staff: string): string | null {
  const text = String(staff || "").trim();
  if (!text || /^[¿?]/.test(text)) return null;
  const match = text.match(/^(?:¿\s*)?(?:oh,?\s+)?(\p{Lu}[\p{L}'’.-]{1,}(?:\s+\p{Lu}[\p{L}'’.-]{1,}){0,2})\s*[,.]?\s*(?:muy,?\s+muy\s+bien|muy\s+bien|ok(?:ay)?|correcto|perd[oó]n)\b/iu);
  return match ? personName(match[1]) : null;
}
/** Staff's next turn is only the name: "Juan." */
function statedName(staff: string): string | null {
  const match = String(staff || "").trim().match(/^(\p{Lu}[\p{L}'’.-]{2,}(?:\s+\p{Lu}[\p{L}'’.-]{2,}){0,2})\.?\s*$/u);
  return match ? personName(match[1]) : null;
}
const GREETING_TITLE = new Set("senor senora senorita joven amigo amiga mano don dona jefe jefa patron patrona mija mijo compa boss buddy hon babe dude bro carnal parce".split(" "));
/** "Buenas tardes, Agustín" when the caller never states another name. A title is not that. */
function staffGreetingName(turns: Turn[]): string | null {
  for (const turn of turns) {
    if (turn.speaker && turn.speaker !== "staff") return null;
    const text = String(turn.text || "").trim();
    if (!text) continue;
    const match = text.match(/^(?:[Aa]h,?\s*)?(?:[Hh]ola|[Hh]ey|[Hh]i|[Hh]ello|[Bb]uenas(?:\s+\p{L}+)?)\s*,\s*(\p{Lu}[\p{L}'’.-]{2,})\b/u);
    if (!match) return null;
    const name = personName(match[1]);
    if (!name || GREETING_TITLE.has(plainName(name))) return null;
    return name;
  }
  return null;
}
/** "Under Gideon?" names the person. "¿Nombre?" does not. */
function staffPromptName(staff: string): string | null {
  const match = String(staff || "").match(/\b(?:under|put\s+it\s+under|a\s+nombre\s+de)\s+(\p{L}[\p{L}'’.-]{2,})\b/iu);
  if (!match) return null;
  const name = personName(match[1]);
  return name && !commonWord(plainName(name)) ? name : null;
}
/** Staff asks "Nicky?" after the caller answered. A dish or a bare "sí" is not a name. */
function questionedName(staff: string): string | null {
  const text = String(staff || "");
  const match = text.match(/¿\s*(\p{Lu}[\p{L}'’.-]{2,}(?:\s+\p{Lu}[\p{L}'’.-]{2,}){0,2})\s*\?/u)
    || text.trim().match(/^(\p{Lu}[\p{L}'’.-]{2,}(?:\s+\p{Lu}[\p{L}'’.-]{2,}){0,2})\s*\?$/u);
  if (!match || /^(?:qu[eé]|c[oó]mo|cu[aá]nto|cu[aá]nta|verdad|sale|bien|name|nombre|qui[eé]n|apellido|order|orden)$/iu.test(match[1])) return null;
  return personName(match[1]);
}
function personName(raw: string): string | null {
  const parts = String(raw || "").replace(/\.+$/g, "").split(/\s+/).filter(Boolean);
  if (!parts.length || parts.length > 3) return null;
  for (const part of parts) {
    const word = plainName(part);
    if (!word || word.length < 2 || menuBlockWords().has(word) || PAYMENT_WORD.has(word) || SHOP_WORD.has(word) || commonWord(word) || nonNameReply(part)) return null;
  }
  return parts.join(" ");
}
const NUMBER_WORD = /^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|uno|una|unos|unas|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|veinte|treinta|cuarenta|cincuenta)$/;
function orderShaped(text: string): boolean {
  const words = fold(text).replace(/['’]/g, "").split(/[^a-z]+/).filter(Boolean);
  if (!words.some((word) => NUMBER_WORD.test(word))) return false;
  return words.some((word) => menuBlockWords().has(word) || /^(?:orden|ordenes|order|orders|side|sides)$/.test(word));
}
function doubledLetters(text: string): string[] {
  const letters: string[] = [];
  for (const match of String(text || "").matchAll(/\b(?:two|dos|double|con\s+doble|doble)\s+(\p{L})(?:\s*'?s)?\b/giu)) {
    const letter = plainName(match[1]).slice(0, 1);
    if (letter) letters.push(letter);
  }
  return letters;
}
function applyDoubles(name: string, letters: string[]): string {
  let out = name;
  for (const letter of letters) {
    if ((out.match(new RegExp(letter, "giu")) || []).length !== 1) continue;
    out = out.replace(new RegExp(letter, "iu"), (found) => found + found.toLowerCase());
  }
  return out;
}
/** "J O E L" is a spelling. "I A N Ian" keeps the spoken word instead. */
function letterName(text: string): string | null {
  const tokens = String(text || "").replace(/[.?!,¿¡]+/g, " ").trim().split(/\s+/).filter(Boolean);
  const letters = tokens.filter((token) => plainName(token).length === 1);
  const words = tokens.filter((token) => plainName(token).length > 1);
  if (letters.length < 3 || words.length) return null;
  const name = letters.map((token) => plainName(token)).join("");
  return name.charAt(0).toUpperCase() + name.slice(1);
}
function editDistance(left: string, right: string): number {
  const rows = Array.from({ length: left.length + 1 }, (_, index) => [index]);
  for (let col = 1; col <= right.length; col += 1) rows[0][col] = col;
  for (let row = 1; row <= left.length; row += 1) {
    for (let col = 1; col <= right.length; col += 1) {
      const cost = left[row - 1] === right[col - 1] ? 0 : 1;
      rows[row][col] = Math.min(rows[row - 1][col] + 1, rows[row][col - 1] + 1, rows[row - 1][col - 1] + cost);
    }
  }
  return rows[left.length][right.length];
}
/** An h-only edit is a different clear spelling (Cristian / Christian), not a mishearing. */
function hOnlyEdit(left: string, right: string): boolean {
  return left.replace(/h/g, "") === right.replace(/h/g, "") && left !== right;
}
/** Staff's spelling replaces a short mishearing. A fuller name, or one the caller says again, stays. */
function staffSpelling(caller: string, staff: string, callerRepeated: boolean): string | null {
  if (callerRepeated) return null;
  const left = fold(caller).replace(/[^a-z]/g, "");
  const right = fold(staff).replace(/[^a-z]/g, "");
  if (!left || !right || left === right || hOnlyEdit(left, right) || left.length > right.length || left.length === right.length) return null;
  const distance = editDistance(left, right);
  return distance <= 2 ? staff : null;
}
/** The caller says their own spelling again after staff reads a different one. */
function repeatsOwnName(turns: Turn[], staffIndex: number, own: string): boolean {
  const head = plainName(own.split(/\s+/)[0] || "");
  if (!head) return false;
  const ownRe = new RegExp(`\\b${head}\\b`, "i");
  for (let cursor = staffIndex + 1; cursor < turns.length; cursor += 1) {
    const next = turns[cursor];
    if (next.speaker === "staff" && String(next.text || "").trim()) return false;
    const said = String(next.text || "");
    if ((!next.speaker || next.speaker === "caller") && ownRe.test(said)) return true;
  }
  return false;
}
function affirms(text: string): boolean {
  const said = fold(text).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:si|sip|yes|yeah|yep|yup|ok|okay|okey|correcto|claro|asi es|that's right|thats right|exacto|gotcha|totally|sale|va)\b/.test(said);
}
/** The whole reply is not a name. A real name that is also a word is not on this list. */
function nonNameReply(text: string): boolean {
  const said = fold(text).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  if (!said) return true;
  if (/\b(?:me llamo|my name is|soy)\b/.test(said)) return false;
  if (/^(?:its|this is)\s+(?:okay|ok|fine|correct|the same|a large order|for pickup)$/.test(said)) return true;
  if (/^(?:yes|si)\s+its\s+correct$/.test(said)) return true;
  if (/^alla en\b/.test(said) || /^(?:no\s+)?entiendo$/.test(said) || /^un momento$/.test(said)) return true;
  if (/^la otra\b/.test(said) || /^eso es$/.test(said) || /^yo si$/.test(said) || /^yo otra vez$/.test(said)) return true;
  if (/[?¿]/.test(text) && /^(?:what|who|how|why|where|when|sorry)\b/.test(said)) return true;
  if (/^(?:correct|heavy|spicy|crispy|diga|andale|rapido|aqui|here|manana|all|urgent|me|mio|nuevo aqui)$/.test(said)) return true;
  if (/^(?:cuanto|cuanta|como)\b/.test(said) || /^(?:con|sin|extra)\b/.test(said)) return true;
  if (/^(?:mi|mis|su|sus|tu|my|your)\s+(?:espos[oa]|hij[oa]|mama|papa|senor|senora|vecin[oa]|cliente|repartidor|wife|husband|kid|son|daughter)\b/.test(said)) return true;
  if (/^(?:el|la)\s+(?:senor|senora|fiesta|almuerzo|casa|oficina|office)\b/.test(said)) return true;
  if (/^(?:comer aqui|pickup order|para encargar|seria todo|es todo|todo|eso|thats all|and thats it|this is it|my first time|same as always|ahi voy|al rato|orita llego|bien dorado|extra salsa)$/.test(said)) return true;
  if (/^(?:tambien\s+)?(?:un|una|uno)\b/.test(said)) return true;
  if (/\b(?:minutos?|minutes?)\b/.test(said) || /^las\s+\w+$/.test(said)) return true;
  return /^(?:este|pues|mande|perdon|perdone|aja|sale|orale|ya|sure|wait|hold on|alright|all right|thatll be all|that will be all|thats it|thatll be it|para llevar|para recoger|llevar|recoger|pickup|delivery|to go|togo|ahorita|quince minutos|las tres|twenty minutes|lo de siempre|lo mismo|nada mas|es todo|card|mucho gusto|muchas gracias|buenos dias|buenas tardes|alla en|ahora si|uju|ujum|ok|okay|okey|si|sip|yes|yeah|no|nope|nah|nel|claro|correcto|muy bien|perfecto|esta bien|igual|creo|you serious|yo mas|the same|for pickup|a large order|large order|hello|hi|hey|hola|orden|pedido|casa|atras|hoy|otro|otra|yo|now|carry out)$/.test(said);
}
function showAnswer(token: string): string {
  const clean = token.replace(/^[^\p{L}]+|[^\p{L}'’-]+$/gu, "");
  if (/^(?:y|e|el|de|del|la|las|los|and)$/i.test(clean)) return plainName(clean) === "del" ? "del" : clean.toLowerCase();
  if (/\p{Lu}/u.test(clean)) return clean;
  return clean.charAt(0).toLocaleUpperCase() + clean.slice(1);
}
function answerName(text: string, blocked: Set<string>): string | null {
  const original = String(text || "");
  const explicit = original.match(/\b(?:it'?s|this is|soy|me llamo|my name(?:'s|\s+is)|i am|mi nombre es)\s+(.+)$/iu);
  if (/^(?:hey|hi|hello|hola|buenas)\b/iu.test(original.trim()) && !explicit) return null;
  const source = explicit ? explicit[1] : original;
  const sentences = source.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
  const pieces = sentences.length ? sentences : [source];
  const statesName = (piece: string) => /\b(?:me\s+llamo|(?:mi\s+)?nombre\s+es|my\s+name|this\s+is|it'?s|i(?:'m|\s+am)|soy)\b/iu.test(piece);
  for (const piece of pieces) {
    if (!statesName(piece)) continue;
    const name = oneAnswer(piece, blocked);
    if (name) return name;
  }
  for (const piece of pieces) {
    const name = oneAnswer(piece, blocked);
    if (name) return name;
  }
  return null;
}
function oneAnswer(text: string, blocked: Set<string>, fromCue = false): string | null {
  let raw = String(text || "").trim();
  raw = raw.replace(/^[¿]?\s*perd[oó]n\s*\??\s*/iu, "");
  if (closingReply(raw) || fillerRequest(raw) || (!fromCue && shortQuestion(raw)) || chatter(raw)) return null;
  const shape = fold(raw).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:bien|muy|medio|doble|triple|media)\s+\S/.test(shape)) return null;
  if (/^(?:al\s+rat(?:o|ito)|ahorita|orita|media\s+hora)\b/.test(shape)) return null;
  if (/\b(?:frecuente|habitual|seguido)\b/.test(shape)) return null;
  if (/\bguy\b/.test(shape)) return null;
  if (/^\p{L}{1,2}\s*,/u.test(raw) && fold(raw).split(/[^a-z]+/).some((word) => word.length >= 4 && menuBlockWords().has(word) && !FUNCTION_WORD.has(word) && !grammatical(word))) return null;
  if (/^[¿]?\s*(?:what|who|how|why|where|when|sorry|cu[aá]nto|cu[aá]nta|c[oó]mo)\b/iu.test(raw) && /[?¿]/.test(raw)) return null;
  const cued = raw.match(/^(?:(?:ay|gracias|thanks|thank\s+you|hola|hi|hey)\s+\p{L}+\s*,\s*)?(?:al?\s+nombre\s+de|es\s+para|me llamo|my name(?:'s|\s+is)|it'?s|this is|soy|under|put\s+it\s+under)\s+(.+)$/iu);
  const thanked = raw.match(/^(?:(?:ay|gracias|thanks|thank\s+you)\s+\p{L}+\s*,\s*)(.+)$/iu);
  const buried = raw.match(/\b(?:put\s+it\s+under|a\s+nombre\s+de|make\s+it|just\s+put)\s+(.+)$/iu);
  if (cued) raw = cued[1];
  else if (buried) raw = buried[1];
  else if (thanked) raw = thanked[1];
  const afterCue = fold(raw).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  if (phraseNotName(afterCue)) return null;
  const question = /[?¿]/.test(raw) && !/^[^?¿]{2,}\s*,?\s*[?¿]/.test(raw);
  const wrapped = raw.match(/^[¿]\s*(.+?)\s*\??$/u);
  const askedWord = wrapped && /^(?:cu[aá]nto|cu[aá]nta|c[oó]mo|qu[eé]|what|who|how|why|where|when)\b/iu.test(wrapped[1]);
  const embedded = raw.match(/[¿]\s*(\p{L}[\p{L}'’.-]*)\s*\??\s*$/u);
  const embeddedWord = embedded && /^(?:cu[aá]nto|cu[aá]nta|c[oó]mo|qu[eé]|what|who|how|why|where|when)/iu.test(embedded[1]);
  if (wrapped && !askedWord) raw = wrapped[1];
  else if (embedded && !embeddedWord) raw = embedded[1];
  else raw = raw.replace(/\s*,?\s*[?¿].*$/u, "").trim();
  if (nonNameReply(raw)) return null;
  const asked = fold(raw).split(/[^a-z]+/).filter((word) => word.length >= 2);
  if (question && asked.length > 3) return null;
  raw = raw.replace(/[?¿!¡]+/g, " ");
  raw = raw.replace(/,?\s+y\s+es\b.*$/iu, "");
  raw = raw.replace(/,?\s*\b(?:por\s+favor|please|much[ií]simas\s+gracias|muchas\s+gracias|gracias|thanks|thank\s+you)\b.*$/iu, "").trim();
  raw = raw.replace(/\b(?:con\s+)?doble\s+\p{L}\b/giu, " ");
  raw = raw.replace(/\b(?:two|dos|double)\s+\p{L}\s*'?s?\b/giu, " ");
  raw = raw.replace(/\bcon\s+hache\b/giu, " ");
  let prev = "";
  while (raw && raw !== prev) {
    prev = raw;
    raw = raw.replace(/^(?:(?:ah|eh|oh|um|uh|mm+|uj[uú]|aj[aá]|ora|of|the|s[ií]|yes|yeah|no|nope|nah|ok|okay|and)(?!\p{L})[\s,]*)+/iu, "");
    raw = raw.replace(/^(?:esa|ese|eso|esta|este|esto)\s+/iu, "");
    raw = raw.replace(/^(?:[aoy])\s+/iu, "");
    raw = raw.replace(/^en\s+/iu, "");
    raw = raw.replace(/^(?:t[uú]|yo)\s+digo\s+/iu, "");
    raw = raw.replace(/^(?:ponle|p[oó]nle|ponlo|p[oó]nlo|under|put\s+it\s+under|a\s+nombre\s+de)\s+/iu, "");
    raw = raw.replace(/^(?:ponga|ponme|dame|ponlo|p[oó]nlo)\s+(?:a\s+)?(?:el\s+)?nombre\s+de\s+/iu, "");
    raw = raw.replace(/^(?:(?:a|el|la)\s+)?nombre\b\s*,?\s*(?:de\b\s*,?\s*)?/iu, "");
    raw = raw.replace(/^(?:hola|hi|hey|hello|mande|buenas|thanks|ay)\s*,?\s+/iu, "");
    raw = raw.replace(/^(?:me llamo|mi nombre es|my name(?:'s|\s+is)|this is|it'?s|i am|soy|mi apellido es)\s+/iu, "");
    raw = raw.replace(/^(?:se[nñ]or|se[nñ]ora|don|do[nñ]a)\s+/iu, "");
    raw = raw.replace(/^(?:es|ser[ií]a|pero)\s+/iu, "");
    raw = raw.replace(/^(?:that(?:'ll|'d|'s|ll|d|s)?(?:\s+be)?|that\s+is)\s+/iu, "");
    raw = raw.replace(/^(?:(?:es\s+)?(?:para|for|d[eé])(?!\p{L})\s*,?\s*)+/iu, "");
    raw = raw.replace(/^(?:el|la)\s+/iu, "");
    raw = raw.replace(/\s+(?:y|and)\s+(?:para|for|de|a\s+nombre\s+de)\s+/giu, " y ");
    raw = raw.trim();
  }
  raw = raw.replace(/\bsoy\s+/giu, " ").replace(/\s+/g, " ").trim();
  raw = raw.replace(/\s*,?\s*¿.*$/u, "").trim();
  raw = raw.replace(/\s*,?\s+\b(?:cu[aá]nto|cu[aá]nta|c[oó]mo|what|how\s+much)\b.*$/iu, "").trim();
  raw = raw.replace(/\s+ya$/iu, "").trim();
  raw = raw.replace(/\s+\b(?:est[aá]\s+muy\s+bien|muy\s+bien|est[aá]\s+bien|okey|okay|gracias|thanks|yup|yep|por\s+favor)\b.*$/iu, "").trim();
  raw = raw.replace(/\s+\b(?:calle|avenida|street|avenue|drive|road)\b.*$/iu, "").trim();
  raw = raw.replace(/\b(?:c[oó]rtale|c[oó]rtalo|c[oó]rtela)\b/giu, " ").replace(/\s+/g, " ").trim();
  raw = raw.replace(/^(?:it'?s|its|name(?:'s|\s+is)|that(?:'d|\s+would|\s+will)\s+be)\s+/iu, "").trim();
  raw = raw.replace(/\s+\b(?:mi|su|mis|sus|my|his|her)\b.*$/iu, "").trim();
  raw = raw.replace(/\s+\blo\s+(?:recoge|pasa|va)\b.*$/iu, "").trim();
  if (!raw || nonNameReply(raw) || orderShaped(raw) || /\b(?:quiero|quisiera|servicio|domicilio|abra)\b/iu.test(raw)) return null;
  if (/^con\s+/iu.test(raw)) {
    const next = plainName(raw.replace(/^con\s+/iu, "").split(/\s+/)[0] || "");
    if (menuBlockWords().has(next) || PAYMENT_WORD.has(next)) return null;
  }
  const kept = [];
  for (const token of raw.split(/\s+/).filter(Boolean)) {
    const word = plainName(token);
    if (!word || (word.length < 2 && !/^(?:y|e)$/.test(word))) continue;
    if (PAYMENT_WORD.has(word)) continue;
    if (kept.length && plainName(kept[kept.length - 1]) === word) continue;
    kept.push(token);
  }
  const content = kept.filter((token) => !/^(?:y|e|el|de|del|la|las|los|and|es|pero|si|que|it)$/i.test(plainName(token)));
  if (!content.length || kept.length > 4) return null;
  if (content.length === 1 && plainName(content[0]).length <= 2 && menuBlockWords().has([...fold(text).split(/[^a-z]+/)].find((word) => menuBlockWords().has(word)) || "")) return null;
  if (content.some((token) => /[a-z]{2}(?:ar|er|ir)(?:me|te|se|le|lo|la|nos|los|las)$/i.test(plainName(token)))) return null;
  if (question && content.length === 1 && plainName(content[0]).length > 4 && /[aei]r$/i.test(plainName(content[0]))) return null;
  if (content.every((token) => NUMBER_WORD.test(plainName(token)))) return null;
  if (content.every((token) => nonNameReply(token))) return null;
  const particle = /^(?:y|e|de|del|la|las|los|and)$/i;
  const prep = /^(?:for|para|al)$/i;
  const closed = (word: string) => FUNCTION_WORD.has(word) || PRONOUN.has(word) || NUMBER_WORD.test(word)
    || NOT_NAME.has(word) || ORDINARY.has(word) || ADJECTIVE.has(word) || ADVERB.has(word) || VERB.has(word)
    || EVERYDAY.has(word) || FOOD.has(word) || menuBlockWords().has(word);
  const surname = (word: string) => word.length >= 3 && !closed(word) && (SURNAMES.has(word) || !isGivenName(word));
  let index = 0;
  while (index < kept.length && !isGivenName(plainName(kept[index]))) index += 1;
  const shown: string[] = [];
  while (index < kept.length) {
    const word = plainName(kept[index]);
    if (shown.length && prep.test(word)) break;
    if (isGivenName(word)) {
      shown.push(kept[index]);
      index += 1;
      continue;
    }
    if (shown.length && particle.test(word)) {
      let look = index + 1;
      while (look < kept.length && particle.test(plainName(kept[look]))) look += 1;
      if (look < kept.length && isGivenName(plainName(kept[look]))) {
        while (index <= look) {
          shown.push(kept[index]);
          index += 1;
        }
        continue;
      }
      break;
    }
    if (shown.length && surname(word)) {
      shown.push(kept[index]);
      index += 1;
      continue;
    }
    break;
  }
  if (!shown.length) {
    const only = content.length === 1 ? plainName(content[0]) : "";
    if (doubledLetters(text).length && only) return showAnswer(content[0]);
    if (only && (VERB.has(only) || ENGLISH_VERB.has(only)) && !commonWord(only) && !menuBlockWords().has(only)) return showAnswer(content[0]);
    return null;
  }
  while (shown.length && particle.test(plainName(shown[shown.length - 1]))) shown.pop();
  while (shown.length && particle.test(plainName(shown[0]))) shown.shift();
  const named = shown.filter((token) => !particle.test(plainName(token)));
  if (!named.length) return null;
  if (named.every((token) => blocked.has(plainName(token)) || menuBlockWords().has(plainName(token)) || commonWord(plainName(token)))) return null;
  if (/^(?:sin|con)\s+/iu.test(String(text || ""))) return null;
  return shown.map(showAnswer).join(" ").replace(/\s+/g, " ").trim();
}
/**
 * The order name is the caller's answer when staff asks for the name for the order.
 * No greeting, readback, para-phrase, or order text supplies it. Unclear answers stay blank.
 */
function orderedDishWords(turns: Turn[], skip: number[]): Set<string> {
  const menu = menuBlockWords();
  const words = new Set<string>();
  const glue = new Set("de del las los para con sin por uno una unos unas and the for with".split(" "));
  const skipAt = new Set(skip);
  turns.forEach((turn, index) => {
    if (skipAt.has(index) || (turn.speaker && turn.speaker !== "caller")) return;
    let text = String(turn.text || "");
    text = text.replace(/\b(?:me llamo|mi nombre es|my name is|this is|it'?s|i am|soy)\s+\p{L}+(?:\s+\p{L}+){0,3}/giu, " ");
    text = text.replace(/\b(?:a\s+nombre\s+de|nombre\s+de|para|for)\s+\p{L}+(?:\s+\p{L}+){0,2}/giu, " ");
    const parts = text.split(/[^\p{L}]+/u).map(plainName).filter(Boolean);
    if (!parts.some((word) => menu.has(word) || /^(?:quiero|quisiera|dame|ponme|pido)$/.test(word))) return;
    const lead = new Set("un una uno unos unas dos tres cuatro cinco six one two three four five quiero quisiera dame ponme pido".split(" "));
    parts.forEach((word, index) => {
      if (word.length < 3 || glue.has(word)) return;
      if (menu.has(word) || PAYMENT_WORD.has(word) || lead.has(parts[index - 1] || "")) words.add(word);
      if ((parts[index - 1] === "de" || parts[index - 1] === "con") && (menu.has(word) || word.length >= 5)) words.add(word);
    });
  });
  return words;
}
function callerAfter(turns: Turn[], staffIndex: number): string {
  for (let cursor = staffIndex + 1; cursor < turns.length; cursor += 1) {
    const next = turns[cursor];
    if (next.speaker === "staff" && String(next.text || "").trim()) return "";
    const said = String(next.text || "").trim();
    if ((!next.speaker || next.speaker === "caller") && said) return said;
  }
  return "";
}
/** The caller says no to the spelling staff just read back. */
function callerRejects(turns: Turn[], staffIndex: number, confirmed: string): boolean {
  const head = plainName(confirmed.split(/\s+/)[0] || "");
  for (let cursor = staffIndex + 1; cursor < turns.length; cursor += 1) {
    const next = turns[cursor];
    if (next.speaker === "staff" && String(next.text || "").trim()) return false;
    const said = String(next.text || "").trim();
    if ((!next.speaker || next.speaker === "caller") && said) return /^\s*no\b/iu.test(said) && !new RegExp(`\\b${head}\\b`, "i").test(said);
  }
  return false;
}
/** "de de geal" is a stuttered attempt. "You serious?" is not. */
function stutterAttempt(text: string): boolean {
  const said = fold(text).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  return /\bde\s+de\b/.test(said) || /^(?:de\s+){1,4}[a-z]{3,}$/.test(said);
}
/** "No, that'd be all" and "that would be everything" close the order. */
function closingReply(text: string): boolean {
  const said = fold(text).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  const core = said.replace(/^(?:(?:no|ah|oh|ok|okay|and|y|si|yeah|yes|bueno)\s+)+/, "").trim();
  return /^that(?:d|ll|s)?(?:\s+(?:would|will))?(?:\s+be)?\s+(?:all|it|everything|the end)$/.test(core)
    || /^(?:thats|thatd|thatll)\s+(?:all|it|be all|be it|everything)$/.test(core);
}
const FUNCTION_WORD = new Set("el la los las un una the an yo tu usted me mi mis su sus it we our ese esa eso esto este esta that this que y and or pero de del para por con sin en for with to si yes yeah no ok okay ya bien muy right yep como cuanto cuanta what who how why where when mande pardon perdon dice es son sabe sabes know knows asi ahi nomas pos mero kinda okey dokey good nah were think thats its ll re under".split(" "));
/** Words left after grammar are a person's name: "¿Xiomara?" is, "¿qué dice?" is not. "Ed." still is. */
function nameTokens(text: string): string[] {
  const question = /[?¿]/.test(text);
  const blocked = new Set(FUNCTION_WORD);
  if (!question) for (const word of ["what", "who", "how", "why", "where", "when"]) blocked.delete(word);
  return fold(text).split(/[^a-z]+/).filter((word) => word.length >= 2 && !blocked.has(word));
}
function looksLikeName(text: string): boolean {
  const names = nameTokens(text).filter((word) => word.length >= 3);
  return names.length > 0 && names.length <= 3 && names.every((word) => /[aeiouy]/.test(word));
}
/** A one- or two-word question that is not a name. */
function shortQuestion(text: string): boolean {
  if (!/[?¿]/.test(text) || looksLikeName(text)) return false;
  if (/\b(?:a\s+nombre\s+de|me llamo|my name|it'?s|this is|soy\s+(?!el\b|la\b))\b/iu.test(text)) return false;
  const words = fold(text).split(/[^a-z]+/).filter((word) => word.length >= 2 && !/^(?:ah|oh|eh|um|ok|si|no)$/.test(word));
  return words.length > 0 && words.length <= 2;
}
/** Backchannels, "that same one", and "you know" are not names. */
function chatter(text: string): boolean {
  const said = fold(text).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:ese|esa|esto|esta|that)\s+(?:mismo|misma|same|one)$/.test(said)) return true;
  if (/^(?:mhm|mm+|uh+|hum+|aja|uju|uh+\s+huh)(?:\s+(?:yes|si|yeah|ok))?$/.test(said)) return true;
  if (/^(?:tu|you)\s+(?:sabes|know)$/.test(said)) return true;
  if (/^what\s*cha$/.test(said) || /^whatcha$/.test(said)) return true;
  if (/^(?:mande|pardon)(?:\s+(?:usted|me))?$/.test(said)) return true;
  if (/^(?:go\s+ahead|dale|adelante)$/.test(said)) return true;
  if (/^(?:is\s+that|esta)\s+(?:okay|bien)$/.test(said)) return true;
  if (/^(?:i\s+think\s+)?that(?:s|d|ll)?(?:\s+be)?\s+(?:it|all)$/.test(said)) return true;
  if (/^(?:that|thats|thatd|thatll)$/.test(said)) return true;
  if (/^(?:al\s+rato|ahorita|orita|en\s+un\s+rato)\b/.test(said)) return true;
  if (/^soy\s+(?:el|la)\s+(?:mismo|misma|que)\b/.test(said)) return true;
  if (/^(?:the|el|la)\s+(?:guy|one|man|woman|tipo|senor|senora|mismo|misma)\b/.test(said)) return true;
  if (/^(?:my|mis|our|nuestros)\s+\p{L}*s$/.test(said)) return true;
  if (/^(?:the|my|our)\b/.test(said)) return true;
  if (!nameTokens(said).length) return true;
  return false;
}
/** "Ah, bueno, ¿me puede agregar…?" is a request, not the name Bueno. "Bueno." alone still is. */
function fillerRequest(text: string): boolean {
  const said = fold(text).replace(/['’]/g, "").replace(/[.?!,¿¡]+/g, " ").replace(/\s+/g, " ").trim();
  if (!/^(?:ah|oh|ok|okay|bueno|pues|este)\b/.test(said)) return false;
  return /\b(?:puede|puedo|agregar|anadir|poner|quiero|dame)\b/.test(said);
}
/** Staff says "Cris, perdón" after a garbled answer. A later repeat of the caller's own word keeps it. */
function pardonName(turns: Turn[], from: number, own: string): string | null {
  for (let index = from; index < turns.length; index += 1) {
    const turn = turns[index];
    if (turn.speaker !== "staff" || !/\bperd[oó]n\b/iu.test(turn.text || "")) continue;
    const match = String(turn.text || "").match(/(\p{Lu}[\p{L}'’.-]{2,})\s*,?\s*perd/u);
    if (!match || repeatsOwnName(turns, index, own)) return null;
    const left = plainName(own);
    const right = plainName(match[1]);
    if (left && right && left !== right && editDistance(left, right) <= 1) return match[1];
  }
  return null;
}
/** Names the caller attaches to an order with "para" or "a nombre de", not with "soy". */
function labeledPeople(turns: Turn[]): Set<string> {
  const people = new Set<string>();
  for (const turn of turns) {
    if (turn.speaker && turn.speaker !== "caller") continue;
    const text = String(turn.text || "");
    if (/\b(?:soy|me llamo|my name|it'?s|this is|i(?:'m|\s+am))\b/iu.test(text)) continue;
    const match = text.match(/\b(?:es\s+para|a\s+nombre\s+de|para|for)\s+((?:el\s+|la\s+)?\p{L}+(?:\s+\p{L}+){0,2})/iu);
    if (!match) continue;
    const name = oneAnswer(match[1], new Set());
    const head = plainName((name || "").split(/\s+/)[0] || "");
    if (head.length >= 3) people.add(head);
  }
  return people;
}
/** A later "¿Bruno?" that the caller accepts or refuses, after a different garbled reply. */
function laterQuestionName(turns: Turn[], from: number, own: string): string | null {
  for (let index = from; index < turns.length; index += 1) {
    if (turns[index].speaker !== "staff") continue;
    const asked = questionedName(turns[index].text || "");
    if (!asked || editDistance(plainName(own), plainName(asked)) <= 2) continue;
    const reply = callerAfter(turns, index);
    if (affirms(reply)) return asked;
    if (/^\s*no\b/iu.test(reply)) return "";
  }
  return null;
}
/** A name the caller gives with an explicit cue. The words after the cue are checked like an answer. */
function volunteeredName(text: string, blocked: Set<string>): string | null {
  const said = String(text || "").trim();
  if (!said || nonNameReply(said)) return null;
  if (/^(?:hey|hi|hello|hola|buenas)\b/iu.test(said) && !/\b(?:it'?s|this is|soy|me llamo|my name(?:'s|\s+is)|a\s+nombre\s+de|put\s+it\s+under|under|es\s+para|para)\b/iu.test(said)) return null;
  const cues: Array<[RegExp, boolean]> = [
    [/\bme\s+llamo\s+(.+)$/iu, true],
    [/\bmy\s+name(?:'s|\s+is)\s+(.+)$/iu, true],
    [/\b(?:mi\s+)?nombre\s+es\s+(.+)$/iu, true],
    [/\bthis\s+is\s+(.+)$/iu, true],
    [/\bi(?:'m|\s+am)\s+(.+)$/iu, true],
    [/\bit'?s\s+(.+)$/iu, true],
    [/\bsoy\s+(.+)$/iu, true],
    [/\bhabla\s+(?!su\b|la\b|el\b|le\b)(.+)$/iu, true],
    [/\bal?\s+nombre\s+de\s+(.+)$/iu, false],
    [/\bput\s+it\s+under\s+(.+)$/iu, false],
    [/\bmake\s+it\s+(.+)$/iu, false],
    [/\bjust\s+put\s+(.+)$/iu, false],
    [/\bunder\s+(.+)$/iu, false],
    [/\bfor\s+(?!pickup\b|the\b|a\b|an\b|now\b|carry\b)(.+)$/iu, false],
    [/\bpara\s+(.+)$/iu, false],
  ];
  for (const [cue, selfCue] of cues) {
    const match = said.match(cue);
    if (!match) continue;
    let rest = match[1].split(/(?<=[.!?])\s+/)[0] || match[1];
    rest = rest.split(/\s+\bwith\b/iu)[0];
    rest = rest.split(/\s*,?\s+(?:y\s+)?(?:quiero|quisiera|dame|ponme|pido|can\s+i\b|i(?:'ll|\s+will)|\d+|two|three|four|five|six|seven|eight|nine|ten|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|un|una|uno)\b/iu)[0];
    const comma = rest.match(/^(.*?),+\s*(.*)$/);
    if (comma && !/^(?:y|and)\s+(?:(?:para|de|for|a\s+nombre\s+de)\s+)?(?!(?:la|el|los|las|un|una|es|the|a|an)\b)\p{L}/iu.test(comma[2])) rest = comma[1];
    if (/^(?:que|that|which|el\s+de|la\s+de|los\s+de|las\s+de|el\s+que|la\s+que|lo\s+que|mi|mis|su|sus|tu|my)\b/iu.test(rest)) continue;
    if (/^(?:el|la|un|una|los|las)\s+/iu.test(rest)) continue;
    if (/^(?:the)\s+\p{L}+$/iu.test(rest)) continue;
    if (/\b(?:gonna|going\s+to|va\s+a)\b/iu.test(rest) && /\b(?:pickup|delivery|llevar|recoger)\b/iu.test(rest)) continue;
    if (/\baqu[ií]\s+cerca\b/iu.test(rest) || /\bmy\s+first\s+time\b/iu.test(rest)) continue;
    const name = oneAnswer(rest, blocked, true);
    if (selfCue) return name && plainName(name) !== "encargar" ? name : null;
    if (name && plainName(name) === "encargar") continue;
    if (name) return name;
  }
  return null;
}
/**
 * The order name is the caller's answer when staff asks, or a name the caller volunteers with an explicit cue.
 * An answer to the question wins over a name volunteered earlier. An accepted read-back keeps that spelling.
 */
function nameForOrder(turns: Turn[]): string | null {
  const all = turns || [];
  const callerBlob = all.filter((turn) => !turn.speaker || turn.speaker === "caller").map((turn) => String(turn.text || "")).join(" ");
  const severalOrders = labeledPeople(all).size > 1 && /\b(?:siguiente|otra)\s+orden\b|\b(?:other|next|second)\s+order\b/iu.test(callerBlob);
  const answerAt = new Set<number>();
  let found: string | null = null;
  let affirmed = false;
  let answeredAt = -1;
  for (let index = 0; index < all.length; index += 1) {
    const turn = all[index];
    if (turn.speaker !== "staff" || !asksForOrderName(turn.text || "")) continue;
    if (severalOrders && /\bpara\s+qui[eé]n\b/iu.test(turn.text || "")) continue;
    const surnameAsk = /\b(?:apellido|last\s+name)\b/i.test(turn.text || "");
    const read = readBackName(turn.text || "");
    const answers: number[] = [];
    let cursor = index + 1;
    let skippedStaff = false;
    let aside = "";
    for (; cursor < all.length && answers.length < 3; cursor += 1) {
      const next = all[cursor];
      if (next.speaker === "staff" && String(next.text || "").trim()) {
        const heardName = answers.some((at) => answerName(all[at].text || "", new Set()));
        if (!heardName && !skippedStaff && !asksForOrderName(next.text || "") && !questionedName(next.text || "") && !statedName(next.text || "") && !confirmedReadBack(next.text || "")) {
          aside = String(next.text || "");
          skippedStaff = true;
          continue;
        }
        break;
      }
      if ((!next.speaker || next.speaker === "caller") && String(next.text || "").trim()) answers.push(cursor);
    }
    if (!answers.length) continue;
    for (const at of answers) answerAt.add(at);
    const callerText = answers.map((at) => all[at].text || "").join(" ");
    const spelled = doubledLetters(callerText);
    if (read && affirms(callerText) && !spelled.length) {
      found = read;
      affirmed = true;
      answeredAt = answers[answers.length - 1];
      continue;
    }
    const blocked = new Set<string>([...orderedDishWords(all, answers), ...PAYMENT_WORD]);
    let name: string | null = null;
    let attempt: string | null = null;
    let spelledLetters = false;
    for (const at of answers) {
      const said = all[at].text || "";
      if (shortQuestion(said)) {
        const token = said.match(/(\p{L}[\p{L}'’.-]+(?:\s+\p{L}[\p{L}'’.-]+)?)\s*\??\s*$/u);
        let guessed = token?.[1] || "";
        const parts = guessed.split(/\s+/);
        if (parts.length === 2 && /^(?:de|del|el|la)$/i.test(parts[0])) guessed = parts[1];
        const head = plainName(guessed);
        if (guessed && head.length >= 3 && !chatter(guessed) && !/^(?:que|como|cuanto|cuanta|what|who|how|why|mande|pardon)$/.test(head)) attempt = guessed;
        continue;
      }
      const letters = letterName(said);
      const spelling = !!letters && !doubledLetters(said).length;
      const piece = spelling ? letters : answerName(said, blocked);
      if (!piece) {
        const garble = said.match(/(\p{L}{3,5})\s*\?\s*$/u);
        const tokens = String(said).match(/\p{L}[\p{L}'’-]{2,}/gu) || [];
        const one = tokens.filter((token) => {
          const word = plainName(token);
          return word.length >= 3 && !FUNCTION_WORD.has(word) && !NUMBER_WORD.test(word) && !/^(?:eh|mm|um|uh|ah|oh)$/.test(word);
        });
        if (garble) attempt = garble[1];
        else if (one.length === 1 && !isGivenName(plainName(one[0]))) attempt = one[0];
        continue;
      }
      const next = applyDoubles(piece, doubledLetters(said));
      if (!name || spelling || /^\s*no\b/iu.test(said)) {
        name = next;
        spelledLetters = spelling;
      }
    }
    if (name) name = applyDoubles(name, spelled);
    const asideName = aside.replace(/[.?!¿¡,]+/g, " ").trim().split(/\s+/).filter(Boolean);
    const asideHead = asideName.length >= 1 && asideName.length <= 2 && /^\p{Lu}/u.test(asideName[0]) && (asideName.length === 1 || FUNCTION_WORD.has(plainName(asideName[1]))) ? personName(asideName[0]) : null;
    if (name && asideHead && plainName(name) !== plainName(asideHead) && !name.toLowerCase().startsWith(asideHead.toLowerCase())) name = `${asideHead} ${name}`;
    const staffAfter = cursor < all.length && all[cursor].speaker === "staff" ? String(all[cursor].text || "") : "";
    const confirmed = confirmedReadBack(staffAfter);
    const repeated = confirmed && name ? repeatsOwnName(all, cursor, name) : false;
    const clearSaid = !/[?¿-]/.test(callerText) && !stutterAttempt(callerText);
    const smallFix = !!name && !!confirmed && plainName(name).length >= 4 && !plainName(confirmed).includes(plainName(name)) && editDistance(plainName(name), plainName(confirmed)) <= 2;
    const corrected = confirmed && name && !spelled.length && !spelledLetters && !callerRejects(all, cursor, confirmed) && (!clearSaid || smallFix) ? staffSpelling(name, confirmed, repeated) : null;
    const attemptHead = plainName((attempt || "").split(/\s+/)[0] || "");
    if (!name && attemptHead && new RegExp(`\\b${attemptHead}\\b`).test(fold(staffAfter))) name = oneAnswer(attempt, blocked);
    if (corrected) name = corrected;
    else if (name && confirmed && stutterAttempt(callerText) && plainName(name).charAt(0) === plainName(confirmed).charAt(0)) name = confirmed;
    if (!name && attempt) {
      const repaired = pardonName(all, cursor, attempt);
      if (repaired) name = repaired;
    }
    const heard = statedName(staffAfter) || confirmed;
    const heardHead = plainName((heard || "").split(/\s+/)[0] || "");
    if (!name && attempt && !/[?¿]/.test(callerText) && attempt.split(/\s+/).length === 1 && heard && isGivenName(heardHead)) {
      const left = plainName(attempt);
      if (stutterAttempt(callerText) && left.charAt(0) === heardHead.charAt(0)) name = heard;
      else if (!isGivenName(left) && left.length > heardHead.length && editDistance(left, heardHead) <= 2) name = attempt.replace(/[.!]+$/u, "");
      else if (!isGivenName(left) && editDistance(left, heardHead) <= 2 && left.length >= 4) name = heard;
      else if (!isGivenName(left) && (heard || "").split(/\s+/).length === 1) name = heard;
    }
    const shaky = /\p{L}{1,8}(?:-\p{L}{1,8}){1,}/u.test(callerText) || stutterAttempt(callerText);
    if (name && !spelledLetters && heard && shaky && (/-/u.test(callerText) || plainName(name).replace(/-/g, "") !== plainName(heard)) && !hOnlyEdit(plainName(name).replace(/-/g, ""), plainName(heard)) && !repeatsOwnName(all, cursor, name)) name = heard;
    const prompted = staffPromptName(turn.text || "");
    if (prompted && !/^\s*no\b/iu.test(callerText) && (!name || commonWord(plainName(name)) || phraseNotName(fold(callerText)))) name = prompted;
    const askedBack = questionedName(staffAfter);
    const afterReply = callerAfter(all, cursor);
    const garbled = /[?¿]/.test(callerText) && !!name && editDistance(plainName(name), plainName(askedBack || name)) > 2;
    const closeEcho = !!name && !!askedBack && /[?¿]/.test(callerText) && !hOnlyEdit(plainName(name), plainName(askedBack)) && plainName(name) !== plainName(askedBack) && editDistance(plainName(name), plainName(askedBack)) <= 2;
    if (askedBack && affirms(afterReply) && (!name || closeEcho)) name = askedBack;
    const askedHere = questionedName(turn.text || "");
    if (!name && askedHere && affirms(callerText)) name = askedHere;
    else if (garbled && affirms(afterReply)) name = askedBack;
    else if (garbled && /^\s*no\b/iu.test(afterReply)) name = null;
    const pardoned = name && /[?¿]/.test(callerText) ? pardonName(all, cursor, name) : null;
    if (pardoned) name = pardoned;
    if (name && /[?¿]/.test(callerText)) {
      const later = laterQuestionName(all, cursor, name);
      if (later === "") name = null;
      else if (later) name = later;
    }
    if (!name) continue;
    if (surnameAsk && found && !affirmed) {
      const first = found.split(/\s+/)[0];
      if (plainName(name) !== plainName(first) && !name.toLowerCase().startsWith(first.toLowerCase())) found = `${found} ${name}`.replace(/\s+/g, " ").trim();
      continue;
    }
    if (affirmed && !/\b(?:soy|me llamo|my name is|it'?s|this is|i am)\b/i.test(callerText)) continue;
    found = name;
    affirmed = false;
    answeredAt = answers[answers.length - 1];
  }
  const blocked = new Set<string>([...orderedDishWords(all, [...answerAt]), ...PAYMENT_WORD]);
  let ownName = false;
  all.forEach((turn, index) => {
    if (answeredAt >= 0 || answerAt.has(index) || (turn.speaker && turn.speaker !== "caller")) return;
    const said = turn.text || "";
    const orderLabel = /\b(?:a\s+nombre\s+de|es\s+para|para|for)\b/iu.test(said) && !/\b(?:soy|me llamo|my name|it'?s|this is|i am)\b/iu.test(said);
    if ((ownName || severalOrders) && orderLabel) return;
    const name = volunteeredName(said, blocked);
    if (!name) return;
    found = name;
    if (/\b(?:soy|me llamo|my name|it'?s|this is|i(?:'m|\s+am)|habla)\b/iu.test(said) && !/\bsoy\s+(?:el|la|su)\b/iu.test(said) && !/\bhabla\s+(?:su|la|el|le)\b/iu.test(said)) ownName = true;
  });
  const greeting = staffGreetingName(all);
  let denyGreeting = false;
  let namedInstead: string | null = null;
  for (const turn of all) {
    if (turn.speaker && turn.speaker !== "caller") continue;
    const text = String(turn.text || "");
    const said = fold(text);
    if (/\bhabla\s+su\b/.test(said) || /\ble\s+habla\b/.test(said) || /\bhabla\s+(?:la|el)\b/.test(said) || /\bno\s+est[aá]\b/.test(said) || /\bn[uú]mero\s+equivocado\b/.test(said) || /\bwrong\s+number\b/.test(said) || /\bes\s+su\b/.test(said) || /\bmy\s+(?:husband|wife)\b/.test(said)) denyGreeting = true;
    if (greeting && new RegExp(`\\bno\\s+soy\\s+${plainName(greeting)}\\b`).test(said)) denyGreeting = true;
    if (/\bsoy\s+(?:su|el|la|tu)\b/.test(said)) denyGreeting = true;
    const repair = text.match(/\bno\s+soy\s+\p{L}[\p{L}'’.-]*,?\s+soy\s+(\p{L}[\p{L}'’.-]{2,})/iu);
    const plainSoy = /\bno\s+soy\b/iu.test(text) ? null : text.match(/\bsoy\s+(?!el\b|la\b|su\b|tu\b|un\b|una\b)(\p{L}[\p{L}'’.-]{2,})/iu);
    const habla = text.match(/\bhabla\s+(?!su\b|la\b|el\b|le\b)(\p{L}[\p{L}'’.-]{2,})/iu);
    const iam = text.match(/\bi(?:'m|\s+am)\s+(\p{L}[\p{L}'’.-]{2,})/iu);
    const instead = repair || plainSoy || habla || iam;
    if (instead) {
      const candidate = oneAnswer(instead[1], new Set(), true);
      if (candidate && !commonWord(plainName(candidate.split(/\s+/)[0] || ""))) namedInstead = candidate;
    }
  }
  if (namedInstead && (denyGreeting || !found || (greeting && plainName(found.split(/\s+/)[0] || "") === plainName(greeting)))) return namedInstead;
  if (denyGreeting && (!found || (greeting && plainName(found.split(/\s+/)[0] || "") === plainName(greeting)))) return null;
  if (greeting && !denyGreeting && !ownName && answeredAt < 0) return greeting;
  return found;
}
/** Shadow name only. The live name function is not changed. The order name is only the answer to the name question. */
export function shadowCustomerName(_live: { name?: string; group?: string[] } | null, turns: Turn[], _ordered = true): string | null {
  return nameForOrder(turns);
}

/** True when every time the caller says this word, they are greeting someone. */
function onlyAsGreeting(turns: Turn[], name: string): boolean {
  const head = plainName(name.split(/\s+/)[0] || "");
  if (!head) return false;
  const headRe = new RegExp(`\\b${head}\\b`, "i");
  const all = turns || [];
  let mentions = 0;
  let greetings = 0;
  let firstCaller = true;
  for (let index = 0; index < all.length; index += 1) {
    const turn = all[index];
    if (turn.speaker && turn.speaker !== "caller") continue;
    const said = String(turn.text || "").trim();
    const asked = askedForName(all, index);
    if (!headRe.test(said)) {
      if (said) firstCaller = false;
      continue;
    }
    mentions += 1;
    const sentence = said.split(/(?<=[.!?])\s+/)[0] || said;
    const greetWord = sentence.match(/^(?:hola|hi|hey|hello|mande|buenas)\s*,?\s+(\S+)/i);
    const greeted = !!greetWord && plainName(greetWord[1]) === head;
    const continues = greeted && leftover(sentence.replace(/^(?:hola|hi|hey|hello|mande|buenas)\s*,?\s+/i, ""), name);
    const bareFirst = firstCaller && !asked && !greetWord && said.replace(/[.?!,¡¿]+/g, "").trim().split(/\s+/).length <= 2;
    if ((greeted && continues) || bareFirst) greetings += 1;
    else return false;
    firstCaller = false;
  }
  return mentions > 0 && greetings === mentions;
}

/** Shadow address only. Live address parsing is not changed. */
export function shadowFillAddress(turns: Turn[], current: string | null): string | null {
  const blob = (turns || []).map((turn) => String(turn.text || "")).join(" ");
  const match = blob.match(/\b(\d{1,6})\s+de\s+la\s+(calle|avenida|av\.?)\s+([a-záéíóúñ][a-záéíóúñ.'-]{2,})(?:\s*,\s*(apartamento|apt\.?|apartment)\s*([a-z0-9-]{1,6}))?/iu);
  const tidy = (addr: string | null) => addr ? addr.replace(/\.+(\s+)/g, "$1").replace(/\s+/g, " ").trim() : addr;
  if (!match) return tidy(current);
  const phone = blob.match(/\b(?:n[uú]mero|tel[eé]fono|phone)\s*(?:es\s*)?([\d\s-]{7,})/iu);
  const phoneDigits = (phone?.[1] || "").replace(/\D/g, "");
  if (phoneDigits.includes(match[1])) return current;
  const kind = /^av/i.test(match[2]) ? "Ave" : "St";
  const streetName = match[3].replace(/\.+$/g, "").replace(/(^|[\s-])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
  const street = `${match[1]} ${streetName} ${kind}`;
  const unit = match[5] ? `Apartamento ${match[5]}` : "";
  if (current && current.includes(match[1])) {
    if (unit && !/apartamento|apt/i.test(current)) return tidy(`${current} ${unit}`);
    return tidy(current);
  }
  return tidy([street, unit].filter(Boolean).join(" "));
}

/** Runs after the other shadow repairs. */
export function applyShadowPatterns(cart: any[], turns: Turn[], menu: any[] = []): boolean {
  let changed = false;
  if (applyMenudoSinPata(cart, turns as any, menu)) changed = true;
  if (splitOpeningTotal(cart, turns, menu)) changed = true;
  if (fixCarriedCount(cart, turns)) changed = true;
  if (applyAgreedCount(cart, turns, menu)) changed = true;
  if (applyBareCount(cart, turns, menu)) changed = true;
  if (applyAnsweredPlate(cart, turns, menu)) changed = true;
  if (applyEnchiladaCheese(cart, turns, menu)) changed = true;
  if (applyBurritoConTodo(cart, turns, menu)) changed = true;
  if (keepSpokenStyle(cart, turns, menu)) changed = true;
  if (applyOneBurrito(cart, turns, menu)) changed = true;
  if (applyIncludedPlatilloTortilla(cart, turns, menu)) changed = true;
  return changed;
}

/** The included 3-tortilla option, not a note alone and not the $4 extra, unless they asked for more. */
function applyIncludedPlatilloTortilla(cart: any[], turns: Turn[], menu: any[]): boolean {
  const wantsExtra = (turns || []).some((turn, index) => {
    const said = fold(turn.text || "");
    const asks = /\btortillas?\b/.test(said) && /\b(?:mas|extra|otras|aparte|additional|more|another)\b/.test(said);
    if (!asks) return false;
    if (!turn.speaker || turn.speaker === "caller") return true;
    const next = (turns || []).slice(index + 1).find((row) => !row.speaker || row.speaker === "caller");
    return !!next && /^(?:si|sip|claro|correcto|yes|yeah|ok|okay)\b/.test(fold(next.text || ""));
  });
  let changed = false;
  for (const line of cart || []) {
    if (!/fajitas-elvis|platillo-de-guisado|mole-tradicional-platillo|chiles-rellenos-platillo/i.test(String(line?.itemId || ""))) continue;
    if (!wantsExtra) {
      const kept = (line.modifiers || []).filter((mod: any) => !/EXTRA\s+3\s+x/i.test(String(mod.option || "")));
      if (kept.length !== (line.modifiers || []).length) {
        line.modifiers = kept;
        changed = true;
      }
    }
    const item = (menu || []).find((row) => row.id === line.itemId);
    const group = (item?.modifierGroups || []).find((entry: any) => /tortilla/i.test(String(entry?.name || "")) && !/extra/i.test(String(entry?.name || "")));
    const noted = (line.elviNotes || []).find((note: string) => /^(?:comal|harina)$/i.test(note));
    if (!group || !noted) continue;
    const want = /harina/i.test(noted) ? /flour|harina/i : /corn/i;
    const has = (line.modifiers || []).some((mod: any) => want.test(String(mod.option || "")) && !/extra/i.test(String(mod.option || "")));
    if (has) continue;
    const name = (group.options || []).map(oname).find((option: string) => want.test(option) && !/extra/i.test(option));
    if (!name) continue;
    putOption(line, { step: group.name, option: name });
    changed = true;
  }
  return changed;
}

/** A one-turn plain or deluxe burrito is not an empty cart. */
function applyOneBurrito(cart: any[], turns: Turn[], menu: any[]): boolean {
  if ((cart || []).some((line) => String(line?.itemId || "") && !/delivery-fee/i.test(String(line.itemId)))) return false;
  const turn = (turns || []).find((row) => (!row.speaker || row.speaker === "caller") && /\bburritos?\b/i.test(row.text || "") && /\b(?:de\s+\p{L}+|deluxe|preparad|regular|plain|sencill)/iu.test(row.text || ""));
  if (!turn) return false;
  const item = findItem(menu, /^sq-burrito-/i);
  if (!item) return false;
  const text = fold(turn.text || "");
  const meat = (text.match(/\b(bistec|asada|pastor|pollo|lengua|chorizo|carnitas|cabeza)\b/) || [])[1];
  const mods: Array<{ step: string; option: string }> = [];
  const option = meat ? meatOption(item, meat === "asada" ? "bistec" : meat) : null;
  if (option) mods.push(option);
  if (/\bdeluxe\b|\bpreparad/.test(text)) {
    const deluxe = ((item.modifierGroups || []).find((group: any) => /deluxe/i.test(String(group?.name || "")))?.options || []).map(oname)[0];
    const step = (item.modifierGroups || []).find((group: any) => /deluxe/i.test(String(group?.name || "")))?.name;
    if (deluxe && step) mods.push({ step, option: deluxe });
  }
  cart.push({ itemId: item.id, quantity: 1, modifiers: mods });
  return true;
}
