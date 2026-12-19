'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDraftImage, putDraftImage, clearDraftImages } from '@/lib/imageDraftDb';
import { compressToTargetSize } from '@/lib/imageCompress';
import { generateDestinationUrl } from '@/lib/link-generator';
import { renderAlternateViewerHtml, defaultTemplateOptions, TEMPLATE_FIELDS, LINK_CARD_DEFAULT_DIALOG, LINK_CARD_DIALOG_MAXLEN, type TemplateMode, type TemplateSettings, type TemplateOptions, type TemplateRow } from '@/lib/template-viewer';
import { PREVIEW_TEXT_TARGETS } from '@/lib/template-preview-editor';
import { createTikTokEngagementCounts, createXEngagementCounts, formatTikTokCount, likeCountToSlider, parseTikTokCount, sliderToLikeCount } from '@/lib/tiktok-engagement';
import type { YouTubeEditorVideo } from '@/lib/youtube-trending';
import type { Site } from '@/lib/types';
import styles from './editor.module.css';

type ImageSlot = { kind: 'new'; blob: Blob } | { kind: 'existing'; url: string } | null;

type BgTransform = {
  naturalW: number;
  naturalH: number;
  dispW: number;
  dispH: number;
  baseScale: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
};

type DraftJson = {
  templateSettings?: TemplateSettings;
  templateMode: string;
  slug: string;
  tiktokUrl: string;
  ogpTitle: string;
  username: string;
  description: string;
  musicName: string;
  likeCount: string;
  commentCount: string;
  saveCount: string;
  shareCount: string;
  piToggle: boolean;
  piCount: string;
  floatToggle: boolean;
  floatVersion: 'new' | 'old';
  ogpCardType?: 'large' | 'small';
  ogpCardDomain?: string;
  ogpCardUrl?: string;
  bgTransform: { zoom: number; offsetX: number; offsetY: number } | null;
  existingUrls: { background?: string; avatar?: string; ogp?: string; icon?: string };
};

const IMAGE_NAMES = ['background', 'avatar', 'ogp', 'icon'] as const;
const SNAP_PX = 10;
const DEFAULT_TIKTOK_ICON_URL = '/tiktok-app-icon.png';

// X(旧Twitter)のOGP画像の要件: 最小300×157px・最大4096×4096px・800KB以下が推奨・PNG/JPG/WebP
const OGP_MIN_WIDTH = 300;
const OGP_MIN_HEIGHT = 157;
const OGP_MAX_DIM = 4096;
const OGP_TARGET_BYTES = 800 * 1024;
const OGP_ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function DashboardForm({
  userId,
  site,
  siteUrlOrigin,
  defaultRedirectUrl = '',
}: {
  userId: string;
  site: Site;
  siteUrlOrigin: string;
  defaultRedirectUrl?: string;
}) {
  const supabase = createClient();
  const rootRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; type?: 'ok' | 'err' }>({ text: '' });
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);

  // 複数サイトを扱えるよう、下書きはユーザーとサイトの組み合わせごとに保存する
  const scopeKey = `${userId}:${site.id}`;
  const draftKey = `profile-editor-draft:${scopeKey}`;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const editorRoot = root;

    const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
      root.querySelector<T>(`[data-id="${id}"]`)!;

    const bgArea = $('bgArea');
    const phone = $('phone');
    const templateMode = $<HTMLSelectElement>('templateMode');
    const altFrame = $<HTMLIFrameElement>('altFrame');
    const modeFields = $<HTMLFieldSetElement>('modeFields');
    let templateSettings: TemplateSettings = {};
    let youtubeAutoNotice: { text: string; type: 'loading' | 'ok' | 'err' } | null = null;
    let newsCloneNotice: { text: string; type: 'loading' | 'ok' | 'err' } | null = null;
    let focusYouTubeRowsOnNextPreview = false;
    const bgImg = $<HTMLImageElement>('bgImg');
    const bgInput = $<HTMLInputElement>('bgInput');
    const bgChangeBtn = $('bgChangeBtn');
    const bgEmpty = $('bgEmpty');
    const zoomRow = $('zoomRow');
    const zoomSlider = $<HTMLInputElement>('zoomSlider');
    const avatarArea = $('avatarArea');
    const avatarBox = $('avatarBox');
    const avatarInput = $<HTMLInputElement>('avatarInput');
    const discImg = $<HTMLImageElement>('discImg');
    const likeCountEl = $('likeCount');
    const commentCountEl = $('commentCount');
    const saveCountEl = $('saveCount');
    const shareCountEl = $('shareCount');
    const usernameEl = $('username');
    const musicNameEl = $('musicName');
    const descDisplay = $('descDisplay');
    const descEdit = $<HTMLTextAreaElement>('descEdit');
    const descWrap = $('descWrap');
    const moreInline = $('moreInline');
    const pageIndicator = $('pageIndicator');
    const piToggle = $<HTMLInputElement>('piToggle');
    const piCount = $<HTMLInputElement>('piCount');
    const floatToggle = $<HTMLButtonElement>('floatToggle');
    const floatVersionSel = $<HTMLSelectElement>('floatVersion');
    const floatPreview = $('floatPreview');
    const isFloatPreviewOn = () => floatToggle.getAttribute('aria-pressed') === 'true';
    const setFloatPreviewOn = (on: boolean) => floatToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
    const floatLater = $<HTMLButtonElement>('floatLater');
    const previewIconArea = $('previewIconArea');
    const previewIconPlaceholder = $('previewIconPlaceholder');
    const previewIconImg = $<HTMLImageElement>('previewIconImg');
    const ogpInput = $<HTMLInputElement>('ogpInput');
    const ogpLabel = $('ogpLabel');
    const ogpWarning = $('ogpWarning');
    const ogpWarningText = $('ogpWarningText');
    const ogpCompressBtn = $<HTMLButtonElement>('ogpCompressBtn');
    const iconInput = $<HTMLInputElement>('iconInput');
    const iconLabel = $('iconLabel');
    const slugInput = $<HTMLInputElement>('slug');
    const tiktokUrlInput = $<HTMLInputElement>('tiktokUrl');
    // 「標準リダイレクト先」が設定されていれば、新規サイト作成時や未入力の既存サイトに
    // 実テキストとして入れておく(プレースホルダーだと「何が使われるか」が分かりづらい)。
    const defaultRedirect = defaultRedirectUrl.trim();
    const previewCol = $('previewCol');
    const iconField = $('iconField');
    const ogpTitleInput = $<HTMLInputElement>('ogpTitle');
    const ogpTitleCopiedBadge = $('ogpTitleCopiedBadge');
    const ogpCardTypeInput = $<HTMLSelectElement>('ogpCardType');
    const ogpCardDomainInput = $<HTMLInputElement>('ogpCardDomain');
    const ogpCardDomainField = $('ogpCardDomainField');
    const ogpCardPresetField = $('ogpCardPresetField');
    const ogpCardUrlInput = $<HTMLInputElement>('ogpCardUrl');
    const ogpCardUrlField = $('ogpCardUrlField');
    const ogpCardTypeField = $('ogpCardTypeField');
    const ogpTitleField = $('ogpTitleField');
    const ogpCopiedNotice = $('ogpCopiedNotice');
    const ogpCopiedNoticeHost = $('ogpCopiedNoticeHost');
    const ogpImageField = $('ogpImageField');
    const ogpPreviewSlot = $('ogpPreviewSlot');
    const deployBtn = $<HTMLButtonElement>('deployBtn');
    const missingWarning = $('missingWarning');
    const engagementEditor = $('engagementEditor');
    const engagementSlider = $<HTMLInputElement>('engagementSlider');
    const engagementValue = $('engagementValue');
    const engagementAuto = $('engagementAuto');
    const engagementManual = $('engagementManual');
    const engagementAutoPanel = $('engagementAutoPanel');
    const engagementManualPanel = $('engagementManualPanel');
    const manualLikeCount = $<HTMLInputElement>('manualLikeCount');
    const manualCommentCount = $<HTMLInputElement>('manualCommentCount');
    const manualSaveCount = $<HTMLInputElement>('manualSaveCount');
    const manualShareCount = $<HTMLInputElement>('manualShareCount');
    const xEngagementEditor = $('xEngagementEditor');
    const xEngagementSlider = $<HTMLInputElement>('xEngagementSlider');
    const xEngagementValue = $('xEngagementValue');
    const xEngagementAuto = $('xEngagementAuto');
    const xEngagementManual = $('xEngagementManual');
    const xEngagementAutoPanel = $('xEngagementAutoPanel');
    const xEngagementManualPanel = $('xEngagementManualPanel');
    const xManualLikeCount = $<HTMLInputElement>('xManualLikeCount');
    const xManualCommentCount = $<HTMLInputElement>('xManualCommentCount');
    const xManualRepostCount = $<HTMLInputElement>('xManualRepostCount');

    const state: { bg: ImageSlot; avatar: ImageSlot; ogp: ImageSlot; icon: ImageSlot } = {
      bg: null,
      avatar: null,
      ogp: null,
      icon: null,
    };
    // The editor iframe is intentionally sandboxed without same-origin access.
    // Parent-created blob: URLs therefore cannot be read inside it, so new local
    // images get a data URL used only by the alternate-mode preview.
    let alternateBackgroundUrl = '';
    let alternateAvatarUrl = '';
    function dataUrlFor(blob: Blob): Promise<string> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
    async function cacheAlternatePreviewImage(kind: 'background' | 'avatar', blob: Blob) {
      const value = await dataUrlFor(blob);
      const slot = kind === 'background' ? state.bg : state.avatar;
      if (slot?.kind !== 'new' || slot.blob !== blob) return;
      if (kind === 'background') alternateBackgroundUrl = value;
      else alternateAvatarUrl = value;
      syncAlternatePreview();
    }

    const bgTransform: BgTransform = {
      naturalW: 0,
      naturalH: 0,
      dispW: 0,
      dispH: 0,
      baseScale: 1,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    };

    function saveState() {
      const data: DraftJson = {
        templateMode: templateMode.value,
        templateSettings,
        slug: slugInput.value,
        tiktokUrl: tiktokUrlInput.value,
        ogpTitle: ogpTitleInput.value,
        username: usernameEl.textContent?.trim() ?? '',
        description: descText,
        musicName: musicNameEl.textContent?.trim() ?? '',
        likeCount: likeCountEl.textContent?.trim() ?? '',
        commentCount: commentCountEl.textContent?.trim() ?? '',
        saveCount: saveCountEl.textContent?.trim() ?? '',
        shareCount: shareCountEl.textContent?.trim() ?? '',
        piToggle: piToggle.checked,
        piCount: piCount.value,
        floatToggle: isFloatPreviewOn(),
        floatVersion: floatVersionSel.value === 'old' ? 'old' : 'new',
        ogpCardType: ogpCardTypeInput.value === 'small' ? 'small' : 'large',
        ogpCardDomain: ogpCardDomainInput.value,
        ogpCardUrl: ogpCardUrlInput.value,
        bgTransform:
          state.bg?.kind === 'new'
            ? { zoom: bgTransform.zoom, offsetX: bgTransform.offsetX, offsetY: bgTransform.offsetY }
            : null,
        existingUrls: {
          background: state.bg?.kind === 'existing' ? state.bg.url : undefined,
          avatar: state.avatar?.kind === 'existing' ? state.avatar.url : undefined,
          ogp: state.ogp?.kind === 'existing' ? state.ogp.url : undefined,
          icon: state.icon?.kind === 'existing' ? state.icon.url : undefined,
        },
      };
      try {
        window.localStorage.setItem(draftKey, JSON.stringify(data));
      } catch {
        // 容量超過などは致命的ではないため無視
      }
    }

    /**
     * 選択直後にFile本体を読み込んで独立したBlobへコピーする。
     * iOS SafariはiCloud上の写真を選択した場合など、選択直後のFileオブジェクトへの
     * 参照を長時間(数十秒〜)経ってからアップロードで読み直すと中身が空になることがある
     * (公開ボタンを押すまでの間に他の項目を編集しているとまさにこのケースに当たる)。
     * 選択のタイミングで一度バイト列を読み切ってコピーしておくことで、
     * 公開時にはこの独立したコピーをアップロードするため影響を受けない。
     */
    async function materializeBlob(file: Blob): Promise<Blob> {
      try {
        const buf = await file.arrayBuffer();
        return new Blob([buf], { type: file.type || 'application/octet-stream' });
      } catch {
        return file;
      }
    }

    /**
     * 画像を最大辺maxDimに収まるよう縮小し、JPEGに再エンコードして返す。
     * iPhoneのカメラで撮った写真はそのままだと数十MBになることがあり、
     * モバイル回線などでアップロード中に通信が途切れて「中身が空」として
     * 扱われる原因になり得るため、プロフィール画像・アプリアイコンはここで
     * 十分小さくしてからアップロードする(背景画像は別途bakeBackgroundで縮小・
     * 再エンコードしている。OGP画像は容量・形式の警告が意味を持つよう、
     * prepareOgpBlobで別途扱う)。canvasへ描画する過程で画像を完全に
     * デコードするため、materializeBlobと同様にFile参照の失効対策も兼ねる。
     */
    function resizeImageBlob(blob: Blob, maxDim: number, quality = 0.85): Promise<Blob> {
      return new Promise((resolve) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          const { naturalWidth: w, naturalHeight: h } = img;
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const outW = Math.max(1, Math.round(w * scale));
          const outH = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(url);
            resolve(blob);
            return;
          }
          ctx.drawImage(img, 0, 0, outW, outH);
          canvas.toBlob(
            (out) => {
              URL.revokeObjectURL(url);
              resolve(out || blob);
            },
            'image/jpeg',
            quality
          );
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(blob);
        };
        img.src = url;
      });
    }

    // ===== OGP画像の要件チェック(サイズ・容量・形式) =====
    function getImageDimensions(blob: Blob): Promise<{ width: number; height: number }> {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
          URL.revokeObjectURL(url);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('failed to load image'));
        };
        img.src = url;
      });
    }

    async function checkOgpImage(blob: Blob): Promise<{ issues: string[]; oversized: boolean }> {
      const issues: string[] = [];
      try {
        const { width, height } = await getImageDimensions(blob);
        if (width < OGP_MIN_WIDTH || height < OGP_MIN_HEIGHT) {
          issues.push(
            `画像サイズが小さすぎます(${width}×${height}px)。最小 ${OGP_MIN_WIDTH}×${OGP_MIN_HEIGHT}px 以上にしてください`
          );
        }
        if (width > OGP_MAX_DIM || height > OGP_MAX_DIM) {
          issues.push(`画像サイズが大きすぎます(${width}×${height}px)。最大 ${OGP_MAX_DIM}×${OGP_MAX_DIM}px 以下にしてください`);
        }
      } catch {
        issues.push('画像サイズを確認できませんでした');
      }
      if (!OGP_ALLOWED_TYPES.includes(blob.type)) {
        issues.push('対応していない画像形式です。PNG・JPG・WebPのいずれかを使用してください');
      }
      const oversized = blob.size > OGP_TARGET_BYTES;
      if (oversized) {
        issues.push(`画像容量が大きいです(約${Math.round(blob.size / 1024)}KB)。800KB以下が推奨されています`);
      }
      return { issues, oversized };
    }

    function renderOgpWarning(issues: string[], oversized: boolean) {
      if (issues.length === 0) {
        ogpWarning.classList.remove(styles.visible);
        ogpWarningText.textContent = '';
        ogpCompressBtn.style.display = 'none';
        return;
      }
      ogpWarningText.textContent = '⚠ ' + issues.join(' / ');
      ogpWarning.classList.add(styles.visible);
      ogpCompressBtn.style.display = oversized ? 'inline-flex' : 'none';
    }

    async function runOgpCheck() {
      if (state.ogp?.kind !== 'new') {
        renderOgpWarning([], false);
        renderOgpPreview();
        return;
      }
      const { issues, oversized } = await checkOgpImage(state.ogp.blob);
      renderOgpWarning(issues, oversized);
      renderOgpPreview();
    }

    /**
     * OGP画像は、選択されたファイルをそのまま(容量・形式のチェックが意味を
     * 持つように)保持する。他の画像(プロフィール/アイコン)のように選択直後に
     * 一律で1200px・JPEG品質0.85へ強制変換してしまうと、どんなに大きい元画像でも
     * 800KB未満に収まってしまい、容量・形式の警告が実質的に発生しなくなるため。
     * 最大辺が4096pxを超える場合のみ、Xの上限に収まるよう縮小する。
     */
    async function prepareOgpBlob(original: Blob): Promise<Blob> {
      const materialized = await materializeBlob(original);
      try {
        const { width, height } = await getImageDimensions(materialized);
        if (width > OGP_MAX_DIM || height > OGP_MAX_DIM) {
          return resizeImageBlob(materialized, OGP_MAX_DIM, 0.9);
        }
      } catch {
        // 寸法を取得できない場合はそのまま返し、checkOgpImage側の警告に委ねる
      }
      return materialized;
    }

    const OGP_EXT_BY_MIME: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif',
    };

    // OGP画像は変換せずそのままアップロードすることがあるため、拡張子・Content-Typeは
    // 実際のblobの形式に合わせる(常にjpgと決め打ちできない)
    function extensionForOgpBlob(slot: ImageSlot): string {
      if (slot?.kind === 'new') {
        return OGP_EXT_BY_MIME[slot.blob.type] || 'jpg';
      }
      return 'jpg';
    }

    ogpCompressBtn.addEventListener('click', async () => {
      if (state.ogp?.kind !== 'new') return;
      ogpCompressBtn.disabled = true;
      const originalLabel = ogpCompressBtn.textContent;
      ogpCompressBtn.textContent = '圧縮中...';
      try {
        const compressed = await compressToTargetSize(state.ogp.blob, { targetBytes: OGP_TARGET_BYTES });
        state.ogp = { kind: 'new', blob: compressed };
        putDraftImage(scopeKey, 'ogp', compressed);
        saveState();
        await runOgpCheck();
      } catch {
        ogpWarningText.textContent = '⚠ 圧縮に失敗しました。別の画像をお試しください';
      } finally {
        ogpCompressBtn.disabled = false;
        ogpCompressBtn.textContent = originalLabel;
      }
    });

    // ===== 背景画像: ズーム・パン・スナップ =====
    function clampOffsets() {
      const imgW = bgTransform.naturalW * bgTransform.baseScale * bgTransform.zoom;
      const imgH = bgTransform.naturalH * bgTransform.baseScale * bgTransform.zoom;
      const dX = bgTransform.dispW - imgW;
      const dY = bgTransform.dispH - imgH;
      const minX = Math.min(0, dX);
      const maxX = Math.max(0, dX);
      const minY = Math.min(0, dY);
      const maxY = Math.max(0, dY);
      bgTransform.offsetX = Math.max(minX, Math.min(maxX, bgTransform.offsetX));
      bgTransform.offsetY = Math.max(minY, Math.min(maxY, bgTransform.offsetY));
      return { imgW, imgH, minX, minY, maxX, maxY };
    }

    function applyBgTransform() {
      const { imgW, imgH } = clampOffsets();
      bgImg.style.width = imgW + 'px';
      bgImg.style.height = imgH + 'px';
      bgImg.style.left = bgTransform.offsetX + 'px';
      bgImg.style.top = bgTransform.offsetY + 'px';
    }

    function snapAxis(offset: number, min: number, max: number) {
      const candidates = [0, min, max];
      for (const c of candidates) {
        if (Math.abs(offset - c) < SNAP_PX) return c;
      }
      return offset;
    }
    function snapBgOffsets() {
      const { minX, minY, maxX, maxY } = clampOffsets();
      bgTransform.offsetX = snapAxis(bgTransform.offsetX, minX, maxX);
      bgTransform.offsetY = snapAxis(bgTransform.offsetY, minY, maxY);
      applyBgTransform();
    }

    function showBgPreview(url: string) {
      bgImg.src = url;
      bgImg.style.display = 'block';
      bgEmpty.style.display = 'none';
      bgArea.classList.add(styles.hasImage);
      bgChangeBtn.style.display = 'inline-flex';
      syncTemplateImageButtons();
      syncAlternatePreview();
    }

    function loadBackgroundFile(
      file: Blob,
      opts: { savedTransform?: { zoom: number; offsetX: number; offsetY: number } | null; persist?: boolean } = {}
    ) {
      state.bg = { kind: 'new', blob: file };
      alternateBackgroundUrl = '';
      void cacheAlternatePreviewImage('background', file);
      const url = URL.createObjectURL(file);
      bgImg.onload = () => {
        const rect = bgArea.getBoundingClientRect();
        bgTransform.naturalW = bgImg.naturalWidth;
        bgTransform.naturalH = bgImg.naturalHeight;
        bgTransform.dispW = rect.width;
        bgTransform.dispH = rect.height;
        bgTransform.baseScale = Math.max(
          bgTransform.dispW / bgTransform.naturalW,
          bgTransform.dispH / bgTransform.naturalH
        );
        const containScale = Math.min(
          bgTransform.dispW / bgTransform.naturalW,
          bgTransform.dispH / bgTransform.naturalH
        );
        const minZoom = Math.max(0.2, containScale / bgTransform.baseScale);
        if (opts.savedTransform) {
          // 復元時のコンテナ・画像の実測値がズレていても、保存されていたzoomを
          // そのまま適用すると画像が極端に縮小され(レターボックスが背景の黒だけに
          // なるなど)、見た目が真っ黒になったように見えることがあるため、
          // 現在の測定値から出したmin/maxへ必ずクランプする
          bgTransform.zoom = Math.min(4, Math.max(minZoom, opts.savedTransform.zoom || 1));
          bgTransform.offsetX = opts.savedTransform.offsetX || 0;
          bgTransform.offsetY = opts.savedTransform.offsetY || 0;
        } else {
          bgTransform.zoom = 1;
          const imgW = bgTransform.naturalW * bgTransform.baseScale;
          const imgH = bgTransform.naturalH * bgTransform.baseScale;
          bgTransform.offsetX = (bgTransform.dispW - imgW) / 2;
          bgTransform.offsetY = (bgTransform.dispH - imgH) / 2;
        }
        applyBgTransform();
        zoomSlider.min = String(minZoom);
        zoomSlider.max = '4';
        zoomSlider.value = String(bgTransform.zoom);
        zoomRow.classList.add(styles.visible);
      };
      showBgPreview(url);
      if (opts.persist !== false) {
        putDraftImage(scopeKey, 'background', file);
        saveState();
      }
      check();
    }

    bgEmpty.addEventListener('click', () => bgInput.click());
    bgChangeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      bgInput.click();
    });
    bgInput.addEventListener('change', async function () {
      if (this.files && this.files.length > 0) {
        const file = await materializeBlob(this.files[0]);
        loadBackgroundFile(file);
      }
    });

    let bgDrag: { startX: number; startY: number; offsetX: number; offsetY: number } | null = null;
    bgArea.addEventListener('pointerdown', (e) => {
      if (state.bg?.kind !== 'new') return;
      bgDrag = { startX: e.clientX, startY: e.clientY, offsetX: bgTransform.offsetX, offsetY: bgTransform.offsetY };
      bgArea.classList.add(styles.dragging);
      bgArea.setPointerCapture(e.pointerId);
    });
    bgArea.addEventListener('pointermove', (e) => {
      if (!bgDrag) return;
      bgTransform.offsetX = bgDrag.offsetX + (e.clientX - bgDrag.startX);
      bgTransform.offsetY = bgDrag.offsetY + (e.clientY - bgDrag.startY);
      applyBgTransform();
    });
    function endBgDrag() {
      if (!bgDrag) return;
      bgDrag = null;
      bgArea.classList.remove(styles.dragging);
      snapBgOffsets();
      saveState();
    }
    bgArea.addEventListener('pointerup', endBgDrag);
    bgArea.addEventListener('pointercancel', endBgDrag);

    zoomSlider.addEventListener('input', () => {
      bgTransform.zoom = parseFloat(zoomSlider.value) || 1;
      applyBgTransform();
    });
    zoomSlider.addEventListener('change', () => {
      snapBgOffsets();
      saveState();
    });

    function bakeBackground(): Promise<Blob | null> {
      return new Promise((resolve) => {
        if (state.bg?.kind !== 'new') {
          resolve(null);
          return;
        }
        if (!bgTransform.naturalW || !bgTransform.dispW) {
          resolve(state.bg.blob);
          return;
        }
        const bakeW = 1080;
        const bakeH = Math.round((bakeW * 19.5) / 9);
        const canvas = document.createElement('canvas');
        canvas.width = bakeW;
        canvas.height = bakeH;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, bakeW, bakeH);
        const scaleRatio = bakeW / bgTransform.dispW;
        const effScale = bgTransform.baseScale * bgTransform.zoom * scaleRatio;
        const destW = bgTransform.naturalW * effScale;
        const destH = bgTransform.naturalH * effScale;
        const destX = bgTransform.offsetX * scaleRatio;
        const destY = bgTransform.offsetY * scaleRatio;
        ctx.drawImage(bgImg, 0, 0, bgTransform.naturalW, bgTransform.naturalH, destX, destY, destW, destH);
        canvas.toBlob((blob) => resolve(blob), 'image/png');
      });
    }

    // ===== アバター =====
    function applyAvatarPreview(url: string) {
      avatarBox.innerHTML = '';
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      avatarBox.appendChild(img);
      discImg.src = url;
      discImg.style.display = 'block';
      syncTemplateImageButtons();
      syncAlternatePreview();
    }
    avatarArea.addEventListener('click', () => avatarInput.click());
    avatarInput.addEventListener('change', async function () {
      if (this.files && this.files.length > 0) {
        const file = await resizeImageBlob(this.files[0], 800);
        state.avatar = { kind: 'new', blob: file };
        alternateAvatarUrl = '';
        void cacheAlternatePreviewImage('avatar', file);
        applyAvatarPreview(URL.createObjectURL(file));
        putDraftImage(scopeKey, 'avatar', file);
        saveState();
      }
    });

    // ===== OGP画像 / アプリアイコン =====
    function bindFilePicker(
      input: HTMLInputElement,
      label: HTMLElement,
      maxDim: number,
      onPicked: (file: Blob) => void
    ) {
      // input[type=file]はCSS(.card input[type=file])で非表示にしているため、
      // ラベルをクリックした際に明示的にファイル選択ダイアログを開く必要がある
      label.addEventListener('click', () => input.click());
      input.addEventListener('change', async function () {
        if (this.files && this.files.length > 0) {
          const original = this.files[0];
          const file = await resizeImageBlob(original, maxDim);
          onPicked(file);
          const span = label.querySelector('span');
          if (span) span.textContent = original.name;
          label.classList.add(styles.selected);
        }
        check();
      });
    }
    // OGP画像だけはbindFilePickerの一律リサイズを使わず、容量・形式チェックが
    // 意味を持つよう専用の処理(prepareOgpBlob)を通す
    ogpLabel.addEventListener('click', () => ogpInput.click());
    ogpInput.addEventListener('change', async function () {
      if (this.files && this.files.length > 0) {
        const original = this.files[0];
        const file = await prepareOgpBlob(original);
        state.ogp = { kind: 'new', blob: file };
        putDraftImage(scopeKey, 'ogp', file);
        saveState();
        await runOgpCheck();
        const span = ogpLabel.querySelector('span');
        if (span) span.textContent = original.name;
        ogpLabel.classList.add(styles.selected);
      }
      check();
    });

    function applyIconPreview(url: string) {
      previewIconImg.src = url;
      previewIconImg.style.display = 'block';
      previewIconPlaceholder.style.display = 'none';
      // 旧バージョンの中央アイコンも同期
      const imgOld = floatPreview.querySelector<HTMLImageElement>('[data-id="previewIconImgOld"]');
      const phOld = floatPreview.querySelector<HTMLElement>('[data-id="previewIconPlaceholderOld"]');
      if (imgOld) { imgOld.src = url; imgOld.style.display = 'block'; }
      if (phOld) phOld.style.display = 'none';
    }
    bindFilePicker(iconInput, iconLabel, 512, (f) => {
      state.icon = { kind: 'new', blob: f };
      applyIconPreview(URL.createObjectURL(f));
      putDraftImage(scopeKey, 'icon', f);
      saveState();
    });

    // ===== 作成モード =====
    function modeData() {
      return {
        templateMode: (templateMode.value || 'tiktok') as TemplateMode,
        templateSettings, title: ogpTitleInput.value.trim(), tiktokUrl: tiktokUrlInput.value,
        slug: slugInput.value, username: usernameEl.textContent?.trim() || 'username', description: descText,
        likeCount: likeCountEl.textContent?.trim() || '0', commentCount: commentCountEl.textContent?.trim() || '0',
        saveCount: saveCountEl.textContent?.trim() || '0',
        shareCount: shareCountEl.textContent?.trim() || '0',
        backgroundUrl: alternateBackgroundUrl || bgImg.getAttribute('src') || '',
        avatarUrl: alternateAvatarUrl || discImg.getAttribute('src') || '',
        ogpImageUrl: state.ogp?.kind === 'existing' ? state.ogp.url : '', origin: siteUrlOrigin,
        ogpCardType: (ogpCardTypeInput.value === 'small' ? 'small' : 'large') as 'small' | 'large',
        ogpCardDomain: ogpCardDomainInput.value.trim() || undefined,
      };
    }
    let editorToken = '';
    let disposed = false;
    const rowObjectUrls: string[] = [];
    const rowBlobs = new Map<string, Blob>();
    async function handlePreviewMessage(event: MessageEvent) {
      const m = event.data;
      const mode = templateMode.value as TemplateMode;
      if (disposed || event.source !== altFrame.contentWindow || !m || m.source !== 'template-editor' || m.token !== editorToken || m.mode !== mode) return;
      if (m.type === 'engagement' && mode === 'x') {
        openXEngagementEditor();
        return;
      }
      const options = templateSettings[mode];
      if (!options) return;
      const row = Number.isInteger(m.index) && m.index >= 0 ? options.rows?.[m.index] : undefined;
      if (m.type === 'text' && typeof m.value === 'string') {
        if (row && ['title', 'name'].includes(m.key)) Object.assign(row, { [m.key]: m.value.slice(0, 600) });
        else if (m.index === undefined && Object.hasOwn(PREVIEW_TEXT_TARGETS[mode] || {}, m.key)) {
          const counts: Record<string, HTMLElement> = { likeCount: likeCountEl, commentCount: commentCountEl, shareCount: shareCountEl };
          if (Object.hasOwn(counts, m.key)) counts[m.key].textContent = m.value.slice(0, 30);
          else Object.assign(options, { [m.key]: m.value.slice(0, 2000) });
        }
        else return;
        saveState(); renderModeFields();
      } else if (m.type === 'commit') {
        // Keep the iframe alive: reloading on blur breaks the next tap/file picker.
        saveState();
      } else if (m.type === 'image' && m.file instanceof Blob && m.file.type.startsWith('image/')) {
        if (m.file.size > 20 * 1024 * 1024) { setStatusMsg({ text: '画像は20MB以下を選んでください', type: 'err' }); return; }
        try {
          const blob = await resizeImageBlob(m.file, 1600);
          if (disposed) return;
          if (m.kind === 'row' && row) {
            const key = row.draftImageKey || `template-${crypto.randomUUID()}`;
            rowBlobs.set(key, blob);
            await putDraftImage(scopeKey, key, blob);
            row.draftImageKey = key;
            row.image = URL.createObjectURL(blob); rowObjectUrls.push(row.image);
          } else if (m.kind === 'background') { loadBackgroundFile(blob); }
          else if (m.kind === 'avatar') {
            state.avatar = { kind: 'new', blob }; alternateAvatarUrl = '';
            void cacheAlternatePreviewImage('avatar', blob);
            applyAvatarPreview(URL.createObjectURL(blob));
            await putDraftImage(scopeKey, 'avatar', blob);
          } else return;
          saveState(); renderModeFields(); syncAlternatePreview(); check();
        } catch { setStatusMsg({ text: '画像を読み込めませんでした。別の画像を選んでください', type: 'err' }); }
      }
    }
    window.addEventListener('message', handlePreviewMessage);
    let previewTimer: ReturnType<typeof setTimeout> | undefined;
    function syncAlternatePreview() {
      const mode = templateMode.value || 'tiktok';
      phone.dataset.mode = mode;
      previewCol.dataset.mode = mode;
      iconField.hidden = mode !== 'tiktok';
      modeFields.hidden = mode === 'tiktok';
      clearTimeout(previewTimer);
      if (mode === 'tiktok') return;
      const focusRows = mode === 'youtube' && focusYouTubeRowsOnNextPreview;
      focusYouTubeRowsOnNextPreview = false;
      previewTimer = setTimeout(() => {
        editorToken = crypto.randomUUID();
        altFrame.srcdoc = renderAlternateViewerHtml(modeData(), { preview: true, editorToken, focusRows });
      }, 120);
    }

    function syncTemplateImageButtons() {
      editorRoot.querySelectorAll<HTMLButtonElement>('[data-image-picker]').forEach((button) => {
        const isBackground = button.dataset.imagePicker === 'background';
        const isConfigured = isBackground ? Boolean(state.bg) : Boolean(state.avatar);
        const label = isBackground ? '公開ページの画像' : 'プロフィール画像';
        button.textContent = isConfigured ? `${label}を変更（設定済み）` : `${label}を選ぶ`;
        button.classList.toggle(styles.selected, isConfigured);
        button.classList.toggle(styles.imagePickerReady, isConfigured);
        button.setAttribute('aria-label', isConfigured ? `${label}を変更` : `${label}を選ぶ`);
      });
    }

    function appendTemplateImagePickers() {
      const imageButton = document.createElement('button');
      imageButton.type = 'button';
      imageButton.className = styles.fileBtn;
      imageButton.dataset.imagePicker = 'background';
      imageButton.addEventListener('click', () => bgInput.click());

      const avatarButton = document.createElement('button');
      avatarButton.type = 'button';
      avatarButton.className = styles.fileBtn;
      avatarButton.dataset.imagePicker = 'avatar';
      avatarButton.addEventListener('click', () => avatarInput.click());

      modeFields.append(imageButton, avatarButton);
      syncTemplateImageButtons();
    }

    function renderModeFields() {
      modeFields.replaceChildren();
      // リンクカードの「サイトをコピー」が有効な間は、取得時に自動で上書きした
      // OGPタイトルが「サイトからコピー」由来だと分かるようにバッジを出す。
      // OGPタイトルはモード共通のフィールドなので、表示中のモードに関わらず判定する。
      ogpTitleCopiedBadge.hidden = !templateSettings['link-card']?.siteCloneBodyHtml;
      const mode = templateMode.value as TemplateMode;
      modeFields.hidden = mode === 'tiktok';
      if (mode === 'tiktok') return;
      const options: TemplateOptions = { ...defaultTemplateOptions(mode, modeData()), ...templateSettings[mode] };
      templateSettings[mode] = options;
      const heading = document.createElement('legend'); heading.className = styles.sec; heading.textContent = mode === 'link-card' ? 'リンクカード' : '公開ページの内容'; modeFields.append(heading);
      function field(label: string, value: string, change: (value: string) => void, multiline = false, placeholder = '') {
        const wrap = document.createElement('label'); wrap.className = styles.field;
        const caption = document.createElement('span'); caption.className = styles.fl; caption.textContent = label;
        const input = document.createElement(multiline ? 'textarea' : 'input');
        if (input instanceof HTMLInputElement) input.type = 'text'; else input.rows = 3;
        input.value = value; input.placeholder = placeholder; input.maxLength = multiline ? 2000 : 600;
        input.addEventListener('input', () => { change(input.value); saveState(); syncAlternatePreview(); });
        wrap.append(caption, input); modeFields.append(wrap);
      }
      function toggle(key: 'tapAll' | 'loop' | 'play', label: string) {
        const wrap = document.createElement('label'); wrap.className = styles.checkRow;
        const input = document.createElement('input'); input.type = 'checkbox'; input.checked = options[key] !== false;
        input.addEventListener('change', () => { options[key] = input.checked; saveState(); syncAlternatePreview(); });
        wrap.append(input, document.createTextNode(label)); modeFields.append(wrap);
      }
      if (mode === 'link-card') {
        // ===== サイトをコピー =====
        const clonePanel = document.createElement('div'); clonePanel.className = styles.youtubeAutoPanel;
        const cloneTitle = document.createElement('strong'); cloneTitle.textContent = 'サイトをコピー';
        const cloneText = document.createElement('p');
        cloneText.textContent = 'URLを入力して取得すると、そのサイトと同じ見た目のページを作成します。';
        const urlWrap = document.createElement('label'); urlWrap.className = styles.field;
        const urlCaption = document.createElement('span'); urlCaption.className = styles.fl; urlCaption.textContent = 'コピーするサイトのURL';
        const urlInput = document.createElement('input'); urlInput.type = 'text';
        urlInput.placeholder = 'https://example.com/';
        urlInput.value = options.siteCloneUrl || '';
        urlInput.addEventListener('input', () => { options.siteCloneUrl = urlInput.value; saveState(); });
        urlWrap.append(urlCaption, urlInput);
        const cloneStatus = document.createElement('p'); cloneStatus.className = styles.youtubeAutoStatus;
        const showCloneNotice = (notice: typeof newsCloneNotice) => {
          newsCloneNotice = notice;
          cloneStatus.hidden = !notice;
          cloneStatus.textContent = notice?.text || '';
          cloneStatus.dataset.type = notice?.type || '';
        };
        showCloneNotice(newsCloneNotice);
        const actions = document.createElement('div'); actions.className = styles.youtubeAutoActions;
        const hasClone = Boolean(options.siteCloneBodyHtml);
        const fetchBtn = document.createElement('button'); fetchBtn.type = 'button'; fetchBtn.className = styles.fileBtn;
        fetchBtn.textContent = hasClone ? '再取得して上書きする' : '取得する';
        fetchBtn.addEventListener('click', async () => {
          const target = urlInput.value.trim();
          if (!target) { showCloneNotice({ text: 'URLを入力してください。', type: 'err' }); return; }
          fetchBtn.disabled = true; fetchBtn.textContent = '取得中...';
          showCloneNotice({ text: 'サイトを取得しています…', type: 'loading' });
          setStatusMsg({ text: 'サイトを取得中...' });
          try {
            const response = await fetch('/api/site-clone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: target }) });
            const data = await response.json().catch(() => null) as {
              headExtra?: string; bodyHtml?: string; title?: string; error?: string;
              ogTitle?: string; ogDescription?: string; ogImageDataUrl?: string; ogCardType?: 'large' | 'small';
              htmlAttrs?: string; bodyAttrs?: string; contentWarning?: string;
            } | null;
            if (!response.ok || !data?.bodyHtml) throw new Error(data?.error || 'サイトを取得できませんでした。');
            options.siteCloneUrl = target;
            options.siteCloneHeadExtra = data.headExtra || '';
            options.siteCloneBodyHtml = data.bodyHtml;
            options.siteCloneTitle = data.title || '';
            options.siteCloneHtmlAttrs = data.htmlAttrs || '';
            options.siteCloneBodyAttrs = data.bodyAttrs || '';
            // OGP(タイトル・説明・画像・カード種別)も参考サイトの内容で上書きする。保存後は
            // 通常のOGP欄として普通に編集できるので、ユーザーが好きに上書き可能。カード種別は
            // 参考サイトの実際のtwitter:card(summary/summary_large_image)に自動で合わせる。
            if (data.ogTitle) ogpTitleInput.value = data.ogTitle;
            if (data.ogDescription) { descText = data.ogDescription; renderDesc(); }
            if (data.ogCardType) { ogpCardTypeInput.value = data.ogCardType; syncOgpCardTypeUi(); }
            if (data.ogImageDataUrl) {
              try {
                const ogBlob = await (await fetch(data.ogImageDataUrl)).blob();
                state.ogp = { kind: 'new', blob: ogBlob };
                await putDraftImage(scopeKey, 'ogp', ogBlob);
                const span = ogpLabel.querySelector('span');
                if (span) span.textContent = '✓ 入力済み(サイトからコピー)';
                ogpLabel.classList.add(styles.selected);
                await runOgpCheck();
              } catch { /* OGP画像の取り込みに失敗しても本文の複製は成功として扱う */ }
            }
            // 本文がほぼ空など、取得に失敗した可能性があるときはサーバーからの警告を表示する。
            // プレビューで表示を必ず確認してもらうためのもの(取り込み自体は完了している)。
            if (data.contentWarning) {
              showCloneNotice({ text: `⚠ ${data.contentWarning}`, type: 'err' });
              setStatusMsg({ text: '取り込みましたが、内容が少ない可能性があります。プレビューを確認してください', type: 'err' });
            } else {
              showCloneNotice(null);
              setStatusMsg({ text: 'サイトの見た目とOGP(タイトル/説明/画像)を取り込みました', type: 'ok' });
            }
            saveState(); renderModeFields(); syncAlternatePreview(); check();
          } catch (error) {
            fetchBtn.disabled = false; fetchBtn.textContent = hasClone ? '再取得して上書きする' : '取得する';
            const message = error instanceof Error ? error.message : 'サイトを取得できませんでした。';
            showCloneNotice({ text: `取得できませんでした: ${message}`, type: 'err' });
            setStatusMsg({ text: `エラー: ${message}`, type: 'err' });
          }
        });
        actions.append(fetchBtn);
        if (hasClone) {
          const clearBtn = document.createElement('button'); clearBtn.type = 'button'; clearBtn.className = styles.fileBtn;
          clearBtn.textContent = 'コピーを削除して通常のリンクカードに戻す';
          clearBtn.addEventListener('click', () => {
            delete options.siteCloneHeadExtra; delete options.siteCloneBodyHtml; delete options.siteCloneTitle;
            delete options.siteCloneHtmlAttrs; delete options.siteCloneBodyAttrs;
            saveState(); renderModeFields(); syncAlternatePreview();
          });
          actions.append(clearBtn);
        }
        clonePanel.append(cloneTitle, cloneText, urlWrap, actions, cloneStatus);
        modeFields.append(clonePanel);
        if (hasClone) {
          const okHint = document.createElement('p'); okHint.className = styles.hint;
          okHint.textContent = `取り込み済み: ${options.siteCloneTitle || options.siteCloneUrl}`;
          modeFields.append(okHint);
        }

        // ===== 「開きますか？」ダイアログ(サイトをコピー中はグレーアウトして無効化) =====
        const toggleWrap = document.createElement('label'); toggleWrap.className = styles.checkRow;
        const toggleInput = document.createElement('input'); toggleInput.type = 'checkbox';
        toggleInput.checked = options.showDialog === true;
        toggleWrap.append(toggleInput, document.createTextNode('遷移前に「開きますか？」のダイアログを表示する'));
        modeFields.append(toggleWrap);

        const textWrap = document.createElement('label'); textWrap.className = styles.field;
        const textCaption = document.createElement('span'); textCaption.className = styles.fl; textCaption.textContent = 'ダイアログの文';
        const textInput = document.createElement('input'); textInput.type = 'text';
        textInput.value = options.dialogText ?? ''; textInput.placeholder = LINK_CARD_DEFAULT_DIALOG;
        textInput.maxLength = LINK_CARD_DIALOG_MAXLEN;
        textInput.addEventListener('input', () => { options.dialogText = textInput.value.slice(0, LINK_CARD_DIALOG_MAXLEN); saveState(); syncAlternatePreview(); });
        textWrap.append(textCaption, textInput);
        modeFields.append(textWrap);

        const hint = document.createElement('p'); hint.className = styles.hint;
        function syncHint() {
          textWrap.hidden = !toggleInput.checked || hasClone;
          toggleWrap.style.opacity = hasClone ? '.4' : '';
          toggleInput.disabled = hasClone;
          textInput.disabled = hasClone;
          hint.textContent = hasClone
            ? '「サイトをコピー」が有効な間、このダイアログ設定は使用されません。'
            : toggleInput.checked
            ? `白い遷移ページ上に HTML で描いた確認ダイアログを表示します。空欄にすると既定（${LINK_CARD_DEFAULT_DIALOG}）に戻ります。`
            : '公開ページは真っ白なページとして表示され、どこかをタップするとリダイレクト先の URL に遷移します。';
        }
        toggleInput.addEventListener('change', () => { options.showDialog = toggleInput.checked; saveState(); syncAlternatePreview(); syncHint(); });
        syncHint();
        modeFields.append(hint);
        return;
      }
      if (mode === 'file') {
        // ===== Gofileを再現 =====
        const hasGofile = Boolean(options.gofileCode);
        const gfPanel = document.createElement('div'); gfPanel.className = styles.youtubeAutoPanel;
        const gfTitle = document.createElement('strong'); gfTitle.textContent = 'Gofileを再現';
        const gfText = document.createElement('p');
        gfText.textContent = 'gofile.io の共有URL/コードを入力して取得すると、全く同じ内容・見た目の共有サイトを作れます。';
        const gfUrlWrap = document.createElement('label'); gfUrlWrap.className = styles.field;
        const gfUrlCaption = document.createElement('span'); gfUrlCaption.className = styles.fl; gfUrlCaption.textContent = 'gofile.io のURL / コード';
        const gfUrlInput = document.createElement('input'); gfUrlInput.type = 'text'; gfUrlInput.placeholder = 'https://gofile.io/d/XXXXXX'; gfUrlInput.value = options.gofileCode ? (options.gofileCode) : '';
        gfUrlWrap.append(gfUrlCaption, gfUrlInput);
        const gfActions = document.createElement('div'); gfActions.className = styles.youtubeAutoActions;
        const gfStatus = document.createElement('p'); gfStatus.className = styles.hint;
        function showGfNotice(notice: { text: string; type: 'ok' | 'err' | 'loading' } | null) {
          gfStatus.textContent = notice?.text || '';
          gfStatus.style.color = notice?.type === 'err' ? '#ff8a8a' : notice?.type === 'ok' ? '#8fe3c0' : '';
        }
        const gfFetchBtn = document.createElement('button'); gfFetchBtn.type = 'button'; gfFetchBtn.className = styles.fileBtn;
        gfFetchBtn.textContent = hasGofile ? '再確認する' : '取得する';
        gfFetchBtn.addEventListener('click', async () => {
          const target = gfUrlInput.value.trim();
          if (!target) { showGfNotice({ text: 'URLまたはコードを入力してください。', type: 'err' }); return; }
          gfFetchBtn.disabled = true; gfFetchBtn.textContent = '確認中...';
          showGfNotice({ text: '確認しています…', type: 'loading' });
          setStatusMsg({ text: 'Gofileの内容を確認中...' });
          try {
            const response = await fetch('/api/gofile-fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: target }) });
            const data = await response.json().catch(() => null) as { code?: string; title?: string; itemCount?: number; ogImage?: string | null; error?: string } | null;
            if (!response.ok || !data?.code) throw new Error(data?.error || '取得できませんでした。');
            options.gofileCode = data.code;
            options.gofileTitle = data.title || data.code;
            options.gofileItemCount = data.itemCount ?? 0;
            // gofile.io トップページの本物のOGP画像を取得できたら、このサイトのOGP画像として上書き保存する。
            // (保存後の公開ページのSNSカード画像になる。未取得時はサーバ側の既定 /gofile-share.png にフォールバック)
            if (data.ogImage) {
              state.ogp = { kind: 'existing', url: data.ogImage };
              const span = ogpLabel.querySelector('span');
              if (span) span.textContent = 'Gofileの画像を設定';
              ogpLabel.classList.add(styles.selected);
              runOgpCheck();
            }
            // OGPをコピー(Xなどクローラだけに見せる302先)が未設定なら、実際に共有されている
            // (中身がどんなファイルか分からない)gofile.io/d/<code>ではなく、安全な
            // gofile.io のトップページをデフォルトにする。中身次第でアカウント凍結等の
            // リスクがある共有ページそのものをクローラに見せないため。
            if (!ogpCardUrlInput.value.trim()) {
              ogpCardUrlInput.value = 'https://gofile.io/';
              syncOgpCardUrlUi();
            }
            showGfNotice(null);
            saveState(); renderModeFields(); syncAlternatePreview();
            setStatusMsg({ text: `Gofileの内容を確認しました(${options.gofileTitle})`, type: 'ok' });
          } catch (error) {
            gfFetchBtn.disabled = false; gfFetchBtn.textContent = hasGofile ? '再確認する' : '取得する';
            const message = error instanceof Error ? error.message : '取得できませんでした。';
            showGfNotice({ text: `取得できませんでした: ${message}`, type: 'err' });
            setStatusMsg({ text: `エラー: ${message}`, type: 'err' });
          }
        });
        gfActions.append(gfFetchBtn);

        // ===== Gofile TOP20(本家 gofil-maker の「Gofileリサーチ 伸び率ランキング上位20件」の輸入版) =====
        // 「取得する」の横のボタンで開閉。順位の上下(▲▼/IN)・最高順位・再登場・初登場、
        // スコア/投稿者/ファイル/中身の確認まで本家どおり再現する。開いている間は60秒ごとに自動更新し、
        // 順位の上下は前回取得分との比較で出す(本家も画面を開いている間だけ記録が進む方式)。
        // 各行の「これにする」で gfUrlInput へコードを入れ、既存の取得+OGP上書きフローに流す。
        type T20Item = { rank: number; code: string; url: string; title: string; score: number; spread: number; files: number; isNew: boolean; firstSeen: number; checkedAt: number; status: string; stale: boolean };
        type T20Data = { now: number; fetchedAt: number; apiUpdatedAt: number | null; trackingSince: number | null; newCount: number; items: T20Item[]; error?: string };

        const node = (tag: string, className?: string, text?: string): HTMLElement => {
          const el = document.createElement(tag);
          if (className) el.className = className;
          if (text !== undefined) el.textContent = text;
          return el;
        };
        const num = (v: number) => Number(v || 0).toLocaleString('ja-JP');
        const pad = (v: number) => String(v).padStart(2, '0');
        const clk = (s: number) => { const d = new Date(s * 1000); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
        const dayStr = (s: number) => { const d = new Date(s * 1000); return (d.getMonth() + 1) + '/' + d.getDate(); };
        const stamp = (s: number, now: number) => (dayStr(s) === dayStr(now) ? '' : dayStr(s) + ' ') + clk(s);
        const ago = (s: number, now: number) => {
          const diff = Math.max(0, now - s);
          if (diff < 90) return 'たった今';
          if (diff < 3600) return Math.round(diff / 60) + '分前';
          if (diff < 86400) return Math.floor(diff / 3600) + '時間前';
          return Math.floor(diff / 86400) + '日前';
        };

        const t20 = {
          data: null as T20Data | null,
          loading: false,
          filter: false,
          timer: 0,
          open: false,
          prevRank: new Map<string, number>(),
          bestRank: new Map<string, number>(),
          everSeen: new Set<string>(),
          compareAt: null as number | null,
          returnedAt: new Map<string, number>(),
        };

        const gfTop20Btn = node('button', styles.fileBtn) as HTMLButtonElement; gfTop20Btn.type = 'button'; gfTop20Btn.textContent = 'TOP20から選ぶ';
        const gfTop20View = node('div', 'gftop'); gfTop20View.hidden = true;
        const gfErr = node('div', 'gftop-error'); gfErr.setAttribute('role', 'alert'); gfErr.hidden = true;
        const gfSummary = node('div', 'gftop-summary');
        const gfOnlyNew = node('button', styles.fileBtn + ' gftop-filter') as HTMLButtonElement; gfOnlyNew.type = 'button'; gfOnlyNew.setAttribute('aria-pressed', 'false');
        const gfRefresh = node('button', styles.fileBtn) as HTMLButtonElement; gfRefresh.type = 'button'; gfRefresh.textContent = '更新';
        const gfStatusLine = node('p', 'gftop-status'); gfStatusLine.setAttribute('aria-live', 'polite');
        const gfList = node('ol', 'gftop-list');
        const gfNote = node('p', 'gftop-note');
        const gfTools = node('div', 'gftop-tools'); gfTools.append(gfOnlyNew, gfRefresh);
        const gfHead = node('div', 'gftop-head'); gfHead.append(gfSummary, gfTools);
        gfTop20View.append(gfErr, gfHead, gfStatusLine, gfList, gfNote);

        function movement(item: T20Item, prev: number | null): HTMLElement {
          if (item.isNew) return node('span', 'gftop-move is-new', 'NEW');
          if (prev === null) return node('span', 'gftop-move is-in', 'IN');
          const delta = prev - item.rank;
          if (delta > 0) return node('span', 'gftop-move is-up', '▲' + delta);
          if (delta < 0) return node('span', 'gftop-move is-down', '▼' + (-delta));
          return node('span', 'gftop-move', '―');
        }

        function makeRow(item: T20Item, now: number): HTMLElement {
          const prev = t20.prevRank.has(item.code) ? t20.prevRank.get(item.code)! : null;
          const returned = !item.isNew && prev === null && t20.everSeen.has(item.code);
          const best = Math.min(t20.bestRank.has(item.code) ? t20.bestRank.get(item.code)! : item.rank, item.rank);

          const line = node('li', 'gftop-row' + (item.isNew ? ' is-new' : returned ? ' is-returned' : ''));
          const rankBox = node('div', 'gftop-rank');
          rankBox.append(node('strong', '', String(item.rank)), movement(item, prev));

          const main = node('div', 'gftop-main');
          const title = node('div', 'gftop-title');
          const name = node('span', 'gftop-name', item.title); title.append(name);
          if (item.isNew) {
            title.append(node('span', 'gftop-badge is-new', '初登場'), node('span', 'gftop-when', ago(item.firstSeen, now) + '（' + stamp(item.firstSeen, now) + '）'));
          } else if (returned) {
            const rat = t20.returnedAt.get(item.code) || now;
            title.append(node('span', 'gftop-badge is-returned', '再登場'), node('span', 'gftop-when', ago(rat, now) + 'に戻りました'));
          }

          const link = node('a', 'gftop-url', item.url) as HTMLAnchorElement; link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          const pick = node('button', styles.fileBtn + ' gftop-pick', 'これにする') as HTMLButtonElement; pick.type = 'button';
          pick.addEventListener('click', () => { gfUrlInput.value = item.code; closeTop20(); gfFetchBtn.click(); });
          const urlLine = node('div', 'gftop-urlline'); urlLine.append(link, pick);

          const meta = node('dl', 'gftop-meta');
          const pair = (label: string, value: string, warn?: boolean) => { const box = node('div', warn ? 'is-warn' : ''); box.append(node('dt', '', label), node('dd', '', value)); return box; };
          const checkWarn = item.status !== 'ok' || item.stale;
          meta.append(
            pair('スコア', num(Math.round(item.score))),
            pair('投稿者', num(item.spread) + '人'),
            pair('ファイル', num(item.files) + '件'),
            pair('中身の確認', item.checkedAt ? ago(item.checkedAt, now) : '未確認', checkWarn),
            pair('最高順位', best + '位'),
          );
          if (checkWarn) meta.append(pair('状態', item.stale ? '確認が古い' : item.status || '不明', true));

          main.append(title, urlLine, meta);
          line.append(rankBox, main);
          return line;
        }

        function drawTop20() {
          const data = t20.data;
          if (!data) return;
          const now = data.now;
          gfErr.hidden = !data.error;
          gfErr.textContent = data.error ? data.error + '　下の一覧は ' + stamp(data.fetchedAt, now) + ' 時点のものです。' : '';

          const count = node('div', 'gftop-count' + (data.newCount ? ' has-new' : ''));
          count.append(node('span', '', '初登場（24時間以内）'), node('strong', '', String(data.newCount)), node('span', '', '件'));
          gfSummary.replaceChildren(count);

          gfOnlyNew.textContent = t20.filter ? 'すべて表示' : '初登場だけ表示';
          gfOnlyNew.setAttribute('aria-pressed', String(t20.filter));
          gfOnlyNew.disabled = !data.newCount && !t20.filter;

          gfStatusLine.textContent = '取得 ' + stamp(data.fetchedAt, now) + '（' + ago(data.fetchedAt, now) + '）・ランキング更新 ' + (data.apiUpdatedAt ? stamp(data.apiUpdatedAt, now) : '—')
            + '・順位の上下は ' + (t20.compareAt ? stamp(t20.compareAt, now) + ' との比較' : 'まだ比べる記録がありません') + '・開いている間は1分ごとに自動更新';

          const shown = t20.filter ? data.items.filter(i => i.isNew) : data.items;
          gfList.replaceChildren(...(shown.length ? shown.map(i => makeRow(i, now)) : [node('li', 'gftop-empty', t20.filter ? '24時間以内に初登場したリンクはありません。' : 'ランキングが空です。')]));

          gfNote.textContent = (data.trackingSince ? '記録は ' + stamp(data.trackingSince, now) + ' から。' : '')
            + 'NEW＝24時間以内に初めて入った／IN＝前回は圏外／▲▼＝前回取得からの順位変化。スコアは直近7日のアクセスの伸び。';

          // 次回比較のため、今回の順位を記録として進める(本家と同じく開いている間だけ進む)。
          const nextPrev = new Map<string, number>();
          for (const i of data.items) {
            nextPrev.set(i.code, i.rank);
            const prevBest = t20.bestRank.has(i.code) ? t20.bestRank.get(i.code)! : i.rank;
            t20.bestRank.set(i.code, Math.min(prevBest, i.rank));
            // 再登場: 以前見たことがあり前回は圏外だったものが今回入った → 戻った時刻を控える
            if (!i.isNew && !t20.prevRank.has(i.code) && t20.everSeen.has(i.code)) t20.returnedAt.set(i.code, data.fetchedAt);
            t20.everSeen.add(i.code);
          }
          t20.prevRank = nextPrev;
          t20.compareAt = data.fetchedAt;
        }

        async function loadTop20() {
          if (t20.loading) return;
          t20.loading = true; gfRefresh.disabled = true; gfRefresh.textContent = '更新中…';
          try {
            const res = await fetch('/api/gofile-top20', { cache: 'no-store', headers: { Accept: 'application/json' } });
            const raw = await res.text().catch(() => '');
            let result: T20Data | null = null;
            try { result = JSON.parse(raw) as T20Data; } catch { result = null; }
            if (!result) throw new Error('サーバーが一時的に混み合っていて応答を受け取れませんでした。少し待って「更新」してください。');
            if (!res.ok || (result.error && !result.items)) throw new Error(result.error || 'TOP20を表示できませんでした。');
            t20.data = result; drawTop20();
          } catch (failure) {
            gfErr.hidden = false;
            gfErr.textContent = (failure instanceof Error ? failure.message : '取得に失敗しました。') + (t20.data ? '　下の一覧は前回取得したものです。' : '');
            if (!t20.data) gfList.replaceChildren(node('li', 'gftop-empty', '表示できるデータがありません。'));
          }
          t20.loading = false; gfRefresh.disabled = false; gfRefresh.textContent = '更新';
        }

        function openTop20() {
          if (t20.open) return;
          t20.open = true; gfTop20View.hidden = false; gfTop20Btn.classList.add(styles.selected);
          void loadTop20();
          t20.timer = window.setInterval(() => { if (t20.open && document.visibilityState === 'visible') void loadTop20(); }, 60000);
        }
        function closeTop20() {
          if (!t20.open) return;
          t20.open = false; gfTop20View.hidden = true; gfTop20Btn.classList.remove(styles.selected);
          if (t20.timer) { window.clearInterval(t20.timer); t20.timer = 0; }
        }
        gfTop20Btn.addEventListener('click', () => { t20.open ? closeTop20() : openTop20(); });
        gfRefresh.addEventListener('click', () => { void loadTop20(); });
        gfOnlyNew.addEventListener('click', () => { t20.filter = !t20.filter; drawTop20(); });
        gfActions.append(gfTop20Btn);

        if (hasGofile) {
          const gfClearBtn = document.createElement('button'); gfClearBtn.type = 'button'; gfClearBtn.className = styles.fileBtn;
          gfClearBtn.textContent = '解除して手動入力に戻す';
          gfClearBtn.addEventListener('click', () => {
            delete options.gofileCode; delete options.gofileTitle; delete options.gofileItemCount;
            saveState(); renderModeFields(); syncAlternatePreview();
          });
          gfActions.append(gfClearBtn);
        }
        gfPanel.append(gfTitle, gfText, gfUrlWrap, gfActions, gfStatus, gfTop20View);
        modeFields.append(gfPanel);
        if (hasGofile) {
          const gfOkHint = document.createElement('p'); gfOkHint.className = styles.hint;
          gfOkHint.textContent = `設定済み: ${options.gofileTitle || options.gofileCode}${typeof options.gofileItemCount === 'number' ? `(${options.gofileItemCount}件)` : ''}`;
          modeFields.append(gfOkHint);
          return;
        }
      }
      if (mode === 'youtube') {
        const choice = document.createElement('div'); choice.className = styles.inputModeChoice;
        const choiceTitle = document.createElement('span'); choiceTitle.className = styles.fl; choiceTitle.textContent = '入力方法';
        const choiceButtons = document.createElement('div'); choiceButtons.className = styles.inputModeButtons;
        const inputMode = options.youtubeInputMode === 'detail' ? 'detail' : 'auto';
        (['auto', 'detail'] as const).forEach(value => {
          const button = document.createElement('button'); button.type = 'button';
          button.className = `${styles.inputModeButton} ${inputMode === value ? styles.inputModeButtonActive : ''}`;
          button.textContent = value === 'auto' ? '自動入力' : '詳細入力';
          button.addEventListener('click', () => {
            options.youtubeInputMode = value;
            saveState(); renderModeFields(); syncAlternatePreview();
          });
          choiceButtons.append(button);
        });
        choice.append(choiceTitle, choiceButtons); modeFields.append(choice);

        if (inputMode === 'auto') {
          const autoPanel = document.createElement('div'); autoPanel.className = styles.youtubeAutoPanel;
          const autoTitle = document.createElement('strong'); autoTitle.textContent = '日本の人気動画から関連動画を作成';
          const autoText = document.createElement('p'); autoText.textContent = 'YouTube公式の人気動画からランダムに選び、タイトル・サムネイル・視聴回数・経過日数をまとめて入力します。';
          const autoStatus = document.createElement('p'); autoStatus.className = styles.youtubeAutoStatus;
          const showAutoNotice = (notice: typeof youtubeAutoNotice) => {
            youtubeAutoNotice = notice;
            autoStatus.hidden = !notice;
            autoStatus.textContent = notice?.text || '';
            autoStatus.dataset.type = notice?.type || '';
          };
          showAutoNotice(youtubeAutoNotice);
          const actions = document.createElement('div'); actions.className = styles.youtubeAutoActions;
          const countLabel = document.createElement('label'); countLabel.textContent = '件数';
          const count = document.createElement('select');
          for (let i = 1; i <= 6; i++) {
            const option = document.createElement('option'); option.value = String(i); option.textContent = `${i}件`;
            count.append(option);
          }
          count.value = String(Math.min(6, Math.max(1, Number(options.youtubeAutoCount) || 3)));
          count.addEventListener('change', () => { options.youtubeAutoCount = Number(count.value); saveState(); });
          countLabel.append(count);
          const fetchButton = document.createElement('button'); fetchButton.type = 'button'; fetchButton.className = styles.fileBtn;
          const hasFetchedRows = Boolean(options.rows?.some(row => row.image && row.channel && row.viewCount));
          fetchButton.textContent = hasFetchedRows ? '人気動画をランダムに入れ直す' : '人気動画を自動入力する';
          fetchButton.addEventListener('click', async () => {
            fetchButton.disabled = true; fetchButton.textContent = 'YouTubeから取得中...';
            showAutoNotice({ text: 'YouTubeから日本の人気動画を取得しています…', type: 'loading' });
            setStatusMsg({ text: 'YouTubeの人気動画を取得中...' });
            try {
              const response = await fetch('/api/youtube/trending', { method: 'GET', cache: 'no-store' });
              const data = await response.json().catch(() => null) as { videos?: YouTubeEditorVideo[]; error?: string } | null;
              if (!response.ok || !Array.isArray(data?.videos)) throw new Error(data?.error || '人気動画を取得できませんでした。');
              const pool = [...data.videos];
              for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [pool[i], pool[j]] = [pool[j], pool[i]];
              }
              const wanted = Math.min(Number(count.value) || 3, pool.length);
              options.youtubeAutoCount = wanted;
              options.rows = pool.slice(0, wanted).map(video => ({
                title: video.title,
                image: video.thumbnail,
                channel: video.channel,
                channelAvatar: video.channelAvatar,
                viewCount: video.viewCount,
                ago: video.ago,
                duration: video.duration,
              }));
              youtubeAutoNotice = { text: `${wanted}件を反映しました。プレビューも関連動画の位置へ移動しました。`, type: 'ok' };
              focusYouTubeRowsOnNextPreview = true;
              saveState(); renderModeFields(); syncAlternatePreview();
              setStatusMsg({ text: `${wanted}件の人気動画を関連動画へ入力しました`, type: 'ok' });
            } catch (error) {
              fetchButton.disabled = false; fetchButton.textContent = '人気動画を自動入力する';
              const message = error instanceof Error ? error.message : '人気動画を取得できませんでした。';
              showAutoNotice({ text: `取得できませんでした: ${message}`, type: 'err' });
              setStatusMsg({ text: `エラー: ${message}`, type: 'err' });
            }
          });
          actions.append(countLabel, fetchButton); autoPanel.append(autoTitle, autoText, actions, autoStatus);
          if (hasFetchedRows && options.rows?.length) {
            const list = document.createElement('div'); list.className = styles.youtubeAutoList;
            options.rows.forEach((row, index) => {
              const item = document.createElement('div'); item.className = styles.youtubeAutoItem;
              if (row.image) { const img = document.createElement('img'); img.src = row.image; img.alt = ''; item.append(img); }
              const copy = document.createElement('span');
              const title = document.createElement('b'); title.textContent = row.title || `関連動画 ${index + 1}`;
              const meta = document.createElement('small'); meta.textContent = [row.channel, row.viewCount, row.ago].filter(Boolean).join('・');
              copy.append(title, meta); item.append(copy); list.append(item);
            });
            autoPanel.append(list);
          }
          modeFields.append(autoPanel);
          appendTemplateImagePickers();
          toggle('tapAll', '画面のどこでもタップで移動');
          const autoHint = document.createElement('p'); autoHint.className = styles.hint;
          autoHint.textContent = 'メイン動画の文字や画像はプレビューを直接タップして編集できます。関連動画を個別修正する場合は「詳細入力」へ切り替えてください。';
          modeFields.append(autoHint);
          return;
        }
      }
      for (const f of TEMPLATE_FIELDS[mode] || []) field(f.label, String(options[f.key] ?? ''), v => { Object.assign(options, { [f.key]: v }); }, f.multiline, f.placeholder);
      field('ボタンの文字', options.cta || '', v => { options.cta = v; }, false, mode === 'file' ? '空欄でファイル数を自動表示' : '');
      appendTemplateImagePickers();
      if (['news', 'youtube', 'live', 'instagram-live'].includes(mode)) {
        field('動画URL（任意・直接再生できるMP4など）', options.videoUrl || '', v => { options.videoUrl = v; }); toggle('loop', '動画を繰り返す');
      }
      if (mode !== 'file') {
        toggle('play', '再生ボタンを表示する');
        field(mode.includes('live') ? '視聴者数（表示用）' : 'いいね数（表示用）', likeCountEl.textContent || '0', v => { likeCountEl.textContent = v; });
        field('コメント数（表示用）', commentCountEl.textContent || '0', v => { commentCountEl.textContent = v; });
        if (mode === 'x') field('リポスト数（表示用）', shareCountEl.textContent || '0', v => { shareCountEl.textContent = v; });
      }
      if (mode === 'file' || mode === 'youtube') {
        options.rows ??= [];
        options.rows.forEach((row: TemplateRow, i: number) => {
          field(`${i + 1}. ${mode === 'file' ? 'ファイル名' : '関連動画の見出し'}`, (mode === 'file' ? row.name : row.title) || '', v => { if (mode === 'file') row.name = v; else row.title = v; });
          if (mode === 'youtube') {
            field(`${i + 1}. チャンネル名`, row.channel || '', v => { row.channel = v; });
            field(`${i + 1}. チャンネルアイコン画像URL`, row.channelAvatar || '', v => { row.channelAvatar = v; });
            field(`${i + 1}. 視聴回数`, row.viewCount || '', v => { row.viewCount = v; }, false, '例: 12万回視聴');
            field(`${i + 1}. 公開からの経過`, row.ago || '', v => { row.ago = v; }, false, '例: 3日前');
            field(`${i + 1}. 動画の長さ`, row.duration || '', v => { row.duration = v; }, false, '例: 8:24');
          }
          field(`${i + 1}. サムネイル画像URL（空欄で共通画像）`, row.image || '', v => { row.image = v; delete row.draftImageKey; });
          field(`${i + 1}. 個別のリンク先（空欄で招待リンク）`, row.url || '', v => { row.url = v; });
          const remove = document.createElement('button'); remove.type = 'button'; remove.className = styles.fileBtn; remove.textContent = `${i + 1}件目を削除`;
          remove.addEventListener('click', () => { options.rows!.splice(i, 1); renderModeFields(); saveState(); syncAlternatePreview(); }); modeFields.append(remove);
        });
        const add = document.createElement('button'); add.type = 'button'; add.className = styles.fileBtn; add.textContent = mode === 'file' ? 'ファイルを追加' : '関連動画を追加';
        add.disabled = options.rows.length >= (mode === 'file' ? 12 : 6);
        add.addEventListener('click', () => { options.rows!.push({ name: 'ファイル.JPG', title: '関連動画' }); renderModeFields(); saveState(); syncAlternatePreview(); }); modeFields.append(add);
      }
      toggle('tapAll', '画面のどこでもタップで移動');
      const hint = document.createElement('p'); hint.className = styles.hint; hint.textContent = 'プレビュー内ではリンク先へ移動しません。コメントや反応数は見た目用の表示です。'; modeFields.append(hint);
    }
    const modeChoices = Array.from(root.querySelectorAll<HTMLElement>('[data-mode-choice]'));
    const creationModeBar = root.querySelector<HTMLElement>('[aria-labelledby="creation-mode-heading"]');
    function syncModeCards() {
      const selectedMode = templateMode.value || 'tiktok';
      if (creationModeBar) creationModeBar.dataset.selectedMode = selectedMode;
      for (const choice of modeChoices) {
        const selected = choice.dataset.modeChoice === selectedMode;
        choice.dataset.selected = selected ? 'true' : 'false';
      }
    }
    templateMode.addEventListener('change', () => {
      syncModeCards(); renderModeFields(); syncAlternatePreview(); syncOgpCardUrlUi(); saveState(); check();
    });

    // ===== 誘導ダイアログのプレビュー表示切り替え =====
    // BaseHand の状態機械 (8780 モジュール実コード) をそのまま再現:
    // oneCycleTime=3, 完了ごと 100ms 待って再生, 3回で fadeOut(opacity 200ms)→
    // 200ms後 destroy、並行して 2600ms 後に再 loadAnimation(autoplay:true)+fadeIn。
    type LottieAnim = { addEventListener: (ev: string, cb: () => void) => void; goToAndPlay: (f: number, b: boolean) => void; destroy: () => void };
    type LottieLib = { loadAnimation: (opts: Record<string, unknown>) => LottieAnim };
    let handStarted = false;
    function ensureHand() {
      if (handStarted) return; handStarted = true;
      const outer: HTMLDivElement | null = floatPreview.querySelector('[data-id="floatHand"]');
      const inner: HTMLDivElement | null = floatPreview.querySelector('[data-id="floatHandInner"]');
      if (!outer || !inner) return;
      const outerEl: HTMLDivElement = outer;
      const innerEl: HTMLDivElement = inner;
      const ONE_CYCLE_TIME = 3, FADE_MS = 200, WAIT_MS = 2600, GAP_MS = 100;
      let anim: LottieAnim | null = null;
      let w = 0;
      function loadScript(src: string) {
        return new Promise<void>((resolve, reject) => {
          const s = document.createElement('script');
          s.src = src; s.async = true;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('lottie load fail'));
          document.head.appendChild(s);
        });
      }
      function mount(data: unknown) {
        if (anim) return;
        const lottie = (window as unknown as { lottie?: LottieLib }).lottie;
        if (!lottie) return;
        anim = lottie.loadAnimation({ container: innerEl, renderer: 'svg', loop: false, autoplay: true, animationData: data });
        anim.addEventListener('complete', () => {
          w++;
          if (w < ONE_CYCLE_TIME) {
            setTimeout(() => { if (anim) anim.goToAndPlay(0, true); }, GAP_MS);
          } else {
            w = 0;
            outerEl.style.opacity = '0';
            setTimeout(() => { if (anim) { anim.destroy(); anim = null; } }, FADE_MS);
            setTimeout(() => { mount(data); outerEl.style.opacity = '1'; }, WAIT_MS);
          }
        });
      }
      loadScript('/lottie_svg.min.js')
        .then(() => fetch('/tiktok-hand.json'))
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const lottie = (window as unknown as { lottie?: LottieLib }).lottie;
          if (!data || !lottie) return;
          outerEl.style.opacity = '1';
          mount(data);
        })
        .catch(() => {});
    }
    floatToggle.addEventListener('click', () => {
      const visible = !isFloatPreviewOn();
      setFloatPreviewOn(visible);
      floatPreview.classList.toggle(styles.visible, visible);
      if (visible && floatVersionSel.value !== 'old') ensureHand();
      saveState();
    });
    floatVersionSel.addEventListener('change', () => {
      floatPreview.setAttribute('data-fv', floatVersionSel.value === 'old' ? 'old' : 'new');
      if (isFloatPreviewOn() && floatVersionSel.value !== 'old') ensureHand();
      saveState();
    });
    if (isFloatPreviewOn() && floatVersionSel.value !== 'old') ensureHand();
    // ===== OGPカード表示モード (大きい画像 / 小さい画像) =====
    // gofile.pl の /io/<id> と同じ UA 分岐 302 方式: cardUrl が設定されてる場合、
    // SNSクローラだけその URL へ 302 し、カードはそのネイティブ OGP (本物のドメイン
    // 表示込み) で描画される。TikTok(/@tiktok)は twitter:card を返すので使える
    // (実測確認済み)。Instagram は全URLでクローラをブロックして twitter:card を
    // 返さないため(実測確認済み)、cardUrl は空のままにし、post-link.net 自前の
    // og:site_name="Instagram" 演出にフォールバックする。
    // YouTubeは要注意: "/@ハンドル" URL(例: /@YouTube)はページ自体が
    // og:url に正規のチャンネルID URL(/channel/UC...)を宣言しており、
    // リクエストURLと一致しない。クローラ側がog:urlとリクエストURLの不一致を
    // スプーフィング対策として弾くらしく、ハンドルURLを使うとXでカードが
    // 全く出ず青いリンクのままになる(実機で再現・原因特定済み)。
    // チャンネルID URL(/channel/UC...)自身はog:urlが自己一致するため、
    // 必ずこちらを使うこと。
    const OGP_PRESETS: Record<string, { file: string; mime: string; domain: string; title: string; cardUrl: string }> = {
      instagram: { file: '/ogp-presets/instagram.webp', mime: 'image/webp', domain: 'Instagram', title: 'Instagram', cardUrl: '' },
      tiktok:    { file: '/ogp-presets/tiktok.webp',    mime: 'image/webp', domain: 'TikTok',    title: 'TikTok',    cardUrl: 'https://www.tiktok.com/@tiktok' },
      youtube:   { file: '/ogp-presets/youtube.webp',   mime: 'image/webp', domain: 'YouTube',   title: 'YouTube',   cardUrl: 'https://www.youtube.com/channel/UCBR8-60-B28hp2BmDPdntcQ' },
    };
    // OGPをコピー(別サイトの OGP を SNS クローラだけに 302 で見せる)に URL を
     // 入れると、このサイト自身の OGP カード表示・タイトル・画像・ブランド名は
     // クローラから見えなくなる(クローラは常に別サイト側の OGP を使う)。
     // 入力したのに下の設定欄が残っていると「両方効くのでは?」と誤解を招くため、
     // URL が入っている間は下の OGP 設定フォームを丸ごと隠し、どこから OGP を
     // 取ってくるかを 1 行で明示する。
    function hostLabelOf(raw: string): string {
      try {
        return new URL(raw).host;
      } catch {
        return raw;
      }
    }
    function isOgpCopyActive(): boolean {
      return !ogpCardUrlField.hidden && !!ogpCardUrlInput.value.trim();
    }
    function syncOgpCardTypeUi() {
      const isSmall = ogpCardTypeInput.value === 'small';
      const copying = isOgpCopyActive();
      ogpCardDomainField.hidden = copying || !isSmall;
      ogpCardPresetField.hidden = copying || !isSmall;
      ogpImageField.hidden = copying;
      ogpCardTypeField.hidden = copying;
      ogpTitleField.hidden = copying;
      ogpCopiedNotice.hidden = !copying;
      if (copying) {
        ogpCopiedNoticeHost.textContent = hostLabelOf(ogpCardUrlInput.value.trim());
      }
      renderOgpPreview();
    }

    // === Xカードのライブプレビュー =====================================
    // X の実際の表示をなぞる。OGPをコピーに URL が入っていれば、/api/ogp-preview に
    // Twitterbot 名乗りで取得させ、コピー先の og:title / og:image /
    // twitter:card をそのまま描く(公開ページの 302 と同じ結果になる)。
    // 無い場合はこのサイトの編集中の値(画像・タイトル・カード種別・ドメイン)で描く。
    let ogpPreviewImageObjectUrl: string | null = null;
    let ogpPreviewFetchSeq = 0;
    let ogpPreviewFetchTimer: ReturnType<typeof setTimeout> | null = null;
    function previewHost(): string {
      try {
        return new URL(siteUrlOrigin).host;
      } catch {
        return siteUrlOrigin.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      }
    }
    function resolveLocalImageUrl(): string | null {
      if (ogpPreviewImageObjectUrl) {
        URL.revokeObjectURL(ogpPreviewImageObjectUrl);
        ogpPreviewImageObjectUrl = null;
      }
      if (state.ogp?.kind === 'new') {
        ogpPreviewImageObjectUrl = URL.createObjectURL(state.ogp.blob);
        return ogpPreviewImageObjectUrl;
      }
      if (state.ogp?.kind === 'existing' && state.ogp.url) {
        return state.ogp.url;
      }
      return null;
    }
    function escapeHtml(s: string): string {
      return s.replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      }[c] as string));
    }
    function renderXCard(opts: { title: string; image: string | null; cardType: 'large' | 'small'; host: string; emptyImageLabel: string }) {
      if (!ogpPreviewSlot) return;
      const { title, image, cardType, host, emptyImageLabel } = opts;
      const t = (title || '').trim() || '(OGPタイトル未設定)';
      if (cardType === 'small') {
        ogpPreviewSlot.innerHTML =
          `<div class="${styles.xCard}">`
          + `<div class="${styles.xCardSmall}">`
          +   (image
                ? `<div class="${styles.xCardSmallMedia}" style="background-image:url('${escapeHtml(image)}')"></div>`
                : `<div class="${styles.xCardSmallMedia} ${styles.xCardEmptyImage}">${escapeHtml(emptyImageLabel)}</div>`)
          +   `<div class="${styles.xCardSmallBody}">`
          +     `<div class="${styles.xCardSmallTitle}">${escapeHtml(t)}</div>`
          +     `<div class="${styles.xCardSmallDomain}">${escapeHtml(host)}</div>`
          +   `</div>`
          + `</div>`
          + `</div>`;
      } else {
        ogpPreviewSlot.innerHTML =
          `<div class="${styles.xCard} ${styles.xCardLarge}">`
          +   (image
                ? `<div class="${styles.xCardLargeMedia}" style="background-image:url('${escapeHtml(image)}')">`
                    + `<div class="${styles.xCardLargeTitle}">${escapeHtml(t)}</div>`
                  + `</div>`
                : `<div class="${styles.xCardLargeMedia} ${styles.xCardEmptyImage}">${escapeHtml(emptyImageLabel)}</div>`)
          +   `<div class="${styles.xCardLargeFooter}">場所: ${escapeHtml(host)}</div>`
          + `</div>`;
      }
    }
    function renderPreviewPending(hostHint: string) {
      if (!ogpPreviewSlot) return;
      ogpPreviewSlot.innerHTML =
        `<div class="${styles.ogpPreviewCopyNotice}"><b>${escapeHtml(hostHint)}</b> のOGPを取得しています…</div>`;
    }
    function renderPreviewError(hostHint: string, message: string) {
      if (!ogpPreviewSlot) return;
      ogpPreviewSlot.innerHTML =
        `<div class="${styles.ogpPreviewCopyNotice}"><b>${escapeHtml(hostHint)}</b> のOGPを取得できませんでした(${escapeHtml(message)})。Instagram のようにクローラを弾くサイトはプレビュー・実際のカードどちらも出ません。</div>`;
    }
    function scheduleRemoteOgpPreview(rawUrl: string) {
      if (ogpPreviewFetchTimer) clearTimeout(ogpPreviewFetchTimer);
      const host = hostLabelOf(rawUrl);
      renderPreviewPending(host);
      const seq = ++ogpPreviewFetchSeq;
      ogpPreviewFetchTimer = setTimeout(async () => {
        try {
          const res = await fetch(`/api/ogp-preview?url=${encodeURIComponent(rawUrl)}`, { cache: 'no-store' });
          const data = await res.json().catch(() => null) as
            | { ok: true; title: string; image: string | null; cardType: 'large' | 'small'; host: string }
            | { ok: false; error?: string; host?: string }
            | null;
          if (seq !== ogpPreviewFetchSeq) return;
          if (!data || data.ok !== true) {
            renderPreviewError(data?.host || host, data?.error || 'unknown error');
            return;
          }
          renderXCard({
            title: data.title,
            image: data.image,
            cardType: data.cardType,
            host: data.host,
            emptyImageLabel: 'コピー先にOGP画像がありません',
          });
        } catch (err) {
          if (seq !== ogpPreviewFetchSeq) return;
          renderPreviewError(host, err instanceof Error ? err.message : String(err));
        }
      }, 400);
    }
    function renderOgpPreview() {
      if (!ogpPreviewSlot) return;
      if (isOgpCopyActive()) {
        scheduleRemoteOgpPreview(ogpCardUrlInput.value.trim());
        return;
      }
      // コピー中でなければ remote fetch をキャンセル
      if (ogpPreviewFetchTimer) { clearTimeout(ogpPreviewFetchTimer); ogpPreviewFetchTimer = null; }
      ogpPreviewFetchSeq++;
      renderXCard({
        title: ogpTitleInput.value,
        image: resolveLocalImageUrl(),
        cardType: ogpCardTypeInput.value === 'small' ? 'small' : 'large',
        host: previewHost(),
        emptyImageLabel: 'このサイトにはOGP画像が設定されていません',
      });
    }
    ogpCardTypeInput.addEventListener('change', () => {
      syncOgpCardTypeUi();
      saveState();
    });
    ogpCardDomainInput.addEventListener('input', () => { saveState(); renderOgpPreview(); });
    ogpTitleInput.addEventListener('input', () => { saveState(); renderOgpPreview(); });
    // OGPをコピー 欄は link-card / file(Gofile再現)モード専用。
    function syncOgpCardUrlUi() {
      ogpCardUrlField.hidden = !['link-card', 'file'].includes(templateMode.value);
      syncOgpCardTypeUi();
    }
    ogpCardUrlInput.addEventListener('input', () => { syncOgpCardTypeUi(); saveState(); });
    // ===== 小さいカードのテンプレート (Instagram / TikTok / YouTube) =====
    async function applyOgpPreset(key: string) {
      const p = OGP_PRESETS[key];
      if (!p) return;
      const res = await fetch(p.file);
      if (!res.ok) return;
      const blob = new Blob([await res.arrayBuffer()], { type: p.mime });
      state.ogp = { kind: 'new', blob };
      await putDraftImage(scopeKey, 'ogp', blob);
      const span = ogpLabel.querySelector('span');
      if (span) span.textContent = `テンプレート: ${key.charAt(0).toUpperCase() + key.slice(1)}`;
      ogpLabel.classList.add(styles.selected);
      ogpCardDomainInput.value = p.domain;
      ogpCardUrlInput.value = p.cardUrl;
      ogpTitleInput.value = p.title;
      syncOgpCardTypeUi();
      await runOgpCheck();
      saveState();
      check();
    }
    ogpCardPresetField.querySelectorAll('[data-ogp-preset]').forEach((btn) => {
      btn.addEventListener('click', () => { applyOgpPreset((btn as HTMLElement).dataset.ogpPreset || ''); });
    });
    floatLater.addEventListener('click', (event) => {
      event.stopPropagation();
      setFloatPreviewOn(false);
      floatPreview.classList.remove(styles.visible);
      saveState();
    });
    previewIconArea.addEventListener('click', (e) => {
      e.stopPropagation();
      iconInput.click();
    });

    // ===== TikTok反応数の一括編集 =====
    const countElements = { likes: likeCountEl, comments: commentCountEl, saves: saveCountEl, shares: shareCountEl };
    const manualInputs = { likes: manualLikeCount, comments: manualCommentCount, saves: manualSaveCount, shares: manualShareCount };

    function syncManualEngagementInputs() {
      manualLikeCount.value = String(parseTikTokCount(likeCountEl.textContent));
      manualCommentCount.value = String(parseTikTokCount(commentCountEl.textContent));
      manualSaveCount.value = String(parseTikTokCount(saveCountEl.textContent));
      manualShareCount.value = String(parseTikTokCount(shareCountEl.textContent));
    }

    function setEngagementCounts(counts: { likes: number; comments: number; saves: number; shares: number }) {
      (Object.keys(countElements) as Array<keyof typeof countElements>).forEach((key) => {
        countElements[key].textContent = formatTikTokCount(counts[key]);
      });
      engagementValue.textContent = `${counts.likes.toLocaleString('ja-JP')} いいね`;
      syncManualEngagementInputs();
      saveState();
    }

    function openEngagementEditor() {
      const likes = Math.min(1_000_000, parseTikTokCount(likeCountEl.textContent));
      engagementSlider.value = String(likeCountToSlider(likes));
      engagementValue.textContent = `${likes.toLocaleString('ja-JP')} いいね`;
      syncManualEngagementInputs();
      engagementEditor.hidden = false;
      engagementEditor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    root.querySelectorAll<HTMLElement>('[data-id="engagementTrigger"]').forEach((trigger) => {
      trigger.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openEngagementEditor();
      });
      trigger.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openEngagementEditor();
        }
      });
    });
    $('engagementClose').addEventListener('click', () => { engagementEditor.hidden = true; });

    function setEngagementInputMode(mode: 'auto' | 'manual') {
      const auto = mode === 'auto';
      engagementAuto.classList.toggle(styles.engagementTabActive, auto);
      engagementManual.classList.toggle(styles.engagementTabActive, !auto);
      engagementAutoPanel.hidden = !auto;
      engagementManualPanel.hidden = auto;
      if (!auto) syncManualEngagementInputs();
    }
    engagementAuto.addEventListener('click', () => setEngagementInputMode('auto'));
    engagementManual.addEventListener('click', () => setEngagementInputMode('manual'));
    engagementSlider.addEventListener('input', () => {
      setEngagementCounts(createTikTokEngagementCounts(sliderToLikeCount(Number(engagementSlider.value))));
    });
    (Object.keys(manualInputs) as Array<keyof typeof manualInputs>).forEach((key) => {
      manualInputs[key].addEventListener('input', () => {
        const value = Math.max(0, Math.round(Number(manualInputs[key].value) || 0));
        countElements[key].textContent = formatTikTokCount(value);
        if (key === 'likes') {
          engagementSlider.value = String(likeCountToSlider(Math.min(value, 1_000_000)));
          engagementValue.textContent = `${value.toLocaleString('ja-JP')} いいね`;
        }
        saveState();
      });
    });

    // ===== X反応数の一括編集 =====
    const xCountElements = { likes: likeCountEl, comments: commentCountEl, reposts: shareCountEl };
    const xManualInputs = { likes: xManualLikeCount, comments: xManualCommentCount, reposts: xManualRepostCount };

    function syncXManualEngagementInputs() {
      xManualLikeCount.value = String(parseTikTokCount(likeCountEl.textContent));
      xManualCommentCount.value = String(parseTikTokCount(commentCountEl.textContent));
      xManualRepostCount.value = String(parseTikTokCount(shareCountEl.textContent));
    }

    function setXEngagementCounts(counts: { likes: number; comments: number; reposts: number }) {
      (Object.keys(xCountElements) as Array<keyof typeof xCountElements>).forEach((key) => {
        xCountElements[key].textContent = formatTikTokCount(counts[key]);
      });
      xEngagementValue.textContent = `${counts.likes.toLocaleString('ja-JP')} いいね`;
      syncXManualEngagementInputs();
      saveState();
      syncAlternatePreview();
    }

    function openXEngagementEditor() {
      const likes = Math.min(1_000_000, parseTikTokCount(likeCountEl.textContent));
      xEngagementSlider.value = String(likeCountToSlider(likes));
      xEngagementValue.textContent = `${likes.toLocaleString('ja-JP')} いいね`;
      syncXManualEngagementInputs();
      xEngagementEditor.hidden = false;
      xEngagementEditor.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    $('xEngagementClose').addEventListener('click', () => { xEngagementEditor.hidden = true; });
    function setXEngagementInputMode(mode: 'auto' | 'manual') {
      const auto = mode === 'auto';
      xEngagementAuto.classList.toggle(styles.engagementTabActive, auto);
      xEngagementManual.classList.toggle(styles.engagementTabActive, !auto);
      xEngagementAutoPanel.hidden = !auto;
      xEngagementManualPanel.hidden = auto;
      if (!auto) syncXManualEngagementInputs();
    }
    xEngagementAuto.addEventListener('click', () => setXEngagementInputMode('auto'));
    xEngagementManual.addEventListener('click', () => setXEngagementInputMode('manual'));
    xEngagementSlider.addEventListener('input', () => {
      setXEngagementCounts(createXEngagementCounts(sliderToLikeCount(Number(xEngagementSlider.value))));
    });
    (Object.keys(xManualInputs) as Array<keyof typeof xManualInputs>).forEach((key) => {
      xManualInputs[key].addEventListener('input', () => {
        const value = Math.max(0, Math.round(Number(xManualInputs[key].value) || 0));
        xCountElements[key].textContent = formatTikTokCount(value);
        if (key === 'likes') {
          xEngagementSlider.value = String(likeCountToSlider(Math.min(value, 1_000_000)));
          xEngagementValue.textContent = `${value.toLocaleString('ja-JP')} いいね`;
        }
        saveState();
        syncAlternatePreview();
      });
    });

    // ===== テキストのタップ編集(contenteditable) =====
    (['username', 'musicName'] as const).forEach((id) => {
      const el = $(id);
      el.addEventListener('focus', () => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          el.blur();
        }
      });
      el.addEventListener('blur', () => {
        if (!el.textContent?.trim()) {
          el.textContent = id === 'username' ? 'username' : id === 'musicName' ? 'オリジナル楽曲' : '0';
        }
        saveState();
        syncAlternatePreview();
      });
    });

    // ===== 動画説明(ハッシュタグ強調 + 続きを見る) =====
    let descText = '';
    function escDesc(s: string) {
      return s.replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string
      );
    }
    function renderDescCut(n: number | null) {
      const t = n === null ? descText : descText.slice(0, n);
      descDisplay.innerHTML = escDesc(t).replace(
        /(^|\s)(#[^\s#]+)/g,
        (m, pre, tag) => pre + '<span class="' + styles.tag + '">' + tag + '</span>'
      );
    }
    function renderDesc() {
      moreInline.style.display = 'none';
      if (!descText.trim()) {
        descDisplay.textContent = 'タップして動画の説明・ハッシュタグを入力';
        return;
      }
      renderDescCut(null);
      requestAnimationFrame(() => {
        if (descWrap.scrollHeight <= descWrap.clientHeight + 1) return;
        moreInline.style.display = 'inline';
        let lo = 0;
        let hi = descText.length;
        while (lo < hi) {
          const mid = Math.ceil((lo + hi) / 2);
          renderDescCut(mid);
          if (descWrap.scrollHeight <= descWrap.clientHeight + 1) lo = mid;
          else hi = mid - 1;
        }
        renderDescCut(lo);
      });
    }
    descWrap.addEventListener('click', () => {
      descEdit.value = descText;
      descWrap.style.display = 'none';
      descEdit.style.display = 'block';
      descEdit.focus();
    });
    descEdit.addEventListener('blur', () => {
      descText = descEdit.value;
      descEdit.style.display = 'none';
      descWrap.style.display = 'block';
      renderDesc();
      renderModeFields();
      syncAlternatePreview();
      check();
      saveState();
    });

    // ===== ページインジケーター(見た目のみ) =====
    function renderPageIndicatorPreview() {
      if (!piToggle.checked) {
        pageIndicator.style.display = 'none';
        pageIndicator.innerHTML = '';
        return;
      }
      let n = parseInt(piCount.value, 10);
      if (!Number.isFinite(n) || n < 1) n = 1;
      if (n > 6) n = 6;
      piCount.value = String(n);
      let dots = '';
      for (let i = 0; i < n; i++) dots += '<span class="' + styles.piDot + (i === 0 ? ' ' + styles.active : '') + '"></span>';
      pageIndicator.innerHTML = dots;
      pageIndicator.style.display = 'flex';
    }
    piToggle.addEventListener('change', () => {
      renderPageIndicatorPreview();
      saveState();
    });
    piCount.addEventListener('input', () => {
      renderPageIndicatorPreview();
      saveState();
    });

    // ===== 必須項目チェック =====
    /* リンクカードは白い遷移ページだけを表示するため背景画像を使わない。
       OGP画像はSNS上のリンクカード表示に使うので、どのモードでも必須。 */
    type RequiredField = { test: () => boolean; label: string; el: () => HTMLElement; when?: () => boolean };
    // 「ファイル共有風」モードは本文をgofileのライブ複製で描画し、SNSカードは
    // ogpCardUrl側(安全なトップページ等)から取る。背景画像・OGP画像・OGPタイトルは
    // このモードの入力項目ではない(タイトルはgofileのフォルダ名を使う)ので必須から外す。
    const ALL_FIELDS: RequiredField[] = [
      { test: () => !!state.bg, label: '背景画像', el: () => bgArea, when: () => templateMode.value !== 'link-card' && templateMode.value !== 'file' },
      { test: () => !!state.ogp, label: 'OGP画像', el: () => ogpLabel, when: () => templateMode.value !== 'file' },
      { test: () => !!slugInput.value.trim(), label: '公開URL(slug)', el: () => slugInput },
      { test: () => !!(tiktokUrlInput.value.trim() || defaultRedirect), label: 'TikTok Liteの招待リンク', el: () => tiktokUrlInput },
      { test: () => !!ogpTitleInput.value.trim(), label: 'OGPタイトル', el: () => ogpTitleInput, when: () => templateMode.value !== 'file' },
    ];

    function requiredFields() {
      return ALL_FIELDS.filter((f) => !f.when || f.when());
    }

    function getMissingFields() {
      return requiredFields().filter((f) => !f.test());
    }

    function check() {
      const missing = getMissingFields();
      const required = requiredFields();
      deployBtn.disabled = missing.length > 0;
      // 必須から外れた項目に未入力マークが残らないよう、一度すべて外してから付け直す
      ALL_FIELDS.forEach((f) => f.el().classList.remove(styles.missing));
      required.forEach((f) => {
        f.el().classList.toggle(styles.missing, !f.test());
      });
      if (missing.length > 0) {
        missingWarning.textContent = '⚠ 未入力の項目があります: ' + missing.map((f) => f.label).join('、');
        missingWarning.classList.add(styles.visible);
      } else {
        missingWarning.classList.remove(styles.visible);
      }
    }

    ['slug', 'tiktokUrl', 'ogpTitle'].forEach((id) => {
      $(id).addEventListener('input', () => {
        check();
        saveState();
        syncAlternatePreview();
      });
    });

    // ===== 保存(Supabaseへ、RLSでauth.uid()=user_idの行のみ許可) =====
    async function uploadImageSlot(
      slot: ImageSlot,
      path: string,
      label: string,
      contentType: string
    ): Promise<string | null> {
      if (!slot) return null;
      if (slot.kind === 'existing') return slot.url;
      if (slot.blob.size === 0) {
        // iPhone/iPadでiCloud上の写真(端末にダウンロード未完了)を選んだ場合など、
        // ファイルの中身が空のまま渡ってくることがある。生のエラー(No content provided等)を
        // そのまま表示すると原因が分かりづらいため、具体的な対処法を案内する
        throw new Error(
          `${label}の読み込みに失敗しました(データが空です)。画像を選び直してください。iPhone/iPadでiCloud上の写真を選んだ場合は、写真アプリで一度開いて端末にダウンロードしてから選び直すと解決することがあります。`
        );
      }
      const { error } = await supabase.storage.from('site-images').upload(path, slot.blob, {
        upsert: true,
        contentType,
      });
      if (error) throw error;
      return supabase.storage.from('site-images').getPublicUrl(path).data.publicUrl;
    }

    deployBtn.addEventListener('click', async () => {
      const missing = getMissingFields();
      if (missing.length > 0) {
        check();
        return;
      }
      deployBtn.disabled = true;
      setResultUrl(null);
      setSaving(true);
      setStatusMsg({ text: '保存中... しばらくお待ちください' });
      try {
        const slug = slugInput.value.trim().toLowerCase();
        if (!/^[a-z0-9-]+$/.test(slug)) {
          throw new Error('公開URL(slug)は半角英小文字・数字・ハイフンのみ使用できます');
        }

        /* TikTok Liteの招待リンクは、招待成立を優先してTikTok公式フローをそのまま使う。
           短縮招待URLは加工せず保存し、展開済み招待LPもそのまま保持する。
           旧方式のlite_redirectだけは中の公式招待LPへ戻す。最終的な招待認定はTikTok側の参加条件による。 */
        // 欄が空なら「標準リダイレクト先」を使う(グレー表示のプレースホルダと同じ値)
        let destinationUrl = tiktokUrlInput.value.trim() || defaultRedirect;
        setStatusMsg({ text: '招待リンクを確認中...' });
        try {
          const built = await generateDestinationUrl(destinationUrl);
          destinationUrl = built.url;
          // 正攻法で使う最終URLを入力欄にも反映し、何が保存されるのかを見えるようにする
          tiktokUrlInput.value = destinationUrl;
          saveState();
        } catch (e) {
          throw new Error(
            '招待リンクの生成に失敗したため保存を中断しました。' +
              (e instanceof Error ? e.message : String(e)) +
              '\nTikTok Lite の招待リンク、または公式OneLink(https://snssdk473824.onelink.me/... )を入力してください。'
          );
        }
        setStatusMsg({ text: '保存中... しばらくお待ちください' });

        const bakedBg = templateMode.value === 'tiktok' ? await bakeBackground() : null;
        const bgSlot: ImageSlot = bakedBg ? { kind: 'new', blob: bakedBg } : state.bg;

        const [backgroundUrl, avatarUrl, ogpUrl, iconUrl] = await Promise.all([
          uploadImageSlot(bgSlot, `${userId}/${site.id}/background-${Date.now()}.png`, '背景画像', 'image/png'),
          uploadImageSlot(
            state.avatar,
            `${userId}/${site.id}/avatar-${Date.now()}.jpg`,
            'プロフィール画像',
            'image/jpeg'
          ),
          uploadImageSlot(
            state.ogp,
            `${userId}/${site.id}/ogp-${Date.now()}.${extensionForOgpBlob(state.ogp)}`,
            'OGP画像',
            state.ogp?.kind === 'new' ? state.ogp.blob.type || 'image/jpeg' : 'image/jpeg'
          ),
          uploadImageSlot(
            state.icon,
            `${userId}/${site.id}/icon-${Date.now()}.jpg`,
            'アプリアイコン画像',
            'image/jpeg'
          ),
        ]);

        const publishedSettings: TemplateSettings = structuredClone(templateSettings);
        for (const options of Object.values(publishedSettings)) {
          for (const row of options.rows || []) {
            if (!row.draftImageKey) continue;
            const blob = rowBlobs.get(row.draftImageKey) || await getDraftImage(scopeKey, row.draftImageKey);
            if (!blob) throw new Error('サムネイルをもう一度選択してください');
            row.image = await uploadImageSlot({ kind: 'new', blob }, `${userId}/${site.id}/${row.draftImageKey}-${Date.now()}.jpg`, 'サムネイル', blob.type) || undefined;
            delete row.draftImageKey;
          }
        }
        const { error } = await supabase
          .from('sites')
          .update({
            slug,
            title: ogpTitleInput.value.trim(),
            description: descText,
            image_url: avatarUrl,
            content_data: {
              templateMode: templateMode.value || 'tiktok',
              templateSettings: publishedSettings,
              username: usernameEl.textContent?.trim() || slug,
              tiktokUrl: destinationUrl,
              musicName: musicNameEl.textContent?.trim() || 'オリジナル楽曲',
              likeCount: likeCountEl.textContent?.trim() || '0',
              commentCount: commentCountEl.textContent?.trim() || '0',
              saveCount: saveCountEl.textContent?.trim() || '0',
              shareCount: shareCountEl.textContent?.trim() || '0',
              showPageIndicator: piToggle.checked,
              pageIndicatorCount: piCount.value.trim() || '3',
              floatVersion: floatVersionSel.value === 'old' ? 'old' : 'new',
              ogpCardType: ogpCardTypeInput.value === 'small' ? 'small' : 'large',
              ogpCardDomain: ogpCardDomainInput.value.trim() || undefined,
              ogpCardUrl: ogpCardUrlInput.value.trim() || undefined,
              images: {
                background: backgroundUrl ?? undefined,
                ogpImage: ogpUrl ?? undefined,
                appIcon: iconUrl ?? undefined,
              },
            },
          })
          .eq('id', site.id)
          .eq('user_id', userId);

        if (error) {
          if (error.code === '23505') {
            throw new Error('そのURL(slug)はすでに使われています。別の名前にしてください');
          }
          throw error;
        }

        setStatusMsg({ text: '✓ 公開しました', type: 'ok' });
        setResultUrl(`${siteUrlOrigin}/${slug}`);
        try {
          window.localStorage.removeItem(draftKey);
        } catch {
          // noop
        }
        await clearDraftImages(scopeKey, [...IMAGE_NAMES, ...Object.values(templateSettings).flatMap(o => (o.rows || []).flatMap(r => r.draftImageKey ? [r.draftImageKey] : []))]);
      } catch (err) {
        setStatusMsg({ text: 'エラー: ' + (err instanceof Error ? err.message : '保存に失敗しました'), type: 'err' });
      } finally {
        deployBtn.disabled = false;
        setSaving(false);
      }
    });

    // ===== 初期化: 下書き(端末)→既存サイトデータの順に復元 =====
    async function init() {
      let saved: DraftJson | null = null;
      try {
        saved = JSON.parse(window.localStorage.getItem(draftKey) || 'null');
      } catch {
        saved = null;
      }

      const cd = site.content_data ?? {};
      const images = (cd.images as { background?: string; ogpImage?: string; appIcon?: string } | undefined) ?? {};

      slugInput.value = saved?.slug || site.slug || '';
      templateMode.value = saved?.templateMode || (cd.templateMode as string) || 'tiktok';
      syncModeCards();
      templateSettings = saved?.templateSettings ?? cd.templateSettings ?? {};
      for (const options of Object.values(templateSettings)) {
        for (const row of options.rows || []) {
          if (!row.draftImageKey) continue;
          const blob = rowBlobs.get(row.draftImageKey) || await getDraftImage(scopeKey, row.draftImageKey);
          if (blob) { row.image = URL.createObjectURL(blob); rowObjectUrls.push(row.image); }
        }
      }
      tiktokUrlInput.value = saved?.tiktokUrl || (cd.tiktokUrl as string) || defaultRedirect || '';
      ogpTitleInput.value = saved?.ogpTitle || site.title || '';
      usernameEl.textContent = saved?.username || (cd.username as string) || 'username';
      descText = saved?.description ?? site.description ?? '';
      musicNameEl.textContent = saved?.musicName || (cd.musicName as string) || 'オリジナル楽曲';
      likeCountEl.textContent = saved?.likeCount || (cd.likeCount as string) || '0';
      commentCountEl.textContent = saved?.commentCount || (cd.commentCount as string) || '0';
      saveCountEl.textContent = saved?.saveCount || (cd.saveCount as string) || '0';
      shareCountEl.textContent = saved?.shareCount || (cd.shareCount as string) || '0';
      piToggle.checked = saved ? saved.piToggle : Boolean(cd.showPageIndicator);
      piCount.value = saved?.piCount || (cd.pageIndicatorCount as string) || '3';
      setFloatPreviewOn(saved?.floatToggle ?? false);
      floatVersionSel.value = (saved?.floatVersion ?? (cd.floatVersion === 'old' ? 'old' : 'new'));
      floatPreview.classList.toggle(styles.visible, isFloatPreviewOn());
      floatPreview.setAttribute('data-fv', floatVersionSel.value);
      ogpCardTypeInput.value = (saved?.ogpCardType ?? (cd.ogpCardType === 'small' ? 'small' : 'large')) === 'small' ? 'small' : 'large';
      ogpCardDomainInput.value = saved?.ogpCardDomain ?? (typeof cd.ogpCardDomain === 'string' ? cd.ogpCardDomain : '');
      ogpCardUrlInput.value = saved?.ogpCardUrl ?? (typeof cd.ogpCardUrl === 'string' ? cd.ogpCardUrl : '');
      syncOgpCardTypeUi();
      syncOgpCardUrlUi();
      renderDesc();
      renderModeFields();
      syncAlternatePreview();
      renderPageIndicatorPreview();
      if (saved) setRestoredFromDraft(true);

      const [bgBlob, avatarBlob, ogpBlob, iconBlob] = await Promise.all([
        getDraftImage(scopeKey, 'background'),
        getDraftImage(scopeKey, 'avatar'),
        getDraftImage(scopeKey, 'ogp'),
        getDraftImage(scopeKey, 'icon'),
      ]);

      if (bgBlob) {
        loadBackgroundFile(bgBlob, { savedTransform: saved?.bgTransform ?? null, persist: false });
      } else {
        const existingBg = saved?.existingUrls.background || images.background;
        if (existingBg) {
          state.bg = { kind: 'existing', url: existingBg };
          showBgPreview(existingBg);
        }
      }

      if (avatarBlob) {
        state.avatar = { kind: 'new', blob: avatarBlob };
        applyAvatarPreview(URL.createObjectURL(avatarBlob));
      } else {
        const existingAvatar = saved?.existingUrls.avatar || site.image_url;
        if (existingAvatar) {
          state.avatar = { kind: 'existing', url: existingAvatar };
          applyAvatarPreview(existingAvatar);
        }
      }

      if (ogpBlob) {
        state.ogp = { kind: 'new', blob: ogpBlob };
        const span = ogpLabel.querySelector('span');
        if (span) span.textContent = '保存済みの画像(端末)';
        ogpLabel.classList.add(styles.selected);
      } else {
        const existingOgp = saved?.existingUrls.ogp || images.ogpImage;
        if (existingOgp) {
          state.ogp = { kind: 'existing', url: existingOgp };
          const span = ogpLabel.querySelector('span');
          if (span) span.textContent = '設定済みの画像';
          ogpLabel.classList.add(styles.selected);
        }
      }
      runOgpCheck();

      if (iconBlob) {
        state.icon = { kind: 'new', blob: iconBlob };
        const url = URL.createObjectURL(iconBlob);
        applyIconPreview(url);
        const span = iconLabel.querySelector('span');
        if (span) span.textContent = '保存済みの画像(端末)';
        iconLabel.classList.add(styles.selected);
      } else {
        const existingIcon = saved?.existingUrls.icon || images.appIcon;
        if (existingIcon) {
          state.icon = { kind: 'existing', url: existingIcon };
          applyIconPreview(existingIcon);
          const span = iconLabel.querySelector('span');
          if (span) span.textContent = '設定済みの画像';
          iconLabel.classList.add(styles.selected);
        } else {
          applyIconPreview(DEFAULT_TIKTOK_ICON_URL);
          const span = iconLabel.querySelector('span');
          if (span) span.textContent = 'TikTokアイコン（デフォルト）';
        }
      }

      syncAlternatePreview();
      check();
    }
    init();
    return () => { disposed = true; clearTimeout(previewTimer); window.removeEventListener('message', handlePreviewMessage); rowObjectUrls.forEach(url => URL.revokeObjectURL(url)); };
    // このuseEffectはマウント時に一度だけDOMへ直接イベントを配線する(旧docs/index.htmlのvanilla JSを踏襲)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={rootRef} className={styles.root}>
      <section className={styles.modeBar} aria-labelledby="creation-mode-heading">
        <div className={styles.modeHeader}>
          <h2 id="creation-mode-heading" className={styles.modeHeading}>作成モード</h2>
        </div>

        <div className={styles.modePicker}>
        <select data-id="templateMode" defaultValue="tiktok" className={styles.modeNativeSelect} aria-label="作成モードを選択">
          <option value="link-card">リンクカード</option>
          <option value="news">ニュース風</option>
          <option value="instagram">インスタ風</option>
          <option value="instagram-live">インスタライブ風</option>
          <option value="live">ライブ配信風</option>
          <option value="x">X風</option>
          <option value="tiktok">TikTok風</option>
          <option value="youtube">YouTube風</option>
          <option value="file">ファイル共有風</option>
        </select>
        <div className={styles.modeGrid}>
          <div className={`${styles.modeCard} ${styles.modeCardLink}`} data-mode-choice="link-card" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>リンクカード</span>
              <span className={styles.modeCardDescription}>シンプルなリンク誘導ページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 96 96" role="img" className={styles.linkCardLogoSvg}>
                <defs>
                  <linearGradient id="link-card-logo-gradient" x1="14" y1="82" x2="82" y2="14" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#2F91F6"/>
                    <stop offset=".5" stopColor="#50B3F7"/>
                    <stop offset="1" stopColor="#98DEFF"/>
                  </linearGradient>
                </defs>
                <path
                  fill="url(#link-card-logo-gradient)"
                  d="M 52.00 36.48 L 49.60 35.36 L 46.24 34.56 L 42.56 34.56 L 40.80 34.88 L 36.80 36.48 L 34.56 38.08 L 17.28 55.36 L 16.32 56.64 L 14.72 59.68 L 13.92 62.72 L 13.76 66.08 L 14.40 69.60 L 15.36 72.00 L 16.80 74.24 L 20.80 78.40 L 22.24 79.52 L 25.76 81.28 L 28.32 81.92 L 31.68 82.08 L 33.92 81.76 L 36.16 81.12 L 39.20 79.52 L 40.48 78.56 L 44.32 74.72 L 39.04 69.28 L 35.36 72.80 L 33.44 73.92 L 31.52 74.40 L 29.76 74.40 L 28.00 73.92 L 26.08 72.80 L 23.04 69.76 L 22.40 68.80 L 21.44 66.08 L 21.60 63.36 L 23.04 60.48 L 39.68 43.84 L 41.44 42.72 L 43.04 42.24 L 45.92 42.24 L 47.36 42.72 L 49.12 43.84 L 53.76 48.32 L 59.04 42.88 L 54.40 38.24 Z"
                />
                <path
                  fill="url(#link-card-logo-gradient)"
                  d="M 73.12 16.00 L 70.08 14.56 L 67.52 13.92 L 64.16 13.76 L 61.92 14.08 L 59.68 14.72 L 56.64 16.32 L 55.36 17.28 L 51.52 21.12 L 56.80 26.56 L 60.48 23.04 L 62.40 21.92 L 64.16 21.44 L 66.08 21.44 L 67.84 21.92 L 69.92 23.20 L 72.64 25.92 L 73.44 27.04 L 74.40 29.76 L 74.24 32.48 L 72.80 35.36 L 56.16 52.00 L 54.40 53.12 L 52.80 53.60 L 50.08 53.60 L 48.48 53.12 L 46.72 52.00 L 42.08 47.52 L 36.80 52.96 L 42.40 58.40 L 46.24 60.48 L 49.60 61.28 L 53.28 61.28 L 55.04 60.96 L 59.04 59.36 L 61.28 57.76 L 78.56 40.48 L 79.52 39.20 L 81.12 36.16 L 81.92 33.12 L 82.08 29.76 L 81.44 26.24 L 80.48 23.84 L 78.40 20.80 L 75.04 17.44 Z"
                />
              </svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardInstagram}`} data-mode-choice="instagram" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>インスタ風</span>
              <span className={styles.modeCardDescription}>Instagram風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 96 96" role="img">
                <defs><linearGradient id="ig-mode-gradient" x1="12" y1="88" x2="84" y2="8" gradientUnits="userSpaceOnUse"><stop stopColor="#ffd600"/><stop offset=".28" stopColor="#ff7a00"/><stop offset=".52" stopColor="#ff0169"/><stop offset=".77" stopColor="#d300c5"/><stop offset="1" stopColor="#7638fa"/></linearGradient></defs>
                <rect x="16" y="16" width="64" height="64" rx="19" fill="none" stroke="url(#ig-mode-gradient)" strokeWidth="8"/>
                <circle cx="48" cy="48" r="15" fill="none" stroke="url(#ig-mode-gradient)" strokeWidth="8"/>
                <circle cx="69" cy="28" r="5" fill="url(#ig-mode-gradient)"/>
              </svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardInstagram}`} data-mode-choice="instagram-live" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>インスタライブ風</span>
              <span className={styles.modeCardDescription}>Instagramのライブ配信風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 96 96" role="img">
                <defs><linearGradient id="ig-live-mode-gradient" x1="12" y1="88" x2="84" y2="8" gradientUnits="userSpaceOnUse"><stop stopColor="#ffd600"/><stop offset=".28" stopColor="#ff7a00"/><stop offset=".52" stopColor="#ff0169"/><stop offset=".77" stopColor="#d300c5"/><stop offset="1" stopColor="#7638fa"/></linearGradient></defs>
                <rect x="16" y="16" width="64" height="64" rx="19" fill="none" stroke="url(#ig-live-mode-gradient)" strokeWidth="8"/>
                <circle cx="48" cy="48" r="15" fill="none" stroke="url(#ig-live-mode-gradient)" strokeWidth="8"/>
                <circle cx="69" cy="28" r="5" fill="url(#ig-live-mode-gradient)"/>
              </svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardLive}`} data-mode-choice="live" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>ライブ配信風</span>
              <span className={styles.modeCardDescription}>ライブ配信サービス風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 96 96" role="img">
                <circle cx="48" cy="48" r="10" fill="currentColor"/>
                <path d="M31 31a24 24 0 0 0 0 34M65 31a24 24 0 0 1 0 34M19 20a40 40 0 0 0 0 56M77 20a40 40 0 0 1 0 56" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round"/>
              </svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardX}`} data-mode-choice="x" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>X風</span>
              <span className={styles.modeCardDescription}>X（旧Twitter）風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 24 24" role="img"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z"/></svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardYoutube}`} data-mode-choice="youtube" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>YouTube風</span>
              <span className={styles.modeCardDescription}>YouTube風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 96 96" role="img" className={styles.youtubeLogoSvg}>
                <path fill="#FF0033" d="M22.1 25.4C17 26.1 13.8 29.4 12.8 34.7 11.7 40.4 11.5 46.2 11.5 48s.2 7.6 1.3 13.3c1 5.3 4.2 8.6 9.3 9.3C29.7 71.7 40.7 72 48 72s18.3-.3 25.9-1.4c5.1-.7 8.3-4 9.3-9.3 1.1-5.7 1.3-11.5 1.3-13.3s-.2-7.6-1.3-13.3c-1-5.3-4.2-8.6-9.3-9.3C66.3 24.3 55.3 24 48 24s-18.3.3-25.9 1.4Z"/>
                <path fill="#FFFFFF" d="M40.5 36.5 60.5 48 40.5 59.5Z"/>
              </svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardTiktok}`} data-mode-choice="tiktok" data-selected="true">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>TikTok風</span>
              <span className={styles.modeCardDescription}>TikTok風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 512 512" role="img" className={styles.tiktokLogoSvg}>
                <path fill="#FFF" fillRule="evenodd" d="M352 66L285 67L284 354L283 359L281 361L282 362L281 365L278 369L276 375L272 379L271 382L263 390L246 400L235 403L233 402L225 404L217 402L215 403L208 400L207 401L205 399L204 400L190 392L189 390L181 384L179 380L176 378L176 376L174 377L159 364L151 351L146 336L147 335L146 334L146 319L150 303L157 291L168 280L179 273L199 267L200 268L204 267L209 268L210 267L222 270L222 216L206 217L195 220L194 219L191 221L190 220L188 222L185 222L182 224L181 223L179 225L170 228L157 236L155 236L154 238L152 238L151 240L148 241L147 243L133 254L129 260L125 263L119 273L117 274L117 276L111 285L106 298L104 300L105 301L100 313L101 314L97 330L98 331L97 335L97 353L98 357L97 358L99 363L98 365L100 369L101 374L100 375L103 381L102 382L105 387L104 388L106 390L114 409L129 429L134 434L142 439L162 448L186 454L188 453L195 455L199 454L201 455L211 455L212 454L214 455L222 453L223 454L224 453L229 453L233 451L234 452L247 447L253 446L255 444L257 444L271 437L291 422L306 406L318 388L322 380L323 375L325 373L331 353L330 352L333 340L332 338L333 337L333 186L334 185L350 195L380 208L384 208L387 210L395 212L396 211L400 213L401 212L406 214L431 215L431 162L414 157L393 145L376 128L366 121L353 107L342 89L342 87L338 80L335 68L336 66Z"/>
                <path fill="#FF0150" fillRule="evenodd" d="M221 199L222 200L222 215L223 216L223 270L220 271L215 269L207 269L206 268L200 269L199 268L190 270L177 275L168 281L158 291L157 294L154 297L149 309L147 319L147 334L148 335L147 336L150 346L160 364L174 376L175 376L167 359L165 343L169 323L179 306L187 298L197 291L210 286L222 285L223 284L236 285L241 287L242 286L242 218L233 216L223 216L222 215L222 200Z"/>
                <path fill="#FF0150" fillRule="evenodd" d="M450 164L441 164L432 162L432 215L431 216L406 215L396 212L395 213L387 211L384 209L380 209L375 206L372 206L367 203L362 202L334 186L334 337L333 338L334 340L331 352L332 353L326 373L324 375L323 380L319 388L307 406L291 423L271 438L253 447L247 448L234 453L233 452L229 454L224 454L223 455L222 454L214 456L212 455L211 456L201 456L200 455L195 456L194 455L189 455L188 454L186 455L168 451L157 446L152 445L135 435L150 448L175 462L196 469L206 470L207 471L215 471L216 472L243 471L258 468L273 463L291 454L311 439L326 423L335 410L344 392L351 368L352 354L353 353L353 202L354 201L369 211L387 220L404 226L427 231L450 232Z"/>
                <path fill="#FF0150" fillRule="evenodd" d="M284 66L284 138L284 67L285 66L335 66L337 69L338 77L343 89L351 103L359 113L375 127L367 117L359 101L354 83L353 67Z"/>
                <path fill="#01F7EF" fillRule="evenodd" d="M219 199L207 199L205 198L204 199L182 200L160 206L143 214L125 226L112 238L95 260L86 278L79 301L78 314L77 315L77 337L78 338L78 346L80 356L87 377L96 394L107 409L127 428L120 420L107 398L100 379L97 366L97 360L96 359L96 329L97 328L98 317L104 297L111 282L123 264L144 243L163 230L178 223L203 216L221 215L221 200Z"/>
                <path fill="#01F7EF" fillRule="evenodd" d="M382 133L390 141L403 150L421 158L430 160L430 147L429 146L418 146L404 143L390 138Z"/>
                <path fill="#01F7EF" fillRule="evenodd" d="M332 49L265 49L264 50L264 335L260 349L252 363L242 373L233 379L221 384L211 386L192 385L188 383L185 383L180 380L192 392L203 398L219 402L231 402L247 398L261 390L270 381L279 366L283 350L283 66L284 65L334 65L333 50Z"/>
              </svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardFile}`} data-mode-choice="file" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>ファイル共有風</span>
              <span className={styles.modeCardDescription}>ファイル共有サービス風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 96 96" role="img">
                <defs><linearGradient id="folder-mode-gradient" x1="16" y1="20" x2="80" y2="80" gradientUnits="userSpaceOnUse"><stop stopColor="#4cc3ff"/><stop offset="1" stopColor="#1677ff"/></linearGradient></defs>
                <path d="M13 29c0-6 4-10 10-10h18l8 9h24c6 0 10 4 10 10v31c0 6-4 10-10 10H23c-6 0-10-4-10-10V29Z" fill="url(#folder-mode-gradient)"/>
                <path d="M13 38h70v31c0 6-4 10-10 10H23c-6 0-10-4-10-10V38Z" fill="#258cff" opacity=".88"/>
              </svg>
            </span>
          </div>

          <div className={`${styles.modeCard} ${styles.modeCardNews} ${styles.modeCardWide}`} data-mode-choice="news" data-selected="false">
            <span className={styles.modeCardCopy}>
              <span className={styles.modeCardTitle}>ニュース風</span>
              <span className={styles.modeCardDescription}>ニュース記事風のリンクページを作成します。</span>
            </span>
            <span className={styles.modeCardIcon} aria-hidden="true">
              <svg viewBox="0 0 512 512" role="img" className={styles.yahooNewsSvg}>
                <path fill="#FF0134" fillRule="evenodd" d="M346 333L334 360L367 370L378 343Z"/>
                <path fill="#FF0134" fillRule="evenodd" d="M458 194L436 187L433 187L423 183L420 183L410 179L407 179L403 177L402 178L388 222L388 225L384 235L384 238L380 248L380 251L376 261L373 274L369 284L369 287L365 297L365 300L361 310L386 318L439 227L459 195Z"/>
                <path fill="#FF0134" fillRule="evenodd" d="M52 162L52 167L55 168L76 170L77 171L83 171L98 174L118 194L147 228L167 253L187 281L187 333L180 341L173 344L163 346L155 346L154 347L142 347L138 360L139 362L284 362L286 353L286 345L247 343L239 341L239 281L245 273L267 252L300 225L323 208L336 200L363 194L373 193L382 179L251 179L250 181L253 193L292 198L294 200L285 212L271 225L235 254L227 262L225 262L176 198L158 172L159 170L163 169L205 166L207 154L53 154L53 161Z"/>
              </svg>
            </span>
          </div>
        </div>
        </div>
        <p className={styles.modeFooterHint}>プレビューは公開ページと同じレイアウトです。内容は保存・公開ボタンで反映します。</p>
      </section>
      <div className={styles.layout}>
        <div className={styles.previewCol} data-id="previewCol">
          <div className={styles.previewActions}>
            <button type="button" className={styles.backgroundChangeButton} data-id="bgChangeBtn" style={{ display: 'none' }}>
              背景画像を変更
            </button>
          </div>
          <div className={styles.phone} data-id="phone" data-mode="tiktok">
            <div className={styles.bg} data-id="bgArea">
              <div className={styles.bgEmpty} data-id="bgEmpty">
                タップして
                <br />
                背景画像を選択
              </div>
              <img data-id="bgImg" style={{ display: 'none' }} alt="" />
            </div>

            <div className={styles.altPreview}>
              <iframe data-id="altFrame" title="公開ページのプレビュー" className={styles.altFrame} sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer" />
            </div>

            <div className={`${styles.rail} ${styles.tiktokOnly}`}>
              <div className={styles.railAvatar} data-id="avatarArea">
                <div className={styles.avatar} data-id="avatarBox">
                  ＋
                </div>
                <svg className={styles.follow} viewBox="0 0 28 28">
                  <path
                    fill="#FE2C55"
                    d="M14 25C20.6274 25 26 19.6274 26 13C26 6.37258 20.6274 1 14 1C7.37258 1 2 6.37258 2 13C2 19.6274 7.37258 25 14 25Z"
                  />
                  <path
                    fill="#fff"
                    d="M9.5 14C9.22386 14 9 13.7761 9 13.5V12.5C9 12.2239 9.22386 12 9.5 12H18.5C18.7761 12 19 12.2239 19 12.5V13.5C19 13.7761 18.7761 14 18.5 14H9.5Z"
                  />
                  <path
                    fill="#fff"
                    d="M13 8.5C13 8.22386 13.2239 8 13.5 8H14.5C14.7761 8 15 8.22386 15 8.5V17.5C15 17.7761 14.7761 18 14.5 18H13.5C13.2239 18 13 17.7761 13 17.5V8.5Z"
                  />
                </svg>
              </div>
              <div className={styles.railItem} data-id="engagementTrigger" role="button" tabIndex={0} aria-label="反応数をまとめて設定">
                <svg viewBox="0 0 48 48">
                  <path
                    fill="#fff"
                    d="M24 9.44c3.2-4.03 7.61-5.56 12-4.67 2.31.47 5.59 2.28 7.75 5.48 2.26 3.32 3.21 7.99.98 13.85-1.75 4.57-5.5 8.83-9.28 12.2a56.6 56.6 0 0 1-10.52 7.47l-.93.49-.93-.49a56.6 56.6 0 0 1-10.52-7.47c-3.78-3.37-7.53-7.63-9.28-12.2-2.24-5.86-1.28-10.53.98-13.85C6.4 7.05 9.69 5.24 12 4.77c4.39-.9 8.8.64 12 4.67Z"
                  />
                </svg>
                <span data-id="likeCount">
                  3.1k
                </span>
              </div>
              <div className={styles.railItem} data-id="engagementTrigger" role="button" tabIndex={0} aria-label="反応数をまとめて設定">
                <svg viewBox="0 0 48 48">
                  <path
                    fill="#fff"
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M38.5 35.31c4.1-4.11 6.5-8.4 6.5-13.38C45 11.8 35.73 3.6 24.3 3.6S3.6 11.8 3.6 21.93C3.6 32.05 13.17 39 24.6 39v3.36c0 1.06 1.1 1.75 2.04 1.24 2.92-1.58 8.33-4.76 11.85-8.29ZM14.23 19.46a2.95 2.95 0 0 1 2.96 2.93 2.95 2.95 0 0 1-2.96 2.94 2.95 2.95 0 0 1-2.95-2.94 2.95 2.95 0 0 1 2.95-2.93Zm13.02 2.93a2.95 2.95 0 0 0-2.96-2.93 2.95 2.95 0 0 0-2.96 2.93 2.95 2.95 0 0 0 2.96 2.94 2.95 2.95 0 0 0 2.96-2.94Zm7.1-2.93a2.95 2.95 0 0 1 2.95 2.93 2.95 2.95 0 0 1-2.96 2.94 2.95 2.95 0 0 1-2.95-2.94 2.95 2.95 0 0 1 2.95-2.93Z"
                  />
                </svg>
                <span data-id="commentCount">
                  686
                </span>
              </div>
              <div className={styles.railItem} data-id="engagementTrigger" role="button" tabIndex={0} aria-label="反応数をまとめて設定">
                <svg viewBox="0 0 48 48">
                  <path
                    fill="#fff"
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M12 5h24a3 3 0 0 1 3 3v34.2a1.8 1.8 0 0 1-2.9 1.43L24 34.25l-12.1 9.38A1.8 1.8 0 0 1 9 42.2V8a3 3 0 0 1 3-3Zm1 4v28.71l11-8.53 11 8.53V9H13Z"
                  />
                </svg>
                <span data-id="saveCount">2.5k</span>
              </div>
              <div className={styles.railItem} data-id="engagementTrigger" role="button" tabIndex={0} aria-label="反応数をまとめて設定">
                <svg viewBox="0 0 48 48">
                  <path
                    fill="#fff"
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M25.56 4.07a1.98 1.98 0 0 0-2.15-.42 1.95 1.95 0 0 0-1.21 1.8v8.34c-5.4.35-10.04 2.2-13.43 5.68C4.97 23.35 3 29.03 3 36.19c0 .79.48 1.5 1.22 1.8.73.3 1.58.13 2.14-.42 3.34-3.31 7.65-4.56 11.25-4.95 1.8-.2 3.37-.18 4.5-.1h.09v9.03c0 .78.46 1.48 1.18 1.79.72.3 1.56.16 2.13-.37l18.87-17.49a1.94 1.94 0 0 0 .04-2.8L25.56 4.07Z"
                  />
                </svg>
                <span data-id="shareCount">
                  2.8k
                </span>
              </div>
              <div className={styles.disc} data-id="discArea">
                <img data-id="discImg" style={{ display: 'none' }} alt="" />
              </div>
            </div>

            <div className={`${styles.caption} ${styles.tiktokOnly}`}>
              <div className={styles.uname} contentEditable suppressContentEditableWarning data-id="username">
                username
              </div>
              <div className={styles.descWrap} data-id="descWrap">
                <span data-id="descDisplay">タップして動画の説明・ハッシュタグを入力</span>
                <span className={styles.moreInline} data-id="moreInline">
                  もっと見る
                </span>
              </div>
              <textarea
                className={styles.descEdit}
                data-id="descEdit"
                rows={3}
                placeholder="例: 今日の一コマ #日常 #TikTok"
              />
              <div className={styles.music}>
                ♫
                <span contentEditable suppressContentEditableWarning data-id="musicName">
                  オリジナル楽曲
                </span>
              </div>
            </div>

            <div className={`${styles.pageIndicator} ${styles.tiktokOnly}`} data-id="pageIndicator" style={{ display: 'none' }} />

            <div className={`${styles.navbar} ${styles.tiktokOnly}`}>
              <div className={styles.navItem}>
                <svg viewBox="0 0 48 48" fill="#fff">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M24.9505 7.84001C24.3975 7.38666 23.6014 7.38666 23.0485 7.84003L6.94846 21.04C6.45839 21.4418 6.2737 22.1083 6.48706 22.705C6.70041 23.3017 7.26576 23.7 7.89949 23.7H10.2311L11.4232 36.7278C11.5409 38.0149 12.6203 39 13.9128 39H21.5C22.0523 39 22.5 38.5523 22.5 38V28.3153C22.5 27.763 22.9477 27.3153 23.5 27.3153H24.5C25.0523 27.3153 25.5 27.763 25.5 28.3153V38C25.5 38.5523 25.9477 39 26.5 39H34.0874C35.3798 39 36.4592 38.0149 36.577 36.7278L37.7691 23.7H40.1001C40.7338 23.7 41.2992 23.3017 41.5125 22.705C41.7259 22.1082 41.5412 21.4418 41.0511 21.04L24.9505 7.84001Z"
                  />
                </svg>
                <span className={styles.navLabel}>ホーム</span>
              </div>
              <div className={styles.navItem} style={{ opacity: 0.75 }}>
                <svg viewBox="0 0 36 36" fill="#fff">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M18 28.0547C23.553 28.0547 28.0547 23.5531 28.0547 18C28.0547 12.4469 23.553 7.94531 18 7.94531C12.4469 7.94531 7.94531 12.4469 7.94531 18C7.94531 23.5531 12.4469 28.0547 18 28.0547ZM30.375 18C30.375 24.8345 24.8345 30.375 18 30.375C11.1655 30.375 5.625 24.8345 5.625 18C5.625 11.1655 11.1655 5.625 18 5.625C24.8345 5.625 30.375 11.1655 30.375 18Z"
                  />
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M20.3508 20.3864C20.712 20.1679 20.9645 19.8074 21.0462 19.3932L22.427 12.3948C22.5027 12.0113 22.0871 11.7204 21.7527 11.9226L15.6486 15.6137C15.2874 15.8322 15.0349 16.1928 14.9532 16.6069L13.5724 23.6053C13.4967 23.9888 13.9123 24.2797 14.2467 24.0775L20.3508 20.3864ZM16.5684 20.0442L18.9029 18.6325L19.431 15.9559L17.0965 17.3676L16.5684 20.0442Z"
                  />
                </svg>
                <span className={styles.navLabel}>トレンド</span>
              </div>
              <div className={styles.navPlus}>
                <svg viewBox="0 0 75 49" fill="none">
                  <path
                    fill="#FA2D6C"
                    fillRule="evenodd"
                    d="M23.5 23.3c0-4.48 0-6.72.872-8.432a8 8 0 0 1 3.496-3.496C29.58 10.5 31.82 10.5 36.3 10.5h9.9c4.48 0 6.72 0 8.432.872a8 8 0 0 1 3.496 3.496C59 16.58 59 18.82 59 23.3v2.4c0 4.48 0 6.72-.872 8.432a8 8 0 0 1-3.496 3.496c-1.711.872-3.952.872-8.432.872h-9.9c-4.48 0-6.72 0-8.432-.872a8 8 0 0 1-3.496-3.496C23.5 32.42 23.5 30.18 23.5 25.7z"
                    clipRule="evenodd"
                  />
                  <path
                    fill="#20D5EC"
                    fillRule="evenodd"
                    d="M16 23.3c0-4.48 0-6.72.872-8.432a8 8 0 0 1 3.496-3.496C22.08 10.5 24.32 10.5 28.8 10.5h9.9c4.48 0 6.72 0 8.432.872a8 8 0 0 1 3.496 3.496c.872 1.711.872 3.952.872 8.432v2.4c0 4.48 0 6.72-.872 8.432a8 8 0 0 1-3.496 3.496c-1.711.872-3.952.872-8.432.872h-9.9c-4.48 0-6.72 0-8.432-.872a8 8 0 0 1-3.496-3.496C16 32.42 16 30.18 16 25.7z"
                    clipRule="evenodd"
                  />
                  <rect width="36" height="28" x="19.5" y="10.5" fill="#fff" rx="8" />
                  <path
                    fill="#161823"
                    fillRule="evenodd"
                    d="M36.5 18.25a.5.5 0 0 0-.5.5v4.75h-4.75a.5.5 0 0 0-.5.5v1.5a.5.5 0 0 0 .5.5H36v4.75a.5.5 0 0 0 .5.5H38a.5.5 0 0 0 .5-.5V26h4.75a.5.5 0 0 0 .5-.5V24a.5.5 0 0 0-.5-.5H38.5v-4.75a.5.5 0 0 0-.5-.5z"
                    clipRule="evenodd"
                  />
                </svg>
              </div>
              <div className={styles.navItem} style={{ opacity: 0.75 }}>
                <svg viewBox="0 0 32 32" fill="#fff">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M24.0362 21.3333H18.5243L15.9983 24.4208L13.4721 21.3333H7.96047L7.99557 8H24.0009L24.0362 21.3333ZM24.3705 23.3333H19.4721L17.2883 26.0026C16.6215 26.8176 15.3753 26.8176 14.7084 26.0026L12.5243 23.3333H7.62626C6.70407 23.3333 5.95717 22.5845 5.9596 21.6623L5.99646 7.66228C5.99887 6.74352 6.74435 6 7.66312 6H24.3333C25.2521 6 25.9975 6.7435 26 7.66224L26.0371 21.6622C26.0396 22.5844 25.2927 23.3333 24.3705 23.3333ZM12.6647 14C12.2965 14 11.998 14.2985 11.998 14.6667V15.3333C11.998 15.7015 12.2965 16 12.6647 16H19.3313C19.6995 16 19.998 15.7015 19.998 15.3333V14.6667C19.998 14.2985 19.6995 14 19.3313 14H12.6647Z"
                  />
                </svg>
                <span className={styles.navLabel}>メッセージ</span>
              </div>
              <div className={styles.navItem} style={{ opacity: 0.75 }}>
                <svg viewBox="0 0 48 48" fill="#fff">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M24.0001 11.5C20.9625 11.5 18.5001 13.9624 18.5001 17C18.5001 20.0376 20.9625 22.5 24.0001 22.5C27.0377 22.5 29.5001 20.0376 29.5001 17C29.5001 13.9624 27.0377 11.5 24.0001 11.5ZM15.5001 17C15.5001 12.3056 19.3057 8.5 24.0001 8.5C28.6945 8.5 32.5001 12.3056 32.5001 17C32.5001 21.6944 28.6945 25.5 24.0001 25.5C19.3057 25.5 15.5001 21.6944 15.5001 17ZM24.0001 30.5C19.1458 30.5 15.0586 33.7954 13.8578 38.2712C13.7147 38.8046 13.2038 39.1741 12.6591 39.0827L11.6729 38.9173C11.1282 38.8259 10.7571 38.3085 10.8888 37.7722C12.3362 31.8748 17.6559 27.5 24.0001 27.5C30.3443 27.5 35.664 31.8748 37.1114 37.7722C37.2431 38.3085 36.872 38.8259 36.3273 38.9173L35.3411 39.0827C34.7964 39.1741 34.2855 38.8046 34.1424 38.2712C32.9416 33.7954 28.8544 30.5 24.0001 30.5Z"
                  />
                </svg>
                <span className={styles.navLabel}>プロフィール</span>
              </div>
            </div>

            <div className={`${styles.pOv} ${styles.tiktokOnly}`} data-id="floatPreview" data-fv="new">
              {/* 新バージョン: 本家 TikTok fyp-popup-solo-action 相当 */}
              <div className={styles.pFvNew}>
                <button type="button" className={styles.pBl} data-id="floatLater" aria-label="閉じる">
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5 L12.5 12.5 M12.5 3.5 L3.5 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none"/></svg>
                </button>
                <div className={styles.pMc}>
                  <div className={styles.pMh}>
                    <div className={styles.pMi} data-id="previewIconArea">
                      <span data-id="previewIconPlaceholder">＋</span>
                      <img data-id="previewIconImg" style={{ display: 'none' }} alt="" />
                      <div className={styles.pMiBadge}>変更</div>
                    </div>
                    <span className={styles.pMl}>TikTok</span>
                  </div>
                  <p className={styles.pMt}>アプリで全機能をお楽しみください</p>
                  <p className={styles.pMd}>アプリでさらに多くの動画と優れた機能をお楽しみください</p>
                  <div className={styles.pMa}>
                    <div className={styles.pBo}><span>TikTokを開く</span></div>
                    <div className={styles.pTg} data-id="floatHand" aria-hidden="true">
                      <div className={styles.pTgInner} data-id="floatHandInner"></div>
                    </div>
                  </div>
                </div>
              </div>
              {/* 旧バージョン: PR #116 以前のデザイン */}
              <div className={styles.pFvOld}>
                <div className={styles.pMcOld}>
                  <div className={styles.pMbOld}>
                    <div className={styles.pMiOld} data-id="previewIconAreaOld">
                      <span data-id="previewIconPlaceholderOld">＋</span>
                      <img data-id="previewIconImgOld" style={{ display: 'none' }} alt="" />
                    </div>
                    <p className={styles.pMtOld}>アプリで全機能をお試しください</p>
                    <p className={styles.pMdOld}>アプリでさらに多くの動画と優れた機能をお楽しみください</p>
                  </div>
                  <div className={styles.pMaOld}>
                    <div className={styles.pBoOld}>TikTokを開く</div>
                    <div className={styles.pBlOld}>後で</div>
                    <div className={styles.pTgOld} aria-hidden="true">
                      <span className={styles.pTgRippleOld}></span>
                      <img className={styles.pTgHandOld} src="/hand-tap.png" alt="" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className={styles.engagementEditor} data-id="engagementEditor" hidden>
            <div className={styles.engagementHeader}>
              <div>
                <strong>反応数をまとめて設定</strong>
                <span>プレビューを隠さず、この下で調整できます</span>
              </div>
              <button type="button" data-id="engagementClose" aria-label="閉じる">×</button>
            </div>
            <div className={styles.engagementTabs}>
              <button type="button" className={styles.engagementTabActive} data-id="engagementAuto">伸び率バー</button>
              <button type="button" data-id="engagementManual">手動入力</button>
            </div>
            <div className={styles.engagementAutoPanel} data-id="engagementAutoPanel">
              <div className={styles.engagementValueRow}>
                <span>伸び率</span>
                <output data-id="engagementValue">0 いいね</output>
              </div>
              <input
                className={styles.engagementSlider}
                data-id="engagementSlider"
                type="range"
                min="0"
                max="1000"
                step="1"
                defaultValue="0"
                aria-label="伸び率"
              />
              <div className={styles.engagementScale}>
                <span>0</span><span>細かく調整</span><span>100万</span>
              </div>
              <p>いいね数を基準に、コメント8〜12%・保存80〜120%・シェア5〜7%の範囲で自動生成します。</p>
            </div>
            <div className={styles.engagementManualGrid} data-id="engagementManualPanel" hidden>
              <label><span>いいね</span><input type="number" min="0" step="1" inputMode="numeric" data-id="manualLikeCount" /></label>
              <label><span>コメント</span><input type="number" min="0" step="1" inputMode="numeric" data-id="manualCommentCount" /></label>
              <label><span>保存</span><input type="number" min="0" step="1" inputMode="numeric" data-id="manualSaveCount" /></label>
              <label><span>シェア</span><input type="number" min="0" step="1" inputMode="numeric" data-id="manualShareCount" /></label>
            </div>
          </div>

          <div className={styles.xEngagementEditor} data-id="xEngagementEditor" hidden>
            <div className={styles.engagementHeader}>
              <div>
                <strong>Xの反応数をまとめて設定</strong>
                <span>プレビュー内の反応数をタップして開けます</span>
              </div>
              <button type="button" data-id="xEngagementClose" aria-label="閉じる">×</button>
            </div>
            <div className={styles.engagementTabs}>
              <button type="button" className={styles.engagementTabActive} data-id="xEngagementAuto">伸び率バー</button>
              <button type="button" data-id="xEngagementManual">手動入力</button>
            </div>
            <div className={styles.engagementAutoPanel} data-id="xEngagementAutoPanel">
              <div className={styles.engagementValueRow}>
                <span>伸び率</span>
                <output data-id="xEngagementValue">0 いいね</output>
              </div>
              <input
                className={styles.engagementSlider}
                data-id="xEngagementSlider"
                type="range"
                min="0"
                max="1000"
                step="1"
                defaultValue="0"
                aria-label="Xの伸び率"
              />
              <div className={styles.engagementScale}>
                <span>0</span><span>細かく調整</span><span>100万</span>
              </div>
              <p>いいね数を基準に、コメント6.5〜8.5%・リポスト15〜25%の範囲で自動生成します。</p>
            </div>
            <div className={styles.engagementManualGrid} data-id="xEngagementManualPanel" hidden>
              <label><span>いいね</span><input type="number" min="0" step="1" inputMode="numeric" data-id="xManualLikeCount" /></label>
              <label><span>コメント</span><input type="number" min="0" step="1" inputMode="numeric" data-id="xManualCommentCount" /></label>
              <label><span>リポスト</span><input type="number" min="0" step="1" inputMode="numeric" data-id="xManualRepostCount" /></label>
            </div>
          </div>

          <div className={styles.zoomRow} data-id="zoomRow">
            <span>ズーム</span>
            <input type="range" data-id="zoomSlider" min="1" max="4" step="0.01" defaultValue="1" />
          </div>
          {/* 編集項目 (チェック=保存される) */}
          <div className={styles.piRow}>
            <div className={styles.piLeft}>
              <input type="checkbox" data-id="piToggle" id="piToggle" />
              <label htmlFor="piToggle">ページインジケーター(見た目のみ)</label>
            </div>
            <div className={styles.piLeft}>
              <span>個数</span>
              <input type="text" data-id="piCount" defaultValue="3" inputMode="numeric" />
            </div>
          </div>
          {/* 誘導ダイアログ: 公開ページに常に出る機能。見た目を確認するためのプレビューと、
              どのデザインで公開するかのバージョン選択を1カードにまとめる。
              編集項目 (.piRow) の下に置き、見た目もチェックボックス型を使わないことで
              「編集項目」ではなく「プレビュー + 設定の棚」であることを分かる形にする。 */}
          <div className={styles.floatCard}>
            <div className={styles.floatCardHead}>
              <svg viewBox="0 0 16 16" aria-hidden="true" width="14" height="14">
                <path fill="currentColor" d="M8 3C4.5 3 1.73 5.11.46 7.65a1 1 0 0 0 0 .7C1.73 10.89 4.5 13 8 13s6.27-2.11 7.54-4.65a1 1 0 0 0 0-.7C14.27 5.11 11.5 3 8 3Zm0 8a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm0-5a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/>
              </svg>
              <div className={styles.floatCardHeadText}>
                <strong>誘導ダイアログ</strong>
                <span>「アプリで続きを見る」モーダル。公開ページでは常に出ます。</span>
              </div>
            </div>
            <div className={styles.floatCardBody}>
              <div className={styles.floatRowItem}>
                <div className={styles.floatRowLabel}>
                  <span>デザイン</span>
                  <em>公開ページに反映</em>
                </div>
                <select className={styles.floatVersionSelect} data-id="floatVersion" id="floatVersion" defaultValue="new">
                  <option value="new">新バージョン (本家TikTok準拠)</option>
                  <option value="old">旧バージョン (以前のデザイン)</option>
                </select>
              </div>
              <div className={styles.floatRowItem}>
                <div className={styles.floatRowLabel}>
                  <span>この画面でプレビュー</span>
                  <em>保存には影響しません</em>
                </div>
                <button
                  type="button"
                  data-id="floatToggle"
                  id="floatToggle"
                  className={styles.floatPreviewBtn}
                  aria-pressed="false"
                >
                  <span className={styles.floatPreviewBtnOn}>プレビューを閉じる</span>
                  <span className={styles.floatPreviewBtnOff}>プレビューを開く</span>
                </button>
              </div>
            </div>
          </div>
          <div className={styles.previewHint}>
            文字や画像をタップして直接編集できます。水色の枠は編集箇所の目印です。空欄の入力は任意で、目印は公開ページには表示されません。
          </div>
        </div>

        <div className={styles.panel}>
          {restoredFromDraft && (
            <div className={styles.info}>この端末に保存されていた未保存の編集内容を復元しました。</div>
          )}

          <fieldset className={styles.card} data-id="modeFields" hidden />
          <div className={styles.card}>
            <div className={styles.sec}>公開設定</div>
            <div className={styles.field}>
              <label className={styles.fl}>公開URL(slug)</label>
              <input type="text" data-id="slug" placeholder="例: my-name" />
              <div className={styles.hint}>
                半角英小文字・数字・ハイフンのみ。<strong>{siteUrlOrigin}/slug</strong> になります
              </div>
            </div>
            <div className={styles.field}>
              <label className={styles.fl}>TikTok Liteの招待リンク(タップ後に開くリンク)</label>
              <input type="url" data-id="tiktokUrl" placeholder="https://lite.tiktok.com/t/..." />
            </div>
          </div>
          <div className={styles.card}>
            <div className={styles.sec}>OGP設定</div>
            <div className={styles.field} data-id="ogpCardUrlField" hidden>
              <div className={styles.youtubeAutoPanel}>
                <strong>OGPをコピー</strong>
                <p>ドメインも判定されるので設定することをオススメします。空欄なら自分でカードの画像、タイトルを設定します。</p>
                <input type="url" data-id="ogpCardUrl" placeholder="例: https://www.tiktok.com/@tiktok" maxLength={800} />
              </div>
            </div>
            <div className={styles.field} data-id="ogpCopiedNotice" hidden>
              <div className={styles.hint} style={{ padding: '10px 12px', border: '1px solid rgba(255,255,255,.12)', borderRadius: 8, background: 'rgba(143,227,192,.06)' }}>
                このサイトにはOGP画像・タイトル・カード表示が設定されていません(<span data-id="ogpCopiedNoticeHost" style={{ color: '#8fe3c0' }} /> のOGPをそのままコピーします)。
              </div>
            </div>
            <div className={styles.field} data-id="ogpCardTypeField">
              <label className={styles.fl}>
                OGPカード表示{' '}
                <span style={{ color: 'rgba(255,255,255,.3)', fontWeight: 400 }}>(SNSでの見え方)</span>
              </label>
              <select data-id="ogpCardType" defaultValue="large">
                <option value="large">大きい画像(summary_large_image)</option>
                <option value="small">小さい画像+ドメイン(summary)</option>
              </select>
            </div>
            <div className={styles.field} data-id="ogpTitleField">
              <label className={styles.fl}>
                OGPタイトル{' '}
                <span style={{ color: 'rgba(255,255,255,.3)', fontWeight: 400 }}>(SNSシェア時のタイトル)</span>{' '}
                <span data-id="ogpTitleCopiedBadge" style={{ color: '#8fe3c0', fontWeight: 600 }} hidden>
                  ✓ 入力済み(サイトからコピー)
                </span>
              </label>
              <input type="text" data-id="ogpTitle" placeholder="例: 俺の動画見て / ickP2b4K・Gofile" />
            </div>
            <div className={styles.field} data-id="ogpCardPresetField" hidden>
              <label className={styles.fl}>
                テンプレート{' '}
                <span style={{ color: 'rgba(255,255,255,.3)', fontWeight: 400 }}>(ワンタップで画像とドメインを入れる)</span>
              </label>
              <div className={styles.ogpPresetRow}>
                <button type="button" className={styles.ogpPresetBtn} data-ogp-preset="instagram">
                  <img src="/ogp-presets/instagram.webp" alt="" />
                  <span>Instagram</span>
                </button>
                <button type="button" className={styles.ogpPresetBtn} data-ogp-preset="tiktok">
                  <img src="/ogp-presets/tiktok.webp" alt="" />
                  <span>TikTok</span>
                </button>
                <button type="button" className={styles.ogpPresetBtn} data-ogp-preset="youtube">
                  <img src="/ogp-presets/youtube.webp" alt="" />
                  <span>YouTube</span>
                </button>
              </div>
            </div>
            <div className={styles.field} data-id="ogpCardDomainField" hidden>
              <label className={styles.fl}>
                ブランド名{' '}
                <span style={{ color: 'rgba(255,255,255,.3)', fontWeight: 400 }}>(カードに表示されるブランド名)</span>
              </label>
              <input type="text" data-id="ogpCardDomain" placeholder="例: Instagram" maxLength={120} />
              <div className={styles.hint}>
                og:site_name としてカードに埋め込まれます。
              </div>
            </div>
            <div className={styles.field} data-id="ogpImageField">
              <label className={styles.fl}>OGP画像</label>
              <label className={styles.fileBtn} data-id="ogpLabel">
                <span>タップして選択</span>
              </label>
              <input type="file" data-id="ogpInput" accept="image/*" />
              <div className={styles.ogpWarning} data-id="ogpWarning">
                <p data-id="ogpWarningText" />
                <button type="button" className={styles.ogpCompressBtn} data-id="ogpCompressBtn" style={{ display: 'none' }}>
                  圧縮する
                </button>
              </div>
            </div>
            <div className={styles.field} data-id="ogpPreviewField">
              <div className={styles.ogpPreviewLabel}>Xでの見え方プレビュー</div>
              <div data-id="ogpPreviewSlot" />
            </div>
            <div className={styles.field} data-id="iconField">
              <label className={styles.fl}>
                アプリアイコン画像{' '}
                <span style={{ color: 'rgba(255,255,255,.3)', fontWeight: 400 }}>(誘導ダイアログ用)</span>
              </label>
              <label className={styles.fileBtn} data-id="iconLabel">
                <span>タップして選択</span>
              </label>
              <input type="file" data-id="iconInput" accept="image/*" />
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.missingWarning} data-id="missingWarning" />
            <button type="button" className={styles.btnDeploy} data-id="deployBtn" disabled>
              {saving ? '保存中...' : '公開する'}
            </button>
            <div className={`${styles.status} ${statusMsg.type ? styles[statusMsg.type] : ''}`}>{statusMsg.text}</div>
            <div className={`${styles.result} ${resultUrl ? styles.visible : ''}`}>
              {resultUrl && (
                <>
                  公開URL:{' '}
                  <a href={resultUrl} target="_blank" rel="noreferrer">
                    {resultUrl}
                  </a>
                </>
              )}
            </div>
          </div>

          <div className={styles.card}>
            <div className={styles.info}>入力内容はこの端末に自動保存され、次回このページを開いたときに復元されます。</div>
          </div>
        </div>
      </div>

      <input type="file" data-id="bgInput" accept="image/*" style={{ display: 'none' }} />
      <input type="file" data-id="avatarInput" accept="image/*" style={{ display: 'none' }} />
    </div>
  );
}
