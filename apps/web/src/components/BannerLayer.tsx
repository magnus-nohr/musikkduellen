import { useUi } from '../store/ui';

const toneClass = {
  info: 'from-accent to-p1',
  good: 'from-good to-p1',
  bad: 'from-bad to-p2',
  big: 'from-gold via-p2 to-accent',
} as const;

/** Big event shouts («MAGNUS SVARER!»). Purely visual; text is mirrored in the aria-live quizmaster line. */
export function BannerLayer() {
  const banners = useUi((s) => s.banners);
  const last = banners[banners.length - 1];
  if (!last) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[18%] z-40 flex justify-center px-4" aria-hidden="true">
      <div
        key={last.id}
        data-testid="banner"
        className={`animate-banner rounded-[2rem] bg-gradient-to-r px-8 py-5 text-center text-4xl font-black uppercase tracking-tight text-bg shadow-2xl sm:px-14 sm:text-6xl lg:text-7xl ${toneClass[last.tone]}`}
      >
        {last.text}
      </div>
    </div>
  );
}
