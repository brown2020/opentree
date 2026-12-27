import { stripUndefined } from '@/lib/firebase/stripUndefined';
import { gedcomDateToJsDate, parseGedcomDate } from '@/lib/gedcom/date';
import { EMPTY_GENEALOGY, type PersonGenealogy } from '@/lib/types/genealogy';
import type { PersonDraft } from './drafts';
import type { RelationshipDraft } from './engine';
import type { ProfileValues } from './fill';
import type { JournalEntry } from './journal';

/** What wrote a journal entry: a researcher, or the family adding what it has. Each keeps its own runs and its own undo. */
export type JournalKind = 'research' | 'ai-research' | 'family-papers';
const PREFIX: Record<JournalKind, string> = { research: 'research', 'ai-research': 'ai', 'family-papers': 'family' };

export const journalDocId = (kind: JournalKind, runId: string, part: string | number) => `${PREFIX[kind]}-${runId}-${part}`;

type Data = Record<string, unknown>;
const toDate = (value: unknown): Date | null =>
  typeof value === 'object' && value !== null && 'toDate' in value ? (value as { toDate(): Date }).toDate() : null;
const toText = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

export function profileValues(data: Data = {}): ProfileValues {
  return {
    birthDate: toDate(data.birthDate), birthDateText: toText(data.birthDateText), birthPlace: toText(data.birthPlace),
    deathDate: toDate(data.deathDate), deathDateText: toText(data.deathDateText), deathPlace: toText(data.deathPlace),
    bio: toText(data.bio), profilePhotoUrl: toText(data.profilePhotoUrl),
    places: Array.isArray(data.places) ? data.places.filter((p): p is string => typeof p === 'string') : [],
  };
}

export const genealogyValues = (data: Data | undefined): PersonGenealogy => ({ ...EMPTY_GENEALOGY, ...(data as Partial<PersonGenealogy> | undefined) });

export const publicData = (p: PersonDraft) => ({ firstName: p.firstName, lastName: p.lastName, gender: p.gender, isLiving: p.living ?? false });

/**
 * Research drafts as Firestore documents. The browser and the server use
 * different Timestamp classes, so each passes its own.
 */
export function createRecords<T>(timestamp: { fromDate(date: Date): T }) {
  const dateOf = (text: string | undefined): T | null => {
    const date = gedcomDateToJsDate(parseGedcomDate(text));
    return date ? timestamp.fromDate(date) : null;
  };
  return {
    toProfileWrite: (values: Partial<ProfileValues>): Data => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v instanceof Date ? timestamp.fromDate(v) : v])),
    profileData: (treeId: string, p: PersonDraft) => ({
      treeId, middleName: null, maidenName: p.maidenName ?? null,
      birthDate: dateOf(p.birthDateText), birthDateText: p.birthDateText ?? null, birthPlace: p.birthPlace ?? null,
      deathDate: dateOf(p.deathDateText), deathDateText: p.deathDateText ?? null, deathPlace: p.deathPlace ?? null,
      bio: p.bio ?? null, profilePhotoUrl: null, places: p.places, altNames: p.altNames,
    }),
    relData: (r: RelationshipDraft) => ({
      type: r.type, person1Id: r.person1Id, person2Id: r.person2Id,
      ...(r.pedigree ? { pedigree: r.pedigree } : {}),
      marriageDate: dateOf(r.marriageDateText), divorceDate: null,
      marriageDateText: r.marriageDateText ?? null, marriagePlace: r.marriagePlace ?? null,
      citations: stripUndefined(r.citations), notes: r.notes,
    }),
    /** The journal shares the activity collection; its timestamp sorts it below every real activity. */
    journalData: (entry: JournalEntry, userId: string, at: unknown, kind: JournalKind = 'research'): Data => ({
      ...stripUndefined(entry), type: kind,
      description: (entry.feed?.[0]?.text ?? (entry.k === 'start' ? 'Research started' : 'Research step')).slice(0, 500),
      userId, userDisplayName: null, personId: null, timestamp: timestamp.fromDate(new Date(0)), at,
    }),
  };
}
