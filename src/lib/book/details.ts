import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { getGenealogyForPersons } from '@/lib/firebase/genealogy';
import type { PersonGenealogy } from '@/lib/types/genealogy';
import type { Photo } from '@/lib/types';

const PHOTOS_EACH = 4;

/** What the chapters need beyond names and dates. Photos that cannot be read are left out. */
export async function loadChapterDetails(treeId: string, personIds: string[]): Promise<{ genealogy: Map<string, PersonGenealogy>; photos: Map<string, Photo[]> }> {
  const photos = new Map<string, Photo[]>();
  let next = 0;
  const worker = async () => {
    while (next < personIds.length) {
      const id = personIds[next++];
      const found = await getDocs(query(collection(db, 'trees', treeId, 'persons', id, 'photos'), orderBy('createdAt', 'desc'), limit(PHOTOS_EACH))).catch(() => null);
      if (found && !found.empty) photos.set(id, found.docs.map((d) => ({ id: d.id, ...d.data() }) as Photo));
    }
  };
  const [genealogy] = await Promise.all([getGenealogyForPersons(treeId, personIds, 20), ...Array.from({ length: 12 }, worker)]);
  return { genealogy, photos };
}
