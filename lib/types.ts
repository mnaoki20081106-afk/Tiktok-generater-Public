import type { TemplateSettings } from './template-viewer';

/**
 * Supabaseの `sites` テーブルに対応する型定義。
 * content_data は将来のリンク集・レイアウト設定などを自由に追加できるよう JSONB で保持する。
 *
 * - sites.title       -> OGPタイトル / ページタイトル
 * - sites.description -> 動画説明キャプション(ハッシュタグ含む)
 * - sites.image_url   -> プロフィールアバター画像
 */
export interface SiteContentData {
  /** 公開ページの見た目。未設定の既存データは tiktok として扱う。 */
  templateMode?: 'link-card' | 'news' | 'instagram' | 'instagram-live' | 'live' | 'x' | 'tiktok' | 'youtube' | 'file';
  templateSettings?: TemplateSettings;
  links?: { label: string; url: string }[];
  theme?: string;
  username?: string;
  tiktokUrl?: string;
  musicName?: string;
  likeCount?: string;
  commentCount?: string;
  saveCount?: string;
  shareCount?: string;
  showPageIndicator?: boolean;
  pageIndicatorCount?: string;
  /**
   * X / Twitter のカード表示モード。
   *   'large' (既定) → summary_large_image: 大きな OGP 画像のカード。
   *   'small'        → summary: 左に小さなサムネ+タイトル+ドメインのカード。
   */
  ogpCardType?: 'large' | 'small';
  /**
   * 小さいカード(summary)でタイトル下に表示させるドメイン。
   * 未設定なら twitter:domain を出さず、SNS 側は og:url のホスト名を使う。
   */
  ogpCardDomain?: string;
  /**
   * SNS(X/Facebook/Discord/Line 等) の OGP クローラだけに見せる URL。
   * クローラ判定された時だけ、ここに書いた URL へ 302 する。カードのタイトル/画像/
   * ドメインはその URL のページの OGP が使われる(例: tiktok.com/@tiktok を入れると
   * カードは TikTok 公式の見た目・ドメイン表示になる)。
   * 人間は影響を受けず、常に tiktokUrl (遷移先) へ進む。
   * 注意: 対象URLが twitter:card を返さないと X はカードを描画しない。
   * Instagram は検証済みで全URLがクローラをブロックするため使えない(空のまま)。
   */
  ogpCardUrl?: string;
  images?: {
    background?: string;
    ogpImage?: string;
    appIcon?: string;
  };
  [key: string]: unknown;
}

export interface Site {
  [key: string]: unknown;
  id: string;
  user_id: string;
  slug: string;
  title: string;
  description: string | null;
  image_url: string | null;
  content_data: SiteContentData;
  /** このサイトを作成した端末のdvid Cookie値。サプライズ抽選で作成者本人を除外するために使う */
  creator_device_id: string | null;
  /** このサイトを作成した端末のブラウザフィンガープリント。dvid Cookie削除時の補助判定に使う */
  creator_fingerprint: string | null;
  created_at: string;
}

export type SiteUpdate = Partial<Omit<Site, 'id' | 'user_id' | 'created_at'>>;

/** ログイン中ユーザーが利用した端末の記録(サプライズ抽選で「同一アカウントの端末」を判定するために使う) */
export interface KnownDevice {
  [key: string]: unknown;
  id: string;
  user_id: string;
  device_id: string;
  created_at: string;
}

/** サプライズ抽選のグローバル設定(id=1固定のシングルトン行)。管理者のみが読み書きする */
export interface SurpriseConfig {
  [key: string]: unknown;
  id: number;
  enabled: boolean;
  probability: number;
  /** 管理者が入力した当たりURL。 */
  prize_url: string | null;
  /**
   * prize_url にリンクジェネレーター(展開＋サニタイズ)を適用した結果。
   * 当選者へ実際に渡すのはこちら。保存時に一度だけ
   * 変換して持っておくので、訪問者を待たせずに済む。
   * 未設定(既存行・変換前)の場合は prize_url にフォールバックする。
   */
  prize_url_optimized: string | null;
  updated_at: string;
}

export type SurpriseConfigUpdate = Partial<Omit<SurpriseConfig, 'id'>>;

/** ログイン中ユーザーが利用した端末のブラウザフィンガープリント記録(known_devicesのフィンガープリント版) */
export interface KnownFingerprint {
  [key: string]: unknown;
  id: string;
  user_id: string;
  fingerprint: string;
  created_at: string;
}

/** Service Roleだけが読み書きする、サイト作成時点の本人確認シグナル */
export interface SiteOwnerSignal {
  [key: string]: unknown;
  site_id: string;
  user_id: string;
  device_id: string | null;
  fingerprint: string | null;
  ip_hash: string | null;
  created_at: string;
}

/** ログイン中ユーザーがダッシュボードを利用した回線の、秘密鍵付きIPハッシュ */
export interface KnownIpHash {
  [key: string]: unknown;
  id: string;
  user_id: string;
  ip_hash: string;
  created_at: string;
}

/** 公開ページの閲覧記録(PV/UU分析に使う) */
export interface PageView {
  [key: string]: unknown;
  id: number;
  site_id: string;
  device_id: string;
  viewed_at: string;
}

export interface LinkTap {
  [key: string]: unknown;
  id: number;
  site_id: string;
  device_id: string | null;
  tapped_at: string;
}

/** 取りこぼし調査用の生アクセスログ(service_role 専用) */
export interface PageHit {
  [key: string]: unknown;
  id: number;
  site_id: string;
  hit_at: string;
  kind: string;
  user_agent: string | null;
  had_cookie: boolean;
  has_device_id: boolean;
  bot_match: string | null;
  counted: boolean;
  referer_host: string | null;
}

/** Supabaseクライアントに渡すDBスキーマ型 */
export interface Database {
  public: {
    Tables: {
      sites: {
        Row: Site;
        Insert: Partial<Site> & { user_id: string; slug: string };
        Update: SiteUpdate;
        Relationships: [];
      };
      known_devices: {
        Row: KnownDevice;
        Insert: Partial<KnownDevice> & { user_id: string; device_id: string };
        Update: Partial<KnownDevice>;
        Relationships: [];
      };
      known_fingerprints: {
        Row: KnownFingerprint;
        Insert: Partial<KnownFingerprint> & { user_id: string; fingerprint: string };
        Update: Partial<KnownFingerprint>;
        Relationships: [];
      };
      site_owner_signals: {
        Row: SiteOwnerSignal;
        Insert: Partial<SiteOwnerSignal> & { site_id: string; user_id: string };
        Update: Partial<SiteOwnerSignal>;
        Relationships: [];
      };
      known_ip_hashes: {
        Row: KnownIpHash;
        Insert: Partial<KnownIpHash> & { user_id: string; ip_hash: string };
        Update: Partial<KnownIpHash>;
        Relationships: [];
      };
      surprise_config: {
        Row: SurpriseConfig;
        Insert: Partial<SurpriseConfig> & { id: number };
        Update: SurpriseConfigUpdate;
        Relationships: [];
      };
      page_views: {
        Row: PageView;
        Insert: Partial<PageView> & { site_id: string; device_id: string };
        Update: Partial<PageView>;
        Relationships: [];
      };
      link_taps: {
        Row: LinkTap;
        Insert: Partial<LinkTap> & { site_id: string };
        Update: Partial<LinkTap>;
        Relationships: [];
      };
      page_hits: {
        Row: PageHit;
        Insert: Partial<PageHit> & { site_id: string; kind: string; had_cookie: boolean; has_device_id: boolean; counted: boolean };
        Update: Partial<PageHit>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
