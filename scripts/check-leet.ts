import assert from 'node:assert/strict';
import fs from 'node:fs';

import { LEET_MAP, toLeet } from '../lib/leet.ts';

// 大文字 A-Z がすべて揃っている
for (let code = 65; code <= 90; code++) {
  const letter = String.fromCharCode(code);
  assert.ok(LEET_MAP[letter] && LEET_MAP[letter].length > 0, `${letter} must have candidates`);
}
assert.equal(Object.keys(LEET_MAP).length, 26, 'LEET_MAP must contain exactly A-Z');

// ユーザー仕様どおりの候補数
const expectedCounts: Record<string, number> = {
  A: 6, B: 5, C: 6, D: 4, E: 6, F: 4, G: 4, H: 6, I: 7, J: 4, K: 6, L: 5, M: 6,
  N: 3, O: 6, P: 5, Q: 3, R: 3, S: 4, T: 5, U: 3, V: 6, W: 5, X: 7, Y: 3, Z: 5,
};
for (const [letter, n] of Object.entries(expectedCounts)) {
  assert.equal(LEET_MAP[letter].length, n, `${letter} should have ${n} candidates`);
}

// 候補はどれも素の ASCII 文字ではない(= ちゃんと別のコードポイントに置換される)
for (const [letter, candidates] of Object.entries(LEET_MAP)) {
  assert.equal(new Set(candidates).size, candidates.length, `${letter} candidates must be unique`);
  for (const c of candidates) {
    assert.notEqual(c, letter, `${letter} candidate must not be the plain ASCII letter`);
    assert.doesNotMatch(c, /^[A-Za-z]$/, `${letter} candidate "${c}" must not be ASCII`);
  }
}

// 常に先頭候補を選ぶ決定論的 pick で、入力長と変換規則を検証
const first = (arr: string[]) => arr[0];
const converted = toLeet('HELLO', first);
assert.equal([...converted].length, 5, 'output length must match input length (uppercase)');
assert.equal(converted, LEET_MAP.H[0] + LEET_MAP.E[0] + LEET_MAP.L[0] + LEET_MAP.L[0] + LEET_MAP.O[0]);

// 大文字だけ変換、小文字・数字・記号・日本語・空白はそのまま
assert.equal(toLeet('abc', first), 'abc', 'lowercase must be untouched');
assert.equal(toLeet('123 あ!', first), '123 あ!', 'digits/space/japanese/symbols must be untouched');
assert.equal(toLeet('Aa', first), LEET_MAP.A[0] + 'a', 'only uppercase A is converted in "Aa"');

// ランダム版でも長さは保たれ、素の A-Z は残らない
const randomOut = toLeet('THE QUICK BROWN FOX');
assert.equal([...randomOut].length, [...'THE QUICK BROWN FOX'].length, 'random output keeps length');
assert.doesNotMatch(randomOut, /[A-Z]/, 'no plain uppercase A-Z should remain after conversion');

// ナビゲーションと画面が配線されている
const header = fs.readFileSync(new URL('../components/StudioHeader.tsx', import.meta.url), 'utf8');
assert.match(header, /href="\/leet"/, 'StudioHeader must link to /leet');
assert.match(header, /LEET変換/, 'StudioHeader must label the LEET nav item');

const converterUi = fs.readFileSync(new URL('../app/leet/leet-converter.tsx', import.meta.url), 'utf8');
assert.match(converterUi, /clipboard\.writeText/, 'converter must offer clipboard copy');
assert.match(converterUi, /toLeet/, 'converter must use the shared toLeet()');

console.log('✅ LEET変換(ホモグリフ置換) checks passed');
