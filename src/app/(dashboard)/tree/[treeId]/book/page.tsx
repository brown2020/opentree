'use client';

import { FamilyPage } from '@/components/book/FamilyPage';
import { BookView } from '@/components/book/BookView';

export default function Page() {
  return <FamilyPage back="family">{(w) => <BookView {...w} />}</FamilyPage>;
}
