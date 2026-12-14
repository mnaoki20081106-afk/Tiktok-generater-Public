import type { Metadata } from 'next';
import { AlertTriangle } from 'lucide-react';
import { LeetConverter } from './leet-converter';

export const metadata: Metadata = {
  title: 'LEET変換 | ProfileHub',
};

export default function LeetPage() {
  return (
    <main className="studio-workspace">
      <div className="mb-8">
        <p className="studio-eyebrow">TEXT TOOL</p>
        <h1 className="workspace-title">LEET変換</h1>
        <p className="text-sm text-slate-400">
          テキスト内のアルファベットを、見た目がそっくりな別の文字(ホモグリフ)に置き換えます。一部はわざと元の文字を残して自然に混ぜます。
        </p>
      </div>

      <div className="leet-warning" role="note">
        <div className="leet-warning-head">
          <AlertTriangle size={16} aria-hidden="true" />
          特殊文字によるNGワード回避についての注意
        </div>
        <ul className="leet-warning-list">
          <li>
            <strong>公式データベースに登録済:</strong> 似た形の文字(キリル・アルメニア・チェロキー文字など)はすべて元のアルファベットに自動変換されるため、システムには丸見えになります。
          </li>
          <li>
            <strong>言語が混ざるほど不自然:</strong> 1つの単語に複数の文字体系が混在しているだけで、中身を解析される前から「回避工作・スパム」と判定されます。
          </li>
          <li>
            <strong>シャドウBAN・凍結リスク大:</strong> フィルターをすり抜ける効果はほぼない一方、アルゴリズムの警戒度だけを跳ね上げてペナルティの引き金になります。
          </li>
        </ul>
      </div>

      <LeetConverter />
    </main>
  );
}
