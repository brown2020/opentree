import { z } from 'zod';
import type { Firestore } from 'firebase-admin/firestore';
import { treeRole } from '@/lib/server/aiServerDeps';
import { MAX_AUDIO_BYTES, MAX_CREDITS, RECORDING_PART_SECONDS } from '@/lib/intake/costs';
import { MAX_READ_BYTES, MAX_TEXT, READABLE_TYPES, type Look, type Reading } from '@/lib/intake/material';
import { checkReading } from '@/lib/intake/reading';
import type { Meter } from '@/lib/researcher/meter';
import { fakeHear, fakeModels, fakeRestore } from './fake';
import { familyModels, findPeople, hear, lookAt, restorePhoto, type UploadedFile } from './models';
import { paidCall, type PaidDeps, type PaidResult } from './paid';

const id = z.string().min(1).max(200).regex(/^[^/]+$/);
export const familyRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('read'), treeId: id, text: z.string().trim().max(MAX_TEXT).optional() }),
  z.object({ action: z.literal('transcribe'), treeId: id, seconds: z.number().min(0).max(RECORDING_PART_SECONDS + 30) }),
  z.object({ action: z.literal('restore'), treeId: id, colorize: z.boolean() }),
]);
export type FamilyRequest = z.infer<typeof familyRequestSchema>;

export interface FamilyDeps extends PaidDeps { db: Firestore }
export type FamilyResult = PaidResult<{ reading: Reading } | { text: string; language: string } | { image: UploadedFile }>;

const fail = (status: number, code: string, message: string): FamilyResult => ({ ok: false, status, body: { code, message } });
/** FamilySearch does not allow what it publishes to be given to an AI model without its permission. */
const FROM_FAMILYSEARCH = /family\s?search(\.org)?/i;
const NO_FAMILYSEARCH = 'This seems to come from FamilySearch, whose terms do not allow it to be read by AI. You can add it by hand on the person’s page.';

/** Whether the bytes are what the browser says they are. */
export function realType(bytes: Uint8Array): string | null {
  const at = (i: number, text: string) => [...text].every((c, n) => bytes[i + n] === c.charCodeAt(0));
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && at(1, 'PNG')) return 'image/png';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(0, '%PDF')) return 'application/pdf';
  if (at(4, 'ftyp')) return /^(heic|heix|hevc|mif1|msf1)/.test(String.fromCharCode(...bytes.slice(8, 12))) ? 'image/heic' : 'audio/mp4';
  if (bytes[0] === 0x1a && bytes[1] === 0x45) return 'audio/webm';
  if (at(0, 'OggS')) return 'audio/ogg';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  return null;
}

export async function handleFamilyRequest(uid: string, request: FamilyRequest, bytes: Uint8Array | null, deps: FamilyDeps): Promise<FamilyResult> {
  const role = await treeRole(request.treeId, uid, deps.db);
  if (role !== 'owner' && role !== 'editor') return fail(403, 'forbidden', 'Only the owner and editors of a tree can add to it.');
  const { config } = deps;
  const fake = config.fakeModel;
  const mediaType = bytes ? realType(bytes) : null;

  if (request.action === 'read') {
    if (!bytes && !request.text) return fail(400, 'invalid', 'There is nothing to read.');
    if (request.text && FROM_FAMILYSEARCH.test(request.text)) return fail(422, 'familysearch', NO_FAMILYSEARCH);
    if (bytes && (!mediaType || !READABLE_TYPES.includes(mediaType))) return fail(415, 'type', 'This kind of file cannot be read. Use a photo, a scan, or a PDF.');
    if (bytes && bytes.length > MAX_READ_BYTES) return fail(413, 'size', 'This file is too large to read.');
    const models = fake ? fakeModels() : familyModels(config);
    const result = await paidCall(uid, MAX_CREDITS.read, deps, async (meter: Meter, signal) => {
      const look: Look = bytes ? await lookAt({ bytes, mediaType: mediaType! }, models.look, meter, signal)
        : { kind: 'memories', title: 'Family memories', date: '', about: '', language: '', transcription: request.text!, translation: '' };
      if (bytes && FROM_FAMILYSEARCH.test(look.transcription)) return null;
      const people = look.transcription.trim().length >= 4 ? await findPeople(look, models.people, meter, signal) : null;
      return { reading: checkReading(look, people) };
    });
    if (!result.ok) return result;
    return result.value ? { ...result, value: result.value } : fail(422, 'familysearch', NO_FAMILYSEARCH);
  }

  if (!bytes) return fail(400, 'invalid', 'The file is missing.');
  if (request.action === 'transcribe') {
    if (!mediaType?.startsWith('audio/')) return fail(415, 'type', 'This recording is in a format that cannot be written down.');
    if (bytes.length > MAX_AUDIO_BYTES) return fail(413, 'size', 'This part of the recording is too large.');
    return paidCall(uid, MAX_CREDITS.transcribe, deps, (meter, signal) => (fake ? fakeHear() : hear({ bytes, mediaType }, request.seconds, config, meter, signal)));
  }
  if (!mediaType?.startsWith('image/')) return fail(415, 'type', 'Only photographs can be restored.');
  if (bytes.length > MAX_READ_BYTES) return fail(413, 'size', 'This photograph is too large to restore.');
  return paidCall(uid, MAX_CREDITS.restore, deps, async (meter, signal) => ({ image: await (fake ? fakeRestore({ bytes, mediaType }) : restorePhoto({ bytes, mediaType }, request.colorize, config, meter, signal)) }));
}
