/** A slice through a trunk: a ring for each doubling of the family. */
export function TreeRings({ people = 0, className = '' }: { people?: number; className?: string }) {
  const rings = Math.min(13, 1 + Math.ceil(Math.log2(people + 1)));
  const step = 46 / 13;
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" stroke="currentColor" aria-hidden>
      {Array.from({ length: rings }, (_, i) => {
        const r = (i + 1) * step;
        const drift = i * 0.35;
        return <ellipse key={i} cx={50 + drift} cy={50 - drift} rx={r} ry={r * 0.95} strokeWidth={i === rings - 1 ? 2.4 : 0.7 + (i % 3) * 0.35} transform={`rotate(${i * 23} 50 50)`} />;
      })}
    </svg>
  );
}
