// scripts/redirect/redirect.source.js を javascript-obfuscator で難読化し、
// lib/site-clone-redirect.generated.ts に文字列として書き出す。
// 実行: npm run build:redirect
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import JavaScriptObfuscator from 'javascript-obfuscator';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const source = readFileSync(join(here, 'redirect.source.js'), 'utf8');

// 「最強」寄りの設定。ただし機能を壊さないものだけ。
// debugProtection(devtools検知のdebuggerループ)は、通常ユーザーには無害だが挙動リスクが
// あるため外している。文字列暗号化・制御フロー難読化・デッドコード・自己防衛で、
// 「ソースを見てコピペ」は実質不可能になる。
const result = JavaScriptObfuscator.obfuscate(source, {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 1,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 1,
  identifierNamesGenerator: 'hexadecimal',
  numbersToExpressions: true,
  simplify: true,
  selfDefending: true,
  splitStrings: true,
  splitStringsChunkLength: 4,
  stringArray: true,
  stringArrayEncoding: ['rc4'],
  stringArrayThreshold: 1,
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayIndexShift: true,
  stringArrayWrapperType: 'function',
  stringArrayWrapperParametersMaxCount: 5,
  stringArrayCallsTransform: true,
  transformObjectKeys: true,
  unicodeEscapeSequence: false,
});

let code = result.getObfuscatedCode();
// インラインの <script> を壊さないよう </script> を無害化(念のため)。
code = code.replace(/<\/(script)/gi, '<\\/$1');

const out = `// GENERATED — do not edit. Source: scripts/redirect/redirect.source.js
// Rebuild with: npm run build:redirect
// 難読化済みのリダイレクトスクリプト。設定は window.__plc で外から渡す。
/* eslint-disable */
export const REDIRECT_SCRIPT = ${JSON.stringify(code)};
`;
writeFileSync(join(root, 'lib', 'site-clone-redirect.generated.ts'), out);
console.log('[build:redirect] wrote lib/site-clone-redirect.generated.ts (' + code.length + ' bytes obfuscated)');
