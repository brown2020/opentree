import { addDoc, collection, deleteDoc, doc, getDocs, query, serverTimestamp, where, type Timestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { deleteFile, uploadPhoto } from '@/lib/firebase/storage';
import type { SavedStorybook, StoryDraft } from './storybook';

/**
 * Finished storybooks are kept beside the tree's activity, which members can
 * read and only the owner can delete. The pictures sit with the person's
 * photos in storage, so they go when the person does, but they are not in the
 * photo gallery: they are not photographs of anyone.
 */
const books = (treeId: string) => collection(db, 'trees', treeId, 'activity');

export async function loadStorybooks(treeId: string): Promise<SavedStorybook[]> {
  const found = await getDocs(query(books(treeId), where('type', '==', 'storybook')));
  return found.docs.map((d) => {
    const v = d.data();
    return { id: d.id, title: v.description, personId: v.personId, personName: v.personName, pages: v.pages ?? [], truths: v.truths ?? [], invented: v.invented ?? [], createdAt: (v.timestamp as Timestamp | null)?.toMillis() ?? Date.now() };
  }).sort((a, b) => b.createdAt - a.createdAt);
}

export async function keepStorybook(ctx: { treeId: string; ownerId: string; userId: string }, person: { id: string; name: string }, draft: StoryDraft, pictures: (Blob | null)[]): Promise<string> {
  const id = crypto.randomUUID();
  const uploaded: string[] = [];
  try {
    const pages = await Promise.all(draft.pages.map(async (page, i) => {
      const picture = pictures[i];
      if (!picture) return { text: page.text, url: null, path: null };
      const file = new File([picture], `page.${picture.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'}`, { type: picture.type });
      const { url, storagePath } = await uploadPhoto(ctx.ownerId, ctx.treeId, person.id, file, `storybook-${id}-${i + 1}`);
      uploaded.push(storagePath);
      return { text: page.text, url, path: storagePath };
    }));
    const saved = await addDoc(books(ctx.treeId), { type: 'storybook', description: draft.title.slice(0, 200), userId: ctx.userId, userDisplayName: null, personId: person.id, personName: person.name, pages, truths: draft.truths, invented: draft.invented, timestamp: serverTimestamp() });
    return saved.id;
  } catch (error) {
    await Promise.allSettled(uploaded.map(deleteFile));
    throw error;
  }
}

export async function deleteStorybook(treeId: string, book: SavedStorybook): Promise<void> {
  await deleteDoc(doc(books(treeId), book.id));
  await Promise.allSettled(book.pages.flatMap((p) => (p.path ? [deleteFile(p.path)] : [])));
}
