import { MAX_READ_BYTES } from './material';

const LONGEST_SIDE = 2500;

/** Browsers other than Safari cannot open HEIC, but the reading model can. */
const isHeic = (file: File) => /hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

/**
 * A copy small enough to send for reading, or null when none can be made.
 * The original file is what gets stored; this copy is thrown away.
 */
export async function copyForReading(file: File): Promise<Blob | null> {
  if (file.type === 'application/pdf') return file.size <= MAX_READ_BYTES ? file : null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return isHeic(file) && file.size <= MAX_READ_BYTES ? file : null;
  }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= MAX_READ_BYTES && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { bitmap.close(); return file; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const copy = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  return copy && copy.size <= MAX_READ_BYTES ? copy : null;
}

const MB = 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif'];
const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];

/** Where the original can be kept: with someone's photos or their documents. Null when it is too large for either. */
export function folderFor(file: { type: string; size: number }, isPhoto: boolean): 'photos' | 'documents' | null {
  const photos = PHOTO_TYPES.includes(file.type) && file.size < 10 * MB;
  const documents = DOCUMENT_TYPES.includes(file.type) && file.size < 25 * MB;
  if (isPhoto) return photos ? 'photos' : documents ? 'documents' : null;
  return documents ? 'documents' : photos ? 'photos' : null;
}

/** Some systems hand over HEIC files with no type at all. */
export const withType = (file: File): File => (file.type || !isHeic(file) ? file : new File([file], file.name, { type: 'image/heic', lastModified: file.lastModified }));
