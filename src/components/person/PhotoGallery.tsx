'use client';

import { useState } from 'react';
import Image from 'next/image';
import { FileUpload } from '@/components/ui/FileUpload';
import { ConfirmModal } from '@/components/ui/Modal';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { ErrorAlert } from '@/components/ui/ErrorAlert';
import { PhotoLightbox } from '@/components/person/PhotoLightbox';
import { PhotoRestore } from '@/components/person/PhotoRestore';
import { usePhotos } from '@/lib/hooks/usePhotos';
import { summarizeUploadFailures, uploadErrorMessage } from '@/lib/utils/mediaUpload';
import { isRenderableImageUrl } from '@/lib/utils/imageUrl';
import type { Photo } from '@/lib/types';

interface PhotoGalleryProps {
  treeId: string;
  personId: string;
  treeOwnerId: string;
  /** Owners and editors can have a repaired copy made. */
  canRestore?: boolean;
}

export function PhotoGallery({ treeId, personId, treeOwnerId, canRestore = false }: PhotoGalleryProps) {
  const { photos, loading, upload, remove, setAsProfile } = usePhotos(
    treeId,
    personId,
    treeOwnerId
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [deletePhoto, setDeletePhoto] = useState<Photo | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);

  const handleUpload = async (files: File[]) => {
    setUploading(true);
    setUploadError(null);
    try {
      const results = await Promise.allSettled(files.map((file) => upload(file)));
      const failures = results.flatMap((r) =>
        r.status === 'rejected'
          ? [r.reason instanceof Error ? r.reason.message : uploadErrorMessage(r.reason, 'photo')]
          : []
      );
      setUploadError(summarizeUploadFailures(failures, files.length, 'photo'));
    } finally {
      setUploading(false);
    }
  };

  const closeViewer = () => {
    setRestoring(false);
    setSelectedPhoto(null);
    setViewerError(null);
  };

  const handleDelete = async () => {
    if (!deletePhoto) return;
    setIsDeleting(true);
    const deleted = await remove(deletePhoto);
    setIsDeleting(false);
    setDeletePhoto(null);
    if (!deleted) {
      setViewerError("Couldn't delete this photo. Please try again.");
      return;
    }
    if (selectedPhoto?.id === deletePhoto.id) closeViewer();
  };

  const handleSetAsProfile = async (photo: Photo) => {
    setViewerError(null);
    if (await setAsProfile(photo.id)) {
      setSelectedPhoto((current) =>
        current?.id === photo.id ? { ...current, isProfilePhoto: true } : current
      );
    } else {
      setViewerError("Couldn't set this photo as the profile photo. Please try again.");
    }
  };

  // Only the first load replaces the gallery; refetches after an upload or edit
  // keep the grid and an open viewer mounted.
  if (loading && photos.length === 0) {
    return (
      <div className="flex items-center justify-center py-12">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ErrorAlert message={uploadError} onDismiss={() => setUploadError(null)} />

      <FileUpload
        onUpload={handleUpload}
        onReject={(messages) => setUploadError(messages.join('\n'))}
        accept={{ 'image/*': ['.png', '.jpg', '.jpeg', '.gif', '.webp'] }}
        maxFiles={10}
        disabled={uploading}
      >
        {uploading && (
          <div className="flex items-center justify-center gap-2">
            <LoadingSpinner size="sm" />
            <span className="text-sm text-gray-600 dark:text-gray-400">
              Uploading...
            </span>
          </div>
        )}
      </FileUpload>

      {photos.length === 0 ? (
        <div className="py-12 text-center">
          <svg
            className="mx-auto h-12 w-12 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            No photos yet. Upload some to get started.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {photos.map((photo) => (
            <button
              type="button"
              key={photo.id}
              aria-label={photo.caption || 'View photo'}
              className="group relative aspect-square cursor-pointer overflow-hidden rounded-lg bg-gray-100 text-left dark:bg-gray-800"
              onClick={() => setSelectedPhoto(photo)}
            >
              {isRenderableImageUrl(photo.url) ? (
                <Image
                  src={photo.url}
                  alt={photo.caption || 'Photo'}
                  fill
                  className="object-cover transition-transform group-hover:scale-105"
                  sizes="(max-width: 640px) 50vw, (max-width: 768px) 33vw, 25vw"
                />
              ) : null}
              {photo.isProfilePhoto && (
                <div className="absolute left-2 top-2 rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-medium text-white">
                  Profile
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          ))}
        </div>
      )}

      {selectedPhoto && (
        <PhotoLightbox
          photo={selectedPhoto}
          error={viewerError}
          onClose={closeViewer}
          onSetAsProfile={handleSetAsProfile}
          onDelete={setDeletePhoto}
          suspended={!!deletePhoto || restoring}
          onRestore={canRestore ? () => setRestoring(true) : undefined}
        />
      )}

      {selectedPhoto && restoring && (
        <PhotoRestore photo={selectedPhoto} treeId={treeId} onClose={() => setRestoring(false)} onKeep={async (file, caption) => { await upload(file, { caption, isProfilePhoto: false }); closeViewer(); }} />
      )}

      <ConfirmModal
        isOpen={!!deletePhoto}
        onClose={() => setDeletePhoto(null)}
        onConfirm={handleDelete}
        title="Delete Photo"
        message="Are you sure you want to delete this photo? This action cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        loading={isDeleting}
      />
    </div>
  );
}
