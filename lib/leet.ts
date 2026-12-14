/**
 * LEET変換(ホモグリフ置換)。
 * 入力テキストに含まれるアルファベット(大文字 A-Z / 小文字 a-z)を、見た目が
 * そっくりな別の Unicode 文字(ホモグリフ)に置き換える。
 * 数字・記号・日本語などはそのまま残す。
 * 置換候補を持つ文字でも、一定確率(既定30%)でオリジナルをそのまま残し、
 * 変換済み文字と混在させて不自然さを薄める。
 */

/** 置換対象でもオリジナルをそのまま残す確率(0〜1)。 */
export const KEEP_ORIGINAL_RATE = 0.3;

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
  a: 'а',
  b: '𝖻',
  c: 'с ϲ ᴄ ⅽ',
  d: 'ⅾ',
  e: 'е',
  f: '𝖿',
  g: 'ɡ ց',
  h: 'Ꮒ',
  i: 'і ⅰ',
  j: 'ј ϳ',
  k: '𝗄',
  l: 'ⅼ ǀ I',
  m: 'ⅿ',
  n: 'ո',
  o: 'о ο',
  p: 'р',
  q: 'ԛ',
  r: '𝗋',
  s: 'ѕ ꜱ ꮪ',
  t: '𝗍',
  u: 'ս',
  v: 'ⅴ ᴠ ꮩ',
  w: 'ԝ ᴡ ꮃ',
  x: 'х ⅹ',
  y: 'у',
  z: 'ᴢ ꮓ',
};

/** A-Z / a-z → 候補ホモグリフの配列。 */
export const LEET_MAP: Record<string, string[]> = Object.fromEntries(
  Object.entries(LEET_TABLE_RAW).map(([k, v]) => [k, v.split(/\s+/).filter(Boolean)]),
);

function randomPick(candidates: string[]): string {
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export type ToLeetOptions = {
  /** 候補からの選択関数(既定はランダム)。テスト時に差し替え可能。 */
  pick?: (candidates: string[]) => string;
  /** 0〜1 の乱数源(既定 Math.random)。テスト時に差し替え可能。 */
  rand?: () => number;
  /** 置換対象でもオリジナルを残す確率(既定 KEEP_ORIGINAL_RATE)。 */
  keepOriginalRate?: number;
};

/**
 * 入力テキストを LEET 変換する。
 * 置換候補を持つ文字でも keepOriginalRate の確率でオリジナルをそのまま残すので、
 * 変換済み文字と素の文字が混ざった仕上がりになる。
 */
export function toLeet(input: string, options: ToLeetOptions = {}): string {
  const pick = options.pick ?? randomPick;
  const rand = options.rand ?? Math.random;
  const keepRate = options.keepOriginalRate ?? KEEP_ORIGINAL_RATE;

  let out = '';
  for (const ch of input) {
    const candidates = LEET_MAP[ch];
    if (candidates && candidates.length > 0 && rand() >= keepRate) {
      out += pick(candidates);
    } else {
      out += ch;
    }
  }
  return out;
}
