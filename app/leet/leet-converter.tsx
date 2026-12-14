'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { toLeet } from '@/lib/leet';

/**
 * LEET変換ツールのUI。
 * テキストを入力すると、大文字アルファベットがそっくりなホモグリフに置き換わって出力される。
 * 出力はクリップボードにコピーできる。「再変換」で別のランダム候補に引き直せる。
 */
export function LeetConverter() {
  const [input, setInput] = useState('');
  const [seed, setSeed] = useState(0); // 再変換で増やして出力を引き直す
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // input か seed が変わったときだけ変換し直す(再レンダーのたびにランダムが暴れないように)
  const output = useMemo(() => toLeet(input), [input, seed]);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  const handleCopy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // クリップボードが使えない環境向けのフォールバック
      const ta = document.createElement('textarea');
      ta.value = output;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopied(false), 2000);
      } catch {
        // noop
      }
      document.body.removeChild(ta);
    }
  };

  return (
    <div className="leet-tool">
      <div className="leet-pane">
        <div className="leet-pane-head">
          <label className="leet-pane-label" htmlFor="leet-input">入力テキスト</label>
          {input && (
            <button type="button" className="leet-ghost" onClick={() => setInput('')}>
              クリア
            </button>
          )}
        </div>
        <textarea
          id="leet-input"
          className="leet-textarea"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="ここにテキストを入力。アルファベット(大文字・小文字)がLEETに変換されます。"
          rows={5}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
      </div>

      <div className="leet-pane">
        <div className="leet-pane-head">
          <label className="leet-pane-label" htmlFor="leet-output">変換結果</label>
          <div className="leet-pane-actions">
            <button
              type="button"
              className="leet-ghost"
              onClick={() => setSeed((s) => s + 1)}
              disabled={!output}
              title="別のランダム候補に引き直す"
            >
              <RefreshCw size={13} />
              再変換
            </button>
            <button
              type="button"
              className="leet-copy"
              onClick={handleCopy}
              disabled={!output}
            >
              {copied ? (
                <>
                  <Check size={14} />
                  コピーしました
                </>
              ) : (
                <>
                  <Copy size={14} />
                  コピー
                </>
              )}
            </button>
          </div>
        </div>
        <output id="leet-output" className="leet-output" aria-live="polite">
          {output || <span className="leet-output-empty">ここに変換結果が表示されます。</span>}
        </output>
      </div>
    </div>
  );
}
