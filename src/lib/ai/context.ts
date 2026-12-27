import type { Person, Relationship } from '@/lib/types';
import type { PersonCitation, PersonGenealogy, TreeSource } from '@/lib/types/genealogy';
import { buildFamilyIndex, neighborhood, pairKey, type FamilyIndex } from '@/lib/tree/familyIndex';
import { describeRelationship } from '@/lib/utils/relationshipCalculator';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import { buildLifeEvents, collectSources, type LifeEvent } from '@/lib/person/lifeEvents';
import { buildLifeStory, lifeStoryToText } from '@/lib/person/lifeStory';
import { fromFamilySearch, withoutFamilySearch } from './withheld';
import { classifySource, gradeFact, type EvidenceGrade, type SourceKind } from '@/lib/person/evidence';

/** Limits that keep one request around 10–20k input tokens. */
export const CONTEXT_LIMITS = {
  maxPeople: 40,
  /** People (by closeness) who get all their facts and notes; the rest get vital facts only. */
  detailedPeople: 12,
  maxFactsPerPerson: 40,
  maxNotesPerPerson: 3,
  noteChars: 1200,
  citationTextChars: 240,
  storyTextChars: 2000,
};

export const LIVING_PLACEHOLDER = '[living person]';

export interface ContextPerson {
  label: string;
  /** Only for people who are not living; living people never carry an ID or name. */
  personId?: string;
  name: string;
  role: string;
  living: boolean;
}

export interface ContextFact {
  id: string;
  personLabels: string[];
  label: string;
  date?: string;
  place?: string;
  detail?: string;
  sourceIds: string[];
  grade: EvidenceGrade;
}

export interface ContextSource {
  id: string;
  title: string;
  kind: SourceKind;
}

export interface AiContext {
  focus: ContextPerson;
  people: ContextPerson[];
  facts: ContextFact[];
  sources: ContextSource[];
  notes: { id: string; personLabel: string; text: string }[];
  /** The deterministic life sketch of the focus person, redacted the same way. */
  draftStory: string;
  /** The block of text sent to the model. */
  text: string;
  livingCount: number;
}

export interface AiContextInput {
  focusId: string;
  persons: Person[];
  genealogy: Map<string, PersonGenealogy>;
  relationships: Relationship[];
  sources: TreeSource[];
  now?: Date;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Replace living people's full names in free text (notes, stories, citations) with a placeholder. */
export function makeNameScrubber(living: Person[]): (text: string) => string {
  const names = new Set<string>();
  for (const p of living) {
    const first = p.firstName.trim();
    if (!first) continue;
    for (const last of [p.lastName, p.maidenName]) {
      if (!last?.trim()) continue;
      names.add(`${first} ${last.trim()}`);
      if (p.middleName?.trim()) names.add(`${first} ${p.middleName.trim()} ${last.trim()}`);
    }
  }
  if (names.size === 0) return (t) => t;
  const sorted = [...names].sort((a, b) => b.length - a.length).map((n) => escapeRegExp(n).replace(/\s+/g, '\\s+'));
  const re = new RegExp(`\\b(?:${sorted.join('|')})\\b`, 'gi');
  return (text) => text.replace(re, LIVING_PLACEHOLDER);
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** A copy of a living person with nothing identifying left. */
function anonymize(p: Person): Person {
  return {
    ...p,
    firstName: 'a living relative',
    lastName: '',
    middleName: null,
    maidenName: null,
    birthDate: null,
    birthPlace: null,
    deathDate: null,
    deathPlace: null,
    bio: null,
    profilePhotoUrl: null,
    birthDateText: null,
    deathDateText: null,
    places: [],
    altNames: [],
  };
}

const VITAL_TAGS = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'MARR', 'DIV']);

/**
 * Build the grounded context for one AI request: the focus person and their
 * closest relatives, every fact with an ID (F1, F2…), the sources behind them
 * (S1…), and notes (N1…). Living people (by the app's 100-year rule) are
 * reduced to an anonymous placeholder with only their relationship, and their
 * names are scrubbed from everyone else's notes and citations. People who came
 * from FamilySearch are left out entirely.
 */
export function buildAiContext(input: AiContextInput): AiContext {
  const { focusId, genealogy, sources, now = new Date() } = input;
  const persons = input.persons.filter((p) => !fromFamilySearch(p, genealogy.get(p.id)));
  const kept = new Set(persons.map((p) => p.id));
  const relationships = withoutFamilySearch(input.relationships.filter((r) => kept.has(r.person1Id) && kept.has(r.person2Id)));
  const fullIndex = buildFamilyIndex(persons, relationships);
  if (!fullIndex.byId.has(focusId)) throw new Error('Focus person not found');

  const isLiving = (p: Person) => isTreatedAsLiving(p, now);
  const livingPeople = persons.filter(isLiving);
  const scrub = makeNameScrubber(livingPeople);

  // Everything downstream works on a redacted copy, so living details cannot leak through labels or stories.
  const redacted = persons.map((p) => (isLiving(p) ? anonymize(p) : p));
  const index: FamilyIndex = buildFamilyIndex(redacted, relationships);
  const chosen = [...neighborhood(index, focusId, CONTEXT_LIMITS.maxPeople)];

  const labelOf = new Map<string, string>();
  const people: ContextPerson[] = [];
  let pn = 0;
  let ln = 0;
  for (const id of chosen) {
    const original = fullIndex.byId.get(id)!;
    const living = isLiving(original);
    const label = living ? `L${++ln}` : `P${++pn}`;
    labelOf.set(id, label);
    const role = id === focusId ? 'focus person' : describeRelationship(id, focusId, redacted, relationships, index).label.toLowerCase();
    const p = index.byId.get(id)!;
    people.push({
      label,
      personId: living ? undefined : id,
      name: living ? LIVING_PLACEHOLDER : [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' '),
      role,
      living,
    });
  }

  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const sourceLabel = new Map<string, string>();
  const contextSources: ContextSource[] = [];
  const sourceFor = (c: PersonCitation): string => {
    const key = c.sourceId ?? c.sourceTitle ?? 'Untitled source';
    let label = sourceLabel.get(key);
    if (!label) {
      label = `S${contextSources.length + 1}`;
      sourceLabel.set(key, label);
      const title = scrub(c.sourceTitle ?? (c.sourceId ? sourceById.get(c.sourceId)?.title : undefined) ?? 'Untitled source');
      contextSources.push({ id: label, title, kind: classifySource({ sourceTitle: title }) });
    }
    return label;
  };

  const facts: ContextFact[] = [];
  const notes: AiContext['notes'] = [];
  const citationLines: string[] = [];
  const seenFamilyEvents = new Set<string>();
  const canView = (p: Person) => !isLiving(fullIndex.byId.get(p.id) ?? p);

  chosen.forEach((id, rank) => {
    const person = index.byId.get(id)!;
    if (!canView(person)) return;
    const label = labelOf.get(id)!;
    const detailed = rank < CONTEXT_LIMITS.detailedPeople;
    const g = genealogy.get(id) ?? null;
    const events = buildLifeEvents({ person, genealogy: g, index, canView }).filter((e) => {
      if (e.kind === 'family' && e.tag !== 'MARR' && e.tag !== 'DIV') return false;
      if (!detailed && !VITAL_TAGS.has(e.tag ?? '')) return false;
      return true;
    });
    for (const e of events.slice(0, CONTEXT_LIMITS.maxFactsPerPerson)) {
      const other = e.relatedPersonId;
      const labels = [label];
      if (other) {
        const famKey = `${e.tag}:${pairKey(id, other)}`;
        if (seenFamilyEvents.has(famKey)) continue;
        seenFamilyEvents.add(famKey);
        if (labelOf.has(other)) labels.push(labelOf.get(other)!);
      }
      facts.push(toFact(e, `F${facts.length + 1}`, labels, scrub, sourceFor, citationLines));
    }
    if (detailed && g) {
      const texts = [...(person.bio ? [person.bio] : []), ...g.notes.filter((n) => !person.bio || !n.startsWith(person.bio.slice(0, 100)))];
      for (const t of texts.slice(0, CONTEXT_LIMITS.maxNotesPerPerson)) {
        notes.push({ id: `N${notes.length + 1}`, personLabel: label, text: clip(scrub(t), CONTEXT_LIMITS.noteChars) });
      }
      if (id === focusId) {
        for (const m of g.media.filter((m) => m.text).slice(0, 1)) {
          notes.push({ id: `N${notes.length + 1}`, personLabel: label, text: clip(scrub(`${m.title ? `${m.title}: ` : ''}${m.text}`), CONTEXT_LIMITS.storyTextChars) });
        }
      }
    }
  });

  const focusPerson = index.byId.get(focusId)!;
  let draftStory = '';
  if (canView(focusPerson)) {
    const events = buildLifeEvents({ person: focusPerson, genealogy: genealogy.get(focusId) ?? null, index, canView });
    const groups = collectSources(genealogy.get(focusId) ?? null, events);
    draftStory = scrub(lifeStoryToText(buildLifeStory({ person: focusPerson, events, sources: groups, index }), groups));
  }

  const focus = people[0];
  const lines: string[] = [];
  lines.push('PEOPLE (P = may be named; L = living person, details withheld for privacy)');
  for (const p of people) lines.push(`${p.label} ${p.name} — ${p.role}${p.living ? ' (living: no details shared)' : ''}`);
  lines.push('', 'FACTS (each line is one fact; cite by ID)');
  for (const f of facts) {
    const parts = [f.date, f.place, f.detail].filter(Boolean).join('; ');
    lines.push(`${f.id} [${f.personLabels.join('+')}] ${f.label}${parts ? `: ${parts}` : ''} | sources: ${f.sourceIds.join(', ') || 'none'} | evidence: ${f.grade}`);
  }
  if (citationLines.length) lines.push('', 'CITATION DETAILS', ...citationLines);
  lines.push('', 'SOURCES');
  for (const s of contextSources) lines.push(`${s.id} ${s.title} (${s.kind === 'tree' ? 'another family tree, not evidence' : s.kind})`);
  if (contextSources.length === 0) lines.push('(none)');
  if (notes.length) {
    lines.push('', 'NOTES (free text written by the tree owner or imported)');
    for (const n of notes) lines.push(`${n.id} [${n.personLabel}] ${n.text}`);
  }

  return {
    focus,
    people,
    facts,
    sources: contextSources,
    notes,
    draftStory,
    text: lines.join('\n'),
    livingCount: people.filter((p) => p.living).length,
  };
}

function toFact(
  e: LifeEvent,
  id: string,
  personLabels: string[],
  scrub: (t: string) => string,
  sourceFor: (c: PersonCitation) => string,
  citationLines: string[]
): ContextFact {
  const sourceIds = [...new Set(e.citations.map(sourceFor))];
  for (const c of e.citations) {
    const detail = [c.page, c.text, c.date].filter(Boolean).join(' — ');
    if (detail) citationLines.push(`${id} ← ${sourceFor(c)}: ${clip(scrub(detail), CONTEXT_LIMITS.citationTextChars)}`);
  }
  return {
    id,
    personLabels,
    label: scrub(e.label),
    date: e.date || undefined,
    place: e.place ? scrub(e.place) : undefined,
    detail: e.description ? clip(scrub(e.description), 300) : undefined,
    sourceIds,
    grade: gradeFact(e.citations).grade,
  };
}
