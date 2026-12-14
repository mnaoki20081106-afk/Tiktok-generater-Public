import assert from 'node:assert/strict';
import fs from 'node:fs';

import { KEEP_ORIGINAL_RATE, LEET_MAP, toLeet } from '../lib/leet.ts';

// 大文字 A-Z は全て候補を持つ
for (let code = 65; code <= 90; code++) {
  const letter = String.fromCharCode(code);
  assert.ok(LEET_MAP[letter]?.length, `${letter} must have candidates`);
}

// 候補を持たない小文字(仕様で「なし」)は未登録=そのまま残る
const unmappedLower = ['b', 'd', 'f', 'k', 'm', 'r', 't'];
for (const letter of unmappedLower) {
  assert.equal(LEET_MAP[letter], undefined, `${letter} must have no mapping`);
}

// 大文字26 + 候補を持つ小文字19 = 45 キー
assert.equal(Object.keys(LEET_MAP).length, 45, 'LEET_MAP must contain A-Z and the 19 mapped lowercase');

// ユーザー仕様どおりの候補数(「なし」の小文字は含めない)
const expectedCounts: Record<string, number> = {
  A: 5, B: 4, C: 4, D: 2, E: 5, F: 3, G: 3, H: 5, I: 6, J: 3, K: 4, L: 3, M: 4,
  N: 2, O: 5, P: 4, Q: 1, R: 2, S: 3, T: 4, U: 2, V: 3, W: 3, X: 4, Y: 2, Z: 3,
  a: 1, c: 3, e: 1, g: 2, h: 1, i: 1, j: 2, l: 2, n: 1, o: 2, p: 1, q: 1, s: 3,
  u: 1, v: 2, w: 3, x: 1, y: 1, z: 2,
};
assert.equal(
  Object.keys(expectedCounts).length,
  Object.keys(LEET_MAP).length,
  'expectedCounts must cover exactly the mapped letters',
);
for (const [letter, n] of Object.entries(expectedCounts)) {
  assert.equal(LEET_MAP[letter].length, n, `${letter} should have ${n} candidates`);
}

// 候補はユニークで、そのキー文字そのものではない(= ちゃんと別コードポイントに置換)
for (const [letter, candidates] of Object.entries(LEET_MAP)) {
  assert.equal(new Set(candidates).size, candidates.length, `${letter} candidates must be unique`);
  for (const c of candidates) {
    assert.notEqual(c, letter, `${letter} candidate must differ from the key char`);
  }
}

// --- 変換ロジック ---
const first = (arr: string[]) => arr[0];
// rand=()=>1 は常に「置換する」側(keepRateより大)を強制する
const alwaysConvert = { pick: first, rand: () => 1 } as const;
// rand=()=>0 は常に「オリジナルを残す」側を強制する
const alwaysKeep = { rand: () => 0 } as const;

const converted = toLeet('HELLO', alwaysConvert);
assert.equal([...converted].length, 5, 'output length must match input length');
assert.equal(
  converted,
  LEET_MAP.H[0] + LEET_MAP.E[0] + LEET_MAP.L[0] + LEET_MAP.L[0] + LEET_MAP.O[0],
);

// 小文字も変換される。ただし候補の無い 'b' はそのまま残る
assert.equal(toLeet('abc', alwaysConvert), LEET_MAP.a[0] + 'b' + LEET_MAP.c[0]);

// 数字・空白・日本語・記号はそのまま
assert.equal(toLeet('123 あ!', alwaysConvert), '123 あ!');

// keepOriginalRate=0 を強制すると全文字そのまま残る(混ぜ込みの要)
assert.equal(toLeet('Hello World', alwaysKeep), 'Hello World');
assert.equal(toLeet('Hello World', { pick: first, keepOriginalRate: 1 }), 'Hello World');

// 既定の混ぜ込み確率は 0.3
assert.equal(KEEP_ORIGINAL_RATE, 0.3);

// keepOriginalRate=0.5 だと、乱数しきい値未満はオリジナル・以上は置換で混在する
const seq = [0.1, 0.9, 0.2, 0.8]; // keep, convert, keep, convert
let i = 0;
const mixed = toLeet('ABCD', { pick: first, rand: () => seq[i++], keepOriginalRate: 0.5 });
assert.equal(mixed, 'A' + LEET_MAP.B[0] + 'C' + LEET_MAP.D[0], 'should mix original and converted');

// ランダム既定でも長さは保たれる
const randomOut = toLeet('The Quick Brown Fox 2024');
assert.equal([...randomOut].length, [...'The Quick Brown Fox 2024'].length, 'random output keeps length');

// ナビゲーションと画面が配線されている
const header = fs.readFileSync(new URL('../components/StudioHeader.tsx', import.meta.url), 'utf8');
assert.match(header, /href="\/leet"/, 'StudioHeader must link to /leet');
assert.match(header, /LEET変換/, 'StudioHeader must label the LEET nav item');

const converterUi = fs.readFileSync(new URL('../app/leet/leet-converter.tsx', import.meta.url), 'utf8');
assert.match(converterUi, /clipboard\.writeText/, 'converter must offer clipboard copy');
assert.match(converterUi, /toLeet/, 'converter must use the shared toLeet()');

console.log('✅ LEET変換(ホモグリフ置換・小文字/30%混在) checks passed');
