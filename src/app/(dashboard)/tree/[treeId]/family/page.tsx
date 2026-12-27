'use client';

import { FamilyPage } from '@/components/book/FamilyPage';
import { FamilyHub } from '@/components/book/FamilyHub';

export default function Page() {
  return <FamilyPage back="tree">{(w) => <FamilyHub {...w} />}</FamilyPage>;
}
