'use client';

import { collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, Timestamp, where, writeBatch } from 'firebase/firestore';
import { create } from 'zustand';
import { authFetch, readApi } from '@/lib/api/authFetch';
import { db } from '@/lib/firebase/config';
import { deleteFile, uploadDocument, uploadPhoto } from '@/lib/firebase/storage';
import { createFirestoreIO, createTreeCopy, undoRun, type ResearchContext } from '@/lib/research/firestoreIO';
import { foldJournal, type JournalEntry, type RunState, type StoredPhoto } from '@/lib/research/journal';
import { createRecords, journalDocId } from '@/lib/research/treeRecords';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { useTreeStore } from '@/lib/stores/treeStore';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { DOCUMENT_TYPE, KIND_LABEL, splitText, type Reading } from './material';
import { planIntake, type PersonChoice } from './plan';
import { copyForReading, folderFor, withType } from './prepare';

/**
 * Everything a family has dropped in, kept here so it survives moving around
 * the app. Files are read a few at a time and wait for someone to look at
 * them; nothing is written to the tree before that.
 */

export type ItemState = 'waiting' | 'reading' | 'ready' | 'failed' | 'saving' | 'saved' | 'skipped';

export interface IntakeItem {
  id: string;
  name: string;
  file?: File;
  /** What was typed or spoken. */
  text?: string;
  preview?: string;
  state: ItemState;
  reading?: Reading;
  error?: string;
  charged?: number;
  /** After saving. */
  result?: { run: RunState; people: { id: string; name: string; added: boolean }[]; skipped: string[]; conflicts: string[]; undone?: boolean };
}

interface IntakeStore { items: Record<string, IntakeItem[]> }
export const useIntakeStore = create<IntakeStore>(() => ({ items: {} }));

const change = (treeId: string, id: string, patch: Partial<IntakeItem>) =>
  useIntakeStore.setState((s) => ({ items: { ...s.items, [treeId]: (s.items[treeId] ?? []).map((i) => (i.id === id ? { ...i, ...patch } : i)) } }));
export const updateItem = change;

const AT_ONCE = 3;
const KIND = 'family-papers' as const;

export function addMaterial(treeId: string, files: File[], text?: string): void {
  const items: IntakeItem[] = [
    ...splitText(text ?? '').map((part, i) => ({ id: crypto.randomUUID(), name: i === 0 ? 'What you told us' : `What you told us, part ${i + 1}`, text: part, state: 'waiting' as const })),
    ...files.map(withType).map((file) => ({ id: crypto.randomUUID(), name: file.name, file, state: 'waiting' as const, ...(file.type.startsWith('image/') ? { preview: URL.createObjectURL(file) } : {}) })),
  ];
  useIntakeStore.setState((s) => ({ items: { ...s.items, [treeId]: [...(s.items[treeId] ?? []), ...items] } }));
  pump(treeId);
}

function pump(treeId: string): void {
  const items = useIntakeStore.getState().items[treeId] ?? [];
  const free = AT_ONCE - items.filter((i) => i.state === 'reading').length;
  for (const item of items.filter((i) => i.state === 'waiting').slice(0, Math.max(0, free))) {
    change(treeId, item.id, { state: 'reading', error: undefined });
    void readItem(treeId, item).finally(() => {
      pump(treeId);
      // Several at once each hold credits, so only the last answer has the true balance.
      if (!useIntakeStore.getState().items[treeId]?.some((i) => i.state === 'reading')) void useCreditsStore.getState().refresh();
    });
  }
}

export function readAgain(treeId: string, id: string): void {
  change(treeId, id, { state: 'waiting', error: undefined });
  pump(treeId);
}

async function readItem(treeId: string, item: IntakeItem): Promise<void> {
  try {
    const form = new FormData();
    form.set('request', JSON.stringify({ action: 'read', treeId, ...(item.text ? { text: item.text } : {}) }));
    if (item.file) {
      const copy = await copyForReading(item.file);
      if (!copy) {
        change(treeId, item.id, { state: 'failed', error: 'This file is too large or in a format that cannot be read. You can still keep it with someone.' });
        return;
      }
      form.set('file', copy, 'material');
    }
    const result = await readApi<{ reading: Reading; charged: number; balance: number }>(await authFetch('/api/ai/family', { method: 'POST', body: form }));
    if (!result.ok) {
      change(treeId, item.id, { state: 'failed', error: result.message });
      return;
    }
    change(treeId, item.id, { state: 'ready', reading: result.data.reading, charged: result.data.charged });
  } catch {
    change(treeId, item.id, { state: 'failed', error: 'The connection was lost. Try again.' });
  }
}

/** Keep something without reading it: the family says what it is and whose it is. */
export function keepUnread(treeId: string, item: IntakeItem): void {
  const photo = item.file?.type.startsWith('image/') ?? false;
  change(treeId, item.id, { state: 'ready', reading: { kind: item.text ? 'memories' : photo ? 'photo' : 'other', title: item.file ? item.name.replace(/\.[^.]+$/, '').slice(0, 120) : 'Family memories', about: '', language: '', text: item.text ?? '', people: [], links: [], unclear: [] } });
}

const { journalData } = createRecords(Timestamp);

export interface SaveChoices {
  title: string;
  people: PersonChoice[];
  /** People to keep the file or the words with: a reference in the reading, or someone's id in the tree. */
  keepWith: string[];
}

const describe = (r: Reading) => [r.about, r.text && `${r.language && r.language !== 'English' ? `In ${r.language}:\n` : ''}${r.text}`, r.translation && `In English (translated by AI):\n${r.translation}`].filter(Boolean).join('\n\n');

export async function saveItem(ctx: ResearchContext, item: IntakeItem, choices: SaveChoices): Promise<void> {
  const { treeId, ownerId, userId } = ctx;
  const reading: Reading = { ...item.reading!, title: choices.title.trim() || item.reading!.title };
  change(treeId, item.id, { state: 'saving', error: undefined });
  const { persons, relationships } = useTreeStore.getState();
  const tree = createTreeCopy(ctx, { persons, relationships });
  const io = createFirestoreIO(ctx, tree, KIND);
  const runId = crypto.randomUUID();
  const entries: JournalEntry[] = [];
  const uploaded: StoredPhoto[] = [];
  try {
    const plan = planIntake(reading, choices.people, buildFamilyIndex(tree.get().persons, tree.get().relationships), { runId, userId, seq: Date.now() });
    if (plan.steps.length > 0) {
      const at = serverTimestamp();
      await setDoc(doc(db, 'trees', treeId, 'sources', plan.source.id), { title: plan.source.title, createdAt: at, updatedAt: at });
    }
    for (const [i, step] of plan.steps.entries()) {
      const saved = await io.commit(i === 0 ? { ...step, entry: { ...step.entry, k: 'start' } } : step);
      if (saved) entries.push(saved);
      else plan.skipped.push('Someone here was removed from the tree meanwhile, so part of this was left out.');
    }

    const exists = new Set(tree.get().persons.map((p) => p.id));
    const owners = [...new Set(choices.keepWith.map((k) => plan.ids.get(k) ?? k))].filter((id) => exists.has(id));
    let seq = Math.max(Date.now(), (entries.at(-1)?.seq ?? 0) + 1);
    const base = (): JournalEntry => ({ k: entries.length ? 'step' : 'start', runId, seq: seq++, userId });
    const isPhoto = reading.kind === 'photo';
    for (const personId of owners) {
      if (!item.file) {
        const saved = await io.commit({ requires: [personId], create: [], relate: [], fill: [{ personId, draft: { notes: [`${reading.title}, told by the family:\n\n${reading.text}`] } }], entry: { ...base(), feed: [{ icon: 'story', text: reading.title, personId }] } });
        if (saved) entries.push(saved);
        continue;
      }
      const folder = folderFor(item.file, isPhoto);
      if (!folder) throw new Error('This file is too large to keep. Photos can be up to 10 MB and documents up to 25 MB.');
      const fileId = crypto.randomUUID();
      const { url, storagePath } = await (folder === 'photos' ? uploadPhoto : uploadDocument)(ownerId, treeId, personId, item.file, fileId);
      const stored: StoredPhoto = { personId, photoId: fileId, path: storagePath, ...(folder === 'documents' ? { folder } : {}) };
      uploaded.push(stored);
      const entry: JournalEntry = { ...base(), photos: [stored], feed: [{ icon: isPhoto ? 'photo' : 'record', text: isPhoto ? 'Photo added' : 'Document added', personId }] };
      const caption = [reading.title, reading.date, reading.kind === 'photo' ? reading.text : ''].filter(Boolean).join(' · ').slice(0, 500);
      if (folder === 'photos' && isPhoto && owners.length === 1) {
        // A picture of one person becomes their portrait, unless they already have one.
        const saved = await io.commit({ requires: [personId], create: [], relate: [], fill: [{ personId, draft: {}, photo: { photoId: fileId, path: storagePath, url, caption } }], entry });
        if (saved) entries.push(saved);
        continue;
      }
      const batch = writeBatch(db);
      const at = serverTimestamp();
      batch.set(doc(db, 'trees', treeId, 'persons', personId, folder, fileId), folder === 'photos'
        ? { url, thumbnailUrl: url, caption, date: null, isProfilePhoto: false, storagePath, createdAt: at }
        : { url, name: `${reading.title}${reading.date ? `, ${reading.date}` : ''}`.slice(0, 200), type: DOCUMENT_TYPE[reading.kind] ?? 'other', description: describe(reading) || null, date: null, storagePath, fileSize: item.file.size, mimeType: item.file.type, createdAt: at });
      batch.set(doc(db, 'trees', treeId, 'activity', journalDocId(KIND, runId, entry.seq)), journalData(entry, userId, serverTimestamp(), KIND));
      await batch.commit();
      entries.push(entry);
    }

    const run = foldJournal(entries).latest!;
    const people = [...new Set([...plan.ids.values(), ...owners])].map((id) => {
      const p = tree.get().persons.find((x) => x.id === id);
      return p ? { id, name: `${p.firstName} ${p.lastName}`.replace(' Unknown', ''), added: run?.adds.some((a) => a.id === id) ?? false } : null;
    }).filter((p) => p !== null);
    change(treeId, item.id, { state: 'saved', result: { run, people, skipped: plan.skipped, conflicts: plan.conflicts } });
  } catch (error) {
    const recorded = new Set(entries.flatMap((e) => e.photos ?? []).map((p) => p.photoId));
    await Promise.all(uploaded.filter((p) => !recorded.has(p.photoId)).map((p) => deleteFile(p.path).catch(() => undefined)));
    // Half a letter in the tree helps nobody: take back what was saved so that saving again starts clean.
    if (entries.length > 0) await undoRun(ctx, foldJournal(entries).latest!, tree, () => undefined, KIND).catch(() => undefined);
    change(treeId, item.id, { state: 'ready', error: error instanceof Error && !('code' in error) ? error.message : 'This could not be saved. Check your connection and try again.' });
  }
}

export async function undoItem(ctx: ResearchContext, run: RunState): Promise<{ removed: number; kept: string[] }> {
  const { persons, relationships } = useTreeStore.getState();
  const result = await undoRun(ctx, run, createTreeCopy(ctx, { persons, relationships }), () => undefined, KIND);
  const sources = new Set([...run.adds.map((a) => a.ext.replace('family:', 'family-')), ...run.fills.flatMap((f) => f.citations).filter((c) => c.startsWith('source:family-')).map((c) => c.slice(7))]);
  if (result.kept.length === 0) await Promise.all([...sources].map((id) => deleteDoc(doc(db, 'trees', ctx.treeId, 'sources', id)).catch(() => undefined)));
  return result;
}

/** What the family has added this way before, newest first, for undoing later. */
export async function loadAdditions(treeId: string): Promise<RunState[]> {
  const snapshot = await getDocs(query(collection(db, 'trees', treeId, 'activity'), where('type', '==', KIND)));
  return foldJournal(snapshot.docs.map((d) => d.data() as unknown as JournalEntry)).runs.filter((r) => !r.undone).reverse();
}

export const kindLabel = (r: Reading) => KIND_LABEL[r.kind];

export function clearDone(treeId: string): void {
  useIntakeStore.setState((s) => {
    const items = s.items[treeId] ?? [];
    const done = (i: IntakeItem) => i.state === 'saved' || i.state === 'skipped';
    for (const i of items.filter(done)) if (i.preview) URL.revokeObjectURL(i.preview);
    return { items: { ...s.items, [treeId]: items.filter((i) => !done(i)) } };
  });
}
