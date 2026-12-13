// gofile.io API client: ゲストトークン取得 + wt署名付き/contents取得。
// mnaoki20081106-afk/tiktoklite-gofile の src/gofile.js からの移植。
// このサイトでは実ファイルのダウンロードは行わない(タップは全てTikTok側URLへ
// リダイレクトする)ため、streamDownloadは移植していない。

import { generateWT } from './wt-loader.ts';
import type { GofileItem } from './util.ts';

const API_BASE = 'https://api.gofile.io';

export class GofileError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

let guestToken: string | null = null;
let guestTokenPromise: Promise<string> | null = null;

async function getGuestToken(): Promise<string> {
  if (guestToken) return guestToken;
  if (!guestTokenPromise) {
    guestTokenPromise = (async () => {
      const res = await fetch(`${API_BASE}/accounts`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      if (!res.ok) throw new GofileError(`accounts ${res.status}`, `http_${res.status}`);
      const json = await res.json();
      if (json.status !== 'ok') throw new GofileError(`accounts status ${json.status}`, json.status);
      guestToken = json.data.token as string;
      return guestToken;
    })().finally(() => { guestTokenPromise = null; });
  }
  return await guestTokenPromise;
}

export interface GofileContents {
  id: string;
  type: 'file' | 'folder';
  name: string;
  public?: boolean;
  password?: boolean;
  expire?: number;
  tags?: string[] | string;
  createTime?: number;
  childrenCount?: number;
  children?: Record<string, GofileItem>;
  thumbnail?: string;
  size?: number;
  mimetype?: string;
}

export async function getContents(contentId: string, options: { password?: string } = {}): Promise<{ data: GofileContents }> {
  const token = await getGuestToken();
  const wt = await generateWT(token);
  const qs = new URLSearchParams({ page: '1', pageSize: '1000', sortField: 'name', sortDirection: '1' });
  if (options.password) qs.set('password', options.password);
  const res = await fetch(`${API_BASE}/contents/${encodeURIComponent(contentId)}?${qs}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Website-Token': wt,
      'X-BL': 'en-US',
      'User-Agent': 'Mozilla/5.0',
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.status !== 'ok') {
    throw new GofileError(json?.status || `http ${res.status}`, json?.status || `http_${res.status}`);
  }
  return { data: json.data as GofileContents };
}

// 直下の子要素だけをフラットに取り出す(ページの一覧表示に使う範囲と同じ)。
export function listFiles(contents: GofileContents | null | undefined): GofileItem[] {
  if (!contents) return [];
  if (contents.type === 'file') return [contents as unknown as GofileItem];
  const children = contents.children ?? {};
  return Object.values(children);
}

// gofile.io の共有URL/コードのどちらでも受け付ける。
export function extractGofileCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed)) {
    // URLの形をしている場合はgofile.ioの共有URLとしてのみ受け付ける
    // (他サイトのURLを貼られても、別サイトのコードらしき文字列を誤って拾わない)。
    try {
      const url = new URL(trimmed);
      if (/(^|\.)gofile\.io$/i.test(url.hostname)) {
        const m = url.pathname.match(/\/d\/([A-Za-z0-9-]{4,})/);
        if (m) return m[1];
      }
    } catch {
      /* 不正なURL */
    }
    return null;
  }
  const m = trimmed.match(/[A-Za-z0-9-]{4,}/);
  return m ? m[0] : null;
}
