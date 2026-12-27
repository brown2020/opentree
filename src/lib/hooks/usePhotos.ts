'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  collection,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
  query,
  orderBy,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { RESTRICTED_PROFILE_ID } from '@/lib/firebase/personRecords';
import { uploadPhoto, deleteFile } from '@/lib/firebase/storage';
import { logTreeActivity } from '@/lib/firebase/activity';
import { uploadThenRecord } from '@/lib/utils/mediaUpload';
import { useTreeStore } from '@/lib/stores/treeStore';
import { useAuth } from './useAuth';
import type { Photo, PhotoFormData } from '@/lib/types';

export function usePhotos(
  treeId: string | null,
  personId: string | null,
  treeOwnerId: string | null
) {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchPhotos = useCallback(async () => {
    if (!treeId || !personId) {
      setPhotos([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const q = query(
        collection(db, 'trees', treeId, 'persons', personId, 'photos'),
        orderBy('createdAt', 'desc')
      );
      const snapshot = await getDocs(q);
      const data = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as Photo[];
      setPhotos(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch photos');
    } finally {
      setLoading(false);
    }
  }, [treeId, personId]);

  useEffect(() => {
    let cancelled = false;
    if (!treeId || !personId) {
      setPhotos([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const q = query(
      collection(db, 'trees', treeId, 'persons', personId, 'photos'),
      orderBy('createdAt', 'desc')
    );
    getDocs(q)
      .then((snapshot) => {
        if (cancelled) return;
        const data = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as Photo[];
        setPhotos(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to fetch photos');
        }
      })
      .finally(() => {
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [treeId, personId]);

  /** Throws an Error with a user-facing message when the upload fails. */
  const upload = async (file: File, data?: PhotoFormData): Promise<string> => {
    if (!user || !treeId || !personId || !treeOwnerId) {
      throw new Error(`"${file.name}" can't be uploaded until you're signed in and the tree has loaded.`);
    }

    const docRef = await uploadThenRecord({
      kind: 'photo',
      fileName: file.name,
      putFile: () =>
        uploadPhoto(treeOwnerId, treeId, personId, file, crypto.randomUUID()),
      recordFile: ({ url, storagePath }) =>
        addDoc(collection(db, 'trees', treeId, 'persons', personId, 'photos'), {
          url,
          thumbnailUrl: url,
          caption: data?.caption || null,
          date: null,
          isProfilePhoto: data?.isProfilePhoto || false,
          storagePath,
          createdAt: serverTimestamp(),
        }),
      removeFile: ({ storagePath }) => deleteFile(storagePath),
    });

    await fetchPhotos();
    await logTreeActivity(
      treeId,
      { userId: user.uid, userDisplayName: user.displayName },
      'photo_added',
      data?.caption ? `Added photo: ${data.caption}` : 'Added a photo',
      personId
    );
    return docRef.id;
  };

  const update = async (
    photoId: string,
    data: Partial<PhotoFormData>
  ): Promise<boolean> => {
    if (!treeId || !personId) return false;

    try {
      await updateDoc(
        doc(db, 'trees', treeId, 'persons', personId, 'photos', photoId),
        data
      );
      await fetchPhotos();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update photo');
      return false;
    }
  };

  const remove = async (photo: Photo): Promise<boolean> => {
    if (!treeId || !personId) return false;

    try {
      // Delete from storage
      if (photo.storagePath) {
        await deleteFile(photo.storagePath);
      }

      const photoRef = doc(db, 'trees', treeId, 'persons', personId, 'photos', photo.id);
      if (photo.isProfilePhoto) {
        // Don't leave the person's avatar pointing at a deleted file.
        const batch = writeBatch(db);
        batch.delete(photoRef);
        batch.set(
          doc(db, 'trees', treeId, 'persons', personId, 'restricted', RESTRICTED_PROFILE_ID),
          { profilePhotoUrl: null, updatedAt: serverTimestamp() },
          { merge: true }
        );
        await batch.commit();
        useTreeStore.getState().updatePerson(personId, { profilePhotoUrl: null });
      } else {
        await deleteDoc(photoRef);
      }

      await fetchPhotos();
      if (user) {
        await logTreeActivity(
          treeId,
          { userId: user.uid, userDisplayName: user.displayName },
          'photo_deleted',
          photo.caption ? `Removed photo: ${photo.caption}` : 'Removed a photo',
          personId
        );
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete photo');
      return false;
    }
  };

  const setAsProfile = async (photoId: string): Promise<boolean> => {
    if (!treeId || !personId) return false;

    try {
      const batch = writeBatch(db);

      // Remove profile flag from all current profile photos
      for (const p of photos) {
        if (p.isProfilePhoto) {
          batch.update(
            doc(db, 'trees', treeId, 'persons', personId, 'photos', p.id),
            { isProfilePhoto: false }
          );
        }
      }

      // Set new profile photo
      batch.update(
        doc(db, 'trees', treeId, 'persons', personId, 'photos', photoId),
        { isProfilePhoto: true }
      );

      // Profile photo URL is restricted so public person docs stay name-only.
      const photo = photos.find((p) => p.id === photoId);
      if (photo) {
        batch.set(
          doc(db, 'trees', treeId, 'persons', personId, 'restricted', RESTRICTED_PROFILE_ID),
          { profilePhotoUrl: photo.url, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }

      await batch.commit();
      if (photo) useTreeStore.getState().updatePerson(personId, { profilePhotoUrl: photo.url });
      await fetchPhotos();
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to set profile photo'
      );
      return false;
    }
  };

  return {
    photos,
    loading,
    error,
    refetch: fetchPhotos,
    upload,
    update,
    remove,
    setAsProfile,
  };
}
