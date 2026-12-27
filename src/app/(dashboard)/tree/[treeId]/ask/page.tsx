'use client';

import { FamilyPage } from '@/components/book/FamilyPage';
import { AskView } from '@/components/book/AskView';

export default function Page() {
  return <FamilyPage back="family">{(w) => <AskView {...w} />}</FamilyPage>;
}
