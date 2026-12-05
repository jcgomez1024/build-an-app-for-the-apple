import { peelAnother, staffQuantity } from "./caller-count.js";
import { ASK_ORDER, isAvailabilityAsk, NUM_A_TEN, NUM_TO_SIX, SPANISH_1_8, YES_LIST, numToSix } from "./order-lexicon.js";
export { isAvailabilityAsk };
import { EXTRA_TORTILLAS, houseDefaultOption } from "./house-defaults.js";
import { catalogAddAllowed, catalogMentions, compoundForms, isDrinkProduct, matchSpokenCatalog, nameRelation, normalizeSpoken, spokenChoiceWords, spokenSizeWords } from "./menu-names.js";
import { EXPLICIT_EXTRA_MELTED, TACO_CON_QUESO, fixEnchiladaSpokenMods, plainOpt } from "./standard-toppings.js";
// carolina1/luis1/angie1/oscar1/miguel1 (Oct 30, 7:35–7:46 PM ET, staff-answered pickups):
// per-meat counts in a list ("tres de pastor, tres de costilla…") never doubled; a restatement after a hold restates;
// a street/taquero context carries across the list; a later tortilla pick resolves the pending line (no second QD);
// a meat said for a meatless group applies to it; deluxe components aren't separate sides; "una de pollo y la otra de
// papas y frijol" after "dos órdenes" splits the enchiladas.
type Turn = { speaker: string; text: string };
const plain = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const NUM = NUM_TO_SIX;
const numOf = numToSix;
const NUMW = "\\d+|una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|one|two|three|four|five|six";
const MEATS: Array<[RegExp, string]> = [[/\bbistec?k?\b|\bsteak\b|\basada\b/, "bistec"], [/\b(?:al )?pastor\b/, "alpastor"], [/\bcostillas?\b/, "costilla"], [/\btripas?\b/, "tripa"],
  [/\bcabezas?\b/, "cabeza"], [/\bprensado\b/, "prensado"], [/\blenguas?\b/, "lengua"], [/\bchorizo\b/, "chorizo"], [/\bpollo\b|\bchicken\b/, "pollo"], [/\bcarnitas\b/, "carnitas"],
  [/\bbuche\b/, "buche"], [/\bbirria\b/, "birria"], [/\bdeshebrada\b/, "deshebrada"], [/\bpicadillo\b/, "picadillo"]];
function scopedFamilyId(id: string): string | null {
  if (/^sq-qd-/.test(id) || /quesadilla-dorada/.test(id)) return "qd";
  if (/^sq-quesadilla-/.test(id)) return "quesadilla";
  if (/^sq-taco-/.test(id)) return "taco";
  if (/^sq-torta-/.test(id)) return "torta";
  if (/horchata/i.test(id)) return "horchata";
  if (/birria/i.test(id) && !/queso-birria/i.test(id)) return "birria";
  return null;
}
const meatIn = (p: string) => { const text = plain(p); let best: [number, string] | null = null; for (const [re, key] of MEATS) { const match = text.match(re); if (match && (!best || (match.index || 0) < best[0])) best = [match.index || 0, key]; } return best?.[1] || null; };
type Kind = "taco" | "quesadilla" | "qd";
const famOf = (k: Kind) => (k === "taco" ? "taco" : "q");
export const kindOfLine = (l: any): Kind | null => { const id = String(l?.itemId || ""); return /^sq-qd-/.test(id) ? "qd" : /^sq-quesadilla-/.test(id) ? "quesadilla" : /^sq-taco-/.test(id) ? "taco" : null; };
const meatOfLine = (l: any) => { for (const m of l.modifiers || []) { if (/salsa|tortilla|options|con \/|extra|deluxe/i.test(m.step) && !/carne|meat/i.test(m.step)) continue; const k = meatIn(plain(m.option)); if (k) return k; } return null; };
type Exp = { kind: Kind; meat: string | null; qty: number; style?: "comal" | "taquero" | "harina"; qd?: "regular" | "preparada" };

/** Parse a spoken list ("dos quesadillas del comal de biste, una quesadilla preparada de prensado, tres tacos taqueros de…"). */
export function parseList(text: string, ctx: { taco?: Exp["style"]; q?: Exp["style"] } = {}): Exp[] {
  // comalde is a staff-readback spelling. Live helpers use plain() and do not see this rewrite.
  const p = plain(String(text || "").replace(/\bcomalde\b/gi, "comal de"));
  const re = new RegExp(`\\b(${NUMW})\\s+(?=\\S)`, "g");
  const starts = [...p.matchAll(re)].map((m) => m.index || 0);
  const out: Exp[] = [];
  starts.forEach((s, i) => {
    const seg = p.slice(s, starts[i + 1] ?? p.length);
    const m = seg.match(new RegExp(`^(${NUMW})\\s+(.*)$`)); if (!m) return;
    const qty = numOf(m[1]); const rest = m[2];
    let kind: Kind | null = /^(?:\w+\s+){0,2}tacos?\b/.test(rest) ? "taco" : /^(?:\w+\s+){0,2}quesadillas?\b/.test(rest) ? "quesadilla" : null;
    if (!kind && !/^(?:del?\s+)+(?:comal|biste|bistec)|^(?:taqueros?|street)\b/.test(rest)) return;
    const meat = meatIn(rest.replace(/\bque no .*$/, ""));
    const e: Exp = { kind: kind || ("" as any), meat, qty };
    if (/\b(?:dorad[ao]s?|preparad[ao]s?|aceite|deluxe)\b/.test(rest.replace(/\bque no est\w* tan dorad\w*/, "")) && kind !== "taco") { e.kind = "qd"; e.qd = /preparad|deluxe/.test(rest) ? "preparada" : "regular"; }
    if (/\btaquer|\bstreet\b/.test(rest)) e.style = "taquero"; else if (/\bcomal\b/.test(rest)) e.style = "comal"; else if (/\bharina\b|\bflour\b/.test(rest)) e.style = "harina";
    out.push(e);
  });
  // a count with no dish word ("cuatro del comal de bistec y dos quesadillas…") takes its neighbour's dish
  out.forEach((e, i) => { if (!e.kind) e.kind = (out.slice(i + 1).find((x) => x.kind)?.kind || [...out.slice(0, i)].reverse().find((x) => x.kind)?.kind || "quesadilla") as Kind; });
  // a street/taquero (or comal) context carries across the list
  for (const e of out) { if (e.kind === "qd") continue; const k = e.kind === "taco" ? "taco" : "q"; if (e.style) (ctx as any)[k] = e.style; else if ((ctx as any)[k]) e.style = (ctx as any)[k]; }
  return out.filter((e) => e.qty > 0 && e.qty <= 20);
}

const READBACK = /\b(?:te tengo|le tengo|tengo|so i have|i have|i got)\b/;
/** The last staff readback of ≥2 dish lines (the caller didn't correct it) — authoritative for the lines it lists. */
export function staffReadback(turns: Turn[]): { at: number; lines: Exp[] } | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]; if (t.speaker !== "staff" || !READBACK.test(plain(t.text))) continue;
    const ctx: any = {};
    // the taco style the caller set earlier ("sí, todos taqueros") carries into the readback
    for (const x of turns.slice(0, i)) { const q = plain(x.text); if (/\btodos? (?:taqueros?|street)\b|^\s*(?:si )?(?:taqueros?|street)\b/.test(q)) ctx.taco = "taquero"; }
    const lines = parseList(t.text, ctx);
    if (lines.length < 2 || lines.some((e) => !e.meat)) continue;
    const next = turns.slice(i + 1).find((x) => x.speaker === "caller");
    if (next && /^(?:no\b|falta|me faltan?|cambia|that s wrong|wrong)/.test(plain(next.text))) return null;
    return { at: i, lines };
  }
  return null;
}
const groups = (menu: any[], id: string) => ((menu.find((m) => m.id === id)?.modifierGroups || []) as any[]);
const oname = (o: any) => (typeof o === "string" ? o : o?.name);
const baseItem = (menu: any[], k: Kind) => menu.find((m) => (k === "taco" ? /^sq-taco-/ : k === "quesadilla" ? /^sq-quesadilla-/ : /^sq-qd-/).test(m.id));
function setLine(l: any, e: Exp, menu: any[]) {
  const sameKind = kindOfLine(l) === e.kind;
  const base = sameKind && groups(menu, l.itemId).length ? menu.find((m) => m.id === l.itemId) : baseItem(menu, e.kind);
  if (!base) return;
  if (!sameKind) { l.itemId = base.id; l.modifiers = (l.modifiers || []).filter((m: any) => /salsa preferencia/i.test(m.step)); }
  const gs: any[] = base.modifierGroups || [];
  const put = (g: any, opt: string | undefined) => { if (!g || !opt) return; l.modifiers = [...(l.modifiers || []).filter((m: any) => m.step !== g.name && !(m.step === "" )), { step: g.name, option: opt }]; };
  const mg = gs.find((g) => /carne|meat/i.test(g.name) && !/extra|combo/i.test(g.name));
  if (e.meat) {
    const opt = (mg?.options || []).map(oname).find((o: string) => plain(o).replace(/\s/g, "").includes(e.meat!));
    if (opt) { l.modifiers = (l.modifiers || []).filter((m: any) => !(meatIn(plain(m.option)) && m.step !== mg.name && /carne|meat/i.test(m.step))); put(mg, opt); }
    l.elviNotes = (l.elviNotes || []).filter((n: string) => !/confirmar.*(?:carne|meat)/i.test(n)); if (!l.elviNotes.length) delete l.elviNotes;
  }
  if (e.kind === "qd") {
    const g = gs.find((g) => /\(QD\).*options/i.test(g.name)) || { name: "(QD) Quesadilla Dorada options", options: ["(QD) REGULAR Dorada", "(QD) DELUXE Preparada"] };
    const want = e.qd || ((l.modifiers || []).some((m: any) => /DELUXE Preparada/i.test(m.option)) ? "preparada" : "regular");
    const cur = (l.modifiers || []).find((m: any) => /^\(QD\)/.test(m.option));
    if (!cur || (e.qd && !new RegExp(want, "i").test(cur.option))) { l.modifiers = (l.modifiers || []).filter((m: any) => !/^\(QD\)/.test(m.option)); l.modifiers.unshift({ step: cur?.step || g.name, option: (g.options || []).map(oname).find((o: string) => new RegExp(want === "regular" ? "REGULAR" : "DELUXE", "i").test(o)) }); }
  } else if (e.style) {
    const tg = gs.find((g) => /tortilla options/i.test(g.name));
    put(tg, (tg?.options || []).map(oname).find((o: string) => (e.style === "taquero" ? /taquer|street/i : e.style === "comal" ? /comal/i : /harina|flour/i).test(o)));
  }
  l.quantity = e.qty;
}
const CLEAR_YES = /^(?:si|sip|yes|yeah|yep|yup|ok|okay|claro|correcto|exacto|aja|eso|esta bien|asi esta bien|that s fine|thats fine|correct|right)\b/;
/** A yes after the readback. A turn that starts with no is not agreement. */
function callerAgrees(turns: Turn[], at: number): boolean {
  const next = turns.slice(at + 1).find((t) => t.speaker === "caller");
  if (!next) return false;
  const p = plain(next.text);
  if (/^(?:no|falta|cambia)\b/.test(p)) return false;
  return CLEAR_YES.test(p);
}
/** Meat and tortilla the caller named for this same line. Another line's choice does not move over. "taquitos" is not a tortilla. */
function callerNamedBits(turns: Turn[], at: number, kind: Kind, cartMeat: string | null): { meat?: string; style?: Exp["style"] } {
  const rows: Exp[] = [];
  for (const turn of turns.slice(0, at)) {
    if (turn.speaker !== "caller") continue;
    for (const row of parseList(turn.text.replace(/\btaquitos?\b/gi, "tacos"))) {
      if (row.kind && famOf(row.kind) === famOf(kind)) rows.push(row);
    }
  }
  const mine = cartMeat ? rows.filter((row) => row.meat === cartMeat) : rows.filter((row) => row.meat);
  if (!mine.length) return {};
  return { meat: mine.find((row) => row.meat)?.meat, style: mine.find((row) => row.style)?.style };
}
/** Staff readback rebuilds the taco / quesadilla / QD lines it lists: counts, meats, tortilla, regular/preparada.
 *  A shadow order never gains a line from the readback.
 *  Q1: on a shadow ticket, a different meat or tortilla applies only after a clear yes. Otherwise the caller's words stay and the line is flagged. */
export function applyStaffReadback(cart: any[], turns: Turn[], menu: any[], shadow = false): boolean {
  const rb = staffReadback(turns); if (!rb) return false;
  // Confirm-only is off unless ELVI_SHADOW_READBACK_CONFIRM_ONLY=1. Shadow then keeps the caller's count, meat, and tortilla and flags a mismatch.
  const confirmOnly = shadow && process.env.ELVI_SHADOW_READBACK_CONFIRM_ONLY === "1";
  const flags: string[] = [];
  const keys = new Set(rb.lines.map((e) => `${famOf(e.kind)}:${e.meat}`));
  const claimed = new Set<any>();
  for (const e of rb.lines) {
    const fam = famOf(e.kind);
    const cands = cart.filter((l) => !claimed.has(l) && kindOfLine(l) && famOf(kindOfLine(l)!) === fam && meatOfLine(l) === e.meat);
    const meatless = cart.filter((l) => !claimed.has(l) && kindOfLine(l) && famOf(kindOfLine(l)!) === fam && !meatOfLine(l));
    const pick = cands.find((l) => kindOfLine(l) === e.kind && (e.kind !== "qd" || !e.qd || (l.modifiers || []).some((m: any) => new RegExp(e.qd === "regular" ? "REGULAR" : "DELUXE", "i").test(m.option)))) || cands.find((l) => kindOfLine(l) === e.kind) || cands[0] || meatless[0];
    let l = pick;
    if (!l) {
      if (shadow) {
        const alt = cart.find((row) => !claimed.has(row) && kindOfLine(row) && famOf(kindOfLine(row)!) === fam);
        const lineMeat = alt ? meatOfLine(alt) : null;
        const bits = alt ? callerNamedBits(turns, rb.at, e.kind, lineMeat) : null;
        if (alt && lineMeat && e.meat && lineMeat !== e.meat && !callerAgrees(turns, rb.at) && bits?.meat === lineMeat) {
          claimed.add(alt);
          flags.push(`meat:${String(alt.itemId || e.kind)}`);
          if (bits.style && e.style && bits.style !== e.style) {
            flags.push(`style:${String(alt.itemId || e.kind)}`);
            if (styleOfLine(alt) !== bits.style) setLine(alt, { ...e, meat: lineMeat, style: bits.style, qty: Number(alt.quantity) || e.qty }, menu);
          }
          continue;
        }
        if (confirmOnly) flags.push(`missing:${e.kind}:${e.meat || "none"}`);
        continue;
      }
      const b = baseItem(menu, e.kind); if (!b) continue; l = { itemId: b.id, quantity: e.qty, modifiers: [] }; cart.push(l);
    }
    const dish = fam === "taco" ? "taco" : "quesadilla";
    const existed = Boolean(pick);
    const cartQty = existed ? Number(l.quantity) || 0 : Number(e.qty) || 0;
    if (confirmOnly) {
      claimed.add(l);
      const id = String(l.itemId || e.kind);
      const itemText = readbackStyleText(e, l);
      const decided = staffQuantity(turns, dish, e.meat, Number(e.qty) || 0, Number(l.quantity) || 0, itemText, cart);
      l.quantity = decided.quantity;
      if (decided.flag) flags.push(`quantity:${id}`);
      if (e.meat && meatOfLine(l) !== e.meat) flags.push(`meat:${id}`);
      if (e.style && styleOfLine(l) !== e.style) flags.push(`style:${id}`);
      continue;
    }
    claimed.add(l);
    const cartMeat = meatOfLine(l);
    const named = shadow ? callerNamedBits(turns, rb.at, e.kind, cartMeat) : null;
    const agreed = shadow && callerAgrees(turns, rb.at);
    const keep: Exp = { ...e };
    if (named && !agreed) {
      if (named.meat && e.meat && named.meat !== e.meat) { keep.meat = named.meat; flags.push(`meat:${String(l.itemId || e.kind)}`); }
      if (named.style && e.style && named.style !== e.style) { keep.style = named.style; flags.push(`style:${String(l.itemId || e.kind)}`); }
    }
    setLine(l, keep, menu);
    const itemText = readbackStyleText(e, l);
    const decided = staffQuantity(turns, dish, e.meat, Number(e.qty) || 0, cartQty, itemText, cart);
    l.quantity = decided.quantity;
    if (decided.flag) flags.push(`quantity:${String(l.itemId || e.kind)}`);
  }
  if (flags.length) (cart as any).readbackFlags = [...new Set([...(cart as any).readbackFlags || [], ...flags])];
  if (!confirmOnly) for (let i = cart.length - 1; i >= 0; i--) {
    const l = cart[i]; const k = kindOfLine(l); if (!k || claimed.has(l)) continue;
    const m = meatOfLine(l);
    if (keys.has(`${famOf(k)}:${m}`) || (!m && rb.lines.some((e) => famOf(e.kind) === famOf(k)))) cart.splice(i, 1);
  }
  // "tres tacos taqueros de tripas que no estén tan doradas" → a note on that line
  for (const t of turns) { const p = plain(t.text); if (t.speaker !== "caller" || !/\bno (?:esten|este|muy|tan)\b.*\bdorad/.test(p)) continue;
    const meat = meatIn(p); const l = meat && cart.find((x) => kindOfLine(x) && meatOfLine(x) === meat);
    if (l && !(l.elviNotes || []).some((n: string) => /dorad/.test(n))) l.elviNotes = [...(l.elviNotes || []), "no tan doradas"]; }
  return true;
}

/** Caller lists (no readback): "dos street tacos" … staff "¿de qué?" … "de biste" — fill meatless lines with the meat said for that group. */
export function fillMeatlessFromCaller(cart: any[], turns: Turn[], menu: any[]): boolean {
  const said: Exp[] = []; let pending: Exp | null = null; const ctx: any = {};
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const p = plain(t.text);
    const es = parseList(p, ctx);
    if (!es.length && pending) { const m = p.match(/^(?:y\s+)?(?:del?|of)\s+(.*)$/); const meat = m && meatIn(m[1]); if (meat) { pending.meat = meat; pending = null; } continue; }
    for (const e of es) said.push(e);
    pending = es.length && !es[es.length - 1].meat ? es[es.length - 1] : null;
  }
  let changed = false;
  for (const l of cart) {
    const k = kindOfLine(l); if (!k || meatOfLine(l) || !(l.elviNotes || []).some((n: string) => /confirmar.*(?:carne|meat)/i.test(n))) continue;
    const e = said.find((e) => e.meat && famOf(e.kind) === famOf(k) && (e.kind === k || !e.style) && !cart.some((x) => x !== l && kindOfLine(x) === k && meatOfLine(x) === e.meat));
    if (!e) continue;
    setLine(l, { ...e, kind: k, qty: l.quantity || e.qty }, menu); changed = true;
  }
  return changed;
}

/** "with lettuce and sour cream" is the DELUXE: a Crema/Lechuga/Pico side next to a deluxe line goes, unless asked as extra/aparte. */
export function dropDeluxeComponentSides(cart: any[], turns: Turn[]): boolean {
  if (!cart.some((l) => (l.modifiers || []).some((m: any) => /^DELUXE \(/i.test(m.option)))) return false;
  const caller = plain(turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" "));
  if (/\b(?:extra|aparte|on the side|side of|por separado)\b[^.]{0,25}\b(?:crema|sour cream|lechuga|lettuce|pico)\b/.test(caller)) return false;
  let changed = false;
  for (let i = cart.length - 1; i >= 0; i--) { const l = cart[i];
    if (/^sq-extras-/.test(String(l.itemId)) && (l.modifiers || []).concat([{ option: l.itemId }]).some((m: any) => /crema|sour[\s-]?cream|lechuga|lettuce|pico/i.test(String(m.option)))) { cart.splice(i, 1); changed = true; } }
  return changed;
}
/** "Y queso fresco, por favor, también" right after a dish → Con Queso Fresco on that dish (not a side). */
export function applySaidQuesoFresco(cart: any[], turns: Turn[], menu: any[]): boolean {
  const i = turns.findIndex((t) => t.speaker === "caller" && /\bqueso fresco\b/.test(plain(t.text)) && !/\bsin queso fresco\b/.test(plain(t.text)));
  if (i < 0) return false;
  const before = turns.slice(0, i).reverse().map((t) => plain(t.text));
  const kinds: Array<[RegExp, RegExp]> = [[/\bgorditas?\b/, /^sq-gordita-/], [/\btacos?\b/, /^sq-taco-/], [/\bquesadillas?\b/, /^sq-(?:quesadilla|qd)-/], [/\btortas?\b/, /^sq-torta-/], [/\bsopes?\b/, /^sq-sope/]];
  for (const p of before) for (const [w, id] of kinds) if (w.test(p)) {
    const l = cart.find((x) => id.test(String(x.itemId))); if (!l) return false;
    if ((l.modifiers || []).some((m: any) => /queso fresco/i.test(m.option))) return false;
    const g = groups(menu, l.itemId).find((g) => (g.options || []).some((o: any) => /^\*\*Con Queso Fresco/i.test(oname(o))));
    if (!g) return false;
    l.modifiers = [...(l.modifiers || []), { step: g.name, option: (g.options || []).map(oname).find((o: string) => /^\*\*Con Queso Fresco/i.test(o)) }]; return true;
  }
  return false;
}
/** "dos órdenes [de enchiladas]" + "una de (puro) pollo" + "(¿y la otra?) de papas y de frijoles" → two orders. */
export function splitEnchiladaOrders(cart: any[], turns: Turn[], menu: any[]): boolean {
  const ls = cart.filter((l) => /^sq-enchiladas-/.test(String(l.itemId)));
  if (ls.length !== 1 || !/\b(?:dos|2) ordenes\b/.test(plain(turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" ")))) return false;
  const l = ls[0]; const g = groups(menu, l.itemId).find((g) => /carne options/i.test(g.name)); if (!g) return false;
  const opt = (w: string) => (g.options || []).map(oname).find((o: string) => plain(o).split(" ")[0].replace(/s$/, "") === w.replace(/es$|s$/, ""));
  const fills = (p: string) => [...p.matchAll(/\b(queso|papas?|frijol(?:es)?|pollo|prensado)\b/g)].map((m) => opt(m[1])).filter(Boolean) as string[];
  const i1 = turns.findIndex((t) => t.speaker === "caller" && /\buna? (?:orden )?de (?:pur[oa] |sol[oa] )?(?:queso|papas?|frijol|pollo|prensado)\b/.test(plain(t.text)));
  if (i1 < 0) return false;
  const f1 = fills(plain(turns[i1].text).replace(/\b(?:la|las|y la|y las) otras?\b.*$/, ""));
  let rest = plain(turns[i1].text).match(/\b(?:la|las) otras?\b(.*)$/)?.[1] || "";
  if (!fills(rest).length) { const nx = turns.slice(i1 + 1).find((t) => t.speaker === "caller"); rest = nx ? plain(nx.text) : ""; }
  const f2 = [...new Set(fills(rest))];
  if (f1.length !== 1 || !f2.length || (f2.length === 1 && f2[0] === f1[0])) return false;
  const other = (l.modifiers || []).filter((m: any) => m.step !== g.name);
  const dedup = (ms: any[]) => ms.filter((m, i) => ms.findIndex((x) => x.step === m.step && x.option === m.option) === i);
  l.quantity = 1; l.modifiers = dedup([{ step: g.name, option: f1[0] }, ...other]);
  cart.splice(cart.indexOf(l) + 1, 0, { ...l, modifiers: dedup([...f2.map((o) => ({ step: g.name, option: o })), ...other]), elviNotes: undefined });
  if (!cart[cart.indexOf(l) + 1].elviNotes) delete cart[cart.indexOf(l) + 1].elviNotes;
  return true;
}

// oscar2 (CAc49c8f0, 7:51 PM ET): staff guessed "¿cuatro tacos de comal de costilla?" → "No, no, no… de costilla no" — a negated meat
// is never rung; the group's meats come from the caller's own "dos de tripa, uno de lengua… y otro de cabeza".
const MEAT_WORDS = "bistec?k?|steak|asada|(?:al )?pastor|costillas?|tripas?|cabezas?|prensado|lenguas?|chorizo|pollo|chicken|carnitas|buche|birria|deshebrada|picadillo";
/** A counted "M de X" after "X no" in the same breath restates X ("cinco de bistec, no, tres de bistec"). Not a cancel. */
function meatRestatedAfter(after: string, key: string): boolean {
  const re = new RegExp(`\\b(?:${NUMW})\\s+(?:de\\s+|del\\s+)?(${MEAT_WORDS})\\b`, "g");
  for (const m of after.matchAll(re)) {
    if (meatIn(m[1]) !== key) continue;
    if (/^\s+no\b/.test(after.slice((m.index || 0) + m[0].length))) continue;
    return true;
  }
  return false;
}
/** Meats the caller negated in this utterance: "de X no", "X no", "no X" (not a tag question "de X, ¿no?").
 *  "N de X, no, M de X y … de Y" rewrites the count in the same turn; X is not cancelled. */
export function negatedMeats(text: string): string[] {
  const raw = String(text || "");
  // andres-qco1: "chiles y cebolla asada, no, porfa" is the asados side, never a negated asada/bistec
  const p = plain(raw).replace(/\b(?:chil(?:es|itos?|e)|cebollas?|cebollitas?)(?:\s+y\s+(?:chil(?:es|itos?|e)|cebollas?|cebollitas?))?\s+asad[oa]s?\b/g, "asados side"); const out = new Set<string>();
  for (const m of p.matchAll(new RegExp(`\\b(?:de\\s+)?(${MEAT_WORDS})\\s+no\\b`, "g"))) {
    // "de pollo, no de bistec" negates bistec. "pastor no, de bistec" negates pastor.
    const rawFold = raw.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    const meatWord = m[1].split(" ").pop() || "";
    const atMeat = rawFold.indexOf(meatWord);
    const afterRaw = atMeat >= 0 ? rawFold.slice(atMeat + meatWord.length) : "";
    if (/^\s*,?\s+no\s+de\s+/.test(afterRaw) && !/^\s*,?\s+no\s*,/.test(afterRaw)) continue;
    // "de costilla, ¿no?" is a confirmation, not a negation
    const word = m[1].split(" ").pop()!; const at = raw.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").indexOf(word);
    if (at >= 0 && /^\s*,?\s*¿?\s*no\s*\?/u.test(raw.slice(at + word.length).normalize("NFD").replace(/\p{M}/gu, ""))) continue;
    const k = meatIn(m[1]); if (!k) continue;
    if (meatRestatedAfter(p.slice((m.index || 0) + m[0].length), k)) continue;
    out.add(k);
  }
  for (const m of p.matchAll(new RegExp(`\\b(?:no\\s+(?:de|of|quiero|want)|not|no)\\s+(${MEAT_WORDS})\\b(?!\\s+(?:si|yes))`, "g"))) {
    const k = meatIn(m[1]); const prev = p.slice(0, m.index).trim().split(" ").pop() || "";
    if (k && meatRestatedAfter(p.slice((m.index || 0) + m[0].length), k)) continue;
    const rawFold = raw.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    const atOption = rawFold.indexOf(String(m[1]).split(" ").pop() || "");
    const beforeOption = atOption >= 0 ? rawFold.slice(0, atOption) : "";
    // "no, de bistec" names the replacement. "no de bistec" negates it.
    if (/no\s*,\s*(?:de\s+|del\s+)?$/.test(beforeOption)) continue;
    if (k && !/\bno\s+(?:mas|hay)\b/.test(m[0])) out.add(k);
  }
  // "sin tacos de pollo" / "without the chicken" names the meat to drop. Dish words between sin and the meat stay in the phrase.
  for (const m of p.matchAll(new RegExp(`\\b(?:sin|without)\\s+(?:(?:tacos?|quesadillas?|tortas?|burritos?|gorditas?|sopes?|de|del|the|any|ningun|ninguna)\\s+){0,3}(${MEAT_WORDS})\\b`, "g"))) {
    const k = meatIn(m[1]);
    if (k && !meatRestatedAfter(p.slice((m.index || 0) + m[0].length), k)) out.add(k);
  }
  return [...out];
}
const isNeg = (t: Turn, meat: string) => t.speaker === "caller" && negatedMeats(t.text).includes(meat);
/** Post-call: a line whose meat the caller negated (and never later asked for) loses it; a "cuatro tacos" group is split into the meats the caller listed. */
export function applyNegatedMeat(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  for (const l of [...cart]) {
    const k = kindOfLine(l); const meat = k && meatOfLine(l); if (!k || !meat) continue;
    const ni = turns.findIndex((t) => isNeg(t, meat)); if (ni < 0) continue;
    // same-turn rewrite: "cinco de bistec, no, tres de bistec" keeps bistec. A later turn can re-ask too.
    const negPlain = plain(turns[ni].text);
    const word = meat === "alpastor" ? "(?:al\\s+)?pastor" : meat;
    const atNeg = negPlain.search(new RegExp(`\\b(?:de\\s+)?${word}s?\\s+no\\b`));
    const afterNeg = atNeg >= 0 ? negPlain.slice(atNeg).replace(new RegExp(`^.*?\\b(?:de\\s+)?${word}s?\\s+no\\b`), "") : "";
    if (afterNeg && meatRestatedAfter(afterNeg, meat)) continue;
    // asked for again later, positively ("sí, de costilla")
    if (turns.slice(ni + 1).some((t) => t.speaker === "caller" && meatIn(plain(t.text)) === meat && !negatedMeats(t.text).includes(meat))) continue;
    const later: Record<string, number> = {};
    const take = (text: string, optionalDe = false) => {
      const de = optionalDe ? "(?:(?:de|del)\\s+)?" : "(?:de|del)\\s+";
      for (const m of plain(text).matchAll(new RegExp(`\\b(${NUMW}|otro|otra)\\s+(?:tacos?\\s+)?${de}(${MEAT_WORDS})\\b`, "g"))) {
        const mm = meatIn(m[2]); if (!mm || mm === meat) continue; const q = /^otr/.test(m[1]) ? 1 : numOf(m[1]);
        later[mm] = Math.max(later[mm] || 0, q);
      }
    };
    // a replacement in the same breath ("…no, dos de tripa" / "una costilla") counts; later "dos de tripa" restates
    if (afterNeg) take(afterNeg, true);
    for (const t of turns.slice(ni + 1)) { if (t.speaker !== "caller") continue; take(t.text); }
    const style = (l.modifiers || []).find((m: any) => /tortilla options/i.test(m.step))?.option;
    const st: Exp["style"] = /taquer|street/i.test(style || "") ? "taquero" : /comal/i.test(style || "") ? "comal" : /harina|flour/i.test(style || "") ? "harina" : undefined;
    const group = l.quantity || 1; const sum = Object.values(later).reduce((a, b) => a + b, 0);
    cart.splice(cart.indexOf(l), 1); changed = true;
    if (!sum || sum > group) continue;
    for (const [mm, q] of Object.entries(later)) {
      const ex = cart.find((x) => kindOfLine(x) === k && meatOfLine(x) === mm);
      if (ex) { ex.quantity = Math.max(ex.quantity || 0, q); continue; }
      const b = baseItem(menu, k); if (!b) continue; const nl: any = { itemId: b.id, quantity: q, modifiers: [] }; setLine(nl, { kind: k, meat: mm, qty: q, style: st }, menu); cart.push(nl);
    }
  }
  return changed;
}
const AFFIRM_BARE = /^(?:si|aja|claro|ok|okay|correcto|exacto|perfecto|eso es|asi es|yes|yeah|sale|va)$/;
/** "tres de bistec", "dos tacos de comal de costilla" — counted meats, not "de X no". */
function meatCountClauses(text: string): Array<{ qty: number; meat: string }> {
  const p = plain(text); const out: Array<{ qty: number; meat: string }> = [];
  const re = new RegExp(`\\b(${NUMW})\\s+(?:(?:tacos?|quesadillas?)\\s+)?de\\s+(?:(?:comal|harina|taquer[oa]s?|street)\\s+de\\s+)?(${MEAT_WORDS})\\b`, "g");
  for (const m of p.matchAll(re)) {
    const meat = meatIn(m[2]); const qty = numOf(m[1]); if (!meat || !qty) continue;
    if (/^\s+no\b/.test(p.slice((m.index || 0) + m[0].length))) continue;
    const prev = out.find((x) => x.meat === meat); if (prev) prev.qty = Math.max(prev.qty, qty); else out.push({ qty, meat });
  }
  return out;
}
/** Staff naming one tortilla: "de comal" / "Taqueroso de Comal" is homemade. "¿comal o harina?" is still a question. */
function staffSpecStyle(raw: string): Exp["style"] | undefined {
  const one = (sentence: string): Exp["style"] | undefined => {
    const sp = plain(sentence);
    const kinds = [/\bcomal\b/.test(sp) ? "comal" as const : null, /\b(?:taquer|street)\b/.test(sp) ? "taquero" as const : null, /\b(?:harina|flour)\b/.test(sp) ? "harina" as const : null].filter((k): k is NonNullable<typeof k> => !!k);
    const question = /\?/.test(sentence);
    if (/\b(?:de|del)\s+comal\b/.test(sp) && !(question && /\bo\b/.test(sp) && kinds.length >= 2)) return "comal";
    if (kinds.length === 1 && !(question && /\b(?:o|or)\b/.test(sp))) return kinds[0];
    return undefined;
  };
  for (const s of String(raw || "").split(/(?<=[.?!])\s+/)) { const hit = one(s); if (hit) return hit; }
  return undefined;
}
function onlyTacoOrder(turns: Turn[], before: number): boolean {
  const p = plain(turns.slice(0, before).filter((t) => t.speaker === "caller").map((t) => t.text).join(" "));
  if (!/\btacos?\b/.test(p)) return false;
  if (/\b(?:quesadillas?|gorditas?|tortas?|burritos?|sopes?|huaraches?|tostadas?|flautas?|enchiladas?|tamales?|menudos?)\b/.test(p)) return false;
  return true;
}
/** Staff "tres de bistec y dos de costilla" + caller "sí" is the taco count. A staff "de comal" in that window is the tortilla.
 *  A same-turn "no" that rewrites a meat is not this. A real "de X no" with no replacement still drops X elsewhere. */
export function applyAffirmedMeatRecap(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (!Array.isArray(menu) || !menu.length || !Array.isArray(cart)) return false;
  let best: { style?: Exp["style"]; lines: Array<{ qty: number; meat: string }> } | null = null;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i]; if (t.speaker !== "staff") continue;
    const clauses = meatCountClauses(t.text);
    if (clauses.length < 2 || new Set(clauses.map((c) => c.meat)).size < 2) continue;
    if (/\?/.test(t.text) && /\b(?:o|or)\b/.test(plain(t.text))) continue;
    const nxtI = turns.findIndex((x, j) => j > i && x.speaker === "caller");
    if (nxtI < 0 || nxtI > i + 3 || !AFFIRM_BARE.test(plain(turns[nxtI].text))) continue;
    const later = turns.slice(nxtI + 1);
    if (later.some((x) => x.speaker === "caller" && /\b(?:mejor|cambia|en vez|instead)\b/.test(plain(x.text)) && (meatIn(plain(x.text)) || /\b(?:tacos?|quesadillas?)\b/.test(plain(x.text))))) continue;
    if (later.some((x) => x.speaker === "caller" && /^(?:no|nel)\b/.test(plain(x.text)) && (meatIn(plain(x.text)) || /\btacos?\b/.test(plain(x.text))))) continue;
    if (!onlyTacoOrder(turns, i)) continue;
    const window = turns.slice(Math.max(0, i - 4), i + 1).filter((x) => x.speaker === "staff").map((x) => x.text).join(". ");
    best = { style: staffSpecStyle(window), lines: clauses };
  }
  if (!best) return false;
  const b = baseItem(menu, "taco"); if (!b) return false;
  const isTaco = (l: any) => kindOfLine(l) === "taco";
  const have = cart.filter(isTaco);
  const styleOk = (l: any) => !best!.style || (l.modifiers || []).some((m: any) => (best!.style === "comal" ? /comal|homemade|\(TCO\)/i : best!.style === "taquero" ? /taquer|street|\(TST\)/i : /harina|flour|\(THR\)/i).test(String(m.option)));
  const haveKey = have.map((l) => `${Number(l.quantity) || 1}:${meatOfLine(l)}`).sort().join(",");
  const wantKey = best.lines.map((l) => `${l.qty}:${l.meat}`).sort().join(",");
  if (have.length === best.lines.length && haveKey === wantKey && have.every(styleOk)) return false;
  const made: any[] = [];
  for (const line of best.lines) {
    const nl: any = { itemId: b.id, quantity: line.qty, modifiers: [] };
    setLine(nl, { kind: "taco", meat: line.meat, qty: line.qty, style: best.style }, menu);
    if (meatOfLine(nl) !== line.meat) return false;
    made.push(nl);
  }
  const salsa = have.flatMap((l) => (l.modifiers || []).filter((m: any) => /salsa preferencia/i.test(String(m.step))));
  if (salsa.length) for (const nl of made) nl.modifiers = [...(nl.modifiers || []), ...salsa.filter((s: any) => !(nl.modifiers || []).some((m: any) => m.option === s.option))];
  const at = have.length ? cart.indexOf(have[0]) : cart.length;
  for (let i = cart.length - 1; i >= 0; i--) if (isTaco(cart[i])) cart.splice(i, 1);
  cart.splice(Math.max(0, Math.min(at, cart.length)), 0, ...made);
  return true;
}
// jonathan2 (CA11d424f): "una pregunta, ¿tiene tacos dorados de cueritos?" + staff "No" is not an order.
// "Quería eso" after that decline points at the quesadillas already on the order, not the declined dish.
type AskDish = { text: RegExp; line: RegExp };
/** Most specific dish in an availability question (tacos dorados ≠ plain tacos). */
function askDish(text: string): AskDish | null {
  const t = plain(text);
  if (/\btacos?\s+dorados?\b|\bflautas?\b/.test(t)) return { text: /\btacos?\s+dorados?\b|\bflautas?\b/iu, line: /tacos-dorados/i };
  if (/\bquesadillas?\s+doradas?\b|\bquesadillas?\s+(?:fritas?|de\s+aceite|en\s+aceite)\b/.test(t)) return { text: /quesadillas?\s+doradas?|quesadillas?\s+(?:fritas?|(?:de|en)\s+aceite)/iu, line: /quesadilla-dorada|qd-quesadilla-dorada/i };
  if (/\bquesadillas?\b/.test(t)) return { text: /\bquesadillas?\b/iu, line: /^sq-(?:quesadilla|qd)-/i };
  if (/\btacos?\b/.test(t)) return { text: /\btacos?\b/iu, line: /^sq-taco-/i };
  if (/\bgorditas?\b/.test(t)) return { text: /\bgorditas?\b/iu, line: /gordita/i };
  if (/\btortas?\b/.test(t) && !/tortilla/.test(t)) return { text: /\btortas?\b/iu, line: /^sq-torta-/i };
  if (/\bburritos?\b/.test(t)) return { text: /\bburritos?\b/iu, line: /burrito/i };
  if (/\bmenudos?\b/.test(t)) return { text: /\bmenudos?\b/iu, line: /menudo/i };
  if (/\bpo[sz]oles?\b/.test(t)) return { text: /po[sz]oles?/iu, line: /pozole/i };
  if (/\bbirrias?\b/.test(t) && !/queso/.test(t)) return { text: /birrias?/iu, line: /(?<!queso-)birria/i };
  if (/\bcaldos?\b/.test(t)) return { text: /caldos?/iu, line: /caldo/i };
  if (/\bmoles?\b/.test(t)) return { text: /moles?/iu, line: /mole/i };
  if (/\bhorchatas?\b/.test(t)) return { text: /\bhorchatas?\b/iu, line: /horchata/i };
  if (/\bjamaicas?\b/.test(t)) return { text: /\bjamaicas?\b/iu, line: /jamaica/i };
  return null;
}
/** "No." / "No, joven." / "No, okay." declines the ask. "no, normales" answers a different question. */
const BARE_NO = /^\W*(?:no|nel|nop|nope)(?:\s*,?\s*(?:joven|gracias|thanks|señor|senor|mano|ok(?:ay)?))?\s*[.!?]*\s*$/iu;
function callerDeclines(text: string): boolean {
  if (BARE_NO.test(text)) return true;
  return /^\W*(?:no(?:\s*,\s*|\s+)){2,}no\b/iu.test(text);
}
function askRefused(turns: Turn[], i: number): boolean {
  const win = turns.slice(i + 1, i + 6);
  const staff = win.find((t) => t.speaker === "staff");
  if (staff && BARE_NO.test(staff.text)) return true;
  if (staff && /\bno\s+(?:tenemos|tengo|hay|queda)\b/iu.test(staff.text) && !/\bs[ií]\s*,?\s*(?:tengo|tenemos|hay)\b/iu.test(staff.text)) return true;
  return win.some((t) => t.speaker === "caller" && callerDeclines(t.text));
}
/** Dishes named only in an availability question that staff or the caller then declined, and never ordered by name. */
export function declinedAsks(turns: Turn[]): AskDish[] {
  const out: AskDish[] = [];
  if (!Array.isArray(turns)) return out;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i]; if (t.speaker !== "caller" || !isAvailabilityAsk(t.text)) continue;
    const spec = askDish(t.text); if (!spec || !askRefused(turns, i)) continue;
    const earlier = turns.slice(0, i).some((x) => x.speaker === "caller" && spec.text.test(x.text) && !isAvailabilityAsk(x.text));
    if (earlier) continue;
    const again = turns.slice(i + 1).some((x) => x.speaker === "caller" && spec.text.test(x.text) && !isAvailabilityAsk(x.text) && ASK_ORDER.test(x.text));
    if (again) continue;
    if (!out.some((o) => o.line.source === spec.line.source)) out.push(spec);
  }
  return out;
}
const OFFER_DISH: Array<{ re: RegExp; line: RegExp }> = [
  { re: /po[sz]oles?/iu, line: /pozole/i },
  { re: /menudos?/iu, line: /menudo/i },
  { re: /birrias?/iu, line: /(?<!queso-)birria/i },
  { re: /caldos?/iu, line: /caldo/i },
];
const ORDERED_THAT = (text: string, re: RegExp) => re.test(text) && /\b(?:quiero|quisiera|dame|deme|ponme|p[oó]ngame|me\s+(?:da|das|pone|pones|puede)|van\s+a\s+ser|son\s+(?:dos|tres|un))\b/iu.test(text) && !/\bd[eé]jalo\b/iu.test(text);
/** "No, está bien, déjalo" drops a soup the caller never ordered. A later real order of that soup stays. */
function dropDeclinedOffers(cart: any[], turns: Turn[]): boolean {
  if (!Array.isArray(cart) || !Array.isArray(turns)) return false;
  let changed = false;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.speaker !== "caller" || !/\bd[eé]jalo\b/iu.test(t.text) || !/\bno\b|\best[aá] bien\b/iu.test(t.text)) continue;
    for (const d of OFFER_DISH) {
      const named = d.re.test(t.text) || (turns[i - 1]?.speaker === "staff" && d.re.test(turns[i - 1].text));
      if (!named || turns.some((x) => x.speaker === "caller" && ORDERED_THAT(x.text, d.re))) continue;
      for (let j = cart.length - 1; j >= 0; j--) if (d.line.test(String(cart[j]?.itemId || ""))) { cart.splice(j, 1); changed = true; }
    }
  }
  return changed;
}
function meatsInText(text: string): string[] {
  const spoken = plain(text);
  return MEATS.filter(([re]) => re.test(spoken)).map(([, key]) => key);
}

function familyInClause(text: string): string | null {
  const spoken = plain(text);
  if (/\bquesadillas?\b/.test(spoken) && /\b(?:dorad|aceite|frit)/.test(spoken)) return "qd";
  if (/\bdoradas?\b/.test(spoken) && !/\btacos?\b/.test(spoken)) return "qd";
  if (/\bquesadillas?\b|\bquesas?\b/.test(spoken)) return "quesadilla";
  if (/\btacos?\b/.test(spoken)) return "taco";
  if (/\btortas?\b/.test(spoken) && !/\btortillas?\b/.test(spoken)) return "torta";
  if (/\bhorchatas?\b/.test(spoken)) return "horchata";
  return null;
}

function qtyBeforeDish(text: string, family: string): number | null {
  const spoken = plain(text);
  const noun = family === "qd" ? "quesadillas?|doradas?" : family === "quesadilla" ? "quesadillas?|quesas?" : family === "taco" ? "tacos?" : family === "torta" ? "tortas?" : "horchatas?";
  const wrapped = spoken.match(new RegExp(`\\b(?:una|un)\\s+de\\s+(${NUMW})\\s+(?:${noun})\\b`));
  if (wrapped) return numOf(wrapped[1]) || null;
  const direct = spoken.match(new RegExp(`\\b(${NUMW})\\s+(?:${noun})\\b`));
  return direct ? numOf(direct[1]) || null : null;
}

type AcceptedPart = { family: string; qty: number; meat: string | null };

function acceptedParts(turns: Turn[]): { parts: AcceptedPart[]; leaked: Set<string> } {
  const leaked = new Set<string>();
  const ordered = new Set<string>();
  const parts: AcceptedPart[] = [];
  let replacing = false;
  let carryFamily: string | null = null;
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    if (turn.speaker === "staff" && /\botra vez\b|\brepite|\bde nuevo\b/.test(plain(turn.text))) { replacing = true; continue; }
    if (turn.speaker !== "caller" || callerDeclines(turn.text)) continue;
    if (isAvailabilityAsk(turn.text)) {
      if (askRefused(turns, i)) for (const meat of meatsInText(turn.text)) leaked.add(meat);
      continue;
    }
    const clauses = plain(turn.text).split(/,|\by\b/);
    let lastFamily: string | null = carryFamily;
    const fresh: AcceptedPart[] = [];
    for (const clause of clauses) {
      const family = familyInClause(clause) || lastFamily;
      if (familyInClause(clause)) { lastFamily = family; carryFamily = family; }
      const meats = meatsInText(clause);
      for (const meat of meats) ordered.add(meat);
      if (!family) continue;
      const qty = qtyBeforeDish(clause, family) || (/\botra\b|\buna\b|\buno\b/.test(clause) && meats.length ? 1 : null);
      if (meats.length > 1) {
        const each = (qty || meats.length) === meats.length ? 1 : (qty || 1);
        for (const meat of meats) fresh.push({ family, qty: each, meat });
      } else fresh.push({ family, qty: qty || 1, meat: meats[0] || null });
    }
    const both = plain(turn.text).match(/\b(?:los|las)\s+dos\s+de\s+([a-z]+)/);
    if (both && lastFamily) {
      const meat = meatIn(both[1]);
      if (meat) {
        for (let at = parts.length - 1; at >= 0; at--) if (parts[at].family === lastFamily) parts.splice(at, 1);
        parts.push({ family: lastFamily, qty: 2, meat });
        ordered.add(meat);
        carryFamily = lastFamily;
        continue;
      }
    }
    const split = plain(turn.text).match(/\buna\s+de\s+([a-z]+)\s+y\s+otra\s+de\s+([a-z]+)/);
    if (split && lastFamily) {
      const first = meatIn(split[1]);
      const second = meatIn(split[2]);
      if (first && second) {
        fresh.length = 0;
        fresh.push({ family: lastFamily, qty: 1, meat: first }, { family: lastFamily, qty: 1, meat: second });
        ordered.add(first); ordered.add(second);
      }
    }
    if (!fresh.length) continue;
    if (replacing) {
      for (const part of fresh) {
        const at = parts.findIndex((row) => row.family === part.family && row.meat === part.meat);
        if (at >= 0) parts[at] = part;
        else if (!parts.some((row) => row.family === part.family)) parts.push(part);
      }
      replacing = false;
      continue;
    }
    for (const part of fresh) {
      const same = parts.find((row) => row.family === part.family && row.meat === part.meat);
      if (same) same.qty = Math.max(same.qty, part.qty);
      else parts.push(part);
    }
  }
  for (const meat of ordered) leaked.delete(meat);
  return { parts, leaked };
}

/** Dish-name tokens taken from the catalog. A stop word may not be one of these. */
function catalogSpeechTokens(menu: any[]): Set<string> {
  const groups = new Map<string, string[][]>();
  for (const item of menu) {
    const id = String(item?.squareCatalogObjectId || item?.id || "");
    const tokens = plain(`${item?.name || ""} ${item?.id || ""}`).split(" ").filter((word) => word.length >= 4 && !/^\d/.test(word));
    const list = groups.get(id) || [];
    list.push(tokens);
    groups.set(id, list);
  }
  const freq = new Map<string, number>();
  const commons = new Map<string, string[]>();
  for (const [id, lists] of groups) {
    if (!lists.length) continue;
    const common = [...new Set(lists[0].filter((token) => lists.every((list) => list.includes(token))))];
    commons.set(id, common);
    for (const token of common) freq.set(token, (freq.get(token) || 0) + 1);
  }
  const speech = new Set<string>();
  for (const common of commons.values()) {
    for (const token of common) {
      speech.add(token);
      speech.add(token.endsWith("s") ? token.slice(0, -1) : `${token}s`);
    }
  }
  return speech;
}

const DRINK_LOCATOR = /\b(?:next to|beside|other than|al lado de|junto a)\b/;

function locatesDish(text: string, speech: string): boolean {
  const at = text.search(DRINK_LOCATOR);
  if (at < 0 || !speech) return false;
  return text.slice(at).split(" ").slice(0, 8).includes(speech);
}

function inStockItem(item: any): boolean {
  return item?.soldOut !== true && item?.available !== false && item?.unavailable !== true;
}

/** Drinks that share the landmark's non-unique name tokens. The flavor word is whatever is left. */
function frescaFamily(menu: any[], item: any): any[] {
  if (!item || !inStockItem(item)) return [];
  const tokens = plain(item.name || "").split(" ").filter((word) => word.length >= 4 && !/^\d/.test(word));
  const drinks = menu.filter((row) => row?.id && inStockItem(row) && (isDrinkProduct(String(row.name || "")) || /sq-drink/.test(String(row.id))));
  const shared = tokens.filter((token) => drinks.some((row) => row.id !== item.id && plain(row.name || "").split(" ").includes(token)));
  if (!shared.length) return [item];
  return drinks.filter((row) => shared.every((token) => plain(row.name || "").split(" ").includes(token)));
}

function flavorToken(item: any, family: any[]): string {
  const tokens = plain(item?.name || "").split(" ").filter((word) => word.length >= 4 && !/^\d/.test(word));
  const shared = new Set(tokens.filter((token) => family.some((row) => row.id !== item.id && plain(row.name || "").split(" ").includes(token))));
  return tokens.find((token) => !shared.has(token)) || tokens[0] || "drink";
}

/** A flavor word is a drink-name token that belongs to one in-stock drink. Shared words such as agua are not flavors. */
function drinkFlavorWords(menu: any[]): Set<string> {
  const drinks = menu.filter((row) => row?.id && inStockItem(row) && (isDrinkProduct(String(row.name || "")) || /sq-drink/.test(String(row.id))));
  const freq = new Map<string, number>();
  for (const row of drinks) {
    const tokens = [...new Set(plain(row.name || "").split(" ").filter((word) => word.length >= 4 && !/^\d/.test(word)))];
    for (const token of tokens) freq.set(token, (freq.get(token) || 0) + 1);
  }
  return new Set([...freq.entries()].filter(([, count]) => count === 1).map(([token]) => token));
}

function unnamedDrinkCount(turns: Turn[], menu: any[]): number | null {
  const flavors = drinkFlavorWords(menu);
  let count: number | null = null;
  for (const turn of turns) {
    if (turn.speaker !== "caller") continue;
    const text = plain(turn.text);
    const hit = text.match(new RegExp(`\\b(${NUMW})\\s+(?:\\w+\\s+){0,5}(?:drinks?|aguas?)\\b`));
    if (!hit) continue;
    if ([...flavors].some((flavor) => new RegExp(`\\b${flavor}s?\\b`).test(hit[0]))) continue;
    count = numOf(hit[1]) || count;
  }
  return count;
}

function flavorWasOrdered(turns: Turn[], speech: string): boolean {
  if (!speech) return false;
  const re = new RegExp(`\\b${speech}s?\\b`, "g");
  for (const turn of turns) {
    if (turn.speaker !== "caller") continue;
    const text = plain(turn.text);
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) {
      const before = text.slice(Math.max(0, match.index - 30), match.index);
      if (!DRINK_LOCATOR.test(before)) return true;
    }
  }
  return false;
}

function scopedFamily(line: any): string | null {
  return scopedFamilyId(String(line?.itemId || ""));
}

function nounFamily(noun: string): string | null {
  if (/dorad/.test(noun)) return "qd";
  if (/quesadilla/.test(noun)) return "quesadilla";
  if (/taco/.test(noun)) return "taco";
  if (/torta/.test(noun)) return "torta";
  if (/gordita/.test(noun)) return "gordita";
  return null;
}

function optionWords(name: string): string[] {
  return plain(name).split(" ").filter((word) => word.length >= 4);
}

/** Two catalog options can share a spoken word. The one that adds an unspoken word loses. */
function pickSpokenOption(spoken: string, options: string[]): string | null {
  const words = new Set(plain(spoken).split(" ").filter(Boolean));
  const hit = (token: string) => words.has(token) || words.has(`${token}s`) || (token.endsWith("s") && words.has(token.slice(0, -1)));
  const sets = options.map((name) => ({ name, tokens: optionWords(name) }));
  const matched = sets.filter((row) => row.tokens.some(hit));
  if (!matched.length) return null;
  const said = [...new Set(matched.flatMap((row) => row.tokens.filter(hit)))];
  const covers = matched.filter((row) => said.every((token) => row.tokens.includes(token)));
  const pool = covers.length ? covers : matched;
  const extra = (row: { tokens: string[] }) => row.tokens.filter((token) => !hit(token) && !pool.every((other) => other.tokens.includes(token)));
  const tight = pool.filter((row) => extra(row).length === 0);
  const best = (tight.length ? tight : pool).sort((a, b) => a.tokens.length - b.tokens.length || extra(a).length - extra(b).length);
  return best[0]?.name || null;
}

function putMeat(line: any, meat: string, menu: any[]): boolean {
  const item = menu.find((row) => row.id === line.itemId);
  const group = (item?.modifierGroups || []).find((entry: any) => /carne|meat/i.test(String(entry.name || "")) && !/extra|combo/i.test(String(entry.name || "")));
  const names = (group?.options || []).map(oname).filter(Boolean);
  const option = pickSpokenOption(meat, names) || names.find((name: string) => meatIn(plain(name)) === meat);
  if (!group || !option) return false;
  line.modifiers = [...(line.modifiers || []).filter((mod: any) => mod.step !== group.name), { step: group.name, option }];
  return true;
}

function countsIn(text: string): number[] {
  const found: number[] = [];
  for (const word of text.split(" ")) {
    if (NUM[word]) found.push(NUM[word]);
    else if (/^\d+$/.test(word)) found.push(Number(word));
  }
  return found;
}

function meatsIn(text: string): Array<{ at: number; meat: string }> {
  const found: Array<{ at: number; meat: string }> = [];
  for (const [re, key] of MEATS) {
    const global = new RegExp(re.source, "g");
    let match: RegExpExecArray | null;
    while ((match = global.exec(text))) found.push({ at: match.index, meat: key });
  }
  return found.sort((a, b) => a.at - b.at);
}

function catalogSizeCount(menu: any[], family: string): number {
  const items = menu.filter((row) => scopedFamily({ itemId: row.id }) === family);
  const text = (row: any) => plain(`${row.name || ""} ${row.id || ""}`);
  const pounds = new Set(items.map((row) => (text(row).match(/(\d+)\s*lb/) || [])[1]).filter(Boolean));
  if (pounds.size) return pounds.size;
  return new Set(items.map((row) => (text(row).match(/(\d+)\s*oz/) || [])[1]).filter(Boolean)).size;
}

/** A later order of tortillas is not a birria variant. The variant is what was said with the platter, or a short answer to the variant question. */
function birriaVariantText(turns: Turn[], index: number): string {
  const bits: string[] = [];
  const offer = [...turns.slice(0, index)].reverse().find((turn) => turn.speaker === "staff");
  if (offer) bits.push(offer.text);
  for (let cursor = 0; cursor < turns.length; cursor++) {
    const turn = turns[cursor];
    if (turn.speaker !== "caller") continue;
    const text = plain(turn.text);
    if (/\bbirrias?\b/.test(text)) { bits.push(turn.text); continue; }
    const asked = [...turns.slice(0, cursor)].reverse().find((row) => row.speaker === "staff");
    const variantQuestion = !!asked && /\bbirrias?\b/.test(plain(asked.text)) && /\b(?:consome|tortillas?|solo)\b/.test(plain(asked.text));
    if (variantQuestion && text.split(" ").length <= 8 && /\b(?:consome|tortillas?|solo|only)\b/.test(text) && !/\b(?:dos|tres|cuatro|cinco|seis|extra|extras)\b/.test(text)) bits.push(turn.text);
  }
  return bits.join(" ");
}

/** Words that split a family into separate catalog rows. Nothing spoken, or both broth and tortillas, is the consomé-and-tortillas row. */
function variantChoice(menu: any[], family: string, spoken: string): { note: string | null; itemId: string | null } {
  const items = menu.filter((row) => scopedFamily({ itemId: row.id }) === family);
  if (items.length < 2) return { note: null, itemId: items[0]?.id || null };
  const tokensOf = (row: any) => plain(row.name || "").split(" ").filter((word) => word.length >= 4 && !/^\d/.test(word));
  const sets = items.map(tokensOf);
  const shared = new Set(sets[0].filter((token) => sets.every((row) => row.includes(token))));
  const extra = [...new Set(sets.flat())].filter((token) => !shared.has(token) && token !== "solo" && token !== "only");
  const used = new Set<string>();
  const labels: string[] = [];
  for (const token of extra) {
    if (used.has(token)) continue;
    const cluster = extra.filter((other) => sets.every((row) => row.includes(token) === row.includes(other)));
    cluster.forEach((word) => used.add(word));
    labels.push(cluster[0]);
  }
  const both = items.find((row) => {
    const name = plain(row.name || "");
    return /\bconsome\b/.test(name) && /\btortillas?\b/.test(name) && !/\bsolo\b/.test(name) && /\b1\s*lb\b/.test(name);
  }) || items.find((row) => /NHFHDD/.test(String(row.id || "")));
  const said = plain(spoken);
  const chosen = labels.filter((token) => said.includes(token));
  if (chosen.length === 1) {
    const item = items.find((row) => tokensOf(row).includes(chosen[0]) && !labels.some((token) => token !== chosen[0] && tokensOf(row).includes(token)));
    return { note: null, itemId: item?.id || both?.id || null };
  }
  return { note: null, itemId: both?.id || null };
}

/** A spoken meat, drink, or count stays on the dish it was said with. A second copy is not a new order. */
export function applyDishScopedParts(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (!Array.isArray(cart) || !menu?.length) return false;
  type Part = { family: string; meat: string | null; qty: number; deluxe?: boolean; bound?: boolean; itemId?: string; sizeSpoken?: boolean; turn?: number; hold?: boolean };
  const sizeWord = /^(?:grande|large|chica|chico|small|media|medio|half|ounce|onzas?|ounces)$/;
  const nameTokens = (value: string) => plain(value).split(" ").filter((word) => word.length >= 4 && !sizeWord.test(word) && !/^\d/.test(word));
  const frequency = new Map<string, number>();
  for (const item of menu) for (const token of new Set(nameTokens(item.name || ""))) frequency.set(token, (frequency.get(token) || 0) + 1);
  const dishStop = new Set([...frequency.entries()].filter(([, count]) => count >= 30).map(([token]) => token));
  for (const token of catalogSpeechTokens(menu)) dishStop.delete(token);
  const meatOptions = [...new Set(menu.flatMap((item) => (item.modifierGroups || []).filter((group: any) => /carne|meat/i.test(String(group.name || "")) && !/extra|combo/i.test(String(group.name || ""))).flatMap((group: any) => (group.options || []).map((option: any) => plain(typeof option === "string" ? option : option?.name || "")).filter(Boolean))))];
  const heads = new Map<string, Set<string>>();
  for (const name of meatOptions) {
    const words = name.split(" ").filter((word) => word.length >= 4);
    const head = words[0];
    if (!head) continue;
    const set = heads.get(head) || new Set<string>();
    words.forEach((word) => set.add(word));
    heads.set(head, set);
  }
  const wordHeads = new Map<string, number>();
  for (const words of heads.values()) for (const word of words) wordHeads.set(word, (wordHeads.get(word) || 0) + 1);
  const sharedMeatWords = new Set([...wordHeads.entries()].filter(([, count]) => count >= 3).map(([word]) => word));
  const meatLex = new Map<string, string[]>();
  for (const name of meatOptions) {
    const words = name.split(" ").filter((word) => word.length >= 4);
    const head = words[0];
    if (!head) continue;
    const key = meatIn(head) || meatIn(name) || head;
    const tokens = meatLex.get(key) || [];
    for (const word of words) if (!sharedMeatWords.has(word) || word === head) tokens.push(word);
    if (head.startsWith("al") && head.length > 6) tokens.push(head.slice(2));
    meatLex.set(key, [...new Set(tokens)]);
  }
  const scanMeats = (value: string) => {
    const found: Array<{ at: number; meat: string }> = [];
    const words = value.split(" ");
    let cursor = 0;
    for (const word of words) {
      const at = value.indexOf(word, cursor);
      cursor = at + word.length;
      for (const [key, tokens] of meatLex) {
        if (!tokens.some((token) => word === token || word === `${token}s` || (token.endsWith("s") && word === token.slice(0, -1)))) continue;
        if (!found.some((row) => row.at === at && row.meat === key)) found.push({ at, meat: key });
      }
    }
    return found.sort((a, b) => a.at - b.at);
  };
  const itemTokens = (item: any) => plain(`${item.name || ""} ${(item.aliases || []).join(" ")}`).split(" ").filter((word) => word.length >= 4 && !dishStop.has(word) && !sizeWord.test(word) && !/^\d+oz$/.test(word));
  const familyTokenLists = new Map<string, string[][]>();
  for (const item of menu) {
    const family = scopedFamily({ itemId: item.id });
    if (!family) continue;
    const list = familyTokenLists.get(family) || [];
    list.push(itemTokens(item));
    familyTokenLists.set(family, list);
  }
  const familyCommon = new Map<string, Set<string>>();
  for (const [family, lists] of familyTokenLists) {
    const [first, ...rest] = lists;
    familyCommon.set(family, new Set((first || []).filter((token) => rest.every((list) => list.includes(token)))));
  }
  const parts: Part[] = [];
  const locatedLandmarks = new Set<string>();
  let active: string | null = null;
  let offered: { family: string; itemId: string } | null = null;
  let preparada = false;
  const namedDishes = (text: string) => {
    const words = new Set(plain(text).split(" "));
    const has = (token: string) => words.has(token) || words.has(`${token}s`) || (token.endsWith("s") && words.has(token.slice(0, -1)));
    const hits: Array<{ id: string; family: string; extra: number; shared: number; drink: boolean }> = [];
    for (const item of menu) {
      const tokens = itemTokens(item);
      const family = scopedFamily({ itemId: item.id });
      if (!family) continue;
      const common = familyCommon.get(family);
      const pool = common && common.size ? tokens.filter((token) => common.has(token)) : tokens;
      const shared = pool.filter(has);
      if (!shared.length) continue;
      hits.push({ id: item.id, family, extra: tokens.filter((token) => !has(token)).length, shared: shared.length, drink: isDrinkProduct(String(item.name || "")) });
    }
    const kept = hits.filter((hit) => !hits.some((other) => other.id !== hit.id && other.extra < hit.extra && other.shared >= hit.shared));
    const best = new Map<string, { id: string; family: string; extra: number; shared: number; drink: boolean }>();
    for (const hit of kept.length ? kept : hits) {
      const have = best.get(hit.family);
      if (!have || hit.extra < have.extra || (hit.extra === have.extra && hit.shared > have.shared)) best.set(hit.family, hit);
    }
    return [...best.values()];
  };
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    const text = plain(turn.text);
    const named = namedDishes(turn.text);
    if (turn.speaker === "staff") {
      if (named.length === 1) offered = { family: named[0].family, itemId: named[0].id };
      if (/\bpreparad/.test(text) && /\?/.test(turn.text)) {
        const next = turns.slice(i + 1).find((row) => row.speaker === "caller");
        if (next && acceptsReadback(next.text)) preparada = true;
      }
      continue;
    }
    if (isAvailabilityAsk(turn.text)) {
      if (named.length === 1) offered = { family: named[0].family, itemId: named[0].id };
      continue;
    }
    const dishNamed = named.filter((row) => !row.drink);
    if (dishNamed.length) active = [...dishNamed].sort((a, b) => b.shared - a.shared)[0].family;
    const meats = scanMeats(text);
    const counts = countsIn(text);
    const qty = counts.find((count) => count > 1) || counts[0] || 1;
    const deluxe = preparada || /\bpreparad/.test(text);
    const specific = [...dishNamed].sort((a, b) => b.shared - a.shared)[0];
    const markers = dishNamed.map((row) => ({ family: row.family, at: text.indexOf(row.family === "qd" ? "dorad" : row.family) })).filter((row) => row.at >= 0).sort((a, b) => a.at - b.at);
    const conMeat = meats.some((meat) => new RegExp(`\\bcon\\s+${meat.meat}\\b`).test(text));
    const asking = /[?¿]/.test(turn.text);
    const droppedLater = (family: string) => turns.slice(i + 1).some((row) => row.speaker === "caller" && plain(row.text).includes(family) && namedDishes(row.text).some((hit) => hit.family !== family));
    if (markers.length && meats.length && !conMeat && !asking) {
      const grouped = new Map<string, string[]>();
      for (const meat of meats) {
        const marker = [...markers].reverse().find((row) => row.at <= meat.at) || (markers.length === 1 ? markers[0] : undefined);
        if (!marker) continue;
        const list = grouped.get(marker.family) || [];
        list.push(meat.meat);
        grouped.set(marker.family, list);
      }
      for (const [family, list] of grouped) {
        const familyQty = list.length > 1 ? 1 : qty;
        for (const meat of list) parts.push({ family, meat, qty: familyQty, deluxe: family === "qd" && deluxe, bound: grouped.size > 1, turn: i });
      }
      for (const row of named) {
        if (!row.drink || grouped.has(row.family) || !counts.length) continue;
        parts.push({ family: row.family, meat: null, qty: counts[counts.length - 1] || 1, itemId: row.id, sizeSpoken: spokenSizeWords(turn.text).length > 0 });
      }
    } else if (meats.length >= 2 && active && !conMeat && !asking && meats[0].meat !== meats[1].meat) {
      for (const meat of meats.slice(0, 2)) parts.push({ family: active, meat: meat.meat, qty: 1, deluxe: active === "qd" && deluxe, bound: true, turn: i });
    } else if (meats.length === 1 && specific?.family && !conMeat && !asking) {
      parts.push({ family: specific.family, meat: meats[0].meat, qty, deluxe: specific.family === "qd" && deluxe, turn: i });
    } else if (meats.length === 1 && active && qty > 1 && !conMeat && !asking && parts.some((part) => part.family === active && part.meat === meats[0].meat)) {
      parts.push({ family: active, meat: meats[0].meat, qty, deluxe: active === "qd" && deluxe, turn: i });
    } else if (!meats.length && counts.length === 1 && counts[0] <= 10 && text.split(" ").length <= 8 && offered && !locatesDish(text, offered.family) && (offered.family === "birria" || (isDrinkProduct(String(menu.find((row) => row.id === offered.itemId)?.name || "")) && !droppedLater(offered.family))) && !/^no\b/.test(text) && !named.some((row) => row.family !== offered.family)) {
      parts.push({ family: offered.family, meat: null, qty: counts[0] || 1, itemId: offered.itemId, sizeSpoken: spokenSizeWords(turn.text).length > 0, turn: i });
      offered = null;
    } else if (!meats.length && named.length === 1 && named[0].drink && (counts.length || locatesDish(text, named[0].family)) && text.includes(named[0].family) && !droppedLater(named[0].family)) {
      const located = locatesDish(text, named[0].family);
      const family = frescaFamily(menu, menu.find((row) => row.id === named[0].id) || { id: named[0].id, name: named[0].family });
      const others = family.filter((row) => row.id !== named[0].id);
      const counted = unnamedDrinkCount(turns.slice(0, i + 1), menu);
      const drinkQty = located ? (counted || counts[counts.length - 1] || 1) : (counts[counts.length - 1] || 1);
      if (located && others.length === 1) {
        const sibling = others[0];
        parts.push({ family: flavorToken(sibling, family), meat: null, qty: drinkQty, itemId: sibling.id, sizeSpoken: spokenSizeWords(turn.text).length > 0 });
        if (!flavorWasOrdered(turns, named[0].family)) locatedLandmarks.add(named[0].id);
      } else if (located && others.length >= 2) {
        parts.push({ family: named[0].family, meat: null, qty: drinkQty, itemId: named[0].id, hold: true, sizeSpoken: spokenSizeWords(turn.text).length > 0 });
      } else {
        parts.push({ family: named[0].family, meat: null, qty: drinkQty, itemId: named[0].id, sizeSpoken: spokenSizeWords(turn.text).length > 0 });
      }
    }
    offered = null;
  }
  if (preparada) for (const part of parts) if (part.family === "qd") part.deluxe = true;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part.meat || part.qty < 2) continue;
    const earlier = parts.slice(0, i).filter((row) => row.family === part.family && row.bound && row.meat);
    const sum = earlier.reduce((total, row) => total + row.qty, 0);
    if (sum === part.qty && earlier.some((row) => row.meat !== part.meat)) {
      for (const row of earlier) if (row.meat !== part.meat) row.meat = null;
    }
  }
  let changed = false;
  const seen = new Set<string>();
  for (const part of parts) {
    const key = `${part.family}:${part.itemId || ""}:${part.meat || ""}:${part.qty}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (part.itemId) {
      const callerText = part.family === "birria" ? birriaVariantText(turns, part.turn ?? 0) : "";
      const variant = part.family === "birria" ? variantChoice(menu, part.family, callerText) : { note: null, itemId: part.itemId };
      const sized = part.family !== "birria" && catalogSizeCount(menu, part.family) > 1 && !part.sizeSpoken;
      const notes = [variant.note, sized ? "confirmar tamaño" : null, part.hold ? "confirmar" : null].filter(Boolean);
      const targetId = variant.itemId || part.itemId;
      const existing = cart.find((line) => line.itemId === targetId) || cart.find((line) => part.family && scopedFamily(line) === part.family);
      if (existing) {
        if (part.family === "birria" && variant.itemId && existing.itemId !== variant.itemId) { existing.itemId = variant.itemId; changed = true; }
        if (part.hold && part.qty && Number(existing.quantity) !== part.qty) { existing.quantity = part.qty; changed = true; }
        if (part.family === "birria" && /NHFHDD/.test(String(variant.itemId || existing.itemId || ""))) {
          const kept = (existing.elviNotes || []).filter((note: string) => note !== "confirmar" && note !== "confirmar tamaño");
          if (kept.length !== (existing.elviNotes || []).length) {
            if (kept.length) existing.elviNotes = kept;
            else delete existing.elviNotes;
            changed = true;
          }
        } else if ((existing.elviNotes || []).includes("confirmar tamaño")) {
          existing.elviNotes = (existing.elviNotes || []).filter((note: string) => note !== "confirmar tamaño");
          if (!existing.elviNotes.length) delete existing.elviNotes;
          changed = true;
        }
        for (const note of notes) if (!(existing.elviNotes || []).includes(note)) {
          existing.elviNotes = [...(existing.elviNotes || []), note];
          changed = true;
        }
        continue;
      }
      const item = menu.find((row) => row.id === (variant.itemId || part.itemId));
      if (!item) continue;
      cart.push({ itemId: item.id, quantity: part.qty, modifiers: [], ...(notes.length ? { elviNotes: notes } : {}) });
      changed = true;
      continue;
    }
    const lines = cart.filter((line) => scopedFamily(line) === part.family);
    if (part.meat && lines.some((line) => meatOfLine(line) === part.meat)) {
      const same = lines.filter((line) => meatOfLine(line) === part.meat);
      const host = same[0];
      if (host && part.qty > 1 && (Number(host.quantity) || 1) === 1 && same.length === 1) {
        host.quantity = part.qty;
        changed = true;
      }
      const saidRegular = turns.some((row) => {
        if (row.speaker !== "caller" || !/\bregular(?:es)?\b/.test(plain(row.text))) return false;
        const spoken = plain(row.text);
        const at = spoken.search(/\bregular/);
        const before = spoken.slice(0, at);
        const dishes = [...before.matchAll(/\b(dorad\w*|quesadillas?|tacos?|tortas?|gorditas?|burritos?|cocas?|horchatas?|sodas?|aguas?|menudos?|fajitas?)\b/g)];
        const last = dishes[dishes.length - 1]?.[1] || "";
        if (/^dorad/.test(last)) return true;
        if (!last && /\bdorad/.test(spoken)) return true;
        return /^quesadilla/.test(last) && (!part.meat || scanMeats(spoken).some((hit) => hit.meat === part.meat));
      });
      if (part.deluxe && !saidRegular) {
        const regulars = same.filter((line) => /regular/i.test(String(line.itemId || "")));
        if (regulars.length && same.some((line) => /deluxe|preparada/i.test(String(line.itemId || "")))) {
          for (const extra of regulars) {
            const at = cart.indexOf(extra);
            if (at >= 0) cart.splice(at, 1);
          }
          changed = true;
        }
      }
      const styleOf = (line: any) => {
        const blob = (line.modifiers || []).map((mod: any) => String(mod.option || "")).join(" ");
        if (/taquer|street|\(TST\)/i.test(blob)) return "street";
        if (/harina|flour/i.test(blob)) return "flour";
        if (/deluxe|preparada/i.test(blob)) return "deluxe";
        if (/regular/i.test(blob)) return "regular";
        if (/comal|homemade|\(QCO\)|\(TCO\)/i.test(blob)) return "comal";
        return "";
      };
      const twins = same.filter((line) => styleOf(line) === styleOf(same[0]) && (Number(line.quantity) || 1) === part.qty);
      const spokenCopies = parts.filter((row) => row.family === part.family && row.meat === part.meat && row.qty === part.qty).length;
      if (twins.length > spokenCopies && part.qty > 1) {
        for (const extra of twins.slice(spokenCopies)) {
          const at = cart.indexOf(extra);
          if (at >= 0) cart.splice(at, 1);
        }
        changed = true;
      }
      const other = parts.find((row) => row.family === part.family && row.turn === part.turn && row.meat && row.meat !== part.meat);
      if (host && other?.meat && part.deluxe && (Number(host.quantity) || 1) === 2 && !lines.some((line) => meatOfLine(line) === other.meat)) {
        host.quantity = 1;
        const clone = structuredClone(host);
        clone.quantity = 1;
        if (putMeat(clone, other.meat, menu)) { cart.push(clone); changed = true; }
      }
      continue;
    }
    const misplaced = part.bound && part.meat && lines.find((line) => {
      const meat = meatOfLine(line);
      return !!meat && meat !== part.meat && parts.some((other) => other.turn === part.turn && other.family !== part.family && other.meat === meat);
    });
    if (misplaced && part.meat && putMeat(misplaced, part.meat, menu)) { changed = true; continue; }
    if (!part.meat || !part.deluxe) continue;
    const host = lines.find((line) => meatOfLine(line) === part.meat && (Number(line.quantity) || 1) > 1);
    const other = parts.find((row) => row.family === part.family && row.turn === part.turn && row.meat && row.meat !== part.meat);
    if (host && other?.meat && (Number(host.quantity) || 1) === 2 && !lines.some((line) => meatOfLine(line) === other.meat)) {
      host.quantity = 1;
      const clone = structuredClone(host);
      clone.quantity = 1;
      if (putMeat(clone, other.meat, menu)) { cart.push(clone); changed = true; }
    }
  }
  for (let i = cart.length - 1; i >= 0; i--) {
    const family = scopedFamily(cart[i]);
    const meat = meatOfLine(cart[i]);
    if (!family || !meat) continue;
    const wanted = parts.some((part) => part.family === family && part.meat === meat);
    const sameDish = (left: string, right: string) => (left === "qd" && right === "quesadilla") || (left === "quesadilla" && right === "qd");
    const boundElsewhere = parts.some((part) => part.bound && part.family !== family && part.meat === meat && !sameDish(part.family, family));
    if (boundElsewhere && !wanted) { cart.splice(i, 1); changed = true; }
  }
  for (const line of cart) {
    const meat = meatOfLine(line);
    if (!meat) continue;
    const item = menu.find((row) => row.id === line.itemId);
    const group = (item?.modifierGroups || []).find((entry: any) => /carne|meat/i.test(String(entry.name || "")) && !/extra|combo/i.test(String(entry.name || "")));
    const selected = (line.modifiers || []).find((mod: any) => mod.step === group?.name);
    const names = (group?.options || []).map(oname).filter(Boolean);
    if (!selected || !names.length) continue;
    const spoken = turns.filter((row) => row.speaker === "caller" && scanMeats(plain(row.text)).some((hit) => hit.meat === meat)).map((row) => row.text).join(" ");
    if (!spoken) continue;
    const picked = pickSpokenOption(`${meat} ${spoken}`, names);
    if (!picked || picked === selected.option || meatIn(plain(picked)) !== meat) continue;
    const unspoken = (name: string) => optionWords(name).filter((word) => !plain(`${meat} ${spoken}`).split(" ").includes(word)).length;
    if (unspoken(picked) >= unspoken(String(selected.option || ""))) continue;
    selected.option = picked;
    changed = true;
  }
  const spokenLines = new Map<string, { count: number; meats: Set<string> }>();
  for (const part of parts) {
    if (!part.family || !part.meat) continue;
    const row = spokenLines.get(part.family) || { count: 0, meats: new Set<string>() };
    row.count += 1;
    row.meats.add(part.meat);
    spokenLines.set(part.family, row);
  }
  const mentionsFamily = (text: string, family: string) => family === "qd" ? /\bdorad/.test(text) : new RegExp(`\\b${family}s?\\b`).test(text);
  const saidWithFamily = (family: string, meat: string) => {
    let active: string | null = null;
    for (const turn of turns) {
      if (turn.speaker !== "caller") continue;
      const text = plain(turn.text);
      const named = [...text.matchAll(/\b(dorad\w*|quesadillas?|tacos?|tortas?|gorditas?|burritos?|birrias?|menudos?|fajitas?|moles?|platillos?|horchatas?)\b/g)].map((match) => match[1]);
      if (named.some((word) => mentionsFamily(word, family) || (family === "qd" && /dorad/.test(word)))) active = family;
      else if (named.length) active = named[0];
      const inScope = named.some((word) => mentionsFamily(word, family) || (family === "qd" && /dorad/.test(word))) || (!named.length && active === family);
      if (inScope && scanMeats(text).some((hit) => hit.meat === meat)) return true;
    }
    return false;
  };
  for (const [family, spoken] of spokenLines) {
    const lines = cart.filter((line) => scopedFamily(line) === family);
    if (!spoken.count || lines.length <= spoken.count) continue;
    for (let i = cart.length - 1; i >= 0; i--) {
      if (scopedFamily(cart[i]) !== family) continue;
      const meat = meatOfLine(cart[i]);
      if (!meat || spoken.meats.has(meat) || saidWithFamily(family, meat)) continue;
      const spokenForAnotherDish = parts.some((part) => part.family !== family && part.meat === meat);
      if (!spokenForAnotherDish) continue;
      cart.splice(i, 1);
      changed = true;
    }
  }
  for (const id of locatedLandmarks) {
    if (!cart.some((line) => line.itemId !== id && /agua-fresca/i.test(String(line.itemId || "")))) continue;
    const at = cart.findIndex((line) => line.itemId === id);
    if (at >= 0) { cart.splice(at, 1); changed = true; }
  }
  for (const line of cart) {
    if (!/NHFHDD/.test(String(line.itemId || ""))) continue;
    const kept = (line.elviNotes || []).filter((note: string) => note !== "confirmar");
    if (kept.length === (line.elviNotes || []).length) continue;
    if (kept.length) line.elviNotes = kept;
    else delete line.elviNotes;
    changed = true;
  }
  return changed;
}

/** A meat that appears only inside a refused availability question does not stay on the cart. Nothing else is deleted by phrase. */
export function reconcileAcceptedDishParts(cart: any[], turns: Turn[], _menu: any[]): boolean {
  if (!Array.isArray(cart)) return false;
  const { leaked } = acceptedParts(turns);
  let changed = false;
  for (let i = cart.length - 1; i >= 0; i--) {
    const meat = meatOfLine(cart[i]);
    if (meat && leaked.has(meat)) { cart.splice(i, 1); changed = true; }
  }
  return changed;
}

/** Drop cart lines for a declined availability ask ("¿tiene tacos dorados?" → "No"). "Quería eso" is not a reorder. */
export function dropDeclinedAsk(cart: any[], turns: Turn[]): boolean {
  if (!Array.isArray(cart)) return false;
  const asks = declinedAsks(turns);
  let changed = false;
  if (asks.length) for (let i = cart.length - 1; i >= 0; i--) if (asks.some((a) => a.line.test(String(cart[i]?.itemId || "")))) { cart.splice(i, 1); changed = true; }
  if (dropDeclinedOffers(cart, turns)) changed = true;
  return changed;
}
/** Live: an add on the question turn, or on a later "quería eso", never rings the declined dish. */
export function stripDeclinedAskAdds(acts: any[], text: string, asks: AskDish[]): boolean {
  if (!Array.isArray(acts) || !asks?.length) return false;
  const reorder = asks.some((a) => a.text.test(text) && !isAvailabilityAsk(text) && ASK_ORDER.test(text));
  if (reorder) return false;
  let changed = false;
  for (let i = acts.length - 1; i >= 0; i--) {
    const a = acts[i];
    if ((a?.type === "add_item" || a?.type === "update_item") && asks.some((d) => d.line.test(String(a.itemId || "")))) { acts.splice(i, 1); changed = true; }
  }
  return changed;
}
/** Tacos Dorados the caller never asked for ("dorados", "flautas", "crispy rolled") next to plain tacos of that meat are a phantom. */
export function dropUnsaidDorados(cart: any[], turns: Turn[]): boolean {
  const caller = plain(turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" "));
  if (/\b(?:dorad[oa]s?|flautas?|rolled|crispy)\b/.test(caller)) return false;
  let changed = false;
  for (let i = cart.length - 1; i >= 0; i--) { const l = cart[i]; if (!/^sq-tacos-dorados-/.test(String(l.itemId))) continue;
    const m = meatOfLine(l); if (cart.some((x) => kindOfLine(x) === "taco" && (!m || meatOfLine(x) === m))) { cart.splice(i, 1); changed = true; } }
  return changed;
}
/** Live: an add/update action carrying a meat the caller just negated drops that meat (Elvi then asks which). */
export function noNegatedMeat(r: any, input: any) {
  const neg = negatedMeats(String(input?.transcript || "")); if (!neg.length || !Array.isArray(r?.actions)) return r;
  let hit = false;
  const actions = r.actions.map((a: any) => { if (!a || !Array.isArray(a.modifiers)) return a;
    const mods = a.modifiers.filter((m: any) => { const k = meatIn(plain(m.option)); const bad = !!k && neg.includes(k) && /carne|meat/i.test(String(m.step || m.groupName || "")); if (bad) hit = true; return !bad; });
    return mods.length === a.modifiers.length ? a : { ...a, modifiers: mods }; });
  return hit ? { ...r, actions } : r;
}

// aaron1 (CA2217937, Oct 30 7:57 PM ET, English pickup): "two flour steak quesadilla deluxe, sour cream on the side … rice and beans
// on the side" → staff "combo of rice and beans". Elvi put Con Frijoles in the quesadillas, never rang the sour cream on the side
// or the rice-and-beans side.
const RICE_BEANS = /\b(?:rice\s+(?:and|&|n)\s+beans|beans\s+(?:and|&)\s+rice|arroz\s+y\s+frijol(?:es)?|frijoles\s+y\s+arroz)\b/i;
/** Beans/rice only ever said as "rice and beans" are the side, not a filling. */
export function beansOnlyAsSide(text: string): boolean {
  const p = String(text || "").toLowerCase();
  return RICE_BEANS.test(p) && !/\b(?:with|con)\s+(?:(?:beans|frijol(?:es)?)(?!\s+(?:and|&|y)\s+(?:rice|arroz))|(?:rice|arroz)(?!\s+(?:and|&|n|y)\s+(?:beans|frijol)))\b/i.test(p);
}
export function applyRiceBeansSide(cart: any[], turns: Turn[], menu: any[]): boolean {
  const said = turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" . ");
  if (!RICE_BEANS.test(said) || !beansOnlyAsSide(said)) return false;
  // staff said none / caller declined → nothing
  if (turns.some((t) => t.speaker === "staff" && /\b(?:no\s+(?:tenemos|hay)\s+arroz|no\s+rice|out\s+of\s+rice)\b/i.test(t.text))) return false;
  let changed = false;
  for (const l of cart) { if (!/^sq-(?:quesadilla|qd|taco|gordita|burrito|torta)-/.test(String(l.itemId))) continue;
    const before = (l.modifiers || []).length; l.modifiers = (l.modifiers || []).filter((m: any) => !/^\*\*Con (?:Frijoles|Arroz)\b/i.test(String(m.option))); if (l.modifiers.length !== before) changed = true; }
  const agreed = turns.some((t) => t.speaker === "staff" && RICE_BEANS.test(t.text)) || /\b(?:on the side|aparte|de lado)\b/i.test(said);
  const hasSide = cart.some((l) => /^sq-sides-|^sq-combo-/.test(String(l.itemId)) || (l.modifiers || []).some((m: any) => /COMBO Sides|ET Side/i.test(String(m.step))));
  const side = menu.find((m) => /^sq-sides-arroz-rice/.test(m.id));
  if (agreed && !hasSide && side) {
    const g = (side.modifierGroups || [])[0]; const opt = (g?.options || []).map(oname).find((o: string) => /^Arroz - Rice and Frijole/i.test(o));
    if (opt) { cart.push({ itemId: side.id, quantity: 1, modifiers: [{ step: g.name, option: opt }] }); changed = true; }
  }
  return changed;
}
/** "sour cream on the side": deluxe already includes crema → a note on that line; without deluxe → the EXTRA SIDE Crema. */
export function applyCremaOnSide(cart: any[], turns: Turn[], menu: any[]): boolean {
  const t = turns.find((x) => x.speaker === "caller" && /\b(?:sour\s*cream|crema)\b[^.?]{0,20}\b(?:on\s+the\s+side|aparte|a\s+un\s+lado|de\s+lado)\b/i.test(x.text));
  if (!t) return false;
  const food = cart.filter((l) => /^sq-(?:quesadilla|qd|taco|gordita|burrito|torta|tostada|sope)/.test(String(l.itemId)));
  if (!food.length) return false;
  let changed = false;
  for (const l of food) {
    if ((l.elviNotes || []).some((n: string) => /crema.*(?:aparte|side)/i.test(n)) || (l.modifiers || []).some((m: any) => /EXTRA SIDE Crema/i.test(m.option))) continue;
    if ((l.modifiers || []).some((m: any) => /^DELUXE/i.test(m.option))) { l.elviNotes = [...(l.elviNotes || []), "crema / sour cream aparte (on the side)"]; changed = true; continue; }
    const g = groups(menu, l.itemId).find((g) => (g.options || []).some((o: any) => /EXTRA SIDE Crema/i.test(oname(o))));
    if (g) { l.modifiers = [...(l.modifiers || []), { step: g.name, option: (g.options || []).map(oname).find((o: string) => /EXTRA SIDE Crema/i.test(o)) }]; changed = true; }
  }
  return changed;
}
// alicia1 (CA8fe34d24, Nov 6 ~2:53 PM ET): "a side of rice and beans" / "the small, it comes together"
// is the combined rice-and-beans side. It is not a quesadilla, so it must not open Comal/Harina/Taquera
// or land as Quesadilla Comal + frijoles, and it is not the rice-only side.
export const SIDE_RB = "sq-sides-arroz-rice-and-frijole-beans-I5HNHW"; // ONLINE I5HNHWWJJ2QRQST6A3WAK6FG, small
export const SIDE_RB_GRANDE = "sq-sides-grande-arroz-rice-frijoles-beans-OTJKZV"; // ONLINE OTJKZVP2FHVBRCTBEO7MB76V
export const SIDE_RICE_ONLY = "sq-sides-arroz-rice-26S6E6";
const RB_SEPARATE = /\bsides?\s+of\s+rice\b[^.]{0,80}\bsides?\s+of\s+(?:the\s+)?(?:refried\s+)?beans\b|\bsides?\s+of\s+(?:the\s+)?(?:refried\s+)?beans\b[^.]{0,80}\bsides?\s+of\s+rice\b|\borden\s+de\s+arroz\b[^.]{0,50}\borden\s+de\s+frijoles\b/i;
const RB_PHRASE = /\b(?:(?:a|an|the|un|una)\s+)?(?:side|sides|orden|order)\s+(?:of|de)\s+(?:the\s+|el\s+|la\s+)?(?:rice\s+(?:and|&|n)\s+beans|beans\s+(?:and|&)\s+rice|arroz\s+y\s+frijoles|frijoles\s+y\s+arroz)\b|\b(?:rice\s+(?:and|&|n)\s+beans|arroz\s+y\s+frijoles)\b[^.]{0,28}\b(?:on\s+the\s+side|aparte|de\s+lado)\b|\b(?:on\s+the\s+side|aparte|de\s+lado)\b[^.]{0,28}\b(?:rice\s+(?:and|&|n)\s+beans|arroz\s+y\s+frijoles)\b|\bSides\s+Arroz-Rice\s+and\s+Frijole-Beans\b|\bSides\s+GRANDE\s+Arroz-Rice\b/i;
const SHELL_Q = /\b(?:comal|harina|flour|taquer[oa]s?|street|homemade)\b/i;
/** A side of rice and beans (one plate). Null for two separate sides, or for rice/beans said only as a filling. */
export function combinedRiceBeansSide(text: string, lastStaff = ""): { grande: boolean } | null {
  const t = String(text || "");
  if (RB_SEPARATE.test(t)) return null;
  const phrase = RB_PHRASE.test(t);
  const staff = String(lastStaff || "");
  const sizeAsk = /\b(?:rice|arroz)\b/i.test(staff) && /\b(?:beans|frijol)/i.test(staff)
    && /\b(?:small|large|chic[ao]|grande)\b/i.test(staff) && /\b(?:\bor\b|\bo\b)/i.test(staff);
  const sizeAns = /\b(?:small|large|chic[ao]|grande|regular)\b/i.test(t) || /\bcomes?\s+together\b/i.test(t) || /\bvienen?\s+juntos\b/i.test(t);
  if (!phrase && !(sizeAsk && sizeAns && !/\b(?:quesadillas?|tacos?|burritos?|tortas?|gorditas?)\b/i.test(t))) return null;
  const saidSmall = /\b(?:small|chic[ao]|regular|comes?\s+together|vienen?\s+juntos)\b/i.test(t);
  const saidLarge = /\b(?:large|grande)\b/i.test(t) && !saidSmall;
  return { grande: saidLarge };
}
/** The open Comal/Harina/Taquera question was opened by a rice-and-beans side, and this turn does not name a shell. */
export function riceBeansSideNotShell(history: Array<{ role?: string; text?: string }> | undefined, text: string, lastStaff = ""): boolean {
  if (SHELL_Q.test(text) && /\b(?:quesadillas?|tacos?)\b/i.test(text)) return false;
  if (/\b(?:comal|harina|flour|taquer[oa]s?|street|homemade)\b/i.test(text)) return false;
  if (combinedRiceBeansSide(text, lastStaff)) return true;
  const prev = [...(history || [])].reverse().find((h) => h?.role === "customer" || h?.role === "user");
  return !!combinedRiceBeansSide(String(prev?.text || ""), "");
}
const beansQuesadillaOrdered = (turns: Turn[]) => turns.some((t) => t.speaker === "caller"
  && /\bquesadillas?\b/i.test(t.text) && /\b(?:frijoles|beans|refritos)\b/i.test(t.text)
  && !/\b(?:side|sides|orden|order)\s+(?:of|de)\s+(?:the\s+)?(?:rice|arroz)\b/i.test(t.text));
const isRiceOnlySide = (id: string) => id === SIDE_RICE_ONLY || (/26S6E6/i.test(id) && !/frijole|I5HNHW|OTJKZV/i.test(id));
const shellReply = (reply: string) => /\?\s*$/.test(reply) && /comal/i.test(reply) && /harina|taquer|flour|street/i.test(reply);
/** This turn's adds: a side of rice and beans never becomes a quesadilla shell or the rice-only side. */
export function guardRiceBeansSide(r: any, text: string, lastStaff: string, cart: any[], language?: string) {
  const hit = combinedRiceBeansSide(text, lastStaff);
  if (!hit || !r) return r;
  const prevAsked = shellReply(String(lastStaff || ""));
  const orderedShell = SHELL_Q.test(text) && /\bquesadillas?\b/i.test(text) && !/\b(?:fried|dorad)/i.test(text);
  const acts = (Array.isArray(r.actions) ? r.actions : []).filter((a: any) => {
    if (a?.type !== "add_item" && a?.type !== "update_item") return true;
    const id = String(a.itemId || "");
    if (/^sq-quesadilla-/i.test(id) && !/dorada|zzav3l|t5stuh/i.test(id) && !orderedShell) return false;
    if (isRiceOnlySide(id)) return false;
    return true;
  });
  const id = hit.grande ? SIDE_RB_GRANDE : SIDE_RB;
  const have = (cart || []).some((l) => l?.itemId === SIDE_RB || l?.itemId === SIDE_RB_GRANDE) || acts.some((a: any) => a?.itemId === id);
  if (!have) acts.push({ type: "add_item", itemId: id, quantity: 1, modifiers: [], readback: hit.grande ? "large rice and beans" : "rice and beans" });
  const reply = String(r.reply || "");
  const en = language !== "es";
  const next = shellReply(reply) && !prevAsked
    ? (en ? `${hit.grande ? "Large rice and beans" : "Rice and beans"}. Anything else?` : "Arroz y frijoles. ¿Algo más?")
    : reply;
  return acts === r.actions && next === reply ? r : { ...r, actions: acts, reply: next };
}
/** After the call: ring the combined side, drop the rice-only misread and a beans-only quesadilla shell. */
export function applyCombinedRiceBeansSide(cart: any[], turns: Turn[]): boolean {
  let any = false, grande = false, saidSmall = false;
  turns.forEach((t, i) => {
    if (t.speaker !== "caller") return;
    const staff = [...turns.slice(0, i)].reverse().find((x) => x.speaker === "staff")?.text || "";
    const hit = combinedRiceBeansSide(t.text, staff);
    if (!hit) return;
    any = true;
    if (hit.grande) grande = true;
    if (/\b(?:small|chic[ao]|regular|comes?\s+together|vienen?\s+juntos)\b/i.test(t.text)) saidSmall = true;
  });
  if (!any) return false;
  if (saidSmall) grande = false;
  const id = grande ? SIDE_RB_GRANDE : SIDE_RB;
  let changed = false;
  const separateBeans = turns.some((t) => t.speaker === "caller" && /\bsides?\s+of\s+(?:the\s+)?(?:refried\s+)?beans\b/i.test(t.text) && !RB_PHRASE.test(t.text));
  const keepBeansQ = beansQuesadillaOrdered(turns);
  for (let i = cart.length - 1; i >= 0; i--) {
    const l = cart[i]; const lid = String(l.itemId || "");
    if (isRiceOnlySide(lid) || (lid === SIDE_RB || lid === SIDE_RB_GRANDE) && lid !== id) { cart.splice(i, 1); changed = true; continue; }
    if (!separateBeans && /sides-frijoles-beans-FK2O6W|FK2O6W/i.test(lid)) { cart.splice(i, 1); changed = true; continue; }
    if (keepBeansQ || !/^sq-quesadilla-/i.test(lid) || /dorada|zzav3l|t5stuh/i.test(lid)) continue;
    const opts = (l.modifiers || []).map((m: any) => String(m.option)).join(" ");
    if (/frijol|bean/i.test(opts) && !meatOfLine(l)) { cart.splice(i, 1); changed = true; }
  }
  if (!cart.some((l) => l.itemId === id)) {
    cart.push({ itemId: id, quantity: 1, modifiers: [], readback: grande ? "large rice and beans" : "rice and beans" });
    changed = true;
  }
  return changed;
}
/** Live: same guard on the model turn. */
export function liveRiceBeansSide(r: any, input: any) {
  const h: any[] = input?.history || [];
  const lastStaff = String([...h].reverse().find((x) => x?.role === "assistant")?.text || "");
  return guardRiceBeansSide(r, String(input?.transcript || ""), lastStaff, input?.cart || [], input?.language);
}

/** Live: "rice and beans" in the turn never becomes a Con Frijoles / Con Arroz filling. */
export function noRiceBeansFilling(r: any, input: any) {
  const tx = String(input?.transcript || ""); if (!beansOnlyAsSide(tx) || !Array.isArray(r?.actions)) return r;
  let hit = false;
  const actions = r.actions.map((a: any) => { if (!Array.isArray(a?.modifiers)) return a; const ms = a.modifiers.filter((m: any) => !/^\*\*Con (?:Frijoles|Arroz)\b/i.test(String(m.option))); if (ms.length !== a.modifiers.length) hit = true; return { ...a, modifiers: ms }; });
  if (!hit) return r;
  return { ...r, actions, reply: String(r.reply || "").replace(/,?\s*with (?:beans|rice)(?=,|\.)/gi, "") };
}
/** Live: staff already answered which combo / staff picked the dish, and the cart has the dish with its choices → no re-ask. */
export function noReaskAnswered(r: any, input: any) {
  const reply = String(r?.reply || ""); if (!reply.trim().endsWith("?") || (r?.actions || []).length) return r;
  const h: any[] = input?.history || []; const lastStaff = String([...h].reverse().find((x) => x.role === "assistant")?.text || "");
  const staffTurns = h.filter((x: any) => x.role === "assistant").map((x: any) => String(x.text || "")).join(" ");
  const cart: any[] = input?.cart || []; const en = input?.language === "en"; const ack = { ...r, reply: en ? "Okay." : "Muy bien." };
  // "Which combo? Tacos, Quesadillas…" after staff said "the combo rice and beans"
  if (/\b(?:which|qu[eé]|cu[aá]l)\s+combo\b/i.test(reply) && RICE_BEANS.test(staffTurns + " " + lastStaff)) return ack;
  // re-asking tortilla / meat for a dish whose every cart line already has both
  const asks = reply.match(/\b(quesadillas?|tacos?|gorditas?|tortas?|burritos?)\b/i); if (!asks) return r;
  const re = new RegExp(`^sq-${asks[1].toLowerCase().replace(/s$/, "")}`);
  const lines = cart.filter((l) => re.test(String(l.itemId))); if (!lines.length) return r;
  // robert1: a burrito has no tortilla step — its meat alone answers "Burrito: Bistec, Cabeza…?"
  const noTort = /^burrito/i.test(asks[1]);
  const done = lines.every((l) => (noTort || (l.modifiers || []).some((m: any) => /tortilla|shell|options/i.test(String(m.step)) && !/salsa|deluxe/i.test(String(m.step)))) && (l.modifiers || []).some((m: any) => /carne|meat/i.test(String(m.step)) && meatIn(plain(String(m.option)))));
  if (done && /\b(?:what meat|qu[eé] carne|how many|cu[aá]nt[oa]s|comal|harina|taquer|bistec,|or\b)/i.test(reply) && !/\b(?:another|otra|more|m[aá]s)\b/i.test(String(input?.transcript || ""))) return ack;
  return r;
}

// braulio1 (CA690aaab, Oct 30 8:48 PM ET, Spanish staff-answered pickup): "dos tortas de tripas bien doradas … solas, la verdura
// aparte", "dos tacos, tres tacos chicos de bistec", "una orden de arroz … ¿chica o grande? Chica".
const DISH_KIND: Array<[RegExp, RegExp]> = [[/\btortas?\b/, /^sq-torta-/], [/\bhuaraches?\b|\bguaraches?\b/, /^sq-huarache-/], [/\bgorditas?\b/, /^sq-gordita-/],
  [/\bsopes?\b/, /^sq-sope/], [/\bburritos?\b/, /^sq-burrito-/], [/\btacos?\b/, /^sq-taco-/], [/\bquesadillas?\b/, /^sq-quesadilla-|^sq-qd-/]];
const kindRe = (p: string) => { let best: [number, RegExp] | null = null; for (const [w, id] of DISH_KIND) { const m = p.match(w); if (m && (!best || (m.index || 0) < best[0])) best = [m.index || 0, id]; } return best?.[1] || null; };
const meatOpt = (l: any) => (l.modifiers || []).map((m: any) => meatIn(plain(m.option))).find(Boolean) || null;
/** "torta/taco de tripa bien dorada" — dorada cooks the meat: never a Quesadilla Dorada; it's the note "tripa bien dorada". */
export function applyMeatBienDorada(cart: any[], turns: Turn[]): boolean {
  let changed = false;
  for (const t of turns) { if (t.speaker !== "caller") continue; const p = plain(t.text);
    for (const m of p.matchAll(/\b(tortas?|tacos?|huaraches?|guaraches?|gorditas?|sopes?|burritos?)\s+de\s+([a-z]+?)s?\s+(?:bien\s+)?dorad[oa]s?\b/g)) {
      const meat = meatIn(m[2]); const kid = kindRe(m[1]); if (!meat || !kid) continue;
      const saidQd = turns.some((x) => x.speaker === "caller" && /\bquesadillas?\s+dorad|\bqd\b|\bdoradas?\s+de\b|^\W*(?:unas?\s+|\d+\s+|dos\s+|tres\s+)?doradas?\b/.test(plain(x.text)));
      if (!saidQd) for (let i = cart.length - 1; i >= 0; i--) if (/^sq-qd-/.test(cart[i].itemId) && meatOpt(cart[i]) === meat) { cart.splice(i, 1); changed = true; }
      const note = `${meat} bien dorada`;
      for (const l of cart) if (kid.test(l.itemId) && meatOpt(l) === meat && !(l.elviNotes || []).includes(note)) { l.elviNotes = [...(l.elviNotes || []), note]; changed = true; }
    } }
  return changed;
}
/** "solas" / "la verdura aparte" said about the dish of this or the previous caller turn: plain (no Queso upgrade nobody said) + note. */
export function applySolasVerduraAparte(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false; const callers = turns.filter((t) => t.speaker === "caller");
  callers.forEach((t, k) => { const p = plain(t.text);
    const aparte = /\b(?:verduras?|vegetales|toppings?|veggies)\s+(?:por\s+)?(?:aparte|separado|on the side)\b|\baparte\s+la\s+verdura\b/.test(p);
    const solas = /\bsol[ao]s\b|\bsol[ao]\b(?!\s+(?:arroz|frijol))/.test(p);
    if (!aparte && !solas) return;
    const kid = kindRe(p) || (callers[k - 1] && kindRe(plain(callers[k - 1].text))); if (!kid) return;
    for (const l of cart) { if (!kid.test(l.itemId)) continue;
      if (aparte && !(l.elviNotes || []).includes("verdura aparte")) { l.elviNotes = [...(l.elviNotes || []), "verdura aparte"]; changed = true; }
      if (solas && !callers.some((c) => /\bqueso\b|\bcheese\b/.test(plain(c.text)))) {
        const g = groups(menu, l.itemId).find((g) => (g.options || []).map(oname).some((o: string) => /^\(QTO\) Queso Torta/.test(o)));
        const plainOpt = g && (g.options || []).map(oname).find((o: string) => /^\(TO\) Torta$/.test(o));
        if (plainOpt) { const ms = (l.modifiers || []).map((m: any) => /^\(QTO\)/.test(m.option) ? { ...m, option: plainOpt } : m); if (JSON.stringify(ms) !== JSON.stringify(l.modifiers)) { l.modifiers = ms; changed = true; } }
        l.elviNotes = (l.elviNotes || []).filter((n: string) => !/^confirmar \(B\) Torta Carne/.test(n) || !meatOpt(l));
      } }
  });
  return changed;
}
/** "dos tacos, tres tacos chicos de bistec" — the last count said for that dish+meat in the turn wins (and the staff readback agrees). */
export function applySpokenCount(cart: any[], turns: Turn[]): boolean {
  let changed = false;
  for (const t of turns) { if (t.speaker !== "caller") continue; const p = plain(t.text);
    const hits = [...p.matchAll(new RegExp(`\\b(${NUMW})\\s+(tacos?|tortas?|quesadillas?|gorditas?|sopes?|huaraches?)\\b((?:\\s+(?!(?:${NUMW})\\b)[a-z]+)*)`, "g"))];
    if (hits.length < 2) continue;
    const last = hits[hits.length - 1]; const meat = meatIn(last[3]); const kid = kindRe(last[2]); const n = numOf(last[1]);
    if (!meat || !kid || !n || !hits.slice(0, -1).some((h) => kindRe(h[2])?.source === kid.source && !meatIn(h[3]))) continue;
    const ls = cart.filter((l) => kid.test(l.itemId) && meatOpt(l) === meat); if (ls.length !== 1 || ls[0].quantity === n) continue;
    const later = turns.slice(turns.indexOf(t) + 1).filter((x) => x.speaker === "caller").some((x) => kindRe(plain(x.text))?.source === kid.source && meatIn(plain(x.text)) === meat);
    if (!later) { ls[0].quantity = n; changed = true; }
  }
  return changed;
}
type ModelQty = { itemId: string; option?: string; before: number; after: number };
function modelAlreadyApplied(turn: Turn, line: any): boolean {
  const recs = ((turn as Turn & { modelQty?: ModelQty[] }).modelQty) || [];
  return recs.some((rec) => {
    if (String(rec.itemId || "") !== String(line.itemId || "") || !(rec.after > rec.before)) return false;
    if (Number(line.quantity) < rec.after) return false;
    const said = rec.option ? meatIn(rec.option) : null;
    return !said || said === meatOfLine(line);
  });
}
function choiceName(choice: any): string {
  return typeof choice === "string" ? choice : String(choice?.name || "");
}
function choiceId(choice: any): string {
  return typeof choice === "string" ? "" : String(choice?.id || "");
}
function catalogTokens(value: string): string[] {
  return plain(value).split(" ").filter((word) => word.length >= 4);
}
function drinkItem(item: any): boolean {
  const category = plain(String(item?.category || ""));
  return category === "drinks" || category === "drink" || category === "bebidas" || category === "bebida";
}
function meatGroup(group: any): boolean {
  const name = String(group?.name || "");
  return /carne|meat/i.test(name) && !/salsa|tortilla|extra/i.test(name);
}
function dishWord(item: any, language: "es" | "en"): string {
  const source = language === "en" ? (item?.name || item?.nameEs || "") : (item?.nameEs || item?.name || "");
  return plain(source).split(" ").find((word) => word.length > 2) || "item";
}
function lineFamily(item: any): string {
  const id = String(item?.id || "");
  if (/^sq-taco-/.test(id) && !/dorados/.test(id)) return "taco";
  if (/quesadilla/.test(id)) return "quesadilla";
  if (/^sq-torta-/.test(id)) return "torta";
  if (/enchilada/.test(id)) return "enchilada";
  if (/gordita/.test(id)) return "gordita";
  if (/burrito/.test(id)) return "burrito";
  if (/sope/.test(id)) return "sope";
  if (/huarache/.test(id)) return "huarache";
  return "";
}
function meatRank(name: string, saidMeat: string): number {
  const spoken = plain(name).split(" ").flatMap((word) => [word, ...compoundForms(word)]).join(" ");
  if (meatIn(spoken) !== saidMeat) return 0;
  const tokens = plain(name.split("/")[0]).replace(/^\d+\s*x\s+/, "").split(" ").filter((word) => word.length > 2);
  const extra = tokens.filter((word) => meatIn([word, ...compoundForms(word)].join(" ")) !== saidMeat);
  return extra.length ? 1 : 2;
}
function genderWord(dish: string): string {
  const plural = /s$/.test(dish);
  const stem = plural ? dish.replace(/s$/, "") : dish;
  const feminine = /a$/.test(stem);
  if (plural) return feminine ? "otras" : "otros";
  return feminine ? "otra" : "otro";
}
function meatWord(option: string, language: "es" | "en"): string {
  const side = language === "en" && option.includes("/") ? option.split("/")[1] : option.split("/")[0];
  return plain(side).split(" ").find((word) => word.length > 2) || plain(side);
}
function statedTortilla(text: string, item: any): { step: string; option: string; optionId: string } | null {
  const spoken = plain(text);
  const want = /\bharina\b|\bflour\b/.test(spoken) ? /harina|flour/i
    : /\bcomal\b|\bhomemade\b/.test(spoken) ? /comal|homemade/i
    : /\btaquer|\bstreet\b/.test(spoken) ? /taquer|street/i
    : null;
  if (!want) return null;
  const hits: Array<{ step: string; option: string; optionId: string }> = [];
  for (const group of item?.modifierGroups || []) {
    const step = String(group?.name || "");
    if (!/tortilla/i.test(step) || /salsa|carne|meat/i.test(step)) continue;
    for (const choice of group.options || []) {
      const option = choiceName(choice);
      if (want.test(option)) hits.push({ step, option, optionId: choiceId(choice) });
    }
  }
  return hits.length === 1 ? hits[0] : null;
}
/** "Otra de bistec" / "another steak" repeats the most recent food, same item and style, with that meat option. */
export function repeatLastFood(cart: any[], text: string, menu: any[], language: "es" | "en"): { reply: string; rest: string } | null {
  const request = peelAnother(text);
  if (!request) return null;
  if (request.cancel) return { reply: "Ok.", rest: request.rest };
  const said = request.said;
  const ask = language === "en"
    ? `Another ${said} of which dish?`
    : `¿Otra de ${said} de cuál platillo?`;
  const foods = [...(cart || [])].reverse().filter((line) => {
    const item = (menu || []).find((row) => row?.id === line?.itemId);
    return item && !drinkItem(item);
  });
  const last = request.dish ? foods.find((line) => lineFamily((menu || []).find((row) => row?.id === line?.itemId)) === request.dish) : foods[0];
  if (!last || !request.meat) return { reply: ask, rest: request.rest };
  const item = (menu || []).find((row) => row?.id === last.itemId);
  const matches: Array<{ step: string; option: string; optionId: string; rank: number }> = [];
  for (const group of item?.modifierGroups || []) {
    if (!meatGroup(group)) continue;
    for (const choice of group.options || []) {
      const name = choiceName(choice);
      const rank = meatRank(name, request.meat);
      if (!rank) continue;
      matches.push({ step: String(group.name || ""), option: name, optionId: choiceId(choice), rank });
    }
  }
  const best = Math.max(0, ...matches.map((match) => match.rank));
  const top = matches.filter((match) => match.rank === best);
  const already = top.filter((match) => (last.modifiers || []).some((mod: any) => mod.step === match.step && meatIn(plain(mod.option)) === request.meat));
  const chosen = already[0] || (top.length === 1 ? top[0] : null);
  if (!chosen) return { reply: ask, rest: request.rest };
  const copy = JSON.parse(JSON.stringify(last));
  copy.quantity = 1;
  delete copy.lineId;
  copy.modifiers = (copy.modifiers || []).filter((mod: any) => mod.step !== chosen.step);
  copy.modifiers.push({ step: chosen.step, option: chosen.option, ...(chosen.optionId ? { optionId: chosen.optionId } : {}) });
  const tortilla = statedTortilla(text, item);
  if (tortilla) {
    copy.modifiers = copy.modifiers.filter((mod: any) => mod.step !== tortilla.step);
    copy.modifiers.push({ step: tortilla.step, option: tortilla.option, ...(tortilla.optionId ? { optionId: tortilla.optionId } : {}) });
  }
  cart.push(copy);
  const dish = dishWord(item, language);
  const meat = meatWord(chosen.option, language);
  const one = genderWord(dish);
  return { reply: language === "en" ? `Ok, another ${meat} ${dish}, right?` : `Ok, ${one} ${dish} de ${meat}, ¿verdad?`, rest: request.rest };
}
/** "Seis tacos de pastor" changes the pastor line only. It does not copy that count onto another meat. */
export function applyLineScopedQuantity(cart: any[], turns: Turn[]): boolean {
  let changed = false;
  const lead = "mas|more|another|otros|otras|otra|otro";
  const extra = "mas|more|plus|another|otros|otras|otra|otro";
  const re = new RegExp(`\\b(?:(${lead})\\s+)?(${NUMW})\\s+(?:(${extra})\\s+)?(tacos?|tortas?|quesadillas?|gorditas?|sopes?|huaraches?)\\b(?:\\s+(?:de\\s+|of\\s+)?(?:taquer\\w*|comal|harina|street|normal\\w*)){0,3}(?:\\s+(${extra}))?\\s+(?:de|of)\\s+([a-z]+)(?:\\s+(${extra}))?`, "g");
  for (const turn of turns) {
    if (turn.speaker !== "caller") continue;
    const text = plain(turn.text);
    if (/^(?:nada mas|algo mas|nothing more|anything else)$/.test(text)) continue;
    if (meatSplitCounts(turn.text).length < 2) for (const match of text.matchAll(re)) {
      const rest = text.slice((match.index || 0) + match[0].length).trim();
      if (/^(?:y|con|and)\b/.test(rest)) continue;
      const qty = numOf(match[2]);
      const trailing = !!match[7];
      const additive = !!(match[1] || match[3] || match[5] || (trailing && !rest));
      const kind = kindRe(match[4]);
      const meat = meatIn(match[6]);
      if (!qty || !kind || !meat) continue;
      const lines = cart.filter((line) => kind.test(String(line.itemId || "")) && meatOfLine(line) === meat);
      if (lines.length !== 1) continue;
      if (additive) {
        if (modelAlreadyApplied(turn, lines[0])) continue;
        lines[0].quantity = (Number(lines[0].quantity) || 0) + qty;
      } else if (!trailing && Number(lines[0].quantity) !== qty) lines[0].quantity = qty;
      else continue;
      changed = true;
    }
  }
  return changed;
}
const SIZE_WORD = /^\W*(?:la\s+|el\s+|una?\s+)?(chic[ao]|small|peque[nñ][ao]|regular|grande|large|big)\b/;
/** "¿chica o grande?" → "Chica": the open Sides line gets the catalog size option (chica/small = regular, grande = GRANDE). */
export function applySideSize(cart: any[], turns: Turn[], menu: any[]): boolean {
  let changed = false;
  turns.forEach((t, i) => { if (t.speaker !== "caller") return; const m = plain(t.text).match(SIZE_WORD); if (!m) return;
    const ask = turns.slice(Math.max(0, i - 2), i).reverse().find((x) => x.speaker === "staff");
    if (!ask || !/\b(?:chic[ao]|small|regular)\b[^?]*\b(?:o|or)\b[^?]*\b(?:grande|large)\b/.test(plain(ask.text))) return;
    const said = plain(ask.text) + " " + turns.slice(Math.max(0, i - 4), i).map((x) => plain(x.text)).join(" ");
    const l = [...cart].reverse().find((l) => /^sq-sides-/.test(l.itemId) && !(l.modifiers || []).length && (/arroz|rice/.test(said) || /frijol|beans/.test(said)));
    const item = l && menu.find((x) => x.id === l.itemId); if (!item) return;
    const g = (item.modifierGroups || [])[0]; if (!g) return; const opts: string[] = (g.options || []).map(oname); const big = /grande|large|big/.test(m[1]);
    const rice = /arroz|rice/.test(said), beans = /frijol|beans/.test(said);
    const o = opts.find((o) => (big ? /^GRANDE/i.test(o) : !/^GRANDE/i.test(o)) && (rice && beans ? /rice/i.test(o) && /beans/i.test(o) : rice ? /rice/i.test(o) && !/beans/i.test(o) : /beans/i.test(o) && !/rice/i.test(o)));
    if (o) { l.modifiers = [{ step: g.name, option: o }]; changed = true; }
  });
  return changed;
}
/** Live: bare "Chica"/"Grande" answering "¿chica o grande?" about the side just rung → set its size, never "Not added". */
export function liveSideSize(r: any, input: any) {
  const tx = plain(String(input?.transcript || "")); const m = tx.match(SIZE_WORD); if (!m || tx.split(" ").length > 4) return r;
  const h: any[] = input?.history || []; const lastStaff = plain(String([...h].reverse().find((x) => x.role === "assistant")?.text || ""));
  if (!/\b(?:chic[ao]|small|regular)\b[^?]*\b(?:o|or)\b[^?]*\b(?:grande|large)\b/.test(lastStaff)) return r;
  if ((r?.actions || []).some((a: any) => a.type === "add_item" || a.type === "update_item")) return r;
  const cart: any[] = input?.cart || []; const l = [...cart].reverse().find((l) => /^sq-sides-/.test(String(l.itemId))); if (!l) return r;
  const item = (input?.menu || input?.resolverMenu || []).find((x: any) => x.id === l.itemId); const g = item?.modifierGroups?.[0]; if (!g) return r;
  const big = /grande|large|big/.test(m[1]); const rice = /arroz|rice/.test(lastStaff), beans = /frijol|beans/.test(lastStaff);
  const opts: string[] = (g.options || []).map(oname);
  const o = opts.find((o) => (big ? /^GRANDE/i.test(o) : !/^GRANDE/i.test(o)) && (rice && beans ? /rice/i.test(o) && /beans/i.test(o) : rice ? /rice/i.test(o) && !/beans/i.test(o) : beans ? /beans/i.test(o) && !/rice/i.test(o) : true));
  if (!o) return r; const en = input?.language === "en";
  return { ...r, actions: [{ type: "update_item", itemId: l.itemId, quantity: l.quantity || 1, modifiers: [{ step: g.name, option: o }] }], reply: en ? `${big ? "Large" : "Small"}. Anything else?` : `${big ? "Grande" : "Chica"}. ¿Algo más?` };
}

// christopher1 (CAdd2004, Oct 31 10:07 AM ET): "¿con pata o sin pata?" → "Sin patas." rang the Con Pata option; "quesadilla de
// tripo" (STT for tripa) rang Bistec. daniela1 (CA1acb74): "al lado chiles de los toreados con cebolla" + staff "¿Cebolla y chiles
// asados?" → "Sí" never rang Extras Cebolla y Chiles Asados.
const said = (turns: Turn[], who: string) => turns.filter((t) => t.speaker === who).map((t) => plain(t.text)).join(" | ");
/** Caller chose no pata: "sin pata(s)", or "regular"/"normal" answering "¿con pata o …?". Never when the caller said "con pata". */
export function callerSinPata(turns: Turn[]): boolean {
  const c = said(turns, "caller"); if (/\bcon (?:la )?patas?\b/.test(c) && !/\bsin (?:la )?patas?\b/.test(c)) return false;
  if (/\bsin (?:la )?patas?\b/.test(c)) return !/\bcon (?:la )?patas?\b/.test(c.replace(/\b(?:no|sin)\b[^|]*?\bcon (?:la )?patas?\b/g, ""));
  return turns.some((t, i) => t.speaker === "caller" && /^(?:la |el )?(?:regular|normal|sencillo)\b/.test(plain(t.text))
    && /\bcon (?:la )?patas?\b[^?]*\b(?:o|or)\b/.test(plain([...turns.slice(Math.max(0, i - 2), i)].reverse().find((x) => x.speaker === "staff")?.text || "")));
}
const CON_PATA = /con pata|extra pata|beef feet/i;
const fixMenudoMods = (mods: any[], menuItem: any) => {
  const g = (menuItem?.modifierGroups || []).find((g: any) => (g.options || []).some((o: any) => CON_PATA.test(oname(o))));
  const reg = g && (g.options || []).map(oname).find((o: string) => /menudo/i.test(o) && !CON_PATA.test(o));
  let hit = false; const out = (mods || []).filter((m: any) => { if (CON_PATA.test(String(m.option))) { hit = true; return false; } return true; });
  if (hit && reg && g && !out.some((m: any) => m.step === g.name)) out.unshift({ step: g.name, option: reg });
  return { mods: out, hit };
};
export function applyMenudoSinPata(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (!callerSinPata(turns)) return false; let changed = false;
  for (const l of cart) { if (!/menudo/i.test(String(l.itemId))) continue;
    if (/con-pata/i.test(String(l.itemId))) { const reg = menu.find((m) => /^sq-menudo-/.test(m.id) && /menudo/i.test(m.id) && !/con-pata/.test(m.id)); if (reg) { l.itemId = reg.id; changed = true; } }
    const r = fixMenudoMods(l.modifiers, menu.find((m) => m.id === l.itemId)); if (r.hit) { l.modifiers = r.mods; changed = true; } }
  return changed;
}
/** STT "tripo"/"tripita(s)" = tripa. */
export const fixTripaStt = (s: string) => String(s || "").replace(/\btrip(?:o|os|itas?)\b/giu, "tripa");
const DISH_RE = /\b(?:quesadillas?|tacos?|tortas?|gorditas?|sopes?|huaraches?|burritos?)\b/;
/** The caller named exactly one meat for a q/taco line ("quesadilla de tripo") but the line has another, never-said meat → that meat. */
export function applySaidMeat(cart: any[], turns: Turn[], menu: any[]): boolean {
  const c = plain(fixTripaStt(turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" "))).replace(/\bsalsa (?:de )?asada\b|\bchiles? asad[oa]s?\b/g, " "); let changed = false;
  if (!DISH_RE.test(c)) return false;
  const saidMeats = new Set(MEATS.filter(([re]) => re.test(c)).map(([, k]) => k)); if (saidMeats.size !== 1) return false;
  const want = [...saidMeats][0];
  for (const l of cart) { if (!kindOfLine(l)) continue; const m = (l.modifiers || []).find((x: any) => /carne|meat/i.test(String(x.step))); if (!m) continue;
    const k = meatIn(plain(String(m.option))); if (!k || k === want || saidMeats.has(k)) continue;
    const g = (menu.find((x) => x.id === l.itemId)?.modifierGroups || []).find((g: any) => g.name === m.step);
    const o = (g?.options || []).map(oname).find((o: string) => meatIn(plain(o)) === want);
    if (o) { m.option = o; changed = true; } else { l.elviNotes = [...(l.elviNotes || []), want]; changed = true; } }
  return changed;
}
const ASADOS_CALLER = /\b(?:chiles?|chilitos?)\b[^|]*\b(?:toread(?:it)?[oa]s?|asad(?:it)?[oa]s?)\b|\b(?:toread(?:it)?[oa]s?|asad(?:it)?[oa]s?)\b[^|]*\b(?:cebollas?|cebollitas?)\b|\bcebollas? y chiles?\b/; // "chilitos asaditos" is the same extra as "cebolla y chiles asados"
const ASADOS_STAFF = /\bcebollas? y chiles? asados\b|\b(?:chiles )?toreados\b/;
const YES = YES_LIST;
export const asadosSideSaid = (turns: Turn[]) => turns.some((t, i) => t.speaker === "caller" && (ASADOS_CALLER.test(plain(t.text))
  || (/\bcebollitas?|\bcebollas?\b/.test(plain(t.text)) && /\bchil(?:es?|itos?)\b/.test(plain(t.text)) && turns.slice(i + 1, i + 3).some((x) => x.speaker === "staff" && /\bchiles? asados?\b|\basados?\b|\btoreados?\b/.test(plain(x.text)))) // david-qco1
  || (YES.test(plain(t.text)) && ASADOS_STAFF.test(plain([...turns.slice(Math.max(0, i - 2), i)].reverse().find((x) => x.speaker === "staff")?.text || "")))));
const hasAsados = (cart: any[]) => cart.some((l) => (l.modifiers || []).some((m: any) => /cebolla y chiles asados/i.test(String(m.option))));
export function applyAsadosSide(cart: any[], turns: Turn[], menu: any[]): boolean {
  if (hasAsados(cart) || !asadosSideSaid(turns)) return false;
  const ex = menu.find((m) => (m.modifierGroups || []).some((g: any) => /^extras options$/i.test(g.name) && (g.options || []).some((o: any) => /^cebolla y chiles asados$/i.test(oname(o)))));
  if (!ex) return false;
  // andres-qco1: "seis paquetitos de chiles y cebolla asada" → qty 6
  let qty = 1; for (const t of turns) { if (t.speaker !== "caller") continue; const m = plain(t.text).match(new RegExp(`\\b(${NUMW})\\s+(?:(?:paquet(?:it)?[oe]s|ordenes|ordenitas?|orders?|bolsitas?)\\s+)?(?:de\\s+)?(?:chil(?:es|itos?)|cebollas?|cebollitas?)\\b`)); if (m && numOf(m[1]) > 1 && numOf(m[1]) <= 12) qty = numOf(m[1]); }
  cart.push({ itemId: ex.id, quantity: qty, modifiers: [{ step: "Extras options", option: "Cebolla y Chiles Asados" }] }); return true;
}
/** Live: same three repairs on the turn's add/update actions (menu = input.menu). */
export function liveChristopher(r: any, input: any) {
  const menu: any[] = input?.menu || input?.resolverMenu || []; const h: any[] = input?.history || [];
  const turns: Turn[] = [...h.map((x: any) => ({ speaker: x.role === "assistant" ? "staff" : "caller", text: String(x.text || "") })), { speaker: "caller", text: String(input?.transcript || "") }];
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; if (!menu.length) return r;
  const lines = acts.filter((a) => a.type === "add_item" || a.type === "update_item");
  const tmp = lines.map((a) => ({ itemId: a.itemId, modifiers: (a.modifiers || []).map((m: any) => ({ ...m })) }));
  const turnOnly: Turn[] = turns.slice(-3);
  const ch = applyMenudoSinPata(tmp, turns, menu) || false; const ch2 = applySaidMeat(tmp, turnOnly, menu);
  if (ch || ch2) tmp.forEach((t, i) => { lines[i].itemId = t.itemId; lines[i].modifiers = t.modifiers; });
  const lastTwo = turns.slice(-3); const cartNow = [...(input?.cart || []), ...tmp];
  if (asadosSideSaid(lastTwo) && !hasAsados(cartNow)) { const add: any[] = []; if (applyAsadosSide(add, lastTwo, menu)) return { ...r, actions: [...acts, { type: "add_item", ...add[0] }] }; }
  return ch || ch2 ? { ...r, actions: acts } : r;
}

// hominy1 (CAa025cf, Oct 31 10:21 AM ET): "un menudo con maíz de pozole" = menudo with hominy (a note), never a Pozole dish.
const HOMINY = /\bmenudos?\b[^|]{0,40}?\bcon (?:el |la )?(?:maiz(?: de pozole)?|pozole|hominy)\b|\bmenudo with hominy\b/;
const POZOLE_DISH = /\b(?:una?|dos|tres|\d+|orden(?:es)? de|order of)\s+(?:de )?pozoles?\b(?! con)|\bpozole (?:rojo|verde|blanco)\b/;
export const hominyOnMenudo = (text: string) => HOMINY.test(plain(text));
export function applyMenudoHominy(cart: any[], turns: Turn[]): boolean {
  const c = said(turns, "caller"); if (!HOMINY.test(c)) return false;
  const dishSaid = POZOLE_DISH.test(c.replace(new RegExp(HOMINY.source, "g"), " "));
  let changed = false;
  if (!dishSaid) for (let i = cart.length - 1; i >= 0; i--) if (/^sq-pozole-/.test(String(cart[i].itemId))) { cart.splice(i, 1); changed = true; }
  const m = cart.find((l) => /menudo/i.test(String(l.itemId)));
  if (m && !(m.elviNotes || []).some((n: string) => /maiz|maíz|hominy/i.test(n))) { m.elviNotes = [...(m.elviNotes || []), "con maíz de pozole (hominy)"]; changed = true; }
  return changed;
}
// dayana2 (CAa2bf38): staff "¿preparadas o normales?" / "¿Tres?" rang a 2nd REGULAR QD twin of the DELUXE bistec pair.
const QD_REG = /^sq-qd-.*regular/i, QD_DLX = /^sq-qd-.*(?:deluxe|preparada)/i;
const callerSaidNormalQd = (c: string) => /\b(?:normal(?:es)?|regular(?:es)?|sencillas?|sin preparar|plain)\b/.test(c);
const qdMeat = (l: any) => meatIn(plain((l.modifiers || []).filter((m: any) => /carne|meat/i.test(String(m.step))).map((m: any) => m.option).join(" ")));
export function dropQdRegularTwin(cart: any[], turns: Turn[]): boolean {
  if (callerSaidNormalQd(said(turns, "caller"))) return false; let changed = false;
  for (let i = cart.length - 1; i >= 0; i--) { const l = cart[i]; if (!QD_REG.test(String(l.itemId))) continue;
    if (cart.some((d) => d !== l && QD_DLX.test(String(d.itemId)) && qdMeat(d) === qdMeat(l))) { cart.splice(i, 1); changed = true; } }
  return changed;
}
/** Live: no Pozole add on a "menudo con maíz de pozole" turn; no REGULAR QD add twinning a rung DELUXE one unless the caller said normal. */
export function liveHominyQd(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; if (!acts.length) return r;
  const tx = String(input?.transcript || ""); const cart: any[] = input?.cart || [];
  const out = acts.filter((a) => {
    if (a.type === "add_item" && /^sq-pozole-/.test(String(a.itemId)) && hominyOnMenudo(tx) && !POZOLE_DISH.test(plain(tx).replace(new RegExp(HOMINY.source, "g"), " "))) return false;
    if (a.type === "add_item" && QD_REG.test(String(a.itemId)) && !callerSaidNormalQd(plain(tx))
      && [...cart, ...acts.filter((x) => x !== a)].some((d) => QD_DLX.test(String(d.itemId)) && qdMeat(d) === qdMeat(a))) return false;
    return true; });
  return out.length === acts.length ? r : { ...r, actions: out };
}

// menudo3 (CA435752, Oct 31 11:34 AM ET): "tres menudos, dos con pata" + staff "y uno regular, ¿verdad?" → "Sí" rang
// 3 con pata + 2 more con pata. The caller's total N with M con pata = M con pata + (N−M) regular, one line each.
const MENUDO_TOTAL = new RegExp(`\\b(${NUMW}) menudos?\\b`), PATA_N = new RegExp(`\\b(${NUMW}) (?:de |con )?(?:con )?pata\\b`);
const REG_N = new RegExp(`\\b(${NUMW}) (?:regular(?:es)?|normal(?:es)?|sencillos?|sin pata)\\b`);
export function menudoSplit(turns: Turn[]): { total: number; pata: number; reg: number } | null {
  const c = said(turns, "caller"); const t = c.match(MENUDO_TOTAL); if (!t) return null; const total = numOf(t[1]);
  const after = c.slice((t.index || 0) + t[0].length); const p = after.match(PATA_N) || c.match(PATA_N); if (!p) return null; const pata = numOf(p[1]);
  if (!(total >= 2 && pata >= 1 && pata < total)) return null;
  let reg = 0; const r = after.match(REG_N); if (r) reg = numOf(r[1]);
  else turns.forEach((x, i) => { if (x.speaker === "staff" && REG_N.test(plain(x.text)) && /\bmenudo|regular|normal|sin pata/.test(plain(x.text))) {
    const nx = turns.slice(i + 1, i + 3).find((y) => y.speaker === "caller"); if (nx && YES.test(plain(nx.text))) reg = numOf(plain(x.text).match(REG_N)![1]); } });
  return reg && pata + reg === total ? { total, pata, reg } : null;
}
export function applyMenudoSplit(cart: any[], turns: Turn[], menu: any[]): boolean {
  const s = menudoSplit(turns); if (!s) return false;
  const lines = cart.filter((l) => /^sq-menudo-/.test(String(l.itemId))); if (!lines.length) return false;
  const isPata = (l: any) => /con-pata/.test(String(l.itemId)) || (l.modifiers || []).some((m: any) => CON_PATA.test(String(m.option)));
  const q = (f: (l: any) => boolean) => lines.filter(f).reduce((a, l) => a + (Number(l.quantity) || 1), 0);
  if (q(isPata) === s.pata && q((l) => !isPata(l)) === s.reg && lines.length <= 2) return false;
  const tort = lines.flatMap((l) => l.modifiers || []).find((m: any) => /tortilla/i.test(String(m.step)) && !/extra/i.test(String(m.step)));
  const pataId = menu.find((m) => /^sq-menudo-con-pata/.test(m.id))?.id || "sq-menudo-con-pata-menudo-32oz-y-tortillas-4-JOVEZG";
  const regId = menu.find((m) => /^sq-menudo-/.test(m.id) && !/con-pata/.test(m.id))?.id || "sq-menudo-menudo-con-tortillas-4-ZSRUX4";
  const at = cart.indexOf(lines[0]); for (let i = cart.length - 1; i >= 0; i--) if (lines.includes(cart[i])) cart.splice(i, 1);
  const tm = tort ? [{ ...tort }] : [];
  cart.splice(at, 0, { itemId: pataId, quantity: s.pata, modifiers: [...tm], readback: `${s.pata} menudo con pata` },
    { itemId: regId, quantity: s.reg, modifiers: [{ step: "Menudo options", option: "Menudo con Tortillas (4)" }, ...tm.map((m) => ({ ...m }))], readback: `${s.reg} menudo regular` });
  return true;
}
// menudo3: staff reading the meat list ("cabeza, carnita, …, buche, lengua, … y birria") rang an "orden de birria"; the
// caller only said "uno de buche". A dish only staff named in a meat-list read is never added.
const LIST_DISHES: Array<[RegExp, RegExp]> = [[/\bbirrias?\b/, /^sq-birria/], [/\bmenud(?:o|os|ito|itos)\b/, /^sq-menudo-/], [/\bpozoles?\b/, /^sq-pozole-/]];
const isMeatListRead = (t: Turn) => t.speaker === "staff" && MEATS.filter(([re]) => re.test(plain(t.text))).length >= 5;
export function dropStaffListDish(cart: any[], turns: Turn[]): boolean {
  if (!turns.some(isMeatListRead)) return false; const c = said(turns, "caller"); let changed = false;
  for (const [w, id] of LIST_DISHES) { if (w.test(c)) continue;
    for (let i = cart.length - 1; i >= 0; i--) if (id.test(String(cart[i].itemId))) { cart.splice(i, 1); changed = true; } }
  return changed;
}
// alex2 (CAe64e71, 11:40 AM ET): "dos quesadillas de picadillo … las de picadillo serían de comal" + "otras dos de aceite / ¿Qué viste?
// Preparadas" (= doradas de bistec, preparadas). Elvi: phantom QD regular picadillo, the bistec QD as REGULAR, no extra salsa asada.
/** STT "qué viste" right after a meat ask = "bistec". */
export const fixBistecStt = (s: string) => String(s || "").replace(/\bqu[eé] viste\b/giu, "bistec");
const qcoMeat = (l: any) => /^sq-quesadilla-/.test(String(l.itemId)) && (l.modifiers || []).some((m: any) => /QCO|comal/i.test(String(m.option))) ? meatOfLine(l) : null;
/** QD line twinning a QCO line of the same meat the caller said goes "de comal" → drop the QD. */
export function dropQdComalTwin(cart: any[], turns: Turn[]): boolean { let changed = false;
  const comalMeats = new Set(turns.filter((t) => t.speaker === "caller").map((t) => plain(t.text)).filter((p) => /\bcomal\b/.test(p) && !/\bdorad/.test(p)).map(meatIn).filter(Boolean));
  for (let i = cart.length - 1; i >= 0; i--) { const l = cart[i]; if (kindOfLine(l) !== "qd") continue; const k = qdMeat(l) || meatOfLine(l);
    if (k && comalMeats.has(k) && cart.some((d) => qcoMeat(d) === k)) { cart.splice(i, 1); changed = true; } }
  return changed;
}
const DLX_ID = "sq-qd-quesadilla-dorada-qd-deluxe-preparada-ZZAV3L";
/** Caller said "preparada(s)" and never normal/regular → REGULAR QD lines become DELUXE Preparada. */
export function applyQdPreparada(cart: any[], turns: Turn[]): boolean {
  const c = preparadaWords(said(turns, "caller")); if (!/\bpreparad[ao]s?\b/.test(c) || callerSaidNormalQd(c.replace(/\bpreparad[ao]s? o (?:normal|regular)(?:es)?\b/g, ""))) return false;
  let changed = false;
  for (const l of cart) { if (!QD_REG.test(String(l.itemId)) && !(kindOfLine(l) === "qd" && (l.modifiers || []).some((m: any) => /REGULAR Dorada/i.test(String(m.option))))) continue;
    if (QD_DLX.test(String(l.itemId))) continue;
    l.itemId = DLX_ID; l.modifiers = [{ step: "(QD) Style", option: "(QD) DELUXE Preparada" }, ...(l.modifiers || []).filter((m: any) => !/\(QD\)/.test(String(m.option)))];
    if (l.readback) l.readback = String(l.readback).replace(/regular/i, "deluxe preparada"); changed = true; }
  return changed;
}
// alex2: staff "¿No quieres salsa extra?" → "Sí, por favor, una." → "De la asada, ¿verdad?" → "Sí." = 1 Extras Mild Salsa Asada 2oz.
const SALSA_FLAV: Array<[RegExp, string]> = [[/\basada\b/, "Mild Salsa Asada"], [/\bverde\b/, "Medium Salsa Verde"], [/\broja\b/, "Hot Salsa Roja"], [/\btomate|tomato\b/, "Mild Salsa Tomato"]];
export function extraSalsaSaid(turns: Turn[]): { option: string; qty: number } | null {
  for (let i = 0; i < turns.length; i++) { const p = plain(turns[i].text);
    if (!/\bsalsas? extra\b|\bextra salsa\b|\bsalsa aparte\b/.test(p)) continue;
    const win = turns.slice(i, i + 5); if (!win.some((t) => t.speaker === "caller" && (YES.test(plain(t.text)) || new RegExp(`\\b(${NUMW})\\b`).test(plain(t.text))))) continue;
    if (win.some((t) => t.speaker === "caller" && /^no\b/.test(plain(t.text)))) continue;
    const ws = win.map((t) => plain(t.text)).join(" | "); const f = SALSA_FLAV.find(([re]) => re.test(ws)); if (!f) continue;
    const n = win.filter((t) => t.speaker === "caller").map((t) => plain(t.text).match(new RegExp(`\\b(${NUMW})\\b`))).find(Boolean);
    return { option: `${f[1]} 2oz`, qty: n ? numOf(n[1]) || 1 : 1 }; }
  return null;
}
export function applyExtraSalsa(cart: any[], turns: Turn[]): boolean {
  const s = extraSalsaSaid(turns); if (!s) return false;
  if (cart.some((l) => /^sq-extras-/.test(String(l.itemId)) && (l.modifiers || []).some((m: any) => /salsa/i.test(String(m.option))))) return false;
  if (cart.some((l) => (l.modifiers || []).some((m: any) => /EXTRA .*salsa/i.test(String(m.option)) && /salsa/i.test(s.option.split(" ")[1] || "")))) return false;
  cart.push({ itemId: "sq-extras-mild-salsa-asada-2oz-T6PGNT", quantity: s.qty, modifiers: [{ step: "Extras options", option: s.option }], readback: `${s.qty} salsa extra` }); return true;
}
/** Post-pass bundle for menudo3/alex2. */
export function applyMenudo3Alex2(cart: any[], turns: Turn[], menu: any[]) {
  const t2 = turns.map((t) => ({ ...t, text: fixBistecStt(t.text) }));
  applyMenudoSplit(cart, t2, menu); dropStaffListDish(cart, t2); dropQdComalTwin(cart, t2); applyQdPreparada(cart, t2); applyExtraSalsa(cart, t2);
}
/** Live: never add a birria/menudo/pozole the caller didn't say right after staff read the meat list. */
export function liveMenudo3(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; if (!acts.length) return r;
  const h: any[] = input?.history || []; const lastStaff = [...h].reverse().find((x: any) => x.role === "assistant");
  if (!lastStaff || !isMeatListRead({ speaker: "staff", text: String(lastStaff.text || "") })) return r;
  const tx = plain(String(input?.transcript || ""));
  const out = acts.filter((a) => !(a.type === "add_item" && LIST_DISHES.some(([w, id]) => id.test(String(a.itemId)) && !w.test(tx))));
  return out.length === acts.length ? r : { ...r, actions: out };
}

// luis3 (CA7a1e91, Oct 31 11:43 AM ET): "Tienen, venden tacos de birria" + 3 tacos taqueros de birria rang a phantom
// 1 lb Birria de Chivo; "media docena de tortillas" rang the 12-pack; reply said "Con Pata Menudo" for a regular menudo.
const BIRRIA_IN_DISH = /\b(?:tacos?|quesadillas?|qd|doradas?|tortas?|burritos?|gorditas?|sopes?|huaraches?|consomes?|consome)\s+(?:\w+\s+){0,2}?de\s+birria\b/g;
export function dropBirriaFromDish(cart: any[], turns: Turn[]): boolean {
  const c = said(turns, "caller"); if (!BIRRIA_IN_DISH.test(c)) return false; BIRRIA_IN_DISH.lastIndex = 0;
  if (/\bbirria\b/.test(c.replace(BIRRIA_IN_DISH, " "))) return false;
  if (!cart.some((l) => !/^sq-birria/.test(String(l.itemId)) && (l.modifiers || []).some((m: any) => /birria/i.test(String(m.option))))) return false;
  let changed = false; for (let i = cart.length - 1; i >= 0; i--) if (/^sq-birria/.test(String(cart[i].itemId))) { cart.splice(i, 1); changed = true; }
  return changed;
}
const HALF_DOZEN = /\bmedia docena\b|\bhalf (?:a )?dozen\b|\bseis tortillas\b|\b6 tortillas\b/;
export function applyHalfDozenTortillas(cart: any[], turns: Turn[], menu: any[]): boolean {
  const c = said(turns, "caller"); if (!HALF_DOZEN.test(c) || /\bdocena\b(?! de tortillas)[^|]*/.test(c.replace(/\bmedia docena\b/g, "")) && /\buna docena\b/.test(c)) return false;
  let changed = false;
  for (const l of cart) { const id = String(l.itemId); if (!/^sq-tortillas-12-x-/.test(id) || (Number(l.quantity) || 1) !== 1) continue;
    const pre = id.replace(/^sq-tortillas-12-x-/, "sq-tortillas-6-x-").replace(/-[A-Z0-9]+$/, "-");
    const six = menu.flatMap((m) => [m.id, ...(m.modifierGroups || []).flatMap((g: any) => (g.options || []).map((o: any) => o?.id))]).find((x) => typeof x === "string" && x.startsWith(pre));
    if (!six) continue; l.itemId = six; l.modifiers = (l.modifiers || []).map((m: any) => ({ ...m, option: String(m.option).replace(/^12 x/, "6 x") }));
    if (l.readback) l.readback = String(l.readback).replace(/\b12\b/, "6"); changed = true; }
  return changed;
}
/** Reply naming "Con Pata Menudo" when nothing in the turn's lines is con pata → say the regular menudo. */
export function fixMenudoReply(reply: string, lines: any[]): string {
  const r = String(reply || ""); if (!/con pata menudo/i.test(r)) return r;
  if (lines.some((l) => /con-pata/.test(String(l.itemId)) || (l.modifiers || []).some((m: any) => CON_PATA.test(String(m.option))))) return r;
  if (!lines.some((l) => /^sq-menudo-/.test(String(l.itemId)))) return r;
  if (/¿[^?]*\bo\b[^?]*con pata menudo/i.test(r) || /con pata menudo[^?]*\bo\b[^?]*\?/i.test(r)) return r; // a real "regular o con pata?" question
  return r.replace(/(?:Menudo\s+)?Con Pata Menudo 32oz y Tortillas \(4\)/gi, "Menudo con Tortillas (4)");
}
export function applyLuis3(cart: any[], turns: Turn[], menu: any[]) { dropBirriaFromDish(cart, turns); applyHalfDozenTortillas(cart, turns, menu); }
/** Live: no 1 lb birria added on a "tacos de birria" turn; regular-menudo reply never says con pata. */
export function liveLuis3(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const cart: any[] = input?.cart || [];
  const tx = plain(String(input?.transcript || "")); let out = acts;
  if (BIRRIA_IN_DISH.test(tx)) { BIRRIA_IN_DISH.lastIndex = 0; if (!/\bbirria\b/.test(tx.replace(BIRRIA_IN_DISH, " ")))
    out = acts.filter((a) => !(a.type === "add_item" && /^sq-birria/.test(String(a.itemId)))); }
  BIRRIA_IN_DISH.lastIndex = 0;
  const reply = fixMenudoReply(r?.reply, [...out.filter((a) => a.type === "add_item" || a.type === "update_item"), ...(out.some((a) => /^sq-menudo-/.test(String(a.itemId))) ? [] : cart)]);
  return out === acts && reply === String(r?.reply || "") ? r : { ...r, actions: out, reply };
}

// alan1 (CA0a42f0, Oct 31 12:27 PM ET): "una de bistec y una de pastor" + "otra orden igual" → staff "entonces te tengo |
// dos tortas de bistec y dos tortas de al pastor" (read-back split over two staff turns); Elvi rang 3 bistec + 1 pastor.
// The final staff read-back names each (dish, meat). A count that differs from the caller's is flagged and does not change quantity.
export function finalReadbackPairs(turns: Turn[]): Array<{ id: RegExp; meat: string; qty: number }> {
  let i = -1; turns.forEach((t, j) => { if (t.speaker === "staff" && READBACK.test(plain(t.text))) i = j; }); if (i < 0) return [];
  let txt = plain(turns[i].text); for (let j = i + 1; j < turns.length && turns[j].speaker === "staff"; j++) txt += " " + plain(turns[j].text);
  txt = txt.slice(txt.search(READBACK));
  const re = new RegExp(`\\b(${NUMW})\\s+(?:(?:ordenes|orden) de\\s+)?([a-z]+)?\\s*(?:[a-z]+\\s+)?de\\s+((?:al\\s+)?[a-z]+)`, "g");
  const out: Array<{ id: RegExp; meat: string; qty: number }> = []; let last: RegExp | null = null; let m: RegExpExecArray | null;
  while ((m = re.exec(txt))) { const id = (m[2] && kindRe(m[2])) || last; const meat = meatIn(m[3]); if (!id || !meat) continue; last = id;
    const prev = out.find((o) => o.id === id && o.meat === meat); if (prev) prev.qty += numOf(m[1]); else out.push({ id, meat, qty: numOf(m[1]) }); }
  return out;
}
/** The line's meat from its carne/meat step only (never "Mild Salsa Asada"); "Alpastor" = al pastor. */
const carneOf = (l: any) => { const m = (l.modifiers || []).find((x: any) => /carne|meat|relleno|filling/i.test(String(x.step)));
  return m ? meatIn(plain(String(m.option)).replace(/\balpastor\b/, "al pastor")) : null; };
export function applyReadbackCounts(cart: any[], turns: Turn[]): boolean {
  let changed = false;
  for (const p of finalReadbackPairs(turns)) { if (p.id.source.includes("taco") || p.id.source.includes("quesadilla")) continue; // applyStaffReadback owns tacos/q
    const ls = cart.filter((l) => p.id.test(String(l.itemId)) && carneOf(l) === p.meat); if (!ls.length || !p.qty) continue;
    const sum = ls.reduce((a, l) => a + (Number(l.quantity) || 1), 0);
    const dish = (String(ls[0].itemId).match(/^sq-([a-z]+)/) || [])[1] || "";
    const itemText = (ls[0].modifiers || []).map((m: any) => m.option).join(" ");
    const decided = staffQuantity(turns, dish, p.meat, p.qty, sum, itemText, cart);
    if (!(sum === decided.quantity && ls.length === 1)) {
      if (!decided.flag || decided.quantity !== sum) {
        ls[0].quantity = decided.quantity; for (const x of ls.slice(1)) cart.splice(cart.indexOf(x), 1); changed = true;
      }
    }
    if (decided.flag) {
      const flags = (cart as any).readbackFlags || [];
      const token = `quantity:${String(ls[0].itemId || "")}`;
      if (!flags.includes(token)) flags.push(token);
      (cart as any).readbackFlags = flags;
    } }
  return changed;
}

// qco5 (CA1c1052, Oct 31 12:39 PM ET): "cinco quesadillas de maíz … dos de bistec y una … otras dos … del pastor … esa de
// costilla" rang 2 costilla (count carried) and a phantom 6 corn tortillas from "¿tiene tortilla de harina o de maíz?".
const TORT_ORDER = new RegExp(`\\b(?:${NUMW}|orden(?:es)?|paquetes?|docenas?|media|extra|aparte|mas)\\s+(?:\\w+\\s+){0,2}?tortillas?\\b|\\btortillas? (?:aparte|extra)\\b`);
/** A tortilla pack nobody ordered — the caller only asked which tortilla (harina/maíz) the dishes come in. */
export function dropTortillaStyleAsk(cart: any[], turns: Turn[]): boolean {
  if (!cart.some((l) => /^sq-tortillas-/.test(String(l.itemId))) || !cart.some((l) => kindOfLine(l))) return false;
  const ms = turns.filter((t) => t.speaker === "caller" && /\btortillas?\b/.test(plain(t.text))).map((t) => plain(t.text));
  if (ms.some((p) => TORT_ORDER.test(p))) return false;
  let ch = false; for (let i = cart.length - 1; i >= 0; i--) if (/^sq-tortillas-/.test(String(cart[i].itemId))) { cart.splice(i, 1); ch = true; } return ch;
}
/** "cinco quesadillas" stated, cart sums more: a line whose meat no one ever counted above 1 ("esa de costilla") goes to 1. */
export function applyStatedDishTotal(cart: any[], turns: Turn[]): boolean {
  let ch = false;
  // david-qco1: "en otro plato / aparte / otras" = separate groups — one group's count is not the dish total
  if (turns.some((t) => t.speaker === "caller" && /\b(?:otro plat(?:o|ito)|otra orden|aparte|por separado|separate|another plate)\b/.test(plain(t.text)))) return false;
  for (const [fam, re] of [["q", /\bquesadillas\b/], ["taco", /\btacos\b/]] as const) {
    let N = 0; for (const t of turns) { if (t.speaker !== "caller") continue; const m = plain(t.text).match(new RegExp(`\\b(${NUMW})\\s+${re.source.slice(2)}`)); if (m) N = Math.max(N, numOf(m[1])); }
    const ls = cart.filter((l) => kindOfLine(l) && famOf(kindOfLine(l)!) === fam); if (!N || N < 2) continue;
    let sum = ls.reduce((a, l) => a + (Number(l.quantity) || 1), 0); if (sum <= N) continue;
    const counted: Record<string, number> = {};
    for (const t of turns) { const p = plain(t.text); for (const m of p.matchAll(new RegExp(`\\b(${NUMW})\\s+(?=((?:\\w+\\s*){0,6}))`, "g"))) { const seg = m[2].split(new RegExp(`\\b(?:${NUMW})\\b`))[0]; const k = meatIn(seg); if (k) counted[k] = Math.max(counted[k] || 0, numOf(m[1])); } }
    for (const l of ls) { const k = meatOfLine(l); const q = Number(l.quantity) || 1; if (l.intentKept || sum <= N || q < 2 || !k || (counted[k] || 0) >= q) continue;
      const nq = Math.max(counted[k] || 1, q - (sum - N)); sum -= q - nq; l.quantity = nq; ch = true; }
  }
  return ch;
}
// guero1 (CA0376b4, Oct 31 12:43 PM ET): staff recap "por último serían dos de preparadas de al pastor no crema y una
// preparada de de viste no crema" … "Y dos tacos de lengua de comal y un taco de comal de al pastor" — the recap (split
// over staff turns around caller acks) rebuilds the taco/quesadilla/QD lines, deluxe ids and "sin crema" notes.
const RECAP = /\b(?:tengo en|por ultimo|serian|seria|entonces (?:son|serian|es)|te tengo|le tengo)\b/;
export function staffRecapText(turns: Turn[]): string | null {
  for (let i = turns.length - 1; i >= 0; i--) { const t = turns[i]; if (t.speaker !== "staff" || !RECAP.test(plain(t.text))) continue;
    // esteban1: "Quesadilla dorada, sí, todavía te tengo" is availability, not a recap — a trailing te/le tengo with nothing after it never opens one
    if (!RECAP.test(plain(t.text).replace(/\b(?:todavia |aun |si |ya )?(?:te|le) tengo\W*$/, ""))) continue;
    const parts: string[] = [];
    for (let j = i; j < Math.min(turns.length, i + 6); j++) { const x = turns[j]; const p = plain(fixBistecStt(x.text));
      if (x.speaker === "staff" && new RegExp(`\\b(${NUMW})\\b`).test(p) && (meatIn(p) || /\bviste\b/.test(p))) parts.push(p); }
    // esteban1: staff echoing the same count+meat ("Dos de bistec, ¿…deluxe?" → "Okay, dos de bistec") is one item, not two
    for (let k = parts.length - 1; k > 0; k--) { const key = (q: string) => (q.match(new RegExp(`\\b(${NUMW}) (?:de )+([a-z]+)\\b`)) || []).slice(1).join(" ");
      if (key(parts[k]) && key(parts[k]) === key(parts[k - 1])) parts.splice(k, 1); }
    if (!parts.length) continue;
    let txt = parts.join(" y ").replace(/\bde (?:de )?viste\b/g, "de bistec").replace(/\b(?:de )+(preparad|dorad)/g, "$1")
      .replace(new RegExp(`\\b(${NUMW}) (preparad[ao]s?|dorad[ao]s?)\\b`, "g"), "$1 quesadillas $2");
    return txt;
  }
  return null;
}
const AFFIRM = /^(?:si|yes|yeah|yep|ok(?:ay)?|claro|andale|exactamente|sounds good|perfect|right|correcto|va)\b/;
export const STAFF_LIST_REVIEW = "revisar lectura del personal";
/** A quantity flag names a line in the final cart. Other flags stay. */
export function pruneQuantityFlags(cart: any[], flags: string[]): string[] {
  const ids = new Set((cart || []).map((line) => String(line?.itemId || "")));
  const hasKindMeat = (kind: string, meat: string) => (cart || []).some((line) => {
    const got = kindOfLine(line);
    if (!got || meatOfLine(line) !== meat) return false;
    if (kind === "taco") return got === "taco";
    if (kind === "quesadilla" || kind === "qd") return got === "quesadilla" || got === "qd";
    return got === kind;
  });
  return (flags || []).filter((flag) => {
    const text = String(flag);
    if (text.startsWith("quantity:") || text.startsWith("meat:")) return ids.has(text.slice(text.indexOf(":") + 1));
    if (text.startsWith("missing:")) {
      const [, kind, meat] = text.split(":");
      return !(kind && meat && hasKindMeat(kind, meat));
    }
    return true;
  });
}
function readbackStyleText(entry: Exp, line: any): string {
  const named = entry.kind === "qd" ? (entry.qd === "preparada" ? "deluxe preparada" : "regular") : (entry.style || "");
  const mods = (line?.modifiers || []).map((mod: any) => mod.option).join(" ");
  return `${named} ${mods}`;
}

export type AffirmedStaffResult = { fired: boolean; added: string[]; flagged: string[]; priorIds?: string[] };

function cleanYes(text: string): boolean {
  const p = plain(text);
  if (!AFFIRM.test(p)) return false;
  const rest = p.replace(AFFIRM, "").replace(/^(?:por favor|gracias|thanks|please)\b/, "").trim();
  return !rest || !/\b(?:pero|cambia|falta|no|sin)\b/.test(rest);
}

function isQuestionOrUpsell(text: string): boolean {
  const p = plain(text);
  if (/\b(?:quiere|quieren|le pongo|te pongo|les pongo|tambien tenemos|also have)\b/.test(p)) return true;
  const body = String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/¿\s*algo mas\s*\??/gi, " ").replace(/,?\s*right\s*\??/gi, " ").replace(/¿\s*verdad\s*\??/gi, " ");
  return /[?¿]/.test(body);
}

function clausesOf(text: string): string[] {
  return plain(text).split(/\s*,\s*|\s+y\s+/).map((part) => part.trim()).filter(Boolean);
}

function attachClauseOption(line: any, menu: any[], clause: string) {
  const meat = meatOfLine(line);
  const groupsHere = groups(menu, line.itemId).filter((g) => /con \/|with|extra/i.test(g.name));
  for (const g of groupsHere) for (const option of g.options || []) {
    const name = oname(option);
    const words = plain(name).split(" ").filter((word) => word.length >= 5 && word !== meat && !MEATS.some(([re]) => re.test(word)));
    if (!words.some((word) => clause.includes(word))) continue;
    if ((line.modifiers || []).some((mod: any) => mod.option === name)) return;
    line.modifiers = [...(line.modifiers || []), { step: g.name, option: name }];
    return;
  }
}

function sameFamily(item: any, line: Exp): boolean {
  const kind = kindOfLine(item);
  return !!kind && famOf(kind) === famOf(line.kind);
}

function styleOfLine(line: any): Exp["style"] | undefined {
  const text = plain((line.modifiers || []).map((mod: any) => mod.option).join(" "));
  if (/\bcomal\b/.test(text)) return "comal";
  if (/\btaquer|\bstreet\b/.test(text)) return "taquero";
  if (/\bharina\b|\bflour\b/.test(text)) return "harina";
  return undefined;
}

function drinkFamily(label: string): string {
  const name = plain(label);
  if (/\b(?:coca|pepsi|sprite|fanta|soda|cola)\b/.test(name)) return "soda";
  if (/\b(?:horchata|jamaica|tamarindo|agua)\b/.test(name)) return "agua";
  return "drink";
}

function isDrinkHit(menu: any[], hit: { id: string; label: string }): boolean {
  return /drink|coca|pepsi|horchata|jamaica|jarrito|sprite|fanta|soda/i.test(`${hit.id} ${hit.label} ${menu.find((item) => item.id === hit.id)?.name || ""}`);
}

const ORDER_VERB = /\b(?:quiero|quisiera|pone|ponme|pongame|dame|deme|prepar\w*|traeme|traer|want|give me|one of|i d like)\b/;

function staffAvailability(text: string): boolean {
  const p = plain(text);
  if (/\b(?:te tengo|le tengo|so i have|i have|i got)\b/.test(p)) return false;
  return /\b(?:tenemos|vendemos|we have|we sell|available|unavailable|in stock|out of stock|no hay|no tenemos|se acabo|sold out)\b/.test(p);
}

function productId(menu: any[], id: string): string {
  return menu.find((item) => item.id === id)?.squareCatalogObjectId || id;
}

function qtyFor(text: string, label: string): number {
  const spoken = plain(text);
  let best: { span: number; qty: number } | null = null;
  for (const word of plain(label).split(" ").filter((token) => token.length >= 4)) {
    const stem = word.endsWith("s") ? word.slice(0, -1) : word;
    const re = new RegExp(`\\b(${NUMW})\\s+(?:\\w+\\s+){0,4}(?:${stem}|${word})\\b`, "g");
    for (const hit of spoken.matchAll(re)) {
      const between = spoken.slice((hit.index || 0) + hit[1].length, (hit.index || 0) + hit[0].length);
      if (/\b(?:tacos?|quesadillas?|gorditas?|burritos?|tortas?)\b/.test(between)) continue;
      const span = hit[0].length;
      if (!best || span < best.span) best = { span, qty: numOf(hit[1]) || 1 };
    }
  }
  return best?.qty || 1;
}

function staffDenial(text: string): boolean {
  return /\b(?:no tenemos|no hay|we don t have|out of stock|unavailable|sold out|se acabo)\b/.test(plain(text));
}

function closingStaff(text: string): boolean {
  return /\b(?:algo mas|anything else|que mas)\b/.test(plain(text));
}

const VARIATION_SIZE = /^(?:lb|solo|only|consome|consom|broth|full|half)$/;

function retractedDish(text: string, label: string): boolean {
  if (!/\b(?:instead|en vez|quita|ya no|no quiero|cambia)\b/.test(plain(text))) return false;
  return nameRelation(label, text) !== null;
}

function lineConflict(candidate: string, line: any, menu: any[]): "garbled" | "same" | null {
  const other = String(menu.find((item) => item.id === line.itemId)?.name || "");
  const relation = nameRelation(candidate, other);
  if (relation === "garbled") return "garbled";
  if (relation !== "family") return null;
  const candidateMeat = meatIn(plain(candidate));
  const existingMeat = meatOfLine(line) || meatIn(plain(other));
  if (candidateMeat && existingMeat && candidateMeat !== existingMeat) return null;
  return "same";
}

function unspokenSize(label: string, spoken: string): boolean {
  const said = new Set(plain(spoken).split(" ").filter(Boolean));
  return plain(label).split(" ").some((token) => token.length >= 2 && VARIATION_SIZE.test(token) && !said.has(token) && !said.has(`${token}s`));
}

/** A catalog dish the caller ordered, or a clean yes to that same staff dish. A closing staff turn alone adds nothing. */
function addConfirmedCatalog(cart: any[], turns: Turn[], menu: any[], result: AffirmedStaffResult) {
  const callerOrder = turns.filter((turn) => turn.speaker === "caller" && !/[?¿]/.test(turn.text)).map((turn) => turn.text).join(" ");
  const callerDrinks = catalogMentions(callerOrder, menu).filter((hit) => isDrinkHit(menu, hit));
  const windows: Array<{ dish: string; option: string }> = [];
  const callerBlob = turns.filter((turn) => turn.speaker === "caller").map((turn) => turn.text).join(" ");
  turns.forEach((turn, index) => {
    if (turn.speaker !== "staff" || isQuestionOrUpsell(turn.text) || staffAvailability(turn.text)) return;
    const next = turns[index + 1];
    const yes = next?.speaker === "caller" && cleanYes(next.text);
    if (yes && !closingStaff(turn.text)) windows.push({ dish: turn.text, option: `${turn.text} ${next.text}` });
    if (!yes && closingStaff(turn.text)) {
      for (const match of matchSpokenCatalog(turn.text, turn.text, menu)) {
        if (/^sq-(?:taco|quesadilla|qd)-/.test(match.id)) continue;
        if (cart.some((line) => line.itemId === match.id || productId(menu, line.itemId) === match.product)) continue;
        if (nameRelation(match.label, callerBlob)) continue;
        const flag = `unconfirmed:${match.id}`;
        if (!result.flagged.includes(flag)) result.flagged.push(flag);
        result.fired = true;
      }
    }
  });
  for (let index = 0; index < turns.length; index++) {
    const turn = turns[index];
    if (turn.speaker !== "caller" || /[?¿]/.test(turn.text) || !ORDER_VERB.test(plain(turn.text))) continue;
    const parts = [turn.text];
    let cursor = index + 1;
    while (cursor < turns.length) {
      const item = turns[cursor];
      if (item.speaker === "caller" && !/[?¿]/.test(item.text) && !ORDER_VERB.test(plain(item.text))) { parts.push(item.text); cursor++; continue; }
      if (item.speaker === "staff" && isQuestionOrUpsell(item.text) && !staffDenial(item.text)) {
        const answer = turns[cursor + 1];
        if (answer?.speaker === "caller" && (cleanYes(answer.text) || !ORDER_VERB.test(plain(answer.text)))) {
          parts.push(item.text);
          if (answer && !cleanYes(answer.text)) parts.push(answer.text);
          cursor += 2;
          continue;
        }
      }
      break;
    }
    const nextStaff = turns.slice(index + 1).find((item) => item.speaker === "staff");
    if (nextStaff && staffDenial(nextStaff.text)) {
      const denial = plain(nextStaff.text);
      const about = plain(turn.text);
      const bits = denial.split(" ").filter((word) => word.length >= 4 && !/^(?:acab\w*|termin\w*|nomas|solo|solamente|tenemos|quedo|queda|problema|hay)$/.test(word));
      const sameThing = bits.some((word) => about.includes(word.replace(/(?:es|s)$/, "").slice(0, 5)));
      const masa = /\b(?:masa|dough)\b/.test(denial);
      const masaDish = /\b(?:tacos?|quesadillas?|gorditas?|tortas?|dorad)/.test(about);
      if ((masa && masaDish) || sameThing) continue;
    }
    windows.push({ dish: parts.join(" "), option: parts.join(" ") });
  }
  for (const window of windows) {
    for (const match of matchSpokenCatalog(window.dish, window.option, menu)) {
      if (/^sq-(?:taco|quesadilla|qd)-/.test(match.id) || retractedDish(`${window.dish} ${window.option}`, match.label)) continue;
      if (cart.some((line) => line.itemId === match.id || productId(menu, line.itemId) === match.product)) continue;
      const conflict = cart.map((line) => ({ line, kind: lineConflict(match.label, line, menu) })).find((row) => row.kind);
      if (conflict?.kind === "garbled") {
        const flag = `near:${conflict.line.itemId}`;
        if (!result.flagged.includes(flag)) result.flagged.push(flag);
        result.fired = true;
        continue;
      }
      if (conflict?.kind === "same") continue;
      if (isDrinkHit(menu, match)) {
        const family = drinkFamily(match.label);
        const other = callerDrinks.find((drink) => drink.id !== match.id && drinkFamily(drink.label) === family);
        if (other) {
          const flag = `brand:${cart.find((line) => line.itemId === other.id)?.itemId || other.id}`;
          if (!result.flagged.includes(flag)) result.flagged.push(flag);
          result.fired = true;
          continue;
        }
      }
      // A pack, a dip, an extras row, or a side is not named by one shared word, and staff speech cannot supply the rest.
      // An order phrased as a question ("¿me puede poner un menudo?") still names the dish. "¿Tiene X?" does not.
      const callerNamed = turns.filter((turn) => turn.speaker === "caller" && !isAvailabilityAsk(turn.text)).map((turn) => turn.text).join(" ");
      if (!catalogAddAllowed(match.label, callerNamed, window.dish)) continue;
      const created: any = { itemId: match.id, quantity: qtyFor(window.dish, match.label), modifiers: match.options.map((row) => ({ step: row.step, option: row.option })) };
      if (unspokenSize(match.label, `${window.dish} ${window.option}`)) created.elviNotes = ["confirmar"];
      cart.push(created);
      result.added.push(match.id);
      result.fired = true;
    }
  }
}

/** A chosen variation that names a size nobody spoke stays on the ticket and is held. */
function varyingSizes(item: any, siblings: any[]): string[] {
  const tokens = plain(item?.name || "").split(" ");
  return tokens.filter((token) => VARIATION_SIZE.test(token) && siblings.some((row) => !plain(row.name || "").split(" ").includes(token)));
}

export function noteUnspokenSize(cart: any[], turns: Turn[], menu: any[]): void {
  const said = new Set(plain(turns.map((turn) => turn.text).join(" ")).split(" ").filter(Boolean));
  for (const word of spokenSizeWords(turns.map((turn) => turn.text).join(" "))) said.add(word);
  for (const line of cart) {
    const item = menu.find((row) => row.id === line.itemId);
    if (!item?.squareCatalogObjectId) continue;
    const siblings = menu.filter((row) => row.squareCatalogObjectId === item.squareCatalogObjectId);
    if (siblings.length < 2) continue;
    const spokenSibling = siblings
      .map((row) => ({ row, sizes: varyingSizes(row, siblings) }))
      .filter((entry) => entry.sizes.some((token) => said.has(token) || said.has(`${token}s`)))
      .sort((a, b) => a.sizes.filter((token) => !said.has(token)).length - b.sizes.filter((token) => !said.has(token)).length)[0]?.row;
    if (spokenSibling && spokenSibling.id !== line.itemId && varyingSizes(item, siblings).some((token) => !said.has(token))) line.itemId = spokenSibling.id;
    const current = menu.find((row) => row.id === line.itemId) || item;
    const sizes = varyingSizes(current, siblings);
    if (!sizes.length || sizes.some((token) => said.has(token) || said.has(`${token}s`))) continue;
    if ((line.elviNotes || []).includes("confirmar")) continue;
    line.elviNotes = [...(line.elviNotes || []), "confirmar"];
  }
}

const DISH_WORD = "menudo|fajita|quesadilla|quesa|taco|torta|gordita|burrito|sope|huarache|pozole|birria|mole|enchilada|tamal|tostada|flauta|chimichanga|platillo|dorada|chile|agua|horchata|jamaica|coca|pepsi|jarrito";
const CHOICE_STOP = new Set(["with", "and", "the", "para", "option", "options", "extra", "only", "solo", "quesadilla", "taco", "torta", "gordita", "burrito", "tortilla"]);
const TORTILLA_DISH = /^(?:quesadilla|quesa|taco|gordita|sope|huarache)$/;
const QTY_WORD: Record<string, number> = { one: 1, una: 1, un: 1, uno: 1, two: 2, dos: 2, three: 3, tres: 3, four: 4, cuatro: 4, five: 5, cinco: 5, six: 6, seis: 6, seven: 7, siete: 7, eight: 8, ocho: 8, nine: 9, nueve: 9, ten: 10, diez: 10 };

function dishKeysIn(text: string): string[] {
  return [...new Set([...plain(text).matchAll(new RegExp(`\\b(${DISH_WORD})s?\\b`, "g"))].map((match) => match[1] === "quesa" ? "quesadilla" : match[1]))];
}

function choiceTokens(name: string): string[] {
  const folded = plain(name);
  const words = folded.split(" ").filter((word) => word.length >= 4 && !CHOICE_STOP.has(word) && !/^\d+$/.test(word));
  const sizes = (folded.match(/\d+\s*oz/g) || []).map((size) => size.replace(/\s+/g, ""));
  return [...new Set([...words, ...words.flatMap((word) => compoundForms(word)), ...sizes])];
}

function lineChoiceKeys(item: any): string[] {
  const keys = dishKeysIn(`${item?.name || ""} ${item?.id || ""}`);
  for (const word of normalizeSpoken(String(item?.name || "")).split(" ")) {
    if (word.length >= 5 && !CHOICE_STOP.has(word)) keys.push(word.replace(/s$/, ""));
  }
  if (/combo/i.test(`${item?.name || ""} ${item?.id || ""}`)) keys.push("combo");
  if (/dorad/i.test(`${item?.name || ""} ${item?.id || ""}`)) keys.push("dorada");
  if (/chile/i.test(`${item?.name || ""}`) && /relleno/i.test(`${item?.name || ""}`)) keys.push("chile");
  return [...new Set(keys)];
}

function acceptsReadback(text: string): boolean {
  const spoken = normalizeSpoken(text);
  if (/\b(?:pero|cambia|falta|wrong)\b/.test(spoken)) return false;
  if (/^(?:si|yes|yeah|yep|ok|okay|claro|andale|exactamente|correcto|va|perfecto)\b/.test(spoken)) return true;
  return /\b(?:seria todo|eso es todo|es todo|that s all|that s it|nada mas)\b/.test(spoken);
}

function declinesChoice(text: string): boolean {
  return /\b(?:either|doesn t matter|no importa|cualquier|whatever|no matter)\b/.test(plain(text));
}

function optionChoiceTokens(name: string, options: string[]): string[] {
  const mine = choiceTokens(normalizeSpoken(name));
  const shared = mine.filter((token) => options.every((option) => choiceTokens(normalizeSpoken(option)).includes(token)));
  const distinctive = mine.filter((token) => !shared.includes(token));
  return distinctive.length ? distinctive : mine;
}

function ozOf(name: string): string | null {
  const hit = plain(name).match(/(\d+)\s*oz/);
  return hit ? `${hit[1]}oz` : null;
}

function stemOf(name: string): string {
  return plain(name).replace(/\d+\s*oz/g, " ").replace(/\s+/g, " ").trim();
}

function tokensFor(names: string[], options: string[]): string[] {
  const sized = names.filter((name) => {
    const oz = ozOf(name);
    const stem = stemOf(name);
    return !!oz && options.some((option) => { const other = ozOf(option); return !!other && other !== oz && stemOf(option) === stem; });
  });
  if (sized.length) return [...new Set(sized.map((name) => ozOf(name) || ""))].filter(Boolean);
  return [...new Set(names.flatMap((name) => optionChoiceTokens(name, options)))];
}

function textHitsTokens(text: string, tokens: string[]): boolean {
  const hits = spokenChoiceWords(text);
  return tokens.some((token) => hits.has(token) || hits.has(`${token}s`) || (token.endsWith("s") && hits.has(token.slice(0, -1))) || (token.endsWith("es") && hits.has(token.slice(0, -2))));
}

function quantitiesIn(text: string): number[] {
  const found: number[] = [];
  for (const word of plain(text).split(" ")) {
    if (QTY_WORD[word]) found.push(QTY_WORD[word]);
    else if (/^\d+$/.test(word)) found.push(Number(word));
  }
  return found;
}

function turnCoversLine(text: string, lineQty: number, siblingQtys: number[]): boolean {
  const said = quantitiesIn(text);
  if (!said.length || !siblingQtys.some((qty) => said.includes(qty))) return true;
  return said.includes(lineQty);
}

function subsetSum(target: number, nums: number[]): boolean {
  const reach = new Set<number>([0]);
  for (const num of nums) {
    if (num <= 0) continue;
    for (const have of [...reach]) if (have + num <= target) reach.add(have + num);
  }
  return reach.has(target);
}

/** A spoken total covers the lines whose quantities are its parts. */
function splitListCovers(lineQty: number, spokenQty: number, siblingQtys: number[]): boolean {
  if (spokenQty === lineQty) return true;
  if (lineQty <= 0 || lineQty > spokenQty) return false;
  const bag = [...siblingQtys];
  const at = bag.indexOf(lineQty);
  if (at < 0) return false;
  bag.splice(at, 1);
  return subsetSum(spokenQty - lineQty, bag);
}

/** A style said with no number covers the dish count already on the table, not a later separate order. */
function episodeQty(turns: Array<{ text: string }>, index: number, keys: string[], mentionedIn: (text: string) => string[], siblingQtys: number[]): number[] {
  const here = quantitiesIn(turns[index].text);
  if (here.length) return here;
  let nearest: number[] = [];
  for (let j = index - 1; j >= 0; j--) {
    const named = mentionedIn(turns[j].text);
    if (named.length && !named.some((key) => keys.includes(key))) break;
    const qty = quantitiesIn(turns[j].text);
    if (!qty.length) continue;
    if (!nearest.length) nearest = qty;
    if (siblingQtys.some((lineQty) => qty.includes(lineQty))) return qty;
  }
  return nearest;
}

function coversLine(text: string, episode: number[], lineQty: number, siblingQtys: number[], turns: Array<{ text: string }>, index: number, keys: string[], mentionedIn: (text: string) => string[]): boolean {
  const said = quantitiesIn(text);
  const use = said.length ? said : episode;
  if (!use.length || use.includes(lineQty)) return true;
  if (use.some((qty) => splitListCovers(lineQty, qty, siblingQtys))) return true;
  if (siblingQtys.some((qty) => use.includes(qty))) return false;
  // A count that matches no line covers a dish whose own count was already spoken. A merged total that was never said stays open.
  let first = -1;
  for (let j = 0; j < turns.length; j++) {
    if (!quantitiesIn(turns[j].text).includes(lineQty)) continue;
    const named = mentionedIn(turns[j].text);
    if (named.length && !named.some((key) => keys.includes(key))) continue;
    first = j;
    break;
  }
  return first >= 0 && first <= index;
}

function wholeOrderComal(text: string): boolean {
  return /\b(?:todas|all)\b.{0,40}\b(?:comal|homemade)\b|\b(?:comal|homemade)\b.{0,40}\b(?:todas|all)\b/.test(plain(text));
}

function shortTortillaAnswer(text: string): boolean {
  return /^(?:de |en |las |los |si |yes |yep |yeah |por favor )*(?:comal|homemade)(?: por favor)?$/.test(plain(text));
}

function tortillaQuestion(text: string): boolean {
  return /\b(?:comal|homemade|tortilla|harina|flour|maiz|corn|street|taquer)\b/.test(plain(text));
}

/** A choice binds to the dish being discussed, including a later clause and an accepted readback. */
function choiceSpoken(turns: Turn[], keys: string[], tokens: string[], combo: boolean, lineQty = 1, siblingQtys: number[] = [lineQty]): boolean {
  if (!tokens.length) return true;
  const spokenTurns = turns.map((turn) => ({ ...turn, text: normalizeSpoken(turn.text) }));
  const tortillaLine = keys.some((key) => TORTILLA_DISH.test(key));
  const wantsComal = tokens.some((token) => token === "comal" || token === "homemade");
  if (tortillaLine && wantsComal && spokenTurns.some((turn) => turn.speaker === "caller" && wholeOrderComal(turn.text))) return true;
  if (!keys.length) return spokenTurns.some((turn) => turn.speaker === "caller" && !declinesChoice(turn.text) && textHitsTokens(turn.text, tokens));
  const mentionedIn = (text: string) => {
    const found = [...dishKeysIn(text), ...(combo && /\bcombo\b/.test(text) ? ["combo"] : [])];
    for (const key of keys) if (new RegExp(`\\b${key}s?\\b`).test(text)) found.push(key);
    return [...new Set(found)];
  };
  const pieces: Array<{ qty: number; text: string }> = [];
  let dishNow: string[] = [];
  for (let i = 0; i < spokenTurns.length; i++) {
    const turn = spokenTurns[i];
    const namedHere = mentionedIn(turn.text);
    if (turn.speaker === "caller" && namedHere.length) dishNow = namedHere;
    if (turn.speaker !== "caller") continue;
    const qtys = quantitiesIn(turn.text).filter((qty) => qty > 0 && qty < lineQty);
    if (!qtys.length) continue;
    const scope = namedHere.length ? namedHere : dishNow;
    if (!scope.some((key) => keys.includes(key))) continue;
    let window = turn.text;
    for (let j = i + 1; j < spokenTurns.length; j++) {
      const later = spokenTurns[j];
      if (later.speaker === "caller" && quantitiesIn(later.text).some((qty) => qty > 0)) break;
      const laterNames = mentionedIn(later.text);
      if (laterNames.length && !laterNames.some((key) => keys.includes(key))) continue;
      if (later.speaker === "caller") { window += ` ${later.text}`; continue; }
      const reply = spokenTurns.slice(j + 1).find((row) => row.speaker === "caller");
      if (reply && (acceptsReadback(reply.text) || textHitsTokens(reply.text, tokens))) window += ` ${later.text}`;
    }
    for (const qty of qtys) pieces.push({ qty, text: window });
  }
  const otherQty = [...siblingQtys];
  const selfAt = otherQty.indexOf(lineQty);
  if (selfAt >= 0) otherQty.splice(selfAt, 1);
  const taken = new Map<number, number>();
  for (const qty of otherQty) taken.set(qty, (taken.get(qty) || 0) + 1);
  const covering: number[] = [];
  for (const piece of pieces) {
    if (!textHitsTokens(piece.text, tokens)) continue;
    const left = taken.get(piece.qty) || 0;
    if (left > 0) { taken.set(piece.qty, left - 1); continue; }
    covering.push(piece.qty);
  }
  if (covering.length && subsetSum(lineQty, covering)) return true;
  let active: string[] = [];
  for (let i = 0; i < spokenTurns.length; i++) {
    const turn = spokenTurns[i];
    const named = mentionedIn(turn.text);
    if (turn.speaker === "caller" && named.length) active = named;
    const scope = named.length ? named : active;
    const namesFamily = turn.speaker === "caller" && named.some((key) => keys.includes(key));
    const episode = quantitiesIn(turn.text).length || !namesFamily ? episodeQty(spokenTurns, i, keys, mentionedIn, siblingQtys) : [];
    const covered = coversLine(turn.text, episode, lineQty, siblingQtys, spokenTurns, i, keys, mentionedIn);
    if (!scope.some((key) => keys.includes(key)) || !covered) continue;
    if (turn.speaker === "caller") {
      if (declinesChoice(turn.text)) continue;
      if (textHitsTokens(turn.text, tokens)) return true;
      const prev = [...spokenTurns.slice(0, i)].reverse().find((row) => row.speaker === "staff");
      if (tortillaLine && wantsComal && shortTortillaAnswer(turn.text) && prev && tortillaQuestion(prev.text)) {
        const asked = dishKeysIn(prev.text);
        const covered = asked.length ? asked : active;
        if (covered.some((key) => keys.includes(key))) return true;
      }
      continue;
    }
    if (!textHitsTokens(turn.text, tokens)) continue;
    const next = spokenTurns.slice(i + 1).find((row) => row.speaker === "caller");
    if (!next || declinesChoice(next.text)) continue;
    const chose = textHitsTokens(next.text, tokens);
    const yes = acceptsReadback(next.text);
    const repeated = quantitiesIn(turn.text).includes(lineQty) && spokenTurns.slice(0, i).some((row) => row.speaker === "caller" && textHitsTokens(row.text, tokens));
    if (!chose && !yes && !repeated) continue;
    if (yes && !chose && /\bor\b|\bo\b/.test(plain(turn.text))) {
      const other = ["comal", "homemade", "harina", "flour", "street", "taquera", "corn", "grande", "regular"].filter((word) => spokenChoiceWords(turn.text).has(word) && !tokens.includes(word));
      if (other.length) continue;
    }
    return true;
  }
  return false;
}

function siblingQuantities(cart: any[], menu: any[], keys: string[]): number[] {
  const family = keys.filter((key) => new RegExp(`^(?:${DISH_WORD})$`).test(key));
  return cart.map((line) => {
    const item = menu.find((row) => row.id === line.itemId);
    if (!item) return 0;
    const other = lineChoiceKeys(item);
    return family.some((key) => other.includes(key)) ? Number(line.quantity) || 1 : 0;
  }).filter((qty) => qty > 0);
}

const EXTRA_INTRO = /\b(?:con|with|sin|without|extra|side|aparte|lado)\b/;
const EXTRA_STOP = new Set(["with", "con", "extra", "side", "sides", "aparte", "lado", "double", "todo", "all", "the", "los", "las", "una", "uno", "por", "favor", "please", "and", "mas", "more", "para", "from", "that", "this", "your", "grande", "full", "half", "misma", "mismas", "mismo", "mismos", "same", "opcion", "opciones", "option", "options", "cantidad", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]);

function optionLabel(option: any): string {
  return typeof option === "string" ? option : option?.name || "";
}

function spokenBits(text: string): Array<{ token: string; withdrawn: boolean; clause: string; cue: string }> {
  const words = plain(text).split(" ").filter(Boolean);
  const found: Array<{ token: string; withdrawn: boolean; clause: string; cue: string }> = [];
    const clauseFrom = (at: number) => {
    let start = 0;
    for (let i = at - 1; i >= 0; i--) {
      const word = words[i];
      const next = words[i + 1] || "";
      const anotherDish = (word === "otra" || word === "otro") && dishKeysIn(next).length > 0;
      if (word === "y" || word === "and" || anotherDish) { start = i + 1; break; }
    }
    return words.slice(start, at + 4).join(" ");
  };
  for (let i = 0; i < words.length; i++) {
    const cue = words[i];
    const withdrawn = cue === "sin" || cue === "without" || cue === "quita" || cue === "remove";
    const bareNo = cue === "no";
    if (!EXTRA_INTRO.test(cue) && !withdrawn && !bareNo) continue;
    if (bareNo && !withdrawn) {
      const next = words[i + 1];
      if (next && next.length >= 4 && !EXTRA_STOP.has(next) && !/^\d/.test(next)) found.push({ token: next, withdrawn: true, clause: clauseFrom(i), cue });
      continue;
    }
    const token = words.slice(i + 1, i + 4).find((word) => word.length >= 4 && !EXTRA_STOP.has(word) && !/^\d/.test(word));
    if (token) found.push({ token, withdrawn, clause: clauseFrom(i), cue });
  }
  return found;
}

function menuVocabulary(menu: any[]): Set<string> {
  const vocab = new Set<string>();
  const add = (text: string) => {
    for (const word of plain(text).split(" ")) {
      if (word.length < 4 || EXTRA_STOP.has(word)) continue;
      vocab.add(word);
      for (const part of compoundForms(word)) vocab.add(part);
    }
  };
  for (const item of menu) {
    add(item?.name || "");
    for (const group of item?.modifierGroups || []) {
      add(group?.name || "");
      for (const choice of group.options || []) add(optionLabel(choice));
    }
  }
  return vocab;
}

/** Exact catalog token, or one diminutive or plural of a token. Distinct catalog tokens never collapse. */
function menuToken(raw: string, vocab: Set<string>): string | null {
  const token = plain(raw);
  if (token.length < 4 || EXTRA_STOP.has(token)) return null;
  if (vocab.has(token)) return token;
  const stems: string[] = [];
  if (/(?:ita|ito)$/.test(token) && token.length > 5) {
    const stem = token.slice(0, -3);
    stems.push(stem, `${stem}a`, `${stem}o`, `${stem}e`);
  }
  if (token.endsWith("es") && token.length > 5) stems.push(token.slice(0, -2));
  if (token.endsWith("s") && token.length > 4) stems.push(token.slice(0, -1));
  for (const word of [token, ...stems]) for (const part of compoundForms(word)) stems.push(part);
  const hits = [...new Set(stems.filter((stem) => vocab.has(stem)))];
  return hits.length === 1 ? hits[0] : null;
}

function normalizedForms(word: string): string[] {
  const forms = new Set<string>();
  const add = (value: string) => {
    if (value.length < 4 || EXTRA_STOP.has(value) || forms.has(value)) return;
    forms.add(value);
    if (value.endsWith("es") && value.length > 5) add(value.slice(0, -2));
    if (value.endsWith("s") && value.length > 4) add(value.slice(0, -1));
    if (/(?:ita|ito)$/.test(value) && value.length > 5) {
      const stem = value.slice(0, -3);
      add(stem);
      add(`${stem}a`);
      add(`${stem}o`);
      add(`${stem}e`);
    }
    for (const part of compoundForms(value)) add(part);
  };
  add(plain(word));
  return [...forms];
}

function includedText(item: any, selected: string): string {
  const chunks: string[] = [];
  const chosen = plain(selected);
  const take = (text: string) => {
    const parts = String(text || "").split(/comes with\s*:/i);
    for (let i = 1; i < parts.length; i++) {
      const body = parts[i].split(/your choice|elige/i)[0];
      for (const row of body.split(/\n/)) {
        const qualifier = row.match(/\((?:on|para|de)?\s*([^)]+)\)/i);
        if (qualifier) {
          const words = plain(qualifier[1]).split(" ").filter((word) => word.length >= 4);
          if (!words.some((word) => chosen.includes(word))) continue;
        }
        chunks.push(row.replace(/\([^)]*\)/g, " "));
      }
    }
  };
  take(item?.description || "");
  for (const alias of item?.aliases || []) take(String(alias));
  return chunks.join(" ");
}

function linePresent(line: any, menu: any[]): Set<string> {
  const present = new Set<string>();
  const add = (text: string) => {
    for (const word of plain(text).split(" ")) for (const form of normalizedForms(word)) present.add(form);
  };
  const item = menu.find((row) => row.id === line.itemId);
  const selected = (line.modifiers || []).map((mod: any) => `${mod?.step || ""} ${mod?.option || ""}`).join(" ");
  add(item?.name || "");
  add(item?.nameEs || "");
  add(item?.variationName || "");
  add(item?.readbackName || "");
  add(includedText(item, selected));
  for (const mod of line.modifiers || []) {
    add(String(mod?.step || ""));
    const label = String(mod?.option || "");
    add(label);
    const wanted = plain(label);
    for (const group of item?.modifierGroups || []) {
      for (const choice of group.options || []) {
        const name = optionLabel(choice);
        const folded = plain(name);
        if (folded && wanted && (folded === wanted || folded.startsWith(wanted) || wanted.startsWith(folded))) add(name);
      }
    }
  }
  for (const note of line.elviNotes || []) add(String(note));
  return present;
}

function itemBlob(item: any): string {
  return plain(`${item?.name || ""} ${item?.nameEs || ""} ${item?.id || ""} ${(item?.aliases || []).join(" ")} ${item?.variationName || ""} ${item?.readbackName || ""}`);
}

function targetLines(clause: string, cart: any[], menu: any[]): any[] {
  const keys = dishKeysIn(clause);
  if (!keys.length) return cart;
  const named = cart.filter((line) => {
    const item = menu.find((row) => row.id === line.itemId);
    return !!item && keys.some((key) => new RegExp(`\\b${key}`).test(itemBlob(item)));
  });
  return named.length ? named : cart;
}

function narrowTargets(clause: string, token: string, lines: any[], menu: any[], vocab: Set<string>): any[] {
  const others = [...new Set(plain(clause).split(" ").map((word) => menuToken(word, vocab)).filter((word): word is string => !!word && word !== token))];
  let best = lines;
  for (const word of others) {
    const hits = lines.filter((line) => alreadyPresent(word, linePresent(line, menu)));
    if (hits.length && hits.length < best.length) best = hits;
  }
  return best;
}

function alreadyPresent(token: string, present: Set<string>): boolean {
  return normalizedForms(token).some((form) => present.has(form));
}

function textHasForms(text: string, forms: Set<string>): boolean {
  return plain(text).split(" ").some((word) => normalizedForms(word).some((form) => forms.has(form)));
}

function presentHasForms(forms: Set<string>, present: Set<string>): boolean {
  for (const form of forms) if (present.has(form)) return true;
  return false;
}

/** Fixed trio. A word joins the family only when this menu's vocabulary contains it.
 *  Whole avocado item: sq-extras-aguacate-full-QGR5AQ. Plurals, stems, and diminutives use normalizedForms. */
const AVOCADO_FAMILY = ["aguacate", "avocado", "guacamole"];

function familyWords(token: string, vocab: Set<string>): string[] {
  const present = AVOCADO_FAMILY.filter((word) => vocab.has(word) || [...vocab].some((entry) => normalizedForms(entry).includes(word)));
  if (present.length < 2) return [];
  const spoken = new Set(normalizedForms(token));
  return present.some((word) => normalizedForms(word).some((form) => spoken.has(form))) ? present : [];
}

function matchForms(token: string, vocab: Set<string>): Set<string> {
  const forms = new Set(normalizedForms(token));
  for (const word of familyWords(token, vocab)) for (const form of normalizedForms(word)) forms.add(form);
  return forms;
}

/** A line can take the token when the token is already on it, or the item's own name, options, or included parts contain it or a menu synonym. */
function lineCouldTake(line: any, forms: Set<string>, menu: any[]): boolean {
  if (presentHasForms(forms, linePresent(line, menu))) return true;
  const item = menu.find((row) => row.id === line.itemId);
  if (!item) return false;
  if ([item.name, item.nameEs, item.variationName, item.readbackName, item.readbackNameEs].some((text) => textHasForms(String(text || ""), forms))) return true;
  const selected = (line.modifiers || []).map((mod: any) => `${mod?.step || ""} ${mod?.option || ""}`).join(" ");
  if (textHasForms(includedText(item, selected), forms)) return true;
  for (const group of item.modifierGroups || []) {
    for (const choice of group.options || []) {
      if (textHasForms(optionLabel(choice), forms)) return true;
    }
  }
  return false;
}

const ANAPHOR = /\b(?:other|otro|otra|that|this|ese|esa|aquel|aquella|those|esos|esas)\b/;

/** "the other one" / "that one" / a demonstrative, with two lines of the same dish.
 *  Resolve to the sibling the previous clause left over, or hold. Never let one line's token clear the other. */
function anaphorTargets(clause: string, token: string, previous: string, cart: any[], menu: any[], vocab: Set<string>): any[] | "hold" | null {
  const spoken = plain(clause);
  const head = spoken.split(new RegExp(`\\b${token}\\b`))[0] || "";
  if (!ANAPHOR.test(head) || cart.length < 2) return null;
  if (new Set(cart.map((line) => line.itemId)).size !== 1) return "hold";
  const prevBase = previous ? targetLines(previous, cart, menu) : cart;
  const prev = previous ? narrowTargets(previous, "", prevBase, menu, vocab) : cart;
  const distinguished = prev.length && prev.length < cart.length ? prev : [];
  if (/\b(?:other|otro|otra)\b/.test(head)) {
    const rest = distinguished.length ? cart.filter((line) => !distinguished.includes(line)) : [];
    return rest.length === 1 ? rest : "hold";
  }
  return distinguished.length === 1 ? distinguished : "hold";
}

export type ExtraAsk = { token: string; question: string; language: "es" | "en"; resolution: "applied" | "both" | "none" | "hold" };
export type SpokenExtraResult = string[] & { asks: ExtraAsk[] };

function labelWords(line: any, menu: any[]): string[] {
  const item = menu.find((row) => row.id === line.itemId);
  const text = `${item?.name || ""} ${item?.nameEs || ""} ${(line.modifiers || []).map((mod: any) => `${mod?.option || ""}`).join(" ")}`;
  return [...new Set(plain(text).split(" ").filter((word) => word.length >= 4 && !EXTRA_STOP.has(word)))];
}

function dishLanguage(text: string): "es" | "en" {
  const spoken = plain(text);
  if (/\b(?:with|the|please|and)\b/.test(spoken) && !/\b(?:con|por|favor)\b/.test(spoken)) return "en";
  return "es";
}

function dishPhrase(line: any, menu: any[], eligible: any[], language: "es" | "en"): string {
  const item = menu.find((row) => row.id === line.itemId);
  const base = plain(`${item?.name || ""}`).split(" ").find((word) => word.length >= 4) || "platillo";
  const shared = new Set(eligible.filter((other) => other !== line).flatMap((other) => labelWords(other, menu)));
  const hint = labelWords(line, menu).find((word) => !shared.has(word) && word !== base);
  if (language === "en") return hint ? `the ${hint} ${base}` : `the ${base}`;
  return hint ? `la ${base} de ${hint}` : `la ${base}`;
}

function whichDishQuestion(token: string, eligible: any[], menu: any[], language: "es" | "en"): string {
  const names = eligible.map((line) => dishPhrase(line, menu, eligible, language));
  return language === "en"
    ? `Which dish gets the ${token}: ${names.join(" or ")}?`
    : `¿En cuál va el ${token}: ${names.join(" o ")}?`;
}

function choiceAttempt(text: string): boolean {
  const words = plain(text).split(" ").filter(Boolean);
  return words.length > 0 && words.length <= 6 && spokenBits(text).length === 0;
}

function questionWasSpoken(turns: Turn[], before: number, question: string): number {
  const wanted = plain(question).replace(/[¿?]/g, "").trim();
  if (!wanted) return -1;
  for (let i = 0; i < before; i++) {
    if (turns[i].speaker === "caller") continue;
    const said = plain(turns[i].text).replace(/[¿?]/g, "").trim();
    if (said.includes(wanted)) return i;
  }
  return -1;
}

function ordinalChoice(text: string, eligible: any[]): any | null {
  const spoken = plain(text);
  const ordinals: Array<[RegExp, number]> = [
    [/\b(?:primera|primero|first)\b/, 0],
    [/\b(?:segunda|segundo|second)\b/, 1],
    [/\b(?:tercera|tercero|third)\b/, 2],
    [/\b(?:cuarta|cuarto|fourth)\b/, 3],
  ];
  const hit = ordinals.find(([pattern]) => pattern.test(spoken));
  if (!hit) return null;
  return eligible[hit[1]] || "past";
}

function pronounChoice(text: string, eligible: any[], has: (line: any) => boolean): any | null {
  const spoken = plain(text);
  if (!/^(?:esa|ese|eso|that(?:\s+one)?|this(?:\s+one)?)$/.test(spoken)) return null;
  const missing = eligible.filter((line) => !has(line));
  return missing.length === 1 ? missing[0] : null;
}

function answerChoice(text: string, eligible: any[], menu: any[], has: (line: any) => boolean): "both" | "none" | "past" | any | null {
  const spoken = plain(text).replace(/\s+/g, " ").trim();
  if (/^(?:both(?:\s+of\s+them)?|all(?:\s+of\s+them)?|las\s+dos|los\s+dos|ambas|ambos|todas|todos)$/.test(spoken)) return "both";
  if (/^(?:none|neither|ninguna|ninguno|nada)$/.test(spoken)) return "none";
  const ordinal = ordinalChoice(text, eligible);
  if (ordinal === "past") return "past";
  if (ordinal) return ordinal;
  const pronoun = pronounChoice(text, eligible, has);
  if (pronoun) return pronoun;
  const words = new Set(spoken.split(" ").filter((word) => word.length >= 4));
  const hits = eligible.filter((line) => {
    const shared = new Set(eligible.filter((other) => other !== line).flatMap((other) => labelWords(other, menu)));
    return labelWords(line, menu).some((word) => words.has(word) && !shared.has(word));
  });
  return hits.length === 1 ? hits[0] : null;
}

function groupRole(name: string): "meat" | "extra" | "upgrade" {
  const folded = plain(name);
  if (/\b(?:carne|carnes|meat|meats|relleno|rellenos|filling|fillings|guisado)\b/.test(folded)) return "meat";
  if (/\bextras?\b/.test(folded)) return "extra";
  return "upgrade";
}

type ExtraPick = { name: string; option: string; optionId?: string; max: number; role?: "extra" | "upgrade" };

function optionIdOf(choice: any): string | undefined {
  return choice && typeof choice === "object" && choice.id ? String(choice.id) : undefined;
}

function findCatalogOption(item: any, match: (name: string) => boolean): ExtraPick | null {
  for (const group of item?.modifierGroups || []) {
    for (const choice of group.options || []) {
      const name = optionLabel(choice);
      if (!match(name)) continue;
      return { name: group.name, option: name, optionId: optionIdOf(choice), max: Number(group.maxSelections) || 0 };
    }
  }
  return null;
}

/** Carlos: taco "con queso" is Con Queso Fresco on top; a quesadilla already has melted cheese, and only extra/más queso adds EXTRA Queso Derretido. */
function approvedCheese(item: any, clause: string): "covered" | ExtraPick | null {
  const said = plain(clause);
  if (!/\b(?:queso|quesito|cheese)\b/.test(said)) return null;
  const name = plain(`${item?.name || ""} ${item?.id || ""}`);
  const extra = EXPLICIT_EXTRA_MELTED.test(said);
  if (/quesadilla/.test(name)) {
    if (!extra) return "covered";
    return findCatalogOption(item, (option) => /^extra queso derretido \/ melted cheese$/.test(plainOpt(option)));
  }
  if ((/\btacos?\b/.test(name) || /sq-taco-/.test(String(item?.id || ""))) && !/dorad/.test(name) && TACO_CON_QUESO.test(said) && !extra) {
    return findCatalogOption(item, (option) => /^con queso fresco \/ with cheese$/.test(plainOpt(option)));
  }
  return null;
}

function writePick(line: any, pick: ExtraPick, forms: Set<string>): boolean {
  const mods = line.modifiers || (line.modifiers = []);
  const next = { step: pick.name, option: pick.option, ...(pick.optionId ? { optionId: pick.optionId } : {}) };
  const at = mods.findIndex((mod: any) => plain(mod?.step || "") === plain(pick.name));
  if (at >= 0 && pick.max === 1) mods[at] = next;
  else if (!mods.some((mod: any) => textHasForms(String(mod?.option || ""), forms))) mods.push(next);
  return true;
}

function placeExtra(line: any, forms: Set<string>, menu: any[], clause = ""): boolean {
  if (presentHasForms(forms, linePresent(line, menu))) return true;
  const item = menu.find((row) => row.id === line.itemId);
  if (!item) return false;
  const approved = approvedCheese(item, clause);
  if (approved === "covered") return true;
  if (approved) return writePick(line, approved, forms);
  const unique: ExtraPick[] = [];
  for (const group of item.modifierGroups || []) {
    const role = groupRole(group.name || "");
    if (role === "meat") continue;
    const hits = (group.options || []).filter((choice: any) => textHasForms(optionLabel(choice), forms));
    if (hits.length === 1) unique.push({ name: group.name, option: optionLabel(hits[0]), optionId: optionIdOf(hits[0]), max: Number(group.maxSelections) || 0, role });
  }
  const extras = unique.filter((group) => group.role === "extra");
  const upgrades = unique.filter((group) => group.role === "upgrade");
  const owned = upgrades.filter((group) => (line.modifiers || []).some((mod: any) => plain(mod?.step || "") === plain(group.name)));
  const pick = extras.length && upgrades.length
    ? (owned.length === 1 ? owned[0] : null)
    : extras.length === 1 ? extras[0]
    : upgrades.length === 1 ? upgrades[0]
    : null;
  if (!pick) return false;
  writePick(line, pick, forms);
  return presentHasForms(forms, linePresent(line, menu));
}

/** Spoken modifiers and sides. A hold is for the line that was named, and only when that line does not already have the token.
 *  Several eligible lines produce a which-dish question. The extra is applied only after the caller picks. */
export function reconcileSpokenExtras(cart: any[], turns: Turn[], menu: any[]): SpokenExtraResult {
  const asks: ExtraAsk[] = [];
  const finish = (unnamed: string[]): SpokenExtraResult => Object.assign(unnamed, { asks });
  if (!Array.isArray(cart) || !menu?.length) return finish([]);
  const vocab = menuVocabulary(menu);
  const unnamed: string[] = [];
  let previousCaller = "";
  for (let turnIndex = 0; turnIndex < turns.length; turnIndex++) {
    const turn = turns[turnIndex];
    if (turn.speaker !== "caller" || /[?¿]/.test(turn.text)) continue;
    for (const bit of spokenBits(turn.text)) {
      const token = menuToken(bit.token, vocab);
      if (!token) continue;
      const forms = matchForms(token, vocab);
      const synonym = familyWords(token, vocab).length > 1;
      const base = targetLines(bit.clause, cart, menu);
      let targets = narrowTargets(bit.clause, token, base, menu, vocab);
      const sideCue = bit.cue === "side" || bit.cue === "lado" || bit.cue === "aparte";
      if (sideCue) {
        const sideLines = cart.filter((line) => presentHasForms(forms, linePresent(line, menu)));
        if (sideLines.length) targets = sideLines;
      }
      const anaphor = anaphorTargets(bit.clause, token, previousCaller, cart, menu, vocab);
      if (anaphor === "hold") {
        if (!unnamed.includes(token)) unnamed.push(token);
        continue;
      }
      if (anaphor) targets = anaphor;
      if (bit.withdrawn) {
        const at = unnamed.indexOf(token);
        if (at >= 0) unnamed.splice(at, 1);
        const spokenForms = forms;
        for (const line of targets) {
          const item = menu.find((row) => row.id === line.itemId);
          line.modifiers = (line.modifiers || []).filter((mod: any) => {
            const option = plain(String(mod.option || ""));
            const optionForms = option.split(" ").flatMap((word) => normalizedForms(word));
            if (!optionForms.some((form) => spokenForms.has(form))) return true;
            const groups = item?.modifierGroups || [];
            const group = groups.find((entry: any) => plain(entry.name || "") === plain(mod.step || ""))
              || groups.find((entry: any) => (entry.options || []).some((choice: any) => plain(optionLabel(choice)) === option));
            return !group || Number(group.minSelections) >= 1;
          });
        }
        continue;
      }
      const namedLine = dishKeysIn(bit.clause).length > 0 && base.length < cart.length;
      const narrowed = targets.length < base.length;
      const lineScoped = namedLine || narrowed || sideCue || !!anaphor || targets.length < 2;
      const has = (line: any) => presentHasForms(forms, linePresent(line, menu));
      const eligible = targets.filter((line) => lineCouldTake(line, forms, menu));
      const covered = lineScoped ? targets.some(has) : eligible.length === 0 ? !synonym : eligible.every(has);
      if (covered || unnamed.includes(token)) continue;
      if (!lineScoped && eligible.length > 1) {
        const language = dishLanguage(turn.text);
        const question = whichDishQuestion(token, eligible, menu, language);
        const askedAt = questionWasSpoken(turns, turns.length, question);
        const later: Turn[] = [];
        if (askedAt > turnIndex) {
          for (let i = askedAt + 1; i < turns.length && later.length < 2; i++) {
            if (turns[i].speaker === "caller") later.push(turns[i]);
          }
        }
        let choice: "both" | "none" | any | null = null;
        for (const attempt of later) {
          if (!choiceAttempt(attempt.text)) continue;
          const picked = answerChoice(attempt.text, eligible, menu, has);
          if (picked && picked !== "past") { choice = picked; break; }
        }
        if (choice === "none") { asks.push({ token, question, language, resolution: "none" }); continue; }
        const chosen = choice === "both" ? eligible.filter((line) => !has(line)) : choice ? [choice] : [];
        if (chosen.length && chosen.every((line) => placeExtra(line, forms, menu, turn.text))) {
          asks.push({ token, question, language, resolution: choice === "both" ? "both" : "applied" });
          continue;
        }
        asks.push({ token, question, language, resolution: "hold" });
      }
      unnamed.push(token);
    }
    previousCaller = turn.text;
  }
  return finish(unnamed);
}

/** Each required group is confirmed on its own. A catalog default is not an excuse unless Carlos listed it. */
const TORTILLA_WORD = /\b(?:tortillas?|comal|harina|flour|maiz|corn|homemade|hecha)\b/;
const DISH_MENTION = /\b(?:tacos?|quesadillas?|gorditas?|burritos?|tortas?|sopes?|menudos?|moles?|fajitas?|platillos?|guisados?|rellenos?)\b/;
function callerSaidTortilla(turns: Turn[], dish: RegExp): boolean {
  let active = false;
  for (const turn of turns) {
    if (turn.speaker !== "caller") continue;
    const p = plain(turn.text);
    if (dish.test(p)) active = true;
    else if (DISH_MENTION.test(p)) active = false;
    if (!active) continue;
    if (TORTILLA_WORD.test(p)) return true;
  }
  return false;
}
const TORTILLA_ANSWER = /\b(?:tortillas?|comal|harina|flour|maiz|corn|homemade|hecha|taquer[ao]s?|street|chicos)\b/;
/** A real tortilla choice, including street words. "normal" counts when it answers the tortilla. */
function callerAnsweredTortilla(turns: Turn[], dish: RegExp): boolean {
  let active = false;
  for (const turn of turns) {
    if (turn.speaker !== "caller") continue;
    const p = plain(turn.text);
    if (dish.test(p)) active = true;
    else if (DISH_MENTION.test(p)) active = false;
    const negated = /\bno\b[^.]{0,16}\b(?:normal|taquer|chico|street)\b/.test(p);
    const streetAnswer = !negated && (TORTILLA_ANSWER.test(p) || /\bde los chicos\b/.test(p) || (/\bnormal(?:es)?\b/.test(p) && !/\b(?:dorad|preparad)\b/.test(p)));
    if (streetAnswer && (active || !DISH_MENTION.test(p))) return true;
    if (!active) continue;
    if (TORTILLA_ANSWER.test(p) || /\bde los chicos\b/.test(p)) return true;
    if (/\bnormal(?:es)?\b/.test(p) && !/\b(?:dorad|preparad)\b/.test(p)) return true;
  }
  return false;
}
function staffAskedTortilla(turns: Turn[], dish: RegExp): boolean {
  return turns.some((turn) => {
    if (turn.speaker !== "staff" || !/[?¿]/.test(turn.text)) return false;
    const p = plain(turn.text);
    const address = /\b(?:direccion|address|numero|casa|calle)\b/.test(p) || /\b[a-z]+ street\b/.test(p);
    const tortilla = /\b(?:tortilla|comal|harina|taquer|flour|homemade|maiz|corn)\b/.test(p);
    if (address && !tortilla) return false;
    if (!tortilla && !/\bstreet\b/.test(p)) return false;
    if (dish.test(p)) return true;
    return !DISH_MENTION.test(p);
  });
}
/** Q2: one tortilla question, then comal. A line that was never asked stays on hold. */
function confirmComalAfterOneAsk(line: any, item: any, turns: Turn[]): void {
  const id = String(line?.itemId || "");
  const kind = /^sq-taco-/.test(id) ? "taco" : /^sq-quesadilla-/.test(id) ? "quesadilla" : "";
  if (!kind) return;
  const dish = kind === "taco" ? /\btacos?\b/ : /\bquesadillas?\b/;
  const group = (item.modifierGroups || []).find((entry: any) => /tortilla options/i.test(String(entry?.name || "")));
  if (!group) return;
  const marker = `confirmar ${group.name}`;
  const hasTortilla = (line.modifiers || []).some((mod: any) => plain(mod.step || "") === plain(group.name));
  if (hasTortilla && !(line.elviNotes || []).includes(marker)) return;
  if (!staffAskedTortilla(turns, dish)) return;
  if (callerAnsweredTortilla(turns, dish)) return;
  const option = (group.options || []).map(oname).find((name: string) => /comal|homemade/i.test(name) && !/extra/i.test(name));
  if (!option) return;
  const alreadyComal = (line.modifiers || []).find((mod: any) => /comal|homemade/i.test(String(mod.option || "")) && !/extra/i.test(String(mod.option || "")));
  if (!alreadyComal) {
    const optionNames = new Set((group.options || []).map(oname).map((name: string) => plain(name)));
    line.modifiers = [...(line.modifiers || []).filter((mod: any) => plain(mod.step || "") !== plain(group.name) && !optionNames.has(plain(mod.option || ""))), { step: group.name, option }];
  }
  if ((line.elviNotes || []).includes(marker)) {
    line.elviNotes = (line.elviNotes || []).filter((note: string) => note !== marker);
    if (!line.elviNotes.length) delete line.elviNotes;
  }
  if (!(line.elviNotes || []).some((note: string) => /^confirmar\b/i.test(note))) delete line.validation;
}
/** Q3: those four platters are comal when no tortilla was said. The $4 extra is not the default, so the included tortillas stay and the line is noted. */
function applyPlatterComal(line: any, item: any, turns: Turn[]): void {
  const blob = `${item?.squareCatalogObjectId || ""} ${item?.id || ""} ${item?.squareVariationId || ""}`;
  if (!EXTRA_TORTILLAS.itemIds.some((id) => blob.includes(id))) return;
  const name = plain(`${item?.name || ""} ${item?.id || ""}`);
  const dish = /fajita/.test(name) ? /\bfajitas?\b/ : /mole/.test(name) ? /\bmoles?\b/ : /relleno/.test(name) ? /\brellenos?\b/ : /\b(?:platillos?|guisados?)\b/;
  if (callerSaidTortilla(turns, dish)) return;
  if ((line.elviNotes || []).includes("comal")) return;
  line.elviNotes = [...(line.elviNotes || []), "comal"];
}
export function noteUnspokenRequiredChoice(cart: any[], turns: Turn[], menu: any[]): void {
  for (const line of cart) {
    const item = menu.find((row) => row.id === line.itemId);
    if (!item) continue;
    const keys = lineChoiceKeys(item);
    const combo = keys.includes("combo");
    const lineQty = Number(line.quantity) || 1;
    const siblings = siblingQuantities(cart, menu, keys);
    for (const group of item.modifierGroups || []) {
      if ((group.minSelections ?? 0) < 1) continue;
      const options = (group.options || []).map((option: any) => typeof option === "string" ? option : option?.name || "").filter(Boolean);
      if (options.length < 2) continue;
      const groupName = plain(group.name || "");
      const belongs = (option: string) => {
        const spoken = plain(option);
        return options.some((name) => { const catalog = plain(name); return !!spoken && (catalog === spoken || catalog.startsWith(spoken) || spoken.startsWith(catalog)); });
      };
      const selected = (line.modifiers || []).filter((mod: any) => {
        const step = plain(mod.step || "");
        if (step === groupName) return true;
        return belongs(String(mod.option || "")) && step !== groupName;
      }).map((mod: any) => String(mod.option || ""));
      const approved = houseDefaultOption(item, group);
      const approvedName = approved && options.find((name) => plain(name) === plain(approved));
      if (approvedName) {
        const others = options.filter((name) => plain(name) !== plain(approvedName));
        const saidOther = others.length > 0 && choiceSpoken(turns, keys, tokensFor(others, options), combo, lineQty, siblings);
        const hasOther = (line.modifiers || []).some((mod: any) => others.some((name) => plain(mod.option || "") === plain(name)));
        const hasApproved = selected.some((name) => plain(name) === plain(approvedName)) || (line.modifiers || []).some((mod: any) => {
          const option = String(mod.option || "");
          return textHitsTokens(option, tokensFor([approvedName], options)) && !others.some((name) => textHitsTokens(option, tokensFor([name], options)));
        });
        const saidOnThisDish = (() => {
          let active: string[] = [];
          for (const turn of turns) {
            const named = dishKeysIn(normalizeSpoken(turn.text));
            if (turn.speaker === "caller" && named.length) active = named;
            if (turn.speaker !== "caller") continue;
            const scope = named.length ? named : active;
            if (!scope.some((key) => keys.includes(key))) continue;
            if (others.some((name) => textHitsTokens(normalizeSpoken(turn.text), tokensFor([name], options)))) return true;
          }
          return false;
        })();
        if (saidOther && !hasOther && (!hasApproved || saidOnThisDish)) {
          const spokenOther = others.find((name) => choiceSpoken(turns, keys, tokensFor([name], options), combo, lineQty, siblings));
          if (spokenOther) {
            line.modifiers = [...(line.modifiers || []).filter((mod: any) => plain(mod.step || "") !== groupName), { step: group.name, option: spokenOther }];
            const marker = `confirmar ${group.name}`;
            const before = (line.elviNotes || []).filter((note: string) => /^confirmar\b/i.test(note));
            const onlyThis = before.length === 1 && before[0] === marker;
            if ((line.elviNotes || []).includes(marker)) line.elviNotes = (line.elviNotes || []).filter((note: string) => note !== marker);
            if (line.elviNotes && !line.elviNotes.length) delete line.elviNotes;
            if (onlyThis) delete line.validation;
            continue;
          }
        }
        if (hasApproved && !hasOther) {
          const marker = `confirmar ${group.name}`;
          const before = (line.elviNotes || []).filter((note: string) => /^confirmar\b/i.test(note));
          const onlyThis = before.length === 1 && before[0] === marker;
          if ((line.elviNotes || []).includes(marker)) line.elviNotes = (line.elviNotes || []).filter((note: string) => note !== marker);
          if (line.elviNotes && !line.elviNotes.length) delete line.elviNotes;
          if (onlyThis) delete line.validation;
          continue;
        }
        if (!saidOther && !hasOther) {
          if (!selected.length) line.modifiers = [...(line.modifiers || []), { step: group.name, option: approvedName }];
          const marker = `confirmar ${group.name}`;
          const before = (line.elviNotes || []).filter((note: string) => /^confirmar\b/i.test(note));
          const onlyThis = before.length === 1 && before[0] === marker;
          if ((line.elviNotes || []).includes(marker)) line.elviNotes = (line.elviNotes || []).filter((note: string) => note !== marker);
          if (line.elviNotes && !line.elviNotes.length) delete line.elviNotes;
          if (onlyThis) delete line.validation;
          continue;
        }
      }
      const names = selected.length ? selected : (group.defaultOptions || []).slice(0, 1);
      if (!names.length) {
        const marker = `confirmar ${group.name}`;
        if (!(line.elviNotes || []).includes(marker)) line.elviNotes = [...(line.elviNotes || []), marker];
        line.validation = "unresolved";
        continue;
      }
      const tokens = tokensFor(names, options);
      const knownDish = keys.some((key) => new RegExp(`^(?:${DISH_WORD})$`).test(key));
      const callerSentences = turns.filter((turn) => turn.speaker === "caller").map((turn) => plain(turn.text));
      const itemWords = new Set(plain(`${item?.name || ""} ${item?.id || ""}`).split(" ").filter((word) => word.length >= 4));
      const optionToken = (name: string) => plain(name).split(" ").filter((word) => word.length >= 5 && !itemWords.has(word));
      const exactSelected = (line.modifiers || []).map((mod: any) => String(mod.option || "")).filter((option) => options.some((name) => plain(name) === plain(option)));
      const selectedTokens = new Set(exactSelected.flatMap(optionToken));
      const sentenceHas = (sentence: string, word: string) => new RegExp(`\\b${word}s?\\b`).test(sentence);
      const aboutThis = (sentence: string) => {
        const named = dishKeysIn(sentence);
        return !named.some((key) => !keys.includes(key));
      };
      const spokeThisOption = exactSelected.some((name) => optionToken(name).some((word) => callerSentences.some((sentence) => aboutThis(sentence) && sentenceHas(sentence, word))));
      const spokeDifferentOption = options.some((name) => {
        if (exactSelected.some((chosen) => plain(chosen) === plain(name))) return false;
        return optionToken(name).some((word) => !selectedTokens.has(word) && callerSentences.some((sentence) => aboutThis(sentence) && sentenceHas(sentence, word) && ![...selectedTokens].some((chosen) => sentenceHas(sentence, chosen))));
      });
      const meatGroup = /carne|meat|nacho/i.test(String(group.name || ""));
      if (choiceSpoken(turns, keys, tokens, combo, lineQty, siblings) || (!knownDish && meatGroup && spokeThisOption && !spokeDifferentOption)) {
        if (selected.length) {
          const marker = `confirmar ${group.name}`;
          const before = (line.elviNotes || []).filter((note: string) => /^confirmar\b/i.test(note));
          const onlyThis = before.length === 1 && before[0] === marker;
          if ((line.elviNotes || []).includes(marker)) line.elviNotes = (line.elviNotes || []).filter((note: string) => note !== marker);
          if (line.elviNotes && !line.elviNotes.length) delete line.elviNotes;
          if (onlyThis) delete line.validation;
        }
        continue;
      }
      const marker = `confirmar ${group.name}`;
      if (!(line.elviNotes || []).includes(marker)) line.elviNotes = [...(line.elviNotes || []), marker];
      line.validation = "unresolved";
    }
    noteDrinkSize(line, item, turns, keys, menu);
    noteAskedExtraTortillas(line, item, turns, keys);
    applyPlatterComal(line, item, turns);
    confirmComalAfterOneAsk(line, item, turns);
  }
}

function noteAskedExtraTortillas(line: any, item: any, turns: Turn[], keys: string[]): void {
  const itemIds = `${item?.squareCatalogObjectId || ""} ${item?.id || ""}`;
  if (!EXTRA_TORTILLAS.itemIds.some((id) => itemIds.includes(id))) return;
  const group = (item.modifierGroups || []).find((entry: any) => entry?.id === EXTRA_TORTILLAS.groupId);
  if (!group) return;
  const optionById = (id: string) => (group.options || []).find((choice: any) => choice?.id === id);
  let active: string[] = [];
  let ask: "comal" | "flour" | "unspecified" | null = null;
  const classify = (text: string) => {
    const comal = /\b(?:comal|homemade)\b/.test(text);
    const flour = /\b(?:harina|flour)\b/.test(text);
    return comal === flour ? "unspecified" as const : comal ? "comal" as const : "flour" as const;
  };
  const inScope = (named: string[]) => {
    const scope = named.length ? named : active;
    return !(keys.length && scope.length && !scope.some((key) => keys.includes(key)));
  };
  for (let index = 0; index < turns.length; index++) {
    const turn = turns[index];
    const named = dishKeysIn(normalizeSpoken(turn.text));
    if (turn.speaker === "caller" && named.length) active = named;
    const text = plain(normalizeSpoken(turn.text));
    const asksMore = /\btortillas?\b/.test(text) && /\b(?:mas|extra|otras|aparte|additional|more|another)\b/.test(text);
    if (turn.speaker === "caller" && asksMore && inScope(named)) ask = classify(text);
    if (turn.speaker !== "staff" || !asksMore) continue;
    const reply = turns[index + 1];
    if (reply?.speaker === "caller" && acceptsReadback(reply.text) && inScope(active)) ask = classify(text);
  }
  if (!ask) return;
  const marker = `confirmar ${group.name}`;
  if (ask === "unspecified") {
    if (!(line.elviNotes || []).includes(marker)) line.elviNotes = [...(line.elviNotes || []), marker];
    line.validation = "unresolved";
    return;
  }
  const option = optionById(ask === "comal" ? EXTRA_TORTILLAS.comalOptionId : EXTRA_TORTILLAS.flourOptionId);
  if (!option?.name) {
    if (!(line.elviNotes || []).includes(marker)) line.elviNotes = [...(line.elviNotes || []), marker];
    line.validation = "unresolved";
    return;
  }
  const already = (line.modifiers || []).some((mod: any) => mod?.option === option.name);
  if (!already) line.modifiers = [...(line.modifiers || []), { step: group.name, option: option.name }];
  if ((line.elviNotes || []).includes(marker)) {
    line.elviNotes = (line.elviNotes || []).filter((note: string) => note !== marker);
    if (!line.elviNotes.length) delete line.elviNotes;
  }
}

function drinkKey(item: any): string {
  const name = plain(`${item?.name || ""} ${item?.id || ""}`);
  if (/horchata/.test(name)) return "horchata";
  if (/jamaica/.test(name)) return "jamaica";
  return name.replace(/\d+\s*oz/g, " ").replace(/\s+/g, " ").trim();
}

function familySizes(menu: any[], item: any): string[] {
  const key = drinkKey(item);
  const sizes = new Set<string>();
  for (const row of menu) {
    if (drinkKey(row) !== key) continue;
    const size = ozOf(`${row.name || ""} ${row.id || ""}`);
    if (size) sizes.add(size);
  }
  return [...sizes];
}

function askedCup(text: string): "32oz" | "other" | null {
  const spoken = spokenChoiceWords(text);
  if (spoken.has("32oz") || spoken.has("grande") || spoken.has("big") || spoken.has("large")) return "32oz";
  if (/\b(?:chica|chico|small|little|16oz|20oz)\b/.test(plain(text))) return "other";
  return null;
}

/** One catalog size is not an unspoken choice. A size the catalog does not sell stays a mismatch. */
function noteDrinkSize(line: any, item: any, turns: Turn[], keys: string[], menu: any[]): void {
  const sizes = familySizes(menu, item);
  if (sizes.length < 2) {
    const only = sizes[0] || "";
    let active = false;
    for (const turn of turns) {
      const spoken = normalizeSpoken(turn.text);
      const named = keys.some((key) => new RegExp(`\\b${key}s?\\b`).test(spoken));
      if (turn.speaker === "caller" && named) active = true;
      if (turn.speaker === "caller" && dishKeysIn(spoken).length && !named) active = false;
      if (turn.speaker !== "caller" || (!named && !active)) continue;
      const asked = askedCup(turn.text);
      if (asked === "other" && only === "32oz") {
        if (!(line.elviNotes || []).includes("confirmar tamaño distinto")) line.elviNotes = [...(line.elviNotes || []), "confirmar tamaño distinto"];
        line.validation = "unresolved";
      }
    }
    return;
  }
  const spoken = sizes.some((size) => choiceSpoken(turns, keys, [size, "grande", "big", "large"], false));
  if (spoken) return;
  if (!(line.elviNotes || []).includes("confirmar tamaño")) line.elviNotes = [...(line.elviNotes || []), "confirmar tamaño"];
  line.validation = "unresolved";
}

/** Drop a catalog add that repeats a line already on the final cart, and keep only adds that remain. */
export function settleAffirmedAdds(cart: any[], menu: any[], result: AffirmedStaffResult): AffirmedStaffResult {
  const prior = new Set(result.priorIds || []);
  for (let i = cart.length - 1; i >= 0; i--) {
    const line = cart[i];
    if (!result.added.includes(String(line.itemId))) continue;
    const kind = cart.map((item, at) => at === i ? null : lineConflict(String(menu.find((row) => row.id === line.itemId)?.name || ""), item, menu)).find((value) => value);
    const other = cart.find((item, at) => at !== i && lineConflict(String(menu.find((row) => row.id === line.itemId)?.name || ""), item, menu));
    if (!other || !kind) continue;
    cart.splice(i, 1);
    if (kind === "garbled") {
      const flag = `near:${other.itemId}`;
      if (!result.flagged.includes(flag)) result.flagged.push(flag);
      result.fired = true;
    }
  }
  const ids = new Set(cart.map((line) => String(line.itemId)));
  result.added = result.added.filter((id) => ids.has(id) && !prior.has(id));
  delete result.priorIds;
  return result;
}

/** Add listed lines that are missing. A conflict keeps the caller's line and records a reason. Never overwrite or delete. */
export function applyAffirmedStaffList(cart: any[], turns: Turn[], menu: any[]): AffirmedStaffResult {
  const result: AffirmedStaffResult = { fired: false, added: [], flagged: [], priorIds: cart.map((line) => String(line.itemId || "")) };
  if (!staffReadback(turns)) applyParsedStaffList(cart, turns, menu, result);
  addConfirmedCatalog(cart, turns, menu, result);
  return result;
}

function applyParsedStaffList(cart: any[], turns: Turn[], menu: any[], result: AffirmedStaffResult) {
  let chosen = -1;
  for (let i = turns.length - 2; i >= 0; i--) {
    const staff = turns[i];
    const next = turns[i + 1];
    if (staff.speaker !== "staff" || next.speaker !== "caller") continue;
    if (!cleanYes(next.text) || isQuestionOrUpsell(staff.text)) continue;
    const listed = parseList(staff.text).some((line) => line.meat);
    const drink = catalogMentions(staff.text, menu).some((hit) => isDrinkHit(menu, hit));
    if (!listed && !drink) continue;
    chosen = i;
    break;
  }
  if (chosen < 0) return result;
  result.fired = true;
  const staff = turns[chosen];
  const lines = parseList(staff.text).filter((line) => line.meat);
  const callerSaid = turns.slice(0, chosen).filter((turn) => turn.speaker === "caller" && !/[?¿]/.test(turn.text)).flatMap((turn) => parseList(turn.text));
  const laterCaller = plain(turns.slice(chosen + 2).filter((turn) => turn.speaker === "caller").map((turn) => turn.text).join(" "));
  const laterMeat = /\b(?:mejor|cambia|quita|en vez)\b/.test(laterCaller) ? meatIn(laterCaller) : null;
  for (const line of lines) {
    const callerSame = callerSaid.filter((said) => famOf(said.kind) === famOf(line.kind) && said.meat === line.meat);
    const callerOther = callerSaid.filter((said) => famOf(said.kind) === famOf(line.kind) && said.meat && said.meat !== line.meat);
    const existingSame = cart.filter((item) => sameFamily(item, line) && meatOfLine(item) === line.meat);
    const callerStyle = [...callerSame].reverse().find((said) => said.style)?.style;
    const retracted = laterMeat ? laterMeat !== line.meat : (/\b(?:quita|no quiero)\b/.test(laterCaller) && laterCaller.includes(line.kind));
    if (retracted || (callerOther.length && !callerSame.length)) {
      const kept = existingSame[0] || cart.find((item) => sameFamily(item, line) && meatOfLine(item) === (laterMeat || callerOther[0]?.meat)) || cart.find((item) => sameFamily(item, line));
      result.flagged.push(`${retracted ? "deleted" : "meat"}:${kept?.itemId || line.kind}`);
      continue;
    }
    if (existingSame.length) {
      const item = existingSame[0];
      const callerQty = callerSame.length ? callerSame[callerSame.length - 1].qty : undefined;
      const have = styleOfLine(item);
      if ((callerQty != null && line.qty !== callerQty) || (callerQty == null && (Number(item.quantity) || 1) !== line.qty)) result.flagged.push(`quantity:${item.itemId}`);
      if ((callerStyle && line.style && callerStyle !== line.style) || (!callerStyle && have && line.style && have !== line.style)) result.flagged.push(`style:${item.itemId}`);
      continue;
    }
    const created: any = { itemId: "", quantity: line.qty, modifiers: [] };
    setLine(created, line, menu);
    if (!created.itemId) continue;
    if (callerStyle && line.style && callerStyle !== line.style) result.flagged.push(`style:${created.itemId}`);
    cart.push(created);
    result.added.push(String(created.itemId));
  }
  const callerOrder = turns.slice(0, chosen).filter((turn) => turn.speaker === "caller" && !/[?¿]/.test(turn.text)).map((turn) => turn.text).join(" ");
  const callerDrinks = catalogMentions(callerOrder, menu).filter((hit) => isDrinkHit(menu, hit));
  for (const hit of catalogMentions(staff.text, menu).filter((item) => isDrinkHit(menu, item))) {
    if (callerDrinks.some((drink) => drink.id === hit.id)) continue;
    const family = drinkFamily(hit.label);
    const other = callerDrinks.find((drink) => drink.id !== hit.id && drinkFamily(drink.label) === family);
    if (!other) continue;
    const kept = cart.find((item) => item.itemId === other.id);
    const flag = `brand:${kept?.itemId || other.id}`;
    if (!result.flagged.includes(flag)) result.flagged.push(flag);
  }
  for (const clause of clausesOf(staff.text)) {
    const parsed = parseList(clause).find((line) => line.meat);
    if (!parsed) continue;
    const item = cart.find((entry) => sameFamily(entry, parsed) && meatOfLine(entry) === parsed.meat);
    if (item) attachClauseOption(item, menu, clause);
  }
  return result;
}

export function applyStaffRecap(cart: any[], turns: Turn[], menu: any[], shadow = false): boolean {
  const txt = staffRecapText(turns); if (!txt) return false;
  const lines = parseList(txt); if (lines.length < 2 || lines.some((e) => !e.meat)) return false;
  const nx = turns.find((t, i) => i > 0 && t.speaker === "caller" && /^(?:no\b|falta|cambia)/.test(plain(t.text)) && turns.slice(0, i).some((s) => s.speaker === "staff" && plain(s.text).includes(txt.slice(0, 12))));
  if (nx) return false;
  // Put the rebuilt recap where staff said it, so a following "Sí" is still the answer. Appending it at the end hides that yes.
  let at = -1;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].speaker !== "staff" || !RECAP.test(plain(turns[i].text))) continue;
    if (staffRecapText(turns.slice(0, i + 1)) === txt) { at = i; break; }
  }
  const heard = { speaker: "staff" as const, text: "te tengo " + txt };
  const placed = at >= 0 ? [...turns.slice(0, at + 1), heard, ...turns.slice(at + 1)] : [...turns, heard];
  if (!applyStaffReadback(cart, placed, menu, shadow)) return false;
  applyQdPreparada(cart, turns.map((t) => ({ ...t, text: preparadaWords(t.text) })));
  const sinCrema = /\b(?:no|sin) crema\b/.test(txt);
  for (const l of cart) { if (kindOfLine(l) !== "qd") continue;
    if ((l.modifiers || []).some((m: any) => /DELUXE Preparada/i.test(String(m.option))) && !QD_DLX.test(String(l.itemId))) {
      l.itemId = DLX_ID; l.modifiers = [{ step: "(QD) Style", option: "(QD) DELUXE Preparada" }, ...(l.modifiers || []).filter((m: any) => !/\(QD\)|DELUXE|APARTE/i.test(String(m.option)))]; }
    if (sinCrema && QD_DLX.test(String(l.itemId)) && !(l.elviNotes || []).some((n: string) => /crema/i.test(n))) l.elviNotes = [...(l.elviNotes || []), "sin crema"]; }
  return true;
}

// rolando1 (CA4f6740, Oct 31 1:21 PM ET): "doradas … ¿preparadas? … de las que dicen verdura" = DELUXE Preparada.
export const preparadaWords = (s: string) => String(s || "").replace(/\b(?:de )?(?:las|los) que (?:dicen|traen|llevan|tienen) (?:la )?verduras?\b|\bcon (?:toda )?(?:la )?verduras?\b|\bwith (?:the )?veggies\b/giu, "preparadas");
// marta1 (CAc8d287, Oct 31 1:15 PM ET): 2 QCO buche → "buche con chorizo" → staff "Buche con chorizo, las dos." rang
// 2 plain buche + 1 buche/chorizo; "una de chicharrón prestado" (STT for prensado) never rang.
const MIX = /\b([a-z]+) con ([a-z]+)\b[^|]*?\b(?:las|los) (?:dos|tres|cuatro|cinco)\b|\b(?:las|los) (dos|tres|cuatro|cinco)\b[^|]*?\b([a-z]+) con ([a-z]+)\b/;
export function applyMixAll(cart: any[], turns: Turn[], menu: any[]): boolean {
  let ch = false;
  for (const t of turns) { const m = plain(t.text).match(MIX); if (!m) continue; const a = meatIn(m[1] || m[4] || ""), b = meatIn(m[2] || m[5] || ""); if (!a || !b || a === b) continue;
    const ls = cart.filter((l) => kindOfLine(l) && (l.modifiers || []).some((x: any) => meatIn(plain(x.option)) === a)); if (ls.length < 2) continue;
    const mixed = ls.find((l) => (l.modifiers || []).some((x: any) => meatIn(plain(x.option)) === b)); if (!mixed) continue;
    const n = ls.filter((l) => kindOfLine(l) === kindOfLine(mixed)).reduce((s, l) => s + (Number(l.quantity) || 1), 0);
    const want = m[3] ? numOf(m[3]) : numOf(plain(t.text).match(/\b(?:las|los) (dos|tres|cuatro|cinco)\b/)![1]);
    for (const l of ls) if (l !== mixed && kindOfLine(l) === kindOfLine(mixed)) cart.splice(cart.indexOf(l), 1);
    mixed.quantity = Math.min(want, n) || want; ch = true; }
  return ch;
}
export const fixPrensadoStt = (s: string) => String(s || "").replace(/\bchicharr[oó]n (?:prestado|pensado|presado|prendado)\b/giu, "chicharrón prensado");
/** "Y una de chicharrón prensado" in a quesadilla/taco run (staff "También de comal") with no line of that meat → add it. */
export function addSaidMeatLine(cart: any[], turns: Turn[], menu: any[]): boolean {
  let ch = false;
  turns.forEach((t, i) => { if (t.speaker !== "caller") return; const p = plain(fixPrensadoStt(t.text));
    const m = p.match(new RegExp(`\\b(${NUMW}) (?:de |del )(?:chicharron )?([a-z]+)\\b`)); if (!m) return; const meat = meatIn(m[2]); if (!meat || /\b(?:tacos?|quesadillas?|tortas?|burritos?|gorditas?|orden)\b/.test(p)) return;
    if (cart.some((l) => (l.modifiers || []).some((x: any) => meatIn(plain(x.option)) === meat) || plain(String(l.itemId)).includes(meat))) return;
    const ctx = turns.slice(Math.max(0, i - 4), i + 3).map((x) => plain(x.text)).join(" | ");
    const kind: Kind | null = /\bquesadillas?\b/.test(ctx) ? "quesadilla" : /\btacos?\b/.test(ctx) ? "taco" : null; if (!kind) return;
    if (turns.slice(i + 1, i + 3).some((x) => x.speaker === "staff" && /^no\b|no (?:tenemos|hay)|se (?:nos )?acab/.test(plain(x.text)))) return;
    const l: any = { itemId: (baseItem(menu, kind) || {}).id, quantity: numOf(m[1]) || 1, modifiers: [] }; if (!l.itemId) return;
    setLine(l, { kind, meat, qty: l.quantity, style: /\bcomal\b/.test(ctx) ? "comal" : undefined }, menu);
    if (!(l.modifiers || []).some((x: any) => meatIn(plain(x.option)) === meat)) return; cart.push(l); ch = true; });
  return ch;
}
export function applyMarta1(cart: any[], turns: Turn[], menu: any[]) { applyMixAll(cart, turns, menu); addSaidMeatLine(cart, turns, menu); }

// alex3 (CA63e343, Oct 31 2:10 PM ET): staff half-repeat "Tres ques," rang a phantom 3 QST bistec next to the 3 QD bistec
// the caller ordered; "una guarda chata" (ASR) → staff "un agua de horchata" was missed.
const Q_PLAIN = /^sq-quesadilla-/i, Q_DORADA = /^sq-qd-/i;
const QUES_WORD = /\bques(?:adillas?|o?s)?\b/g;
/** A plain quesadilla line twinning a QD line (same qty + meat) is a truncated staff repeat unless the caller asked for quesadillas twice. */
export function dropTruncatedRepeatTwin(cart: any[], turns: Turn[]): boolean {
  const asks = turns.filter((t) => t.speaker === "caller" && /\bquesadillas?\b/.test(plain(t.text))).length;
  let ch = false;
  for (let i = cart.length - 1; i >= 0; i--) { const l = cart[i]; if (!Q_PLAIN.test(String(l.itemId))) continue;
    const m = qdMeat(l); if (!m) continue;
    const twin = cart.some((d) => d !== l && Q_DORADA.test(String(d.itemId)) && (d.quantity || 1) === (l.quantity || 1) && qdMeat(d) === m);
    const qLines = cart.filter((d) => Q_PLAIN.test(String(d.itemId)) || Q_DORADA.test(String(d.itemId))).length;
    if (twin && asks < qLines) { cart.splice(i, 1); ch = true; } }
  return ch;
}
const DRINK_ASR: Array<[RegExp, RegExp, string]> = [
  [/\b(?:guar?d?a\s*chata|agua\s*(?:de\s*)?chata|hor?chata|orchata|ojata)\b/, /\bhorchata\b/, "sq-drink-agua-fresca-horchata-32oz-HL6HPK"],
  [/\b(?:ja\s*maica|agua\s*(?:de\s*)?maica|hamaica)\b/, /\bjamaica\b/, "sq-drink-agua-fresca-jamaica-32oz-ZLA3ZG"],
];
/** Caller says a garbled agua fresca and the next staff turn names it → add it once (qty from the staff/caller "un/dos"). */
export function addStaffConfirmedDrink(cart: any[], turns: Turn[], menu: any[]): boolean {
  let ch = false;
  turns.forEach((t, i) => { if (t.speaker !== "caller") return; const c = plain(t.text);
    for (const [asr, name, id] of DRINK_ASR) { if (!asr.test(c)) continue;
      const st = turns.slice(i + 1, i + 3).find((x) => x.speaker === "staff"); if (!st || !name.test(plain(st.text))) continue;
      const staffSaid = plain(st.text);
      const availabilityOnly = /\b(?:is|are|it s)\s+available\b|\bdisponible\b|\bsi hay\b|\bwe have\b/.test(staffSaid)
        && !/\b(?:un|una|one|dos|tres|two|three|\d+)\s+(?:aguas?\s+de\s+)?(?:horchatas?|jamaicas?)\b|\b(?:got it|te tengo|anotad[oa]|listo)\b/.test(staffSaid);
      if (availabilityOnly) continue;
      if (cart.some((l) => String(l.itemId).includes(id.split("-").slice(0, 5).join("-")))) continue;
      if (menu?.length && !menu.some((m: any) => m.id === id)) continue;
      const q = plain(st.text).match(/\b(dos|tres|cuatro|2|3|4)\s+aguas?\b/); const qty = q ? ({ dos: 2, tres: 3, cuatro: 4 } as any)[q[1]] || Number(q[1]) : 1;
      cart.push({ itemId: id, quantity: qty, modifiers: [], readback: name.source.replace(/\\b/g, "") }); ch = true; } });
  return ch;
}
export function applyAlex3(cart: any[], turns: Turn[], menu: any[]) { dropTruncatedRepeatTwin(cart, turns); addStaffConfirmedDrink(cart, turns, menu); addStrongAsrHorchata(cart, turns); }

// andrew1 (CA67453b, Oct 31 3:46 PM ET): "un sopesazo de asada" rang with only "Mild Salsa Asada" and no meat.
// "de asada" on a dish with a meat step = carne asada = Bistec, never a salsa pick (unless "salsa asada" was said).
const SOPES = /^sq-sope(?:s|z)a?so/i;
const ASADA_MEAT = (t: string) => /\b(?:de|con)\s+(?:as\s+)?asada\b/.test(t) && !/\bsalsa\s+(?:de\s+)?asada\b/.test(t);
const hasMeat = (l: any) => (l.modifiers || []).some((m: any) => /carne|meat/i.test(String(m.step)));
function asadaBistec(l: any) {
  l.modifiers = [{ step: "(A) Elvis Carne / Meat Options", option: "Bistec / Steak" }, ...(l.modifiers || []).map((m: any) => /^Mild Salsa Asada$/.test(m.option) ? { ...m, isDefault: true } : m)];
}
export function applySopesAsada(cart: any[], turns: Turn[]): boolean {
  if (!ASADA_MEAT(said(turns, "caller").replace(/\|/g, " ")) ) return false; let ch = false;
  for (const l of cart) if (SOPES.test(String(l.itemId)) && !hasMeat(l)) { asadaBistec(l); ch = true; }
  return ch;
}
export function liveSopesAsada(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const tx = plain(String(input?.transcript || ""));
  if (!ASADA_MEAT(tx)) return r; let ch = false;
  const out = acts.map((a) => { if ((a.type === "add_item" || a.type === "update_item") && SOPES.test(String(a.itemId)) && !hasMeat(a)) { const b = { ...a }; asadaBistec(b); ch = true; return b; } return a; });
  return ch ? { ...r, actions: out } : r;
}

// luis8 (CAf762f3, Oct 31 3:47 PM ET): "dos burritos de deshebrada" → staff "¿grandes o regulares?" → "Regulares" →
// "menos cebolla y cilantro". Elvi rang 2 GRANDE deluxe + a phantom 1 regular deshebrada+bistec.
const BURRITO = /^sq-burrito-/i;
const burMeats = (l: any) => (l.modifiers || []).filter((m: any) => /carne|meat/i.test(String(m.step))).map((m: any) => meatIn(plain(m.option))).filter(Boolean);
export function applyBurritoSaid(cart: any[], turns: Turn[]): boolean {
  let ch = false; const lines = () => cart.filter((l) => BURRITO.test(String(l.itemId)));
  if (!lines().length) return false;
  const callerTx = said(turns, "caller"), all = turns.map((t) => plain(t.text)).join(" | ");
  // 1. counted burritos with one meat: lines beyond that count with an unsaid meat mix are phantoms
  const m = callerTx.match(new RegExp(`\\b(${NUMW}) burritos?(?: (?:regulares|grandes))? de ([a-z]+)`));
  if (m && !/\b(?:otro|otra|mas|y un[oa]?) burritos?\b/.test(callerTx.slice((m.index || 0) + m[0].length))) {
    const n = numOf(m[1]), meat = meatIn(m[2]);
    if (n && meat) for (let i = cart.length - 1; i >= 0 && lines().reduce((a, l) => a + (l.quantity || 1), 0) > n; i--) {
      const l = cart[i]; if (!BURRITO.test(String(l.itemId))) continue; const ms = burMeats(l);
      if (ms.length !== 1 || ms[0] !== meat) { cart.splice(i, 1); ch = true; } }
  }
  // 2. staff "¿grandes o regulares?" → caller's answer sets the size
  turns.forEach((t, i) => { if (t.speaker !== "staff" || !/\bgrandes?\b.*\bregular(?:es)?\b|\bregular(?:es)?\b.*\bgrandes?\b/.test(plain(t.text))) return;
    const ans = turns.slice(i + 1, i + 3).find((x) => x.speaker === "caller"); if (!ans) return; const a = plain(ans.text);
    const size = /\bregular(?:es)?\b/.test(a) ? "Regular '10" : /\bgrandes?\b/.test(a) ? "Grande '12 (+$3.00)" : null; if (!size) return;
    for (const l of lines()) { const s = (l.modifiers || []).find((x: any) => /burrito size/i.test(String(x.step)));
      if (s && s.option !== size) { s.option = size; ch = true; } else if (!s) { l.modifiers = [{ step: "(A) Burrito Size", option: size }, ...(l.modifiers || [])]; ch = true; } } });
  // 3. DELUXE only when someone said deluxe/preparado
  if (!/\b(?:deluxe|delux|preparad[oa]s?)\b/.test(all)) for (const l of lines()) { const k = (l.modifiers || []).length;
    l.modifiers = (l.modifiers || []).filter((x: any) => !/deluxe/i.test(String(x.step))); if (l.modifiers.length !== k) ch = true; }
  // 4. "menos/sin cebolla y cilantro" → notes (and never the add-on options)
  const neg = callerTx.match(/\b(?:menos|sin|no)\s+((?:cebolla|cilantro|crema|queso|arroz|frijoles?)(?:\s+(?:y|ni|ni\s+tampoco)\s+(?:cebolla|cilantro|crema|queso|arroz|frijoles?))*)/);
  if (neg) { const words = neg[1].split(/\s+(?:y|ni|ni tampoco)\s+/); for (const l of lines()) {
    l.modifiers = (l.modifiers || []).filter((x: any) => !words.some((w) => plain(x.option).startsWith(w.replace(/s$/, ""))));
    const notes = new Set([...(l.elviNotes || []), ...words.map((w) => `no ${w}`)]); if (notes.size !== (l.elviNotes || []).length) { l.elviNotes = [...notes]; ch = true; } } }
  return ch;
}

// hector2 (CA17937e, Oct 31 4:28 PM ET): "1 water de Ochata" (ASR) is an agua de horchata even with no staff repeat.
const STRONG_HORCHATA = /\b(?:agua|water|vaso)\s+(?:de\s+)?(?:h?o\s*chata|or?chata|ochata)\b/;
const HORCHATA_ID = "sq-drink-agua-fresca-horchata-32oz-HL6HPK";
export function addStrongAsrHorchata(cart: any[], turns: Turn[]): boolean {
  if (cart.some((l) => /horchata/i.test(String(l.itemId)))) return false;
  const t = turns.find((x) => x.speaker === "caller" && STRONG_HORCHATA.test(plain(x.text))); if (!t) return false;
  const q = plain(t.text).match(new RegExp(`\\b(${NUMW})\\s+(?:agua|water|vaso)s?\\b`)); 
  cart.push({ itemId: HORCHATA_ID, quantity: q ? Math.max(1, numOf(q[1])) : 1, modifiers: [], readback: "horchata" }); return true;
}
export function liveStrongHorchata(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const tx = plain(String(input?.transcript || ""));
  if (!STRONG_HORCHATA.test(tx) || [...(input?.cart || []), ...acts].some((l: any) => /horchata/i.test(String(l.itemId)))) return r;
  const q = tx.match(new RegExp(`\\b(${NUMW})\\s+(?:agua|water|vaso)s?\\b`));
  return { ...r, actions: [...acts, { type: "add_item", itemId: HORCHATA_ID, quantity: q ? Math.max(1, numOf(q[1])) : 1, modifiers: [], readback: "horchata" }] };
}

// irene1 (CAa5a670, Oct 31 5:09 PM ET): "una coca de bot…" → "una coca, no sé de cuál…, de taparrosca, de botella" →
// "Una de taparrosca" rang 3 Cokes. Re-mentioning / clarifying the same drink ("una (de) X") is the same drink, not another.
const DRINK_ID = /^sq-drink-/i;
const MORE_DRINK = /\b(?:otra|otro|otras|otros|mas|tambien|another|also|extra|cada\s+un[oa]|para\s+cada)\b/;
const DRINK_N = new RegExp(`\\b(${NUMW})\\s+(?:de\\s+)?(?:cocas?|coca\\s+colas?|cokes?|pepsis?|sprites?|fantas?|jarritos?|refrescos?|sodas?|aguas?|botellas?|latas?|taparroscas?|horchatas?|jamaicas?|tamarindos?|drinks?|de\\s+(?:taparrosca|botella|lata|vidrio|plastico))\\b`, "g");
const drinkSaidMax = (t: string) => Math.max(0, ...[...t.matchAll(DRINK_N)].map((m) => numOf(m[1])));
export function mergeReMentionedDrink(cart: any[], turns: Turn[]): boolean {
  const callerTx = said(turns, "caller"); if (MORE_DRINK.test(callerTx.replace(/\bno se\b/g, ""))) return false;
  const said1 = drinkSaidMax(callerTx); if (said1 !== 1) return false; let ch = false;
  const seen = new Map<string, any>();
  for (let i = 0; i < cart.length; i++) { const l = cart[i]; if (!DRINK_ID.test(String(l.itemId))) continue;
    const k = String(l.itemId) + JSON.stringify(l.modifiers || []); const first = seen.get(k);
    if (!first) { seen.set(k, l); continue; }
    if ((first.quantity || 1) === 1 && (l.quantity || 1) === 1) { cart.splice(i--, 1); ch = true; } }
  return ch;
}
export function liveDrinkReMention(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const cart: any[] = input?.cart || [];
  const tx = plain(String(input?.transcript || "")); if (MORE_DRINK.test(tx) || drinkSaidMax(tx) > 1) return r;
  const out = acts.filter((a) => !(a.type === "add_item" && DRINK_ID.test(String(a.itemId)) && (a.quantity || 1) === 1
    && cart.some((l) => l.itemId === a.itemId && JSON.stringify(l.modifiers || []) === JSON.stringify(a.modifiers || []))));
  return out.length === acts.length ? r : { ...r, actions: out };
}

// agustin2 (CA3888d0, Oct 31 5:02 PM ET): a relayed multi-order call — each sub-order's items, then "esa orden es para X".
// The closure names the group so far. With ≥3 closures the caller's own words rebuild the taco / quesadilla / QD / quesitorta
// lines (counts, "N de <meat>" splits, harina/comal/taquera/aceite, preparadas, con frijoles / cebolla asada). After-call only.
const RELAY_CLOSE = /\b(?:(?:esa|esta|eso|este)\s+(?:orden\s+)?(?:es|va)\s+para|(?:^|\b(?:oh|ah|ajá|aja)\s+)para)\s+(?:el\s+|la\s+)?([a-z]{3,})\b/;
const RELAY_MEATS: Array<[RegExp, string]> = [[/\bbistec?k?\b|\bbiste\b|\bsteak\b|(?<!cebolla(?:s)? )\basada\b/, "Bistec"], [/\b(?:al )?pastor\b/, "Alpastor"], [/\bcostillas?\b/, "Costilla"], [/\btripas?\b/, "Tripa"],
  [/\bcabezas?\b/, "Cabeza"], [/\bprensado\b/, "Prensado"], [/\blenguas?\b/, "Lengua"], [/\bchorizo\b/, "Chorizo"], [/\bpollo\b/, "Pollo"], [/\bcarnitas\b/, "Carnitas"],
  [/\bbuche\b/, "Buche"], [/\b(?:chicharron\s+)?duro\b/, "Duro"], [/\bdeshebrada\b/, "Deshebrada"], [/\bpicadillo\b/, "Picadillo"]];
const relayMeat = (t: string) => { let best: [number, string] | null = null; for (const [re, k] of RELAY_MEATS) { const m = t.match(re); if (m && (!best || (m.index || 0) < best[0])) best = [m.index || 0, k]; } return best?.[1] || null; };
type RelayFam = "quesadilla" | "taco" | "torta";
const FAM_RE = /\b(quesadillas?|tacos?|quesitortas?|queso\s+tortas?|tortas?|burritos?|burros?)\b/;
const famOfWord = (w: string): RelayFam | "burrito" => /quesadilla/.test(w) ? "quesadilla" : /taco/.test(w) ? "taco" : /torta/.test(w) ? "torta" : "burrito";
export type RelayLine = { group: string; fam: RelayFam; qty: number; meat: string; style: string | null; qd: "regular" | "preparada" | null; beans: boolean; onion: boolean; note?: string };
export function relayGroups(turns: Turn[]): Array<{ name: string; text: string }> | null {
  const out: Array<{ name: string; text: string }> = []; let cur = "";
  for (const t of turns) { if (t.speaker !== "caller") continue; const p = plain(t.text); const m = p.match(RELAY_CLOSE);
    if (m && !/^(?:llevar|recoger|aca|aqui|alla|hoy|ahorita|las|los|que|mi|mis|su)$/.test(m[1])) { cur += " " + p.slice(0, m.index); const name = m[1];
      if (FAM_RE.test(cur)) out.push({ name, text: cur.trim() }); cur = " " + p.slice((m.index || 0) + m[0].length); }
    else cur += " | " + p; }
  if (FAM_RE.test(cur)) out.push({ name: "", text: cur.trim() });
  return out.filter((g) => g.name).length >= 3 ? out : null;
}
export function parseRelayGroup(g: { name: string; text: string }): RelayLine[] | null {
  const t = g.text.replace(/\bcebollas?\s+asadas?\b/g, "cebolla_asada");
  const heads = [...t.matchAll(new RegExp(`\\b(${NUMW})\\s+(?:${FAM_RE.source.slice(3, -3)})`, "g"))]
    .map((m) => ({ i: m.index || 0, qty: numOf(m[1]), fam: famOfWord(m[0]) })).filter((h) => h.qty > 0);
  if (!heads.length) return null;
  const fams = [...new Set(heads.map((h) => h.fam))]; const lines: RelayLine[] = [];
  for (const fam of fams) { if (fam === "burrito") continue;
    const hs = heads.filter((h) => h.fam === fam); const qty = hs[hs.length - 1].qty;
    const start = hs[0].i; const nextOther = heads.find((h) => h.i > start && h.fam !== fam && !hs.includes(h));
    const seg = t.slice(start, nextOther ? nextOther.i : undefined);
    const style = /\bharina\b/.test(seg) ? "harina" : /\bcomal\b/.test(seg) ? "comal" : /\btaquer[oa]s?\b/.test(seg) ? "taquero" : null;
    const qd = fam === "quesadilla" && /\b(?:aceite|fritas?|doradas?)\b/.test(seg) ? (/\bpreparad[oa]s?\b/.test(seg) ? "preparada" : "regular") : null;
    const splits = [...seg.matchAll(new RegExp(`\\b(${NUMW})\\s+de\\s+((?:chicharron\\s+)?[a-z]+)`, "g"))].map((m) => ({ i: m.index || 0, qty: numOf(m[1]), meat: relayMeat(m[2]) })).filter((s) => s.qty && s.meat);
    const sum = splits.reduce((a, s) => a + s.qty, 0);
    if (splits.length && sum === qty) splits.forEach((s, k) => { const tail = seg.slice(s.i, splits[k + 1]?.i);
      const nop = /\bnopal(?:es)?\b/.test(tail);
      lines.push({ group: g.name, fam, qty: s.qty, meat: s.meat!, style, qd, beans: /\bfrijol(?:es)?\b/.test(tail) && !/\bsin\s+frijol/.test(tail), onion: /cebolla_asada/.test(tail), ...(nop ? { note: "con nopales" } : {}) }); });
    else { const meat = relayMeat(seg); if (!meat) return null;
      lines.push({ group: g.name, fam, qty, meat, style, qd, beans: /\bcon\s+frijol/.test(seg), onion: /cebolla_asada/.test(seg) }); } }
  return lines;
}
function relayCartLine(e: RelayLine, menu: any[]): any | null {
  const id = e.fam === "taco" ? /^sq-taco-/ : e.fam === "torta" ? /^sq-torta-/ : e.qd ? /^sq-qd-.*regular/ : /^sq-quesadilla-/;
  const base = menu.find((m) => id.test(m.id)); if (!base) return null; const gs: any[] = base.modifierGroups || [];
  const opt = (gre: RegExp, ore: RegExp) => { const g = gs.find((x) => gre.test(x.name)); const o = g && (g.options || []).map(oname).find((x: string) => ore.test(x)); return o ? { step: g.name, option: o } : null; };
  const mods = [
    e.fam === "torta" ? opt(/torta options/i, /\(QTO\)/) : e.qd ? opt(/\(QD\).*options/i, e.qd === "preparada" ? /DELUXE Preparada/ : /REGULAR/) : e.style ? opt(/tortilla options/i, e.style === "harina" ? /\(QHR\)/ : e.style === "comal" ? /\((?:QCO|TCO)\)/ : /\((?:QST|TST)\)/) : null,
    opt(/carne|meat/i, new RegExp(`^${e.meat}\\b`, "i")),
    e.beans ? opt(/con \/ with/i, /Frijoles/) : null,
    e.onion ? opt(/extras/i, /Cebolla y Chiles Asados/) : null,
  ].filter(Boolean);
  if (!mods.some((m: any) => /carne|meat/i.test(m.step))) return null;
  return { itemId: base.id, quantity: e.qty, modifiers: mods, forName: e.group ? e.group[0].toUpperCase() + e.group.slice(1) : undefined, ...(e.note ? { elviNotes: [e.note] } : {}) };
}
export function applyRelayOrders(cart: any[], turns: Turn[], menu: any[]): boolean {
  const gs = relayGroups(turns); if (!gs || !menu?.length) return false;
  const lines: any[] = [];
  for (const g of gs) { const ls = parseRelayGroup(g); if (!ls) return false; for (const e of ls) { const l = relayCartLine(e, menu); if (!l) return false; lines.push(l); } }
  if (!lines.length) return false;
  const FOODISH = /^sq-(?:taco|quesadilla|qd|torta)-/;
  for (let i = cart.length - 1; i >= 0; i--) if (FOODISH.test(String(cart[i].itemId))) cart.splice(i, 1);
  cart.unshift(...lines);
  // "dos botecitos de crema" rang as salsa-asada cups → crema on the side of that group's first line
  const callerTx = said(turns, "caller"); const cm = callerTx.match(new RegExp(`\\b(${NUMW})\\s+botecitos?\\s+de\\s+crema\\b`));
  if (cm && !/\bbotecitos?\s+de\s+salsa\b/.test(callerTx)) { const si = cart.findIndex((l) => /^sq-extras-.*salsa/.test(String(l.itemId))); if (si >= 0) cart.splice(si, 1);
    const g = gs.find((x) => /botecitos?\s+de\s+crema/.test(x.text)); const host = cart.find((l) => l.forName === g?.name) || cart[0];
    host.modifiers.push({ step: "(F) GQT Extras", option: "**EXTRA SIDE Crema / Sour Cream (+$0.75)", quantity: numOf(cm[1]) });
    host.elviNotes = [...(host.elviNotes || []), `${numOf(cm[1])} crema aparte`]; }
  return true;
}

// mario1 (CA3870a1, Oct 31 5:23 PM ET): "y de tomarme tres un carrito" — a jarrito asked for (ASR: carrito/harrito/jarri…) in a drink
// context with no flavor said and no jarrito in the cart → 1 jarrito, flavor flagged for staff. Never guess the flavor.
const JAR_WORD = /\b(?:j|h|c)arritos?\b|\bjarri\w*/;
const JAR_CTX = new RegExp(`\\b(?:de|para)\\s+tomar(?:me|te)?\\b[^|]{0,40}?\\b(?:(${NUMW})\\s+)?(?:j|h|c)arritos?\\b|\\b(?:(${NUMW})\\s+)?jarritos?\\b`);
const JAR_FLAVORS: Array<[RegExp, RegExp]> = [[/\btamarindo\b/, /tamarindo/], [/\bfresa\b/, /fresa/], [/\blimon\b/, /limon/], [/\bpina\b/, /pina/], [/\bmango\b/, /mango/], [/\bmandarina\b/, /mandarina/]];
export const JAR_PLACEHOLDER = "sq-drink-jarrito-mandarina-mandarin-I4GNSG"; // same placeholder spoken-ledger uses
function jarritoAsk(text: string): { qty: number; flavor: RegExp | null } | null {
  const m = text.match(JAR_CTX); if (!m) return null; const n = m[1] || m[2]; const tail = text.slice(m.index || 0, (m.index || 0) + m[0].length + 60);
  const fl = JAR_FLAVORS.find(([re]) => re.test(tail));
  return { qty: n && /^(?:un[ao]?|1)$/.test(n) ? 1 : n ? numOf(n) || 1 : 1, flavor: fl ? fl[1] : null };
}
export function addAskedJarrito(cart: any[], turns: Turn[], menu: any[]): boolean {
  const ask = jarritoAsk(said(turns, "caller")); if (!ask) return false;
  const ph = cart.find((l) => l.itemId === JAR_PLACEHOLDER);
  if (ph && !ask.flavor && !/mandarina/.test(said(turns, "staff")) && !(ph.elviNotes || []).length) { ph.elviNotes = ["jarrito, sabor no dicho — confirmar"]; return true; }
  if (cart.some((l) => /^sq-drink-jarrito-/.test(String(l.itemId)))) return false;
  const item = ask.flavor ? menu.find((x) => /^sq-drink-jarrito-/.test(x.id) && ask.flavor!.test(x.id)) : menu.find((x) => x.id === JAR_PLACEHOLDER);
  if (!item) return false;
  cart.push({ itemId: item.id, quantity: 1, modifiers: [], ...(ask.flavor ? {} : { elviNotes: ["jarrito, sabor no dicho — confirmar"] }) });
  return true;
}
export function liveJarritoAsk(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const cart: any[] = input?.cart || [];
  if (acts.some((a) => a.type === "add_item" && /^sq-drink-/.test(String(a.itemId))) || cart.some((l) => /^sq-drink-jarrito-/.test(String(l.itemId)))) return r;
  const tx = plain(String(input?.transcript || "")); const ask = jarritoAsk(tx); if (!ask || ask.flavor) return r;
  return { ...r, actions: [...acts, { type: "add_item", itemId: JAR_PLACEHOLDER, quantity: 1, modifiers: [], readback: "un jarrito (sabor por confirmar)" }] };
}

// kevin1 (CAdd19f3, Oct 31 6:51 PM ET): "un esquite, por favor" + staff "¿El esquite lo quiere con tajín?" "Sí" → no esquite rang.
// Caller asks for N esquites and the cart has none → add N; tajín from "con/sin tajín" or a yes to staff's tajín question.
const ESQ_ASK = new RegExp(`\\b(?:(${NUMW})\\s+)?esquites?\\b`);
function esquiteTajin(turns: Turn[]): "con" | "sin" | "doble" | null {
  let r: "con" | "sin" | "doble" | null = null;
  turns.forEach((t, i) => { const p = plain(t.text); if (!/tajin/.test(p)) return;
    if (t.speaker === "caller") { r = /\b(?:sin|no)\s+(?:el\s+)?tajin/.test(p) ? "sin" : /\b(?:doble|extra)\s+(?:de\s+)?tajin|tajin\s+doble/.test(p) ? "doble" : /\bcon\s+tajin/.test(p) ? "con" : r; return; }
    const nx = turns.slice(i + 1).find((x) => x.speaker === "caller"); const a = nx ? plain(nx.text) : "";
    if (/\?|quiere|lleva|con tajin/.test(p) && /^(?:si|claro|ok|okay|esta bien|ajam?|correcto|por favor|yes)\b/.test(a)) r = r || "con";
    else if (/^no\b/.test(a)) r = "sin"; });
  return r;
}
export function addAskedEsquite(cart: any[], turns: Turn[], menu: any[]): boolean {
  const item = menu.find((x) => /^sq-esquite-/.test(x.id)); if (!item) return false;
  const g = (item.modifierGroups || [])[0]; const want = esquiteTajin(turns);
  const opt = g && want && (g.options || []).map(oname).find((o: string) => want === "sin" ? /NO TAJIN/i.test(o) : want === "doble" ? /DOUBLE Tajin/i.test(o) : /^Tajin/i.test(o));
  const have = cart.find((l) => /^sq-esquite-/.test(String(l.itemId)));
  if (have) { if (opt && !(have.modifiers || []).some((x: any) => /tajin/i.test(x.option))) { have.modifiers = [...(have.modifiers || []), { step: g.name, option: opt }]; return true; } return false; }
  let m = said(turns, "caller").match(ESQ_ASK);
  // "dos elotes" that staff reads back as esquites is that cup. A topping "con elote" has no count.
  if (!m && turns.some((t) => t.speaker === "staff" && /\besquites?\b/.test(plain(t.text)))) m = said(turns, "caller").match(new RegExp(`\\b(${NUMW})\\s+elotes?\\b`));
  if (!m) return false;
  cart.push({ itemId: item.id, quantity: m[1] ? numOf(m[1]) || 1 : 1, modifiers: opt ? [{ step: g.name, option: opt }] : [] });
  return true;
}
export function liveEsquiteAsk(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const cart: any[] = input?.cart || [];
  if (acts.some((a) => a.type === "add_item" && /^sq-esquite-/.test(String(a.itemId))) || cart.some((l) => /^sq-esquite-/.test(String(l.itemId)))) return r;
  const m = plain(String(input?.transcript || "")).match(ESQ_ASK); if (!m) return r;
  const id = (input?.menu || []).find?.((x: any) => /^sq-esquite-/.test(x.id))?.id || "sq-esquite-elvis-esquite-16oz-SGPEZK";
  return { ...r, actions: [...acts, { type: "add_item", itemId: id, quantity: m[1] ? numOf(m[1]) || 1 : 1, modifiers: [], readback: "esquite" }] };
}

// kevin2b (CAdd19f3, Oct 31 6:51 PM ET): staff "del comal." → "el del comal está bien" (queso birrias rang QST), and after
// "dos tacos de bistec" the caller's "¿No tiene taqueras?" … "Sí, por favor" (tacos rang TCO). The tortilla word applies to the
// food family last talked about (queso birrias / tacos / quesadillas): said by the caller, or a caller yes to a staff turn naming it.
type TFam = "qb" | "taco" | "quesadilla";
const TFAM_WORD: Array<[RegExp, TFam | "other"]> = [[/\bque?s[aei]\s*v?birrias?\b|\bquesabirrias?\b|\bquesi\s*birrias?\b|\bque?s[aei]v?irrias?\b/, "qb"], [/\btacos?\b/, "taco"],
  [/\bquesadillas?\b/, "quesadilla"], [/\b(?:esquites?|elotes?|jarritos?|horchatas?|aguas?|cocas?|refrescos?|sodas?|burritos?|tortas?|sopes?|gorditas?|menudo|pozole)\b/, "other"]];
const tStyle = (p: string): "comal" | "taquero" | "harina" | null => /\bcomal(?:es)?\b|\bhechas? a mano\b/.test(p) ? "comal" : /\btaquer[oa]s?\b|\bstreet\b/.test(p) ? "taquero" : /\bharina\b|\bflour\b/.test(p) ? "harina" : null;
const lastFam = (p: string): TFam | "other" | null => { let best: [number, TFam | "other"] | null = null;
  for (const [re, f] of TFAM_WORD) for (const m of p.matchAll(new RegExp(re.source, "g"))) if (!best || (m.index || 0) >= best[0]) best = [m.index || 0, f]; return best?.[1] || null; };
export function applyLateTortillaChoice(cart: any[], turns: Turn[], menu: any[]): boolean {
  const choice: Partial<Record<TFam, "comal" | "taquero" | "harina">> = {}; let fam: TFam | "other" | null = null;
  const callerStyles: Partial<Record<TFam, Set<string>>> = {};
  turns.forEach((t, i) => { const p = plain(t.text); const st = tStyle(p);
    const f0 = lastFam(p.replace(/\b(?:comal(?:es)?|taquer[oa]s?|harina|flour|street)\b/g, ""));
    if (st && t.speaker === "caller") { const target = f0 && f0 !== "other" ? f0 : fam; if (target && target !== "other") { choice[target] = st; (callerStyles[target] ||= new Set()).add(st); } }
    if (st && t.speaker === "staff" && [/\bcomal/, /\btaquer/, /\bharina/].filter((r) => r.test(p)).length === 1) { const target = f0 && f0 !== "other" ? f0 : fam; const nx = turns[i + 1];
      if (target && target !== "other" && nx?.speaker === "caller" && /^(?:si|claro|ok|okay|esta bien|ajam?|correcto|por favor|yes|sale|va)\b/.test(plain(nx.text))) choice[target] = st; }
    if (f0) fam = f0; });
  let changed = false;
  for (const l of cart) { const id = String(l.itemId);
    const f: TFam | null = /^sq-queso-birrias-/.test(id) ? "qb" : /^sq-taco-/.test(id) ? "taco" : /^sq-quesadilla-/.test(id) ? "quesadilla" : null; if (!f || !choice[f]) continue;
    if ((callerStyles[f]?.size || 0) > 1) continue;
    const base = menu.find((m) => m.id === id); const g = (base?.modifierGroups || []).find((x: any) => /tortilla options|queso birrias options/i.test(x.name)); if (!g) continue;
    const want = choice[f]!; const code = f === "taco" ? { comal: "TCO", taquero: "TST", harina: "THR" }[want] : { comal: "QCO", taquero: "QST", harina: "QHR" }[want];
    const opt = (g.options || []).map(oname).find((o: string) => o.startsWith(`(${code})`)); if (!opt) continue;
    const cur = (l.modifiers || []).find((m: any) => m.step === g.name || /^\((?:TCO|TST|THR|QCO|QST|QHR)\)/.test(String(m.option)));
    if (cur?.option === opt) continue;
    l.modifiers = [...(l.modifiers || []).filter((m: any) => m !== cur), { step: g.name, option: opt }]; changed = true; }
  return changed;
}

// chuy2 (CAc212a3, Oct 31 8:18 PM ET): the caller's own recap — "son seis doradas de buche, tres y tres, pero las seis son regulares"
// … "y las otras dos preparadas" … "¿cuántas quesadillas son? ocho y el burrito" — rebuilds the dorada lines when the recap
// counts add up to the stated total. Comal/harina quesadilla lines go too when comal/harina was never said on this call.
const QD_WORD = "(?:doradas?|doraditas?|fritas?|en aceite|quesadillas?(?: (?:doradas?|fritas?|en aceite))?)";
export function applyQdRecap(cart: any[], turns: Turn[], menu: any[]): boolean {
  const c = said(turns, "caller");
  const m = c.match(new RegExp(`\\bson (${NUMW}) ${QD_WORD}(?: de ([a-z]+))?[^|]{0,80}?\\b(?:las|todas)(?: (?:${NUMW}|todas))? son (regulares|preparadas)`));
  if (!m) return false; const n1 = numOf(m[1]); const meat1 = m[2] ? meatIn(m[2]) : null; if (!n1 || !meat1) return false;
  const st1: "regular" | "preparada" = m[3] === "regulares" ? "regular" : "preparada";
  const o = c.slice((m.index || 0) + m[0].length).match(new RegExp(`\\b(?:las|y las) otras (${NUMW}) (preparadas|regulares)`));
  const n2 = o ? numOf(o[1]) : 0; const st2: "regular" | "preparada" = o?.[2] === "regulares" ? "regular" : "preparada";
  let meat2 = meat1;
  if (o) { const after = c.slice(c.indexOf(o[0])); const dm = [...after.matchAll(new RegExp(`${QD_WORD}[^|]{0,20}?\\bde ([a-z]+)[^|]{0,12}?\\b${o[2]}`, "g"))].pop(); const mm = dm ? meatIn(dm[1]) : null; if (mm) meat2 = mm; }
  const tot = c.match(new RegExp(`\\b(${NUMW})\\s+y\\s+el\\s+(?:burrito|burro)\\b`)) || c.match(new RegExp(`\\bson\\s+(${NUMW})\\s+quesadillas\\b`));
  if (!tot || numOf(tot[1]) !== n1 + n2) return false;
  const base = baseItem(menu, "qd"); if (!base) return false;
  const keepQ = /\b(?:comal|harina)\b/.test(c);
  for (let i = cart.length - 1; i >= 0; i--) { const k = kindOfLine(cart[i]); if (k === "qd" || (k === "quesadilla" && !keepQ)) cart.splice(i, 1); }
  const mk = (q: number, meat: string, qd: "regular" | "preparada") => { const l: any = { itemId: base.id, quantity: q, modifiers: [] }; setLine(l, { kind: "qd", meat, qty: q, qd }, menu); return l; };
  const add = [mk(n1, meat1, st1)]; if (n2) add.push(mk(n2, meat2, st2));
  const bi = cart.findIndex((l) => /^sq-burrito-/.test(String(l.itemId))); cart.splice(bi >= 0 ? bi : cart.length, 0, ...add);
  return true;
}
// chuy2: "¿De qué quieres el burrito?" "De lengua, de lengua, de lengua con aguacate" rang buche. The meat the caller repeats right
// after "burrito" (≥2 times, the only one said there) wins; "con aguacate" goes on as a note.
export function applyBurritoMeatRepeat(cart: any[], turns: Turn[], menu: any[]): boolean {
  const bl = cart.filter((l) => /^sq-burrito-/.test(String(l.itemId))); if (bl.length !== 1) return false;
  const ct = turns.filter((t) => t.speaker === "caller").map((t) => plain(t.text)); const i = ct.findIndex((t) => /\bburrit?os?\b|\bburros?\b/.test(t)); if (i < 0) return false;
  const win = ct.slice(i, i + 5).join(" | "); const hits = [...win.matchAll(/\bde ([a-z]+)/g)].map((x) => meatIn(x[1])).filter(Boolean) as string[];
  const counts = new Map<string, number>(); hits.forEach((h) => counts.set(h, (counts.get(h) || 0) + 1));
  let changed = false; const l = bl[0];
  if (counts.size === 1) { const [meat, n] = [...counts][0]; if (n >= 2 && meatOfLine(l) !== meat) {
    const base = menu.find((x) => x.id === l.itemId); const g = (base?.modifierGroups || []).find((x: any) => /carne/i.test(x.name));
    const opt = g && (g.options || []).map(oname).find((o: string) => plain(o).replace(/\s/g, "").includes(meat));
    if (opt) { l.modifiers = [...(l.modifiers || []).filter((x: any) => x.step !== g.name), { step: g.name, option: opt }]; changed = true; } } }
  const winA = ct.slice(i, i + 8).join(" | ");
  if (/\bcon aguacate\b/.test(winA) && !(l.elviNotes || []).some((n: string) => /aguacate/i.test(n)) && !(l.modifiers || []).some((x: any) => /guacamole/i.test(x.option))) {
    l.elviNotes = [...(l.elviNotes || []), "con aguacate"]; changed = true; }
  return changed;
}

// robert1 (CAcaddf9, Oct 31 9:15 PM ET, English): "we'll do four, street tacos with carne asada. Yep, we'll do one burrito grande"
// rang 4 × Burrito Grande; "chips and queso" rang a Burrito (cheese chile relleno + refried beans); the real burrito lost
// "extra carne asada", "only lechuga / no rice, no beans, no cheese" and "salsa verde with both the tacos and the burrito".
const EN_NUM: Record<string, number> = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const nOf = (w: string) => EN_NUM[w] ?? numOf(w) ?? (Number(w) || 0);
const ANYNUM = `(?:${NUMW}|one|a|an|two|three|four|five|six|seven|eight|nine|ten|twelve|\\d+)`;
const DIPS_ID = "sq-dips-MAIPCN";
const saysQuesoDip = (p: string) => /\bchips (?:and|with|y|con) queso\b|\bqueso (?:dip )?(?:and|with|y|con) chips\b|\bqueso dip\b/.test(p);
/** Dish mentions with counts in caller speech: "four street tacos with carne asada", "one burrito grande". */
function dishCounts(c: string) {
  const out: Array<{ fam: "taco" | "burrito"; qty: number; style?: "taquero" | "comal" | "harina"; meat: string | null; at: number }> = [];
  for (const m of c.matchAll(new RegExp(`\\b(${ANYNUM})[ ,|]+(?:(street|taquer[oa]s?|comal|flour|harina) )?(tacos?|burritos?)\\b(?=([^|]{0,40}))`, "g"))) {
    const fam = /^taco/.test(m[3]) ? "taco" : "burrito"; const st = m[2] ? (/street|taquer/.test(m[2]) ? "taquero" : /comal/.test(m[2]) ? "comal" : "harina") : undefined;
    const mm = m[4].split(new RegExp(`\\b${ANYNUM} (?:street |taquer[oa]s? )?(?:tacos?|burritos?)\\b`))[0].match(/\b(?:with|de|con) (?:carne )?([a-z]+)/); out.push({ fam, qty: nOf(m[1]), style: st as any, meat: mm ? meatIn(mm[1]) : null, at: m.index || 0 }); }
  return out;
}
export function applyEnglishMultiItem(cart: any[], turns: Turn[], menu: any[]): boolean {
  const c = said(turns, "caller"); const ds = dishCounts(c); let changed = false;
  const tacos = ds.filter((d) => d.fam === "taco"); const burr = ds.filter((d) => d.fam === "burrito");
  const isB = (l: any) => /^sq-burrito-/.test(String(l.itemId));
  // 1) "N tacos … one burrito" merged into N burritos → the N-line is the tacos
  for (const t of tacos) {
    if (cart.some((l) => kindOfLine(l) === "taco" && l.quantity === t.qty)) continue;
    const bl = cart.find((l) => isB(l) && l.quantity === t.qty && t.qty > 1 && !burr.some((b) => b.qty === t.qty)); if (!bl) continue;
    const meat = t.meat || meatOfLine(bl) || null; const hadOther = cart.some((l) => l !== bl && isB(l));
    if (!hadOther && burr.length) cart.splice(cart.indexOf(bl) + 1, 0, { ...structuredClone(bl), quantity: 1, elviNotes: [] });
    const notes = bl.elviNotes; bl.elviNotes = undefined; bl.quantity = t.qty; setLine(bl, { kind: "taco", meat, qty: t.qty, style: t.style || "taquero" }, menu); delete bl.elviNotes;
    void notes; changed = true;
  }
  // 2) more burrito lines than the caller ordered: drop the ones whose filling the caller never said (or said "no" to)
  const want = burr.reduce((a, b) => a + b.qty, 0);
  if (want) { const bls = cart.filter(isB); let extra = bls.reduce((a, l) => a + (l.quantity || 1), 0) - want;
    const unsaid = (l: any) => (l.modifiers || []).filter((m: any) => /carne|meat/i.test(m.step)).every((m: any) => { const w = plain(String(m.option)).split("/")[0].trim().split(" ")[0]; return !meatIn(plain(m.option)) && !new RegExp(`(?<!\\bno )\\b${w}`).test(c.replace(/\bno (?:rice|beans|cheese)\b/g, "")); });
    for (const l of bls) { if (extra <= 0) break; if (!unsaid(l) || (l.quantity || 1) > extra) continue; cart.splice(cart.indexOf(l), 1); extra -= l.quantity || 1; changed = true; } }
  // 3) one burrito left: carne asada / extra meat / only lettuce / no rice-beans-cheese
  const bls = cart.filter(isB);
  if (bls.length === 1 && burr.length) { const l = bls[0]; const notes = new Set<string>(l.elviNotes || []);
    const bm = burr[0].meat || (c.match(/\bburrito[^]{0,120}?\bwith (?:carne )?(asada|steak|pastor|chicken|pollo|carnitas|chorizo)\b/) || [])[1];
    const want2 = bm ? meatIn(bm) : null;
    if (want2 && meatOfLine(l) !== want2) { const g = (menu.find((x) => x.id === l.itemId)?.modifierGroups || []).find((x: any) => /carne/i.test(x.name)); const o = g && (g.options || []).map(oname).find((o: string) => meatIn(plain(o)) === want2); if (o) { l.modifiers = [...(l.modifiers || []).filter((m: any) => m.step !== g.name), { step: g.name, option: o }]; changed = true; } }
    const em = c.match(/\bextra (?:carne )?(asada|steak|meat|carne|pastor|chicken|pollo)\b/); if (em) notes.add(`extra ${em[1] === "asada" ? "carne asada" : em[1]}`);
    if (/\b(?:only|just|solo|nomas) (?:lechuga|lettuce)\b/.test(c)) { notes.add("solo lechuga"); l.modifiers = (l.modifiers || []).filter((m: any) => !/DELUXE/i.test(m.option)); }
    for (const [re, n, opt] of [[/\bno (?:rice|arroz)\b/, "no arroz", /arroz/i], [/\bno (?:beans|frijoles)\b/, "no frijoles", /frijol/i], [/\bno (?:cheese|queso)\b/, "no queso", /queso fresco/i]] as Array<[RegExp, string, RegExp]>)
      if (re.test(c)) { notes.add(n); l.modifiers = (l.modifiers || []).filter((m: any) => /carne/i.test(m.step) || !opt.test(m.option)); }
    const nn = [...notes]; if (nn.length !== (l.elviNotes || []).length) { l.elviNotes = nn; changed = true; } }
  // 4) "salsa verde with both the tacos and the burrito" / "all salsa verde"
  if (/\bsalsa verde\b/.test(c) && /\b(?:both|all|everything|todo|todos|all salsa verde)\b/.test(c))
    for (const l of cart) if ((kindOfLine(l) === "taco" || isB(l)) && !(l.elviNotes || []).includes("salsa verde") && !(l.modifiers || []).some((m: any) => /verde/i.test(m.option))) { l.elviNotes = [...(l.elviNotes || []), "salsa verde"]; changed = true; }
  // 5) chips and queso / queso dip → Dips: Queso Dip con Chips
  if (saysQuesoDip(c) && !cart.some((l) => /^sq-dips-/.test(String(l.itemId)))) { cart.push({ itemId: DIPS_ID, quantity: 1, modifiers: [{ step: "Dips", option: "Queso Dip con Chips (+$1.00)" }], readback: "queso dip con chips" }); changed = true; }
  return changed;
}
/** Live: one caller turn "four street tacos … one burrito grande" added as N × burrito → split into N tacos + 1 burrito;
 *  a burrito added on a turn that never says burrito but says "chips and queso" → Queso Dip con Chips. */
export function liveMultiItem(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; if (!acts.length) return r;
  const tx = plain(String(input?.transcript || "")); const ds = dishCounts(tx); const menu: any[] = input?.menu || []; let ch = false;
  const out: any[] = [];
  for (const a of acts) {
    const isB = a.type === "add_item" && /^sq-burrito-/.test(String(a.itemId));
    if (isB && !/\bburrit?os?\b|\bburros?\b/.test(tx) && saysQuesoDip(tx)) { out.push({ type: "add_item", itemId: DIPS_ID, quantity: 1, modifiers: [{ step: "Dips", option: "Queso Dip con Chips (+$1.00)" }], readback: "queso dip con chips" }); ch = true; continue; }
    const t = ds.find((d) => d.fam === "taco" && d.qty === a.quantity && a.quantity > 1); const b = ds.find((d) => d.fam === "burrito" && d.qty !== a.quantity);
    if (isB && t && b) { const base = menu.length ? baseItem(menu, "taco") : null;
      const tl: any = { itemId: base?.id || "sq-taco-TAR7L5", quantity: t.qty, modifiers: [] }; if (menu.length) setLine(tl, { kind: "taco", meat: t.meat || meatOfLine(a), qty: t.qty, style: t.style || "taquero" }, menu);
      out.push({ type: "add_item", ...tl, readback: `${t.qty} street tacos` }, { ...a, quantity: b.qty }); ch = true; continue; }
    out.push(a);
  }
  return ch ? { ...r, actions: out } : r;
}

// julian1 (CAb91612): "cuatro quesadillas de comal, dos de bistec y dos de chorizo" → lines carry the per-meat counts (2+2), never 1+1.
const NUMWJ = NUM_A_TEN;
const nOfJ = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUMWJ[w] || 0);
/** Per-meat counts in one phrase: "dos de bistec y dos de chorizo", "2 bistec, 2 chorizo". Returns [] unless ≥2 meats each have a count. */
export function meatSplitCounts(text: string): Array<{ qty: number; meat: string }> {
  const p = plain(text); const out: Array<{ qty: number; meat: string }> = [];
  for (const m of p.matchAll(/\b(\d{1,2}|una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:de\s+|of\s+)?([a-z]+)(?=((?:\s+[a-z]+)?))/g)) {
    const q = nOfJ(m[1]); const k = meatIn(m[2] + m[3]); if (!q || !k || !meatIn(m[2])) continue;
    if (!out.some((x) => x.meat === k)) out.push({ qty: q, meat: k });
  }
  return out.length >= 2 ? out : [];
}
const totalBefore = (p: string) => { const m = p.match(/\b(\d{1,2}|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|two|three|four|five|six|seven|eight|nine|ten)\s+(?:orden(?:es)? de\s+)?(?:quesadillas?|tacos?|gorditas?|sopes?|tostadas?|flautas?|huaraches?|burritos?|tortas?)\b/); return m ? nOfJ(m[1]) : 0; };
/** Set qty of the same-dish lines to the per-meat counts when every count lands on exactly one 1-qty line. */
function applySplitQty(lines: any[], split: Array<{ qty: number; meat: string }>, total: number): boolean {
  if (!split.length) return false; const sum = split.reduce((a, s) => a + s.qty, 0); if (total && total !== sum) return false;
  const hits = split.map((s) => lines.filter((l) => meatOfLine(l) === s.meat));
  if (hits.some((h) => h.length !== 1)) return false;
  const ids = new Set(hits.map((h) => String(h[0].itemId))); if (ids.size !== 1) return false;
  let ch = false; split.forEach((s, i) => { const l = hits[i][0]; if ((Number(l.quantity) || 1) !== s.qty) { l.quantity = s.qty; ch = true; } });
  return ch;
}
export function applyMeatSplitQty(cart: any[], turns: Turn[]): boolean {
  const cs = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || "")); let ch = false;
  for (let i = 0; i < cs.length; i++) { const s = meatSplitCounts(cs[i]); if (!s.length) continue;
    const ctx = plain([cs[i - 1] || "", cs[i]].join(" ")); if (applySplitQty(cart, s, totalBefore(ctx))) ch = true; }
  return ch;
}
/** Live: quantities match what Elvi reads back / the caller said ("4 quesadillas de comal: 2 bistec, 2 chorizo"). */
export function liveMeatSplitQty(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const adds = acts.filter((a) => a?.type === "add_item"); if (adds.length < 2) return r;
  for (const src of [String(r?.reply || ""), String(input?.transcript || "")]) {
    const s = meatSplitCounts(src); if (!s.length) continue;
    const copy = adds.map((a) => ({ ...a })); if (applySplitQty(copy, s, totalBefore(plain(src)))) { let k = 0; return { ...r, actions: acts.map((a) => (a?.type === "add_item" ? copy[k++] : a)) }; }
    if (s.every((x) => adds.some((a) => meatOfLine(a) === x.meat && a.quantity === x.qty))) return r;
  }
  return r;
}

// sergio1 (CA391bc9): "lo quiero cargadito… extra" + staff "Claro, extra carne" → EXTRA Carne / Meat (+$3) on the menudo.
const EXTRA_CARNE_CALLER = /\bextra\s+(?:de\s+)?(?:carne|meat)\b|\bcargadit[oa]s?\b|\bcargad[oa]\s+de\b|\bcon\s+m[aá]s\s+carne\b|\bm[aá]s\s+carne\b|\bpoquito\s+m[aá]s\s+(?:de\s+)?carne\b|\bextra\s+meat\b|\bmore\s+meat\b|\bdouble\s+(?:the\s+)?meat\b|\bdoble\s+carne\b/iu;
const EXTRA_CARNE_STAFF = /\bextra\s+(?:de\s+)?carne\b|\bextra\s+meat\b|\bcon\s+m[aá]s\s+carne\b|\bcargadit[oa]\b|\bdoble\s+carne\b|\bdouble\s+meat\b/iu;
const NO_EXTRA = /\b(?:sin|no|without|nada\s+de)\s+(?:extra|m[aá]s\s+carne|cargad)/iu;
/** Caller asked for extra meat ("extra carne", "cargadito", "con más carne"), or staff confirmed it. */
export function wantsExtraCarne(callerText: string, staffText = ""): boolean {
  const c = String(callerText || ""), s = String(staffText || "");
  if (NO_EXTRA.test(c)) return false;
  return EXTRA_CARNE_CALLER.test(c) || EXTRA_CARNE_STAFF.test(s);
}
/** The paid EXTRA Carne option on an item, from the menu (menudo "EXTRA Carne / Meat (+$3.00)", others "DOUBLE Carne / Meat"). */
export function extraCarneOption(menu: any[], itemId: string): { step: string; option: string } | null {
  const it = (menu || []).find((m: any) => m.id === itemId); if (!it) return null;
  for (const g of it.modifierGroups || []) { if (!/extra\s+carne/i.test(String(g.name))) continue;
    const o = (g.options || []).find((o: any) => /extra\s+carne|double\s+carne/i.test(String(o.name))); if (o) return { step: g.name, option: o.name }; }
  return null;
}
const hasExtraCarne = (l: any) => (l.modifiers || []).some((m: any) => /extra\s+carne|double\s+carne/i.test(String(m.option)));
/** After-call: exactly one line can take EXTRA Carne and the call asked for it → add it. */
export function applyExtraCarne(cart: any[], turns: Turn[], menu: any[]): boolean {
  const c = turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" | "), s = turns.filter((t) => t.speaker === "staff").map((t) => t.text).join(" | ");
  if (!wantsExtraCarne(c, s)) return false;
  const el = cart.filter((l) => extraCarneOption(menu, String(l.itemId))); if (el.length !== 1 || hasExtraCarne(el[0])) return false;
  el[0].modifiers = [...(el[0].modifiers || []), extraCarneOption(menu, String(el[0].itemId))]; return true;
}
/** Live: this turn (or staff's confirm in history) asks for extra meat → EXTRA Carne on the one eligible line (in actions or cart). */
export function liveExtraCarne(r: any, input: any) {
  const menu: any[] = input?.menu || []; if (!menu.length) return r;
  const hist: any[] = input?.history || []; const recent = hist.slice(-4);
  const c = [String(input?.transcript || ""), ...recent.filter((h) => h.role === "customer" || h.role === "user").map((h) => String(h.text || ""))].join(" | ");
  const s = recent.filter((h) => h.role === "staff").map((h) => String(h.text || "")).join(" | ");
  if (!wantsExtraCarne(String(input?.transcript || ""), "") && !(wantsExtraCarne(c, s) && /\b(?:s[ií]|extra|exacto|aj[aá]|eso|yes|yeah)\b/iu.test(String(input?.transcript || "")))) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  const addEl = acts.filter((a) => a?.type === "add_item" && extraCarneOption(menu, String(a.itemId)));
  if (addEl.length === 1) { if (hasExtraCarne(addEl[0])) return r; const o = extraCarneOption(menu, String(addEl[0].itemId))!;
    return { ...r, actions: acts.map((a) => (a === addEl[0] ? { ...a, modifiers: [...(a.modifiers || []), o] } : a)) }; }
  if (addEl.length) return r;
  const el = (input?.cart || []).filter((l: any) => extraCarneOption(menu, String(l.itemId))); if (el.length !== 1 || hasExtraCarne(el[0])) return r;
  const l = el[0]; const o = extraCarneOption(menu, String(l.itemId))!; const en = input?.language === "en";
  return { ...r, actions: [...acts.filter((a) => !(a?.type === "update_item" && a.itemId === l.itemId)), { type: "update_item", itemId: l.itemId, quantity: l.quantity || 1, modifiers: [...(l.modifiers || []), o], correction: true }],
    reply: en ? "Extra meat added. Anything else?" : "Con extra carne. ¿Algo más?" };
}

// yomar1 (CAbc24f7): staff guesses "De comal, ¿verdad?" → caller "en aceite, preparadas" = correction: that item is QD Deluxe Preparada.
const QD_DLX_ID = "sq-qd-quesadilla-dorada-qd-deluxe-preparada-ZZAV3L";
const QD_STYLE = { step: "(QD) Style", option: "(QD) DELUXE Preparada" };
const STAFF_TORT_GUESS = /\b(?:de\s+)?(?:comal|harina|ma[ií]z|hecha\s+a\s+mano|homemade|flour|corn)\b[^?]{0,20}(?:\?|verdad|no\b)|\b(?:verdad|cierto)\b[^?]{0,10}\b(?:comal|harina|ma[ií]z)\b/iu;
const CALLER_QD_DLX = /\b(?:en\s+(?:\w+\s+)?aceite|doradas?|fritas?)\b[^|]{0,40}\bpreparad[oa]s?\b|\bpreparad[oa]s?\b[^|]{0,40}\b(?:en\s+(?:\w+\s+)?aceite|doradas?|fritas?)\b/iu;
const meatOptOf = (l: any) => (l.modifiers || []).find((m: any) => /carnes?\s*\/\s*meats?/i.test(String(m.step)) && !/extra/i.test(String(m.step)));
const toQdDeluxe = (l: any) => ({ ...l, itemId: QD_DLX_ID, modifiers: [QD_STYLE, ...(meatOptOf(l) ? [meatOptOf(l)] : [])], readback: "quesadilla dorada deluxe" });
/** Caller's "en aceite / doradas … preparadas" right after a staff tortilla guess → the quesadilla just ordered is QD Deluxe Preparada. */
export function qdCorrectionMeats(turns: Turn[]): Array<string | null> {
  const out: Array<string | null> = [];
  for (let i = 1; i < turns.length; i++) {
    const t = turns[i]; if (t.speaker !== "caller" || !CALLER_QD_DLX.test(String(t.text || ""))) continue;
    const g = turns.slice(Math.max(0, i - 2), i).find((x) => x.speaker === "staff" && STAFF_TORT_GUESS.test(String(x.text || ""))); if (!g) continue;
    const before = turns.slice(Math.max(0, i - 5), turns.indexOf(g)).filter((x) => x.speaker === "caller").map((x) => plain(x.text)).join(" ");
    if (!/\bquesadillas?\b/.test(before)) continue;
    out.push(meatIn(before.slice(before.lastIndexOf("quesadilla"))));
  }
  return out;
}
export function applyQdCorrection(cart: any[], turns: Turn[]): boolean {
  let ch = false;
  for (const meat of qdCorrectionMeats(turns)) {
    const ls = cart.filter((l) => /^sq-quesadilla-/.test(String(l.itemId)) && (!meat || meatOfLine(l) === meat));
    const l = meat ? ls[0] : ls[ls.length - 1]; if (!l) continue;
    if (meat && ls.length !== 1) continue;
    cart[cart.indexOf(l)] = toQdDeluxe(l); ch = true;
  }
  return ch;
}
/** Live: "en aceite, preparadas" turn after a quesadilla → QD Deluxe Preparada (convert a plain add, or swap the cart line). */
export function liveQdCorrection(r: any, input: any) {
  const tx = String(input?.transcript || ""); if (!CALLER_QD_DLX.test(tx)) return r;
  const hist: any[] = input?.history || []; const prevC = hist.filter((h) => h.role === "customer").slice(-3).map((h) => plain(h.text)).join(" ") + " " + plain(tx);
  if (!/\bquesadillas?\b/.test(prevC)) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : []; const en = input?.language === "en";
  if (acts.some((a) => a?.type === "add_item" && /^sq-quesadilla-/.test(String(a.itemId)))) return { ...r, actions: acts.map((a) => (a?.type === "add_item" && /^sq-quesadilla-/.test(String(a.itemId)) ? toQdDeluxe(a) : a)) };
  if (acts.some((a) => a?.type === "add_item" && a.itemId === QD_DLX_ID)) return r;
  const cart: any[] = input?.cart || []; const last = [...cart].reverse().find((l) => /^sq-quesadilla-/.test(String(l.itemId)));
  const meatW = meatIn(prevC.slice(prevC.lastIndexOf("quesadilla")));
  const nm = prevC.match(new RegExp(`\\b(${NUMW})\\s+quesadillas?\\b`)); const qty = nm ? numOf(nm[1]) || 1 : 1;
  const meatMod = (k: string | null) => k ? { step: "(B) Q Carnes / Meats", option: ({ bistec: "Bistec / Steak", chorizo: "Chorizo / Mexican Sausage", cabeza: "Cabeza / Beef Head (+$0.50)", carnitas: "Carnitas / Pulled Pork" } as any)[k] } : null;
  if (last) { const nl = toQdDeluxe(last); return { ...r, actions: [{ type: "remove_item", itemId: last.itemId, quantity: last.quantity || 1 }, { type: "add_item", ...nl }],
    reply: en ? `${nl.quantity} fried deluxe quesadillas. Anything else?` : `${nl.quantity} quesadillas doradas deluxe. ¿Algo más?` }; }
  const mm = meatMod(meatW); if (!mm || !mm.option) return r;
  return { ...r, actions: [...acts, { type: "add_item", itemId: QD_DLX_ID, quantity: qty, modifiers: [QD_STYLE, mm], readback: "quesadilla dorada deluxe" }],
    reply: en ? `${qty} fried deluxe quesadillas, ${meatW}. Anything else?` : `${qty} quesadillas doradas deluxe de ${meatW}. ¿Algo más?` };
}

// juan/felipe (Nov 1): menudo con pata. CON = "Con Pata Menudo 32oz y Tortillas (4)" SKU; REG = Menudo con Tortillas.
const MEN_CON = "sq-menudo-con-pata-menudo-32oz-y-tortillas-4-JOVEZG", MEN_REG = "sq-menudo-menudo-con-tortillas-4-ZSRUX4";
const isMenudo = (l: any) => l && (l.itemId === MEN_CON || l.itemId === MEN_REG);
const menTort = (l: any) => (l.modifiers || []).filter((m: any) => /menudo tortillas/i.test(String(m.step)) || /extra/i.test(String(m.step))).map((m: any) => ({ step: m.step, option: m.option }));
const menLine = (pata: boolean, q: number, like?: any) => { const t = like && menTort(like).length ? menTort(like) : [{ step: "(A) Menudo Tortillas", option: "4 x (Corn) Comal Tortilla" }];
  return { itemId: pata ? MEN_CON : MEN_REG, quantity: q, modifiers: pata ? t : [{ step: "Menudo options", option: "Menudo con Tortillas (4)" }, ...t], readback: pata ? `${q} menudo con pata` : `${q} menudo regular` }; };
/** "dos menudos, uno con pata y el otro normal" → [conPata, normal]. */
export function menudoSplitText(text: string): { con: number; reg: number } | null {
  const t = plain(text);
  const m = t.match(new RegExp(`\\b(${NUMW})\\s+menudos?\\b[^.?!]{0,30}?\\b(${NUMW}|el\\s+otro|la\\s+otra|otro)\\s+(con|sin)\\s+pata\\b[^.?!]{0,12}?\\b(?:y|el|and)\\b[^.?!]{0,12}?\\b(?:el\\s+otro|otro|los\\s+otros|(${NUMW}))\\s+(?:es\\s+|ser[ií]a\\s+)?(normal(?:es)?|regular(?:es)?|sin\\s+pata|con\\s+pata|solo|sencillos?)\\b`));
  if (!m) return null;
  const tot = numOf(m[1]); if (tot < 2) return null;
  const a = /^\d|un|dos|tres|cuatro|cinco|seis/.test(m[2]) && !/otr/.test(m[2]) ? numOf(m[2]) || 1 : 1;
  const firstPata = m[3] === "con"; const secondPata = /^con/.test(m[5]);
  if (firstPata === secondPata) return null;
  const b = m[4] ? numOf(m[4]) : tot - a; if (a + b !== tot || b < 1) return null;
  return firstPata ? { con: a, reg: b } : { con: b, reg: a };
}
const STAFF_PATA_Q = /\bcon\s+pata\b[^.]{0,10}\?|\?\s*con\s+pata\b|¿\s*(?:lo\s+quiere\s+|los\s+quiere\s+|lo\s+quieres\s+)?con\s+pata/iu;
const CALLER_YES = /^\s*(?:(?:y|ah|eh|este|mm+)[,.\s]+)*(?:s[ií]|claro|aj[aá]|[oó]rale|ok(?:ay)?|yes|eso|con\s+pata)(?![\p{L}])/iu;
const callerAgreed = (text: string) => /^\s*(?:s[ií]|claro|ok(?:ay)?|perfecto|aj[aá]|yes)(?!\p{L})/iu.test(text) && !/(?<!\p{L})no(?!\p{L})/iu.test(text);
/** After-call: split "uno con pata y el otro normal"; staff "¿Con pata?" + caller "sí" → Menudo con Pata.
 *  A confirmed "con pata" must not stay the regular menudo. */
export function applyMenudoPata(cart: any[], turns: Turn[]): boolean {
  const men = cart.filter(isMenudo);
  const callerBlob = plain(turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" "));
  const saidSin = /\bsin\s+patas?\b/.test(callerBlob);
  const saidCon = !saidSin && (/\bmenudos?\b[^.]{0,40}\bcon\s+patas?\b/.test(callerBlob) || /\bcon\s+patas?\b[^.]{0,20}\bmenudos?\b/.test(callerBlob));
  let staffConfirmed = false;
  if (!saidSin) {
    for (let i = 0; i < turns.length; i++) {
      if (turns[i].speaker !== "staff" || !/\bmenudo\b/iu.test(String(turns[i].text)) || !/\bcon\s+pata\b/iu.test(String(turns[i].text)) || /\bsin\s+pata\b/iu.test(String(turns[i].text))) continue;
      const next = turns.slice(i + 1).find((t) => t.speaker === "caller");
      if (next && callerAgreed(String(next.text))) staffConfirmed = true;
    }
  }
  const conPataTurns = turns.filter((t) => t.speaker === "caller" && /\bcon\s+patas?\b/iu.test(String(t.text)));
  const conPataWasAQuestion = conPataTurns.length > 0 && conPataTurns.every((t) => /[?¿]/.test(String(t.text)) || /\b(?:tienen|tienes|tiene|hacen|cuesta|cu[aá]nto)\b/iu.test(String(t.text)));
  if ((saidCon || staffConfirmed) && !saidSin && !conPataWasAQuestion) {
    const like = men.find((l) => l.itemId === MEN_REG);
    const alreadyPata = cart.some((l) => /con-pata|con_pata/i.test(String(l.itemId || "")));
    if (like && !alreadyPata) {
      const at = cart.indexOf(like);
      cart[at] = menLine(true, Number(like.quantity) || 1, like);
      return true;
    }
  }
  if (!men.length) return false;
  const callerTxt = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text));
  for (const tx of callerTxt) {
    const sp = menudoSplitText(tx); if (!sp) continue;
    const like = men.find((l) => l.itemId === MEN_REG) || men[0];
    const want = [...(sp.con ? [menLine(true, sp.con, like)] : []), ...(sp.reg ? [menLine(false, sp.reg, like)] : [])];
    const cur = men.map((l) => `${l.itemId}x${l.quantity}`).sort().join(); const nw = want.map((l) => `${l.itemId}x${l.quantity}`).sort().join();
    if (cur === nw && men.every((l) => !(l.modifiers || []).some((m: any) => /con pata/i.test(String(m.option))) || l.itemId === MEN_CON)) return false;
    const at = cart.indexOf(men[0]); for (const l of men) cart.splice(cart.indexOf(l), 1); cart.splice(at, 0, ...want); return true;
  }
  // "¿Con pata?" (staff) → caller yes within the next 3 caller turns, no "sin pata/normal" → all plain menudos become con pata
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff" || !STAFF_PATA_Q.test(String(turns[i].text))) continue;
    const next = turns.slice(i + 1, i + 6).filter((t) => t.speaker === "caller").slice(0, 3).map((t) => String(t.text));
    if (next.some((x) => /\bsin\s+pata\b|\bnormal\b|\bno\b/iu.test(x))) continue;
    if (!next.some((x) => CALLER_YES.test(x))) continue;
    let ch = false;
    for (const l of cart.filter((x) => x.itemId === MEN_REG)) { if ((l.modifiers || []).some((m: any) => /sin pata/i.test(String(m.option)))) continue; cart[cart.indexOf(l)] = menLine(true, l.quantity || 1, l); ch = true; }
    return ch;
  }
  return false;
}
/** Live: the caller's split ("dos menudos, uno con pata y el otro normal") replaces whatever menudo adds this step. */
export function liveMenudoSplit(r: any, input: any) {
  const sp = menudoSplitText(String(input?.transcript || "")); if (!sp) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  const madd = acts.filter((a) => a?.type === "add_item" && isMenudo(a)); const cartMen = (input?.cart || []).filter(isMenudo);
  if (!madd.length && !cartMen.length) return { ...r, actions: [...acts, menLine(true, sp.con), menLine(false, sp.reg)].map((a: any) => (a.type ? a : { type: "add_item", ...a })).filter((a: any) => a.quantity > 0) };
  const like = madd[0] || cartMen[0];
  const out = acts.filter((a) => !madd.includes(a));
  for (const l of cartMen) out.push({ type: "remove_item", itemId: l.itemId, quantity: l.quantity || 1 });
  for (const [p, q] of [[true, sp.con], [false, sp.reg]] as Array<[boolean, number]>) if (q > 0) out.push({ type: "add_item", ...menLine(p, q, like) });
  return { ...r, actions: out };
}
/** ulises1: "verdura aparte" / "cebolla y cilantro … aparte" → note on the dish it was said about, not every other line. */
const VERD_APARTE = /\b(?:verduras?|cebolla(?:\s+y\s+cilantro)?|cilantro(?:\s+y\s+cebolla)?)\b[^.]{0,40}\b(?:aparte|por\s+separado|on\s+the\s+side)\b|\b(?:aparte|por\s+separado)\b[^.]{0,15}\b(?:la\s+|las\s+)?(?:verduras?|cebolla|cilantro)\b/iu;
const VERD_FOOD = /^sq-(?:torta|taco|quesadilla|qd-|gordita|sope|burrito|tostada|huarache|combo-tortas|combo-tacos)/;
const VERD_FAM: Array<[RegExp, RegExp]> = [
  [/\btortas?\b/iu, /^sq-torta/],
  [/\bquesadillas?\b|\bdoradas?\b|\bqd\b/iu, /^sq-(?:quesadilla|qd-)/],
  [/\btacos?\b/iu, /^sq-taco/],
  [/\bgorditas?\b/iu, /^sq-gordita/],
  [/\bsopes?\b/iu, /^sq-sope/],
  [/\bburritos?\b/iu, /^sq-burrito/],
  [/\b(?:huaraches?|guaraches?)\b/iu, /^sq-huarache/],
  [/\btostadas?\b/iu, /^sq-tostada/],
];
const verdHit = (text: string) => VERD_APARTE.test(text) || (/\bverduras?\b/iu.test(text) && /\baparte\b/iu.test(text));
const verdFams = (text: string) => VERD_FAM.filter(([w]) => w.test(plain(text))).map(([, id]) => id);
export function applyVerduraAparte(cart: any[], turns: Turn[]): boolean {
  const callers = turns.filter((t) => t.speaker === "caller");
  if (!callers.some((t) => verdHit(String(t.text)))) return false;
  const targets = new Set<any>();
  let scoped = false;
  callers.forEach((t, k) => {
    if (!verdHit(String(t.text))) return;
    let fams = verdFams(plain(t.text));
    if (!fams.length) for (let j = k - 1; j >= 0 && !fams.length; j--) fams = verdFams(plain(callers[j].text));
    if (!fams.length) {
      const present = VERD_FAM.map(([, id]) => id).filter((id) => cart.some((l) => id.test(String(l.itemId))));
      if (present.length === 1) fams = present;
    }
    if (!fams.length) return;
    scoped = true;
    const meat = meatIn(plain(t.text));
    for (const l of cart) if (VERD_FOOD.test(String(l.itemId)) && fams.some((f) => f.test(String(l.itemId)))) {
      if (meat && meatOpt(l) && meatOpt(l) !== meat) continue;
      targets.add(l);
    }
  });
  if (!scoped) return false;
  let ch = false;
  for (const l of cart) {
    if (!VERD_FOOD.test(String(l.itemId))) continue;
    const has = (l.elviNotes || []).includes("verdura aparte");
    if (targets.has(l) && !has) { l.elviNotes = [...(l.elviNotes || []), "verdura aparte"]; ch = true; }
    else if (!targets.has(l) && has) { l.elviNotes = (l.elviNotes || []).filter((n: string) => n !== "verdura aparte"); if (!l.elviNotes.length) delete l.elviNotes; ch = true; }
  }
  return ch;
}

// antonio1 (CAfa1c39): "y me pones un consomé" / staff "solamente consomé, ¿verdad?" → Birria · SOLO 16oz Consome ($7).
const BIRRIA_ID = "sq-birria-de-chivo-goat-birria-1-lb-of-birria-de-chivo-goat-con-consome-broth-y-tortillas-de-comal-NHFHDD";
const CONSOME_SOLO = { step: "Birria de Chivo / Goat Birria options", option: "SOLO / ONLY 16oz de Consome / Broth de Birria" };
const CONSOME_RE = new RegExp(`(?:^|\\b(${NUMW}|solo|solamente|nada\\s+m[aá]s|puro|un\\s+solo)\\s+)(?:de\\s+)?consom[eé]s?\\b`);
/** Caller's standalone consomé count ("un consomé", "dos consomés", "solamente consomé"); 0 when it's "con consomé"/birria/quesabirria. */
export function consomeSoloQty(text: string): number {
  const t = plain(text); if (!/\bconsom[eé]s?\b/.test(t)) return 0;
  if (/\b(?:con|with|y\s+su)\s+(?:su\s+)?consom[eé]|\bbirria|\bquesabirria|\bqueso\s*birria|\blibra\b/.test(t)) return 0;
  const m = t.match(CONSOME_RE); if (!m) return 0;
  return m[1] && numOf(m[1]) ? numOf(m[1]) : 1;
}
const hasConsomeLine = (cart: any[]) => cart.some((l) => /^sq-birria-/.test(String(l.itemId)) || /consom/i.test(JSON.stringify(l.modifiers || [])) || /^sq-queso-birrias-/.test(String(l.itemId)));
export function applyConsomeSolo(cart: any[], turns: Turn[]): boolean {
  if (hasConsomeLine(cart)) return false;
  let q = 0;
  for (const t of turns) if (t.speaker === "caller") q = Math.max(q, consomeSoloQty(String(t.text)));
  if (!q) return false;
  cart.push({ itemId: BIRRIA_ID, quantity: q, modifiers: [CONSOME_SOLO], readback: q > 1 ? `${q} consomés` : "consomé" }); return true;
}
/** Live: "un consomé" → add the consomé solo 16oz now (never a QD regular/deluxe question). */
export function liveConsomeSolo(r: any, input: any) {
  const q = consomeSoloQty(String(input?.transcript || "")); if (!q) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  if (hasConsomeLine([...(input?.cart || []), ...acts.filter((a) => a?.type === "add_item")])) return r;
  const keep = acts.filter((a) => !(a?.type === "add_item" && /consom/i.test(JSON.stringify(a))));
  const en = input?.language === "en";
  return { ...r, actions: [...keep, { type: "add_item", itemId: BIRRIA_ID, quantity: q, modifiers: [CONSOME_SOLO], readback: q > 1 ? `${q} consomés` : "consomé" }],
    reply: en ? `${q} consomé, 16 oz. Anything else?` : `${q === 1 ? "Un" : q} consomé${q > 1 ? "s" : ""} de 16 oz. ¿Algo más?` };
}

// miriam-coctel1 (CA67bc69): "¿tienes coctel de camarón?" … "con pulpo" is the Coctel (shrimp + pulpo), never a Ceviche —
// a ceviche line only stands when someone actually said "ceviche".
const COCTEL_SHRIMP = "sq-coctel-de-camarones-shrimp-cocktail-coctel-de-camaron-shrimp-VWHXC4";
const COCTEL_PULPO = "sq-coctel-de-camarones-shrimp-cocktail-coctel-de-camaron-shrimp-and-pulpo-calamari-B5ITWC";
const COCTEL_SAID = /\bc[oó]ct[ae]l(?:es)?\b|\bcocktails?\b|\bcoctel(?:ito)?s?\b/iu;
function coctelFor(itemId: string, pulpo: boolean): string | null {
  if (!/^sq-ceviche-/i.test(itemId) || /pescado|fish|placeholder/i.test(itemId)) return null;
  return /pulpo|calamari/i.test(itemId) || pulpo ? COCTEL_PULPO : COCTEL_SHRIMP;
}
export function applyCoctelNotCeviche(cart: any[], turns: Turn[]): boolean {
  const all = turns.map((t) => String(t.text || "")).join(" ");
  if (!COCTEL_SAID.test(all) || /\bceviches?\b/iu.test(all)) return false;
  const pulpo = /\bpulpo|calamar/iu.test(all); let ch = false;
  for (const l of cart) { const to = coctelFor(String(l.itemId || ""), pulpo); if (to) { l.itemId = to; l.modifiers = (l.modifiers || []).filter((m: any) => !/ceviche/i.test(String(m?.step || ""))); if (l.readback) l.readback = String(l.readback).replace(/ceviche/giu, "coctel"); ch = true; } }
  return ch;
}
// juan-coctel1 (CA2b1d41): "quería un coctel de camarón con pulpo" (staff: "con pulpo, claro") after a plain coctel was rung
// earlier = the Coctel Camarón con Pulpo, even when a ceviche is also ordered. Only shrimp-coctel lines change.
export const COCTEL_PULPO_SAID = /\bc[oó]ct[ae]l(?:es)?\s+(?:de\s+)?camar[oó]n(?:es)?\s+(?:con|y|and|with)\s+(?:pulpo|calamar)|\bshrimp\s+(?:cocktail\s+)?(?:and|with)\s+(?:octopus|pulpo)\b|\bcampechana\b/iu;
export function coctelPulpoSaid(turns: Turn[]): boolean {
  return turns.some((t, i) => COCTEL_PULPO_SAID.test(String(t.text || "")) && !/\bsin\s+pulpo\b|\bno\s+pulpo\b/iu.test(String(t.text || ""))
    || (t.speaker === "staff" && /^\W*con\s+pulpo\b/iu.test(String(t.text || "")) && /\bc[oó]ct[ae]l/iu.test(turns.slice(Math.max(0, i - 3), i).filter((u) => u.speaker === "caller").map((u) => u.text).join(" "))));
}
export function applyCoctelPulpo(cart: any[], turns: Turn[]): boolean { let ch = false;
  if (!coctelPulpoSaid(turns)) return false;
  for (const l of cart) if (l.itemId === COCTEL_SHRIMP) { l.itemId = COCTEL_PULPO; if (l.readback) l.readback = String(l.readback).replace(/coctel de camar[oó]n(?:es)?/iu, "coctel de camarón con pulpo"); ch = true; }
  return ch;
}
export const COCTEL_IDS = { shrimp: COCTEL_SHRIMP, pulpo: COCTEL_PULPO };
export function liveCoctelNotCeviche(r: any, input: any) {
  const hist: any[] = input?.history || [];
  const said = [...hist.filter((h) => h.role === "customer" || h.role === "user").map((h) => String(h.text || "")), String(input?.transcript || "")].join(" ");
  if (!COCTEL_SAID.test(said) || /\bceviches?\b/iu.test(said)) return r;
  const pulpo = /\bpulpo|calamar/iu.test(said); const en = input?.language === "en";
  const acts = (Array.isArray(r?.actions) ? r.actions : []).map((a: any) => {
    if ((a?.type !== "add_item" && a?.type !== "update_item") || !a.itemId) return a;
    const to = coctelFor(String(a.itemId), pulpo); return to ? { ...a, itemId: to, modifiers: (a.modifiers || []).filter((m: any) => !/ceviche/i.test(String(m?.step || ""))) } : a;
  });
  let reply = String(r?.reply || "");
  if (/^\s*Ceviche\s*:\s*¿/u.test(reply)) reply = en ? "Shrimp cocktail: just shrimp, or shrimp with octopus?" : "Coctel de camarón: ¿solo camarón o camarón con pulpo?";
  else reply = reply.replace(/\bCeviche(?:\s+Ceviche)?\s+de\s+Camar[oó]n\s+Con\s+Pulpo\b/giu, "Coctel de Camarón con Pulpo").replace(/\bCeviche(?:\s+Ceviche)?\s+de\s+Camar[oó]n\b/giu, "Coctel de Camarón").replace(/\bCeviche(?:\s+Ceviche)?\s+de\s+Pulpo\b/giu, "Coctel de Camarón con Pulpo");
  return { ...r, actions: acts, reply };
}

// ashley-menudo1 (CAe86b1c): "tres menudos … sin pata" → 3 regular menudos; the "(4)" in "Menudo con Tortillas (4)" is the
// tortilla count, never the quantity, and "sin pata" never reads back "extra pata".
const MEN_COUNT = new RegExp(`(?:^|[^\\p{L}\\d(])(${NUMW})\\s+menudos?(?![\\p{L}])`, "giu");
const SIN_PATA = /\bsin\s+(?:la\s+)?patas?\b|\bno\s+(?:le\s+)?(?:ponga|pongas|quiero)\s+(?:la\s+)?pata\b|\bwithout\s+(?:the\s+)?(?:pata|feet|foot|hoof)\b/iu;
// diana-menudo1: "póngame cuatro" (no dish in the turn) sets the count of the dish being ordered
const PONGAME_N = new RegExp(`(?:^|[^\\p{L}])(?:p[oó]ng(?:a|an)me|p[oó]nme|p[oó]ngale|me\\s+(?:da|das|pone|pones)|d[eé]me|dame)\\s+(?:unos?\\s+|unas?\\s+)?(${NUMW})(?![\\p{L}\\d])`, "giu");
const OTHER_DISH = /(?<![\p{L}])(?:tacos?|quesadillas?|gorditas?|sopes?|huaraches?|tortas?|burritos?|flautas?|tostadas?|tamales?|enchiladas?|pambazos?|platillos?|aguas?|refrescos?|jarritos?|horchatas?|pozole|birria|consom[eé]|coctel|ceviche)(?![\p{L}])/iu;
export function pongameCount(t: string): number {
  if (OTHER_DISH.test(t) || /menudos?/iu.test(t)) return 0;
  let n = 0; for (const m of t.matchAll(PONGAME_N)) { const k = nOf(m[1].toLowerCase()); if (k > 0 && k < 30) n = k; }
  return n;
}
function menudoCountSaid(texts: string[]): number {
  let n = 0; let menCtx = false;
  for (const t of texts) {
    for (const m of t.matchAll(MEN_COUNT)) { const k = nOf(m[1].toLowerCase()); if (k > 0 && k < 30) n = k; }
    if (/menudos?/iu.test(t)) menCtx = true; else if (OTHER_DISH.test(t)) menCtx = false;
    const p = menCtx ? pongameCount(t) : 0; if (p) n = p;
  }
  return n;
}
// marcela-qhr1: a quesadilla add the caller gave a meat for ("tres quesadillas de bistec de harina") carries that meat;
// "no tan dorado" / "poco dorado" is a cook note, never a dorada.
const Q_MEAT: Array<[RegExp, string]> = [
  [/bistec|asada|steak/iu, "Bistec / Steak"], [/chorizo/iu, "Chorizo / Mexican Sausage"], [/pollo|chicken/iu, "Pollo / Chicken"],
  [/picadillo/iu, "Picadillo / Ground Beef"], [/prensado/iu, "Prensado / Spicy Pork"], [/duro/iu, "Duro / Pork Rinds"],
  [/costilla/iu, "Costilla / Beef Rib"], [/pastor/iu, "Alpastor / Roasted Pork"], [/lengua/iu, "Lengua / Beef Tongue"],
  [/tripas?/iu, "Tripa / Beef Tripe"], [/buche/iu, "Buche / Pork Stomach"], [/carnitas/iu, "Carnitas / Pulled Pork"],
];
const QUES_ID = "sq-quesadilla-HLT6CR";
const isMeatMod = (m: any) => /Carnes|Meats/i.test(String(m?.step || "")) || Q_MEAT.some(([, o]) => o === m?.option);
export const NO_TAN_DORADO = /(?<![\p{L}])(?:no\s+(?:tan|muy)|poco|menos|bien\s+poco)\s+dorad[oa]s?(?![\p{L}])|(?<![\p{L}])not\s+(?:too|very|so)\s+(?:crispy|fried|browned)/iu;
function quesMeatIn(t: string): string | null {
  const m = t.match(/quesadillas?\b(.{0,40})/iu); if (!m) return null;
  const seg = m[1]; const hit = Q_MEAT.find(([re]) => new RegExp(`de\\s+(?:al\\s+)?(?:${re.source})`, "iu").test(seg));
  return hit ? hit[1] : null;
}
export function applyQuesadillaMeatSaid(cart: any[], turns: Turn[]): boolean {
  let ch = false; const caller = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || ""));
  const joined = caller.map((t, i) => t + " " + (caller[i + 1] || ""));
  for (const l of cart) {
    if (l.itemId !== QUES_ID) continue;
    const ji = joined.findIndex((t) => quesMeatIn(t));
    if (!(l.modifiers || []).some(isMeatMod) && ji >= 0) { l.modifiers = [...(l.modifiers || []), { step: "(B) Q Carnes / Meats", option: quesMeatIn(joined[ji])! }]; ch = true; }
    const nt = joined.find((t) => /quesadillas?/iu.test(t) && NO_TAN_DORADO.test(t)); const nm = nt?.match(NO_TAN_DORADO)?.[0];
    if (nm && !(l.elviNotes || []).some((n: string) => /dorad/i.test(n))) { const meat = (nt!.match(/(?:el|la)\s+(\p{L}+)\s+(?:no\s+(?:tan|muy)|poco|menos)\s+dorad/iu) || [])[1]; l.elviNotes = [...(l.elviNotes || []), `${meat ? meat + " " : ""}${nm.toLowerCase()}`]; ch = true; }
  }
  return ch;
}
export function liveQuesadillaMeat(r: any, input: any) {
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  const said = String(input?.transcript || ""); const m = quesMeatIn(said);
  if (!m || !acts.some((a) => a?.type === "add_item" && a.itemId === QUES_ID && !(a.modifiers || []).some(isMeatMod))) return r;
  return { ...r, actions: acts.map((a) => a?.type === "add_item" && a.itemId === QUES_ID && !(a.modifiers || []).some(isMeatMod) ? { ...a, modifiers: [...(a.modifiers || []), { step: "(B) Q Carnes / Meats", option: m }] } : a) };
}
export function applyMenudoCountSinPata(cart: any[], turns: Turn[]): boolean {
  const men = cart.filter((l) => l.itemId === MEN_REG || l.itemId === MEN_CON); if (!men.length) return false;
  let ch = false;
  const caller = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || ""));
  if (caller.some((t) => SIN_PATA.test(t)) && !caller.some((t) => /\bcon\s+pata\b/iu.test(t.replace(SIN_PATA, "")))) {
    for (const l of men) {
      if (l.itemId === MEN_CON) { l.itemId = MEN_REG; l.modifiers = [{ step: "Menudo options", option: "Menudo con Tortillas (4)" }, ...(l.modifiers || []).filter((m: any) => /tortilla/i.test(String(m?.step || "")))]; ch = true; }
      const mods = (l.modifiers || []).filter((m: any) => !/pata/i.test(String(m?.option || "")) || /Menudo con Tortillas/i.test(String(m?.option)));
      if (mods.length !== (l.modifiers || []).length) { l.modifiers = mods; ch = true; }
      if (l.readback && /pata/i.test(l.readback)) { l.readback = String(l.readback).replace(/,?\s*(?:extra|con)\s+pata/giu, ""); ch = true; }
    }
  }
  const n = menudoCountSaid(turns.map((t) => String(t.text || "")));
  if (n && men.length === 1 && men[0].quantity !== n) { men[0].quantity = n; ch = true; }
  return ch;
}
export function liveMenudoCountSinPata(r: any, input: any) {
  const hist: any[] = input?.history || [];
  const said = [...hist.filter((h) => h.role === "customer" || h.role === "user").map((h) => String(h.text || "")), String(input?.transcript || "")];
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  if (!acts.some((a) => a?.type === "add_item" && (a.itemId === MEN_REG || a.itemId === MEN_CON))) return r;
  const sin = said.some((t) => SIN_PATA.test(t)); const n = menudoCountSaid(said);
  const four = said.some((t) => /(?:^|[^(\d])(?:cuatro|4)(?![\d)])/iu.test(t));
  let reply = String(r?.reply || "");
  const out = acts.map((a) => {
    if (a?.type !== "add_item" || (a.itemId !== MEN_REG && a.itemId !== MEN_CON)) return a;
    let b = { ...a };
    if (sin) { b.itemId = MEN_REG; b.modifiers = (b.modifiers || []).filter((m: any) => !/pata/i.test(String(m?.option || "")) || /Menudo con Tortillas/i.test(String(m?.option))); reply = reply.replace(/,?\s*(?:extra|con)\s+pata\b/giu, ""); }
    const q = n || (Number(b.quantity) === 4 && !four ? 1 : 0);
    if (q && Number(b.quantity) !== q) { reply = reply.replace(new RegExp(`(^|\\s)${b.quantity}\\s*×`), `$1${q} ×`).replace(/\s*\$\d+(?:\.\d{2})?\.?/g, ""); b.quantity = q; }
    return b;
  });
  return { ...r, actions: out, reply };
}

// ---- batch 22 (adolfo-combo1, kevin-combo1, angelica-tortillas1, nena1, edgar-mix1) ----
const B22_MEATS: Array<[RegExp, string]> = [
  [/bistec|asada|steak/, "Bistec / Steak"], [/chorizo/, "Chorizo / Mexican Sausage"], [/pollo|chicken/, "Pollo / Chicken"],
  [/costilla/, "Costilla / Beef Rib"], [/pastor/, "Alpastor / Roasted Pork"], [/carnitas/, "Carnitas / Pulled Pork"],
  [/cabeza/, "Cabeza / Beef Head"], [/buche/, "Buche / Pork Stomach"], [/lengua/, "Lengua / Beef Tongue"],
  [/tripa/, "Tripa / Beef Tripe"], [/prensado/, "Prensado / Spicy Pork"], [/duro|chicharr/, "Duro / Pork Rinds"],
  [/deshebrada/, "Deshebrada / Shredded Beef with Potatoes"], [/picadillo/, "Picadillo / Ground Beef with Potatoes"],
  [/birria/, "Birria de Chivo / Goat Birria"],
];
const b22low = (s: any) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function b22Meats(text: string): string[] {
  const out: Array<[number, string]> = [];
  for (const [re, name] of B22_MEATS) { const g = new RegExp(re.source, "g"); let m; while ((m = g.exec(text))) out.push([m.index, name]); }
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
const COMBO_Q_ID = "sq-combo-quesadillas-BATSPB";
/** adolfo-combo1/kevin-combo1: "dos quesadillas combo" or 2 quesadillas + arroz y frijol → one COMBO Quesadillas line, each quesadilla its own meat; drop phantom singles. After-call. */
export function applyQuesadillaCombo(cart: any[], turns: Turn[]): boolean {
  const all = turns.map((t) => ({ sp: t.speaker, x: b22low(t.text) }));
  const callerQ = all.filter((t) => t.sp === "caller" && /quesadilla/.test(t.x));
  if (!callerQ.length) return false;
  const comboSaid = all.some((t) => /combo/.test(t.x) && (t.sp === "caller" ? true : /quesadilla/.test(t.x)));
  const twoQ = callerQ.some((t) => /(dos|2)\s+quesadillas?/.test(t.x));
  const callerSides = all.some((t) => t.sp === "caller" && /(arroz|rice)/.test(t.x)) && all.some((t) => t.sp === "caller" && /(frijol|beans)/.test(t.x));
  // Staff naming arroz con frijoles while confirming the two quesadillas, and the caller agreeing, is the combo.
  // A later side of rice alone is not. The yes has to answer that staff turn.
  const staffSides = all.some((t, i) => t.sp === "staff" && /(arroz|rice)/.test(t.x) && /(frijol|beans)/.test(t.x)
    && all.slice(Math.max(0, i - 4), i).some((u) => u.sp === "caller" && /(dos|2)\s+quesadillas?/.test(u.x))
    && /^(?:ah |eh |ok |okay )?(?:si|yes|yeah|claro|senor)\b/.test(all.slice(i + 1, i + 4).find((u) => u.sp === "caller")?.x || ""));
  if (!(comboSaid || (twoQ && (callerSides || staffSides)))) return false;
  // more than 2 quesadillas said, or another quesadilla beyond the combo → leave alone
  if (callerQ.some((t) => /(tres|cuatro|cinco|seis|[3-9])\s+quesadillas|otra\s+quesadilla|dos\s+combos/.test(t.x))) return false;
  // meats: "uno de X y uno de Y" in caller turns after first quesadilla mention, else "quesadillas de X"
  const firstQ = all.findIndex((t) => t.sp === "caller" && /quesadilla/.test(t.x));
  let meats: string[] = [];
  for (const t of all.slice(firstQ)) {
    if (t.sp !== "caller") continue;
    const parts = t.x.match(/un[oa]?\s+de\s+[a-z ]+?(?=,|\s+y\s+un|$|\.)/g);
    if (parts && parts.length >= 2) { meats = parts.flatMap((p) => b22Meats(p).slice(0, 1)); if (meats.length >= 2) break; }
  }
  if (meats.length < 2) {
    const window = all.slice(Math.max(0, firstQ), firstQ + 8).map((t) => t.x.replace(/\bbiste\b/g, "bistec")).join(" ");
    const q = b22Meats(window);
    if (!q.length) return false;
    meats = q.length >= 2 ? q.slice(0, 2) : [q[0], q[0]];
  }
  const callerTxt = all.filter((t) => t.sp === "caller").map((t) => t.x).join(" ");
  const shell = /harina|flour/.test(callerTxt) ? "(QHR) 2 x Harina / Flour (+$1.00)" : /taquera|street/.test(callerTxt) && !/comal/.test(callerTxt) ? "(QST) 2 x Taquera / Street" : "(QCO) 2 x Comal / Homemade (+$2.00)";
  const ra = /(arroz|rice)/.test(callerTxt), fr = /(frijol|beans)/.test(callerTxt);
  const side = ra && !fr ? "SOLO Arroz - Rice" : fr && !ra ? "SOLO Frijoles Refritos - Refried Beans" : "Arroz - Rice and Frijoles Refritos - Refried Beans";
  const prev = cart.find((l) => l?.itemId === COMBO_Q_ID);
  const keep = (prev?.modifiers || []).filter((m: any) => !/^\((A|B|CD|D)\)/.test(String(m.step)));
  const line: any = prev || { itemId: COMBO_Q_ID, quantity: 1 };
  line.quantity = 1;
  line.modifiers = [
    { step: "(A) Q Tortilla Shell Option COMBO", option: shell },
    { step: "(B) Item #1 Carne/Meat Option COMBO", option: "1 x " + meats[0] },
    { step: "(CD) Item #2 Carne/Meat Option COMBO", option: "1 x " + meats[1] },
    { step: "(D) COMBO Sides", option: side },
    ...keep,
  ];
  const before = JSON.stringify(cart);
  for (let i = cart.length - 1; i >= 0; i--) {
    const id = String(cart[i]?.itemId || "");
    if (cart[i] !== line && (id === COMBO_Q_ID || /^sq-quesadilla-|^sq-qd-quesadilla/.test(id))) cart.splice(i, 1);
  }
  if (!cart.includes(line)) cart.push(line);
  return JSON.stringify(cart) !== before;
}

/** angelica-tortillas1: duplicate tortilla pack lines → one; last "N docenas" said wins; drop a pack style never said. After-call. */
export function applyTortillaPackDedupe(cart: any[], turns: Turn[]): boolean {
  const packs = cart.filter((l) => /^sq-tortillas-/.test(String(l?.itemId || "")));
  if (packs.length < 2) return false;
  const callerTxt = turns.filter((t) => t.speaker === "caller").map((t) => b22low(t.text)).join(" ");
  const before = JSON.stringify(cart);
  const styleSaid = (id: string) => /taquera|street/.test(id) ? /taquer|street/.test(callerTxt) : /harina|flour/.test(id) ? /harina|flour/.test(callerTxt) : true;
  const ids = [...new Set(packs.map((l) => l.itemId))];
  const saidIds = ids.filter(styleSaid);
  if (!saidIds.length) return false;
  for (let i = cart.length - 1; i >= 0; i--) if (/^sq-tortillas-/.test(String(cart[i]?.itemId)) && !saidIds.includes(cart[i].itemId)) cart.splice(i, 1);
  const NW: Record<string, number> = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
  let last: number | null = null;
  for (const m of callerTxt.matchAll(/(\d+|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+docenas?/g)) last = /\d/.test(m[1]) ? +m[1] : NW[m[1]];
  for (const id of saidIds) {
    const ls = cart.filter((l) => l?.itemId === id);
    if (ls.length < 2 && last == null) continue;
    const q = last != null && /-12-/.test(id) ? last : ls[ls.length - 1].quantity;
    ls[0].quantity = q;
    for (const l of ls.slice(1)) cart.splice(cart.indexOf(l), 1);
  }
  return JSON.stringify(cart) !== before;
}

/** nena1: "cuatro tortas de milanesa" → torta qty 4 and no carne modifier the caller never said with the torta. After-call. */
export function applyTortaSaid(cart: any[], turns: Turn[]): boolean {
  const tortas = cart.filter((l) => /^sq-torta-/.test(String(l?.itemId || "")));
  if (tortas.length !== 1) return false;
  const t = tortas[0];
  const tt = turns.filter((x) => x.speaker === "caller").map((x) => b22low(x.text)).filter((x) => /tort[ao]s?(?![a-z])/.test(x) && !/tortilla/.test(x));
  if (!tt.length) return false;
  const NW: Record<string, number> = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8 };
  let n: number | null = null;
  for (const x of tt) { const m = x.match(/(\d+|una?|dos|tres|cuatro|cinco|seis|siete|ocho)\s+tort[ao]s?(?![a-z])/); if (m) n = /\d/.test(m[1]) ? +m[1] : NW[m[1]]; }
  const before = JSON.stringify(t);
  if (n && n > 1) t.quantity = n;
  const txt = tt.join(" ");
  if ((t.modifiers || []).some((m: any) => /milanesa/i.test(m.option)) && /milanesa/.test(txt)) {
    t.modifiers = t.modifiers.filter((m: any) => !/Carne|Meat/i.test(String(m.step)) || /milanesa/i.test(m.option) || b22Meats(b22low(m.option)).some((mm) => b22Meats(txt).includes(mm)));
  }
  return JSON.stringify(t) !== before;
}

/** edgar-mix1: taco line with 2+ meats when caller listed "uno de X, uno de Y" → one taco per meat; drop meatless taco lines beyond the tacos stated; collapse exact-duplicate burrito lines said once. After-call. */
export function applyTacoMeatList(cart: any[], turns: Turn[]): boolean {
  const before = JSON.stringify(cart);
  const ct = turns.filter((t) => t.speaker === "caller").map((t) => b22low(t.text));
  const listed = ct.filter((x) => /^(y\s+)?un[oa]?\s+del?\s+/.test(x.trim()) || /un[oa]\s+de\s+\w+\s+y\s+un[oa]\s+de/.test(x)).length >= 2;
  const isTaco = (l: any) => /^sq-taco-/.test(String(l?.itemId || ""));
  const meatMods = (l: any) => (l.modifiers || []).filter((m: any) => b22Meats(b22low(m.option)).length && !/salsa|tortilla|\(T[A-Z]+\)/i.test(m.option));
  if (listed) {
    for (const l of [...cart]) {
      if (!isTaco(l) || l.quantity !== 1) continue;
      const mm = meatMods(l);
      if (mm.length < 2) continue;
      const rest = l.modifiers.filter((m: any) => !mm.includes(m));
      const idx = cart.indexOf(l);
      cart.splice(idx, 1, ...mm.map((m: any) => ({ ...structuredClone(l), modifiers: [m, ...structuredClone(rest)], quantity: 1 })));
    }
    let stated = 0;
    for (const x of ct) for (const m of x.matchAll(/(\d+|dos|tres|cuatro|cinco|seis)\s+tacos/g)) stated += /\d/.test(m[1]) ? +m[1] : ({ dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 } as any)[m[1]];
    const withMeat = cart.filter((l) => isTaco(l) && meatMods(l).length).reduce((a, l) => a + (l.quantity || 1), 0);
    if (stated && withMeat >= stated) for (let i = cart.length - 1; i >= 0; i--) if (isTaco(cart[i]) && !meatMods(cart[i]).length) cart.splice(i, 1);
  }
  // exact-duplicate burrito lines: keep one when caller never said 2 of that meat / "otro ... igual" of same meat
  const key = (l: any) => l.itemId + "|" + (l.modifiers || []).map((m: any) => m.option).sort().join("|");
  const seen = new Map<string, any>();
  for (const l of [...cart]) {
    if (!/^sq-burrito-/.test(String(l?.itemId || "")) || l.quantity !== 1) continue;
    const k = key(l);
    if (!seen.has(k)) { seen.set(k, l); continue; }
    const meats = meatMods(l).flatMap((m: any) => b22Meats(b22low(m.option)));
    const twice = ct.filter((x) => /burrito/.test(x) && meats.some((mm) => b22Meats(x).includes(mm))).length >= 2 || ct.some((x) => /(dos|2)\s+burritos/.test(x));
    if (!twice) cart.splice(cart.indexOf(l), 1);
  }
  return JSON.stringify(cart) !== before;
}

// ---- brayan-aguacate1: standalone "un aguacate" / "aguacate entero" → Square Extras · Aguacate FULL ($4) ----
export const AGUACATE_FULL_VAR = "QGR5AQTWVHNW347NOPAKX44U";
const AGW: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
/** Count of whole avocados asked for on their own; null when "aguacate" is only a topping ("con/sin/de aguacate"). */
export function aguacateSaid(text: string): number | null {
  const t = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/guacamole/.test(t)) return null;
  const m = t.match(/(?<![\p{L}])(un|una|uno|dos|tres|cuatro|cinco|\d+)\s+aguacates?(?![\p{L}])/u) || t.match(/(?<![\p{L}])()aguacates?\s+(?:enteros?|completos?|full)(?![\p{L}])/u);
  if (!m) return null;
  const pre = t.slice(Math.max(0, (m.index || 0) - 12), m.index || 0);
  if (/(?<![\p{L}])(con|sin|de|extra|mas)\s*$/u.test(pre)) return null;
  return m[1] ? (/\d/.test(m[1]) ? +m[1] : AGW[m[1]] || 1) : 1;
}
const aguaItem = (menu: any[]) => (menu || []).find((m: any) => m?.squareVariationId === AGUACATE_FULL_VAR || /^aguacate full$/i.test(String(m?.name || "")));
/** After-call: caller asked for a whole avocado on its own and nothing rang it → add Aguacate FULL. */
export function applyAguacateFull(cart: any[], turns: Turn[], menu: any[]): boolean {
  const it = aguaItem(menu); if (!it) return false;
  if (cart.some((l) => l?.itemId === it.id || /guacamole|aguacate/i.test(JSON.stringify(l?.modifiers || []) + String(l?.itemId)))) return false;
  let n: number | null = null;
  for (const t of turns) if (t.speaker === "caller") { const c = aguacateSaid(String(t.text || "")); if (c) n = c; }
  if (!n) return false;
  cart.push({ itemId: it.id, quantity: n, modifiers: [], readback: `${n} aguacate entero` });
  return true;
}
/** Live: same rule on the caller's turn; never answer "no tenemos aguacate". */
export function liveAguacateFull(r: any, input: any) {
  const menu: any[] = input?.resolverMenu || input?.menu || [];
  const it = aguaItem(menu); if (!it) return r;
  const n = aguacateSaid(String(input?.transcript || "")); if (!n) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  if (acts.some((a) => a?.type === "add_item" && a.itemId === it.id) || (input?.cart || []).some((l: any) => l?.itemId === it.id)) return r;
  const en = input?.language === "en";
  const refused = /no (tenemos|manejamos|hay)|not on (the|our) menu|don'?t have/i.test(String(r?.reply || ""));
  const reply = refused || !String(r?.reply || "").trim()
    ? (en ? `${n > 1 ? `${n} whole avocados` : "One whole avocado"}, $${((it.priceCents || 400) * n / 100).toFixed(2)}. Anything else?` : `${n > 1 ? `${n} aguacates enteros` : "Un aguacate entero"}, $${((it.priceCents || 400) * n / 100).toFixed(2)}. ¿Algo más?`)
    : r.reply;
  return { ...r, reply, actions: [...acts.filter((a) => !(refused && a?.type === "add_item" && /guacamole/i.test(JSON.stringify(a)))), { type: "add_item", itemId: it.id, quantity: n, modifiers: [] }] };
}
/** Resolver rescue: "un aguacate" came back unknown_menu_item → ring Aguacate FULL instead of "no tenemos aguacate". */
export function aguacateResolve(text: string, menu: any[], language?: string): any | null {
  const it = aguaItem(menu); const n = aguacateSaid(text); if (!it || !n) return null;
  const en = language !== "es"; const $ = `$${((it.priceCents || 400) * n / 100).toFixed(2)}`;
  return { ok: true, actions: [{ type: "add_item", itemId: it.id, quantity: n, modifiers: [] }],
    message: en ? `${n > 1 ? `${n} whole avocados` : "One whole avocado"}, ${$}. Anything else?` : `${n > 1 ? `${n} aguacates enteros` : "Un aguacate entero"}, ${$}. ¿Algo más?` };
}

// ---- coco-quesa1: "dos de <meat>" after a quesadilla ask goes to quesadillas, never the menudo ----
const SOUP = /(?<![\p{L}])(menudos?|pozoles?|caldos?|sopas?)(?![\p{L}])/iu;
const QUESA_CTX = /(?<![\p{L}])(quesadillas?|ques)(?![\p{L}])/iu;
const QN = "(\\d+|una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)";
/** Pending dish is a soup but the latest ask/talk is about quesadillas → the quesadilla phrase to expand meats onto. */
export function quesaContextDish(pending: string | null | undefined, staff: string[], caller: string[]): string | null {
  if (!pending || !SOUP.test(pending)) return null;
  const ctx = [...staff, ...caller].join(" . ");
  if (!QUESA_CTX.test(ctx)) return null;
  const n = (b22low(ctx).match(new RegExp(`${QN}\\s+(?:quesadillas?|ques)\\b`, "iu")) || [])[1] || "";
  const tort = /\bcomal\b/iu.test(ctx) ? " de comal" : /\b(harina|flour)\b/iu.test(ctx) ? " de harina" : "";
  return `${n ? n + " " : ""}quesadillas${tort}`.trim();
}
/** "dos de bistec con chorizo" → [{qty:2, meats:[Bistec, Chorizo]}]; stutters ("dos de, dos de buche, las otras dos de buche") count once. */
export function quesaMeatGroups(text: string): Array<{ qty: number; meats: string[] }> {
  const t = b22low(text).replace(/[.,;!?¿¡]/g, " ");
  const out: Array<{ qty: number; meats: string[] }> = [];
  const re = new RegExp(`(?:^|\\s)${QN}\\s+de\\s+([a-z ]+?)(?=\\s+(?:y\\s+)?(?:las?\\s+otras?\\s+)?${QN}\\s+de\\s|$)`, "giu");
  for (const m of t.matchAll(re)) {
    const meats = Array.from(new Set(b22Meats(m[2]))); if (!meats.length) continue;
    const qty = numOf(m[1]); const key = meats.join("+"); const prev = out.find((g) => g.meats.join("+") === key);
    if (prev) prev.qty = Math.max(prev.qty, qty); else out.push({ qty, meats });
  }
  return out;
}
/** After-call: quesadilla ask + "N de <meat>[ con <meat>]" → quesadilla lines with every meat; soup count back to what the caller said. */
export function applyQuesaAfterSoup(cart: any[], turns: Turn[]): boolean {
  const i0 = turns.findIndex((t) => QUESA_CTX.test(String(t.text || "")));
  if (i0 < 0 || !turns.slice(0, i0).some((t) => t.speaker === "caller" && SOUP.test(String(t.text || "")))) return false;
  const groups: Array<{ qty: number; meats: string[] }> = [];
  for (const t of turns.slice(i0)) { if (t.speaker !== "caller") continue; const tx = String(t.text || "");
    if (SOUP.test(tx) || /\b(taco|torta|burrito|gordita|sope|tostada)s?\b/iu.test(tx)) break;
    for (const g of quesaMeatGroups(tx)) { const p = groups.find((x) => x.meats.join("+") === g.meats.join("+")); if (p) p.qty = Math.max(p.qty, g.qty); else groups.push(g); } }
  if (!groups.length) return false;
  const said = (b22low(turns.slice(i0).map((t) => t.text).join(" ")).match(new RegExp(`${QN}\\s+(?:quesadillas?|ques)\\b`, "iu")) || [])[1];
  const total = groups.reduce((a, g) => a + g.qty, 0); if (said && total > numOf(said)) return false;
  const have = cart.filter((l) => l.itemId === QUES_ID);
  const same = groups.every((g) => have.some((l) => l.quantity === g.qty && g.meats.every((m) => (l.modifiers || []).some((x: any) => x.option === m)) && (l.modifiers || []).filter(isMeatMod).length === g.meats.length)) && have.length === groups.length;
  let ch = false;
  if (!same) {
    const ctx = b22low(turns.slice(i0).map((t) => t.text).join(" "));
    const tort = have.flatMap((l) => l.modifiers || []).find((m: any) => /Tortilla/i.test(String(m.step))) ||
      (/\bcomal\b/.test(ctx) ? { step: "(A) Q Tortilla Options", option: "(QCO) Quesadilla Comal / Homemade (+$1.00)" } : { step: "(A) Q Tortilla Options", option: "(QHR) Quesadilla Harina / Flour (+$0.75)" });
    for (let k = cart.length - 1; k >= 0; k--) if (cart[k].itemId === QUES_ID) cart.splice(k, 1);
    for (const g of groups) cart.push({ itemId: QUES_ID, quantity: g.qty, modifiers: [...g.meats.map((m) => ({ step: "(B) Q Carnes / Meats", option: m })), { step: tort.step, option: tort.option }], readback: `${g.qty} quesadilla ${g.meats.map((m) => m.split(" / ")[0].toLowerCase()).join(" con ")}` });
    ch = true;
  }
  // soup count: caller never gave a number for it → 1
  const callerSoup = turns.filter((t) => t.speaker === "caller" && SOUP.test(String(t.text || ""))).map((t) => b22low(t.text)).join(" ");
  if (!new RegExp(`${QN}\\s+(?:\\w+\\s+)?menudos?`, "iu").test(callerSoup)) {
    const men = cart.filter(isMenudo); if (men.length === 1 && men[0].quantity !== 1) { men[0].quantity = 1; ch = true; }
  }
  return ch;
}
/** Live: "dos de bistec con chorizo" right after a quesadilla ask must not land on (or bump) the menudo. */
export function liveQuesaAfterSoup(r: any, input: any) {
  const said = String(input?.transcript || ""); if (SOUP.test(said)) return r;
  const groups = quesaMeatGroups(said); if (!groups.length) return r;
  const hist: any[] = (input?.history || []).slice(-8); const ctx = hist.map((h) => String(h?.text || "")).join(" . ");
  if (!QUESA_CTX.test(ctx + " " + said)) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  const soupAct = (a: any) => /menudo|pozole|caldo/i.test(String(a?.itemId || "")) && /add_item|update|set_quantity|modify|change/i.test(String(a?.type || ""));
  const hasQ = acts.some((a) => a?.type === "add_item" && a.itemId === QUES_ID);
  if (!acts.some(soupAct) && hasQ) {
    // quesadilla added but one meat lost ("bistec con chorizo" → bistec only)
    return { ...r, actions: acts.map((a) => { if (a?.type !== "add_item" || a.itemId !== QUES_ID) return a;
      const g = groups.find((x) => x.meats.length > 1 && x.meats.some((m) => (a.modifiers || []).some((y: any) => y.option === m))); if (!g) return a;
      const have = new Set((a.modifiers || []).map((y: any) => y.option));
      return { ...a, modifiers: [...(a.modifiers || []), ...g.meats.filter((m) => !have.has(m)).map((m) => ({ step: "(B) Q Carnes / Meats", option: m }))] }; }) };
  }
  if (!acts.some(soupAct)) return r;
  const tort = /\bcomal\b/iu.test(ctx + " " + said) ? { step: "(A) Q Tortilla Options", option: "(QCO) Quesadilla Comal / Homemade (+$1.00)" } : /\b(harina|flour)\b/iu.test(ctx + " " + said) ? { step: "(A) Q Tortilla Options", option: "(QHR) Quesadilla Harina / Flour (+$0.75)" } : null;
  const adds = groups.map((g) => ({ type: "add_item", itemId: QUES_ID, quantity: g.qty, modifiers: [...g.meats.map((m) => ({ step: "(B) Q Carnes / Meats", option: m })), ...(tort ? [tort] : [])] }));
  const es = input?.language !== "en";
  const desc = groups.map((g) => `${g.qty} ${es ? "de" : ""} ${g.meats.map((m) => m.split(" / ")[es ? 0 : 1].toLowerCase()).join(es ? " con " : " and ")}`.replace(/\s+/g, " ")).join(es ? " y " : " and ");
  return { ...r, actions: [...acts.filter((a) => !soupAct(a) && !(a?.type === "add_item" && a.itemId === QUES_ID)), ...adds], reply: es ? `Quesadillas: ${desc}. ¿Algo más?` : `Quesadillas: ${desc}. Anything else?` };
}

// ---- victor-caldo1: menudo "de puro caldo" / "sin carne" → Square Menudo · SOLO Caldo Menudo ($10) ----
export const MENUDO_SOLO_CALDO_VAR = "PYTW56MHJJGL6JKTZGSXGVWQ";
export const SOLO_CALDO = /(?<![\p{L}])(?:(?:puro|solo|s[oó]lo|solamente|nom[aá]s|nada\s+m[aá]s)\s+(?:el\s+|de\s+)?caldo|caldo\s+(?:solo|s[oó]lo|solamente|nada\s+m[aá]s)|sin\s+(?:la\s+|el\s+)?(?:carne|panza|librillo)|broth\s+only|just\s+(?:the\s+)?broth|no\s+meat)(?![\p{L}])/iu;
const caldoItem = (menu: any[]) => (menu || []).find((m: any) => m?.squareVariationId === MENUDO_SOLO_CALDO_VAR || /^menudo solo caldo$/i.test(String(m?.name || "")));
const MENU_WORD = /(?<![\p{L}])menudos?(?![\p{L}])/iu;
/** Caldo-only menudo said in a menudo context (this turn or the last few). */
export function soloCaldoSaid(text: string, recent: string[] = []): boolean {
  if (!SOLO_CALDO.test(String(text || ""))) return false;
  if (/caldo\s+de\s+(res|pollo|camar)/iu.test(text)) return false;
  if (/(?<![\p{L}])(quesadillas?|tacos?|burritos?|tortas?|gorditas?|sopes?|tostadas?|nachos?|flautas?|enchiladas?)(?![\p{L}])/iu.test(text) && !MENU_WORD.test(text)) return false;
  return MENU_WORD.test(text) || recent.slice(-6).some((x) => MENU_WORD.test(String(x || "")) && !/caldo\s+de\s+(res|pollo|camar)/iu.test(String(x || "")));
}
/** After-call: regular/con-pata menudo lines become Menudo SOLO Caldo at the same quantity. */
export function applyMenudoSoloCaldo(cart: any[], turns: Turn[], menu: any[]): boolean {
  const it = caldoItem(menu); const id = it?.id; if (!id) return false;
  const texts = turns.map((t) => String(t.text || ""));
  const hit = turns.some((t, i) => t.speaker === "caller" && soloCaldoSaid(texts[i], texts.slice(Math.max(0, i - 6), i)));
  if (!hit) return false;
  let ch = false;
  for (const l of cart) if (isMenudo(l)) { l.itemId = id; l.modifiers = []; l.readback = `${l.quantity || 1} menudo solo caldo`; ch = true; }
  return ch;
}
/** Live: never ring a full menudo when the caller asked for broth only. */
export function liveMenudoSoloCaldo(r: any, input: any) {
  const it = caldoItem(input?.resolverMenu || input?.menu || []); if (!it) return r;
  const hist: any[] = input?.history || []; const recent = hist.slice(-6).map((h) => String(h?.text || ""));
  if (!soloCaldoSaid(String(input?.transcript || ""), recent)) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  const es = input?.language !== "en";
  const say = (n: number) => es ? `${n > 1 ? `${n} menudos` : "Un menudo"} solo caldo, $${((it.priceCents || 1000) * n / 100).toFixed(2)}. ¿Algo más?` : `${n > 1 ? `${n} menudos` : "One menudo"}, broth only, $${((it.priceCents || 1000) * n / 100).toFixed(2)}. Anything else?`;
  if (acts.some((a) => a?.type === "add_item" && isMenudo(a))) {
    const n = acts.filter((a) => a?.type === "add_item" && isMenudo(a)).reduce((s, a) => s + (Number(a.quantity) || 1), 0);
    return { ...r, reply: say(n), actions: acts.map((a) => a?.type === "add_item" && isMenudo(a) ? { type: "add_item", itemId: it.id, quantity: a.quantity || 1, modifiers: [] } : a) };
  }
  if (acts.some((a) => a?.itemId === it.id)) return r;
  const lines = (input?.cart || []).filter(isMenudo);
  if (lines.length) {
    const n = lines.reduce((s: number, l: any) => s + (Number(l.quantity) || 1), 0);
    return { ...r, reply: say(n), actions: [...acts.filter((a) => !isMenudo(a)), ...lines.map((l: any) => ({ type: "remove_item", itemId: l.itemId, quantity: l.quantity || 1 })), { type: "add_item", itemId: it.id, quantity: n, modifiers: [] }] };
  }
  // "dos de puro caldo" with no line yet → add it
  const q = (b22low(input?.transcript).match(/(?<![a-z])(\d+|una?|uno|dos|tres|cuatro|cinco)\s+(?:menudos?\s+)?(?:de\s+)?(?:puro|solo|solamente)/) || [])[1];
  if (q) return { ...r, reply: say(numOf(q)), actions: [...acts, { type: "add_item", itemId: it.id, quantity: numOf(q), modifiers: [] }] };
  return r;
}
/** Resolver hook: "menudo de puro caldo" → Menudo SOLO Caldo (same qty), whatever the resolver picked or asked
 * (it read "puro" as dorado → Tacos Dorados, or asked con/sin pata). */
export function soloCaldoResolve(result: any, text: string, menu: any[], qty?: number, language?: string): boolean {
  const it = caldoItem(menu); if (!it || !result || !soloCaldoSaid(text) || !MENU_WORD.test(text)) return false;
  const acts: any[] = Array.isArray(result.actions) ? result.actions : [];
  if (result.ok && acts.length && acts.every((a) => a?.itemId === it.id)) return false;
  const said = (b22low(text).match(/(?<![a-z])(\d+|una?|uno|dos|tres|cuatro|cinco|seis)\s+(?:menudos?|de\s+puro|de\s+solo)/) || [])[1];
  const n = (said && numOf(said)) || (Number(qty) > 0 ? Number(qty) : 0) || acts.filter((a) => isMenudo(a)).reduce((x, a) => x + (Number(a.quantity) || 1), 0) || 1;
  const es = language === "es";
  for (const k of Object.keys(result)) delete result[k];
  Object.assign(result, { ok: true, actions: [{ type: "add_item", itemId: it.id, quantity: n, modifiers: [] }],
    message: es ? `${n > 1 ? `${n} menudos` : "Un menudo"} solo caldo, $${((it.priceCents || 1000) * n / 100).toFixed(2)}. ¿Algo más?` : `${n > 1 ? `${n} menudos` : "One menudo"}, broth only, $${((it.priceCents || 1000) * n / 100).toFixed(2)}. Anything else?` });
  return true;
}

// ---- michael1: restated count replaces, staff-confirmed menudo is added ----
const ld = (l: any) => `${l.itemId}|${(l.modifiers || []).filter((m: any) => !m?.isDefault && !/Salsa Preferencia/i.test(String(m?.step))).map((m: any) => m.option).sort().join("+")}`;
const RQ_DISH: Array<[RegExp, (id: string) => boolean]> = [[/quesadillas?/, (id) => id === QUES_ID], [/tacos?/, (id) => /^sq-taco-/.test(id)], [/tortas?/, (id) => /^sq-torta-/.test(id)], [/burritos?/, (id) => /^sq-burrito-/.test(id)], [/gorditas?/, (id) => /gordita/.test(id)]];
/** Count said for "<n> <dish> de <meat>" in a text (last mention wins). */
function statedCount(text: string, dish: RegExp, meat: string): number {
  const t = b22low(text); let n = 0;
  const re = new RegExp(`(?<![a-z])(\\d+|una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho)\\s+(?:${dish.source})\\s+(?:de\\s+)?([a-z ]{3,30}?)(?=[,.;?!]|\\s+(?:y|de comal|del comal|de harina|algo)\\b|$)`, "giu");
  for (const m of t.matchAll(re)) if (b22Meats(m[2]).includes(meat)) n = numOf(m[1]);
  return n;
}
/** After-call: identical lines (same item + options) are one order said twice ("una quesadilla de bistec" … "son dos quesadillas de bistec").
 * Merge them; qty = staff final readback count, else the caller's last restated count. */
export function applyRestatedQty(cart: any[], turns: Turn[]): boolean {
  let ch = false;
  const staffAll = turns.filter((t) => t.speaker === "staff").map((t) => String(t.text || ""));
  const readback = [...staffAll].reverse().find((x) => /(te|le)\s+tengo|entonces|ser[ií]an?|tu\s+orden/iu.test(x)) || "";
  const callerAll = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || "")).join(" . ");
  const keys = Array.from(new Set(cart.map(ld)));
  for (const k of keys) {
    const ls = cart.filter((l) => ld(l) === k); if (ls.length < 2) continue;
    if (new Set(ls.map((l) => l.person || "")).size > 1) continue; // rodolfo2: separate plates/orders never merge
    const dish = RQ_DISH.find(([, f]) => f(ls[0].itemId)); if (!dish) continue;
    // rodolfo2: "dos gorditas … ¿me puede poner otra orden más? … tres gorditas de bistec" — another order ADDS (2 + 3)
    if (/\b(?:otr[ao]s?\s+(?:orden|pedido|plato)|another\s+(?:order|plate)|por\s+separado|aparte)\b/iu.test(callerAll)
      && turns.filter((t) => t.speaker === "caller" && new RegExp(String.raw`\b(?:\d+|una?|dos|tres|cuatro|cinco|seis|siete|ocho)\s+(?:${dish[0].source})\b`, "iu").test(b22low(String(t.text || "")))).length >= 2) continue;
    const meats = (ls[0].modifiers || []).filter(isMeatMod).map((m: any) => m.option); if (meats.length !== 1) continue;
    const optionKey = (l: any) => (l.modifiers || []).map((m: any) => String(m.option)).sort().join("|");
    if (ls.some((l: any) => l.intentKept) && new Set(ls.map(optionKey)).size > 1) continue;
    const n = statedCount(readback, dish[0], meats[0]) || statedCount(callerAll, dish[0], meats[0]);
    const sum = ls.reduce((a, l) => a + (Number(l.quantity) || 1), 0);
    if (!n || n >= sum) continue;
    const keep = ls.reduce((a, l) => ((l.modifiers || []).length > (a.modifiers || []).length ? l : a), ls[0]);
    for (let i = cart.length - 1; i >= 0; i--) if (ld(cart[i]) === k && cart[i] !== keep) cart.splice(i, 1);
    keep.quantity = n; ch = true;
  }
  return ch;
}
/** After-call: staff said they're putting in a menudo ("un menudo te pongo") and read it back, but the line is missing → add it. */
export function applyStaffMenudo(cart: any[], turns: Turn[]): boolean {
  if (cart.some(isMenudo)) return false;
  const staff = turns.filter((t) => t.speaker === "staff").map((t) => b22low(t.text));
  const readback = [...staff].reverse().find((x) => /(te|le)\s+tengo|entonces|serian?|tu\s+orden/.test(x)) || "";
  const m = readback.match(/(?<![a-z])(\d+|un|una|uno|dos|tres|cuatro)\s+menudos?(?![a-z])/);
  if (!m) return false;
  if (!staff.some((x) => x !== readback && /menudo/.test(x)) && !turns.some((t) => t.speaker === "caller" && /menudo/i.test(String(t.text || "")))) return false;
  const pata = /menudos?\s+con\s+pata/.test(readback) && !/sin\s+pata/.test(readback);
  cart.push(menLine(pata, numOf(m[1]) || 1)); return true;
}

// ---- jose-qb1 (CA76b31bb): staff "¿normales o quesibirrias, mojadas en consomé?" → caller "quesibirrias no, normales" ----
const QB_WORD = /\b(?:quesi|quesa|queso\s*)[bv](?:i|u|ui)r+i?as?\b/;
const isQB = (l: any) => /queso-birrias/i.test(String(l?.itemId || "")) || /queso birrias/i.test(String(l?.name || ""));
/** Caller turned down quesabirrias (dipped in consomé): "que si birrias no, normales" / "no, quesabirrias no" / "normales". */
export function declinedQuesabirria(text: string): boolean {
  const t = b22low(String(text || "")).replace(/\bque\s*si\s*[bv]irrias?\b/g, "quesibirrias");
  if (!QB_WORD.test(t)) return /^(?:no[, ]+)*(?:las\s+)?normal(?:es)?\b/.test(t.trim());
  return /\b(?:no|nel|sin)\b/.test(t) || /\bnormal(?:es)?\b/.test(t);
}
const qbAsked = (s: string) => /quesi[bv]irria|quesa[bv]irria|queso\s*[bv]irria|que\s*si\s*[bv]irria|consom/i.test(b22low(s));
/** Caller explicitly ordered quesabirrias (a QB word, not negated) somewhere in the call. */
function qbOrdered(turns: Turn[]): boolean {
  return turns.some((t) => t.speaker === "caller" && QB_WORD.test(b22low(String(t.text || "")).replace(/\bque\s*si\s*[bv]irrias?\b/g, "quesibirrias")) && !declinedQuesabirria(t.text));
}
/** After-call: staff offered quesabirrias, caller declined, never ordered them → no Queso Birrias line. Plain quesadillas stay. */
export function applyQBDecline(cart: any[], turns: Turn[]): boolean {
  const i = turns.findIndex((t, k) => t.speaker === "caller" && declinedQuesabirria(t.text) && (QB_WORD.test(b22low(t.text)) || /que\s*si\s*[bv]irria/i.test(b22low(t.text)) || turns.slice(Math.max(0, k - 3), k).some((p) => p.speaker === "staff" && qbAsked(p.text))));
  if (i < 0 || qbOrdered(turns)) return false;
  const n = cart.length; for (let k = cart.length - 1; k >= 0; k--) if (isQB(cart[k])) cart.splice(k, 1);
  return cart.length !== n;
}
/** Live: on the decline, never add Queso Birrias and never ask its options (that loop is what Elvi did). */
export function liveQBDecline(r: any, input: any) {
  const said = String(input?.transcript || ""); if (!declinedQuesabirria(said)) return r;
  const recent = (input?.history || []).slice(-6).map((h: any) => String(h?.text || ""));
  if (!QB_WORD.test(b22low(said).replace(/\bque\s*si\s*[bv]irrias?\b/g, "quesibirrias")) && !recent.some(qbAsked)) return r;
  const menu: any[] = input?.resolverMenu || input?.menu || [];
  const qbIds = new Set(menu.filter(isQB).map((i) => i.id));
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  const keep = acts.filter((a) => !(a?.type === "add_item" && (qbIds.has(a.itemId) || /queso-birrias/i.test(String(a.itemId || "")))));
  const askQB = /queso birria/i.test(String(r?.reply || ""));
  if (keep.length === acts.length && !askQB) return r;
  const es = input?.language !== "en" || /\b(normales|no)\b/i.test(said);
  return { ...r, actions: keep, reply: askQB || keep.length !== acts.length ? (es ? "Muy bien, normales. ¿Algo más?" : "Okay, regular ones. Anything else?") : r.reply };
}

// ---- aaron-qd1 (CA62bea13): "three fried steak quesadillas" … "deluxe" = 3 QD (Quesadilla Dorada) bistec DELUXE;
// "one flour steak quesadilla deluxe" = quesadilla harina bistec + DELUXE. fried / frita / dorada all mean the QD.
const FQ_FRIED = "fried|deep\\s*fried|dorad[ao]s?|frit[ao]s?|golden";
const FRIED_QUES = new RegExp(`(?<![\\p{L}\\d])(${NUMW})\\s+(?:${FQ_FRIED})\\s+(?:([\\p{L} ]{3,20}?)\\s+)?quesadillas?|(?<![\\p{L}\\d])(${NUMW})\\s+quesadillas?\\s+(?:${FQ_FRIED})(?:\\s+(?:de|of)\\s+([\\p{L} ]{3,20}))?`, "giu");
const FQ_DLX = "sq-qd-quesadilla-dorada-qd-deluxe-preparada-ZZAV3L", FQ_REG = "sq-qd-quesadilla-dorada-qd-regular-dorada-T5STUH";
const FQ_DELUXE = { step: "(E) DELUXE Options", option: "DELUXE (Lechuga/Lettuce,Pico,Crema/Sour Cream) (+$0.75)" };
const fqN = (w: string) => numOf(w) || ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 } as any)[String(w).toLowerCase()] || 0;
/** Live/every path: "fried steak quesadillas" → "quesadillas doradas steak" so the resolver finds the QD instead of "not on our menu". */
export function normalizeFriedQuesadilla(t: string): string {
  t = String(t || "").replace(/\bquesadillas?\s+de\s+masa\b/giu, (m) => m.replace(/masa/i, "comal")); // sophie1
  return t.replace(new RegExp(`\\b(?:${FQ_FRIED})\\s+((?:[\\p{L}]+\\s+){0,2}?)quesadillas?\\b`, "giu"), (_m, meat) => `quesadilla dorada ${meat || ""}`.replace(/\s+$/, ""));
}
export function applyFriedQuesadilla(cart: any[], turns: Turn[]): boolean {
  const ct = turns.map((t, i) => ({ ...t, i }));
  let ch = false;
  for (const t of ct) {
    if (t.speaker !== "caller") continue;
    for (const m of String(t.text || "").matchAll(FRIED_QUES)) {
      const n = fqN(m[1] || m[3]); if (!n || n > 20) continue;
      // window: this turn's tail + following turns until the next quesadilla is ordered
      const tail = String(t.text).slice((m.index || 0) + m[0].length); const win = [m[0], tail];
      for (const u of ct.slice(t.i + 1, t.i + 5)) { const s = String(u.text || ""); const cut = s.search(/\b(?:and\s+then|y\s+luego|let\s+me\s+get|me\s+(?:das|pones))\b|(?:^|\s)(?:una?|one|\d)\s+(?:\p{L}+\s+){0,2}quesadilla/iu); win.push(cut >= 0 ? s.slice(0, cut) : s); if (cut >= 0) break; }
      const w = win.join(" ");
      const meats = b22Meats(b22low([m[2] || m[4] || "", w].join(" "))); if (!meats.length) continue;
      const deluxe = /\b(?:deluxe|delux|supreme|suprema|preparad[ao]s?)\b/i.test(w) && !/\bregular\b/i.test(w);
      const have = cart.filter((l) => l.itemId === FQ_DLX || l.itemId === FQ_REG).reduce((a, l) => a + (Number(l.quantity) || 1), 0);
      if (have >= n) continue;
      cart.push({ itemId: deluxe ? FQ_DLX : FQ_REG, quantity: n - have, modifiers: [{ step: "(QD) Style", option: deluxe ? "(QD) DELUXE Preparada" : "(QD) REGULAR Dorada" }, { step: "(B) Q Carnes / Meats", option: meats[0] }], readback: `${n - have} quesadilla dorada ${deluxe ? "deluxe" : "regular"}` });
      ch = true;
    }
  }
  // "<tortilla> <meat> quesadilla deluxe" → that quesadilla line gets DELUXE
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    for (const m of String(t.text || "").matchAll(/\b(flour|harina|comal|corn|homemade|taquera|street)\s+(?:[\p{L}]+\s+){0,2}quesadillas?\s+(?:deluxe|delux|supreme)\b|\bdeluxe\s+(flour|harina|comal|corn|taquera)\s+(?:[\p{L}]+\s+){0,2}quesadillas?\b/giu)) {
      const tor = (m[1] || m[2]).toLowerCase(); const code = /flour|harina/.test(tor) ? "QHR" : /taquera|street/.test(tor) ? "QST" : "QCO";
      for (const l of cart) if (l.itemId === QUES_ID && (l.modifiers || []).some((x: any) => String(x.option).includes(`(${code})`)) && !(l.modifiers || []).some((x: any) => /DELUXE/i.test(String(x.option)))) { l.modifiers = [...(l.modifiers || []), FQ_DELUXE]; ch = true; }
    }
  }
  return ch;
}

// yosi (CAa3f533fe): "quesadillas fritas" / staff "fritas doradas" / "preparadas deluxe" is QD deluxe,
// one line per "N de <meat>". It is not the Tacos Dorados platter (that needs "taco(s) dorado(s)" / flautas)
// and not a street quesadilla. "Sin salsa" notes the lines already ordered, not a meat named after it.
const FQ_TICKET_DLX = "sq-qd-quesadilla-dorada-qd-deluxe-preparada-ZZAV3L";
const FQ_TICKET_REG = "sq-qd-quesadilla-dorada-qd-regular-dorada-T5STUH";
const FQ_TICKET_Q = "sq-quesadilla-HLT6CR";
const FQ_PLATTER = /\btacos?\s+dorados?\b|\bflautas?\b|\bdorados?\s+tacos?\b|\b[a-z]+\s+dorado\s+tacos?\b/iu;
const FQ_MARK = /\b(?:fritas?|doradas?|en\s+aceite|de\s+aceite)\b/iu;
const FQ_OTHER = /\b(?:tacos?|tortas?|gorditas?|burritos?|sopes?|huaraches?|tostadas?|menudos?|enchiladas?|tamales?)\b/iu;
const FQ_OPT: Array<[string, string]> = [
  ["bistec", "Bistec / Steak"], ["asada", "Bistec / Steak"], ["steak", "Bistec / Steak"],
  ["picadillo", "Picadillo / Ground Beef with Potatoes"], ["chorizo", "Chorizo / Mexican Sausage"],
  ["pollo", "Pollo / Chicken"], ["chicken", "Pollo / Chicken"], ["carnitas", "Carnitas / Pulled Pork"],
  ["cabeza", "Cabeza / Beef Head"], ["buche", "Buche / Pork Stomach"], ["lengua", "Lengua / Beef Tongue"],
  ["tripa", "Tripa / Beef Tripe"], ["prensado", "Prensado / Spicy Pork"], ["duro", "Duro / Pork Rinds"],
  ["pastor", "Alpastor / Roasted Pork"], ["alpastor", "Alpastor / Roasted Pork"], ["costilla", "Costilla / Beef Rib"],
  ["deshebrada", "Deshebrada / Shredded Beef with Potatoes"], ["nopales", "Nopales con Papas / Cacti with Potatoes"],
];
const fqOpt = (key: string) => FQ_OPT.find(([k]) => k === key)?.[1] || "";
const FQ_MEAT_RE = FQ_OPT.map(([k]) => k).join("|");
type FqWant = { key: string; meat: string; qty: number; sinSalsa: boolean };
/** "Alpastor" and "pastor" are the same meat. meatIn only sees "pastor" / "al pastor". */
const fqKey = (s: string) => {
  const k = meatIn(plain(s).replace(/\balpastor\b/g, "pastor"));
  return k === "alpastor" ? "pastor" : k;
};
function fqCounts(text: string): Array<{ key: string; qty: number }> {
  const p = plain(text);
  const out: Array<{ key: string; qty: number }> = [];
  const re = new RegExp(`\\b(${NUMW})\\s+(?:orden(?:es)?\\s+de\\s+)?(?:quesadillas?\\s+(?:doradas?|fritas?)\\s+)?de\\s+(${FQ_MEAT_RE})\\b`, "g");
  for (const m of p.matchAll(re)) {
    const qty = numOf(m[1]); const key = fqKey(m[2]);
    if (qty >= 1 && qty <= 20 && key && fqOpt(key)) out.push({ key, qty });
  }
  return out;
}
function fqYes(text: string): boolean {
  const q = plain(text);
  return /^(?:si|yes|yeah|claro|ok|okay|todas|todos|ambas|ambos|las dos|los dos)\b/.test(q) && !/\b(?:no|normal|regular)\b/.test(q);
}
/** Bare "Para la." is the cut-off of "preparada" (ca537a80). */
const fqParaLa = (text: string) => /^\W*para\s+la\W*$/iu.test(String(text || ""));
/** Fried-quesadilla meat lines from the call, or null when this isn't that order (a multi-group "N en aceite" recap stays with qdGroups). */
export function friedQuesadillaWants(turns: Turn[]): { deluxe: boolean; lines: FqWant[] } | null {
  if (!Array.isArray(turns) || qdGroups(turns).length) return null;
  const by = new Map<string, FqWant>();
  let fried = false;
  const refused = (i: number) => {
    const staff = turns.slice(i + 1, i + 5).find((t) => t.speaker === "staff");
    return !!staff && /^\W*no\b/iu.test(staff.text) && !/\b(?:si|tenemos|tengo)\b/.test(plain(staff.text));
  };
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.speaker === "caller" && /\bquesadillas?\b/iu.test(t.text) && FQ_MARK.test(t.text) && !refused(i)) fried = true;
    if (!fried && t.speaker === "staff" && /\bquesadillas?\b/iu.test(t.text) && FQ_MARK.test(t.text)) {
      const nx = turns.slice(i + 1).find((x) => x.speaker === "caller");
      if (nx && fqYes(nx.text)) fried = true;
    }
    if (!fried || t.speaker !== "caller") continue;
    if (isAvailabilityAsk(t.text)) continue;
    if (FQ_PLATTER.test(t.text) && !/\bquesadillas?\b/iu.test(t.text)) { fried = false; continue; }
    if (FQ_OTHER.test(t.text) && !/\bquesadillas?\b|\bfritas?\b|\bdoradas?\b|\baceite\b/iu.test(t.text)) { fried = false; continue; }
    const note = /\bsin\s+salsa\b|\bno\s+salsa\b|\bwithout\s+salsa\b|\bno\s+sauce\b/iu.test(t.text);
    const parts = note ? t.text.split(/\bsin\s+salsa\b|\bno\s+salsa\b|\bwithout\s+salsa\b|\bno\s+sauce\b/iu) : [t.text];
    const before = fqCounts(parts[0] || "");
    const after = note ? fqCounts(parts.slice(1).join(" ")) : [];
    if (note) for (const w of by.values()) w.sinSalsa = true;
    for (const c of before) by.set(c.key, { key: c.key, meat: fqOpt(c.key), qty: c.qty, sinSalsa: note || !!by.get(c.key)?.sinSalsa });
    for (const c of after) {
      const prev = by.get(c.key);
      if (prev) by.set(c.key, { ...prev, qty: c.qty });
      else by.set(c.key, { key: c.key, meat: fqOpt(c.key), qty: c.qty, sinSalsa: false });
    }
  }
  const lines = [...by.values()];
  if (!lines.length) return null;
  let deluxe = false;
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.speaker === "caller" && /\bcon\s+todo\b|\bwith\s+everything\b/iu.test(t.text) && !/\b(?:normal|regular|sencill)/iu.test(t.text)) deluxe = true;
    if (t.speaker === "caller" && fqParaLa(t.text)) deluxe = true;
    if (t.speaker === "caller" && /\b(?:preparad[oa]s?|deluxe)\b/iu.test(t.text) && !/\b(?:normal|regular|sencill)/iu.test(t.text)) deluxe = true;
    if (t.speaker === "caller" && /\b(?:normal(?:es)?|regular(?:es)?|sencill[ao]s?)\b/iu.test(t.text) && !/\b(?:preparad|deluxe)\b/iu.test(t.text)) deluxe = false;
    // A stated "las dos preparadas." is the choice. "¿preparada o regular?" is still open.
    if (t.speaker === "staff" && !/\?/.test(t.text) && /\b(?:preparad[oa]s?|deluxe)\b/iu.test(t.text) && !/\bo\s+(?:normal|regular)\b/iu.test(t.text)) deluxe = true;
    if (t.speaker !== "staff" || !/\b(?:preparad[oa]s?|deluxe)\b/iu.test(t.text) || !/\?/.test(t.text)) continue;
    const nx = turns.slice(i + 1).find((x) => x.speaker === "caller");
    if (!nx) continue;
    if (fqYes(nx.text) || fqParaLa(nx.text)) deluxe = true;
    if (/\b(?:normal|regular|sencill)/iu.test(nx.text) && !/\b(?:preparad|deluxe)\b/iu.test(nx.text) && !fqParaLa(nx.text)) deluxe = false;
  }
  return { deluxe, lines };
}
/** Rebuild a fritas / fritas-doradas / preparadas order as QD lines. Spoken "taco dorado" stays the platter. */
export function applyFriedQuesadillaTicket(cart: any[], turns: Turn[]): boolean {
  const want = friedQuesadillaWants(turns);
  if (!want || !Array.isArray(cart)) return false;
  const platter = turns.some((t) => t.speaker === "caller" && FQ_PLATTER.test(t.text) && !isAvailabilityAsk(t.text));
  const askedShell = turns.some((t) => t.speaker === "caller" && /\bquesadillas?\b/iu.test(t.text) && /\b(?:comal|harina|taquer[oa]s?|street|masa)\b/iu.test(t.text) && !FQ_MARK.test(t.text));
  let ch = false;
  if (!platter) for (let i = cart.length - 1; i >= 0; i--) if (/^sq-tacos-dorados-/i.test(String(cart[i]?.itemId))) { cart.splice(i, 1); ch = true; }
  if (!askedShell) for (let i = cart.length - 1; i >= 0; i--) if (cart[i]?.itemId === FQ_TICKET_Q) { cart.splice(i, 1); ch = true; }
  const meatsOf = (l: any) => (l.modifiers || []).filter((m: any) => /carne|meat/i.test(String(m.step))).map((m: any) => fqKey(String(m.option))).filter(Boolean);
  const keyOf = (l: any) => meatsOf(l).length === 1 ? meatsOf(l)[0] : null;
  const lineIsDlx = (l: any) => l?.itemId === FQ_TICKET_DLX || (l?.modifiers || []).some((m: any) => /DELUXE Preparada/i.test(String(m.option)));
  const wantKeys = new Set(want.lines.map((w) => w.key));
  const keep = new Set<any>();
  for (const w of want.lines) {
    let line = cart.find((l) => !keep.has(l) && (l.itemId === FQ_TICKET_DLX || l.itemId === FQ_TICKET_REG) && keyOf(l) === w.key);
    // A line already rung deluxe stays deluxe. "Para la" / "las dos preparadas" is not a downgrade to regular.
    const useDlx = want.deluxe || lineIsDlx(line);
    const useId = useDlx ? FQ_TICKET_DLX : FQ_TICKET_REG;
    const useStyle = useDlx ? "(QD) DELUXE Preparada" : "(QD) REGULAR Dorada";
    if (!line) {
      line = { itemId: useId, quantity: w.qty, modifiers: [{ step: "(QD) Style", option: useStyle }, { step: "(B) Q Carnes / Meats", option: w.meat }], readback: `${w.qty} quesadilla dorada ${useDlx ? "deluxe" : "regular"}` };
      cart.push(line); ch = true;
    } else {
      if (line.itemId !== useId || line.quantity !== w.qty) { line.itemId = useId; line.quantity = w.qty; ch = true; }
      const mods = [{ step: "(QD) Style", option: useStyle }, { step: "(B) Q Carnes / Meats", option: w.meat }];
      if (JSON.stringify(line.modifiers) !== JSON.stringify(mods)) { line.modifiers = mods; ch = true; }
    }
    const notes = (line.elviNotes || []).filter((n: string) => n !== "sin salsa");
    if (w.sinSalsa) notes.push("sin salsa");
    if (JSON.stringify(notes) !== JSON.stringify(line.elviNotes || [])) {
      if (notes.length) line.elviNotes = notes; else delete line.elviNotes;
      ch = true;
    }
    keep.add(line);
  }
  for (let i = cart.length - 1; i >= 0; i--) {
    const l = cart[i];
    if (keep.has(l) || (l.itemId !== FQ_TICKET_DLX && l.itemId !== FQ_TICKET_REG)) continue;
    const ms = meatsOf(l);
    if (ms.length && ms.every((k: string) => wantKeys.has(k))) { cart.splice(i, 1); ch = true; }
  }
  return ch;
}

// ---- pancho-consome1 (CA35a4a93): "que sean dos consomé y una birria nomás" = 2 consomés TOTAL counting the one the birria
// includes → birria + 1 extra SOLO 16oz consomé. The last settled count replaces earlier ones.
const CONS_TOTAL = new RegExp(`(?<![\\p{L}\\d])(${NUMW})\\s+consom[eé]s?(?:\\s+y)?\\s+(${NUMW})\\s+birrias?\\b|(?<![\\p{L}\\d])(${NUMW})\\s+birrias?\\s+y\\s+(${NUMW})\\s+consom[eé]s?\\b`, "giu");
export function consomeTotalSaid(text: string): { consome: number; birria: number } | null {
  let r: any = null;
  for (const m of b22low(String(text || "")).matchAll(CONS_TOTAL)) r = m[1] ? { consome: fqN(m[1]), birria: fqN(m[2]) } : { consome: fqN(m[4]), birria: fqN(m[3]) };
  return r && r.consome && r.birria ? r : null;
}
const isSoloCons = (l: any) => l.itemId === BIRRIA_ID && (l.modifiers || []).some((m: any) => /SOLO/i.test(String(m.option)));
export function applyConsomeTotal(cart: any[], turns: Turn[]): boolean {
  const ct = turns.filter((t) => t.speaker === "caller").map((t) => String(t.text || ""));
  let said: any = null; for (let i = 0; i < ct.length; i++) said = consomeTotalSaid(ct[i] + (i + 1 < ct.length ? "" : "")) || consomeTotalSaid((ct[i - 1] || "") + " " + ct[i]) || said;
  if (!said) return false;
  const full = cart.filter((l) => l.itemId === BIRRIA_ID && !isSoloCons(l)).reduce((a, l) => a + (Number(l.quantity) || 1), 0);
  if (full !== said.birria) return false;
  const extra = Math.max(0, said.consome - said.birria);
  const solos = cart.filter(isSoloCons); const cur = solos.reduce((a, l) => a + (Number(l.quantity) || 1), 0);
  if (cur === extra) return false;
  for (let k = cart.length - 1; k >= 0; k--) if (isSoloCons(cart[k])) cart.splice(k, 1);
  if (extra) cart.push({ itemId: BIRRIA_ID, quantity: extra, modifiers: [CONSOME_SOLO], readback: extra > 1 ? `${extra} consomés` : "consomé" });
  return true;
}
/** Live: on the settled "N consomé y una birria", don't add more consomés; read back the real count. */
export function liveConsomeTotal(r: any, input: any) {
  const hist: any[] = input?.history || [];
  const lastC = [...hist].reverse().find((h) => h.role === "customer" || h.role === "user");
  const said = consomeTotalSaid(String(input?.transcript || "")) || consomeTotalSaid(`${lastC?.text || ""} ${input?.transcript || ""}`);
  if (!said || !consomeTotalSaid(String(input?.transcript || "")) && !/birria|consom/i.test(String(input?.transcript || ""))) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions : [];
  const keep = acts.filter((a) => !((a?.type === "add_item" || a?.type === "update_item") && /consom/i.test(JSON.stringify(a))));
  const extra = Math.max(0, said.consome - said.birria); const en = input?.language === "en";
  return { ...r, actions: keep, reply: en ? `${said.birria} birria with its consomé${extra ? ` plus ${extra} extra consomé` : ""}. Anything else?` : `${said.birria === 1 ? "Una" : said.birria} birria con su consomé${extra ? ` y ${extra === 1 ? "un" : extra} consomé${extra > 1 ? "s" : ""} extra` : ""}. ¿Algo más?` };
}

// sophie1 (CA65a540): burrito "de bistec con arroz y frijoles" = fillings, not a rice side; "crema sí, pero no quiero cilantro o cebolla";
// "queso … con medium salsa". Caller's own words in the burrito window decide (C) toppings + salsa preference.
const BF_C = "(C) Burrito Options";
const BF_TOP: Array<[RegExp, string]> = [[/\barroz\b|\brice\b/, "Arroz / Rice"], [/\bfrijol(?:es)?\b|\bbeans?\b/, "Frijoles Refritos / Refried Beans"], [/\bqueso\b|\bcheese\b/, "Queso Fresco / Cheese"], [/\bcrema\b|\bsour cream\b/, "Crema / Sour Cream"], [/\bcebolla\b|\bonions?\b/, "Cebolla / Onion"], [/\bcilantro\b/, "Cilantro"]];
const BF_SAL: Array<[RegExp, string]> = [[/\bmedium\b|\bverde\b/, "Medium Salsa Verde"], [/\bhot\b|\broja\b|\bpicante\b/, "Hot Salsa Roja"], [/\bmild\b|\basada\b/, "Mild Salsa Asada"]];
export function applyBurritoFillings(cart: any[], turns: Turn[]): boolean {
  const bi = cart.findIndex((l) => /^sq-burrito-/.test(String(l.itemId))); if (bi < 0 || cart.filter((l) => /^sq-burrito-/.test(String(l.itemId))).length !== 1) return false;
  const st = turns.findIndex((t) => t.speaker === "caller" && /\bburritos?\b/i.test(t.text)); if (st < 0) return false;
  const win: string[] = [];
  for (let i = st; i < turns.length && i < st + 12; i++) { const t = turns[i]; const p = plain(t.text);
    if (i > st && t.speaker === "caller" && /\b(?:quesadillas?|tacos?|pozole|menudo|birria|tortas?|gorditas?|sopes?|tamales?|enchiladas?|flautas?|huaraches?|tostadas?)\b/.test(p)) break;
    if (t.speaker === "caller") win.push(String(t.text || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[¿¡]/g, " ")); }
  const w = win.join(" , ");
  if (!/\bcon\b|\bsin\b|\bno quiero\b|\bponer\b|\bwith\b|\bwithout\b|\bsalsa\b/.test(w)) return false;
  // negated clauses: "no quiero X o Y", "sin X ni Y", "without X"
  const neg = new Set<string>(); const negTxt = [...w.matchAll(/\b(?:sin|no quiero|no le (?:pongas|ponga)|without|no)\s+([^,.?|]*)/g)].map((m) => m[1].split(/\b(?:pero|but|y me|y (?:si|sí)|y puedes)\b/)[0]).join(" ");
  for (const [re, o] of BF_TOP) if (re.test(negTxt)) neg.add(o);
  const posTxt = w.replace(/\b(?:sin|no quiero|no le (?:pongas|ponga)|without|no)\s+[^,.?|]*/g, " ");
  const l = cart[bi]; let ch = false; const has = (o: string) => (l.modifiers || []).some((m: any) => m.option === o);
  const before = (l.modifiers || []).length;
  l.modifiers = (l.modifiers || []).filter((m: any) => !(neg.has(m.option) && String(m.step) === BF_C)); if (l.modifiers.length !== before) ch = true;
  for (const [re, o] of BF_TOP) if (!neg.has(o) && re.test(posTxt) && !has(o)) { l.modifiers.push({ step: BF_C, option: o }); ch = true; }
  const sal = /\bsalsa\b/.test(posTxt) ? BF_SAL.find(([re]) => re.test(posTxt)) : undefined;
  if (sal && !has(sal[1])) { const SAL = "(I) Salsa Preferencia / Preference"; l.modifiers = l.modifiers.filter((m: any) => String(m.step) !== SAL); l.modifiers.push({ step: SAL, option: sal[1] }); ch = true; }
  // the "con arroz y frijoles" rice/beans side was the filling — drop it unless a side was asked for
  if (/\bcon\s+arroz\s+y\s+frijol/.test(w) && !turns.some((t) => t.speaker === "caller" && /\b(?:de lado|aparte|side|orden de arroz)\b/.test(plain(t.text)))) {
    const si = cart.findIndex((x) => x.itemId === "sq-sides-arroz-rice-26S6E6"); if (si >= 0) { cart.splice(si, 1); ch = true; } }
  return ch;
}
// sophie1: "una quesadilla dorada de chorizo también con todo" → DELUXE Preparada.
export function applyQdConTodo(cart: any[], turns: Turn[]): boolean { let ch = false;
  for (const t of turns) { if (t.speaker !== "caller") continue; const p = plain(t.text);
    if (!/\bdorad[ao]s?\b/.test(p) || !/\bcon todo\b|\bwith everything\b|\beverything on it\b/.test(p) || /\bregular\b|\bnormal\b|\bsencill/.test(p)) continue;
    const meats = b22Meats(b22low(t.text));
    for (const l of cart) { if (!QD_REG.test(String(l.itemId))) continue; const mo = (l.modifiers || []).find((m: any) => /Carnes/.test(String(m.step)))?.option;
      if (meats.length && mo && !meats.includes(mo)) continue;
      l.itemId = DLX_ID; l.modifiers = [{ step: "(QD) Style", option: "(QD) DELUXE Preparada" }, ...(l.modifiers || []).filter((m: any) => !/\(QD\)/.test(String(m.option)))]; ch = true; } }
  return ch;
}
const SETTLED_REG = "sq-qd-quesadilla-dorada-qd-regular-dorada-T5STUH";
function settledQdMeat(line: any): string | null {
  return (line.modifiers || []).find((mod: any) => /Carnes/.test(String(mod.step)))?.option || null;
}
function asRegularDorada(line: any): void {
  line.itemId = SETTLED_REG;
  line.modifiers = [{ step: "(QD) Style", option: "(QD) REGULAR Dorada" }, ...(line.modifiers || []).filter((mod: any) => !/\(QD\)/.test(String(mod.option)))];
}
function asDeluxeDorada(line: any): void {
  line.itemId = DLX_ID;
  line.modifiers = [{ step: "(QD) Style", option: "(QD) DELUXE Preparada" }, ...(line.modifiers || []).filter((mod: any) => !/\(QD\)/.test(String(mod.option)))];
}
function laterChoseRegular(turns: Turn[], index: number): boolean {
  return turns.slice(index + 1).some((turn) => {
    if (turn.speaker !== "caller") return false;
    const spoken = plain(turn.text);
    if (/\b(?:coca|dieta|pepsi|horchata|jamaica|soda)\b/.test(spoken) && !/\b(?:dorad|quesadilla)\b/.test(spoken)) return false;
    const aboutThis = /\b(?:dorad|quesadilla)\b/.test(spoken) || /^(?:no[, ]+)?regulares?\b/.test(spoken);
    return aboutThis && /\bno\b/.test(spoken) && /\bregulares?\b/.test(spoken);
  });
}
/** Post-settle con todo. Only the lines that turn named. No readable meat upgrades one in-scope regular dorada, otherwise it holds. A later "no, regular" stays regular. */
export function applySettledQdConTodo(cart: any[], turns: Turn[]): boolean {
  let changed = false;
  turns.forEach((turn, index) => {
    if (turn.speaker !== "caller") return;
    const said = plain(turn.text);
    if (!/\bdorad[ao]s?\b/.test(said) || !/\bcon todo\b|\bwith everything\b|\beverything on it\b/.test(said)) return;
    const doradas = cart.filter((line) => QD_REG.test(String(line.itemId)) || QD_DLX.test(String(line.itemId)));
    const meats = b22Meats(b22low(turn.text));
    const reject = laterChoseRegular(turns, index);
    if (meats.length) {
      const scope = doradas.filter((line) => meats.includes(String(settledQdMeat(line))));
      for (const line of scope) {
        if (reject) { if (QD_DLX.test(String(line.itemId))) { asRegularDorada(line); changed = true; } continue; }
        if (QD_REG.test(String(line.itemId))) { asDeluxeDorada(line); changed = true; }
      }
      return;
    }
    const accounted = new Set(turns.flatMap((other, at) => {
      if (other.speaker !== "caller" || at === index) return [];
      const text = plain(other.text);
      if (!/\bdorad|\bquesadilla/.test(text) || (/\bdorad/.test(text) && /\bcon todo\b|\bwith everything\b/.test(text))) return [];
      return b22Meats(b22low(other.text));
    }));
    const scope = doradas.filter((line) => !accounted.has(String(settledQdMeat(line))));
    if (reject) {
      for (const line of scope) if (QD_DLX.test(String(line.itemId))) { asRegularDorada(line); changed = true; }
      return;
    }
    if (scope.length === 1 && QD_REG.test(String(scope[0].itemId))) { asDeluxeDorada(scope[0]); changed = true; return; }
    if (scope.length > 1) for (const line of scope) {
      if ((line.elviNotes || []).includes("confirmar")) continue;
      line.elviNotes = [...(line.elviNotes || []), "confirmar"];
      line.validation = "unresolved";
      changed = true;
    }
  });
  return changed;
}
// sophie1: "quesadilla de masa" = comal (QCO); meat from the same or the next caller turns before another dish.
export function applyQuesadillaMasa(cart: any[], turns: Turn[]): boolean { let ch = false;
  for (let i = 0; i < turns.length; i++) { const t = turns[i]; if (t.speaker !== "caller") continue; const p = plain(t.text);
    const m = p.match(/\b(una?|dos|tres|cuatro|\d)\s+quesadillas?\s+de\s+(?:masa|comal|mano)\b/); if (!m) continue;
    let meats: string[] = b22Meats(b22low(t.text.split(/quesadillas?\s+de\s+(?:masa|comal|mano)/i)[1] || ""));
    for (let j = i + 1; !meats.length && j < turns.length && j < i + 6; j++) { const u = turns[j]; if (u.speaker !== "caller") continue; const q = plain(u.text);
      if (/\bquesadilla|\bdorad|\btacos?\b/.test(q)) break; meats = b22Meats(b22low(u.text)); }
    if (!meats.length) continue; const n = fqN(m[1]) || 1;
    if (cart.some((l) => l.itemId === QUES_ID && (l.modifiers || []).some((x: any) => /\(QCO\)/.test(String(x.option))) && (l.modifiers || []).some((x: any) => x.option === meats[0]))) continue;
    cart.push({ itemId: QUES_ID, quantity: n, modifiers: [{ step: "(A) Q Tortilla Options", option: "(QCO) Quesadilla Comal / Homemade (+$1.00)" }, { step: "(B) Q Carnes / Meats", option: meats[0] }], readback: `${n} quesadilla de comal de ${meats[0]}` }); ch = true; }
  return ch;
}

// juan-qd1 (CA36cd1a): staff "¿te gustarían preparadas?" → caller "Sí, …" = the regular doradas become DELUXE Preparada.
export function applyStaffPreparadaYes(cart: any[], turns: Turn[]): boolean { let ch = false;
  for (let i = 0; i < turns.length; i++) { const t = turns[i]; if (t.speaker !== "staff") continue; const p = plain(t.text);
    if (!/\bpreparad[ao]s?\b|\bdeluxe\b/.test(p) || !/\?/.test(t.text) || /\bo\s+(?:normal|regular)|\bor\s+regular\b/.test(p) || /\bno\s+preparad/.test(p)) continue;
    const nx = turns.slice(i + 1).find((u) => u.speaker === "caller"); if (!nx) continue; const q = plain(nx.text);
    if (!/^(?:ah |eh |okay |ok )?(?:si|yes|yeah|claro|por favor|aja|las dos|ambas|both)\b/.test(q) || /\b(?:normal|regular)(?:es)?\b/.test(q)) continue;
    for (const l of cart) { if (!QD_REG.test(String(l.itemId))) continue;
      l.itemId = DLX_ID; l.modifiers = [{ step: "(QD) Style", option: "(QD) DELUXE Preparada" }, ...(l.modifiers || []).filter((m: any) => !/\(QD\)/.test(String(m.option)))];
      if (l.readback) l.readback = String(l.readback).replace(/regular(?: dorada)?/i, "deluxe preparada"); ch = true; } }
  return ch;
}
// juan-qd1: "un agua de horchata chica / pequeña / small" → posSize small (POS 20oz).
const AG_SMALL = /\b(?:chic[ao]s?|chiquit[ao]s?|pequen[ao]s?|small|little|20 ?oz|20 onzas)\b/;
export function applyAguaChica(cart: any[], turns: Turn[]): boolean { let ch = false;
  for (const [flav, idRe] of [["horchata", /horchata/i], ["jamaica", /jamaica/i], ["tamarindo", /tamarindo/i]] as Array<[string, RegExp]>) {
    const said = turns.filter((t) => t.speaker === "caller").map((t) => plain(t.text)).filter((p) => p.includes(flav));
    if (!said.length) continue; const last = said[said.length - 1];
    const seg = last.slice(Math.max(0, last.indexOf(flav) - 30), last.indexOf(flav) + flav.length + 25);
    if (!AG_SMALL.test(seg) || /\b(?:grande|large|32)\b/.test(seg)) continue;
    for (const l of cart) if (idRe.test(String(l.itemId)) && l.posSize !== "small") { l.posSize = "small"; l.elviNotes = [...new Set([...(l.elviNotes || []), "chica"])]; ch = true; } }
  return ch;
}

// gustavo-qd1 (CA7a1136): several dorada groups in one call — "tres quesadillas en aceite … de bistec … deluxe? sí, sin lechuga",
// "otras dos en aceite, de cabeza … y la otra de bistec" (staff: "una de cabeza y una de bistec"), "otras dos en aceite de bistec
// … con todo". Rebuild every QD line per group (qty/meat/style/notes); "en aceite" lines that landed as comal QCO go away.
const QG_START = /\b(?:otr[ao]s?\s+)?(una?|dos|tres|cuatro|cinco|seis|siete|ocho|\d+)\s+(?:(?:quesadillas?|quesas?)\s+(?:en\s+(?:el\s+)?aceite|de\s+aceite|dorad[ao]s?|frit[ao]s?)\b|qds?\s+(?:regular\s+dorada|deluxe\s+preparada|deluxe\s+dorada)\b)/iu; // cristian-qd1: rewritten "Tres QD REGULAR Dorada"; CAb3ee43a: "dos QD DELUXE Dorada" 
const QG_N = SPANISH_1_8;
const qgN = (w: string) => QG_N[w.toLowerCase()] || Number(w) || 0;
export function qdGroups(turns: Turn[]): Array<{ n: number; meats: Array<{ meat: string; n: number }>; deluxe: boolean; noLechuga: boolean }> {
  const starts: Array<{ i: number; n: number; tail: string }> = [];
  turns.forEach((t, i) => { if (t.speaker !== "caller") return; const m = QG_START.exec(String(t.text || "")); if (m) starts.push({ i, n: qgN(m[1]), tail: String(t.text).slice((m.index || 0) + m[0].length) }); });
  const out: any[] = [];
  starts.forEach((s, k) => {
    if (!s.n || s.n > 20) return;
    const end = k + 1 < starts.length ? starts[k + 1].i : turns.length;
    const win = turns.slice(s.i + 1, end);
    // A later torta/taco/… order is a different dish: its meat ("dos tortas de bistec") must not split this quesadilla.
    const OTHER_DISH = /\b(?:tac(?:o|it)os?|taquis?|tortas?|gorditas?|burritos?|sopes?|huaraches?|tostadas?|flautas?)\b/i;
    const bits = [s.tail.split(OTHER_DISH)[0]];
    for (const u of win) { if (u.speaker !== "caller") continue; const raw = String(u.text || ""); bits.push(raw.split(OTHER_DISH)[0]); if (OTHER_DISH.test(raw)) break; }
    const callerTxt = bits.join(" ");
    const meats = [...new Set(b22Meats(b22low(callerTxt)))]; if (!meats.length) return;
    let split: Array<{ meat: string; n: number }> | null = null;
    for (const u of win) { if (u.speaker !== "staff") continue;
      if (/\b(?:tortas?|gorditas?|burritos?|sopes?|tacos?)\b/i.test(u.text) && !/\b(?:quesadill|dorad|qd)\b/i.test(u.text)) continue;
      const pairs: Array<{ meat: string; n: number }> = [];
      for (const m of String(u.text || "").matchAll(/\b(una?|dos|tres|cuatro|\d)\s+de\s+([\p{L}]+)/giu)) { const mt = b22Meats(b22low(m[2]))[0]; if (mt) pairs.push({ meat: mt, n: qgN(m[1]) }); }
      if (pairs.length > 1 && pairs.reduce((a, p) => a + p.n, 0) === s.n) { split = pairs; break; } }
    if (!split) split = meats.length === 1 || meats.length > s.n ? [{ meat: meats[0], n: s.n }] : meats.map((mt, j) => ({ meat: mt, n: j === 0 ? s.n - (meats.length - 1) : 1 }));
    const all = [turns[s.i], ...win]; const said = plain(callerTxt).replace(/\bqd regular dorada\b/g, " "); let deluxe = /\b(?:preparad[ao]s?|deluxe|con todo)\b/i.test(said) && !/\b(?:regular|sencill)/i.test(said);
    const prevStaff = turns.slice(Math.max(0, s.i - 2), s.i).filter((u) => u.speaker === "staff");
    for (const [j, u] of [...prevStaff.map((u) => [-1, u] as const), ...all.map((u, j) => [j, u] as const)]) {
      if (u.speaker !== "staff" || !/\b(?:preparad[ao]s?|deluxe)\b/i.test(plain(u.text)) || !/\?/.test(String(u.text))) continue;
      const nx = (j < 0 ? all : all.slice(j + 1)).find((v) => v.speaker === "caller"); if (!nx) continue; const q = plain(nx.text);
      if (/^(?:ah |eh )?no\b|\bregular/.test(q)) { deluxe = false; continue; }
      if (/\b(?:si|yes|claro|aja|con todo|por favor)\b/.test(q)) deluxe = true; }
    const noLechuga = /\b(?:sin|no|without|menos|except)\s+lechuga\b|\bno lettuce\b|\bexcept lettuce\b/i.test(plain(callerTxt));
    out.push({ n: s.n, meats: split, deluxe, noLechuga });
  });
  return out;
}
export function applyQdGroups(cart: any[], turns: Turn[]): boolean {
  const gs = qdGroups(turns); if (!gs.length) return false;
  const want = gs.reduce((a, g) => a + g.n, 0);
  const qd = cart.filter((l) => QD_REG.test(String(l.itemId)) || QD_DLX.test(String(l.itemId)));
  const have = qd.reduce((a, l) => a + (Number(l.quantity) || 1), 0);
  const sig = (dl: boolean, mt: string, nl: boolean) => `${dl}|${mt}|${nl}`;
  const wantSig = gs.flatMap((g) => g.meats.map((m) => sig(g.deluxe, m.meat, g.noLechuga) + "|" + m.n)).sort().join(",");
  const haveSig = qd.map((l) => sig(QD_DLX.test(l.itemId), (l.modifiers || []).find((m: any) => /Carnes/.test(String(m.step)))?.option, (l.elviNotes || []).includes("no lechuga")) + "|" + l.quantity).sort().join(",");
  if (want === have && wantSig === haveSig) return false;
  const saidComalQ = turns.some((t) => t.speaker === "caller" && /\bquesadillas?\s+(?:de\s+)?(?:comal|masa|mano)\b|\bcomal\s+quesadilla/i.test(String(t.text)));
  for (let i = cart.length - 1; i >= 0; i--) { const l = cart[i];
    if (qd.includes(l) || (!saidComalQ && l.itemId === QUES_ID && (l.modifiers || []).some((x: any) => /\(QCO\)/.test(String(x.option))))) cart.splice(i, 1); }
  for (const g of gs) for (const m of g.meats) cart.push({ itemId: g.deluxe ? DLX_ID : FQ_REG, quantity: m.n,
    modifiers: [{ step: "(QD) Style", option: g.deluxe ? "(QD) DELUXE Preparada" : "(QD) REGULAR Dorada" }, { step: "(B) Q Carnes / Meats", option: m.meat }],
    ...(g.noLechuga ? { elviNotes: ["no lechuga"] } : {}), readback: `${m.n} quesadilla dorada ${g.deluxe ? "deluxe" : "regular"}` });
  return true;
}

// ---- batch 34 ----
const B34_YES = /^(?:\s*(?:yes|yeah|yep|sure|si|ok|okay|correct|all of (?:that|it)|con todo|everything|that'?s fine|esta bien)\b)/;
const B34_SAME = /\b(?:same (?:thing|way)|the same|lo mismo|igual(?:es)?|same)\b/;
const isBurr = (l: any) => /^sq-burrito-/.test(String(l.itemId));
/** anastasia1 (CAb32fa45): multi-burrito fillings — meat said once ("chorizo burrito … two small … the same thing"),
 *  caller "no beans" / elviNotes "no frijoles" strip beans, staff topping list answered yes → (C) toppings. Extends sophie1 to N burritos. After-call. */
export function applyBurritoGroupFillings(cart: any[], turns: Turn[]): boolean {
  const bs = cart.filter(isBurr); if (!bs.length) return false; let ch = false;
  const cl = turns.filter((t) => t.speaker === "caller").map((t) => b22low(t.text));
  const same = cl.some((x) => /burrito|small|grande|regular/.test(x) && B34_SAME.test(x)) || cl.some((x) => B34_SAME.test(x) && /\bno (?:beans?|frijol)/.test(x));
  const noBeans = cl.some((x) => /\b(?:no|without|sin)\s+(?:refried\s+)?(?:beans?|frijol(?:es)?)\b/.test(x));
  const meatTurn = cl.find((x) => /burrito/.test(x) && b22Meats(x).length);
  const meat = meatTurn ? b22Meats(meatTurn)[0] : undefined;
  const carneStep = "(B) Burrito Carne Options";
  bs.forEach((l, i) => { l.modifiers = l.modifiers || [];
    const notes = (l.elviNotes || []).map((n: any) => b22low(n)).join(" ");
    if ((noBeans && (same || bs.length === 1 || i === 0)) || /no (?:frijol|beans?)/.test(notes)) {
      const n0 = l.modifiers.length; l.modifiers = l.modifiers.filter((m: any) => !/Frijoles Refritos/.test(String(m.option))); if (l.modifiers.length !== n0) ch = true; }
    if (meat && (same || bs.length === 1) && !l.modifiers.some((m: any) => /Carne/.test(String(m.step)) && !/Frijoles|Arroz/.test(String(m.option)))) { l.modifiers.push({ step: carneStep, option: meat }); ch = true; }
  });
  // staff offered a topping list and the caller said yes
  for (let i = 0; i < turns.length; i++) { const t = turns[i]; if (t.speaker !== "staff") continue;
    let x = b22low(t.text); let j = i + 1; while (j < turns.length && turns[j].speaker === "staff") { x += " " + b22low(turns[j].text); j++; }
    if (!/burrito|big one|small one|grande|regular/.test(x) && !/rice|arroz/.test(x)) continue;
    const tops = BF_TOP.filter(([re]) => re.test(x)).map((z) => z[1]); if (tops.length < 3) continue;
    const ans = turns[j]; if (!ans || ans.speaker !== "caller" || !B34_YES.test(b22low(ans.text).replace(/[^a-z' ]/g, " ").trim())) continue;
    const targets = same ? bs : /big one|grande|large/.test(x) ? bs.filter((l) => (l.modifiers || []).some((m: any) => /Grande/.test(String(m.option)))) : [bs[0]];
    for (const l of targets) for (const o of tops) { if (o.startsWith("Frijoles") && (noBeans || (l.elviNotes || []).some((n: any) => /no frijol|no bean/i.test(n)))) continue;
      if (!l.modifiers.some((m: any) => m.option === o)) { l.modifiers.push({ step: BF_C, option: o }); ch = true; } }
  }
  return ch;
}
/** anastasia1: "chorizo nachos" → (A) meat (not Melted Cheese); staff topping list answered yes → (B) Nachos Options. After-call. */
const NACHO_TOP: Array<[RegExp, string]> = [[/\bbeans?\b|\bfrijol/, "Frijoles / Pinto Beans"], [/\blettuce\b|\blechuga\b/, "Lechuga / Lettuce"], [/\bpico\b/, "Pico de Gallo"], [/\bsour cream\b|\bcrema\b/, "Crema / Sour Cream"], [/\bcheese and\b|\bqueso fresco\b|\bfresco\b|\bcheese,/, "Queso Fresco / Cheese"], [/\bqueso dip\b|\bcheese dip\b/, "Queso Dip / Cheese Dip"], [/\bguac/, "Guacamole Dip"]];
export function applyNachosSaid(cart: any[], turns: Turn[]): boolean {
  const ns = cart.filter((l) => /^sq-nachos-/.test(String(l.itemId))); if (!ns.length) return false; let ch = false;
  const A = "(A) Nachos Carne Options", B = "(B) Nachos Options";
  const mt = turns.map((t) => b22low(t.text)).filter((x) => /nachos?/.test(x) && b22Meats(x).length);
  const meat = mt.length ? b22Meats(mt[mt.length - 1])[0] : undefined;
  const cheeseOnly = turns.some((t) => t.speaker === "caller" && /(melted cheese|queso derretido|just cheese|solo queso)/.test(b22low(t.text)));
  for (const l of ns) { l.modifiers = l.modifiers || [];
    const cur = l.modifiers.find((m: any) => m.step === A);
    if (meat && !cheeseOnly && (!cur || /Queso Derretido/.test(cur.option))) { l.modifiers = l.modifiers.filter((m: any) => m.step !== A); l.modifiers.unshift({ step: A, option: meat.replace(/ with Potatoes$/, "") }); ch = true; } }
  for (let i = 0; i < turns.length; i++) { const t = turns[i]; if (t.speaker !== "staff") continue; const x = b22low(t.text);
    const tops = NACHO_TOP.filter(([re]) => re.test(x)).map((z) => z[1]); if (tops.length < 3) continue;
    let j = i + 1; while (j < turns.length && turns[j].speaker === "staff") j++;
    const ans = turns[j]; if (!ans || !B34_YES.test(b22low(ans.text).replace(/[^a-z' ]/g, " ").trim())) continue;
    for (const l of ns) for (const o of tops) if (!l.modifiers.some((m: any) => m.option === o)) { l.modifiers.push({ step: B, option: o }); ch = true; } }
  return ch;
}
/** julio-burrito1 (CA13404a): staff misheard "¿dos burritos … grandes?" — caller never said grande and answered "regular":
 *  drop the phantom grande when a regular burrito already exists, else resize it to regular. After-call. */
export function dropStaffGrandeBurrito(cart: any[], turns: Turn[]): boolean {
  const cl = turns.filter((t) => t.speaker === "caller").map((t) => b22low(t.text));
  if (cl.some((x) => /\b(?:grandes?|large|big|12)\b/.test(x)) || !cl.some((x) => /\bregular(?:es)?\b|\bsmall\b|\bchic[oa]s?\b/.test(x))) return false;
  if (!turns.some((t) => t.speaker === "staff" && /burrito/.test(b22low(t.text)) && /grande/.test(b22low(t.text)))) return false;
  let ch = false;
  const isG = (l: any) => isBurr(l) && (l.modifiers || []).some((m: any) => /Grande/.test(String(m.option)));
  const meatOf = (l: any) => (l.modifiers || []).find((m: any) => /Carne/.test(String(m.step)) && !/Frijoles|Arroz/.test(String(m.option)))?.option;
  for (let i = cart.length - 1; i >= 0; i--) { const l = cart[i]; if (!isG(l)) continue;
    if (cart.some((r) => r !== l && isBurr(r) && !isG(r) && (!meatOf(r) || !meatOf(l) || meatOf(r) === meatOf(l)))) { cart.splice(i, 1); ch = true; }
    else { l.modifiers = l.modifiers.map((m: any) => /Grande/.test(String(m.option)) ? { step: m.step, option: "Regular '10" } : m); ch = true; } }
  return ch;
}

/** david-qco1 (CAbd7168): "otro platito … me pones dos de a pastor y una de tripa de comal" — a multi-meat quesadilla/taco turn
 *  where one meat never reached the cart (live rewrite kept only tripa). Add the missing meat as its own line, copying the
 *  tortilla of the sibling line from the same family. Only when that meat has no line in the family at all. After-call. */
export function applyMultiMeatGroup(cart: any[], turns: Turn[], menu: any[] = []): boolean { let ch = false;
  const mk = (o: string) => meatIn(plain(o).replace(/\balpastor\b/, "al pastor"));
  const lm = (l: any) => { for (const m of l.modifiers || []) if (/carne|meat/i.test(String(m.step))) { const k = mk(String(m.option)); if (k) return k; } return null; };
  for (let i = 0; i < turns.length; i++) { const t = turns[i]; if (t.speaker !== "caller") continue;
    const p = plain(t.text).replace(/\ba pastor\b/g, "al pastor");
    const segs = p.split(/\s*,\s*|\s+y\s+/).map((x) => x.match(new RegExp(`^(?:.*\\s)?(${NUMW})\\s+de\\s+(.*)$`))).filter(Boolean).map((m) => [numOf(m![1]), meatIn(m![2])] as [number, string | null]).filter((x) => x[1]);
    if (segs.length < 2) continue;
    let fam: string | null = /\bquesadillas?\b/.test(p) ? "q" : /\btacos?\b/.test(p) ? "taco" : null;
    for (let j = i - 1; !fam && j >= 0 && j >= i - 8; j--) { if (turns[j].speaker !== "caller") continue; const x = plain(turns[j].text); if (/\bquesadillas?\b/.test(x)) fam = "q"; else if (/\btacos?\b/.test(x)) fam = "taco"; }
    if (!fam) continue;
    const fl = cart.filter((l) => kindOfLine(l) && famOf(kindOfLine(l)!) === fam);
    const sib = [...fl].reverse().find((l) => segs.some((s2) => s2[1] === lm(l))); if (!sib) continue;
    for (const [n, k] of segs) { if (fl.some((l) => lm(l) === k)) continue;
      const ms = (sib.modifiers || []).find((m: any) => /carne|meat/i.test(String(m.step)) && mk(String(m.option)) === lm(sib)); if (!ms) continue;
      const opt = ((menu.find((m: any) => m.id === sib.itemId)?.modifierGroups || []).find((g: any) => g.name === ms.step)?.options || []).map((o: any) => (typeof o === "string" ? o : o.name)).find((o: string) => mk(o) === k)
        || cart.flatMap((l) => l.modifiers || []).map((m: any) => String(m.option)).find((o: string) => mk(o) === k);
      if (!opt) continue;
      cart.push({ ...structuredClone(sib), quantity: n || 1, modifiers: (sib.modifiers || []).map((m: any) => (m === ms ? { step: ms.step, option: opt } : { ...m })), elviNotes: [] }); ch = true; }
  }
  return ch;
}

// christine-qd1 (CA901cc6, Sun Nov 1 4:57 PM ET): "with cheese" on a QD/deluxe is its normal cheese, not paid Queso Derretido
// (only explicit extra/más/more cheese adds it); "one with cheese, one without" splits the same QD group — the orphan
// cheese-only quesadilla becomes a second QD (same style/meat) noted "sin queso".
const CQ_QD_RE = /\(QD\)|quesadilla-dorada/i;
const cqIsQd = (l: any) => CQ_QD_RE.test(String(l.itemId)) || (l.modifiers || []).some((m: any) => /^\(QD\)/.test(String(m.option)));
const cqMelted = (m: any) => /queso derretido|melted cheese/i.test(String(m.option));
const CQ_EXTRA = /\b(?:extra\s+(?:de\s+)?queso|mas\s+queso|extra\s+(?:melted\s+)?cheese|more\s+(?:melted\s+)?cheese|queso\s+derretido\s+extra)\b/;
const cqMeat = (l: any) => (l.modifiers || []).some((m: any) => /carne|meat/i.test(String(m.step)) && !cqMelted(m));
export function applyQdCheeseSplit(cart: any[], turns: Turn[]): boolean {
  const caller = turns.filter((t) => t.speaker === "caller").map((t) => plain(t.text));
  const all = caller.join(" "); let ch = false;
  if (!CQ_EXTRA.test(all)) for (const l of cart) if (cqIsQd(l) && cqMeat(l) && l.modifiers.some(cqMelted)) { l.modifiers = l.modifiers.filter((m: any) => !cqMelted(m)); ch = true; }
  const split = /\b(?:with(?:out)? (?:the )?(?:melted )?cheese|(?:con|sin) queso)\b/.test(all) && /\b(?:one|una?) (?:with|con)\b[^.]{0,40}\b(?:one|una?|otra|the other)\b[^.]{0,15}\b(?:without|sin)\b|\b(?:one|una?) (?:without|sin)\b[^.]{0,40}\b(?:one|una?|otra|the other)\b[^.]{0,15}\b(?:with|con)\b/.test(all);
  if (!split) return ch;
  const qd = cart.find((l) => cqIsQd(l) && cqMeat(l)); if (!qd) return ch;
  if (cart.some((l) => (l.elviNotes || []).some((n: string) => /sin queso|no cheese/i.test(n)))) return ch;
  const clone = () => ({ ...structuredClone(qd), quantity: 1, modifiers: structuredClone(qd.modifiers).filter((m: any) => !cqMelted(m)), elviNotes: [...(qd.elviNotes || []).filter((n: string) => !/sin queso/.test(n)), "sin queso"] });
  const orphan = cart.find((l) => l !== qd && !cqIsQd(l) && /quesadilla/i.test(String(l.itemId)) && !cqMeat(l) && (l.modifiers || []).some(cqMelted));
  const qdQty = cart.filter((l) => cqIsQd(l) && cqMeat(l)).reduce((a, l) => a + (l.quantity || 1), 0);
  if (orphan) { cart.splice(cart.indexOf(orphan), 1, clone()); return true; }
  if (qd.quantity >= 2) { qd.quantity -= 1; cart.splice(cart.indexOf(qd) + 1, 0, clone()); return true; }
  if (qdQty === 1 && /\b(?:both|las dos|los dos|ambas)\b/.test(all)) { cart.splice(cart.indexOf(qd) + 1, 0, clone()); return true; }
  return ch;
}

// andres-qco1 (CA27a1f0, Sun Nov 1 5:34 PM ET): an explicit caller "N tacos/quesadillas … de <meat>" whose family+meat has no line
// is added (cloned from a same-family sibling, style kept); a staff restatement "dos quesadillas … de tripa" + caller "sí" sets the
// count; "tres combinadas" + "bistec con chorizo" → one quesadilla line with both meats. Never on negated meats.
export function applySaidDishMeat(cart: any[], turns: Turn[], menu: any[] = []): boolean { let ch = false;
  const mk = (o: string) => meatIn(plain(o).replace(/\balpastor\b/, "al pastor"));
  const meatsOf = (l: any) => (l.modifiers || []).filter((m: any) => /carne|meat/i.test(String(m.step))).map((m: any) => mk(String(m.option))).filter(Boolean);
  const famL = (l: any) => { const k = kindOfLine(l); return k ? famOf(k) : null; };
  const optFor = (sib: any, step: string, k: string) => ((menu.find((m: any) => m.id === sib.itemId)?.modifierGroups || []).find((g: any) => g.name === step)?.options || []).map(oname).find((o: string) => mk(o) === k)
    || cart.filter((l) => l.itemId === sib.itemId).flatMap((l) => l.modifiers || []).map((m: any) => String(m.option)).find((o: string) => mk(o) === k);
  const negated = new Set(turns.flatMap((t) => (t.speaker === "caller" ? negatedMeats(t.text) : [])));
  const want = new Map<string, { fam: string; meats: string[]; n: number; tst: boolean }>();
  const DISH = `(tacos?|quesadillas?)`; const re = new RegExp(`\\b(${NUMW})\\s+${DISH}\\b((?:\\s+[a-z]+){0,6}?)\\s+de\\s+(${MEAT_WORDS})(?:\\s+con\\s+(${MEAT_WORDS}))?\\b`, "g");
  for (let i = 0; i < turns.length; i++) { const t = turns[i]; if (t.speaker !== "caller") continue; const p = plain(t.text).replace(/\ba pastor\b/g, "al pastor");
    if (/\b(?:cambia|cambio|en vez|instead|replace|reemplaz)\b/.test(p)) continue;
    for (const m of p.matchAll(re)) { const fam = /^taco/.test(m[2]) ? "taco" : "q"; if (/\b(?:dorad|aceite|frit)/.test(m[3])) continue;
      const meats = [meatIn(m[4]), m[5] ? meatIn(m[5]) : null].filter(Boolean) as string[]; if (!meats.length || meats.some((k) => negated.has(k))) continue;
      let n = numOf(m[1]);
      // staff restates a different count right after and the caller agrees
      for (let j = i + 1; j < Math.min(turns.length, i + 4); j++) { if (turns[j].speaker !== "staff") continue;
        const sm = plain(turns[j].text).match(new RegExp(`\\b(${NUMW})\\s+${DISH}\\b(?:\\s+[a-z]+){0,4}?\\s+de\\s+(${MEAT_WORDS})\\b`));
        if (sm && meatIn(sm[3]) === meats[0] && turns.slice(j + 1, j + 7).some((x) => x.speaker === "caller" && /^(?:si|yes|aja|eso|ok)\b/.test(plain(x.text)))) { n = numOf(sm[1]); break; } }
      const tst = /\btaquer/.test(p) || turns.slice(i + 1, i + 3).some((x) => x.speaker === "caller" && /\btaquer/.test(plain(x.text)));
      const replacedLater = turns.slice(i + 1).some((x) => {
        if (x.speaker !== "caller") return false;
        const later = plain(x.text);
        if (!/\b(?:en vez|cambia|cambio|instead of|replace|reemplaz)\b/.test(later)) return false;
        const target = later.split(/\b(?:dame|deme|quiero|por|with|give me)\b/)[0];
        const dish = fam === "taco" ? /\btacos?\b/ : /\bquesadillas?\b/;
        return dish.test(target) && meats.every((k) => target.includes(k));
      });
      if (replacedLater) continue;
      const negatedLater = turns.slice(i + 1).some((x) => x.speaker === "caller" && negatedMeats(x.text).includes(meats[0]));
      if (negatedLater) continue;
      want.set(fam + ":" + meats.join("+"), { fam, meats, n, tst }); } }
  // "tres combinadas … quesadillas" + "bistec con chorizo" (caller, within 6 turns)
  for (let i = 0; i < turns.length; i++) { const t = turns[i]; if (t.speaker !== "caller") continue; const p = plain(t.text);
    const cm = p.match(new RegExp(`\\b(${NUMW})\\s+combinad[ao]s\\b`)); if (!cm) continue;
    const ctx = turns.slice(Math.max(0, i - 2), i + 3).filter((x) => x.speaker === "caller").map((x) => plain(x.text)).join(" ");
    const fam = /\bquesadillas?\b/.test(ctx) ? "q" : /\btacos?\b/.test(ctx) ? "taco" : null; if (!fam) continue;
    for (const x of turns.slice(i + 1, i + 7)) { if (x.speaker !== "caller") continue; const mm = plain(x.text).match(new RegExp(`\\b(${MEAT_WORDS})\\s+con\\s+(${MEAT_WORDS})\\b`));
      if (mm) { const meats = [meatIn(mm[1]), meatIn(mm[2])].filter(Boolean) as string[]; if (meats.length === 2 && meats[0] !== meats[1]) want.set(fam + ":" + meats.join("+"), { fam, meats, n: numOf(cm[1]), tst: false }); break; } } }
  for (const w of want.values()) {
    const fl = cart.filter((l) => famL(l) === w.fam);
    if (fl.some((l) => { const ms = meatsOf(l); return w.meats.every((k) => ms.includes(k)) && ms.length === w.meats.length; })) continue;
    // a single-meat want already rung inside a combo line (or vice versa) is left alone
    if (w.meats.length === 1 && fl.some((l) => meatsOf(l).includes(w.meats[0]))) continue;
    const pool = w.fam === "taco" && w.tst ? fl.filter((l) => (l.modifiers || []).some((m: any) => /\(TST\)/.test(String(m.option)))) : fl;
    const sib = [...(pool.length ? pool : fl)].reverse().find((l) => meatsOf(l).length >= 1 && !(l.modifiers || []).some((m: any) => /^\(QD\)/.test(String(m.option)))); if (!sib) continue;
    const ms = (sib.modifiers || []).find((m: any) => /carne|meat/i.test(String(m.step)) && mk(String(m.option))); if (!ms) continue;
    const opts = w.meats.map((k) => optFor(sib, ms.step, k)); if (opts.some((o) => !o)) continue;
    const mods = (sib.modifiers || []).filter((m: any) => !(/carne|meat/i.test(String(m.step)) && mk(String(m.option)))).map((m: any) => ({ ...m }));
    const at = (sib.modifiers || []).indexOf(ms); mods.splice(Math.min(at, mods.length), 0, ...opts.map((o) => ({ step: ms.step, option: o })));
    const line: any = { ...structuredClone(sib), quantity: w.n || 1, modifiers: mods }; delete line.elviNotes; cart.push(line); ch = true; }
  return ch;
}

// Street corn vs homemade, taco dorado (not a soft taco, not a quesadilla dorada), guacamole dip on a
// split "chips and guacamole" / "dip" turn, and "N Mexican Cokes" → Coca Cola. General call shapes, not one ticket.
const SOFT_TACO_ID = /^sq-taco-/i;
const DORADOS_ID = "sq-tacos-dorados-tacos-dorados-OHFWF3";
const COCA_ID = "sq-drink-coca-cola-JJE4KC";
const GUAC_DIPS_ID = "sq-dips-MAIPCN";
const TST_OPT = "(TST) Taco Taquero / Street Taco";
const MEAT_LABEL: Record<string, string> = {
  bistec: "Bistec / Steak", alpastor: "Alpastor / Roasted Pork", costilla: "Costilla / Beef Rib", tripa: "Tripa / Beef Tripe",
  cabeza: "Cabeza / Beef Head", prensado: "Prensado / Spicy Pork", lengua: "Lengua / Beef Tongue", chorizo: "Chorizo / Mexican Sausage",
  pollo: "Pollo / Chicken", carnitas: "Carnitas / Pulled Pork", buche: "Buche / Pork Stomach", deshebrada: "Deshebrada / Shredded Beef",
  picadillo: "Picadillo / Ground Beef",
};
const COUNT_WORD: Record<string, number> = { a: 1, an: 1, one: 1, un: 1, una: 1, uno: 1, two: 2, dos: 2, three: 3, tres: 3, four: 4, cuatro: 4, five: 5, cinco: 5, six: 6, seis: 6, seven: 7, siete: 7, eight: 8, ocho: 8, nine: 9, nueve: 9, ten: 10, diez: 10 };
const countWord = (w: string) => (/^\d+$/.test(w) ? Number(w) : COUNT_WORD[w] || 0);
const COUNT_RE = "a|an|one|two|three|four|five|six|seven|eight|nine|ten|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\\d+";
/** "taco dorado" / "chorizo dorado tacos" / "tacos dorados" — not quesadilla "dorada". */
export function isTacoDoradoPhrase(text: string): boolean {
  const p = plain(text);
  if (/\bquesadillas?\b/.test(p) && !/\btacos?\b/.test(p)) return false;
  return /\btacos?\s+dorados?\b/.test(p) || /\bdorados?\s+tacos?\b/.test(p) || /\b[a-z]+\s+dorado\s+tacos?\b/.test(p);
}
/** Caller chose the small corn street taco while staff was contrasting it with homemade. Quesadilla "corn" and a staff "got it, comal" stay comal. */
export function choseSmallCornStreetTaco(turns: Turn[]): boolean {
  const staff = turns.filter((t) => t.speaker === "staff").map((t) => plain(t.text)).join(" ");
  // Homemade (the big comal) was the other choice. "got it, comal" means staff settled comal (eesha1), not the small taco.
  if (!/\b(?:homemade|hecha a mano|handmade)\b/.test(staff) && !/\bsmall one\b|\bthe small\b/.test(staff)) return false;
  if (/\bgot it,?\s+comal\b|\bcomal,?\s+got it\b/.test(staff)) return false;
  let small = false, home = false;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const p = plain(t.text);
    if (/\b(?:quesadilla|esquite|elote)\b/.test(p)) continue;
    if (/\b(?:homemade|comal|hecha)\b/.test(p) && !/\b(?:no|not)\b/.test(p)) home = true;
    if (/\bsmall\b/.test(p) || /\b(?:corn|maiz)\b/.test(p) || /\b(?:street|taquer)/.test(p)) small = true;
  }
  return small && !home;
}
function softTacoOrders(turns: Turn[]): Map<string, number> {
  const out = new Map<string, number>();
  const re = new RegExp(`\\b(${COUNT_RE})\\s+(?:(${Object.keys(MEAT_LABEL).join("|")})\\s+)?tacos?\\b|\\b(${COUNT_RE})\\s+tacos?\\s+(?:of|with|de)\\s+(${Object.keys(MEAT_LABEL).join("|")})\\b`, "g");
  for (const t of turns) {
    if (t.speaker !== "caller" || isTacoDoradoPhrase(t.text)) continue;
    const p = plain(t.text);
    for (const m of p.matchAll(re)) {
      const n = countWord(m[1] || m[3] || "");
      const meat = meatIn(m[2] || m[4] || "") || meatIn(p);
      if (!n || !meat) continue;
      out.set(meat, Math.max(out.get(meat) || 0, n));
    }
  }
  return out;
}
function tacoDoradoOrders(turns: Turn[]): Array<{ qty: number; meat: string | null; conTodo: boolean }> {
  if (declinedAsks(turns).some((a) => /dorados/i.test(a.line.source))) return [];
  const out: Array<{ qty: number; meat: string | null; conTodo: boolean }> = [];
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.speaker !== "caller" || !isTacoDoradoPhrase(t.text) || isAvailabilityAsk(t.text)) continue;
    const p = plain(t.text);
    const qm = p.match(new RegExp(`\\b(${COUNT_RE})\\s+(?:[a-z]+\\s+){0,3}?tacos?\\s+dorados?\\b|\\b(${COUNT_RE})\\s+(?:[a-z]+\\s+){0,2}?dorados?\\s+tacos?\\b|\\b(${COUNT_RE})\\s+[a-z]+\\s+dorado\\s+tacos?\\b`));
    const qty = countWord(qm?.[1] || qm?.[2] || qm?.[3] || "") || 1;
    const meat = meatIn(p);
    let conTodo = /\b(?:con todo|with everything|everything)\b/.test(p);
    const staff = turns.slice(i + 1).find((x) => x.speaker === "staff");
    if (staff && /\b(?:everything|con todo|lettuce|lechuga|pico|fried meat)\b/.test(plain(staff.text))) {
      const ans = turns.slice(turns.indexOf(staff) + 1).find((x) => x.speaker === "caller");
      if (ans && /^(?:yes|yeah|yep|yup|si|ok|okay|please|sure)\b/.test(plain(ans.text))) conTodo = true;
    }
    out.push({ qty, meat, conTodo });
  }
  return out;
}
function bareGuacDip(turns: Turn[]): boolean {
  let guac = false;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const p = plain(t.text);
    if (/\bguacamole\b/.test(p) && /\b(?:chips|dip)\b/.test(p)) guac = true;
    if (/\bchips\b/.test(p) && /\bguacamole\b/.test(p)) guac = true;
    if (/^(?:the |el )?dip$/.test(p) && (guac || turns.some((s) => s.speaker === "staff" && /\bguacamole\b/.test(plain(s.text))))) return true;
    if (/\bguacamole\b/.test(p) && /\bdip\b/.test(p)) return true;
  }
  const staff = turns.filter((t) => t.speaker === "staff").map((t) => plain(t.text)).join(" ");
  const caller = turns.filter((t) => t.speaker === "caller").map((t) => plain(t.text)).join(" ");
  return /\bguacamole\b/.test(caller) && /\bdip\b/.test(caller)
    || (/\bguacamole\b/.test(caller) && /\b(?:dip|deep)\b/.test(staff) && /\bchips\b/.test(staff) && /\bguacamole\b/.test(staff) && /\bdip\b/.test(caller));
}
function mexicanCokeQty(turns: Turn[]): number {
  let n = 0;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const p = plain(t.text);
    if (/\b(?:ya |aqui )?tengo\b/.test(p) && /\b(?:coca|coke)\b/.test(p)) continue;
    for (const m of p.matchAll(new RegExp(`\\b(${COUNT_RE})\\s+mexican\\s+cokes?\\b`, "g"))) n = Math.max(n, countWord(m[1]) || 1);
    if (!n && /\bmexican\s+cokes?\b/.test(p)) n = 1;
  }
  return n;
}
function stampStreetTaco(l: any) {
  const mods = [...(l.modifiers || [])];
  let stamped = false;
  for (let i = 0; i < mods.length; i++) {
    const blob = `${mods[i].step || ""} ${mods[i].option || ""}`;
    if (/\(TCO\)|\(THR\)|\(TST\)|Taco Comal|Taco Harina|Taco Taquero|Homemade|Street Taco/i.test(blob) && /tortilla|taco|shell/i.test(blob)) {
      mods[i] = { ...mods[i], step: mods[i].step || "(A) T Tortilla Options", option: TST_OPT };
      stamped = true;
    }
  }
  if (!stamped) mods.unshift({ step: "(A) T Tortilla Options", option: TST_OPT });
  l.modifiers = mods;
}
function trimSoftTacos(cart: any[], meat: string, keep: number, maxRemove: number) {
  const lines = cart.filter((l) => SOFT_TACO_ID.test(String(l.itemId)) && meatOfLine(l) === meat);
  let sum = lines.reduce((s, l) => s + (Number(l.quantity) || 1), 0);
  let room = Math.min(Math.max(0, sum - keep), Math.max(0, maxRemove));
  if (!room) return;
  const ranked = lines.map((l, i) => ({ l, i })).sort((a, b) => (Number(a.l.quantity) || 1) - (Number(b.l.quantity) || 1) || b.i - a.i);
  for (const { l } of ranked) {
    if (room <= 0) break;
    const q = Number(l.quantity) || 1;
    if (q <= room) { cart.splice(cart.indexOf(l), 1); room -= q; }
    else { l.quantity = q - room; room = 0; }
  }
}
/** After-call repair for street-corn tacos, taco dorado, guacamole dip, and Mexican Coke. Idempotent. */
export function applyStreetCornDoradoOrder(cart: any[], turns: Turn[], _menu: any[] = []): boolean {
  if (!Array.isArray(cart) || !Array.isArray(turns)) return false;
  let changed = false;
  const street = choseSmallCornStreetTaco(turns);
  const spoken = softTacoOrders(turns);
  const dorados = tacoDoradoOrders(turns);
  const dip = bareGuacDip(turns) && !/\bsalsa\s+(?:de\s+)?guacamole\b/.test(turns.filter((t) => t.speaker === "caller").map((t) => plain(t.text)).join(" "));
  const bareDip = turns.some((t) => t.speaker === "caller" && /^(?:the |el )?dip$/.test(plain(t.text)));
  if (street) {
    for (const [meat, n] of spoken) {
      const haveDorado = cart.filter((l) => String(l.itemId) === DORADOS_ID && (!meat || meatOfLine(l) === meat)).reduce((s, l) => s + (Number(l.quantity) || 1), 0);
      const maxRemove = Math.max(0, dorados.filter((d) => !d.meat || d.meat === meat).reduce((s, d) => s + d.qty, 0) - haveDorado) + (dip && bareDip ? 1 : 0);
      if (dorados.length || (dip && bareDip)) trimSoftTacos(cart, meat, n, maxRemove);
      for (const l of cart) if (SOFT_TACO_ID.test(String(l.itemId)) && meatOfLine(l) === meat) { stampStreetTaco(l); changed = true; }
    }
  }
  for (const d of dorados) {
    const have = cart.filter((l) => String(l.itemId) === DORADOS_ID && (!d.meat || meatOfLine(l) === d.meat)).reduce((s, l) => s + (Number(l.quantity) || 1), 0);
    if (have >= d.qty) {
      if (d.conTodo) for (const l of cart) if (String(l.itemId) === DORADOS_ID) {
        const mods = l.modifiers || (l.modifiers = []);
        for (const opt of ["Lechuga / Lettuce", "Pico de Gallo"]) if (!mods.some((m: any) => m.option === opt)) { mods.push({ step: "(B) TD Topping Options", option: opt }); changed = true; }
      }
      continue;
    }
    const mods: any[] = [];
    if (d.meat && MEAT_LABEL[d.meat]) mods.push({ step: "(A) Nachos Carne Options", option: MEAT_LABEL[d.meat] });
    if (d.conTodo) mods.push({ step: "(B) TD Topping Options", option: "Lechuga / Lettuce" }, { step: "(B) TD Topping Options", option: "Pico de Gallo" });
    cart.push({ itemId: DORADOS_ID, quantity: d.qty - have, modifiers: mods, readback: `${d.qty - have} tacos dorados${d.meat ? " " + d.meat : ""}${d.conTodo ? " con todo" : ""}` });
    changed = true;
  }
  if (dip && !cart.some((l) => l.itemId === GUAC_DIPS_ID || (l.modifiers || []).some((m: any) => /guacamole/i.test(String(m.option))))) {
    const caller = turns.filter((t) => t.speaker === "caller").map((t) => plain(t.text)).join(" ");
    const solo = /\bsolo\b|\bsin chips\b|\bonly guacamole\b/.test(caller) && !/\bchips\b/.test(caller);
    cart.push({ itemId: GUAC_DIPS_ID, quantity: 1, modifiers: [{ step: "Dips", option: solo ? "SOLO / ONLY Guacamole Dip" : "Guacamole Dip con Chips" }], readback: "1 guacamole dip con chips" });
    changed = true;
  }
  const cokeN = mexicanCokeQty(turns);
  if (cokeN) {
    const lines = cart.filter((l) => /coca/i.test(String(l.itemId)));
    const have = lines.reduce((s, l) => s + (Number(l.quantity) || 1), 0);
    const rb = `${cokeN} Coca Cola (glass bottle)`;
    if (!lines.length) { cart.push({ itemId: COCA_ID, quantity: cokeN, modifiers: [], readback: rb }); changed = true; }
    else {
      if (have < cokeN) { lines[lines.length - 1].quantity = (Number(lines[lines.length - 1].quantity) || 1) + (cokeN - have); changed = true; }
      for (const l of lines) if (!/taparrosca/i.test(String(l.readback || ""))) { l.readback = rb; changed = true; }
    }
  }
  return changed;
}
/** Live: this turn ordered tacos dorados — a soft taco add on the turn is that platter, not Taco Comal. */
export function liveTacoDorado(r: any, input: any) {
  const tx = String(input?.transcript || "");
  if (!isTacoDoradoPhrase(tx) || isAvailabilityAsk(tx)) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions.map((a: any) => ({ ...a })) : [];
  const meat = meatIn(plain(tx));
  const mods = [...(meat && MEAT_LABEL[meat] ? [{ step: "(A) Nachos Carne Options", option: MEAT_LABEL[meat] }] : [])];
  let changed = false;
  for (const a of acts) {
    if (a?.type === "add_item" && SOFT_TACO_ID.test(String(a.itemId))) {
      a.itemId = DORADOS_ID; a.quantity = 1; a.modifiers = mods.length ? mods : (a.modifiers || []).filter((m: any) => /carne|meat/i.test(String(m.step || "")));
      a.readback = `tacos dorados${meat ? " " + meat : ""}`; changed = true;
    }
  }
  const cart: any[] = input?.cart || [];
  if (!changed && !acts.some((a) => String(a?.itemId) === DORADOS_ID) && !cart.some((l) => String(l?.itemId) === DORADOS_ID))
    return { ...r, actions: [...acts, { type: "add_item", itemId: DORADOS_ID, quantity: 1, modifiers: mods, readback: `tacos dorados${meat ? " " + meat : ""}` }] };
  return changed ? { ...r, actions: acts } : r;
}
/** Live: "two Mexican Cokes" adds that many Coca Colas (glass). Staff ASR "Mexican cooks" is not this turn. */
export function liveMexicanCoke(r: any, input: any) {
  const n = mexicanCokeQty([{ speaker: "caller", text: String(input?.transcript || "") }]);
  if (!n) return r;
  const acts: any[] = Array.isArray(r?.actions) ? r.actions.map((a: any) => ({ ...a })) : [];
  const cart: any[] = input?.cart || [];
  const have = [...cart, ...acts.filter((a) => a?.type === "add_item")].filter((l) => /coca/i.test(String(l.itemId))).reduce((s, l) => s + (Number(l.quantity) || 1), 0);
  if (have >= n) {
    let changed = false;
    for (const a of acts) if (a?.type === "add_item" && /coca/i.test(String(a.itemId))) { a.readback = input?.language === "es" ? "Coca Cola de vidrio" : "Coca Cola (glass bottle)"; changed = true; }
    return changed ? { ...r, actions: acts } : r;
  }
  return { ...r, actions: [...acts, { type: "add_item", itemId: COCA_ID, quantity: n - have, modifiers: [], readback: input?.language === "es" ? "Coca Cola de vidrio" : "Coca Cola (glass bottle)" }] };
}

// alvaro1: enchiladas "con todo" / "rojas" are the dish and its $0 toppings, not a paid salsa cup.
// A gordita "chicharrón" clarifier (duro vs prensado), the caller's "sí, de prensado", staff "¿prensado?",
// and an affirmed recap "gordita de prensado" commit the gordita. A tostada started and abandoned for
// enchiladas does not stay on the ticket. Not a one-call special case.
const GORDITA_ID = "sq-gordita-M647RE";
const NOT_GORDITA = /\b(?:quesadillas?|tacos?|tortas?|burritos?|doradas?|sopes?|huaraches?|enchiladas?|tostadas?|menudos?|po[sz]oles?)\b/;
const YES_LEAD = /^(?:ah |eh |ok(?:ey)? |bueno |pues )*(?:s[ií]|yes|claro|aja|correcto|exacto)\b/;
function liveTurns(input: any): Turn[] {
  const hist: Turn[] = (input?.history || []).map((h: any) => ({ speaker: h.role === "assistant" || h.speaker === "staff" ? "staff" : "caller", text: String(h.text || "") }));
  const tx = String(input?.transcript || "");
  return tx ? [...hist, { speaker: "caller", text: tx }] : hist;
}
/** Joined speech that decides enchilada salsa vs con todo (caller words, plus a staff "con todas" the caller accepted). */
export function enchiladaSpoken(turns: Turn[]): string {
  const bits: string[] = [];
  for (let i = 0; i < turns.length; i++) {
    const p = plain(turns[i].text);
    if (/\benchiladas?\b/.test(p) || /\bcon todo\b|\bwith everything\b/.test(p)) bits.push(turns[i].text);
    if (turns[i].speaker === "staff" && /\bcon todas\b/.test(p) && /\benchilad/.test(p)) {
      const nxt = turns.slice(i + 1).find((t) => t.speaker === "caller");
      if (nxt && YES_LEAD.test(plain(nxt.text))) bits.push("con todo");
    }
  }
  return bits.join(". ");
}
/** Drop unasked salsa and, when "con todo" was accepted, add the item's free standard toppings. */
export function applyEnchiladaConTodo(cart: any[], turns: Turn[], menu: any[] = []): boolean {
  if (!Array.isArray(cart) || !Array.isArray(turns)) return false;
  const said = enchiladaSpoken(turns);
  if (!/\benchilad/.test(plain(said))) return false;
  let changed = false;
  for (const l of cart) {
    if (!/enchilad/i.test(String(l?.itemId || ""))) continue;
    const item = (menu || []).find((m: any) => m.id === l.itemId) || { id: l.itemId, name: l.itemId };
    const mods = fixEnchiladaSpokenMods(l.modifiers, item, said);
    if (!mods) continue;
    l.modifiers = mods; changed = true;
  }
  return changed;
}
function callerOrderedGordita(turns: Turn[]): boolean {
  return turns.some((t) => t.speaker === "caller" && /\bgorditas?\b/.test(plain(t.text)) && !isAvailabilityAsk(t.text));
}
function gorditaQty(turns: Turn[]): number {
  let n = 1;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const m = plain(t.text).match(new RegExp(String.raw`\b(${NUMW})\s+gorditas?\b`));
    if (m && !/^un/.test(m[1])) n = Math.max(n, numOf(m[1]) || n);
  }
  return n || 1;
}
/** prensado or duro once a gordita chicharrón order is clarified or recapped. null while it is still open or never a gordita. */
export function gorditaChicharronMeat(turns: Turn[]): "prensado" | "duro" | null {
  if (!Array.isArray(turns) || !callerOrderedGordita(turns)) return null;
  let open = false;
  let meat: "prensado" | "duro" | null = null;
  const style = (p: string): "prensado" | "duro" | null => {
    if (NOT_GORDITA.test(p) && !/\bgorditas?\b/.test(p)) return null;
    if (/\bprensad/.test(p)) return "prensado";
    if (/\b(?:del?\s+)?duro\b|\bpork rinds?\b/.test(p) && /\b(?:chicharron|gordita|duro|prensad)\b/.test(p)) return "duro";
    return null;
  };
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i], p = plain(t.text);
    if (t.speaker === "caller" && /\bgorditas?\b/.test(p) && /\bchicharron\b/.test(p)) {
      open = true;
      meat = style(p) || meat;
    }
    if (!open) continue;
    if (t.speaker === "caller") {
      const picked = style(p);
      if (picked) meat = picked;
      if (/\b(?:quita|ya no|mejor no)\b/.test(p) && /\bgordita\b/.test(p)) return null;
    }
    if (t.speaker !== "staff" || !/\bprensad|\bduro\b|\bchicharron\b/.test(p) || !/\bgordita|chicharron|prensad/.test(p)) continue;
    const nxt = turns.slice(i + 1).find((u) => u.speaker === "caller");
    const a = plain(nxt?.text || "");
    const both = /\bduro\b/.test(p) && /\bprensad/.test(p);
    if (both) { const picked = style(a); if (picked) meat = picked; continue; }
    if (/\bprensad/.test(p) && (YES_LEAD.test(a) || /\bprensad/.test(a))) meat = "prensado";
    else if (/\bduro\b/.test(p) && (YES_LEAD.test(a) || /\bduro\b/.test(a)) && !/\bprensad/.test(a)) meat = "duro";
  }
  return meat;
}
function gorditaHasMeat(rows: any[], meat: string): boolean {
  return rows.some((l) => /gordita/i.test(String(l?.itemId || "")) && (l.modifiers || []).some((m: any) => new RegExp(meat, "i").test(plain(String(m?.option || "")))));
}
function gorditaMods(meat: "prensado" | "duro", menu: any[]): any[] {
  const want = meat === "prensado" ? /prensado|spicy pork/i : /\bduro\b|pork rinds/i;
  let shell: any = null, meatOpt: any = null, shellStep = "(A) Gordita Options", meatStep = "(B) Q Carnes / Meats";
  for (const item of menu || []) {
    if (!/gordita/i.test(`${item?.id || ""} ${item?.name || ""}`)) continue;
    for (const g of item.modifierGroups || []) for (const o of g.options || []) {
      const name = typeof o === "string" ? o : o.name;
      if (/\(GD\)|\bGordita\b/.test(String(name)) && !/queso/i.test(String(name))) { shell = name; shellStep = g.name; }
      if (want.test(String(name)) && !/\bextra\b/i.test(String(name))) { meatOpt = name; meatStep = g.name; }
    }
  }
  return [
    { step: shellStep, option: shell || "(GD) Gordita" },
    { step: meatStep, option: meatOpt || (meat === "prensado" ? "Prensado / Spicy Pork" : "Duro / Pork Rinds") },
  ];
}
function gorditaItemId(menu: any[]): string {
  const hit = (menu || []).find((m: any) => /^sq-gordita-/i.test(String(m?.id || "")) && !/queso/i.test(String(m?.id || "")));
  return hit?.id || GORDITA_ID;
}
/** Commit the clarified gordita when the model left actions empty. A quesadilla/taco "prensado" is not a gordita. */
export function applyGorditaChicharron(cart: any[], turns: Turn[], menu: any[] = []): boolean {
  if (!Array.isArray(cart) || !Array.isArray(turns)) return false;
  const meat = gorditaChicharronMeat(turns);
  if (!meat || gorditaHasMeat(cart, meat)) return false;
  if ((menu || []).length && !(menu || []).some((m: any) => /gordita/i.test(`${m?.id || ""} ${m?.name || ""}`))) return false;
  const n = gorditaQty(turns);
  cart.push({ itemId: gorditaItemId(menu), quantity: n, modifiers: gorditaMods(meat, menu), readback: `${n} gordita ${meat}` });
  return true;
}
/** "unas tostadas, agrega unas" then enchiladas — the tostada was abandoned mid-utterance. A finished tostada order stays. */
export function dropAbandonedTostadas(cart: any[], turns: Turn[]): boolean {
  if (!Array.isArray(cart) || !cart.some((l) => /tostad/i.test(String(l?.itemId || "")))) return false;
  let abandoned = false, finished = false;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "caller") continue;
    const p = plain(turns[i].text);
    if (!/\btostadas?\b/.test(p)) continue;
    const filling = /\btostadas?\s+de\s+[a-z]{3,}\b/.test(p);
    const trailing = /\b(?:agrega|y)\s+unas?\s*$/.test(p);
    const nxt = turns.slice(i + 1).find((t) => t.speaker === "caller");
    // Only an unfinished tostada ("…unas tostadas, agrega unas") that the next breath replaces with enchiladas.
    if ((!filling || trailing) && nxt && /\benchiladas?\b/.test(plain(nxt.text))) abandoned = true;
    else if (filling) finished = true;
  }
  const recap = turns.some((t) => t.speaker === "staff" && /\btostadas?\b/.test(plain(t.text)) && /\b(?:tengo|seria|serian|le pongo)\b/.test(plain(t.text)) && !/\?/.test(t.text));
  if (!abandoned || finished || recap) return false;
  let changed = false;
  for (let i = cart.length - 1; i >= 0; i--) if (/tostad/i.test(String(cart[i].itemId))) { cart.splice(i, 1); changed = true; }
  return changed;
}
export function liveEnchiladaConTodo(r: any, input: any) {
  const turns = liveTurns(input);
  const said = enchiladaSpoken(turns);
  if (!/\benchilad/.test(plain(said))) return r;
  const menu: any[] = input?.resolverMenu || input?.menu || [];
  const acts: any[] = Array.isArray(r?.actions) ? r.actions.map((a: any) => ({ ...a, modifiers: a.modifiers ? a.modifiers.map((m: any) => ({ ...m })) : a.modifiers })) : [];
  let changed = false;
  const touch = (row: any) => {
    const item = menu.find((m: any) => m.id === row.itemId) || { id: row.itemId, name: row.itemId };
    const mods = fixEnchiladaSpokenMods(row.modifiers, item, said);
    if (!mods) return false;
    row.modifiers = mods; changed = true; return true;
  };
  for (const a of acts) if (a?.type === "add_item" || a?.type === "update_item") touch(a);
  for (const l of input?.cart || []) {
    if (!/enchilad/i.test(String(l?.itemId || ""))) continue;
    if (acts.some((a) => a.itemId === l.itemId && (a.type === "add_item" || a.type === "update_item"))) continue;
    const upd: any = { type: "update_item", itemId: l.itemId, quantity: l.quantity || 1, modifiers: (l.modifiers || []).map((m: any) => ({ ...m })) };
    if (touch(upd)) acts.push(upd);
  }
  return changed ? { ...r, actions: acts } : r;
}
export function liveGorditaChicharron(r: any, input: any) {
  const turns = liveTurns(input);
  const meat = gorditaChicharronMeat(turns);
  if (!meat) return r;
  const menu: any[] = input?.resolverMenu || input?.menu || [];
  const acts: any[] = Array.isArray(r?.actions) ? [...r.actions] : [];
  const rows = [...(input?.cart || []), ...acts.filter((a) => a?.type === "add_item" || a?.type === "update_item")];
  if (gorditaHasMeat(rows, meat)) return r;
  if (menu.length && !menu.some((m: any) => /gordita/i.test(`${m?.id || ""} ${m?.name || ""}`))) return r;
  const n = gorditaQty(turns);
  return { ...r, actions: [...acts, { type: "add_item", itemId: gorditaItemId(menu), quantity: n, modifiers: gorditaMods(meat, menu), readback: `${n} gordita ${meat}` }] };
}

// cesar1: "dos tacos de bistec chorizo" / "bistec y chorizo" is qty 2 with BOTH meats on each taco.
// A counted split ("dos de bistec y dos de chorizo", "uno de X y uno de Y") stays separate lines.
// A meat said only on another dish (gordita prensado) is not copied onto the tacos.
const COMP_FAM = "gorditas?|tacos?|quesadillas?|tortas?|burritos?|sopes?";
const COMP_NUM = "\\d+|una?|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|one|two|three|four|five|six";
function compFam(w: string): string | null {
  if (/^tacos?$/.test(w)) return "taco";
  if (/^gorditas?$/.test(w)) return "gordita";
  if (/^quesadillas?$/.test(w)) return "quesadilla";
  if (/^tortas?$/.test(w)) return "torta";
  if (/^burritos?$/.test(w)) return "burrito";
  if (/^sopes?$/.test(w)) return "sope";
  return null;
}
function famOfId(id: string): string | null {
  const s = String(id || "");
  if (/^sq-taco-/.test(s)) return "taco";
  if (/^sq-gordita-/.test(s) && !/queso/.test(s)) return "gordita";
  if (/^sq-quesadilla-/.test(s)) return "quesadilla";
  if (/^sq-torta-/.test(s)) return "torta";
  if (/^sq-burrito-/.test(s)) return "burrito";
  if (/^sq-sope/.test(s)) return "sope";
  return null;
}
function compPlain(text: string): string {
  return plain(text).replace(/\bchicharron\s+prensado\b/g, "prensado").replace(/\bchicharron\s+duro\b/g, "duro");
}
function lineMeatKeys(l: any): string[] {
  const out: string[] = [];
  for (const m of l?.modifiers || []) {
    if (!/carne|meat/i.test(String(m.step)) || /extra|salsa/i.test(String(m.step))) continue;
    const k = meatIn(plain(String(m.option)));
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}
/** "N tacos de bistec y chorizo" / "N tacos de bistec chorizo" / "N tacos de bistec con chorizo". Not "N de A y M de B". */
export function companionMeatOrders(text: string): Array<{ fam: string; qty: number; meats: string[] }> {
  const p = compPlain(text);
  if (meatSplitCounts(text).length >= 2) return [];
  const re = new RegExp(`\\b(${COMP_NUM})\\s+(${COMP_FAM})\\b(?:\\s+(?:de\\s+)?(?:taquer\\w*|comal|harina|street|normal\\w*)){0,3}\\s+de\\s+([a-z]+(?:\\s+[a-z]+)?)(?:\\s+(?:y|con|and)\\s+|\\s+)([a-z]+(?:\\s+[a-z]+)?)\\b`, "g");
  const out: Array<{ fam: string; qty: number; meats: string[] }> = [];
  for (const m of p.matchAll(re)) {
    const fam = compFam(m[2]); const qty = numOf(m[1]);
    if (!fam || !qty) continue;
    if (new RegExp(`^(?:${COMP_NUM})\\b`).test(m[4])) continue;
    const a = meatIn(m[3]); const b = meatIn(m[4]);
    if (!a || !b || a === b) continue;
    out.push({ fam, qty, meats: [a, b] });
  }
  return out;
}
function meatsSaidForDish(turns: Turn[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (fam: string, meat: string) => { if (!map.has(fam)) map.set(fam, new Set()); map.get(fam)!.add(meat); };
  const re = new RegExp(`\\b(${COMP_NUM})\\s+(${COMP_FAM})\\b(?:\\s+[a-z]+){0,5}?\\s+de\\s+([a-z]+(?:\\s+[a-z]+)?)`, "g");
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    let p = compPlain(t.text);
    const rw = p.match(/\bno\b([\s\S]*)$/);
    if (rw && meatIn(rw[1] || "")) p = rw[1];
    for (const m of p.matchAll(re)) {
      const fam = compFam(m[2]); const meat = meatIn(m[3]);
      if (!fam || !meat) continue;
      add(fam, meat);
      const after = p.slice((m.index || 0) + m[0].length);
      if (new RegExp(`^\\s+(?:y\\s+|and\\s+)?(?:${COMP_NUM})\\b`).test(after)) continue;
      const c = after.match(/^(?:\s+(?:y|con|and)\s+|\s+)([a-z]+(?:\s+[a-z]+)?)/);
      const m2 = c && !new RegExp(`^(?:${COMP_NUM})\\b`).test(c[1]) ? meatIn(c[1]) : null;
      if (m2 && m2 !== meat) add(fam, m2);
    }
    for (const o of companionMeatOrders(t.text)) for (const meat of o.meats) add(o.fam, meat);
  }
  return map;
}
function countedSplitFor(turns: Turn[], fam: string): boolean {
  const word = new RegExp(`\\b${fam}s?\\b`);
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "caller" || meatSplitCounts(turns[i].text).length < 2) continue;
    const window = turns.slice(Math.max(0, i - 6), i + 1).map((t) => plain(t.text)).join(" ");
    if (word.test(window)) return true;
  }
  return false;
}
function meatModFor(menu: any[], itemId: string, key: string): { step: string; option: string } | null {
  const item = (menu || []).find((m: any) => m.id === itemId);
  for (const g of item?.modifierGroups || []) {
    if (!/carne|meat/i.test(String(g.name)) || /extra/i.test(String(g.name))) continue;
    const opt = (g.options || []).map(oname).find((o: string) => meatIn(plain(o)) === key);
    if (opt) return { step: g.name, option: opt };
  }
  const label = MEAT_LABEL[key];
  if (!label) return null;
  const step = famOfId(itemId) === "taco" ? "(B) T Carnes / Meats Opciones" : "(B) Q Carnes / Meats";
  return { step, option: label };
}
/** Both uncounted meats land on each of the N items. A meat spoken only for another dish is taken off this one. */
export function applyCompanionMeats(cart: any[], turns: Turn[], menu: any[] = []): boolean {
  if (!Array.isArray(cart) || !Array.isArray(turns)) return false;
  let changed = false;
  const said = meatsSaidForDish(turns);
  const comps = new Map<string, { fam: string; qty: number; meats: string[] }>();
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    for (const o of companionMeatOrders(t.text)) comps.set(o.fam, o);
  }
  // Only a dish the caller ordered as one pair ("N tacos de bistec y chorizo") can lose a meat
  // that was said for a different dish. A chorizo quesadilla stays when chorizo tacos were also ordered.
  for (const comp of comps.values()) {
    for (let i = cart.length - 1; i >= 0; i--) {
      if (famOfId(cart[i].itemId) !== comp.fam) continue;
      const keys = lineMeatKeys(cart[i]);
      if (!keys.length || keys.some((m) => comp.meats.includes(m))) continue;
      const carried = keys.some((m) => [...said.entries()].some(([f, set]) => f !== comp.fam && set.has(m)));
      if (!carried) continue;
      cart.splice(i, 1); changed = true;
    }
  }
  for (const comp of comps.values()) {
    if (countedSplitFor(turns, comp.fam)) continue;
    const lines = cart.filter((l) => famOfId(l.itemId) === comp.fam);
    const touched = lines.filter((l) => { const ms = lineMeatKeys(l); return ms.length > 0 && ms.every((m) => comp.meats.includes(m)); });
    if (!touched.length) continue;
    const already = touched.filter((l) => {
      const ms = lineMeatKeys(l);
      return comp.meats.every((m) => ms.includes(m)) && ms.length === comp.meats.length && (Number(l.quantity) || 1) === comp.qty;
    });
    if (already.length === 1 && touched.length === 1) continue;
    const keep = touched[0];
    const meatMods = comp.meats.map((k) => meatModFor(menu, keep.itemId, k));
    if (meatMods.some((m) => !m)) continue;
    const nonMeat = (keep.modifiers || []).filter((m: any) => {
      const k = meatIn(plain(String(m.option)));
      return !(k && /carne|meat/i.test(String(m.step)) && !/extra|salsa/i.test(String(m.step)));
    });
    keep.quantity = comp.qty;
    keep.modifiers = [...nonMeat, ...meatMods];
    keep.readback = `${comp.qty} ${comp.fam} ${comp.meats.join(" y ")}`;
    for (const l of touched.slice(1)) { const at = cart.indexOf(l); if (at >= 0) cart.splice(at, 1); }
    changed = true;
  }
  return changed;
}
