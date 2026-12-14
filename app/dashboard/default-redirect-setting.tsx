'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { setDefaultRedirectUrl } from './actions';

/**
 * 「標準リダイレクト先」の設定UI。
 * ここに入れたURLが、新規サイト作成時のリダイレクト先URL欄の初期値(グレー表示)になる。
 */
export function DefaultRedirectSetting({ initialValue }: { initialValue: string }) {
  const [value, setValue] = useState(initialValue);
  const [isPending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (savedTimer.current) clearTimeout(savedTimer.current);
  }, []);

  const dirty = value.trim() !== initialValue.trim();

  const handleSave = () => {
    startTransition(async () => {
      await setDefaultRedirectUrl(value);
      setSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2000);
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
    </div>
  );
}
