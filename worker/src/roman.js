// Hangul to Latin letters (Revised Romanization, syllable by syllable, without the sound-change rules).
// Jason wants Korean only in lyrics: any Korean left in a name or headline is drawn this way.
const INI = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const MED = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
const FIN = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];
// Compatibility letters (ㄱ, ㅏ …) on their own
const JAMO = "g kk gs n nj nh d tt r lg lm lb ls lt lp lh m b pp bs s ss ng j jj ch k t p h a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i".split(" ");

export const hasHangul = (s) => /[ᄀ-ᇿㄱ-ㆎ가-힣]/.test(s);

export function romanize(str) {
  str = String(str ?? "");
  if (!hasHangul(str)) return str;
  let out = "", prevHangul = false;
  for (const ch of str) {
    const c = ch.codePointAt(0);
    let r = null;
    if (c >= 0xac00 && c <= 0xd7a3) { const i = c - 0xac00; r = INI[Math.floor(i / 588)] + MED[Math.floor((i % 588) / 28)] + FIN[i % 28]; }
    else if (c >= 0x3131 && c <= 0x3163) r = JAMO[c - 0x3131] || "";
    if (r == null) { out += ch; prevHangul = false; continue; }
    out += prevHangul ? r : r.charAt(0).toUpperCase() + r.slice(1); // capital at the start of each Korean word
    prevHangul = true;
  }
  return out;
}
