'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { setDefaultRedirectUrl } from './actions';

/**
 * 「標準リダイレクト先」の設定UI。
 * ここに入れたURLが、新規サイト作成時のリダイレクト先URL欄の初期値(グレー表示)、
 * および既存サイトで tiktokUrl が空の時の実行時フォールバックになる。
 *
 * ワンクリック化: チェック時、TikTok 公式の招待リンク(Lite = lite.tiktok.com/t/... /
 * 本家 = www.tiktok.com/d/2/... / 招待LP URL)をサーバー側で LP→launch→OneLink
 * まで圧縮して保存する。X 等からタップ一発でストアまで行けるので中継LPの離脱を減らせる。
 */
export function DefaultRedirectSetting({
  initialValue,
  initialOneClick = false,
}: {
  initialValue: string;
  initialOneClick?: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const [oneClick, setOneClick] = useState(initialOneClick);
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (savedTimer.current) clearTimeout(savedTimer.current);
  }, []);

  const dirty =
    value.trim() !== initialValue.trim() || oneClick !== initialOneClick;

  // ワンクリック化は TikTok の招待短縮(Lite = lite.tiktok.com/t/、本家 = www.tiktok.com/d/2/)
  // または招待LPだけ有効。他URLではチェック自体を無効化。
  const trimmed = value.trim();
  const canOneClick =
    /^https:\/\/lite\.tiktok\.com\/t\//i.test(trimmed) ||
    /^https:\/\/(?:www\.)?tiktok\.com\/d\/2\//i.test(trimmed) ||
    /^https:\/\/www\.tiktok\.com\/ug\/incentive\/share\/pro_scan_code/i.test(trimmed);

  const handleSave = () => {
    setErr(null);
    startTransition(async () => {
      try {
        await setDefaultRedirectUrl(value, oneClick && canOneClick);
        setSaved(true);
        if (savedTimer.current) clearTimeout(savedTimer.current);
        savedTimer.current = setTimeout(() => setSaved(false), 2000);
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      }
    });
  };

  return (
    <div className="default-redirect-setting">
      <label className="default-redirect-label" htmlFor="default-redirect-input">
        標準リダイレクト先
      </label>
      <p className="default-redirect-hint">
        新しいサイトを作るときの、リダイレクト先URLの初期値。毎回入力する手間がなくなります。
      </p>
      <div className="default-redirect-row">
        <input
          id="default-redirect-input"
          type="url"
          inputMode="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://lite.tiktok.com/t/..."
          className="default-redirect-input"
          spellCheck={false}
        />
        <button
          type="button"
          onClick={handleSave}
          disabled={isPending || !dirty}
          className="default-redirect-save"
        >
          {isPending ? (
            <>
              <Loader2 size={14} className="animate-spin" />
              保存中
            </>
          ) : saved ? (
            <>
              <Check size={14} />
              保存しました
            </>
          ) : (
            '保存'
          )}
        </button>
      </div>
      <label
        className="default-redirect-oneclick"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginTop: 10,
          fontSize: 13,
          color: canOneClick ? 'inherit' : 'rgba(148,163,184,.55)',
          cursor: canOneClick ? 'pointer' : 'not-allowed',
        }}
      >
        <input
          type="checkbox"
          checked={oneClick && canOneClick}
          onChange={(e) => setOneClick(e.target.checked)}
          disabled={!canOneClick}
        />
        <span>
          ワンクリック化
          <span style={{ marginLeft: 6, color: 'rgba(148,163,184,.65)', fontSize: 12 }}>
            {canOneClick
              ? '(招待LPを省略してストアに直行させる)'
              : '(TikTok 公式の招待リンクを入力したときに有効化されます)'}
          </span>
        </span>
      </label>
      {err && (
        <p style={{ marginTop: 8, color: '#f87171', fontSize: 12, whiteSpace: 'pre-wrap' }}>{err}</p>
      )}
    </div>
  );
}
