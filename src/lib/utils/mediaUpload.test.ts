import { describe, expect, it, vi } from 'vitest';
import {
  rejectedFileMessage,
  summarizeUploadFailures,
  uploadErrorMessage,
  uploadThenRecord,
} from './mediaUpload';

function storageError(code: string, message = `Firebase Storage: (${code})`) {
  return Object.assign(new Error(message), { code });
}

describe('uploadErrorMessage', () => {
  it('explains a 403 storage/unauthorized refusal for person media', () => {
    const msg = uploadErrorMessage(storageError('storage/unauthorized'), 'photo', 'grandpa.jpg');
    expect(msg).toContain('"grandpa.jpg"');
    expect(msg).toContain('refused');
    expect(msg).toContain('owner and editors');
    expect(msg).not.toContain('Firebase Storage');
  });

  it('gives profile-photo rules for a refused avatar', () => {
    expect(uploadErrorMessage(storageError('storage/unauthorized'), 'profile photo')).toContain(
      'under 5 MB'
    );
  });

  it('treats a Firestore permission-denied record write like a refusal', () => {
    expect(uploadErrorMessage({ code: 'permission-denied' }, 'document', 'will.pdf')).toContain(
      'refused'
    );
  });

  it('reports network failures by code and by message', () => {
    expect(uploadErrorMessage(storageError('storage/retry-limit-exceeded'), 'photo')).toContain(
      'network problem'
    );
    expect(uploadErrorMessage(new TypeError('Failed to fetch'), 'photo')).toContain(
      'network problem'
    );
  });

  it('asks the user to sign in again when unauthenticated', () => {
    expect(uploadErrorMessage(storageError('storage/unauthenticated'), 'photo')).toContain(
      'Sign in again'
    );
  });

  it('falls back to a generic retry message for unknown errors', () => {
    expect(uploadErrorMessage('boom', 'document')).toBe(
      "Couldn't upload this document. Please try again."
    );
  });
});

describe('rejectedFileMessage', () => {
  it('names the file and the size limit', () => {
    expect(
      rejectedFileMessage(
        { file: { name: 'scan.png' }, errors: [{ code: 'file-too-large' }] },
        10 * 1024 * 1024
      )
    ).toBe('"scan.png" is larger than 10 MB.');
  });

  it('reports unsupported types', () => {
    expect(
      rejectedFileMessage({ file: { name: 'a.tiff' }, errors: [{ code: 'file-invalid-type' }] }, 1)
    ).toContain('not a supported file type');
  });
});

describe('summarizeUploadFailures', () => {
  it('returns null when every upload succeeded', () => {
    expect(summarizeUploadFailures([], 3, 'photo')).toBeNull();
  });

  it('returns the single message as-is', () => {
    expect(summarizeUploadFailures(['x failed'], 3, 'photo')).toBe('x failed');
  });

  it('counts multiple failures', () => {
    const msg = summarizeUploadFailures(['a failed', 'b failed'], 3, 'photo');
    expect(msg).toMatch(/^2 of 3 photos failed to upload\. a failed/);
    expect(msg).toContain('1 other error');
  });
});

describe('uploadThenRecord', () => {
  it('rethrows a storage 403 with a user-facing message and never writes the record', async () => {
    const recordFile = vi.fn();
    const removeFile = vi.fn();
    const err = storageError('storage/unauthorized');

    await expect(
      uploadThenRecord({
        kind: 'photo',
        fileName: 'mom.jpg',
        putFile: () => Promise.reject(err),
        recordFile,
        removeFile,
      })
    ).rejects.toMatchObject({
      message: expect.stringContaining('Upload of "mom.jpg" was refused'),
      cause: err,
    });
    expect(recordFile).not.toHaveBeenCalled();
    expect(removeFile).not.toHaveBeenCalled();
  });

  it('removes the stored file when the record write fails', async () => {
    const removeFile = vi.fn().mockResolvedValue(undefined);

    await expect(
      uploadThenRecord({
        kind: 'document',
        fileName: 'deed.pdf',
        putFile: () => Promise.resolve({ storagePath: 'users/u/x.pdf' }),
        recordFile: () => Promise.reject(new TypeError('Failed to fetch')),
        removeFile,
      })
    ).rejects.toThrow('network problem');
    expect(removeFile).toHaveBeenCalledWith({ storagePath: 'users/u/x.pdf' });
  });

  it('still reports the original error when cleanup also fails', async () => {
    await expect(
      uploadThenRecord({
        kind: 'photo',
        fileName: 'p.jpg',
        putFile: () => Promise.resolve('path'),
        recordFile: () => Promise.reject({ code: 'permission-denied' }),
        removeFile: () => Promise.reject(new Error('cleanup failed')),
      })
    ).rejects.toThrow('refused');
  });

  it('returns the record on success', async () => {
    await expect(
      uploadThenRecord({
        kind: 'photo',
        fileName: 'p.jpg',
        putFile: () => Promise.resolve('path'),
        recordFile: (stored) => Promise.resolve({ id: `doc-for-${stored}` }),
        removeFile: () => Promise.resolve(),
      })
    ).resolves.toEqual({ id: 'doc-for-path' });
  });
});
