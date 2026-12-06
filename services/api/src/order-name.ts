import { stripNameFillers, NAME_FILLER } from "./caller-memory.js";
import { frozenPhoneMenu } from "./phone-menu.js";
import { YES_NAME as YES } from "./order-lexicon.js";
// ordername1: the name on each phone order. Elvi asks before wrapping up ("¿A nombre de quién?") or lightly confirms a
// saved one ("¿Sigue a nombre de X?"), accepts corrections, and the name goes on the Square order + caller memory as an
// Elvi-heard name (staff-entered names always win). Listen-only calls: pulled from the staff's "¿a nombre de quién?".
import { HONORIFIC, cleanFullName, cleanFirstName, planCallerName, saveCallerName, savedCallerName, onNameSaved } from "./caller-memory.js";
import { addressesIn } from "./delivery.js";

type Lang = "es" | "en";
export const ASK_NAME = { es: "¿A nombre de quién?", en: "What name for the order?" } as const;
export const confirmNameText = (lang: Lang, first: string) => (lang === "en" ? `Still under ${first}?` : `¿Sigue a nombre de ${first}?`);
export const nameAckText = (lang: Lang, first: string) =>
  lang === "en" ? `Thanks, ${first}. Review your order and check out when you're ready.` : `Gracias, ${first}. Revisa tu orden y cuando estés listo, pasa a pagar.`;
/** Elvi's last reply was a name question → "ask" or "confirm" (with the name confirmed). */
export function nameQuestionIn(reply: string): { kind: "ask" } | { kind: "confirm"; name: string } | null {
  const r = String(reply || "").trim();
  if (/(¿A nombre de quién\?|What name for the order\?)\s*$/.test(r)) return { kind: "ask" };
  const m = r.match(/(?:¿Sigue a nombre de|Still under)\s+([^?]+)\?\s*$/u);
  return m ? { kind: "confirm", name: m[1].trim() } : null;
}
const NO = /^\s*(no|nop|nope)(?![\p{L}])/iu;
const LEAD = /^(?:[\s,.!]*(?:no|nop|nope|s[ií]|yes|yeah|ok(?:ey|ay)?|bueno|pues|este|um+|eh+|ah+|mm+|perd[oó]n|sorry|de|del)\b)*[\s,.!]*/iu;
const PHRASE = /(?<![\p{L}])(?:(?:es\s+|est[aá]\s+|sigue\s+)?al?\s+nombre\s+de|mi\s+nombre\s+es|me\s+llamo|soy|es\s+para|para|ponle|p[oó]ngalo\s+a|it'?s\s+under|under(?:\s+the\s+name)?|put\s+it\s+under|my\s+name\s+is|i'?m|it'?s|es)\s+/iu;
const TAIL = /[\s,.!]*(?:gracias|thanks?|thank you|por favor|please)?[\s.!?]*$/iu;
/** A name in a short answer ("Ana", "a nombre de Ana López", "no, es Luis"). Null for yes/no or junk. */
// name3p1: third-person name inside a longer answer ("es una señora que trabaja conmigo, se llama Ana.")
const THIRD = /(?<![\p{L}])(?:se\s+llama|(?:her|his|the)\s+name\s+is|el\s+nombre\s+es)\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/gu;
/** name3p2: the name in a third-person answer ("se llama Ana") — for the order only, never the caller's record. */
export function thirdPersonName(text: string): string | null {
  const s = String(text || "");
  const th = [...s.matchAll(THIRD)].pop();
  if (th && !NOT_NAMES.test(th[1].split(" ")[0])) return cleanFullName(th[1]) || null;
  // name3p3 / luis1 / shannon1 (Carlos via Auditor): "para Luis" / "for Shannon" / "la va a recoger" /
  // "Shannon is picking up" → Square ticket/pickup name ONLY — never caller contact identity.
  const pick = s.match(/(?<![\p{L}])(?:(?:es\s+)?para\s+|(?:it'?s\s+)?for\s+|la\s+va\s+a\s+recoger(?:\s+(?:el|la|un[oa]?))?\s+|lo\s+recoge\s+|la\s+recoge\s+|picking\s+up\s+(?:under\s+|for\s+)?|pickup\s+(?:under\s+|for\s+)?|under\s+(?:the\s+name\s+)?)(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/iu);
  if (pick && !/^(llevar|hoy|ma[nñ]ana|ahora|recoger|pickup|entrega|domicilio|pedido|orden|un|una|el|la|los|las|mi|tu|su|unos?|unas?|me|here|pickup|tonight|today|tomorrow)\b/iu.test(pick[1]) && !NOT_NAMES.test(pick[1].split(" ")[0]))
    return cleanFullName(pick[1]) || null;
  const pickBy = s.match(/(?<![\p{L}])(\p{Lu}[\p{L}'-]+)(?:\s+\p{Lu}[\p{L}'-]+)?\s+(?:is|will\s+(?:be\s+)?)\s+(?:picking\s+up|coming\s+(?:by|in)\s+for\s+(?:it|the\s+order))/u);
  if (pickBy && !NOT_NAMES.test(pickBy[1]) ) return cleanFullName(pickBy[1]) || null;
  // luis7895 (Carlos 10/24): "De Luis." after ¿nombre de quién? is the customer — NOT third-person.
  // Pickup-only stays para/for/recoger/picking-up above.
  // jorge1: "Jorge va a pasar por ellos" / "va a pasar por ellos" = pickup/ticket only
  const passBy = s.match(/(?<![\p{L}])(\p{Lu}[\p{L}'-]+)(?:\s+\p{Lu}[\p{L}'-]+)?\s+va\s+a\s+pasar\s+por\b/u);
  if (passBy && !NOT_NAMES.test(passBy[1])) return cleanFullName(passBy[1]) || null;
  if (/\bva\s+a\s+pasar\s+por\b/iu.test(s)) {
    const named = s.match(/(?:a\s+nombre\s+de|para)\s+(\p{Lu}[\p{L}'-]+)/u);
    if (named && !NOT_NAMES.test(named[1])) return cleanFullName(named[1]) || null;
  }
  // juana1: "soy la mamá de Yasmín… siempre pongo el de Yasmín… de Yasmín Miranda"
  {
    const mama = s.match(/\b(?:mam[aá]|mama)\s+de\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u)
      || s.match(/\bsiempre\s+pongo\s+el\s+de\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u)
      // not "a/al nombre de First Last" (self / ticket ask answer — ordername1 Alfa Bravo)
      || s.match(/(?<!nombre\s)\bde\s+(\p{Lu}[\p{L}'-]+\s+\p{Lu}[\p{L}'-]+)\b/u); // "de Yasmín Miranda"
    if (mama && !NOT_NAMES.test(mama[1].split(" ")[0])) {
      const n = cleanFullName(mama[1]);
      if (n) return n;
    }
  }
  // josePickup1 (CAfa0e72): "sería nombre de José" / "el nombre sería de José" = pickup/ticket only (not "a nombre de" = self)
  // ca7bae57: "Eso sería nombre Ronald" (no "de") — still pickup/ticket name
  {
    const sn = s.match(/\bser[ií]a\s+(?:el\s+)?nombre\s+(?:de\s+)?(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u)
      || s.match(/\b(?:el\s+)?nombre\s+ser[ií]a\s+(?:de\s+)?(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u);
    if (sn && !NOT_NAMES.test(sn[1].split(" ")[0])) {
      const n = cleanFullName(sn[1]);
      if (n) return n;
    }
  }
  return null;
}
const orderOnly = new Map<string, number>(); // folded first name → marked-at ms
const foldName = (n: string) => (cleanFirstName(n) || n).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const NUMBER_WORD = /^(?:un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|veinte|treinta|cuarenta|cincuenta|cien|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty)$/;
/** A number, a request-verb form, a closing, or an affirmation. Not a list of one call's words. */
export function isRejectedNameToken(word: string): boolean {
  const token = foldName(word).replace(/[^a-z0-9]/g, "");
  if (!token) return true;
  if (/^\d+$/.test(token) || NUMBER_WORD.test(token) || isNumberName(token)) return true;
  if (/^(?:quier(?:o|es|e|en|emos)|quisier(?:a|as|an|amos)|necesit(?:o|as|a|an|amos)|pid(?:o|es|e|en|emos)|pong(?:o|as|a|an|amos|ame|ale)|pon(?:er|me|ga|gas|le)|dame|deme|danos|mand(?:o|as|a|an|ame|ar)|tra(?:e|es|en|eme)|traig(?:o|as|a|an|ame)|teng(?:o|as|amos)|tien(?:e|es|en)|pued(?:o|es|e|en|a)|podemos|podr(?:ia|ias)|gust(?:a|an|aria)|orden(?:o|as|a|ar|en)|hag(?:o|as|a|an)|haz(?:me|lo)?|want(?:s|ed)?|need(?:s|ed)?|give|gimme|gets?)$/.test(token)) return true;
  if (/^(?:bye|adios|chao|ciao|gracias|thanks|luego)$/.test(token)) return true;
  if (/^(?:ok|okay|aja|wow|yay|ay|uy|oh|ah|eh|um|bueno|perfecto|claro|sale|andale|orale|listo|vale|sip)$/.test(token)) return true;
  if (/^(?:any|whatever|either|neither)$/.test(token)) return true;
  return false;
}
/** "Tres Tacos" / "Two Tacos" / "4 burritos": a count, whatever the number. */
export function isCountName(name: string): boolean {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length < 2 || parts.length > 3) return false;
  const first = parts[0].replace(/[.,!?¡¿]+/g, "");
  const second = parts[1].replace(/[.,!?¡¿]+/g, "");
  if (!(/^\d+$/.test(first) || NUMBER_WORD.test(foldName(first).replace(/[^a-z]/g, "")))) return false;
  return parts.length === 2 || /^(?:de|of)$/i.test(second);
}
function givenNameIn(text: string): string | null {
  for (const word of String(text || "").match(/\p{Lu}[\p{L}'-]{2,}/gu) || []) {
    if (isRejectedNameToken(word) || NOT_NAMES.test(word) || isOrderWord(word) || isCountName(word)) continue;
    const cleaned = cleanFirstName(word);
    if (cleaned && !isRejectedNameToken(cleaned)) return cleaned;
  }
  return null;
}
export function markOrderOnlyName(name: string, now = Date.now()) { orderOnly.set(foldName(name), now); }
export function isOrderOnlyName(name: string, now = Date.now()): boolean { const t = orderOnly.get(foldName(name)); return t != null && now - t < 30 * 60_000; }
const CLOSING_LEAD = /^[\s,.!]*(?:(?:no|nope|nah|yes|yeah|ok(?:ay)?|um+|uh+)[\s,.!]+)*(?:that(?:'|’|\s)?s\s+(?:all|it|everything)|that(?:'|’)?ll\s+be\s+(?:all|it)|that\s+will\s+be\s+(?:all|it)|that\s+is\s+(?:all|it)|(?:eso\s+)?(?:es|ser[ií]a|ser[aá])\s+todo|nothing\s+else|nada\s+m[aá]s)(?:\s+for\s+(?:now|me|today))?(?:\s*,?\s*(?:thanks?|thank\s+you|gracias))?[\s,.!]*/iu;
const CLOSING_WORD = /^(?:that(?:'|’)?s?|thats|that'll|all|it|everything|todo)(?:\s+(?:s|all|it|be))*\s*[.!]?$/iu;
export function nameFromAnswer(text: string): string | null {
  const corrected = String(text || "").match(/\b(?:perd[oó]n(?:eme)?|sorry)\b[,:\s]+(.+)$/iu)
    || String(text || "").match(/\b\p{Lu}[\p{L}'’-]*\s*,\s*no\b[,:\s]+(.+)$/iu);
  if (corrected && /\p{Lu}/u.test(corrected[1])) text = corrected[1];
  {
    const caps = [...String(text).matchAll(/\p{Lu}[\p{L}'’-]+/gu)].map((hit) => hit[0]);
    const longer = caps.find((word, index) => index > 0 && caps.slice(0, index).some((earlier) => word.length > earlier.length && word.toLowerCase().startsWith(earlier.toLowerCase())));
    if (longer && !NOT_NAMES.test(longer) && !NOT_NAME.test(longer) && !isRejectedNameToken(longer)) {
      const kept = cleanFullName(longer);
      if (kept) return kept;
    }
  }
  // A topping question ("lo que le ponen") and a phone-number answer are not names.
  if (/\b(?:lo\s+que\s+(?:le|se)\s+ponen|qu[eé]\s+(?:es\s+)?lo\s+que\s+le\s+ponen|what\s+(?:do\s+)?(?:you|they)\s+put)\b/iu.test(text)) return null;
  if (/\b(?:tel[eé]fonos?|telephones?|phone\s+numbers?|n[uú]mero\s+de\s+tel[eé]fono)\b/iu.test(text) && !/\b(?:me\s+llamo|mi\s+nombre\s+es|a\s+nombre\s+de|soy)\b/iu.test(text)) return null;
  if (/\b(?:no problem|see you soon|thank you(?:\s+so much)?|can i do|dos\s+ni[nñ]os|two\s+kids)\b/iu.test(text) && !/\b(?:soy|me\s+llamo|mi\s+nombre|a\s+nombre\s+de)\b/iu.test(text)) return null;
  if (/^\s*(?:cocina\s+elvis|absolutely|as[ií]|buenas?|excited|okay|ok|bueno|[aá]ndale)[.!]?\s*$/iu.test(text)) return null;
  {
    if (isCountName(text)) return null;
    const tokens = String(text || "").trim().split(/\s+/);
    const lead = tokens[0]?.replace(/[.,!?¡¿]+/g, "") || "";
    if (lead && tokens.length <= 4 && isRejectedNameToken(lead) && !/\b(?:soy|me\s+llamo|mi\s+nombre|a\s+nombre\s+de)\b/iu.test(text)) return givenNameIn(text);
  }
  if (/\b(?:so\s+)?excited\b/iu.test(text) && !/\b(?:soy|llamo|nombre)\b/iu.test(text)) return null;
  if (/^\s*\+?\d[\d\s().-]{6,}\s*$/.test(String(text || ""))) return null;
  let s = String(text || "").trim();
  // josh3 (CA1fb72332): "No, that's all." / "That s all" / "that'll be all" is a closing, never a name; "that's all. Josh." → Josh
  { const t = s.replace(CLOSING_LEAD, "").trim(); const closed = t !== s;
    if (closed) { if (!/\p{L}/u.test(t)) return null; s = t; }
    if (CLOSING_WORD.test(s)) return null;
    const first = s.match(/^(\p{Lu}[\p{L}'’-]+)[.!]\s+\p{L}/u);
    if (closed && first && !NOT_NAMES.test(first[1]) && !NOT_NAME.test(first[1]) && !CLOSING_WORD.test(first[1]) && !/^(?:oh|okay|ok|well|so|and|yes|yeah|no|sorry|hi|hello|hey|thanks?)$/i.test(first[1])) { const n = cleanFullName(first[1]); if (n) return n; } }
  // felipe1 (CA2adaa5): "Ah, nombre de Felipe" → Felipe (never "Nombre De Felipe")
  let fromNombreLead = false;
  { const t = s.replace(NOMBRE_LEAD, ""); if (t !== s && /\p{L}/u.test(t)) { fromNombreLead = true; s = t; } }
  // joel1: spelled letters beat everything else in the answer ("J O E L" → Joel, not Joey)
  {
    const sp = nameFromSpelledLetters(s);
    if (sp) return sp;
  }
  // luke1 (CA661a30): "Mi español es muy mal" / bare "muy mal" — phrase junk, never a name
  if (/\bmi\s+espa[nñ]ol\b/iu.test(s) || /^\s*muy\s+mal\s*[.!]?\s*$/iu.test(s) || /\bes\s+muy\s+mal\b/iu.test(s)) return null;
  if (introLeads(s) && !introName(s)) {
    const rest = s.replace(/^(?:(?:hi|hey|hello|hola|ah|oh|um|uh|yeah|yes|yep|ok(?:ay)?|bueno|pues|este|s[ií]|no|nop)[,.\s]+)*(?:this\s+is|it'?s|es)\s+/iu, "");
    if (!/\p{Lu}[\p{L}'’-]+/u.test(rest)) return null;
  }
  // cabedeb7: trailing "I'm just" / bare Just — never order_name (same junk as And/Dale)
  if (/\bi['’]?m\s+just\b/iu.test(s) || /^\s*just\s*[.!,]?\s*$/iu.test(s)) return null;
  // daryl1 / shannon1 class: "it's for Daryl" / "for Shannon" / "para Luis" → bare name (never "For Daryl")
  {
    const tp = thirdPersonName(s);
    if (tp) return tp;
  }
  const th = [...s.matchAll(THIRD)].pop();
  if (th && !NOT_NAMES.test(th[1].split(" ")[0])) { const n = cleanFullName(th[1]); if (n) return n; }
  // josePickup1: "sería nombre de José" must yield José (thirdPersonName marks pickupOnly)
  {
    const sn = s.match(/\bser[ií]a\s+(?:el\s+)?nombre\s+de\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u)
      || s.match(/\b(?:el\s+)?nombre\s+ser[ií]a\s+(?:de\s+)?(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u);
    if (sn && !NOT_NAMES.test(sn[1].split(" ")[0])) { const n = cleanFullName(sn[1]); if (n) return n; }
  }
  // jesus1: "¿Ves, Jesús, por favor?" / "Ves, Jesús" — strip discourse filler before the real name
  s = s.replace(/^\s*[¿¡]?\s*(?:ves|vea|mira|oye|oiga|diga|dime|d[ií]game)\s*[,.]?\s+/iu, "");
  // Soft request with a name: "¿Jesús, por favor?" (after Ves strip) is an answer; bare ¿Guino? stays a question (gino1)
  {
    const soft = s.match(/^\s*¿\s*([\p{Lu}][\p{L}'-]+(?:\s+[\p{Lu}][\p{L}'-]+)?)\s*,?\s*(?:por\s+favor|please)\s*\?\s*$/u);
    if (soft && !NOT_NAMES.test(soft[1].split(" ")[0])) { const n = cleanFullName(soft[1]); if (n) return n; }
  }
  if (/[¿?]/.test(s)) {
    const head = s.split(/[¿?]/u)[0];
    const who = [...head.matchAll(/\p{Lu}[\p{L}'’-]+/gu)].map((hit) => hit[0]).filter((word) => !NOT_NAMES.test(word) && !NOT_NAME.test(word) && !isRejectedNameToken(word) && !isNumberName(word));
    const headWords = head.trim().split(/\s+/).filter(Boolean);
    if (who.length === 1 && headWords.length <= 3 && !isCloseFoodStt(who[0]) && !isUnresolvedFoodName(who[0])) { const n = cleanFullName(who[0]); if (n) return n; }
  }
  if (/^\s*¿[^?]*\?\s*$/u.test(s)) return null; // name3p1/gino1: a name question (¿Guino?) is not a name answer
  // jorge1: price/time questions must never become a name ("Okey, ¿cuánto sería?" → junk "Ey Cuánto Sería")
  if (/\b(?:cu[aá]nto|cu[aá]l|qui[eé]n|d[oó]nde|cu[aá]ndo|which|who|what|where|when|how|how\s+much|cuanto)\b/iu.test(s) || /\b(?:en\s+)?(?:cu[aá]nto\s+tiempo|how\s+long|minutos?)\b/iu.test(s)) return null;
  // rodolfo1: end-of-call ASR "Sí, sí sé Apple." / bare "Sé" is never a name (callers.json keeps Rodolfo)
  if (/\bs[eé]\b/iu.test(s) && (/\bapple\b/iu.test(s) || /^\s*s[eé]\s*$/iu.test(s) || /\bs[eé]\s+\p{Lu}/u.test(s))) return null;
  if (/[¿?]/.test(s) && /\b(?:ser[ií]a|cuesta|cost|price|precio|tiempo)\b/iu.test(s)) return null;
  const ph = s.match(new RegExp(PHRASE.source + "(.+)$", "iu"));
  const volunteeredPhrase = !!ph || fromNombreLead;
  if (ph) {
    // jorge1: "A nombre de Jorge. Jorge va a pasar por ellos." → take Jorge before pickup clause
    let rest = ph[1].split(/[.!?]|\s+va\s+a\s+pasar\b/iu)[0] || ph[1];
    // gaby1: "Sí, soy Gaby, le mandé un mensaje…" → Gaby (not whole clause → null)
    {
      const named = rest.match(/^\s*(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u);
      if (named) rest = named[1];
    }
    s = rest;
  } else s = s.replace(LEAD, "");
  s = s.replace(TAIL, "").replace(/[.,!?¿¡"“”']/g, " ").replace(/\s+/g, " ").trim();
  // freddy1: "Freddy, y van a ser otra orden…" — leading name before order continuation
  {
    const leadName = s.match(/^(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)\s*,?\s+(?:y|e|and)\b/u)
      || s.match(/^(\p{Lu}[\p{L}'-]+)\s*,\s*(?:va\s+a\s+ser|van\s+a|quiero|dame|me\s+pone|otra\s+orden)/iu);
    if (leadName && !NOT_NAMES.test(leadName[1].split(" ")[0])) {
      const n = cleanFullName(leadName[1]);
      if (n) return n;
    }
  }
  // jesus1: drop leading filler tokens still stuck on ("Ves Jesús" → "Jesús", "Pero Ramiro" → "Ramiro")
  {
    const ws = s.split(" ").filter(Boolean);
    while (ws.length > 1 && /^(ves|vea|mira|oye|oiga|diga|dime|d[ií]game|pero|pues)$/iu.test(ws[0]) && /^\p{Lu}/u.test(ws[1])) ws.shift();
    s = ws.join(" ");
  }
  // mau1 (CAc68af8): "Soy yo, que Mau" / "que Mau" / "El que Mau" — yo/que/soy are fillers, not the name
  {
    const m = s.match(/\bsoy\s+yo\s*,?\s+que\s+(\p{Lu}[\p{L}'-]+)/iu)
      || s.match(/\b(?:el\s+)?que\s+(\p{Lu}[\p{L}'-]+)\s*$/iu)
      || s.match(/^\s*yo\s*,?\s+que\s+(\p{Lu}[\p{L}'-]+)/iu);
    if (m && !NOT_NAMES.test(m[1])) {
      const n = cleanFullName(m[1]);
      if (n) return n;
    }
    const ws = s.split(" ").filter(Boolean).filter((w) => !/^(yo|que|soy)$/iu.test(w));
    s = ws.join(" ");
  }
  // gerardo1 (CAdf3a04): "Tú digo Gerardo" / "te digo Gerardo" after ¿tu nombre?
  {
    const m = s.match(/\b(?:t[uú]\s+|te\s+)?digo\s+(\p{Lu}[\p{L}'-]+)/iu);
    if (m && !NOT_NAMES.test(m[1])) {
      const n = cleanFullName(m[1]);
      if (n) return n;
    }
  }
  // juana1: long "mamá de Yasmín… de Yasmín Miranda" before words.length>3 bail
  {
    const mama = s.match(/\b(?:mam[aá]|mama)\s+de\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u)
      || s.match(/\bsiempre\s+pongo\s+el\s+de\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u)
      || s.match(/\bde\s+(\p{Lu}[\p{L}'-]+\s+\p{Lu}[\p{L}'-]+)\b/u);
    if (mama && !NOT_NAMES.test(mama[1].split(" ")[0])) {
      const n = cleanFullName(mama[1]);
      if (n) return n;
    }
  }
  // raul1 (CA8debe0): "Saúl Becerra, ¿no tiene servicio a domicilio?" — leading name + delivery ask
  {
    const leadDeliv = s.match(/^(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)\s*,?\s+(?:(?:¿\s*)?(?:no\s+)?(?:tiene|tienen|hay|do\s+you|does)\b|(?:servicio\s+a\s+)?domicilio\b|delivery\b)/u);
    if (leadDeliv && !NOT_NAMES.test(leadDeliv[1].split(" ")[0])) {
      const n = cleanFullName(leadDeliv[1]);
      if (n) return n;
    }
    s = s.replace(/,?\s*(?:¿\s*)?(?:no\s+)?(?:tiene|tienen|hay)\s+(?:servicio\s+(?:a\s+)?)?domicilio\b.*$/iu, "")
      .replace(/,?\s*(?:¿\s*)?(?:do\s+you\s+(?:have|deliver)|is\s+there\s+delivery|delivery\b).*$/iu, "")
      .replace(/\s+/g, " ").trim();
  }
  // ca11603f (CA11603f18d854…): "A Lupita, y si puedo pasar… a las once…" — name before pickup/time clause
  {
    const leadPickup = s.match(/^(?:A\s+)?(\p{Lu}[\p{L}'-]{2,}(?:\s+\p{Lu}[\p{L}'-]+)?)\s*,?\s+(?:y\s+)?(?:si\s+)?(?:puedo|puedes|pasar|paso|pue\b|a\s+las|para\s+las|va\s+a\s+pasar)/iu);
    if (leadPickup && !NOT_NAMES.test(leadPickup[1].split(" ")[0])) {
      const n = cleanFullName(leadPickup[1]);
      if (n) return n;
    }
  }
  // ca11603f: strip leading article "A" before a capitalized name ("A Lupita")
  s = s.replace(/^\s*A\s+(?=\p{Lu})/u, "");
  let words = s.split(" ").filter(Boolean);
  // "Jonathan, Jonathan." — the caller repeats the same name, it is not a two-word name
  if (words.length === 2 && foldName(words[0]) === foldName(words[1])) words = [words[0]];
  const leadFiller = /^(?:eh+|um+|uh+|ah+|oh+|este|pues|bueno|mira|mire|oye|oiga|aqu[ií]|here|well|so|ok|okay|hey)$/iu;
  while (words.length > 1 && leadFiller.test(words[0])) words.shift();
  if (words.length > 1 && /^(?:in|on|at|the|en|de|del|por|con|for|from|to)$/iu.test(words[0])) return null;
  if (!words.length || words.length > 3) return null;
  // An ordering phrase ("ponerla en…", "gonna put…") is not a person.
  if (words.some((w) => /^(?:ponerla|ponerlo|ponla|ponlo|poner|pongan|gonna|put|putting)$/iu.test(w))) return null;
  // callback1: "era para unos, para…" / "unos para" = relay/pickup-for-others, never caller identity
  if (/\b(?:era|es|ser[ií]a)\s+para\s+unos?\b/iu.test(s) || /^unos?\s+para\b/iu.test(s) || /^para\s+unos?\b/iu.test(s)) return null;
  if (words.some((w) => /^(unos?|unas?)$/iu.test(w)) && words.some((w) => /^para$/iu.test(w))) return null;
  if (/^(s[ií]|no|yes|ok|okay|bueno|gracias|muchas|thanks|nada|todo|eso|de|ser[ií]a|qu[eé]|algo)$/iu.test(words[0])) return null;
  // oscar1 (CA041f564): "pues, pobre, pues" goodbye never a name (same class as Hasta Luego)
  if (/^(?:pues|pobre)(?:\s+(?:pues|pobre))+$/iu.test(s) || /\bpobre\b/iu.test(s) && /\bpues\b/iu.test(s) && !/\b(?:me\s+llamo|mi\s+nombre|soy|a\s+nombre)\b/iu.test(s)) return null;
  // suleika1/close1: "Sería todo" / "Nada más" are closings, never a name
  if (words.some((w) => /^(todo|nada|m[aá]s)$/iu.test(w))) return null;
  // cacc9783 (Tabby): "That's it." after name ask — never a name (apostrophe → "That s it")
  if (/^that\b/iu.test(words[0]) && words.some((w) => /^it$/iu.test(w))) return null;
  // rec1: "Okay, está bien, gracias" is not a name
  if (words.some((w) => /^(est[aá]|bien|perfecto|vale|claro|listo|sale|[aá]ndale|correcto|igualmente|fine|good|great|alright|sure|right|perfect)$/iu.test(w))) return null;
  // carlos1: "Okay, muchas gracias" → leftover "muchas" (or "muchas gracias") is gratitude, never a name
  if (words.every((w) => /^(muchas|gracias|thanks?|thank|you|ok(?:ay)?|please|porfa|por|favor|de|nada|igualmente)$/iu.test(w))) return null;
  // jose2/close: "Hasta luego" / bye / nos vemos — never customerName / lastPickupName
  // lalo1 (CA72b325): caller filler "¿Va?" / "Va" at call end — never a name (same junk class as Ujú / Aquí / Vámonos)
  if (/^v[aá]$/iu.test(words[0]) || /^v[aá]\s*[.?¿¡]*$/iu.test(words.join(" "))) return null;
  // felipe1 (CA398d11): "Vámonos[, gracias]" staff goodbye vocative — never a name (same class as Hasta Luego / Pobre Pues)
  if (/^(hasta(\s+luego)?|nos\s+vemos|see\s+you(?:\s+later)?|good\s*bye|bye(\s*bye)?|cu[ií]date|que\s+le\s+vaya(?:\s+bien)?|chao|chau|ciao|tchau|chaito|bye|bai|adi[oó]s|v[aá]monos(?:\s*,?\s*gracias)?)$/iu.test(words.join(" "))) return null;
  if (/^(hasta|bye|goodbye|adi[oó]s|chao|chau|ciao|tchau|chaito|bye|bai|v[aá]monos)$/iu.test(words[0])) return null;
  // ca11603f/daryl1: strip leading A/For/Para before NOT_NAMES so "A Lupita" → Lupita (A is in NOT_NAMES)
  while (words.length >= 2 && /^(?:for|para|a)$/iu.test(words[0]) && /^\p{Lu}/u.test(words[1])) words = words.slice(1);
  if (!words.length) return null;
  const functionWord = /^(?:qu[eé]|se|lo|la|le|los|las|otro|otra|otros|otras|unos|unas|para|por|con|de|del|y|e|o|a|al|el|un|una|yo|t[uú]|su|mi|te|me|nos|les|disculp\w*|perd[oó]n\w*|permiso)$/iu;
  const namedDespiteAddress = volunteeredPhrase && !NOT_NAME.test(words[0]) && !isOrderWord(words[0]) && !functionWord.test(words[0]);
  if (NOT_NAMES.test(words[0]) && !namedDespiteAddress) return null;
  // joseA1: "Ah, es en" / bare prepositions are not names
  if (words.length === 1 && words[0].length <= 2) return null;
  if (!words.length || (NOT_NAMES.test(words[0]) && !namedDespiteAddress)) return null;
  return cleanFullName(words.join(" "));
}
/** Caller's answer to a name question → the order name (confirmed or corrected), or null to ask again. */
export function resolveNameAnswer(answer: string, q: { kind: "ask" } | { kind: "confirm"; name: string }, saved?: string | null): { name: string; corrected: boolean } | null {
  const said = nameFromAnswer(answer);
  if (q.kind === "confirm") {
    if (said && (!saved || cleanFirstName(said) !== cleanFirstName(saved) || NO.test(answer))) return { name: said, corrected: cleanFirstName(said) !== cleanFirstName(saved || q.name) };
    if (YES.test(answer) || (said && cleanFirstName(said) === cleanFirstName(q.name))) return { name: saved || q.name, corrected: false };
    return null; // "no" alone → ask for the name
  }
  return said ? { name: said, corrected: false } : null;
}
/** What Elvi asks before wrapping up, given the caller's saved name (if any). */
export function wrapUpNameQuestion(lang: Lang, saved: string | null | undefined): string {
  const first = cleanFirstName(saved || "");
  return first ? confirmNameText(lang, first) : ASK_NAME[lang];
}
/** Save the order name as Elvi-heard ("elvi"); a staff-entered (manual) name is never overwritten. */
export function rememberOrderName(phone: string, name: string): { saved: boolean; reason: string } {
  if (isOrderOnlyName(name)) return { saved: false, reason: "third-person" }; // name3p2
  name = destutterName(name);
  const plan = planCallerName(phone, name, "elvi");
  if (!plan.save) return { saved: false, reason: plan.reason };
  const saved = saveCallerName(phone, name, "elvi");
  if (saved) onNameSaved?.(phone, saved, "elvi");
  return { saved: !!saved, reason: saved ? "ok" : "save-refused" };
}
// cacc9783 (Tabby): "Your name, please." — na-?name never matched "name" (only naname/na-name). Use n(?:a-)?ame.
const STAFF_ASK = /(a\s+nombre\s+de\s+qui[eé]n|(?:el\s+)?nombre\s+de\s+qui[eé]n|su\s+nombre|tu\s+nombre|c[oó]mo\s+te\s+llamas|^\s*¿?\s*(?:y\s+)?(?:el\s+)?nombre\s*[.?¿]?\s*$|your\s+n(?:a-)?ame\b|\bname\s*[?]?\s*$|c[oó]mo\s+se\s+llama|qu[eé]\s+nombre|bajo\s+qu[eé]\s+nombre|what(?:'s| is)\s+(?:the|your)\s+n(?:a-)?ame\b|name\s+for\s+(?:the|your)\s+order|under\s+what\s+name|can\s+i\s+(?:get|have)\s+(?:a|the|your)\s+n(?:a-)?ame\b|^\s*¿?\s*c[oó]mo\s*\??\s*$)/iu;
/** miguelPickup1 (CAa4bd2b): staff "¿…la va a recoger?" / who's picking up — answer is ticket/pickup name (beats prior vocative). */
const PICKUP_WHO_ASK = /(?:la|lo)\s+va\s+a\s+recoger|va\s+a\s+recoger\s*[.?¿]|qui[eé]n\s+(?:la|lo)\s+(?:va\s+a\s+)?recoger|qui[eé]n\s+(?:la|lo)\s+recoge|who(?:['']?s|\s+is)\s+picking\s+up|who\s+will\s+(?:be\s+)?pick(?:ing)?\s+up|name\s+(?:for\s+)?(?:the\s+)?pickup|(?:ponemos|poner|pone)\s+la\s+orden\s+que\s+la\s+va\s+a\s+recoger/iu;
export function isPickupWhoAsk(text: string): boolean { return PICKUP_WHO_ASK.test(String(text || "")); }
/** Listen-only: the caller's answer right after the staff asked for the name. */
export function nameFromStaffAsk(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].speaker !== "staff" || !(STAFF_ASK.test(turns[i].text) || PICKUP_WHO_ASK.test(turns[i].text))) continue;
    // gaby1: "¿Quieres pura, pura, cómo se llama?" = dish name, not customer name ask
    if (/c[oó]mo\s+se\s+llama/iu.test(turns[i].text)
      && !/\b(?:tu\s+nombre|su\s+nombre|a\s+nombre|your\s+name|me\s+llamo)\b/iu.test(turns[i].text)
      && /\b(?:pura|puro|esto|esa|ese|aquel|menudo|taco|quesadilla|birria|mole|caldo)\b/iu.test(turns[i].text)) continue;
    // alexvoc1: Wally (ASR) then Alex — take the LAST valid caller answer in the next few turns (incl. after "¿Cómo?").
    let lastCaller: string | null = null;
    let spelledCaller: string | null = null;
    let staffEcho: string | null = null;
    let yoSiCaller = false, yoSiStaff = false;
    const yoSiPair = (s: string) => /^(?:yo si|yosi)$/.test(String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim());
    let staffEchoHits = 0;
    let aNombreDe: string | null = null;
    let fullCaller: string | null = null;
    for (const t of turns.slice(i + 1, i + 10)) {
      // juan9 (CA170467, Oct 31 6:57 PM ET): "Así es." confirming staff's readback is not a name answer
      if (t.speaker === "caller" && /^\s*(?:as[ií]\s+es|eso\s+es|correcto|exacto|perfecto|est[aá]\s+bien|de\s+acuerdo)\b[\s.,!¡]*$/iu.test(t.text)) continue;
      if (t.speaker === "caller") {
        if (yoSiPair(t.text)) yoSiCaller = true;
        const spelled = nameFromSpelledLetters(t.text);
        let n = spelled || nameFromAnswer(t.text);
        // suleika1: after ¿Tu nombre?, "¿Zuleika?" is the answer (gino1 bare ¿Guino? only blocked outside ask)
        if (!n) {
          const bare = t.text.match(/^\s*¿\s*([\p{Lu}][\p{L}'-]+(?:\s+[\p{Lu}][\p{L}'-]+)?)\s*\?\s*$/u);
          if (bare && !NOT_NAMES.test(bare[1].split(" ")[0])) n = cleanFullName(bare[1]);
        }
        if (n) {
          lastCaller = n;
          if (spelled) spelledCaller = spelled; // joel1: J O E L beats staff Joey/Jane echo
          // carlos1: prefer explicit "A nombre de Carlos" over later gratitude leftovers
          if (/(?:a\s+nombre\s+de|(?:el|su|mi)\s+nombre\s+(?:de|es)|me\s+llamo|my\s+name\s+is)\s+/iu.test(t.text)) aNombreDe = n;
          // marina1: "Marina Aguilar" then a garbled "Marine" — the full spoken name wins over a later fragment of it
          if (/\s/.test(n)) fullCaller = n;
          else if (fullCaller && foldName(n).slice(0, 3) === foldName(fullCaller).slice(0, 3)) lastCaller = fullCaller;
        }
      }
      // victor1/alex1/jose1/gino1: staff echo after junk ASR —
      // "Name, okey/okay", "Name. Capital…", "Name, Name.", "Name, dame … minutos",
      // or mid-turn "Okay, muy bien, Name. Dame unos minutos."
      if (t.speaker === "staff") {
        if (yoSiPair(t.text)) yoSiStaff = true;
        const echo =
          t.text.match(/^\s*([\p{Lu}][\p{Ll}áéíóúñ]+)(?:\s*,\s*\1(?![\p{L}])|\s*,\s*(?:okey|okay|ok|listo|bueno|perfecto|muy\s+bien)\b|\s*[.]\s+[\p{Lu}]|\s*,\s*(?:dame|deme)\s+(?:unos?\s+)?(?:\p{L}+\s+)?minutos)/u) ||
          t.text.match(/^\s*(?:ok(?:ay)?|okay|s[ií]|yes|muy\s+bien)\s*,?\s+(?:muy\s+bien\s*,?\s+)?([\p{Lu}][\p{Ll}áéíóúñ]+)(?![\p{L}])/iu) ||
          // gerardo1 (CAdf3a04): "Gerardo, sale Gerardo, dame unos 15…"
          t.text.match(/^\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*,\s*sale(?:\s+\1)?\b/u) ||
          // eva1: "Eva, muy bien, Eva."
          t.text.match(/^\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*,\s*muy\s+bien\b/u) ||
          // suleika1: "Dame … veinte, Zuleika, por favor."
          t.text.match(/,\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*,?\s*(?:por\s+favor|please)\s*[.]?\s*$/u) ||
          // raul1: bare "Raúl." / "Ahorita no, Raúl." / "…minutos, Raúl, por lo menos"
          t.text.match(/^\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*[.!]\s*$/u) ||
          t.text.match(/,\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*[.!]\s*$/u) ||
          t.text.match(/,\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*,?\s*(?:por\s+lo\s+menos)\b/u);
        if (echo && !NOT_NAMES.test(echo[1])) {
          const n = cleanFirstName(echo[1]);
          // gino1: last staff confirm wins (Gino over earlier ¿Guino?)
          if (n) {
            staffEcho = n;
            staffEchoHits += 1;
            const again = String(t.text).match(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"));
            if (again && again.length >= 2) staffEchoHits += 1;
          }
        }
      }
    }
    // yosi: ASR splits a short name as "Yo, sí" and staff reads the same pair back ("Yo sí") — join the syllables.
    // A bare "sí" is still just yes. Without the staff echo, "yo sí" is not saved.
    if (yoSiCaller && yoSiStaff && !lastCaller && !spelledCaller && !aNombreDe) return "Yosi";
    // joel1: spelled "J O E L" beats staff mis-repeat Joey/Jane (close-stem would otherwise win)
    if (spelledCaller) return spelledCaller;
    // carlos1: "A nombre de X" beats a later junk/gratitude turn
    if (aNombreDe) return aNombreDe;
    // rodolfo1: staff confirmed "Rodolfo" — keep it over later ASR junk ("Sé Apple") even when stems differ
    if (staffEcho && lastCaller && foldName(staffEcho) !== foldName(lastCaller)) {
      const junk = /^(s[eé]|apple|aqu[ií]|uj[uú]|ah[ií]|cu[aá]l)$/iu.test(foldName(lastCaller).split(/\s+/)[0] || "") || /\bapple\b/iu.test(lastCaller);
      if (junk) return staffEcho;
    }
    // gino1: staff echo/confirm ("Gino, Gino." / "Okay, muy bien, Gino") beats unclear caller ASR ("Guino")
    // Only override when names are close (shared stem) — not "Luis" vs filler "Entonces" from "muy bien, entonces…"
    if (staffEcho && echoOfNonName(staffEcho, turns)) staffEcho = null;
    if (staffEcho && !lastCaller) return staffEcho;
    if (staffEcho && lastCaller) {
      const a = foldName(staffEcho), b = foldName(lastCaller);
      if (a === b) return staffEcho;
      const close = a.slice(0, 2) === b.slice(0, 2) || a.includes(b.slice(0, 3)) || b.includes(a.slice(0, 3))
        || (a[0] === b[0] && Math.abs(a.length - b.length) <= 1); // gino1: Guino → Gino
      // raul1: staff corrected Saúl→Raúl (edit distance 1) or repeated confirm ≥2×
      const ed1 = a.length === b.length && [...a].filter((ch, i) => ch !== b[i]).length === 1;
      if (close || ed1 || staffEchoHits >= 2) return staffEcho;
    }
    if (lastCaller) return lastCaller;
    if (staffEcho) return staffEcho;
    // rec1: the transcript can put the answer just BEFORE the ask (overlap): "…sería todo. Zed." / "¿Tu nombre?"
    const prev = turns[i - 1];
    if (prev?.speaker === "caller") { const last = prev.text.trim().split(/(?<=[.!?])\s+/).pop() || ""; const n = last.split(/\s+/).length <= 2 && /^\p{Lu}/u.test(last) ? nameFromAnswer(last) : null; if (n) return n; }
  }
  // name3p1: diarization can put the staff's "¿tu nombre?" inside a caller turn; read what follows it
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].speaker !== "caller") continue;
    const m = turns[i].text.match(STAFF_ASK) || turns[i].text.match(PICKUP_WHO_ASK);
    if (!m || m.index == null) continue;
    const after = turns[i].text.slice(m.index + m[0].length).replace(/^[\s?¿.,]+/, "");
    const n = after ? nameFromAnswer(after) : null;
    if (n) return n;
  }
  // miguel1: staff "Ah, es para" (incomplete) → next caller "Miguel Gutiérrez" is the pickup name
  for (let i = 0; i < turns.length - 1; i++) {
    if (turns[i].speaker !== "staff" || !/\bes\s+para\s*$/iu.test(turns[i].text.trim())) continue;
    const n = nameFromAnswer(turns[i + 1].text);
    if (n && turns[i + 1].speaker === "caller") return n;
  }
  // miguelPickup1: staff pickup-who ask with no inline name → next bare caller name (also covered by main loop)
  for (let i = 0; i < turns.length - 1; i++) {
    if (turns[i].speaker !== "staff" || !PICKUP_WHO_ASK.test(turns[i].text)) continue;
    for (const t of turns.slice(i + 1, i + 6)) {
      if (t.speaker !== "caller") continue;
      let n = nameFromAnswer(t.text);
      if (!n) {
        const bare = t.text.match(/^\s*¿\s*([\p{Lu}][\p{L}'-]+(?:\s+[\p{Lu}][\p{L}'-]+)?)\s*\?\s*$/u);
        if (bare && !NOT_NAMES.test(bare[1].split(" ")[0])) n = cleanFullName(bare[1]);
      }
      if (n) return n;
    }
  }
  return null;
}
/** Listen-only: save the heard name only when the number has no saved name. */
export function rememberHeardNameIfNone(phone: string, name: string): boolean {
  if (isNumberName(name)) return false; // chalino1: digits/number words never saved as a name
  if (isOrderOnlyName(name)) return false; // shannon1 / name3p2: ticket/pickup only
  if (savedCallerName(phone)) return false;
  const saved = saveCallerName(phone, name, "elvi");
  if (saved) onNameSaved?.(phone, saved, "elvi");
  return !!saved;
}

// sopesaso1: staff calling the caller by name at the close ("dame veinte, Martín", "gracias, Ana"). Not vocatives.
const NOT_NAMES = /^(puedes?|puedo|tienes?|tienen|tiene|quiero|quisiera|abra|abre|ya|cu[aá]nt[oa]s?|cu[aá]les|c[oó]mo|d[oó]nde|cu[aá]ndo|qui[eé]n(?:es)?|perd[oó]n(?:e|eme|ame)?|disculp[ae]|disc[uú]lp(?:e|a)(?:me|nos)?|permiso|what|how|where|when|who|which|ah|oh|eh|ey|uh|um|hmm|mmm+|mm+|hasta|aqu[ií]|uj[uú]|ah[ií]|cu[aá]l|cu[aá]nto|aja|aj[aá]|uy|ay|en|al|del|la|el|un|una|unos?|unas?|los|las|para|por|con|sin|de|a|son|s[eé]|apple|mexican[oa]?s?|mexican|american[oa]?s?|american|latin[oa]s?|hispan(?:ic|[oa]s?)|chicano|chicana|español|spanish|english|ingl[eé]s|vegetarian[oa]?|vegan[oa]?|pinto|refritos?|fried|berros|verdes?|rojos?|rojas?|rojo|roja|verde|blanco|blanca|negro|negra|grande|chico|chica|regular|normal(?:es)?|sencill[oa]s?|deluxe|dorada|doradas|doritas|duritas|volc[aá]n(?:es)?|comal|harina|ma[ií]z|arroz|rice|beans|frijoles|asada|pastor|bistec|steak|chicken|pollo|birria|menudo|tacos?|taquer[oa]s?|nachos?|flautas?|tostadas?|caguamas?|aguas?|tortillas?|quesadillas?|moles?|enchiladas?|tortas?|gorditas?|sopes?(?:asos?)?|burritos?|barbacoa|consom[eé]|platillo|caldo|pata|chorizo|carnitas|tripas?|cabeza|lengua|prensado|costillas?|buche|suadero|carnitas?|deshebrada|picadillo|alpastor|nopales|vegetal|campechana|duro|sorry|please|yes|yeah|welcome|bye|adiós|adios|hola|hello|hi|hey|esperame|espérame|sure|right|thanks|thank|mano|manito|amigo|amiga|joven|señor|señora|senor|senora|seño|jefe|jefa|compa|compadre|porfa|mija|mijo|nena|beb[eé]|mi\s*hijo|güero|guero|bro|buddy|sir|ma'?am|okey|okay|ok|gracias|muchas|de|nada|igualmente|please|porfa|bueno|perfecto|listo|pues|hermano|carnal|muchacho|muchacha|reina|rey|corazón|amor|papi|mami|boss|man|dude|friend|honey|hon|pobre|dale|vale|and|just|muy|mal|so|look|yo|v[aá]monos|va|cocina|elvis|elvi|entonces|luego|ahora|ves|vea|diga|dime|d[ií]game|perm[ií]t[aeií]?me|permitime|veinte|diez|quince|treinta|dame|deme|[oó]rale|[aá]ndale|sale|vaya|mira|mire|m[aá]ndeme|m[aá]ndame|mande|oiga|oye|este|bueno|s[ií]|sip|no|nop|ya|aj[aá]|claro|qu[eé]|ser[ií]a|algo|est[aá]s?|esto|estoy|estamos|est[aá]n|bien|ahorita|horita|tel[eé]fono|telefono|telephone|celular|phone|absolutely|absolute|as[ií]|excited|excitement|buenas?|gonna|ponerla|ponerlo|ponla|ponlo|problem|soon|thank|thanks|ni[nñ]os?|kids?)$/iu; // horacio1: "Está bien" is never a name. A phone word, a greeting, an exclamation, or an ordering phrase is never a name.
// doritas1 (CA7901911): dish words are never a caller/order name. Exact tokens live in NOT_NAMES
// (doritas/duritas/volcán(es), taquera, doradas). One-edit STT of a dish ("Dorita" ← doritas) is the same,
// unless the caller actually identified themselves or answered the name ask.
const foldFoodTok = (s: string) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z]/g, "");
const DISH_TOKENS = ["taquero", "taquera", "taqueros", "taqueras", "quesadilla", "quesadillas", "gordita", "gorditas", "burrito", "burritos", "tortilla", "tortillas", "tostada", "tostadas", "enchilada", "enchiladas", "nachos", "flautas", "huarache", "huaraches", "pambazo", "pambazos", "tamales", "menudo", "pozole", "birria", "chimichanga", "chilaquiles", "barbacoa", "consome", "platillo", "chorizo", "carnitas", "cabeza", "lengua", "prensado", "costilla", "costillas", "bistec", "suadero", "picadillo", "alpastor", "nopales", "campechana", "horchata", "guacamole", "frijoles", "dorada", "doradas", "doradita", "doraditas", "doritas", "duritas", "volcan", "volcanes", "tortas", "sopesaso", "queso", "crema"];
const foodEdit = (a: string, b: string) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } }
  return d[b.length]; };
/** Exact unresolved / dish token (accent-folded): Doritas, duritas, volcán, volcanes. */
export function isUnresolvedFoodName(name: string): boolean {
  return /^(?:doritas|duritas|volcan|volcanes)$/.test(foldFoodTok(String(name || "").split(/\s+/)[0] || ""));
}
/** One insertion/deletion/substitution from a dish token, length ≥ 6, same first letter. Not an exact dish token. */
export function isCloseFoodStt(name: string): boolean {
  const f = foldFoodTok(String(name || "").split(/\s+/)[0] || "");
  if (f.length < 6 || DISH_TOKENS.includes(f)) return false;
  for (const food of DISH_TOKENS) {
    if (food.length < 6 || f[0] !== food[0] || Math.abs(f.length - food.length) > 1) continue;
    if (foodEdit(f, food) <= 1) return true;
  }
  return false;
}
const foldFoodPhrase = (s: string) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const isDishish = (w: string) => DISH_TOKENS.includes(foldFoodTok(w)) || isUnresolvedFoodName(w);
/** Caller said this token as their own name ("soy X", "me llamo X", "a nombre de X"). */
export function callerSelfNamed(turns: Array<{ speaker: string; text: string }>, name: string): boolean {
  const f = foldFoodTok(String(name || "").split(/\s+/)[0] || "");
  if (f.length < 2) return false;
  const re = new RegExp(String.raw`\b(?:soy|me\s+llamo|mi\s+nombre\s+es|(?:le\s+)?habla|this\s+is|my\s+name\s+is|i'?m|a[l]?\s+nombre\s+de)\s+${f}\b`, "iu");
  return turns.some((t) => t.speaker === "caller" && re.test(foldFoodPhrase(t.text)));
}
let orderVocab: Set<string> | null = null;
/** Words the Square menu uses for an item, a drink, or a flavor. Built from the catalog, not from example names. */
function orderWords(): Set<string> {
  if (orderVocab) return orderVocab;
  orderVocab = new Set<string>();
  let menu: any[] = [];
  try { menu = frozenPhoneMenu() || []; } catch { menu = []; }
  const add = (value: unknown) => {
    for (const word of String(value || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/)) {
      if (word.length < 3 || NOT_NAME.test(word)) continue;
      orderVocab!.add(word);
    }
  };
  for (const item of menu) {
    add(item?.name); add(item?.nameEs); add(item?.readbackName); add(item?.readbackNameEs);
    for (const alias of item?.aliases || []) add(alias);
    for (const group of item?.modifierGroups || []) for (const option of group?.options || []) add(typeof option === "string" ? option : option?.name);
  }
  return orderVocab;
}
function isOrderWord(word: string): boolean {
  const token = foldName(String(word || "")).replace(/[^a-z0-9]/g, "");
  return token.length >= 3 && orderWords().has(token);
}
/** A menu item, brand, or flavor said where a name would go. A volunteered "soy / me llamo / a nombre de" stays. */
function isProductName(name: string, turns?: Array<{ speaker: string; text: string }>): boolean {
  const first = String(name || "").trim().split(/\s+/)[0]?.replace(/[.,!?¡¿]+/g, "") || "";
  if (!first || (turns && callerSelfNamed(turns, first))) return false;
  return isOrderWord(first);
}
/** Dish token or a close STT of one. Unresolved words (doritas/volcanes) never persist.
 *  Other dish tokens persist only when the caller answered the name ask, spelled it, or said "soy/me llamo …".
 *  A menu flavor still must not be saved just because it answered the name ask. */
export function isFoodNameBlocked(name: string, source?: string | null, turns?: Array<{ speaker: string; text: string }>): boolean {
  const first = String(name || "").trim().split(/\s+/)[0]?.replace(/[.,!?¡¿]+/g, "") || "";
  if (!first) return false;
  const unresolved = isUnresolvedFoodName(first);
  const dish = isDishish(first) || unresolved;
  const close = !dish && isCloseFoodStt(first);
  if (!dish && !close) return false;
  if (unresolved) return true;
  if ((source === "staff-ask" || source === "spelled") && !isOrderWord(first)) return false;
  if (turns && callerSelfNamed(turns, first)) return false;
  return true;
}
const skipVocativeToken = (w: string) => NOT_NAMES.test(w) || isUnresolvedFoodName(w) || isDishish(w) || isCloseFoodStt(w);
/** joel1 (CA8a240f): caller spells "J O E L" / "J.O.E.L." after staff mishears — joins to Joel. */
export function nameFromSpelledLetters(text: string): string | null {
  let s = String(text || "").trim();
  s = s.replace(/^[¿¡]+|[.!?¡¿]+$/gu, "").trim();
  s = s.replace(/^(?:it'?s|name\s+is|the\s+name\s+is|mi\s+nombre\s+es)\s+/iu, "").trim();
  const parts = s.split(/[\s./\-]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 14) return null;
  if (!parts.every((p) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ]$/u.test(p))) return null;
  const joined = parts.map((p) => p.toUpperCase()).join("");
  const name = joined.charAt(0) + joined.slice(1).toLowerCase();
  if (NOT_NAMES.test(name)) return null;
  // gustavo1 (CAb35dd6f, "y y y me pone…" → "Yyy"): stutters/fillers aren't spelling — one repeated letter, 3+ in a row, or no vowel.
  if (new Set(joined).size === 1 || /(.)\1\1/i.test(joined) || !/[AEIOUÁÉÍÓÚ]/i.test(joined)) return null;
  return cleanFullName(name) || name;
}


/** ca39e2bb (CA39e2bba846…): staff→kitchen shout ("gordo, Guillermo, una quesitorta") — never ticket/caller name. */
const KITCHEN_NICK = String.raw`gordo|gordita|flaco|flaca|chaparro|chaparra|g[uü]ero|guero|negro|negra|carnal|compa|compadre|mano|manito|jefe|jefa|cocina|cook`;
const KITCHEN_FOOD = String.raw`ques[oi]?tortas?|tortas?|tacos?|taquer[oa]s?|quesadillas?|gorditas?|burritos?|sopes?(?:asos?)?|nachos?|menudos?|birrias?|horchatas?|cocas?|doradas?|doritas|duritas|volcanes?|enchiladas?|huaraches?|pambazos?|chimichangas?|flautas?|tostadas?`;
function isKitchenVocativeHit(text: string, name: string): boolean {
  const n = String(name || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!n) return false;
  // nickname, Name, una food
  if (new RegExp(String.raw`\b(?:${KITCHEN_NICK})\b[,.\s]+${n}\b[,.\s]+(?:una?|unos?|unas?|dos|tres|cuatro|\d+)\s+(?:${KITCHEN_FOOD})\b`, "iu").test(text))
    return true;
  // Name, una quesitorta / una torta… (kitchen yelling the order after coworker name)
  if (new RegExp(String.raw`\b${n}\b\s*,\s*(?:una?|unos?|unas?)\s+(?:${KITCHEN_FOOD})\b`, "iu").test(text))
    return true;
  // bolillos/stock ask + Name + food (same shout class)
  if (/\bbolillos?\b/iu.test(text)
    && new RegExp(String.raw`\b${n}\b`, "iu").test(text)
    && new RegExp(String.raw`(?:una?|unos?)\s+(?:${KITCHEN_FOOD})\b`, "iu").test(text))
    return true;
  return false;
}

// alexvoc1 (CA12e9407, Oct 30 12:55 PM ET): staff "…Alex, ¿no?" → caller "Quién sabe, yo soy otro grupo" — a denied
// vocative is never the name. Blank it in that staff turn and look again.
const DENY_NAME = /\b(?:qui[eé]n\s+sabe|soy\s+otr[oa]|no\s+soy|otro\s+grupo|no\s+me\s+llamo|se\s+equivoc|equivocad[oa]|not\s+me|that'?s\s+not\s+me|i'?m\s+not|wrong\s+(?:person|guy|number)|my\s+name\s+is\s+not)\b/iu;
export function nameFromStaffVocative(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  let ts = turns;
  for (let k = 0; k < 4; k++) {
    const n = nameFromStaffVocativeRaw(ts); if (!n) return null;
    const re = new RegExp(`\\b${n.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "iu");
    const i = ts.findIndex((t) => t.speaker === "staff" && re.test(t.text));
    const next = i >= 0 ? ts.slice(i + 1).find((t) => t.speaker === "caller") : undefined;
    if (!next || !DENY_NAME.test(next.text)) return echoOfNonName(n, turns) ? null : n;
    ts = ts.map((t, j) => (j === i ? { ...t, text: t.text.replace(new RegExp(re.source, "giu"), "") } : t));
  }
  return null;
}
export function deniedVocative(turns: Array<{ speaker: "caller" | "staff"; text: string }>, name: string): boolean {
  const esc = name.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); const re = new RegExp(`\\b${esc}\\b`, "iu");
  return turns.some((t, i) => t.speaker === "staff" && re.test(t.text) && DENY_NAME.test(turns.slice(i + 1).find((u) => u.speaker === "caller")?.text || ""))
    && !turns.some((t) => t.speaker === "caller" && new RegExp(`\\b(?:soy|me\\s+llamo|i'?m|my\\s+name\\s+is|this\\s+is|habla)\\s+${esc}\\b`, "iu").test(t.text));
}
function callerSaidName(turns: Array<{ speaker: string; text: string }>, name: string): boolean {
  const needle = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return turns.some((turn) => turn.speaker === "caller" && turn.text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(needle));
}
/** "gracias, Lorenzo" / "muy bien, Mónica": staff thanks or affirms, and the caller never said the name. */
function ackThenName(text: string, name: string): boolean {
  const spoken = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  const rest = spoken.replace(new RegExp(`\\b${name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()}\\b`, "g"), " ").replace(/\s+/g, " ").trim();
  return /^(?:(?:gracias|muy bien|perfecto|ok|okay|bueno|andale|sale|listo)\s*)+$/.test(rest);
}
function shopOrAckVocative(word: string): boolean {
  const w = word.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /^(?:asi|aja|puedes?|puedo|tienes?|tienen|tiene|quiero|quisiera)$/iu.test(w) || /^(?:cocin|elvis|elvi)/iu.test(w);
}
function nameFromStaffVocativeRaw(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  // luke1 (CA661a30): staff close "Okay, okay, look," = ASR for returning caller Luke (ticket name)
  // cacc9783 (Tabby): staff "Okay, and" is conjunction filler (NOT_NAMES and) — never order_name And
  for (const turn of turns) {
    if (turn.speaker !== "staff") continue;
    const m = turn.text.match(/^\s*(?:ok(?:ay)?\s*,\s*)+([\p{L}]+)[,.]?\s*$/iu);
    if (m) {
      const w = m[1];
      const folded = w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (folded === "look" || folded === "luke") {
        const n = cleanFirstName("Luke");
        if (n) return n;
      }
      if (shopOrAckVocative(w)) return null;
      if (isRejectedNameToken(w)) continue;
      if (!skipVocativeToken(w)) {
        const n = cleanFirstName(w);
        if (n) return n;
      }
    }
  }
  // agustin1: staff greeting / address ("Buenas tardes, Agustín" / "ahora sí, Agustín, dime") beats later ASR food echoes ("Berros," ← Verdes)
  for (const turn of turns) {
    if (turn.speaker !== "staff") continue;
    for (const m of turn.text.matchAll(/(?:Buenas\s+(?:tardes|días|noches)|ahora\s+s[ií]|a\s+ver(?:\s+ahora\s+s[ií])?)[,]?\s+(\p{Lu}[\p{Ll}áéíóúñ]+)(?=\s*[,.]|\s|$)/gu)) {
      const w = m[1];
      if (shopOrAckVocative(w)) return null;
      if (skipVocativeToken(w)) continue;
      const n = cleanFirstName(w);
      if (n) return n;
    }
  }
  // cecilia1: "Cecilia, ¿verdad?" wins over later "¿Qué, qué más, señora?" leading-comma false positives
  // pablo1 (CAf8d98c): "Taqueros, ¿verdad?" is a tortilla/SKU check — NOT_NAMES blocks Taqueros so trailing ", Pablo" wins
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].speaker !== "staff") continue;
    for (const m of turns[i].text.matchAll(/(?:^|[¿?\s.!])(\p{Lu}[\p{Ll}áéíóúñ]+)\s*,\s*¿?\s*verdad\s*\??/gu)) {
      const w = m[1];
      if (shopOrAckVocative(w)) return null;
      if (skipVocativeToken(w)) continue;
      if (isKitchenVocativeHit(turns[i].text, w)) continue; // ca39e2bb kitchen shout
      const n = cleanFirstName(w);
      if (n) return n;
    }
  }
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].speaker !== "staff") continue;
    for (const m of turns[i].text.matchAll(/,\s*(\p{Lu}[\p{Ll}áéíóúñ]+)(?=\s*[.!?]|\s*$)/gu)) { // cleanup1: not before a comma
      const w = m[1];
      if (ackThenName(turns[i].text, w) && !callerSaidName(turns, w)) continue;
      if (shopOrAckVocative(w)) return null;
      if (skipVocativeToken(w)) continue;
      if (isKitchenVocativeHit(turns[i].text, w)) continue; // ca39e2bb kitchen shout
      const n = cleanFirstName(w);
      if (n) return n;
    }
    // victor1: "Víctor, okey, Víctor, te tengo…" — name leads the staff turn
    for (const m of turns[i].text.matchAll(/(?:^|[¿?\s.!])(\p{Lu}[\p{Ll}áéíóúñ]+)\s*,/gu)) {
      const w = m[1];
      if (isRejectedNameToken(w)) continue;
      if (shopOrAckVocative(w)) return null;
      if (skipVocativeToken(w)) continue;
      if (isKitchenVocativeHit(turns[i].text, w)) continue; // ca39e2bb kitchen shout
      const n = cleanFirstName(w);
      if (n) return n;
    }
  }
  return null;
}

/** Street words from addresses in the call — never treat as customerName (caguamas1 Williams). */
function streetTokensFromTurns(turns: Array<{ speaker: string; text: string }>): Set<string> {
  const blob = turns.map((t) => t.text).join(" ");
  const toks = new Set<string>();
  for (const a of addressesIn(blob)) {
    for (const w of String(a.street || "").split(/\s+/)) {
      const t = w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
      if (t.length >= 3 && !/^(street|st|avenue|ave|road|rd|drive|dr|lane|ln|blvd|court|ct|way|place|pl|ohio|oh)$/.test(t))
        toks.add(t);
    }
  }
  for (const m of blob.matchAll(/\b([A-Za-zÁÉÍÓÚÑáéíóúñ]{3,})\s+(\d{2,6})\b/gu)) {
    toks.add(m[1].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
  }
  for (const m of blob.matchAll(/\b(\d{2,6})\s+(?:la\s+)?([A-Za-zÁÉÍÓÚÑáéíóúñ]{3,})\b/gu)) {
    toks.add(m[2].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
  }
  // staff readback "Williams, quinientos" / "544 La Williams"
  for (const m of blob.matchAll(/\b([A-Za-zÁÉÍÓÚÑáéíóúñ]{3,})\s*,\s*(?:quinientos|cuatrocientos|trescientos|\d{2,6})\b/gu)) {
    toks.add(m[1].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
  }
  return toks;
}

/** Listen-only name: answer to "¿a nombre de quién?" first, else staff addressing the caller by name. */
export const nameFromTranscript = (turns: Array<{ speaker: "caller" | "staff"; text: string }>) => {
  const asked = nameFromStaffAsk(turns) || staffProposedName(turns);
  const heard = asked || nameFromStaffVocative(turns);
  if (!heard || isRejectedNameToken(heard.split(/\s+/)[0]) || isCountName(heard) || notACallerName(heard, turns)) return null;
  if (!asked && !callerSaidThis(heard, turns) && !echoedAfterMissingAnswer(heard, turns)) return null;
  return heard;
};
/** name3p2: same, plus whether the caller gave it in the third person (then it must not be saved to their phone). */
/** eesha1 (CA9724e1): the caller spelling a name ("two Es, S H A" / "double E S H A" / "E-E-S-H-A") beats how staff says it (Isha). */
export function spelledNameFromCall(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  const NUM: Record<string, number> = { two: 2, double: 2, three: 3, triple: 3, dos: 2, doble: 2 };
  let found: string | null = null;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    let s = String(t.text || "");
    // "two Es, two Es" said twice → once
    s = s.replace(/\b(two|double|three|triple|dos|doble)\s+([A-Za-z])(?:'?s)?\b(?:[,\s]+\1\s+\2(?:'?s)?\b)+/giu, "$1 $2");
    s = s.replace(/\b(two|double|three|triple|dos|doble)\s+([A-Za-z])(?:'?s)?(?![A-Za-z])/giu, (_m, n, l) => Array(NUM[n.toLowerCase()] || 2).fill(l.toUpperCase()).join(" "));
    s = s.replace(/(?<![A-Za-z])([A-Za-z])-(?=[A-Za-z](?![A-Za-z]))/g, "$1 ");
    for (const m of s.matchAll(/(?:^|[^\p{L}])((?:[A-Za-z][\s.,]+){2,13}[A-Za-z])(?![\p{L}])/gu)) { // juan9: "¿a, a cómo" — the c of "cómo" is not a spelled letter
      const letters = m[1].split(/[\s.,]+/).filter(Boolean);
      if (letters.length < 3 || !letters.every((p) => /^[A-Za-z]$/.test(p))) continue;
      if (letters.join("").toLowerCase() === "abc") continue;
      const n = nameFromSpelledLetters(letters.join(" "));
      if (n) found = n;
    }
  }
  return found;
}
// osmar1 (CA20f62b): 2+ distinct "a nombre de X" sub-orders → group order: ticket labels only, never caller memory.
// alejandro1 (CA6e99c9): a bare "Alejandro." from the caller near the end (after the name-ask audio drop) is his self-given name.
const NOT_NAME = /^(?:okay|ok|bueno|gracias|nada|s[ií]|no|hola|igual|una?|dos|tres|cuatro|eso|perfecto|claro|listo|adi[oó]s|ándale|andale|[aá]nd[ae]le|[oó]rale|sale|bye|vale|exacto|mande|mire|mira|m[aá]ndeme|m[aá]ndame|est[aá]s?|esto|estoy|bien|ahorita)$/iu;
export function groupOrderNames(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string[] {
  const out = new Map<string, string>();
  for (const t of turns) if (t.speaker === "caller") for (const m of String(t.text).matchAll(/\ba\s+nombre\s+de\s+([A-ZÁÉÍÓÚÑ][\p{L}]+(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}]+)?)/gu)) out.set(foldName(m[1]), m[1]);
  return [...out.values()];
}
/** oscar2 (CAc49c8f0): staff "¿me puede dar su apellido?" → "O Martínez" — the surname joins the first name given earlier ("Oscar Martínez"). */
export function withSurname(turns: Array<{ speaker: "caller" | "staff"; text: string }>, name: string | null | undefined): string | null {
  if (!name) return name ?? null;
  const i = turns.findIndex((t) => t.speaker === "staff" && /\b(?:apellido|last\s+name|surname)\b/iu.test(t.text));
  if (i < 0) return name;
  const ans = turns.slice(i + 1).find((t) => t.speaker === "caller" && !/^\s*¿?\s*(?:mand[eé]|qu[eé]|c[oó]mo|perd[oó]n|what)(?!\p{L})/iu.test(t.text));
  if (!ans) return name;
  const w = (ans.text.match(/\p{Lu}[\p{L}'-]+/gu) || []).filter((x) => !NOT_NAMES.test(x) && !/^(?:Es|Soy|Mi|Apellido|Se)$/u.test(x));
  if (!w.length) return name;
  const first = turns.slice(0, i).map((t) => t.text).join(" ").match(new RegExp(`\\b(${name.split(/\s+/)[0].replace(/[^\p{L}]/gu, "")})\\b`, "iu")) ? name.split(/\s+/)[0] : null;
  const prior = first || [...turns.slice(0, i)].reverse().find((t) => t.speaker === "caller" && nameFromAnswer(t.text))?.text;
  const fn = first || (prior ? nameFromAnswer(prior) : null);
  const sur = w[w.length - 1];
  if (fn && w.length >= 2 && w[0].toLowerCase() === fn.toLowerCase()) return `${fn} ${sur}`;
  if (fn && fn.toLowerCase() !== sur.toLowerCase()) return `${fn} ${sur}`;
  return name;
}
// dayana2 (CAa2bf38): caller "Oh, Dayana." / staff "¿qué te vamos a poner, Diana?" → the caller's own spelling wins over the
// staff's variant (same first letter, edit distance ≤ 2).
const editDist = (a: string, b: string) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } }
  return d[b.length]; };
export function callerOwnSpelling(turns: Array<{ speaker: "caller" | "staff"; text: string }>, name: string): string | null {
  const f = foldName(name); if (f.length < 4) return null;
  // the caller said the staff form themselves (marina1 "Marina Aguilar" → later garble "Marine") → keep it
  if (turns.some((t) => t.speaker === "caller" && (String(t.text).match(/\p{L}+/gu) || []).some((w) => foldName(w) === f))) return null;
  // only a short name-answer turn ("Oh, Dayana."), never a word inside a sentence (eva1 "Está", marina1)
  let own: string | null = null, ownAt = -1;
  for (let i = 0; i < turns.length && !own; i++) { const t = turns[i]; if (t.speaker !== "caller" || String(t.text).trim().split(/\s+/).length > 3) continue;
    for (const w of String(t.text).match(/\p{Lu}[\p{L}]+/gu) || []) { const g = foldName(w);
      if (g !== f && g[0] === f[0] && g.length >= 4 && editDist(g, f) <= 2 && !NOT_NAMES.test(w) && !NOT_NAME.test(w)) { own = w; ownAt = i; break; } } }
  if (!own) return null;
  // A later staff ticket confirmation ("Josue. Muy bien, dame unos minutos") settles that form.
  // A passing vocative ("¿qué te vamos a poner, Diana?") does not — the caller's spelling still wins (dayana2).
  const CONFIRM = /^\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*[.]\s+(?:muy\s+bien|ok(?:ay)?|perfecto|listo|gracias)\b|^\s*([\p{Lu}][\p{Ll}áéíóúñ]+)\s*,\s*(?:muy\s+bien|dame|deme)\b/iu;
  for (let i = ownAt + 1; i < turns.length; i++) {
    if (turns[i].speaker !== "staff") continue;
    const m = String(turns[i].text).match(CONFIRM);
    const said = m && (m[1] || m[2]);
    if (said && foldName(said) === f) return null;
  }
  return own;
}
// angel1 (CA898bd1, Oct 31 11:23 AM ET): "¿A nombre de quién sería?" → caller "De Ángel." then "me conoce como Ángel o hasta
// Guamas" → staff misheard nickname "Kawama" became the name. The caller's direct "De/A/Para X" answer to the name ask wins
// over a later staff repeat; a nickname ("me conoce(n) como", "me dicen", "apodo") is never the order name.
const NAME_ASK = /a nombre de qui[eé]n|(?:su|tu) nombre|c[oó]mo (?:te|se) llama|what(?:'s| is) (?:your|the) name|name (?:for|on) the order/i;
const NICK_CUE = /\b(?:me|lo|le) (?:conoce[ns]?|dicen|llaman)\b|\bapodo\b|\bconocen como\b|\bknow me as\b|\bcall me\b/i;
export function directNameAnswer(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff" || !NAME_ASK.test(String(turns[i].text))) continue;
    for (let j = i + 1; j < Math.min(turns.length, i + 3); j++) { if (turns[j].speaker !== "caller") continue;
      const m = String(turns[j].text).match(/(?:^|[.,;!?]\s*)(?:[Dd]e|[Aa]|[Pp]ara)\s+(\p{Lu}[\p{L}]{2,})\.?\s*$/u);
      if (m && !NOT_NAMES.test(m[1]) && !NOT_NAME.test(m[1]) && !isNumberName(m[1])) return m[1];
      break; } }
  return null;
}
/** edgar1: caller answers "Edgar", staff reads back "Edgar", caller adds "Montes. Eh, sí está bien" → "Edgar Montes" (the add-on is a surname, never the whole name). */
const NAME_ASK_STAFF = /\b(?:nombre|name)\b[^.]{0,30}\?|¿\s*(?:a\s+)?(?:qu[eé]\s+nombre|nombre)/iu;
export function surnameAfterReadback(turns: Array<{ speaker: "caller" | "staff"; text: string }>, name: string): string | null {
  const i = turns.findIndex((t) => t.speaker === "staff" && NAME_ASK_STAFF.test(String(t.text))); if (i < 0) return null;
  const j = turns.findIndex((t, k) => k > i && t.speaker === "caller"); if (j < 0) return null;
  const A = nameFromAnswer(turns[j].text); if (!A || A.split(/\s+/).length > 1) return null;
  const k = turns.findIndex((t, x) => x > j && t.speaker === "staff"); if (k < 0 || !new RegExp(`(?<![\\p{L}])${A}(?![\\p{L}])`, "iu").test(turns[k].text)) return null;
  const nx = turns.find((t, x) => x > k && t.speaker === "caller"); const m = nx && String(nx.text).match(/^\s*(\p{Lu}[\p{L}'-]+)\s*[.,]/u);
  const W = m && !NAME_FILLER.test(m[1]) && !NOT_NAMES.test(m[1]) && !/^(?:S[ií]|No|Okay|Ok|Gracias|Bueno|Perfecto|Muy|Est[aá]|Claro|Vale|Mande|Thanks|Yes|Yeah|Sure|Great|Perfect)$/iu.test(m[1]) ? m[1] : null;
  const first = foldName(String(name).split(/\s+/)[0]);
  if (W && (first === foldName(W) || first === foldName(A))) return `${A} ${W}`;
  if (first !== foldName(A) && (!W || first === foldName(W))) return A;
  return null;
}
/** joseluis1: the caller said "Ah, sí, José Luis Rangel" — a picked first name that starts that run of capitalized words grows to it. */
export function callerFullerName(turns: Array<{ speaker: "caller" | "staff"; text: string }>, name: string): string | null {
  const first = String(name || "").trim().split(/\s+/); if (!first[0] || first.length > 2) return null;
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|[^\\p{L}])(${first.map(esc).join("\\s+")}(?:\\s+\\p{Lu}[\\p{L}'-]+){1,2})(?![\\p{L}])`, "u");
  let best: string | null = null;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const m = String(t.text || "").match(re); if (!m) continue;
    const ws = m[1].split(/\s+/).slice(first.length);
    const keep: string[] = []; for (const w of ws) { if (NOT_NAMES.test(w) || NAME_FILLER.test(w)) break; keep.push(w); }
    // only when staff echoed more than the first name ("Muy bien, José Luis") — "Efraín" alone stays Efraín (efrain1)
    const fold = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
    const two = fold([...first, keep[0] || ""].join(" "));
    if (!keep.length || !turns.some((u) => u.speaker === "staff" && fold(String(u.text || "")).includes(two))) continue;
    { const c = [...first, ...keep].join(" "); if (!best || c.length > best.length) best = c; }
  }
  return best;
}
/** juanM1 (CA000285): staff "Juan qué?" (the caller's "One" misheard) + caller "Maldonado" → "Juan Maldonado". */
export function firstQueSurname(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i]; if (t.speaker !== "staff") continue;
    const m = String(t.text || "").match(/^\s*(?:(?:ok(?:ay|ey)?|muy\s+bien|perd[oó]n)[,.\s]+)?¿?\s*(\p{Lu}[\p{L}'-]+)\s*,?\s*(?:qu[eé]|what)\s*[.?!]*\s*$/u);
    if (!m || NOT_NAMES.test(m[1]) || /^(?:Y|De|Con|Para|Sin|Por|And|Okay|Ok|Bueno|Mande|Perd[oó]n|Ah|Eh|Este)$/iu.test(m[1])) continue;
    const ans = turns.slice(i + 1).find((x) => x.speaker === "caller"); if (!ans) continue;
    const w = String(ans.text || "").trim().replace(/[.,!?]+$/g, "");
    if (!/^\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?$/u.test(w) || NOT_NAMES.test(w.split(/\s+/)[0]) || NAME_FILLER.test(w)) continue;
    if (foldName(w.split(/\s+/)[0]) === foldName(m[1])) return w;
    return `${m[1]} ${w}`;
  }
  return null;
}
const NOMBRE_LEAD = /^\s*(?:(?:ah|eh|este|pues|s[ií]|ok(?:ay)?|bueno|mm+)[,.\s]+)*(?:(?:a|al|el|con|bajo)\s+)?nombre\s+(?:de\s+|es\s+|ser[ií]a\s+(?:de\s+)?)?/iu;
/** felipe1: a name that starts with the word "Nombre" ("Nombre", "Nombre De Felipe") is the ask phrase leaking in — keep what follows, else re-read the caller's "nombre de X". */
export function dropNombrePrefix(name: string | null | undefined, turns: Array<{ speaker: "caller" | "staff"; text: string }> = []): string | null {
  if (!name) return name ?? null; if (!/^\s*nombre\b/iu.test(name)) return name;
  const rest = name.replace(/^\s*nombre\s*(?:de\s+|es\s+)?/iu, "").trim(); if (rest) return rest.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  for (const t of [...turns].reverse()) { if (t.speaker !== "caller") continue; const m = String(t.text || "").match(/\bnombre\s+(?:de\s+|es\s+)?(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/u); if (m && !/^Nombre$/i.test(m[1])) return m[1]; }
  return null;
}
function repeatedSelfName(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  const from = Math.floor(turns.length / 2);
  for (let i = turns.length - 1; i >= from; i--) { const t = turns[i]; if (t.speaker !== "caller") continue;
    const m = t.text.match(/^\s*(\p{Lu}[\p{L}'’-]{1,20})[.,!]?\s+\1[.,!]?(?:\s*(?:s[ií]|yes|yeah|okay|ok))?[.!]?\s*$/u);
    if (!m) continue; const n = cleanFirstName(m[1]); if (n && !HONORIFIC.test(n)) return n; }
  return null;
}
// juan-coctel1 (CA2b1d41): "este es Carlos el que anda entregando" names the delivery driver, not the caller; the order is
// "dígale que es para Juan". A third party (driver / worker / someone they mention) never becomes the name; "es para X" wins.
const THIRD_PARTY = /\b(\p{Lu}[\p{L}'’-]{1,20})[,]?\s+(?:el|la)\s+que\s+(?:anda\s+|va\s+|est[aá]\s+|viene\s+)?(?:entregando|repartiendo|manejando|llevando|trae|lleva|reparte|entrega|maneja)\b|\b(?:repartidor|chofer|driver|delivery\s+(?:guy|driver))[,]?\s+(?:es\s+|is\s+|se\s+llama\s+)?(\p{Lu}[\p{L}'’-]{1,20})/gu;
export function thirdPartyNames(turns: Array<{ speaker: string; text: string }>): string[] {
  const out: string[] = []; for (const t of turns) for (const m of String(t.text || "").matchAll(THIRD_PARTY)) out.push(foldName(m[1] || m[2])); return out;
}
export function esParaName(turns: Array<{ speaker: string; text: string }>): string | null {
  let n: string | null = null;
  for (const t of turns) { if (t.speaker !== "caller") continue;
    for (const m of String(t.text || "").matchAll(/\b(?:que\s+)?es\s+para\s+(\p{Lu}[\p{L}'’-]{1,20})\b/gu)) if (!NOT_NAME.test(m[1])) n = m[1]; }
  return n;
}
// jennifer1 (CA8da140): a tail segment ending in "Ciao." made Ciao the order name — goodbyes are never names, on any path.
export const GOODBYE_NAME = /^(?:ciao|chao|chau|tchau|chaito|chaíto|bye(?:[\s-]*bye)?|good\s*bye|adi[oó]s|adios|hasta\s+luego|nos\s+vemos|see\s+(?:you|ya)|later|cu[ií]date|bai)$/iu;
/** A volunteered "a nombre de X" / "al nombre de X" / "soy X" / "me llamo X" must not be dropped for a filler. */
function volunteeredTicketName(turns: Array<{ speaker: string; text: string }>): string | null {
  let found: string | null = null;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const text = String(t.text || "");
    for (const m of text.matchAll(/\b(?:a|al)\s+nombre\s+de\s+(\p{Lu}[\p{L}'-]+)/giu)) {
      if (!NOT_NAME.test(m[1]) && !isOrderWord(m[1]) && !/^(?:qu[eé]|se|lo|la|otro|otra|unos|unas|para|por|con|de|el|un|una|yo|disculp\w*|perd[oó]n\w*|permiso)$/iu.test(m[1])) found = cleanFirstName(m[1]) || m[1];
    }
    for (const m of text.matchAll(/\b(?:soy|me\s+llamo|mi\s+nombre\s+es)\s+(\p{Lu}[\p{L}'-]+)/giu)) {
      if (/[?¿]/.test(text) && /\b(?:c[oó]mo|por qu[eé]|how)\b/iu.test(text)) continue;
      if (!NOT_NAME.test(m[1]) && !isOrderWord(m[1]) && !/^(?:qu[eé]|se|lo|la|otro|otra|unos|unas|para|por|con|de|el|un|una|yo|disculp\w*|perd[oó]n\w*|permiso)$/iu.test(m[1])) found = cleanFirstName(m[1]) || m[1];
    }
  }
  return found;
}
const NAME_ASK_CUE = /\b(?:nombre|name|qui[eé]n|who)\b/iu;
const GREET_WORD = /^(?:hola|hello|hi|hey|oye|oiga|buenas?|buen[oa]s|oh|ah|eh)$/iu;
function staffAskedName(turns: Array<{ speaker: string; text: string }>, before: number): boolean {
  for (let i = before - 1; i >= 0; i--) {
    if (turns[i].speaker !== "staff") continue;
    return NAME_ASK_CUE.test(String(turns[i].text || ""));
  }
  return false;
}
/** A greeting or filler before a name is not itself the name. It does not create a name from an address. */
function nameAfterLead(turns: Array<{ speaker: string; text: string }>): { preface: string; name: string } | null {
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    if (t.speaker !== "caller") continue;
    const text = String(t.text || "").trim();
    const comma = text.match(/^\s*(\p{L}{2,})\s*,\s*(\p{Lu}[\p{L}'-]{2,})\s*[.!?]*\s*$/u);
    if (!comma || NOT_NAMES.test(comma[2]) || NOT_NAME.test(comma[2]) || isOrderWord(comma[2])) continue;
    const greet = GREET_WORD.test(comma[1]) || NOT_NAMES.test(comma[1]) || NOT_NAME.test(comma[1]) || NAME_FILLER.test(comma[1]);
    if (!staffAskedName(turns, i) || !greet) continue;
    return { preface: comma[1], name: cleanFirstName(comma[2]) || comma[2] };
  }
  return null;
}
/** Staff checks one name and the caller agrees. A particle in the answer is not a different name. */
function confirmedOfferedName(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff") continue;
    const text = String(turns[i].text || "");
    if (!/[?¿]/.test(text) || !/\b(?:nombre|name|eres|para|under)\b/iu.test(text)) continue;
    const names = [...text.matchAll(/\p{Lu}[\p{L}'-]{2,}/gu)].map((m) => m[0]).filter((n) => !NOT_NAMES.test(n) && !NOT_NAME.test(n) && !isFillerName(n));
    const unique = [...new Set(names.map((n) => foldName(n)))];
    if (unique.length !== 1) continue;
    const next = turns.slice(i + 1).find((t) => t.speaker === "caller");
    if (!next) continue;
    const answer = String(next.text || "").trim();
    if (!/^(?:s[ií]|claro|ok(?:ay)?|aj[aá]|yes|yeah)(?!\p{L})/iu.test(answer)) continue;
    if (/\b(?:no soy|no me llamo)\b/iu.test(answer)) continue;
    const volunteered = answer.match(/\b(?:soy|me\s+llamo|a\s+nombre\s+de|al\s+nombre\s+de)\s+(\p{Lu}[\p{L}'-]+)/u);
    if (volunteered && foldName(volunteered[1]) !== unique[0]) continue;
    return cleanFirstName(names.find((n) => foldName(n) === unique[0]) || names[0]) || names[0];
  }
  return null;
}
/** A staff diminutive (Pedrito) must not replace the name already used (Pedro) when the caller did not say the diminutive. */
function withoutStaffDiminutive(name: string, turns: Array<{ speaker: string; text: string }>): string {
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  const folded = foldName(first);
  const m = folded.match(/^(.+?)(ito|ita)$/);
  if (!m || m[1].length < 3) return name;
  const saidByCaller = (word: string) => turns.some((t) => t.speaker === "caller" && new RegExp(`(?<![\\p{L}])${word}(?![\\p{L}])`, "iu").test(String(t.text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  if (saidByCaller(folded)) return name;
  const stem = m[1];
  for (const t of turns) {
    for (const word of String(t.text || "").match(/\p{L}{3,}/gu) || []) {
      const w = foldName(word);
      if (w === folded) continue;
      if (w === stem || w === `${stem}o` || w === `${stem}a` || w === `${stem}e`) {
        const kept = cleanFirstName(word) || word;
        return name.replace(first, kept);
      }
    }
  }
  return name;
}
/** "Hola, X" or "Oye, X" is a greeting, not the caller, unless they volunteered it or answered the name ask. */
function greetedOnly(name: string, turns: Array<{ speaker: string; text: string }>): boolean {
  const first = foldName(String(name || "").split(/\s+/)[0] || "");
  if (first.length < 2) return false;
  const greet = new RegExp(`^\\s*(?:hola|hello|hi|hey|oye|oiga)\\s*,?\\s+${first}\\b`, "iu");
  const volunteer = new RegExp(`\\b(?:soy|me\\s+llamo|mi\\s+nombre\\s+es|habla|a\\s+nombre\\s+de|al\\s+nombre\\s+de|this\\s+is|i'?m|my\\s+name\\s+is)\\s+${first}\\b`, "iu");
  const greeted = turns.some((t) => t.speaker === "caller" && greet.test(String(t.text || "")));
  if (!greeted) return false;
  if (turns.some((t) => t.speaker === "caller" && volunteer.test(String(t.text || "")))) return false;
  return !turns.some((t, i) => t.speaker === "caller" && greet.test(String(t.text || "")) && staffAskedName(turns, i));
}
function dropLeadingFiller(name: string): string {
  const parts = String(name || "").trim().split(/\s+/);
  if (parts.length > 1 && /^(?:pero|pues|ves|vea|mira|oye|oiga|diga|dime)$/iu.test(parts[0])) return parts.slice(1).join(" ");
  return name;
}
/** "la primera orden va a ser a nombre de X" / "otra orden para X" labels one sub-order, not the ticket. */
function subOrderLabels(turns: Array<{ speaker: string; text: string }>): Set<string> {
  const out = new Set<string>();
  const add = (name: string) => { const n = cleanFirstName(name) || name; if (n && !NOT_NAMES.test(n) && !NOT_NAME.test(n)) out.add(foldName(n)); };
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const text = String(t.text || "");
    for (const m of text.matchAll(/\b(?:primera|segunda|tercera|cuarta|otra|esta|esa|la)\s+orden\b[^.]{0,80}?\ba\s+nombre\s+de\s+(\p{Lu}[\p{L}'-]+)/giu)) add(m[1]);
    for (const m of text.matchAll(/\b(?:primera|segunda|tercera|cuarta|otra|esta|esa|la)\s+orden\b[^.]{0,80}?\bpara\s+(\p{Lu}[\p{L}'-]+)/giu)) add(m[1]);
    for (const m of text.matchAll(/\b(?:otra|segunda|tercera)\s+orden\s+(?:va\s+a\s+ser\s+)?para\s+(\p{Lu}[\p{L}'-]+)/giu)) add(m[1]);
  }
  return out;
}
/** Staff offers one name after a name question, and the caller agrees. A sub-order label is not that name. */
function confirmedTicketName(turns: Array<{ speaker: "caller" | "staff"; text: string }>, skip: Set<string>): string | null {
  let found: string | null = null;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff") continue;
    const text = String(turns[i].text || "");
    const recent = turns.slice(Math.max(0, i - 3), i).map((t) => t.text).join(" ");
    if (!/\b(?:nombre|name|verdad)\b/iu.test(`${text} ${recent}`)) continue;
    const names = [...text.matchAll(/\p{Lu}[\p{L}'-]{2,}/gu)].map((m) => m[0]).filter((n) => !NOT_NAMES.test(n) && !NOT_NAME.test(n) && !isFillerName(n) && !isOrderWord(n));
    const unique = [...new Set(names.map((n) => foldName(n)))];
    if (unique.length !== 1 || skip.has(unique[0])) continue;
    const chosen = names.find((n) => foldName(n) === unique[0]) || names[0];
    const rest = foldName(text).replace(foldName(chosen), " ").replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
    if (rest.some((word) => !/^(?:ok|okay|verdad|si|por|favor|please|sure|perfecto|bien|gracias|muy)$/.test(word))) continue;
    if (/(?:mos|ndo)$/.test(foldName(chosen)) && foldName(chosen).length > 5) continue;
    if (text.length > 64 && !/\b(?:nombre|name|verdad)\b/iu.test(text)) continue;
    const next = turns.slice(i + 1).find((t) => t.speaker === "caller");
    if (!next || !/^(?:s[ií]|claro|aj[aá]|yes|yeah|yep|ok(?:ay)?)(?:\s*[,.]?\s*(?:perfecto|correcto|gracias))?[.!]?\s*$/iu.test(String(next.text || "").trim())) continue;
    found = cleanFirstName(names.find((n) => foldName(n) === unique[0]) || names[0]) || names[0];
  }
  return found;
}
function dropSubOrderTicket(result: { name: string; thirdPerson: boolean; source: "staff-ask" | "vocative" | "volunteer" | "spelled"; group?: string[] } | null, turns: Array<{ speaker: "caller" | "staff"; text: string }>) {
  const subs = subOrderLabels(turns);
  const agreed = confirmedTicketName(turns, subs);
  if (!result) return agreed ? { name: agreed, thirdPerson: false, source: "staff-ask" as const } : null;
  const first = foldName(String(result.name).split(/\s+/)[0]);
  if (!subs.has(first)) return result;
  if (agreed && foldName(agreed) !== first) return { name: agreed, thirdPerson: false, source: "staff-ask" as const, ...(result.group ? { group: result.group } : {}) };
  // A staff greeting or a name-question answer stays. Only a volunteered sub-order label is dropped.
  if (subs.size >= 2 && result.source === "volunteer") return null;
  return result;
}
function nameFromTranscriptCore(turns: Array<{ speaker: "caller" | "staff"; text: string }>): ReturnType<typeof nameFromTranscriptInfo0> {
  const ticket = volunteeredTicketName(turns);
  const lead = nameAfterLead(turns);
  const offered = confirmedOfferedName(turns);
  let r = nameFromTranscriptInfoG(turns);
  const group = r?.group;
  if (r && GOODBYE_NAME.test(String(r.name).split(/\s+/)[0].replace(/[.,!?¡¿]+/g, ""))) r = null;
  if (lead && !isProductName(lead.name, turns) && (!r || foldName(r.name.split(/\s+/)[0]) === foldName(lead.preface))) {
    return { name: dropLeadingFiller(lead.name), thirdPerson: false, source: "volunteer", ...(group ? { group } : {}) };
  }
  if (!r && ticket && !isCountName(ticket) && !isRejectedNameToken(ticket.split(/\s+/)[0])) return { name: dropLeadingFiller(withoutStaffDiminutive(ticket, turns)), thirdPerson: false, source: "volunteer", ...(group ? { group } : {}) };
  if (r && greetedOnly(r.name, turns)) r = null;
  if (r && isProductName(r.name, turns)) r = null;
  if (!r && offered && !isProductName(offered, turns)) return { name: offered, thirdPerson: false, source: "staff-ask" };
  if (!r) return null;
  const first = String(r.name).split(/\s+/)[0].replace(/[.,!?¡¿]+/g, "");
  if (isCountName(r.name) || isRejectedNameToken(first)) return null;
  if (GOODBYE_NAME.test(first)) return offered && !isProductName(offered, turns) ? { name: offered, thirdPerson: false, source: "staff-ask" } : (ticket ? { name: ticket, thirdPerson: false, source: "volunteer" } : null);
  // doritas1: food words and close STT of them are not the saved name when the caller never self-identified.
  if (isFoodNameBlocked(r.name, r.source, turns) || isProductName(r.name, turns)) {
    const asked = nameFromStaffAsk(turns);
    if (asked && !isFoodNameBlocked(asked, "staff-ask", turns) && !isProductName(asked, turns)) return { name: asked, thirdPerson: false, source: "staff-ask" };
    return null;
  }
  const kept = dropLeadingFiller(withoutStaffDiminutive(r.name, turns));
  return kept === r.name ? r : { ...r, name: kept };
}
const FUNCTION_NAME = /^(?:para|por|de|del|for|to|and|or|pero|the|con)$/;
const spokenFold = (text: string) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function callerSaidToken(turns: Array<{ speaker: string; text: string }>, name: string): boolean {
  const needle = foldName(name.split(/\s+/)[0] || "");
  if (needle.length < 3) return false;
  return turns.some((turn) => (!turn.speaker || turn.speaker === "caller") && spokenFold(turn.text).includes(needle));
}
function agreed(text: string): boolean {
  const spoken = foldName(text).replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:si|aja|ok|okay|yes|yeah|claro|correcto)(?:\b|$)/.test(spoken) || (/\bsi\b|\baja\b|\bok\b/.test(spoken) && spoken.split(" ").length <= 12);
}
/** Staff asked whether this is the caller, or heard a name the caller was giving, and the caller agreed. */
function callerConfirmedStaffName(turns: Array<{ speaker: string; text: string }>, name: string): boolean {
  const needle = foldName(name.split(/\s+/)[0] || "");
  if (needle.length < 3) return false;
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff" || !spokenFold(turns[i].text).includes(needle)) continue;
    const next = turns.slice(i + 1).find((turn) => !turn.speaker || turn.speaker === "caller");
    if (!next || !agreed(next.text)) continue;
    const staff = String(turns[i].text || "");
    const words = spokenFold(staff).replace(/[^a-z ]/g, " ").split(" ").filter((word) => word.length > 2);
    const onlyTheName = words.length === 1 && words[0] === needle && /[?¿]/.test(staff);
    const identity = onlyTheName || (/[?¿]/.test(staff) && /\b(?:eres|es|verdad|usted|nombre|name)\b/iu.test(staff));
    const prev = [...turns.slice(0, i)].reverse().find((turn) => !turn.speaker || turn.speaker === "caller");
    const bare = !!words.length && words.every((word) => word === needle || /^(?:perfecto|okay|bien)$/.test(word));
    if (identity || (bare && prev && /\b(?:nombre|name)\b/iu.test(prev.text))) return true;
  }
  return false;
}
function notACallerName(name: string, turns: Array<{ speaker: string; text: string }>): boolean {
  const first = foldName(String(name || "").split(/\s+/)[0] || "");
  if (!first || FUNCTION_NAME.test(first) || isNumberName(name) || isRejectedNameToken(first)) return true;
  const caller = turns.filter((turn) => !turn.speaker || turn.speaker === "caller").map((turn) => turn.text).join(" ");
  const folded = spokenFold(caller);
  if (/(?:ar|er|ir)$/.test(first) && first.length >= 6 && !new RegExp(`\\b${first[0].toUpperCase()}${first.slice(1)}\\b`).test(caller) && !/\b(?:soy|me llamo|mi nombre|my name)\b/.test(folded)) return true;
  if (/ing$/.test(first) && /\bi(?: m| am)\s+[a-z]*ing\b/.test(folded)) return true;
  return false;
}
function callerSaidThis(name: string, turns: Array<{ speaker?: string; text: string }>): boolean {
  const raw = String(name || "").split(/\s+/)[0] || "";
  const token = foldName(raw);
  if (!token) return false;
  const cue = new RegExp(`(?:it'?s|i am|i m|soy|me llamo|mi nombre(?: es)?)\\s+${token}\\b`);
  return turns.some((turn) => {
    if (turn.speaker && turn.speaker !== "caller") return false;
    const text = String(turn.text || "");
    // "¿cómo sabe que soy X?" asks why a name was used. It is not the caller giving that name.
    if (/[?¿]/.test(text) && /\b(?:c[oó]mo|how do you|por qu[eé]|qui[eé]n te)\b/iu.test(text) && cue.test(spokenFold(text))) return false;
    if (cue.test(spokenFold(text)) && !/[?¿]/.test(text)) return true;
    if (/[?¿]/.test(text) && cue.test(spokenFold(text))) return false;
    return text.split(/[^\p{L}]+/u).includes(raw);
  });
}
/** Staff said the name immediately after a name question the caller never answered, or right after a short garbled reply. */
function echoedAfterMissingAnswer(name: string, turns: Array<{ speaker?: string; text: string }>): boolean {
  const token = String(name || "").split(/\s+/)[0];
  if (!token) return false;
  const boundary = new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "u");
  const opens = new RegExp(`^\\s*${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "u");
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    if (turn.speaker !== "staff" || !boundary.test(String(turn.text || ""))) continue;
    const prev = turns[i - 1];
    if (prev?.speaker === "staff" && /\b(?:nombre|name)\b/iu.test(String(prev.text || "")) && /[?¿]/.test(String(prev.text || ""))) {
      const longer = new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\p{L}`, "iu");
      if (turns.some((row) => row.speaker === "caller" && longer.test(String(row.text || "")))) continue;
      return true;
    }
    if (prev?.speaker === "caller" && opens.test(String(turn.text || ""))) {
      const staff = String(turn.text || "");
      if (/\b(?:you want|do you want|quieres|te\s+(?:pongo|ponemos)|deluxe\s+or\s+regular|preparad\w*\s+o\s+regular)\b/iu.test(staff)) continue;
      const said = String(prev.text || "").trim();
      if (/\d/.test(said) || new RegExp(`\\b(?:${DISH_TOKENS.join("|")}|dos|tres|two|three|four|please|quiero|fried|steak)\\b`, "iu").test(said)) continue;
      const words = said.split(/\s+/).filter(Boolean);
      if (words.length <= 4 && !/[?¿]/.test(said)) return true;
    }
  }
  return false;
}
/** The caller only repeated, as a question, a name staff had just used to address them. */
function questionsStaffAddress(name: string, turns: Array<{ speaker?: string; text: string }>): boolean {
  const token = foldName(String(name || "").split(/\s+/)[0] || "");
  if (token.length < 3) return false;
  const has = (text: string) => spokenFold(text).split(/[^a-z]+/).includes(token);
  const stated = turns.some((turn) => (!turn.speaker || turn.speaker === "caller") && !/[?¿]/.test(String(turn.text || "")) && has(String(turn.text || "")));
  if (stated) return false;
  return turns.some((turn, index) => {
    if (turn.speaker === "staff" || !/[?¿]/.test(String(turn.text || "")) || !has(String(turn.text || ""))) return false;
    const prev = [...turns.slice(0, index)].reverse().find((row) => row.speaker === "staff");
    return !!prev && new RegExp(`^\\s*${token}\\b`).test(spokenFold(String(prev.text || "")));
  });
}
/** After a name question, "No, <other name>" replaces the name said first. */
function callerRenamed(turns: Array<{ speaker?: string; text: string }>): string | null {
  let asked = false;
  let correction: string | null = null;
  for (const turn of turns) {
    if (turn.speaker === "staff" && /\b(?:nombre|name)\b/iu.test(String(turn.text || "")) && /[?¿]/.test(String(turn.text || ""))) asked = true;
    if (turn.speaker === "staff" || !asked) continue;
    const match = String(turn.text || "").match(/^\s*no\b[,.\s]+(?:(?:es|de|it'?s|its)\s+)?(\p{Lu}[\p{L}'-]{2,})\s*[.!]?\s*$/iu);
    if (!match) continue;
    const name = acceptableSpokenName(match[1]);
    if (name) correction = name;
  }
  return correction;
}
function acceptableSpokenName(word: string): string | null {
  const cleaned = cleanFirstName(word) || word;
  if (!cleaned || cleaned.length < 3) return null;
  if (NOT_NAMES.test(cleaned) || NOT_NAME.test(cleaned) || isRejectedNameToken(cleaned) || isOrderWord(cleaned) || isNumberName(cleaned)) return null;
  return cleaned;
}
/** A food or color word, then "de <Name>", is the name. The food word is not. */
function nameAfterFoodWord(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (const turn of turns) {
    if (turn.speaker === "staff" || /[?¿]/.test(String(turn.text || ""))) continue;
    const match = String(turn.text || "").match(/\b(\p{L}{2,})\s*,\s+de\s+(\p{Lu}[\p{L}'-]{2,})\s*[.!]?\s*$/u);
    if (!match) continue;
    const lead = match[1];
    if (!isOrderWord(lead)) continue;
    const name = acceptableSpokenName(match[2]);
    if (name && isOrderWord(name)) continue;
    if (name) return name;
  }
  return null;
}
/** A name offered as the order closes, or put on an add-on ("me le pones …") and echoed by staff. */
function spokenTicketName(turns: Array<{ speaker: "caller" | "staff"; text: string }>): { name: string; source: "volunteer" | "staff-ask" } | null {
  const afterFood = nameAfterFoodWord(turns);
  if (afterFood) return { name: afterFood, source: "volunteer" };
  const asked = turns.some((turn) => turn.speaker === "staff" && /\b(?:nombre|name|qui[eé]n)\b/iu.test(String(turn.text || "")) && /[?¿]/.test(String(turn.text || "")));
  if (asked) {
    for (const turn of turns) {
      if (turn.speaker !== "caller" || /[?¿]/.test(String(turn.text || ""))) continue;
      const text = String(turn.text || "");
      const end = text.match(/(?:^|[.!?]\s*)(?:ah|eh|de)\s*,?\s+(\p{Lu}[\p{L}'-]{2,})\s*[.!]?\s*$/iu);
      if (!end) continue;
      const name = acceptableSpokenName(end[1]);
      if (!name) continue;
      const whole = text.trim().split(/\s+/).length <= 3;
      const closed = /\b(?:ser[ií]a|es|va a ser|that'?s)\s+todo\b|\bthat'?s all\b|\bnada m[aá]s\b|\bes todo\b/iu.test(text);
      if (whole || closed) return { name, source: "volunteer" };
    }
  }
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff" || !/\b(?:qui[eé]n|nombre|whose|name)\b/iu.test(String(turns[i].text || ""))) continue;
    const chunk: Array<{ speaker: "caller" | "staff"; text: string }> = [];
    for (let j = i + 1; j < turns.length && j < i + 6; j++) {
      if (turns[j].speaker === "staff") break;
      chunk.push(turns[j]);
    }
    const blob = chunk.map((turn) => turn.text).join(" ");
    if (!/\b(?:me le pones|ponle|p[oó]ngale|put it under|under the name)\b/iu.test(blob)) continue;
    const inline = blob.match(/\b(?:me le pones|ponle|p[oó]ngale|put it under|under the name)\s+(\p{L}[\p{L}'-]{2,})/iu);
    const short = chunk.find((turn) => turn.text.trim().split(/\s+/).length === 1);
    const token = inline?.[1] || short?.text.trim().replace(/[.!?]/g, "") || "";
    if (!token) continue;
    for (const turn of turns.slice(i + 1)) {
      if (turn.speaker !== "staff") continue;
      const hit = [...String(turn.text).matchAll(/\p{Lu}[\p{L}'-]{2,}/gu)].map((match) => match[0]).find((word) => foldName(word) === foldName(token));
      const name = hit ? acceptableSpokenName(hit) : null;
      if (name) return { name, source: "staff-ask" };
    }
  }
  return null;
}
export function nameFromTranscriptInfo(turns: Array<{ speaker: "caller" | "staff"; text: string }>): ReturnType<typeof nameFromTranscriptInfo0> {
  let found = dropSubOrderTicket(nameFromTranscriptCore(turns), turns);
  const saidByCaller = () => {
    for (const turn of turns) {
      if (turn.speaker !== "staff") continue;
      const addressed = String(turn.text).match(/^\s*\p{Lu}[\p{L}'’-]+\s*,\s*(\p{Lu}[\p{L}'’-]+)\s*,/u);
      const token = addressed ? foldName(addressed[1]) : "";
      const named = token && turns.some((row) => {
        if (row.speaker && row.speaker !== "caller") return false;
        const text = String(row.text || "");
        if (/[?¿]/.test(text) && /\b(?:c[oó]mo|how do you|por qu[eé]|qui[eé]n te)\b/iu.test(text)) return false;
        return new RegExp(`(?:it'?s|i am|i m|soy|me llamo|mi nombre(?: es)?)\\s+${token}\\b`).test(spokenFold(text));
      });
      if (addressed && named && !notACallerName(addressed[1], turns)) return addressed[1];
    }
    return null;
  };
  if (!found?.name) {
    const said = saidByCaller();
    if (said) return { name: said, thirdPerson: false, source: "vocative" };
    const proposed = staffProposedName(turns);
    if (proposed && !notACallerName(proposed, turns) && !isProductName(proposed, turns)) return { name: proposed, thirdPerson: false, source: "staff-ask" };
    const ticket = spokenTicketName(turns);
    if (ticket && !notACallerName(ticket.name, turns) && !isProductName(ticket.name, turns)) return { name: ticket.name, thirdPerson: false, source: ticket.source };
    return found;
  }
  let name = found.name.split(/\s+/).filter((word) => !FUNCTION_NAME.test(foldName(word))).join(" ");
  const token = foldName(name.split(/\s+/)[0] || "");
  const copula = /^(?:is|es|eres|soy|this)$/.test(token);
  const said = callerSaidThis(name, turns) && !questionsStaffAddress(name, turns);
  const echoed = found.source === "vocative" && echoedAfterMissingAnswer(name, turns);
  const unsaidVocative = found.source === "vocative" && !said && !echoed;
  if (!name || notACallerName(name, turns) || unsaidVocative || questionsStaffAddress(name, turns)) {
    const said = saidByCaller();
    if (said) return { name: said, thirdPerson: false, source: "vocative" };
    const proposed = staffProposedName(turns);
    if (proposed && !notACallerName(proposed, turns) && !isProductName(proposed, turns)) return { name: proposed, thirdPerson: false, source: "staff-ask" };
    const ticket = spokenTicketName(turns);
    if (ticket && !notACallerName(ticket.name, turns) && !isProductName(ticket.name, turns)) return { name: ticket.name, thirdPerson: false, source: ticket.source };
    return null;
  }
  if (found.source === "volunteer") {
    const caller = turns.filter((turn) => !turn.speaker || turn.speaker === "caller").map((turn) => turn.text).join(" ");
    const capital = caller.includes(name.split(/\s+/)[0]);
    const self = /\b(?:soy|me\s+llamo|mi\s+nombre|my\s+name|i'?m|i\s+am)\b/iu.test(caller);
    if (!capital && !self) return null;
  }
  const renamed = callerRenamed(turns);
  if (renamed && foldName(renamed) !== foldName(name)) return { name: renamed, thirdPerson: false, source: "volunteer" };
  return name === found.name ? found : { ...found, name };
}
function nameFromTranscriptInfoG(turns: Array<{ speaker: "caller" | "staff"; text: string }>): ReturnType<typeof nameFromTranscriptInfo0> {
  const r = nameFromTranscriptInfoW(turns);
  const tp = thirdPartyNames(turns), para = esParaName(turns);
  const isTp = !!r && tp.includes(foldName(r.name.split(/\s+/)[0]));
  if (para && !tp.includes(foldName(para)) && (!r || isTp || r.source === "volunteer")) return { name: para, thirdPerson: false, source: "volunteer" };
  return isTp ? null : r;
}
function nameFromTranscriptInfoW(turns: Array<{ speaker: "caller" | "staff"; text: string }>): ReturnType<typeof nameFromTranscriptInfo0> {
  let r0 = nameFromTranscriptInfoN(turns);
  if (r0 && HONORIFIC.test(r0.name.split(/\s+/)[0])) r0 = null;
  // sophie1 (CA65a540): name ask untranscribed; caller answers "Sophie. Sophie, sí." near the close.
  if (!r0) { const rep = repeatedSelfName(turns); return rep ? { name: rep, thirdPerson: false, source: "volunteer" } : null; }
  if (/^\s*nombre\b/iu.test(r0.name)) { const n = dropNombrePrefix(r0.name, turns); if (!n) return null; r0 = { ...r0, name: n }; }
  const st = stripNameFillers(r0.name); if (!st) return null; if (st !== r0.name) r0 = { ...r0, name: st };
  const fq = firstQueSurname(turns); if (fq) return { ...r0, name: fq };
  // joseluis1: staff "Muy bien, José Luis" / a first name only → the caller's own fuller "José Luis Rangel" earlier.
  if (r0?.name) { const full = callerFullerName(turns, r0.name); if (full) r0 = { ...r0, name: full }; }
  const fix = surnameAfterReadback(turns, r0.name); return fix && fix !== r0.name ? { ...r0, name: fix } : r0;
}
/** Staff "Al nombre de Luis, ¿verdad?" + caller "no, de, de, de, de Martín" is the caller's own name.
 *  Returned as source "volunteer" (the caller said it), never as a staff vocative.
 *  Listen-only saving uses that classification: shouldPersistOrderName + rememberHeardNameIfNone.
 *  rememberHeardNameIfNone still refuses when this number already has a saved name. A bare staff name is not a correction. */
export function callerNameCorrection(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].speaker !== "staff" || !/\bnombre\s+de\s+\p{L}/iu.test(String(turns[i].text))) continue;
    const guess = String(turns[i].text).match(/\bnombre\s+de\s+(\p{L}[\p{L}'’-]+)/iu);
    const nx = turns.slice(i + 1, i + 4).find((t) => t.speaker === "caller");
    if (!nx || !/^\s*no\b/iu.test(nx.text)) continue;
    const said = [...String(nx.text).matchAll(/\p{Lu}[\p{L}'’-]{2,}/gu)].map((hit) => hit[0]).filter((word) => !isFillerName(word) && !NOT_NAMES.test(word) && !NOT_NAME.test(word) && !isRejectedNameToken(word));
    const picked = said[said.length - 1];
    if (!picked) continue;
    if (guess && foldName(picked) === foldName(guess[1])) continue;
    return picked;
  }
  return null;
}
function nameFromTranscriptInfoN(turns: Array<{ speaker: "caller" | "staff"; text: string }>): ReturnType<typeof nameFromTranscriptInfo0> {
  const corrected = callerNameCorrection(turns);
  if (corrected) return { name: corrected, thirdPerson: false, source: "volunteer" };
  const prop = staffProposedName(turns);
  let r = nameFromTranscriptInfo1(turns);
  if (r && isFillerName(r.name)) r = null;
  // acevedo1: staff "¿Acevedo?" + caller "Sí" beats a vocative/volunteer/spelled guess
  if (prop && (!r || (r.source !== "staff-ask" && foldName(r.name.split(/\s+/)[0]) !== foldName(prop)))) return { name: prop, thirdPerson: false, source: "staff-ask" };
  if (!r) return r;
  // marta1 (CAc8d287, Oct 31 1:15 PM ET): a junk "spelled" name ("Yam") never beats staff's "doña Marta" / "don X".
  if (r.source === "spelled") { const v = donaVocative(turns); if (v && foldName(v) !== foldName(r.name)) return { ...r, name: v, source: "vocative" }; }
  const n = destutterName(r.name); return n !== r.name ? { ...r, name: n } : r;
}
function nameFromTranscriptInfo1(turns: Array<{ speaker: "caller" | "staff"; text: string }>): ReturnType<typeof nameFromTranscriptInfo0> {
  let r = nameFromTranscriptInfo0(turns); if (!r) { const n = staffStatedName(turns); return n ? { name: n, thirdPerson: false, source: "staff-ask" } : r; }
  if ((r.source === "staff-ask" || r.source === "vocative") && !r.group) { const d = directNameAnswer(turns);
    if (d && foldName(d) !== foldName(r.name.split(/\s+/)[0]) && turns.some((t) => t.speaker === "caller" && NICK_CUE.test(String(t.text)))) r = { ...r, name: d }; }
  if (r.source === "vocative" || r.source === "staff-ask") { const own = callerOwnSpelling(turns, r.name.split(/\s+/)[0]); if (own) r = { ...r, name: [own, ...r.name.split(/\s+/).slice(1)].join(" ") }; }
  const full = withSurname(turns, r.name); return full && full !== r.name ? { ...r, name: full } : r;
}
const NAME_LEAD_FILLER = /^\s*(?:(?:eh+|este|pues|bueno|solamente|s[oó]lo|nom[aá]s|nada\s+m[aá]s|mire|oiga)[\s,.]+)+(?=(?:a\s+)?(?:nombre|ser[ií]a|es\s+para|para)\b)/iu;
function nameFromTranscriptInfo0(turns: Array<{ speaker: "caller" | "staff"; text: string }>): { name: string; thirdPerson: boolean; source: "staff-ask" | "vocative" | "volunteer" | "spelled"; group?: string[] } | null {
  // kevin1 (CAdd19f3, Oct 31 6:51 PM ET): "Solamente a nombre de Kevin" → "Solamente". Leading filler before a name phrase is dropped.
  turns = turns.map((t) => t.speaker === "caller" ? { ...t, text: String(t.text).replace(NAME_LEAD_FILLER, "") } : t);
  const group = groupOrderNames(turns);
  let r = nameFromTranscriptInfoBase(turns);
  // chalino1 (CAe85a69, Oct 30 6:54 PM ET): the phone digits said after the name ask ("seis", "dos noventa y cuatro")
  // became the name "Seis". Number words / digits are never names → the staff read-back ("Chalino, muy bien") instead.
  if (r && isNumberName(r.name)) r = readBackName(turns);
  if (group.length >= 2) return r ? { ...r, group } : { name: group[0], thirdPerson: true, source: "volunteer", group };
  if (r) return r;
  const callerTurns = turns.filter((t) => t.speaker === "caller");
  for (const t of callerTurns.slice(-3)) {
    const m = String(t.text).trim().match(/^([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,}(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,}){0,2})\.?$/u);
    if (m && !isNumberName(m[1]) && !isRejectedNameToken(m[1].split(/\s+/)[0]) && !NOT_NAME.test(m[1].split(/\s+/)[0]) && !skipVocativeToken(m[1].split(/\s+/)[0]) && !isFoodNameBlocked(m[1], "volunteer", turns)) return { name: m[1], thirdPerson: false, source: "volunteer" };
  }
  return null;
}
const SELF_NAME = /(?<![\p{L}])(?:soy|me\s+llamo|mi\s+nombre\s+es|(?:le\s+)?habla|my\s+name\s+is|i'?m)\s+(\p{L}[\p{L}'’-]+)(?:\s+(\p{L}[\p{L}'’-]+))?/giu;
const INTRO_CUE = /(?<![\p{L}])(?:this\s+is|it'?s|es)\s+(\S(?:.{0,80}))/iu;
const INTRO_NOT_NAME = /^(?:with|the|from|for|at|and|of|in|on|to|a|an|de|del|con|para|por|la|el|los|las|un|una|calling|here|just|about)$/iu;
/** "this is" / "it's" / "es" plus a capitalized name. A lowercase word, an adjective, or a longer phrase is not a name. */
export function introName(text: string): string | null {
  const m = String(text || "").match(INTRO_CUE);
  if (!m) return null;
  const rest = m[1].split(/[.,!?¿¡]/)[0].replace(/["“”']/g, " ").replace(/\s+/g, " ").trim();
  const proper = rest.match(/^(\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)?)/u);
  if (!proper) return null;
  const first = proper[1].split(/\s+/)[0];
  if (NOT_NAMES.test(first) || NOT_NAME.test(first) || INTRO_NOT_NAME.test(first)) return null;
  const after = rest.slice(proper[1].length).trim();
  if (/^(?:with|from|de|del|con)\b/iu.test(after)) return null;
  return cleanFullName(proper[1]);
}
function introLeads(text: string): boolean {
  return /^(?:(?:hi|hey|hello|hola|ah|oh|um|uh|yeah|yes|yep|ok(?:ay)?|bueno|pues|este|s[ií]|no|nop)[,.\s]+)*(?:this\s+is|es)\s+(?!para\b)/iu.test(String(text || "").trim());
}
export function rejectedIntroText(text: string): boolean {
  return introLeads(text) && !introName(text);
}
/** Staff read back a piece of a non-name ("normales" → "Norm", "this is crazy" → "Crazy"). */
function echoOfNonName(echo: string, turns: Array<{ speaker: string; text: string }>): boolean {
  const e = foldName(echo);
  if (e.length < 3) return false;
  return turns.some((t) => t.speaker === "caller" && String(t.text || "").split(/\s+/).some((word) => {
    const w = foldName(word);
    const related = w === e || (w.length > e.length && w.startsWith(e));
    return related && (NOT_NAMES.test(word) || rejectedIntroText(t.text));
  }));
}
/** "this is Zander" / "soy Osmar Lira" is a guest name. "this is Demi with the Dollar General" is an affiliation — "with" is not a surname, and the phrase is not a pickup name. */
export function selfIntroName(text: string): string | null {
  const introduced = introName(text);
  if (introduced) return introduced;
  let found: string | null = null;
  SELF_NAME.lastIndex = 0;
  for (const m of String(text || "").matchAll(SELF_NAME)) {
    const first = m[1];
    const second = m[2];
    if (!first || INTRO_NOT_NAME.test(first) || NOT_NAMES.test(first) || NOT_NAME.test(first)) continue;
    if (second && INTRO_NOT_NAME.test(second)) {
      if (/\b(?:with|from)\s+(?:the|a|an)\b/iu.test(text)) { found = null; continue; }
      const n = cleanFullName(first) || first;
      if (n) found = n;
      continue;
    }
    const raw = second && !INTRO_NOT_NAME.test(second) ? `${first} ${second}` : first;
    const n = cleanFullName(raw) || raw;
    if (n && !NOT_NAMES.test(n.split(/\s+/)[0]) && !NOT_NAME.test(n.split(/\s+/)[0])) found = n;
  }
  return found;
}
/** Names the caller gave as their own ("soy Osmar Lira"), or a name they said that staff then addresses them by.
 *  "a nombre de X" / "para X" are ticket labels, not this. */
export function callerIdentityName(turns: Array<{ speaker: string; text: string }>): string | null {
  let explicit: string | null = null;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const n = selfIntroName(String(t.text || ""));
    if (n) explicit = n;
  }
  if (explicit) return explicit;
  let bare: string | null = null;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    const stripped = String(t.text || "")
      .replace(/\ba\s+nombre\s+de\s+\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?/gu, " ")
      .replace(/\b(?:es\s+para|para)\s+(?:el\s+|la\s+)?\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?/gu, " ");
    for (const m of stripped.matchAll(/(?:^|[.!?]\s+)(\p{Lu}[\p{L}'-]{2,}(?:\s+\p{Lu}[\p{L}'-]{2,})?)/gu)) {
      const n = cleanFullName(m[1]) || m[1];
      const first = n.split(/\s+/)[0];
      if (!first || NOT_NAMES.test(first) || NOT_NAME.test(first)) continue;
      const lead = new RegExp(String.raw`^\s*(?:¿\s*)?${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\b`, "u");
      if (turns.some((u) => u.speaker === "staff" && lead.test(String(u.text || "")))) bare = n;
    }
  }
  return bare;
}
/** "a nombre de X" ticket labels (not the caller's own "soy X"). */
function callerTicketNames(turns: Array<{ speaker: string; text: string }>): string[] {
  const out: string[] = [];
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    for (const m of String(t.text || "").matchAll(/\ba\s+nombre\s+de\s+(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?)/gu)) {
      const n = cleanFullName(m[1]) || m[1];
      if (n && !NOT_NAMES.test(n.split(/\s+/)[0])) out.push(n);
    }
  }
  return out;
}
function nameFromTranscriptInfoBase(turns: Array<{ speaker: "caller" | "staff"; text: string }>): { name: string; thirdPerson: boolean; source: "staff-ask" | "vocative" | "volunteer" | "spelled" } | null {
  const spelled0 = spelledNameFromCall(turns);
  // gustavo1: "a nombre de Gustavo" + staff "Gustavo, muy bien" beats a spelled result that isn't that name.
  const askConf = spelled0 ? nameFromStaffAsk(turns) : null;
  const confirmed = !!askConf && turns.some((t) => t.speaker === "staff" && foldName(t.text).includes(foldName(askConf)));
  const spelled = spelled0 && confirmed && !foldName(askConf!).startsWith(foldName(spelled0)) && !foldName(spelled0).startsWith(foldName(askConf!)) ? null : spelled0;
  if (spelled) return { name: spelled, thirdPerson: false, source: "spelled" };
  const fromAsk = nameFromStaffAsk(turns);
  const fromVoc = fromAsk ? null : nameFromStaffVocative(turns);
  // joseA1: volunteered "Es José Acevedo" — prefer full volunteer over staff vocative ("Gracias, José")
  // francisco1 (CA69876b): "Ah, sería nombre de Francisco" with no staff ¿Nombre? (audio drop) — still volunteer pickup name
  let fromVol: string | null = null;
  // agustin1: group order — caller assigns sub-orders to 3+ different "para X" names → those are ticket labels, not the caller's pickup name
  const paraNames = new Set(turns.filter((t) => t.speaker === "caller").map((t) => thirdPersonName(t.text)).filter((n): n is string => !!n).map((n) => foldName(n)));
  const groupPara = paraNames.size >= 3;
  for (const t of turns) {
    if (t.speaker !== "caller") continue;
    // luke1: "Mi español es muy mal" is not a volunteer name (PHRASE bare "es " would yield Muy Mal)
    if (/\bmi\s+espa[nñ]ol\b/iu.test(t.text) || /\bes\s+muy\s+mal\b/iu.test(t.text)) continue;
    // Verb match case-insensitive; name token must be a real capitalized name (reject "Ah, es en")
    const seriaNombre = /\bser[ií]a\s+(?:el\s+)?nombre\s+(?:de\b|(?=\s+\p{Lu}))/iu.test(t.text)
      || /\b(?:el\s+)?nombre\s+ser[ií]a\b/iu.test(t.text)
      || /\bal\s+nombre\s+de\s+(?=\p{Lu})/u.test(t.text)
      || /^\s*[aA]l?\s+nombre\s+de\s+(?=\p{Lu})/u.test(t.text); // kevin1: bare "A nombre de Kevin" (after filler strip)
    // English volunteer: "Yeah, it's Josh." / "I'm Josh" / "my name is Josh" (josh1 CAaaa9a2)
    // ca20b6c0: "puedo aportar una orden para Carlos" / "una orden para X" = pickup ticket name
    const ordenPara = /\b(?:una?\s+)?(?:[oó]rden|pedido)\s+para\b/iu.test(t.text);
    if (!seriaNombre && !ordenPara && !/\b(?:(?:es|est[aá]|sigue)(?:\s+al?\s+nombre\s+de)?|mi\s+nombre\s+es|me\s+llamo|soy|my\s+name\s+is|i'?m|it'?s)\s+\S+/iu.test(t.text)) continue;
    // pickup-only: es para / it's for / orden para X (daryl1 / ca20b6c0) — never "For X" identity
    if (/\bes\s+para\b/iu.test(t.text) || /\bit'?s\s+for\b/iu.test(t.text) || ordenPara) {
      if (groupPara) continue;
      const n = thirdPersonName(t.text);
      if (n && n.trim().length >= 2 && !NOT_NAMES.test(n.split(/\s+/)[0]) && /^\p{Lu}/u.test(n)) {
        if (!fromVol || n.split(/\s+/).length > fromVol.split(/\s+/).length || (n.split(/\s+/).length === fromVol.split(/\s+/).length && n.length > fromVol.length))
          fromVol = n;
      }
      continue;
    }
    const n = seriaNombre ? (thirdPersonName(t.text) || nameFromAnswer(t.text)) : (thirdPersonName(t.text) || nameFromAnswer(t.text));
    // joseA1: "Ah, es en" → null/En lose to "Es José Acevedo"
    if (!n || n.trim().length < 3 || NOT_NAMES.test(n.split(/\s+/)[0])) continue;
    if (!/^\p{Lu}/u.test(n)) continue;
    if (!fromVol || n.split(/\s+/).length > fromVol.split(/\s+/).length || (n.split(/\s+/).length === fromVol.split(/\s+/).length && n.length > fromVol.length))
      fromVol = n;
  }
  let name = fromAsk || fromVol || staffProposedName(turns) || fromVoc;
  if (!name) return null;
  const f = foldName(name);
  // Pickup-only: para/for/recoger/picking-up. Bare "Chuy." / "De Luis." after name-ask = customer (ticket + name log).
  let thirdPerson = turns.some((t) => t.speaker === "caller" && (() => { const n = thirdPersonName(t.text); return !!n && foldName(n) === f; })());
  // jorge1: "A nombre de Jorge. Jorge va a pasar por ellos." = pickup/ticket only, not caller identity
  if (!thirdPerson && turns.some((t) => t.speaker === "caller" && /\bva\s+a\s+pasar\s+por\b/iu.test(t.text)
    && (foldName(nameFromAnswer(t.text) || "") === f || foldName(thirdPersonName(t.text) || "") === f
      || new RegExp(String.raw`\b${f}\b`, "iu").test(t.text)))) {
    thirdPerson = true;
  }
  // miguel1 (CA807990d6): "pasa ahí mi esposo" + staff "Ah, es para" + "Miguel Gutiérrez" → ticket/pickup only, never caller contact.
  if (!thirdPerson) {
    // diana-menudo1: "soy Diana, la esposa de Pedro" only says who she is to Pedro — not a different pickup person
    const spousePickup = turns.some((t) => t.speaker === "caller" && /\b(?:mi\s+)?(?:esposo|esposa|marido|mujer|husband|wife)\b/iu.test(String(t.text).replace(/(?<![\p{L}])(?:la|el|su|y\s+la|y\s+el)\s+(?:esposo|esposa|marido|mujer)\s+de\s+\p{L}+|(?<![\p{L}])(?:\p{Lu}\p{L}+'s|the)\s+(?:husband|wife)(?![\p{L}])/gu, "")));
    const staffEsPara = turns.some((t, i) => t.speaker === "staff" && /\bes\s+para\b/iu.test(t.text) && (!/\bes\s+para\s+\p{Lu}/u.test(t.text) || foldName(thirdPersonName(t.text) || "") === f) && turns.slice(i).some((u) => u.speaker === "caller" && foldName(nameFromAnswer(u.text) || "") === f));
    if (spousePickup || staffEsPara) thirdPerson = true;
  }
  // miguelPickup1 (CAa4bd2b): staff "¿…la va a recoger?" + caller "Miguel" → pickupOnly ticket name (beats vocative Juan).
  if (!thirdPerson) {
    const staffPickupWho = turns.some((t, i) => t.speaker === "staff" && PICKUP_WHO_ASK.test(t.text)
      && turns.slice(i + 1, i + 8).some((u) => {
        if (u.speaker !== "caller") return false;
        let n = nameFromAnswer(u.text);
        if (!n) {
          const bare = u.text.match(/^\s*¿\s*([\p{Lu}][\p{L}'-]+(?:\s+[\p{Lu}][\p{L}'-]+)?)\s*\?\s*$/u);
          if (bare && !NOT_NAMES.test(bare[1].split(" ")[0])) n = cleanFullName(bare[1]);
        }
        return !!n && foldName(n) === f;
      }));
    if (staffPickupWho) thirdPerson = true;
  }
  let source: "staff-ask" | "vocative" | "volunteer" = fromAsk ? "staff-ask" : fromVol ? "volunteer" : "vocative";
  // agustin1b: factory group — "para Tony/Sandro/…" are pickup/ticket names only; staff-greeted caller name is not third-person even if "para <same>" appears on their own sub-order
  {
    const paraNames = new Set<string>();
    for (const turn of turns) {
      if (turn.speaker !== "caller") continue;
      for (const m of turn.text.matchAll(/\b(?:esa\s+(?:ser[ií]a|es)\s+|esa\s+orden\s+(?:ser[ií]a\s+)?(?:es\s+)?|ese\s+es\s+|es\s+)?para\s+(?:el\s+|la\s+)?(\p{Lu}[\p{Ll}áéíóúñ]+)/gu)) {
        const pn = cleanFirstName(m[1]);
        if (pn && !NOT_NAMES.test(pn)) paraNames.add(foldName(pn));
      }
      for (const m of turn.text.matchAll(/\bpara\s+el\s+(chaparro)\b/giu)) {
        paraNames.add(foldName(m[1]));
      }
    }
    if (paraNames.size >= 2) {
      for (const pn of paraNames) {
        // mark ticket-only for everyone except the resolved caller name
        if (pn !== f) {
          // find an original casing to mark
          for (const turn of turns) {
            if (turn.speaker !== "caller") continue;
            const m = turn.text.match(new RegExp(String.raw`\bpara\s+(?:el\s+|la\s+)?(\p{Lu}[\p{Ll}áéíóúñ]+)`, "u"));
            // mark via fold match below
          }
        }
      }
      // Prefer staff greeting name over a late false vocative; clear thirdPerson when name matches staff greeting
      if (fromVoc && foldName(fromVoc) === f) thirdPerson = false;
      // Mark all para-* names that are NOT the caller as order-only
      for (const turn of turns) {
        if (turn.speaker !== "caller") continue;
        for (const m of turn.text.matchAll(/\bpara\s+(?:el\s+|la\s+)?(\p{Lu}[\p{Ll}áéíóúñ]+|chaparro)\b/giu)) {
          const raw = m[1];
          const pn = cleanFirstName(/^[a-z]/.test(raw) ? raw[0].toUpperCase() + raw.slice(1).toLowerCase() : raw);
          if (pn && foldName(pn) !== f) markOrderOnlyName(pn);
        }
      }
    }
  }
  // CAb3ee43a: caller already said who they are ("soy Osmar Lira"; staff "Osmar,"). A later
  // "a nombre de Ulises" is the other ticket, not a new identity — even when it answers "¿a nombre de quién?".
  {
    const ident = callerIdentityName(turns);
    if (ident) {
      const identFirst = foldName(ident.split(/\s+/)[0]);
      const nameFirst = foldName(String(name).split(/\s+/)[0]);
      const tickets = callerTicketNames(turns).filter((n) => foldName(n.split(/\s+/)[0]) !== identFirst);
      for (const tk of tickets) markOrderOnlyName(tk);
      if (nameFirst !== identFirst && tickets.some((n) => foldName(n.split(/\s+/)[0]) === nameFirst)) {
        name = ident;
        thirdPerson = false;
        source = /\b(?:soy|me\s+llamo|mi\s+nombre\s+es|habla|this\s+is|my\s+name\s+is|i'?m)\b/iu.test(turns.filter((t) => t.speaker === "caller").map((t) => t.text).join(" ")) ? "volunteer" : "vocative";
      }
    }
  }
  if (thirdPerson) markOrderOnlyName(name);
  // caguamas1: street token ≠ customer name (e.g. Williams from delivery address)
  const streets = streetTokensFromTurns(turns);
  if (streets.has(foldName(name.split(/\s+/)[0] || ""))) return null;
  return { name, thirdPerson, source };
}

const NUM_TOKEN = /^(?:\d+|cero|uno?|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|diecis[eé]is|diecisiete|dieciocho|diecinueve|veinte|veinti\p{L}+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien(?:to)?|mil|y|as[ií]|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|and|oh)$/iu;
/** chalino1: "Seis", "Noventa Y Así", "2 6 2" — a number, never a name. */
export function isNumberName(name: string): boolean {
  const w = String(name || "").trim().split(/[\s.,-]+/).filter(Boolean);
  // cmissing1: sign-offs are never a name ("Bye" from "Bye." at the end of the call)
  if (w.length && w.every((x) => /^(?:bye|byebye|goodbye|bye-bye|thanks?|thank|you|later|see|ya|cheers|adios|adi[oó]s|ciao|chao|chau|gracias|okay|ok|hasta|luego|serious|seriously|yeah|yes|yep|yup|sure|really|what|right|hello|hi|hey|no|nope|uh|um|huh|si|s[ií]|bueno|claro|oye|mande|disc[uú]lp(?:e|a)(?:me|nos)?|perd[oó]n(?:e|eme|ame)?|con|permiso)$/i.test(x))) return true; // dayana1: Discúlpeme / Con permiso
  return !w.length || /\d/.test(name) || w.every((x) => NUM_TOKEN.test(foldName(x).replace(/[^a-z0-9]/g, "")));
}
function readBackName(turns: Array<{ speaker: "caller" | "staff"; text: string }>): { name: string; thirdPerson: boolean; source: "staff-ask" } | null {
  const ask = /\b(?:tu|su)\s+nombre\b|\bnombre\b.*\?|\byour\s+name\b|\bname\s+for\b/iu;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].speaker !== "staff" || !ask.test(turns[i].text)) continue;
    for (const t of turns.slice(i + 1, i + 5)) {
      const m = t.speaker === "staff" && String(t.text).trim().match(/^([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})\s*[,.]\s*(?:muy\s+bien|ok(?:ay)?|perfecto|gracias|listo|got\s+it|thank)/u);
      if (m && !isNumberName(m[1]) && !NOT_NAME.test(m[1]) && !NOT_NAMES.test(m[1])) return { name: m[1], thirdPerson: false, source: "staff-ask" };
    }
    for (const t of turns.slice(i + 1, i + 3)) {
      if (t.speaker !== "caller") continue;
      const c = [...String(t.text).matchAll(/\b([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})\b/gu)].map((m) => m[1]).filter((x) => !isNumberName(x) && !NOT_NAME.test(x) && !NOT_NAMES.test(x));
      if (c.length === 1) return { name: c[0], thirdPerson: false, source: "staff-ask" };
    }
    return null;
  }
  return null;
}

// guero1 (CA0376b4, Oct 31 12:43 PM ET): staff "A ver, ¿cómo te voy a poner? Güero, … así." — staff states the order name
// right after its own name question (caller: "como tú quieras") → that name.
const STAFF_NAME_Q = /(?:c[oó]mo te (?:voy a )?pongo|c[oó]mo (?:te|le) voy a poner|a nombre de qui[eé]n|a qu[eé] nombre|what name)\??/i;
const NOT_STAFF_NAME = /^(?:ok(?:ay)?|bueno|a|ver|as[ií]|s[ií]|no|pues|este|eh|mmm|claro|gracias|bye|perfecto|listo|y|o)$/i;
export function staffStatedName(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = turns.length - 1; i >= 0; i--) { const t = turns[i]; if (t.speaker !== "staff") continue; const m = String(t.text).match(STAFF_NAME_Q); if (!m) continue;
    const after = String(t.text).slice((m.index || 0) + m[0].length).trim();
    const w = after.match(/^[¿¡"]?([A-ZÁÉÍÓÚÑÜ][a-záéíóúñü]{2,})\b[,.!]?/u);
    if (w && !NOT_STAFF_NAME.test(w[1])) return w[1]; }
  return null;
}

/** rolando1 (CA4f6740, Oct 31 1:21 PM ET): "Ro-Rolando" (STT stutter) → "Rolando"; also "Ma- Marta", "Ro Rolando". */
export function destutterName(name: string): string {
  return String(name || "").replace(/(^|\s)([A-Za-zÁÉÍÓÚÑáéíóúñü]{1,4})[-‐–]\s*([A-Za-zÁÉÍÓÚÑáéíóúñü]{3,})/gu, (m, sp, a, b) => (foldName(b).startsWith(foldName(a)) ? sp + b.charAt(0).toUpperCase() + b.slice(1) : m))
    .replace(/(^|\s)([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{0,3})\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{3,})/gu, (m, sp, a, b) => (a.length < b.length && foldName(b).startsWith(foldName(a)) ? sp + b : m));
}
/** Staff's "doña Marta" / "don Rafa" (a respectful vocative naming the caller). */
export function donaVocative(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = turns.length - 1; i >= 0; i--) { const t = turns[i]; if (t.speaker !== "staff") continue;
    const m = String(t.text).match(/\b(?:[Dd]oña|[Dd]on)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})\b/u); if (m) return m[1]; }
  return null;
}

// acevedo1 (CA99d48f, Oct 31 1:46 PM ET): staff filler "Okay, permíteme." became the order name. Fillers are never names
// (accent/spelling-insensitive: permíteme, permiteme, permítame, permitame, permitime, pérmitame…).
// hector2 (CA17937e): staff "¿Táqueros?" (tortilla style ask) + "Sí" saved as the name. Menu / style words are never names.
const FOOD_STAFF_WORD = /^(?:(?:los|las|el|la|de|del)\s+)?(?:taquer[oa]s?|comal(?:es)?|harina|maiz|tacos?|quesadillas?|gorditas?|burritos?|burros?|tortas?|sopes?|sopesa[sz]os?|tostadas?|tamales?|menudos?|pozoles?|birria|bistec|biste|asada|pastor|alpastor|carnitas|chorizo|pollo|cabeza|lengua|tripas?|buche|prensado|deshebrada|picadillo|costilla|horchata|aguacat[ea]?s?|guacamole|guac|nopales|frijoles|arroz|queso|crema|cebolla|cilantro|jamaica|tamarindo|aguas?|refrescos?|cocas?|deluxe|regulares?|grandes?|chic[oa]s?|doradas?|doritas|duritas|volcan(?:es)?|fritas?|preparad[oa]s?|verduras?|todo|cebolla|cilantro|salsa|picante|picoso|frijoles?|arroz|crema|queso)$/;
export function isFillerName(name: string): boolean {
  const f = String(name || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z ]/g, "").trim();
  return FOOD_STAFF_WORD.test(f) || /^(?:serian?|seria|son|seran?|es|eso|esto|entonces|total|cuanto|cuantos|listo|muy bien|perfecto|claro|gracias|okey|okay|ok|amables?|favor|porfa|porfavor|solamente|solo|nomas|nada mas|pues|bueno|este|mire|oye|cierto|ciertos?|verdad|seguro|exacto|correcto|neta|vale|sale|simon|orale|andale|actitud|disculpe?|perdon|oiga|joven|senorita|senora|senor|amigo|amiga)$/.test(f) || /^(?:perm[ei]t[aei]?me(?:lo)?|permita(?:me)?|permiso|espere(?:me)?|esperame|espera|aguanta(?:me)?|aguantame|deja(?:me)?|dejame|dejeme|un momento|momentito|ahorita|orale|sale|va|vale|mano|joven|oiga|oye|senor|senora|amigo|amiga|compa|jefe|jefa|mija|mijo|hold on|one moment|one sec)$/.test(f);
}
/** A yes anywhere in the reply confirms the proposed name. A denial, or a different name in its place, does not. */
function confirmsProposedName(reply: string, name: string): boolean {
  const text = String(reply || "").trim();
  if (!text) return false;
  const folded = text.normalize("NFD").replace(/\p{M}/gu, "");
  if (/^\s*(?:no|nop|nope)\b/iu.test(folded)) return false;
  const yes = /(?:^|[^\p{L}])(?:s[ií]|sip|claro|correcto|as[ií]\s+es|exacto|aj[aá]|yes|yeah|yep|yup|correct|that'?s\s+right|right|sure|ok(?:ay)?)(?![\p{L}])/iu;
  if (!yes.test(text) && !yes.test(folded)) return false;
  const other = (word: string) => foldName(word) !== foldName(name) && !isFillerName(word) && !NOT_NAMES.test(word) && !NOT_NAME.test(word) && !isNumberName(word);
  const named = [...text.matchAll(/(?:soy|me\s+llamo|mi\s+nombre\s+es|my\s+name\s+is|it'?s|es)\s+(\p{Lu}[\p{L}'’-]{2,})/giu)].map((hit) => hit[1]).filter(other);
  if (named.length) return false;
  const rest = folded.replace(/(?:^|[^\p{L}])(?:si|sip|claro|correcto|asi\s+es|exacto|aja|yes|yeah|yep|yup|correct|that'?s\s+right|right|sure|ok(?:ay)?|esta|bien|gracias|por|favor|oiga|oye)(?![\p{L}])/giu, " ").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  const leftover = [...text.matchAll(/\p{Lu}[\p{L}'’-]{2,}/gu)].map((hit) => hit[0]).filter(other);
  return !(leftover.length && rest.split(" ").filter(Boolean).length <= leftover.length + 1);
}
/** Staff proposes a name as a bare question ("¿Acevedo?") and the caller says yes → that name. */
export function staffProposedName(turns: Array<{ speaker: "caller" | "staff"; text: string }>): string | null {
  for (let i = 0; i < turns.length - 1; i++) { const t = turns[i]; if (t.speaker !== "staff") continue;
    const m = String(t.text).match(/(?:^|[¿?]\s*)(?:(?:usted|t[uú])\s+)?(?:eres|es)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})\s*\?/iu)
      || String(t.text).match(/\b(?:is\s+this|this\s+is)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})\s*\?/iu)
      || String(t.text).match(/\b(?:nombre de|name(?:'s| is)?)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})\b/u)
      || String(t.text).match(/\b([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})\s*,\s*¿?\s*verdad\b/u)
      || String(t.text).trim().match(/^¿?\s*(?:(?:[Dd]on|[Dd]oña|[Ee]res|[Ee]s)\s+)?([A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,}(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,})?)\s*\?$/u); if (!m) continue;
    const name = m[1]; if (isFillerName(name) || NOT_NAME.test(name) || NOT_NAMES.test(name) || NOT_STAFF_NAME.test(name) || isNumberName(name)) continue;
    if (/^(?:Comal|Harina|Bistec|Pastor|Delivery|Domicilio|Pickup|Mande|Cu[aá]ntos?|Cu[aá]ntas?|Qu[eé]|D[oó]nde|Adónde|Ad[oó]nde|Algo|Nada|Verdad|Seguro|Preparadas?|Doradas?|Regulares?|Okay|Bueno|Listo|Everything|Anything|Something|Nombre|Name)$/i.test(name.split(/\s+/)[0])) continue;
    const nx = turns.slice(i + 1).find((x) => x.speaker === "caller");
    if (nx && confirmsProposedName(String(nx.text || ""), name)) return name; }
  return null;
}

// giancarlo1 (CA978a75): STT "Allá en Carlos" for Giancarlo. A heard name that sounds like the caller's known name is the known name.
const joinFold = (s: string) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
const phon = (s: string) => joinFold(s).replace(/^h/, "").replace(/ll|y/g, "y").replace(/[jg](?=[ei])/g, "j").replace(/qu|k|c(?=[aou])/g, "k").replace(/z|c(?=[ei])/g, "s").replace(/v/g, "b").replace(/(.)\1+/g, "$1").replace(/s$/, "");
function lev(a: string, b: string): number { const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return d[b.length]; }
/** True when heard (joined letters, phonetic) is close to known: edit ratio ≤ 0.34, or a shared tail ≥ 5 letters covering most of known. */
export function soundsLikeName(heard: string, known: string): boolean {
  const a = phon(heard), b = phon(known); if (a.length < 3 || b.length < 3) return false; if (a === b) return true;
  if (lev(a, b) / Math.max(a.length, b.length) <= 0.34) return true;
  let k = 0; while (k < a.length && k < b.length && a[a.length - 1 - k] === b[b.length - 1 - k]) k++;
  return k >= 5 && k >= b.length * 0.55 && Math.abs(a.length - b.length) <= 3;
}
/** Multi-word answer led by a filler/place word ("Allá en Carlos", "En Carlos", "Pues Juan Pérez") is a mishearing, not a name. */
export const FILLER_LEAD = /^(?:all[aá]|aqu[ií]|ac[aá]|ah[ií]|en|pues|este|eh|ah|oh|um|uh|y|o|la|el|por|para\s+all[aá])\s+\S/iu;
export function isFillerLedName(name: string): boolean { const n = String(name || "").trim(); return n.split(/\s+/).length >= 2 && FILLER_LEAD.test(n); }
/** Heard order name vs caller memory → the known name when it sounds alike; null when it's filler-led junk; else heard. */
/** saulbecerra1: the caller said the name and staff echoed it back ("Saúl, muy bien, Saúl Becerra") → it's what was said, not a near-miss. */
export function staffConfirmedName(heard: string, turns?: Array<{ speaker?: string; text?: string }> | null): boolean {
  const fold = (x: string) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const first = fold(String(heard || "").trim().split(/\s+/)[0] || ""); if (first.length < 3 || !Array.isArray(turns)) return false;
  const re = new RegExp(`(?<![\\p{L}])${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u");
  const said = (sp: (s: string) => boolean) => turns.some((t) => sp(String(t?.speaker || "")) && re.test(fold(String(t?.text || ""))));
  return said((s) => /staff/i.test(s)) && said((s) => /caller|customer/i.test(s));
}
export function snapToKnownName(heard: string | null | undefined, known: Array<string | null | undefined>, turns?: Array<{ speaker?: string; text?: string }> | null): string | null {
  const h = String(heard || "").trim(); if (!h) return null;
  const kept = known.map((k) => (k ? cleanFirstName(k) || String(k).trim() : "")).find(Boolean) || null;
  const wordFold = (word: string) => foldName(word).replace(/[^a-z]/g, "");
  if (kept && Array.isArray(turns) && turns.some((t) => rejectedIntroText(String(t?.text || "")) && String(t?.text || "").split(/\s+/).some((word) => wordFold(word) === wordFold(h)))) return kept;
  if (staffConfirmedName(h, turns) && !isFillerLedName(h)) return h;
  for (const k of known) { if (!k) continue; const kf = cleanFirstName(k) || k;
    if (soundsLikeName(h, k)) return k; if (soundsLikeName(h, kf)) return kf; }
  return isFillerLedName(h) ? null : h;
}

// lupita2 (CAbcdfda): caller answered staff's name ask ("¿Me das su nombre?" → "Lupita") but Elvi's cart ended empty → mau1 skipped memory.
// A direct answer to staff's name ask means an order was placed: persist it even with an empty cart. Volunteer/vocative names keep mau1.
export function shouldPersistOrderName(hasOrder: boolean, source: string | null | undefined, turns?: Array<{ speaker: string; text: string }>, name?: string | null): boolean {
  // doritas1: a dish token (or a close STT of one) is never written to caller memory.
  if (name && isFoodNameBlocked(name, source, turns)) return false;
  if (hasOrder) return true;
  if (source !== "staff-ask") return false;
  return !turns || turns.some((t) => t.speaker === "staff" && /\b(?:nombre|name)\b/iu.test(String(t.text)));
}
