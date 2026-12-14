import type { Metadata } from 'next';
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

      <LeetConverter />
    </main>
  );
}
