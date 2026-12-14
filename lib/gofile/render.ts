// 「ファイル共有風」モードの本番ページ描画。gofile.io の実データをその場で取得し、
// 本家と同じマークアップ/CSSで表示する。アクセスのたびにライブでgofile APIを
// 呼ぶ(mnaoki20081106-afk/tiktoklite-gofile のミラーサーバーと同じ方式)。
// ダウンロード等の操作は全て遷移先URL(TikTok側)へのリンクにする(本物のダウンロードはしない)。

import { getContents, listFiles, GofileError, type GofileContents } from './client.ts';
import { pageHtml, GOFILE_HEAD_ASSETS } from './layout.ts';
import { managerTemplate, fileViewTemplate } from './templates.ts';
import { escapeHtml, icon, type GofileItem } from './util.ts';
import { scrollRedirectScript } from '../scroll-redirect.ts';

function rewriteThumb(u: string | undefined): string {
  return u ? `/api/gofile-thumb?u=${encodeURIComponent(u)}` : '';
}

export interface GofileRenderInput {
  code: string;
  title: string;
  description: string;
  destination: string;
  slug: string;
  origin: string;
  ogpImageUrl: string;
}

function wrapDocument(title: string, description: string, ogImage: string, canonicalUrl: string, cardUrl: string, bodyInner: string, destHtml: string, destination: string): string {
  // 本家(gofile.gift / Gofile Maker)の公開ページと同じメタ処理:
  // タイトルは「<フォルダ名> - Gofile」。OGP画像は自前ドメインの固定カード、
  // twitter:card=summary、robots/theme-color も本家と同じ構成にする。
  //
  // og:url は「gofile.io の共有URL(gofile.io/d/<code>)」にする。X等のSNSカードは
  // og:url のホストをカードの出所ドメインとして表示するため、これで本家と同じく
  // 「gofile.io」と表示される。canonical はSEO用で自前ページのまま(robotsはnoindex)。
  // 実際に読み込まれるアセット/リンクは一切 gofile.io を指さず、全て自前プロキシ or
  // 遷移先なので、別ドメインへ302で飛ばすクロスドメインのクローキングにはならない。
  const metaTitle = title ? `${title} - Gofile` : 'Gofile';
  const canonical = canonicalUrl ? `<link rel="canonical" href="${escapeHtml(canonicalUrl)}">` : '';
  const ogUrl = cardUrl;
  return `<!DOCTYPE html><html lang="en" class="h-full"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="theme-color" content="#111827">
<meta name="robots" content="noindex">
<title>${escapeHtml(metaTitle)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="referrer" content="no-referrer">
${canonical}
<meta property="og:type" content="website"><meta property="og:site_name" content="Gofile">
<meta property="og:title" content="${escapeHtml(metaTitle)}"><meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(ogUrl)}">
<meta property="og:image" content="${escapeHtml(ogImage)}"><meta property="og:image:width" content="300"><meta property="og:image:height" content="300"><meta property="og:image:alt" content="Gofile">
<meta name="twitter:card" content="summary"><meta name="twitter:url" content="${escapeHtml(ogUrl)}"><meta name="twitter:title" content="${escapeHtml(metaTitle)}"><meta name="twitter:description" content="${escapeHtml(description)}"><meta name="twitter:image" content="${escapeHtml(ogImage)}"><meta name="twitter:image:alt" content="Gofile">
${GOFILE_HEAD_ASSETS}
<style>a.lc-go{cursor:pointer}a.lc-tapall{position:fixed;inset:0;z-index:9000;display:block;background:transparent;}</style>
</head><body class="h-full bg-surface-base font-sans text-slate-200 antialiased">
${pageHtml({ title, description, body: bodyInner, destHtml })}
<a ${destHtml} class="lc-go lc-tapall" target="_top" rel="noreferrer noopener" aria-label="開く"></a>
${scrollRedirectScript(destination, { fireAtBottom: true })}
</body></html>`;
}

function errorPage(title: string, message: string, destHtml: string, destination: string): string {
  const body = `
    <div class="mx-auto flex max-w-lg flex-col items-center py-10 text-center sm:py-16">
      <div class="mb-5 flex size-16 items-center justify-center rounded-2xl bg-red-500/10 text-red-400 ring-1 ring-red-500/25">
        ${icon('folder-search', 'size-7')}
      </div>
      <h1 class="text-xl font-bold text-white">${escapeHtml(title)}</h1>
      <p class="mt-3 text-sm leading-relaxed text-slate-400">${escapeHtml(message)}</p>
    </div>`;
  return wrapDocument(title, message, '', '', '', body, destHtml, destination);
}

export async function renderGofileLiveHtml(input: GofileRenderInput): Promise<string> {
  const destHtml = `href="${escapeHtml(input.destination)}"`;
  let data: GofileContents;
  try {
    ({ data } = await getContents(input.code));
  } catch (e) {
    const gates: Record<string, { title: string; body: string }> = {
      'error-notFound': { title: 'This content does not exist', body: 'The content you are looking for could not be found. It may have been removed after a period of inactivity or deleted by its owner.' },
      'error-notPublic': { title: 'This content is not publicly accessible', body: 'To make this content publicly accessible, its owner must change its visibility settings.' },
      'error-password': { title: 'This content is password protected', body: 'Enter the password shared by the owner to continue.' },
    };
    const code = e instanceof GofileError ? e.code : 'unknown';
    const g = gates[code] || { title: 'Could not load this folder', body: `An unexpected error occurred (${code}).` };
    return errorPage(g.title, g.body, destHtml, input.destination);
  }

  const canonicalUrl = `${input.origin}/${input.slug}`;
  // SNSカードの出所ドメインを「gofile.io」と表示させるため og:url は gofile.io の
  // 共有URLにする(本家 gofile.gift / Gofile Maker と同じ)。
  const cardUrl = `https://gofile.io/d/${encodeURIComponent(input.code)}`;
  // SNSカードは「自前ドメインの静的・汎用のGofileカード」に固定する。
  // 実ファイルのサムネやgofile.ioのCDN URLをクローラに晒さない(中身の露出を避ける)。
  // ユーザーが明示的にOGP画像を設定していればそれを優先。
  // 通っている本家系(gofile.gift)と同じ「share-image.png + 『N files shared with Gofile』」の作り。
  const ogImage = input.ogpImageUrl || `${input.origin}/gofile-share.png`;

  if (data.type === 'file') {
    const f: GofileItem = { ...(data as unknown as GofileItem), thumbnail: rewriteThumb(data.thumbnail) };
    const body = fileViewTemplate(f, destHtml);
    return wrapDocument(data.name || input.title, '1 file shared with Gofile', ogImage, canonicalUrl, cardUrl, body, destHtml, input.destination);
  }

  const items = listFiles(data).map((it) => ({ ...it, thumbnail: it.type === 'file' ? rewriteThumb(it.thumbnail) : it.thumbnail }));
  const body = managerTemplate(data, items, destHtml);
  const fileCount = items.filter((it) => it.type === 'file').length;
  const ogDescription = `${fileCount || items.length} files shared with Gofile`;
  return wrapDocument(data.name || input.title, ogDescription, ogImage, canonicalUrl, cardUrl, body, destHtml, input.destination);
}
