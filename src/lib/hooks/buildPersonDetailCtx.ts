import type { PersonSchemaFormData } from '@/lib/utils/validation';
import { differenceInYears } from 'date-fns';
import { timestampToDate } from '@/lib/firebase/firestore';
import type { Person, PersonGenealogy, Relationship, Tree } from '@/lib/types';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { LifeEvent, SourceGroup } from '@/lib/person/lifeEvents';
import type { LifeStory } from '@/lib/person/lifeStory';
import type { useDeletePersonDialog } from './useDeletePersonDialog';

export type PersonTab = 'overview' | 'photos' | 'documents' | 'timeline' | 'assistant';

const OVERVIEW_TAB = {
  key: 'overview' as const,
  label: 'Overview',
};

const DETAIL_TABS = [
  { key: 'photos' as const, label: 'Photos' },
  { key: 'documents' as const, label: 'Documents' },
  { key: 'timeline' as const, label: 'Timeline' },
];

const ASSISTANT_TAB = {
  key: 'assistant' as const,
  label: 'AI assistant',
};

function computeAge(
  birthDate: Date | null,
  deathDate: Date | null,
  isLiving: boolean,
): number | null {
  if (!birthDate) return null;
  if (isLiving) return differenceInYears(new Date(), birthDate);
  if (deathDate) return differenceInYears(deathDate, birthDate);
  return null;
}

export function buildPersonDetailCtx(input: {
  treeId: string;
  tree: Tree | null | undefined;
  person: Person;
  personId: string;
  showFullDetails: boolean;
  displayPerson: Person;
  related: {
    parents: Person[];
    children: Person[];
    spouses: Person[];
    siblings: Person[];
    stepParents: Person[];
    stepChildren: Person[];
    stepSiblings: Person[];
  };
  marriageDates: Map<string, string>;
  canViewFullPerson: (p: Person) => boolean;
  getDisplayPerson: (p: Person) => Person;
  activeTab: PersonTab;
  setActiveTab: (tab: PersonTab) => void;
  persons: Person[];
  relationships: Relationship[];
  relModalOpen: boolean;
  setRelModalOpen: (v: boolean) => void;
  quickAddType: 'parent' | 'child' | 'spouse' | null;
  setQuickAddType: (v: 'parent' | 'child' | 'spouse' | null) => void;
  isQuickAdding: boolean;
  isAddingRel: boolean;
  handleQuickAdd: (data: PersonSchemaFormData) => Promise<void>;
  handleAddRelationship: (type: import('@/lib/types').RelationshipType, a: string, b: string) => Promise<void>;
  familyIndex: FamilyIndex;
  genealogy: PersonGenealogy | null;
  genealogyLoading: boolean;
  lifeEvents: LifeEvent[];
  sourceGroups: SourceGroup[];
  lifeStory: LifeStory | null;
  homeRelation: { label: string; related: boolean; homeId: string; homeName: string } | null;
  getLifespanLabel: (person: Person) => string;
  canEdit: boolean;
  deleteDialog: ReturnType<typeof useDeletePersonDialog>;
}) {
  const { displayPerson, related, showFullDetails } = input;
  const birthDate = timestampToDate(displayPerson.birthDate);
  const deathDate = timestampToDate(displayPerson.deathDate);
  const computedAge = computeAge(birthDate, deathDate, displayPerson.isLiving);
  const initials =
    `${displayPerson.firstName?.[0] || ''}${displayPerson.lastName?.[0] || ''}`.toUpperCase() || '?';
  const hasRelationships =
    related.parents.length > 0 ||
    related.children.length > 0 ||
    related.spouses.length > 0 ||
    related.siblings.length > 0 ||
    related.stepParents.length > 0 ||
    related.stepChildren.length > 0 ||
    related.stepSiblings.length > 0;
  const tabs = showFullDetails
    ? [OVERVIEW_TAB, ...DETAIL_TABS, ...(input.canEdit ? [ASSISTANT_TAB] : [])]
    : [OVERVIEW_TAB];

  return {
    ...input,
    birthDate,
    deathDate,
    computedAge,
    initials,
    hasRelationships,
    tabs,
  };
}
