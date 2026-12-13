import { parseHTML } from 'linkedom';

/**
 * 「リンクカード」モードの「サイトをコピー」機能。指定URLのHTML/CSSを取得し、
 * スクリプトを除去した上で見た目だけを再現する静的な断片(head用CSS + body)を返す。
 * 出力はそのまま lib/template-viewer.ts の renderSiteCloneViewerHtml に渡され、
 * エスケープせず直接HTMLとして埋め込まれるため、この時点で確実に無害化しておくこと
 * (script/noscript/base削除、on*属性削除、javascript:リンク除去)。
 */

const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const MAX_CSS_BYTES_EACH = 1 * 1024 * 1024;
const MAX_CSS_BYTES_TOTAL = 3 * 1024 * 1024;
const MAX_STYLESHEETS = 24;
const MAX_OG_IMAGE_BYTES = 8 * 1024 * 1024;

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

export class SiteCloneError extends Error {}

/** ローカル/内部ネットワーク宛て(SSRF)を弾く。ブラウザ描画時の各リクエストでも使う。 */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SiteCloneError('URLの形式が正しくありません。');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new SiteCloneError('http または https のURLを指定してください。');
  }
  if (isPrivateHost(url.hostname)) throw new SiteCloneError('このURLは取得できません。');
  return url;
}

async function fetchWithCap(url: string, accept: string, maxBytes: number): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': UA, Accept: accept },
    });
  } catch {
    throw new SiteCloneError('サイトに接続できませんでした。');
  }
  if (!res.ok) throw new SiteCloneError(`取得に失敗しました(HTTP ${res.status})。`);
  const reader = res.body?.getReader();
  if (!reader) return await res.text();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new SiteCloneError('ページが大きすぎます。');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
}

/** OGP画像をダウンロードし、data URLとして返す。失敗・上限超過時はnull(複製全体は失敗させない)。 */
async function fetchOgImageDataUrl(url: string, maxBytes: number): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { 'User-Agent': UA, Accept: 'image/*' },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const mime = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (!/^image\//i.test(mime)) return null;
  const reader = res.body?.getReader();
  if (!reader) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) return null;
    return `data:${mime};base64,${buf.toString('base64')}`;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function rewriteCssUrls(css: string, base: URL): string {
  return css
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, quote: string, raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || /^data:/i.test(trimmed)) return match;
      try {
        return `url(${quote || '"'}${new URL(trimmed, base).href}${quote || '"'})`;
      } catch {
        return match;
      }
    })
    .replace(/@import\s+(['"])([^'"]+)\1/gi, (match, quote: string, raw: string) => {
      try {
        return `@import ${quote}${new URL(raw, base).href}${quote}`;
      } catch {
        return match;
      }
    });
}

const URL_ATTRS: Array<[string, string]> = [
  ['img[src]', 'src'],
  ['img[srcset]', 'srcset'],
  ['source[src]', 'src'],
  ['source[srcset]', 'srcset'],
  ['video[poster]', 'poster'],
  ['video[src]', 'src'],
  ['audio[src]', 'src'],
  ['a[href]', 'href'],
];

function absolutizeAssetUrls(document: Document, base: URL) {
  for (const [selector, attr] of URL_ATTRS) {
    for (const el of Array.from(document.querySelectorAll(selector))) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      if (attr === 'srcset') {
        const rewritten = value
          .split(',')
          .map((part) => {
            const [u, size] = part.trim().split(/\s+/, 2);
            try {
              return [new URL(u, base).href, size].filter(Boolean).join(' ');
            } catch {
              return part.trim();
            }
          })
          .join(', ');
        el.setAttribute(attr, rewritten);
      } else if (attr === 'href' && /^javascript:/i.test(value.trim())) {
        el.setAttribute(attr, '#');
      } else {
        try {
          el.setAttribute(attr, new URL(value, base).href);
        } catch {
          /* leave as-is */
        }
      }
    }
  }
  for (const el of Array.from(document.querySelectorAll('[style]'))) {
    const style = el.getAttribute('style');
    if (style && style.includes('url(')) el.setAttribute('style', rewriteCssUrls(style, base));
  }
}

// スクリプトを一切実行しないため、JSでフェードイン/除去する前提のローディング画面
// (白いオーバーレイ等)が残ったままになり、本文が完全に隠れてしまうことがある。
// ただし class/id に "loading" 等の文字列を含むだけで丸ごと消すと、大手ポータル
// サイトによくある「ヘッダーや広告枠がJSでロード完了後にloadingクラスを外す」
// 作りの本物のコンテンツまで誤って削除してしまう(見た目が壊れる原因になる)。
// そのため、インラインstyleで明確に画面全体を覆うposition:fixed/absoluteの
// オーバーレイだと確認できる要素だけに絞って削除する。
const LOADING_ID_CLASS_HINT = /loader|loading|preloader|splash|page-transition/i;
function isFullScreenOverlay(el: Element): boolean {
  const style = (el.getAttribute('style') || '').toLowerCase();
  if (!/position\s*:\s*(fixed|absolute)/.test(style)) return false;
  const coversViewport =
    /inset\s*:\s*0/.test(style) ||
    (/top\s*:\s*0/.test(style) && /left\s*:\s*0/.test(style) && (/right\s*:\s*0/.test(style) || /width\s*:\s*100%/.test(style)) && (/bottom\s*:\s*0/.test(style) || /height\s*:\s*100%/.test(style) || /height\s*:\s*100vh/.test(style)));
  return coversViewport;
}
function removeLoadingOverlays(document: Document) {
  for (const el of Array.from(document.querySelectorAll('*'))) {
    const id = el.getAttribute('id') || '';
    const className = el.getAttribute('class') || '';
    if (!LOADING_ID_CLASS_HINT.test(id) && !LOADING_ID_CLASS_HINT.test(className)) continue;
    if (isFullScreenOverlay(el)) el.remove();
  }
}

// <noscript> は本来「JSが動かない場合に表示する内容」だが、実際には画像の
// フォールバック(<noscript><img ...></noscript>)である場合と、Xのような
// JS前提のサイトが出す「JavaScriptを有効にしてください」という案内文である
// 場合の両方がある。後者をそのまま展開すると見た目を壊す警告文が出てしまう
// ため、中身が画像系タグだけで構成されている場合に限り展開し、それ以外
// (文章を含むもの)は元のまま削除する。
function unwrapNoscript(document: Document) {
  for (const el of Array.from(document.querySelectorAll('noscript'))) {
    const onlyMedia =
      Array.from(el.childNodes).every((n) => (n.nodeType === 3 ? !(n.textContent || '').trim() : true)) &&
      Array.from(el.children).length > 0 &&
      Array.from(el.children).every((c) => /^(img|picture|source)$/i.test(c.tagName));
    if (!onlyMedia) {
      el.remove();
      continue;
    }
    const parent = el.parentNode;
    if (!parent) continue;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    el.remove();
  }
}

// JSベースの遅延読み込み(lazysizes等)は data-src 系の属性に本物のURLを持ち、
// src にはプレースホルダー(1x1透明画像やぼかし画像)しか入れない作りが多い。
// JSを実行しないこのクローンでは本物が永遠に表示されないため、よくある
// data-* 属性があれば src/srcset をそちらで上書きする。
const LAZY_SRC_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-url'];
const LAZY_SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset'];

function resolveLazyImages(document: Document) {
  for (const el of Array.from(document.querySelectorAll('img, source'))) {
    for (const attr of LAZY_SRC_ATTRS) {
      const v = el.getAttribute(attr);
      if (v && v.trim()) {
        el.setAttribute('src', v.trim());
        break;
      }
    }
    for (const attr of LAZY_SRCSET_ATTRS) {
      const v = el.getAttribute(attr);
      if (v && v.trim()) {
        el.setAttribute('srcset', v.trim());
        break;
      }
    }
  }
}

function sanitizeDocument(document: Document) {
  unwrapNoscript(document);
  resolveLazyImages(document);
  for (const el of Array.from(
    document.querySelectorAll('script, base, template, iframe, object, embed, link[rel="manifest"], link[rel~="preload"], link[rel~="modulepreload"]')
  )) {
    el.remove();
  }
  for (const meta of Array.from(document.querySelectorAll('meta'))) {
    const httpEquiv = meta.getAttribute('http-equiv');
    if (httpEquiv && /refresh/i.test(httpEquiv)) meta.remove();
  }
  removeLoadingOverlays(document);
  for (const el of Array.from(document.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
    }
  }
}

// <html>/<body> 自体の class・style・data-* 属性(ダークモードやテーマ切り替え、
// レイアウト用のクラスなど)は innerHTML だけでは複製されず、CSS セレクタが
// body.xxx 等にマッチしなくなって見た目が崩れる。安全な属性だけ許可リストで複製する。
const SAFE_ROOT_ATTR = /^(class|style|dir|lang)$/i;
function serializeRootAttrs(el: Element | null): string {
  if (!el) return '';
  const parts: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    if (!SAFE_ROOT_ATTR.test(attr.name) && !/^data-/i.test(attr.name)) continue;
    const value = attr.value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    parts.push(`${attr.name}="${value}"`);
  }
  return parts.join(' ');
}

export interface SiteCloneResult {
  headExtra: string;
  bodyHtml: string;
  title: string;
  image: string;
  sourceUrl: string;
  /** OGPカード用。参考サイトのog:title/og:description/og:image(本文の見た目複製とは別に、
   *  X等でのリンクカード表示にも使う)。エディター側で取得後に自由に上書きできる。 */
  ogTitle: string;
  ogDescription: string;
  /** og:imageをダウンロードしてdata URL化したもの。取得失敗時は空文字。 */
  ogImageDataUrl: string;
  /** 参考サイトが実際に使っているOGPカードの種類。twitter:card(summary/
   *  summary_large_image)から判定し、無ければog:image:width/heightの縦横比で
   *  推測する。post-link.net側の「大きい画像」/「小さい画像+ドメイン」設定を
   *  自動で合わせるために使う。 */
  ogCardType: 'large' | 'small';
  /** 元サイトの <html class="..." data-theme="..."> 等。body.innerHTMLだけでは
   *  複製されない、ダークモード/テーマ切り替え用のクラス等を再現するために使う。 */
  htmlAttrs: string;
  /** 元サイトの <body class="..." style="..."> 等。同上。 */
  bodyAttrs: string;
  /** 複製結果の本文がほぼ空(取得失敗の可能性)のとき、エディターに出す警告文。問題なければ空文字。 */
  contentWarning: string;
}

const BROWSER_NAV_TIMEOUT_MS = 20_000;
// 遅延読み込み(ヘッダー・本文を後からJSで差し込むサイト)を待つための余白。
const BROWSER_SETTLE_MS = 1_500;

/** 内部で使う最小限のブラウザ型(puppeteer-coreを直接importせず動的ロードするため)。 */
interface MinimalBrowser {
  newPage(): Promise<MinimalPage>;
  close(): Promise<void>;
}
interface MinimalPage {
  setUserAgent(ua: string): Promise<void>;
  setViewport(v: { width: number; height: number; isMobile?: boolean; hasTouch?: boolean; deviceScaleFactor?: number }): Promise<void>;
  setRequestInterception(on: boolean): Promise<void>;
  on(event: string, handler: (arg: MinimalRequest) => void): void;
  goto(url: string, opts: { waitUntil: string; timeout: number }): Promise<unknown>;
  content(): Promise<string>;
  evaluate(fn: () => unknown): Promise<unknown>;
}
interface MinimalRequest {
  url(): string;
  resourceType(): string;
  continue(): Promise<void> | void;
  abort(): Promise<void> | void;
}

/**
 * Vercel(サーバーレス)では @sparticuz/chromium のバイナリを使い、ローカル開発では
 * PUPPETEER_EXECUTABLE_PATH(または既知のパス)のChromiumを使う。
 */
async function launchBrowser(): Promise<MinimalBrowser> {
  const puppeteer = (await import('puppeteer-core')).default as unknown as {
    launch(opts: Record<string, unknown>): Promise<MinimalBrowser>;
  };
  const isServerless = Boolean(process.env.AWS_LAMBDA_FUNCTION_VERSION || process.env.VERCEL);
  if (isServerless) {
    const chromium = (await import('@sparticuz/chromium')).default as unknown as {
      args: string[];
      executablePath(): Promise<string>;
    };
    return puppeteer.launch({
      args: chromium.args,
      executablePath: await chromium.executablePath(),
      headless: true,
    });
  }
  const executablePath =
    process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROMIUM_PATH || '/usr/bin/chromium-browser';
  return puppeteer.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });
}

/**
 * URLを実ブラウザで開き、JavaScript実行後のHTML(outerHTML)を返す。
 * これにより「JSで本文・テーマを出すサイト」も描画後の状態で複製できる。
 * 各サブリクエストはローカル/内部ネットワーク宛て・非http(s)を遮断する(SSRF対策)。
 */
async function renderWithBrowser(pageUrl: URL): Promise<string> {
  let browser: MinimalBrowser;
  try {
    browser = await launchBrowser();
  } catch (e) {
    // 黙ってフォールバックすると原因が追えないため、Vercelのログに残す。
    console.error('[site-clone] browser launch failed; falling back to static fetch:', e);
    throw new SiteCloneError('ページの描画エンジンを起動できませんでした。');
  }
  try {
    const page = await browser.newPage();
    await page.setUserAgent(UA);
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.setRequestInterception(true);
    page.on('request', (req: MinimalRequest) => {
      let ok = false;
      try {
        const u = new URL(req.url());
        ok = ['http:', 'https:', 'data:', 'blob:'].includes(u.protocol) && !(/^https?:$/.test(u.protocol) && isPrivateHost(u.hostname));
      } catch {
        ok = false;
      }
      try {
        void (ok ? req.continue() : req.abort());
      } catch {
        /* interception race: ignore */
      }
    });
    try {
      await page.goto(pageUrl.href, { waitUntil: 'networkidle2', timeout: BROWSER_NAV_TIMEOUT_MS });
    } catch {
      // networkidle に達しなくても、描画済みの内容があれば続行する(広告等で通信が止まらないサイト対策)
    }
    await page.evaluate(() => new Promise<void>((r) => setTimeout(() => r(), 0))).catch(() => {});
    await new Promise((r) => setTimeout(r, BROWSER_SETTLE_MS));
    // styled-components等の「CSSOMにしか存在しない(<style>のテキストが空の)」CSSを
    // その<style>要素のテキストに書き戻す。outerHTMLだけでは失われるため。順序は保つ。
    // ただし「ハイドレーション前に要素を隠す一過性ルール」(例: #yjnHeader{display:none})を
    // 拾うと、JSを実行しない複製側ではそれが残り続けて本来見えている要素まで消えてしまう。
    // そこで「今まさに画面に表示されている要素」を隠すルールだけは書き戻さない。
    await page
      .evaluate(() => {
        // display:none / visibility:hidden を宣言し、かつ現在表示中の要素に当たるルールは
        // 一過性の非表示とみなして除外する(本来は見えているのにJS無しで隠れるのを防ぐ)。
        const hidesVisibleElement = (rule: CSSRule): boolean => {
          try {
            const sr = rule as CSSStyleRule;
            if (!sr.selectorText) return false;
            const decl = sr.style?.cssText || '';
            if (!/(^|[;{\s])(display\s*:\s*none|visibility\s*:\s*(hidden|collapse))\b/i.test(decl)) return false;
            const els = document.querySelectorAll(sr.selectorText);
            for (const el of Array.from(els)) {
              const r = (el as HTMLElement).getBoundingClientRect();
              if (r.width > 0 && r.height > 0) return true;
            }
          } catch {
            /* 不正・複雑なセレクタは対象外 */
          }
          return false;
        };
        const serialize = (rules: CSSRuleList): string =>
          Array.from(rules)
            .filter((r) => !hidesVisibleElement(r))
            .map((r) => r.cssText)
            .join('\n');
        try {
          document.querySelectorAll('style').forEach((el) => {
            try {
              const rules = el.sheet && el.sheet.cssRules;
              if (!el.textContent?.trim() && rules && rules.length) {
                el.textContent = serialize(rules);
              }
            } catch {
              /* cross-origin sheet 等は無視 */
            }
          });
          const adopted = ((document as unknown as { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets || [])
            .flatMap((sh) => {
              try {
                return serialize(sh.cssRules);
              } catch {
                return [] as string[];
              }
            });
          if (adopted.length) {
            const el = document.createElement('style');
            el.setAttribute('data-clone-adopted', '1');
            el.textContent = adopted.join('\n');
            document.head.appendChild(el);
          }
        } catch {
          /* materialize 失敗は致命的でない */
        }
      })
      .catch(() => {});
    const html = (await page.content()) || '';
    if (!html.trim()) throw new SiteCloneError('ページの内容を取得できませんでした。');
    return html.length > MAX_HTML_BYTES * 2 ? html.slice(0, MAX_HTML_BYTES * 2) : html;
  } finally {
    await browser.close().catch(() => {});
  }
}

/** JSを実行しない従来方式(ブラウザ描画に失敗したときのフォールバック)。 */
async function renderStatic(pageUrl: URL): Promise<string> {
  return fetchWithCap(pageUrl.href, 'text/html,application/xhtml+xml,*/*;q=0.8', MAX_HTML_BYTES);
}

export type HtmlRenderer = (pageUrl: URL) => Promise<string>;

/** 本文の可視テキストが極端に短い場合、取得に失敗した可能性が高いと判断する閾値。 */
const MIN_VISIBLE_TEXT = 40;
function visibleTextLength(bodyHtml: string): number {
  return bodyHtml
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim().length;
}

/**
 * ブラウザ描画を第一手段とし、失敗時はJSなしの静的取得にフォールバックするレンダラ。
 * テストからは任意のレンダラを注入できるよう、fetchSiteClone の第2引数で差し替え可能。
 */
const defaultRenderer: HtmlRenderer = async (pageUrl) => {
  try {
    return await renderWithBrowser(pageUrl);
  } catch (e) {
    if (e instanceof SiteCloneError && /描画エンジンを起動できませんでした/.test(e.message)) {
      // 描画エンジン自体が使えない環境では静的取得で最低限の複製を返す
      return renderStatic(pageUrl);
    }
    throw e;
  }
};

export async function fetchSiteClone(rawUrl: string, renderer: HtmlRenderer = defaultRenderer): Promise<SiteCloneResult> {
  const pageUrl = assertPublicHttpUrl(rawUrl.trim());
  const html = await renderer(pageUrl);
  const { document } = parseHTML(html);

  // <noscript> 内の <style>/<link> は「JSが無効なときだけ使うフォールバック」で、
  // JS無効時にJS版の要素を隠す指定(例: Yahoo の <noscript><style>#yjnHeader{display:none}</style>)が
  // 入っていることがある。この複製はJS描画後の状態を使うため、これらを取り込むと本来見えて
  // いる要素まで消えてしまう。linkedom は <noscript> の中身もDOM化するので、CSS収集時に除外する。
  const insideNoscript = (el: Element): boolean => {
    let p: Node | null = el.parentNode;
    while (p) {
      if ((p as Element).tagName && (p as Element).tagName.toLowerCase() === 'noscript') return true;
      p = p.parentNode;
    }
    return false;
  };

  const styleParts: string[] = [];
  let cssBudget = MAX_CSS_BYTES_TOTAL;
  const linkEls = Array.from(document.querySelectorAll('link[rel~="stylesheet"]'))
    .filter((el) => !insideNoscript(el as Element))
    .slice(0, MAX_STYLESHEETS);
  for (const link of linkEls) {
    if (cssBudget <= 0) break;
    const href = link.getAttribute('href');
    if (!href) continue;
    let cssUrl: URL;
    try {
      cssUrl = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (!['http:', 'https:'].includes(cssUrl.protocol)) continue;
    try {
      const css = await fetchWithCap(cssUrl.href, 'text/css,*/*;q=0.5', Math.min(MAX_CSS_BYTES_EACH, cssBudget));
      cssBudget -= css.length;
      styleParts.push(rewriteCssUrls(css, cssUrl));
    } catch {
      // 1枚のCSS取得に失敗しても複製全体は続行する(見た目の再現はベストエフォート)
    }
  }
  for (const styleEl of Array.from(document.querySelectorAll('style'))) {
    if (insideNoscript(styleEl as Element)) continue;
    styleParts.push(rewriteCssUrls(styleEl.textContent || '', pageUrl));
  }

  sanitizeDocument(document);
  absolutizeAssetUrls(document, pageUrl);

  const ogTitleMeta = document.querySelector('meta[property="og:title"]')?.getAttribute('content')?.trim() || '';
  const title = document.querySelector('title')?.textContent?.trim() || ogTitleMeta || pageUrl.hostname;
  const ogDescription =
    document.querySelector('meta[property="og:description"]')?.getAttribute('content')?.trim() ||
    document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ||
    '';
  const rawImage = document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
  let image = '';
  if (rawImage) {
    try {
      image = new URL(rawImage, pageUrl).href;
    } catch {
      image = '';
    }
  }
  const ogImageDataUrl = image ? (await fetchOgImageDataUrl(image, MAX_OG_IMAGE_BYTES)) || '' : '';

  const twitterCardMeta = (document.querySelector('meta[name="twitter:card"]')?.getAttribute('content') || '').trim().toLowerCase();
  let ogCardType: 'large' | 'small';
  if (twitterCardMeta === 'summary') {
    ogCardType = 'small';
  } else if (twitterCardMeta === 'summary_large_image') {
    ogCardType = 'large';
  } else {
    // twitter:card が無いサイトは、og:image の縦横比から推測する(横長なら大きい画像、
    // 正方形に近い/縦長ならアイコン的な小さい画像として扱う)。
    const w = Number(document.querySelector('meta[property="og:image:width"]')?.getAttribute('content'));
    const h = Number(document.querySelector('meta[property="og:image:height"]')?.getAttribute('content'));
    ogCardType = w > 0 && h > 0 && w / h < 1.3 ? 'small' : 'large';
  }

  const htmlAttrs = serializeRootAttrs(document.documentElement);
  const bodyAttrs = serializeRootAttrs(document.body);
  const bodyHtml = document.body ? document.body.innerHTML : '';
  if (!bodyHtml.trim()) throw new SiteCloneError('ページの本文を取得できませんでした。');
  const contentWarning =
    visibleTextLength(bodyHtml) < MIN_VISIBLE_TEXT
      ? 'このページはほとんど文字を取得できませんでした。JavaScriptで内容を描画するサイトや、アクセスを制限しているサイトの可能性があります。表示を確認してください。'
      : '';

  return {
    headExtra: styleParts.join('\n'),
    bodyHtml,
    title,
    image,
    sourceUrl: pageUrl.href,
    ogTitle: ogTitleMeta || title,
    ogDescription,
    ogImageDataUrl,
    ogCardType,
    htmlAttrs,
    bodyAttrs,
    contentWarning,
  };
}
