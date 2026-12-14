/**
 * LEET変換(ホモグリフ置換)。
 * 入力テキストに含まれる大文字アルファベット A-Z を、見た目がそっくりな
 * 別の Unicode 文字(ホモグリフ)にランダムで置き換える。
 * 大文字のみ対応。小文字・数字・記号・日本語などはそのまま残す。
 */

// 各文字の候補ホモグリフ(空白区切り)。表示上は同じに見えるが別コードポイント。
const LEET_TABLE_RAW: Record<string, string> = {
  A: 'А Α Ꭺ ꓮ ᗅ Ａ',
  B: 'В Β Ᏼ ꓐ Ｂ',
  C: 'С Ϲ Ꮯ ꓚ Ｃ Ⅽ',
  D: 'Ꭰ ꓓ Ｄ Ⅾ',
  E: 'Е Ε Ꭼ ꓰ ⴹ Ｅ',
  F: 'Ϝ ꓝ ᖴ Ｆ',
  G: 'Ԍ Ꮐ ꓖ Ｇ',
  H: 'Н Η Ꮋ ꓧ ᕼ Ｈ',
  I: 'І Ι Ӏ ǀ ꓲ ⵏ Ⅰ',
  J: 'Ј Ꭻ ᒍ Ｊ',
  K: 'К Κ Ꮶ ꓗ Ｋ K',
  L: 'Ꮮ ꓡ ᒪ Ｌ Ⅼ',
  M: 'М Μ Ꮇ ꓟ Ｍ Ⅿ',
  N: 'Ν ꓠ Ｎ',
  O: 'О Ο Օ ꓳ ⵔ Ｏ',
  P: 'Р Ρ Ꮲ ꓑ Ｐ',
  Q: 'ⵕ 𝖰 Ｑ',
  R: 'ꓣ Ꭱ Ｒ',
  S: 'Ѕ Ꮪ ꓢ Ｓ',
  T: 'Т Τ ꓔ Ꭲ Ｔ',
  U: 'Ս ꓴ Ｕ',
  V: 'Ꮩ ꓦ ⴸ 𝖵 Ｖ Ⅴ',
  W: 'Ԝ Ꮃ ꓪ 𝖶 Ｗ',
  X: 'Х Χ ꓫ ⵝ 𝖷 Ｘ Ⅹ',
  Y: 'Ү ꓬ Ｙ',
  Z: 'Ζ Ꮓ ꓜ 𝖹 Ｚ',
};

/** 大文字 A-Z → 候補ホモグリフの配列。 */
export const LEET_MAP: Record<string, string[]> = Object.fromEntries(
  Object.entries(LEET_TABLE_RAW).map(([k, v]) => [k, v.split(/\s+/).filter(Boolean)]),
);

function randomPick(candidates: string[]): string {
  return candidates[Math.floor(Math.random() * candidates.length)];
}

/**
 * 入力テキストを LEET 変換する。
 * @param input 変換元テキスト
 * @param pick  候補からの選択関数(既定はランダム)。テスト時に差し替え可能。
 */
export function toLeet(input: string, pick: (candidates: string[]) => string = randomPick): string {
  let out = '';
  for (const ch of input) {
    const candidates = LEET_MAP[ch];
    out += candidates && candidates.length > 0 ? pick(candidates) : ch;
  }
  return out;
}
