'use client';

import { FamilyPage } from '@/components/book/FamilyPage';
import { StorybookView } from '@/components/book/StorybookView';

export default function Page() {
  return <FamilyPage back="family">{(w) => <StorybookView {...w} />}</FamilyPage>;
}
