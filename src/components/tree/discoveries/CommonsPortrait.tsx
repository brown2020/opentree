'use client';

import { useEffect, useRef, useState } from 'react';
import { authFetch, readApi } from '@/lib/api/authFetch';
import type { LicensedPhoto } from '@/lib/research/types';

interface Loaded { url: string; credit: LicensedPhoto }
const loaded = new Map<string, Promise<Loaded | null>>();

function load(file: string): Promise<Loaded | null> {
  const known = loaded.get(file);
  if (known) return known;
  const task = (async () => {
    const details = await readApi<{ photo: LicensedPhoto | null }>(await authFetch('/api/research/lookup', { method: 'POST', body: JSON.stringify({ op: 'photo', file }) }));
    if (!details.ok || !details.data.photo) return null;
    const image = await authFetch(`/api/research/photo?file=${encodeURIComponent(file)}`);
    return image.ok ? { url: URL.createObjectURL(await image.blob()), credit: details.data.photo } : null;
  })().catch(() => null);
  loaded.set(file, task);
  return task;
}

/** A freely licensed Wikimedia Commons portrait with its credit, fetched when it scrolls into view. Shows initials until then. */
export function CommonsPortrait({ file, name, className = '' }: { file?: string; name: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [photo, setPhoto] = useState<{ file: string; image: Loaded | null } | null>(null);
  useEffect(() => {
    if (!file || !box.current) return;
    let live = true;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      seen.disconnect();
      void load(file).then((image) => live && setPhoto({ file, image }));
    }, { rootMargin: '300px' });
    seen.observe(box.current);
    return () => { live = false; seen.disconnect(); };
  }, [file]);
  const image = photo?.file === file ? photo?.image : null;
  return (
    <div ref={box} className={`relative overflow-hidden bg-[#e7e8dc] text-[#576047] dark:bg-[#3a4036] dark:text-[#c9d0bb] ${className}`}>
      {image ? (
        <>
          {/* A blob in memory: next/image has nothing to optimize. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.url} alt={`Portrait of ${name}`} className="size-full object-cover object-[50%_18%] motion-safe:animate-[rise_.5s_ease-out]" />
          <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/60 px-2 pt-4 pb-1 text-[10px] text-white/90" title={`${image.credit.author}, ${image.credit.license}, via Wikimedia Commons`}>
            {image.credit.author}, {image.credit.license}
          </span>
        </>
      ) : (
        <span className="grid size-full place-items-center font-serif text-4xl italic" aria-hidden>{name.split(' ').filter(Boolean).map((w) => w[0]).filter((_, i, all) => i === 0 || i === all.length - 1).join('')}</span>
      )}
    </div>
  );
}
