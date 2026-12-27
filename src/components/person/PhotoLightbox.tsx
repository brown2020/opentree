'use client';

import { useEffect, useRef } from 'react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/Button';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import { timestampToDate } from '@/lib/firebase/firestore';
import type { Photo } from '@/lib/types';

interface PhotoLightboxProps {
  photo: Photo;
  error?: string | null;
  onClose: () => void;
  onSetAsProfile: (photo: Photo) => void;
  onDelete: (photo: Photo) => void;
  onRestore?: () => void;
  /** True while a modal opened from the viewer (e.g. delete confirmation) owns Escape and focus. */
  suspended?: boolean;
}

export function PhotoLightbox({
  photo,
  error = null,
  onClose,
  onSetAsProfile,
  onDelete,
  onRestore,
  suspended = false,
}: PhotoLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const suspendedRef = useRef(suspended);

  useEffect(() => {
    onCloseRef.current = onClose;
    suspendedRef.current = suspended;
  }, [onClose, suspended]);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (suspendedRef.current) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>('button:not([tabindex="-1"]):not(:disabled)')
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const inside = active instanceof Node && dialogRef.current.contains(active);
        if (e.shiftKey && (active === first || !inside)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !inside)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  const dateValue = photo.date ? timestampToDate(photo.date) : null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={photo.caption || 'Photo viewer'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
      data-photo-lightbox
    >
      {/* Backdrop sits under the content (z-0); the content and close button are z-10 so they receive pointer events. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 z-0 cursor-default bg-transparent"
        onClick={onClose}
        data-photo-lightbox-backdrop
      />
      <button
        ref={closeButtonRef}
        type="button"
        aria-label="Close photo"
        className="absolute right-4 top-4 z-10 rounded text-white hover:text-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        onClick={onClose}
      >
        <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>

      <div className="relative z-10 max-h-[80vh] max-w-4xl" data-photo-lightbox-content>
        {isRenderableImageUrl(photo.url) ? (
          // Native img: the lightbox is a transient overlay, not an LCP image.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo.url}
            alt={photo.caption || 'Photo'}
            className="max-h-[70vh] rounded-lg object-contain"
          />
        ) : null}
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-950/80 px-3 py-2 text-sm text-red-200">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <div className="text-white">
            {photo.caption && <p className="font-medium">{photo.caption}</p>}
            {dateValue && (
              <p className="text-sm text-gray-300">{format(dateValue, 'MMMM d, yyyy')}</p>
            )}
          </div>
          <div className="flex gap-2">
            {!photo.isProfilePhoto && (
              <Button size="sm" variant="secondary" onClick={() => onSetAsProfile(photo)}>
                Set as Profile
              </Button>
            )}
            {onRestore && photo.storagePath && <Button size="sm" variant="secondary" onClick={onRestore}>Restore</Button>}
            <Button size="sm" variant="danger" onClick={() => onDelete(photo)}>
              Delete
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
