/**
 * LEET変換(ホモグリフ置換)。
 * 入力テキストに含まれるアルファベット(大文字 A-Z / 小文字 a-z)を、見た目が
 * そっくりな別の Unicode 文字(ホモグリフ)に置き換える。
 * 候補を持たない文字(小文字の一部)・数字・記号・日本語などはそのまま残す。
 * 置換候補を持つ文字でも、一定確率(既定30%)でオリジナルをそのまま残し、
 * 変換済み文字と混在させて不自然さを薄める。
 */

/** 置換対象でもオリジナルをそのまま残す確率(0〜1)。 */
export const KEEP_ORIGINAL_RATE = 0.3;

// 各文字の候補ホモグリフ(空白区切り)。表示上は同じに見えるが別コードポイント。
// 候補が無い文字(小文字 b d f k m r t)は登録しない=常にそのまま残る。
const LEET_TABLE_RAW: Record<string, string> = {
  A: 'А Α Ꭺ ꓮ ᗅ',
  B: 'В Β Ᏼ ꓐ',
  C: 'С Ϲ Ꮯ ꓚ',
  D: 'Ꭰ ꓓ',
  E: 'Е Ε Ꭼ ꓰ ⴹ',
  F: 'Ϝ ꓝ ᖴ',
  G: 'Ԍ Ꮐ ꓖ',
  H: 'Н Η Ꮋ ꓧ ᕼ',
  I: 'І Ι Ӏ ǀ ꓲ ⵏ',
  J: 'Ј Ꭻ ᒍ',
  K: 'К Κ Ꮶ ꓗ',
  L: 'Ꮮ ꓡ ᒪ',
  M: 'М Μ Ꮇ ꓟ',
  N: 'Ν ꓠ',
  O: 'О Ο Օ ꓳ ⵔ',
  P: 'Р Ρ Ꮲ ꓑ',
  Q: 'ⵕ',
  R: 'ꓣ Ꭱ',
  S: 'Ѕ Ꮪ ꓢ',
  T: 'Т Τ ꓔ Ꭲ',
  U: 'Ս ꓴ',
  V: 'Ꮩ ꓦ ⴸ',
  W: 'Ԝ Ꮃ ꓪ',
  X: 'Х Χ ꓫ ⵝ',
  Y: 'Ү ꓬ',
  Z: 'Ζ Ꮓ ꓜ',
  a: 'а',
  c: 'с ϲ ᴄ',
  e: 'е',
  g: 'ɡ ց',
  h: 'Ꮒ',
  i: 'і',
  j: 'ј ϳ',
  l: 'ǀ I',
  n: 'ո',
  o: 'о ο',
  p: 'р',
  q: 'ԛ',
  s: 'ѕ ꜱ ꮪ',
  u: 'ս',
  v: 'ᴠ ꮩ',
  w: 'ԝ ᴡ ꮃ',
  x: 'х',
  y: 'у',
  z: 'ᴢ ꮓ',
};

/** 候補を持つ A-Z / a-z → 候補ホモグリフの配列。 */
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
