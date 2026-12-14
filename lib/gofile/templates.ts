// gofile.io のファイル/フォルダページ本体のマークアップの移植。
// mnaoki20081106-afk/tiktoklite-gofile の src/templates.js (本家 files/templates.js 準拠)。
// ダウンロード/プレビュー等の操作リンクは全て「遷移先URL」(TikTok側)を指す lc-go
// リンクにする。実際のタップは呼び出し元が重ねる lc-tapall オーバーレイで必ず
// 拾われるが、万一オーバーレイより下で直接タップされても同じ遷移先に飛ぶようにする。

import { escapeHtml, icon, formatBytes, formatCount, formatDateTime, iconForMimetype, isPreviewable, type GofileItem } from './util.ts';
import type { GofileContents } from './client.ts';

function badge(iconName: string, label: string, extra = ''): string {
  const cls = `inline-flex items-center gap-1 rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 ring-1 ring-white/10 ${extra}`;
  return `<span class="${cls}">${icon(iconName, 'size-3 shrink-0')}<span class="max-w-40 truncate">${escapeHtml(label)}</span></span>`;
}

function propertyBadges(data: GofileContents): string {
  const out: string[] = [];
  if (data.public) out.push(badge('globe', 'public', 'text-emerald-300'));
  if (data.password) out.push(badge('lock', 'protected', 'text-amber-300'));
  if (data.expire) out.push(badge('hourglass', `expires ${formatDateTime(data.expire)}`, 'text-orange-300'));
  if (Array.isArray(data.tags) && data.tags.length) out.push(badge('tag', data.tags.join(', ')));
  else if (typeof data.tags === 'string' && data.tags) out.push(badge('tag', data.tags));
  return out.join('');
}

function folderGlyph(item: GofileItem, { size = 'size-6' } = {}): string {
  const count = item.childrenCount ?? 0;
  const locked = item.canAccess === false;
  const countLabel = count > 999 ? '999+' : String(count);
  return `
    <span class="relative inline-flex">
      ${icon(item.isRecycle ? 'trash-2' : 'folder', `${size} ${item.isRecycle ? 'text-slate-400' : 'text-amber-400'}`)}
      <span class="absolute -bottom-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ring-1 ring-surface-base ${locked ? 'bg-red-500/80 text-white' : 'bg-surface-overlay text-slate-200'}">
        ${locked ? icon('lock', 'size-2.5') : escapeHtml(countLabel)}
      </span>
    </span>`;
}

function fileGlyph(item: GofileItem, { size = 'size-6' } = {}): string {
  const { icon: iconName, classes } = iconForMimetype(item.mimetype);
  return `
    <span class="relative inline-flex">
      ${icon(iconName, `${size} ${classes}`)}
      ${item.isFrozen ? `<span class="absolute -bottom-1.5 -right-2 flex size-4 items-center justify-center rounded-full bg-sky-500/90 text-white ring-1 ring-surface-base">${icon('snowflake', 'size-2.5')}</span>` : ''}
    </span>`;
}

function itemGlyph(item: GofileItem, opts: { size?: string } = {}): string {
  return item.type === 'folder' ? folderGlyph(item, opts) : fileGlyph(item, opts);
}

const THUMB: Record<string, string> = { small: 'max-h-20', medium: 'max-h-36', large: 'max-h-72' };

function itemMeta(item: GofileItem): string {
  const parts: string[] = [];
  parts.push(`<span class="inline-flex items-center gap-1">${icon('calendar', 'size-3')} ${formatDateTime(item.createTime ?? 0)}</span>`);
  if (item.type === 'file') {
    parts.push(`<span>${formatBytes(item.size ?? 0)}</span>`);
  } else {
    parts.push(`<span>${formatCount(item.childrenCount ?? 0)} item${(item.childrenCount ?? 0) === 1 ? '' : 's'}</span>`);
  }
  return parts.join('');
}

export function folderHeaderTemplate(folder: GofileContents, destHtml: string): string {
  const meta = [
    `<span class="inline-flex items-center gap-1">${icon('calendar', 'size-3')} ${formatDateTime(folder.createTime ?? 0)}</span>`,
    `<span class="inline-flex items-center gap-1">${icon('files', 'size-3')} ${formatCount(folder.childrenCount ?? 0)} item${(folder.childrenCount ?? 0) === 1 ? '' : 's'}</span>`,
  ];
  return `
    <section class="panel p-4 sm:p-5">
      <div class="flex items-start gap-2 sm:gap-3">
        <span class="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/5 ring-1 ring-white/10">
          ${icon('folder-open', 'size-6 text-amber-400')}
        </span>
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-base font-bold text-white sm:text-lg" title="${escapeHtml(folder.name)}">${escapeHtml(folder.name)}</h1>
          <p class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">${meta.join('')}</p>
          ${folder.public || folder.password || folder.expire ? `<div class="mt-2 flex flex-wrap items-center gap-1.5">${propertyBadges(folder)}</div>` : ''}
        </div>
        <a ${destHtml} class="lc-go btn-secondary shrink-0 !px-2.5 !py-1.5 text-xs sm:!px-3" aria-label="Share this folder">
          ${icon('share-2', 'size-4')} <span class="hidden sm:inline">Share</span>
        </a>
        <a ${destHtml} class="lc-go icon-btn shrink-0" aria-label="Folder actions">${icon('ellipsis-vertical', 'size-5')}</a>
      </div>
    </section>`;
}

export function toolbarTemplate(destHtml: string): string {
  return `
    <div class="flex items-center gap-1 sm:gap-1.5">
      <a ${destHtml} class="lc-go icon-btn" aria-label="Select all items">${icon('square-check-big', 'size-5')}</a>
      <span class="flex-1"></span>
      <a ${destHtml} class="lc-go icon-btn" aria-label="Search">${icon('search', 'size-5')}</a>
      <a ${destHtml} class="lc-go icon-btn" aria-label="Filter">${icon('list-filter', 'size-5')}</a>
      <a ${destHtml} class="lc-go icon-btn" aria-label="Sort" title="Sort: Name">${icon('arrow-up-down', 'size-5')}</a>
      <a ${destHtml} class="lc-go icon-btn" aria-label="Display options">${icon('settings-2', 'size-5')}</a>
      <a ${destHtml} class="lc-go icon-btn" aria-label="Refresh">${icon('refresh-cw', 'size-5')}</a>
    </div>`;
}

export function itemRowTemplate(item: GofileItem, { destHtml, previewable = true, showThumbnails = true, thumbnailSize = 'medium' }: { destHtml: string; previewable?: boolean; showThumbnails?: boolean; thumbnailSize?: string }): string {
  const inlineBtn = 'btn-secondary hidden !px-2.5 !py-1 text-xs lg:inline-flex';
  const downloadBtn = `<a ${destHtml} class="lc-go ${inlineBtn}">${icon('download', 'size-3.5')} Download</a>`;
  const inlineActions = `${previewable ? `<a ${destHtml} class="lc-go ${inlineBtn}">${icon('eye', 'size-3.5')} Preview</a>` : ''}${downloadBtn}`;

  const nameInner = `
    <span class="flex size-10 shrink-0 items-center justify-center" aria-hidden="true">${itemGlyph(item)}</span>
    <div class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium text-white">${escapeHtml(item.name)}</p>
      <p class="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400">${itemMeta(item)}</p>
      ${showThumbnails && item.thumbnail ? `
        <img src="${escapeHtml(item.thumbnail)}" alt="" loading="lazy"
             class="mt-2 ${THUMB[thumbnailSize] ?? THUMB.medium} w-auto max-w-full rounded-lg border border-white/10 bg-surface-base/50" />` : ''}
    </div>`;

  return `
    <div class="fm-row group/row relative flex items-start gap-0.5 px-1.5 transition-colors duration-100 select-none sm:gap-2 sm:px-3 hover:bg-white/[0.03]" data-type="${item.type}">
      <a ${destHtml} aria-label="Select ${escapeHtml(item.name)}"
         class="lc-go mt-1 flex h-10 w-8 shrink-0 items-center justify-center rounded-xl outline-none sm:w-10">
        <span class="flex size-4.5 items-center justify-center rounded-md border-2 border-slate-500 transition-colors duration-100 sm:size-5"></span>
      </a>
      <a ${destHtml} class="lc-go flex min-w-0 flex-1 cursor-pointer items-start gap-0.5 py-1 text-left outline-none sm:gap-2">${nameInner}</a>
      <div class="flex shrink-0 items-center gap-1 pt-1">
        ${inlineActions}
        <a ${destHtml} class="lc-go icon-btn !size-9" aria-label="Actions for ${escapeHtml(item.name)}">${icon('ellipsis-vertical', 'size-5')}</a>
      </div>
    </div>`;
}

export function itemsListTemplate(items: GofileItem[], destHtml: string): string {
  if (!items.length) {
    return `
      <div class="panel flex flex-col items-center px-6 py-12 text-center">
        <div class="mb-4 flex size-14 items-center justify-center rounded-2xl bg-white/5 text-slate-500 ring-1 ring-white/10">
          ${icon('folder-open', 'size-6')}
        </div>
        <p class="text-sm font-semibold text-white">This folder is empty</p>
      </div>`;
  }
  return `
    <div class="panel divide-y divide-white/5 py-1" role="list" aria-label="Folder contents">
      ${items.map((item) => itemRowTemplate(item, { destHtml, previewable: isPreviewable(item) })).join('')}
    </div>`;
}

export function reportFooterTemplate(destHtml: string): string {
  return `
    <div class="flex flex-wrap justify-center gap-1 pt-1">
      <a ${destHtml} class="lc-go btn-ghost !px-3 !py-1.5 text-xs text-slate-500 hover:text-slate-300">
        ${icon('flag', 'size-3.5')} Report abuse
      </a>
    </div>`;
}

export function managerTemplate(folder: GofileContents, items: GofileItem[], destHtml: string): string {
  return `
    <div class="mx-auto w-full max-w-6xl space-y-3">
      <div id="fm-header">${folderHeaderTemplate(folder, destHtml)}</div>
      <div class="sticky top-16 z-20">
        <div id="fm-toolbar" class="panel px-2 py-1.5 shadow-lg shadow-black/20">${toolbarTemplate(destHtml)}</div>
      </div>
      <div id="fm-list" data-lc-arm>${itemsListTemplate(items, destHtml)}</div>
      ${reportFooterTemplate(destHtml)}
    </div>`;
}

function filePreviewTemplate(file: GofileItem, destHtml: string): string {
  const mime = String(file.mimetype ?? '');
  const name = escapeHtml(file.name ?? '');
  const isAudio = mime.startsWith('audio/');
  const isVideo = mime.startsWith('video/');
  const sizeClasses = 'max-h-[calc(100dvh-6rem)] max-w-full lg:max-h-[calc(100dvh-7rem)]';
  if (isAudio) {
    return `
      <section aria-label="Preview" data-lc-arm class="panel mx-auto mt-3 w-full max-w-3xl p-4 sm:p-6">
        <a ${destHtml} class="lc-go block rounded-lg bg-white/5 px-4 py-6 text-center text-sm text-slate-300">${icon('play', 'size-5 mb-1 inline-block')}<br>Play audio</a>
      </section>`;
  }
  const media = isVideo
    ? `<a ${destHtml} class="lc-go relative flex items-center justify-center ${sizeClasses}">${file.thumbnail ? `<img src="${escapeHtml(file.thumbnail)}" alt="${name}" class="block ${sizeClasses}" />` : ''}<span class="absolute flex size-16 items-center justify-center rounded-full bg-black/60 text-white">${icon('play', 'size-7')}</span></a>`
    : `<a ${destHtml} class="lc-go block"><img src="${escapeHtml(file.thumbnail ?? '')}" alt="${name}" class="block ${sizeClasses}" /></a>`;
  return `
    <section aria-label="Preview" data-lc-arm class="panel relative mx-auto mt-3 w-fit min-h-40 min-w-64 max-w-full overflow-hidden bg-black">
      ${media}
    </section>`;
}

export function fileViewTemplate(file: GofileItem, destHtml: string): string {
  const previewable = isPreviewable(file);
  return `
    <div class="w-full">
      <div class="mx-auto w-full max-w-3xl">
        <section class="panel p-4 sm:p-6">
          <div class="flex items-start gap-3">
            <span class="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/5 ring-1 ring-white/10">
              ${itemGlyph(file, { size: 'size-7' })}
            </span>
            <div class="min-w-0 flex-1">
              <h1 class="break-all text-base font-bold text-white sm:text-lg">${escapeHtml(file.name)}</h1>
              <p class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                <span class="inline-flex items-center gap-1">${icon('calendar', 'size-3')} ${formatDateTime(file.createTime ?? 0)}</span>
                <span>${formatBytes(file.size ?? 0)}</span>
              </p>
            </div>
          </div>
          <div class="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <a ${destHtml} class="lc-go btn-primary w-full sm:w-auto">${icon('download', 'size-4')} Download</a>
            <a ${destHtml} class="lc-go btn-secondary w-full sm:w-auto">${icon('import', 'size-4')} Import to my files</a>
            ${previewable ? `<a ${destHtml} class="lc-go btn-secondary w-full sm:w-auto">${icon('eye', 'size-4')} Preview</a>` : ''}
            <a ${destHtml} class="lc-go btn-ghost w-full sm:w-auto">${icon('info', 'size-4')} Properties</a>
          </div>
        </section>
      </div>
      ${previewable ? filePreviewTemplate(file, destHtml) : ''}
      ${reportFooterTemplate(destHtml)}
    </div>`;
}
