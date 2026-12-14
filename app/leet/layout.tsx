import { StudioHeader } from '@/components/StudioHeader';

export default function LeetLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="studio-shell">
      <StudioHeader current="leet" />
      {children}
    </div>
  );
}
