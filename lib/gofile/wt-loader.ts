// gofile.io の /js/wt.obf.js をNodeのvmで読み込み、generateWTを公開する。
// mnaoki20081106-afk/tiktoklite-gofile の src/wt-loader.js からの移植。
// secretは定期ローテーションされるため、このモジュールは1時間ごとに再取得する。
// Node.jsランタイム(edgeではない)のルートからのみ呼び出すこと。

import vm from 'node:vm';

const WT_URL = 'https://gofile.io/js/wt.obf.js';
const MAX_APP_AGE_MS = 5 * 60 * 60 * 1000; // gofileの6時間カットオフより手前
const RELOAD_EVERY_MS = 60 * 60 * 1000; // 1時間ごとに再取得

type Cached = { generate: (token: string) => unknown; loadedAt: number };
let cached: Cached | null = null;
let loading: Promise<Cached> | null = null;

async function fetchWtSource(): Promise<string> {
  const res = await fetch(WT_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`wt.obf.js ${res.status}`);
  return await res.text();
}

function buildContext(source: string): Cached {
  const startedAt = Date.now();
  const perf = { now: () => Date.now() - startedAt };
  const ctx: Record<string, unknown> = {
    globalThis: null,
    window: null,
    document: {
      addEventListener: () => {},
      removeEventListener: () => {},
      createElement: () => ({ appendChild: () => {}, setAttribute: () => {}, style: {}, remove: () => {} }),
      body: { appendChild: () => {}, removeChild: () => {} },
      head: { appendChild: () => {}, removeChild: () => {} },
      readyState: 'complete',
    },
    navigator: { userAgent: 'Mozilla/5.0', language: 'en-US', platform: 'Linux' },
    location: { hostname: 'gofile.io', href: 'https://gofile.io/', protocol: 'https:' },
    performance: perf,
    __gfBoot: Date.now(),
    Date, Math, JSON, Array, Object, Number, String, Boolean, RegExp, Error, TypeError, URL, URLSearchParams,
    atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s: string) => Buffer.from(s, 'binary').toString('base64'),
    setTimeout, clearTimeout, setInterval, clearInterval, console, TextEncoder, TextDecoder,
    crypto: globalThis.crypto,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  new vm.Script(source, { filename: 'wt.obf.js' }).runInContext(ctx);
  if (typeof ctx.generateWT !== 'function') throw new Error('generateWT not defined after loading wt.obf.js');
  return { generate: (token: string) => (ctx.generateWT as (t: string) => unknown)(token), loadedAt: startedAt };
}

async function load(): Promise<Cached> {
  const source = await fetchWtSource();
  cached = buildContext(source);
  return cached;
}

export async function generateWT(accountToken: string): Promise<string> {
  if (!cached || Date.now() - cached.loadedAt > Math.min(MAX_APP_AGE_MS, RELOAD_EVERY_MS)) {
    loading ??= load().finally(() => { loading = null; });
    await loading;
  }
  const result = cached!.generate(accountToken);
  return typeof (result as Promise<string>)?.then === 'function' ? await (result as Promise<string>) : (result as string);
}

export async function warmup(): Promise<void> {
  if (!cached) await load();
}
