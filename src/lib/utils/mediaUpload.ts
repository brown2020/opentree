export type UploadKind = 'photo' | 'document' | 'profile photo';

export interface RejectedFileLike {
  file: { name: string };
  errors: readonly { code: string; message?: string }[];
}

function errorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return null;
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return '';
}

/** Turns a Firebase Storage/Firestore upload failure into a message a user can act on. */
export function uploadErrorMessage(
  err: unknown,
  kind: UploadKind,
  fileName?: string
): string {
  const subject = fileName ? `"${fileName}"` : `this ${kind}`;
  const code = (errorCode(err) ?? '').replace(/^(storage|firestore)\//, '');
  const text = errorText(err).toLowerCase();

  switch (code) {
    case 'unauthorized':
    case 'permission-denied':
      return kind === 'profile photo'
        ? `Upload of ${subject} was refused. Use a JPEG, PNG, GIF, or WebP image under 5 MB.`
        : `Upload of ${subject} was refused. Only the tree owner and editors can add ${kind}s, and the file type or size may not be allowed.`;
    case 'unauthenticated':
      return `Your session has expired. Sign in again, then retry uploading ${subject}.`;
    case 'quota-exceeded':
    case 'resource-exhausted':
      return `Couldn't upload ${subject}: storage quota exceeded. Try again later.`;
    case 'canceled':
      return `Upload of ${subject} was canceled.`;
    case 'invalid-checksum':
      return `Upload of ${subject} was corrupted in transit. Please try again.`;
    case 'retry-limit-exceeded':
    case 'unavailable':
    case 'deadline-exceeded':
      return `Couldn't upload ${subject} because of a network problem. Check your connection and try again.`;
  }

  if (text.includes('network') || text.includes('failed to fetch')) {
    return `Couldn't upload ${subject} because of a network problem. Check your connection and try again.`;
  }
  return `Couldn't upload ${subject}. Please try again.`;
}

/** Explains why the file picker refused a file (react-dropzone rejection). */
export function rejectedFileMessage(
  rejection: RejectedFileLike,
  maxSizeBytes: number
): string {
  const name = `"${rejection.file.name}"`;
  const code = rejection.errors[0]?.code;
  if (code === 'file-too-large') {
    return `${name} is larger than ${Math.round(maxSizeBytes / 1024 / 1024)} MB.`;
  }
  if (code === 'file-invalid-type') return `${name} is not a supported file type.`;
  if (code === 'too-many-files') return 'Too many files selected at once.';
  return `${name} can't be uploaded.`;
}

/** Combines per-file failures into one message, or null when nothing failed. */
export function summarizeUploadFailures(
  messages: readonly string[],
  total: number,
  kind: UploadKind
): string | null {
  if (messages.length === 0) return null;
  if (messages.length === 1) return messages[0];
  const unique = Array.from(new Set(messages));
  return `${messages.length} of ${total} ${kind}s failed to upload. ${unique[0]}${
    unique.length > 1 ? ` (and ${unique.length - 1} other error${unique.length > 2 ? 's' : ''})` : ''
  }`;
}

/**
 * Storage first, then the Firestore record. If the record can't be written, the
 * stored file is removed so it isn't orphaned. Errors are rethrown with a
 * user-facing message.
 */
export async function uploadThenRecord<Stored, Recorded>(opts: {
  kind: UploadKind;
  fileName: string;
  putFile: () => Promise<Stored>;
  recordFile: (stored: Stored) => Promise<Recorded>;
  removeFile: (stored: Stored) => Promise<void>;
}): Promise<Recorded> {
  let stored: Stored;
  try {
    stored = await opts.putFile();
  } catch (err) {
    throw new Error(uploadErrorMessage(err, opts.kind, opts.fileName), { cause: err });
  }

  try {
    return await opts.recordFile(stored);
  } catch (err) {
    await opts.removeFile(stored).catch(() => undefined);
    throw new Error(uploadErrorMessage(err, opts.kind, opts.fileName), { cause: err });
  }
}
