import { z } from 'zod';
import type { Gender, Person } from '@/lib/types';
import type { PersonCitation, PersonFact } from '@/lib/types/genealogy';
import { formatGedcomDateValue, gedcomDateStringYear, gedcomYearRange, parseGedcomDate } from '@/lib/gedcom/date';
import { comparableYear, lifeSpan, mayBeLiving, personName, yearOf, type PersonDraft } from '@/lib/research/drafts';
import { parentRelId, spouseRelId, type RelationshipDraft, type StepWrite } from '@/lib/research/engine';
import { fingerprint, type JournalEntry } from '@/lib/research/journal';
import { decideMatch, sameParent, scoreMatch, type CandidatePerson } from '@/lib/research/match';
import { knownPerson } from '@/lib/research/drafts';
import { fold, givenNameSimilarity } from '@/lib/research/names';
import { checkParent } from '@/lib/research/plausibility';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import { nameAppears, normalize, quoteAppears, sameEntry } from './sourceText';
import type { ClaimedFact, ClaimedPerson, Evidence, Finding, Grade, Placement, ReadSource, RelationKind } from './types';

const FACT_TAGS = ['BIRT', 'BAPM', 'DEAT', 'BURI', 'MARR', 'RESI', 'CENS', 'OCCU', 'IMMI', 'EMIG', 'NATU', 'EDUC', 'RELI', 'WILL', 'PROB', 'MILI', 'EVEN'] as const;

/** What the researcher submits. Everything in it is checked before it counts. */
export const proposalSchema = z.object({
  about: z.string().describe('The tree reference this is about, e.g. "T1".'),
  relation: z.enum(['father', 'mother', 'spouse', 'child', 'facts']).describe('How the new person is related to `about`; "facts" adds details to `about` itself.'),
  person: z.object({
    given: z.string().max(100).describe('Given names as recorded.'),
    surname: z.string().max(100).describe('Surname at birth when known, otherwise as recorded. Empty if unknown.'),
    sex: z.enum(['male', 'female', 'unknown']),
    other_names: z.array(z.string().max(100)).max(8).optional().describe('Other full names used in the sources, e.g. a married name or original spelling.'),
  }).optional().describe('The new relative. Leave out when relation is "facts".'),
  other_parent: z.string().optional().describe('For a child: the tree reference of the other parent, only if the source names both.'),
  marriage: z.object({ date: z.string().optional(), place: z.string().optional() }).optional(),
  facts: z.array(z.object({
    tag: z.enum(FACT_TAGS),
    value: z.string().max(400).optional().describe('Detail, e.g. the occupation, or a one-sentence description of an event.'),
    date: z.string().max(60).optional().describe('GEDCOM style: "12 MAR 1854", "MAR 1854", "1854", "ABT 1850", "BEF 1861". Use ABT for a year worked out from an age.'),
    place: z.string().max(200).optional().describe('Most specific place first, e.g. "Hadley, Hampshire, Massachusetts, USA".'),
    evidence: z.array(z.number().int().min(0)).min(1).describe('Which entries of `evidence` support this fact.'),
  })).max(20).describe('Dated facts about the new person, or about `about` when relation is "facts". Birth and death go here as BIRT and DEAT.'),
  evidence: z.array(z.object({
    source: z.string().describe('The source reference, e.g. "S3".'),
    quote: z.string().max(900).describe('The exact words from the source, in its own language. Copy, do not paraphrase.'),
    translation: z.string().max(900).optional().describe('English translation when the quote is in another language.'),
  })).min(1).max(8),
  reasoning: z.string().max(900).describe('Why this is the right person and the sources support it, in plain words a relative can follow.'),
  doubts: z.string().max(500).optional().describe('Anything that does not fit, or another person of the same name it could be.'),
});
export type Proposal = z.infer<typeof proposalSchema>;

/** Family trees other people typed in: useful hints, but not evidence on their own. */
const COMPILED_SITES = /(^|\.)(wikitree\.com|werelate\.org|geni\.com|geneanet\.org|genealogy\.com|rootsweb\.com|gedbas\.genealogy\.net|familytreecircles\.com|tribalpages\.com|ancientfaces\.com|peoplelegacy\.com|houseofnames\.com|wikidata\.org)$/i;
const SECOND_LEVEL = /^(co|com|org|net|gov|govt|ac|edu|gob|gouv|or|ne)$/;

/** The site a page belongs to, so two pages of one site do not count as two witnesses. */
export function siteOf(url: string): string {
  try {
    const labels = new URL(url).hostname.replace(/^www\d?\./, '').split('.');
    const keep = labels.length > 2 && SECOND_LEVEL.test(labels[labels.length - 2]) && labels[labels.length - 1].length === 2 ? 3 : 2;
    return labels.slice(-keep).join('.');
  } catch {
    return url;
  }
}
/** Libraries of other people's books and papers, where each title is a witness of its own. */
const LIBRARIES = /^(archive\.org|google\.[a-z.]+|hathitrust\.org|loc\.gov|gutenberg\.org|wikisource\.org|bnf\.fr|delpher\.nl|nla\.gov\.au|unh\.edu)$/;
/** Two scans of one book are one witness, so books are told apart by title. */
const witnessOf = (e: Pick<Evidence, 'url' | 'title'>) => {
  const site = siteOf(e.url);
  if (!LIBRARIES.test(site)) return site;
  const title = fold(e.title.replace(/^full text of\s*/i, '')).split(' ').filter((w) => !/^(the|of|and|a|in|full|text)$/.test(w)).slice(0, 5).join(' ');
  return title ? `${site}: ${title}` : site;
};
const isCompiled = (url: string) => {
  try { return COMPILED_SITES.test(new URL(url).hostname); } catch { return true; }
};

const hash = (text: string) => `${fingerprint(text)}${fingerprint(`~${text}`)}`;

export interface AssessContext {
  index: FamilyIndex;
  refs: Map<string, string>;
  sources: Map<string, ReadSource>;
  gen: number;
  /** Ids research added before that are no longer in the tree: the user took them out. */
  removed: Set<string>;
  /** Leads the user has turned down. */
  dismissed: Set<string>;
  now?: Date;
}

export type Assessment =
  | { ok: false; message: string }
  | { ok: true; finding: Omit<Finding, 'grade' | 'check'>; placement: Placement; cap: Grade; sources: ReadSource[] };

const RANK: Record<Grade, number> = { possible: 0, probable: 1, confirmed: 2 };
export const lowest = (...grades: Grade[]): Grade => grades.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));

const clip = (text: string | undefined, max: number) => text?.replace(/\s+/g, ' ').trim().slice(0, max) || undefined;

/** Keep a date only when the year is in the quoted words, or is honestly marked as worked out from an age. */
export function supportedDate(date: string | undefined, quotes: string): string | undefined {
  const parsed = parseGedcomDate(date);
  if (!parsed?.start && !parsed?.end) return undefined;
  const text = formatGedcomDateValue(parsed);
  const years = [parsed.start?.year, parsed.end?.year].filter((y): y is number => typeof y === 'number');
  const inQuote = years.length > 0 && years.every((y) => new RegExp(`(^|\\D)${y}(\\D|$)`).test(quotes) || new RegExp(`['’\`/]${String(y % 100).padStart(2, '0')}(\\D|$)`).test(quotes));
  if (inQuote) return text;
  return parsed.qualifier !== 'exact' && /\d|\b(infant|aged?|years?)\b/i.test(quotes) ? text : undefined;
}

const GENDER: Record<RelationKind, Gender | null> = { father: 'male', mother: 'female', spouse: null, child: null };
const PARENT = new Set<RelationKind>(['father', 'mother']);
const RELATION_WORD: Record<RelationKind, string> = { father: 'father', mother: 'mother', spouse: 'husband or wife', child: 'child' };

const factPlaceSupported = (place: string | undefined, sources: ReadSource[]) => {
  const first = place?.split(',')[0].trim();
  return first ? sources.some((s) => nameAppears(`${s.text} ${s.title}`, first)) : false;
};

/** The checks a computer can make. The independent reader then judges what is left. */
export function assessProposal(input: Proposal, ctx: AssessContext): Assessment {
  const { index, refs, sources, gen, removed, dismissed, now = new Date() } = ctx;
  const subjectId = refs.get(input.about.trim().toUpperCase());
  const subject = subjectId ? index.byId.get(subjectId) : undefined;
  if (!subject || !subjectId) return { ok: false, message: `There is no "${input.about}". Use a T reference from the tree.` };
  const relation = input.relation === 'facts' ? undefined : input.relation;
  if (relation && !input.person?.given.trim()) return { ok: false, message: 'A new relative needs at least a given name.' };

  const used: ReadSource[] = [];
  const evidence: Evidence[] = [];
  const position = new Map<number, number>();
  const problems: string[] = [];
  input.evidence.forEach((e, i) => {
    const source = sources.get(e.source.trim().toUpperCase());
    if (!source) { problems.push(`${e.source} is not a source you have opened.`); return; }
    if (!quoteAppears(source.text, e.quote)) { problems.push(`The quote from ${e.source} is not in that source word for word. Copy at least a dozen characters exactly, or read the page again.`); return; }
    position.set(i, evidence.length);
    used.push(source);
    evidence.push({ url: source.url, title: source.title, site: source.site, kind: source.kind, quote: e.quote.trim(), ...(e.translation ? { translation: e.translation.trim() } : {}) });
  });
  if (evidence.length === 0) return { ok: false, message: problems.join(' ') };

  const texts = used.map((s) => `${s.title}\n${s.text}`).join('\n');
  const quotes = evidence.map((e) => `${e.quote} ${e.translation ?? ''}`).join('\n');
  const subjectGiven = [subject.firstName, ...(subject.altNames ?? []).map((n) => n.split(/\s+/)[0])];
  if (!subjectGiven.some((n) => nameAppears(texts, n))) {
    const variant = normalize(texts).split(' ').some((w) => givenNameSimilarity(w, subject.firstName) >= 0.8);
    if (!variant) return { ok: false, message: `None of the cited sources mentions ${subject.firstName}, so they cannot show anything about ${personName(subject)}.` };
  }

  const facts: ClaimedFact[] = [];
  for (const f of input.facts) {
    const support = [...new Set(f.evidence.map((n) => position.get(n)).filter((n): n is number => n !== undefined))];
    if (support.length === 0) continue;
    const words = support.map((n) => `${evidence[n].quote} ${evidence[n].translation ?? ''}`).join(' ');
    const date = supportedDate(f.date, words);
    if (f.date && !date) problems.push(`Dropped the ${f.tag} date "${f.date}": its year is not in the quote.`);
    const place = factPlaceSupported(f.place, support.map((n) => used[n])) ? clip(f.place, 200) : undefined;
    if (f.place && !place) problems.push(`Dropped the ${f.tag} place "${f.place}": the source does not name it.`);
    const value = clip(f.value, 400);
    if (date || place || value || f.tag === 'DEAT') facts.push({ tag: f.tag === 'MILI' ? '_MILT' : f.tag, value, date, place, evidence: support });
  }

  const base = { subjectId, subjectName: personName(subject), gen, evidence, why: clip(input.reasoning, 900)!, conflicts: [] as string[] };
  const independent = new Set(evidence.filter((e) => !isCompiled(e.url)).map(witnessOf));
  let cap: Grade = independent.size === 0 || (independent.size < 2 && evidence.every((e) => e.kind === 'excerpt')) ? 'probable' : 'confirmed';

  if (!relation) {
    if (facts.length === 0) return { ok: false, message: ['Nothing in this proposal is supported by its quotes.', ...problems].join(' ') };
    const conflicts = factConflicts(subject, facts);
    const id = `f-${hash([subjectId, ...facts.map((f) => `${f.tag}${f.date ?? ''}${fold(f.value)}${fold(f.place)}`)].join('|'))}`;
    if (dismissed.has(id)) return { ok: false, message: 'The user has already turned this down.' };
    if (conflicts.length) cap = lowest(cap, 'probable');
    return { ok: true, cap, sources: used, placement: { existingId: subjectId }, finding: { ...base, id, facts, conflicts } };
  }

  const given = clip(input.person!.given, 100)!;
  const surname = clip(input.person!.surname, 100) ?? '';
  if (!nameAppears(quotes, given)) return { ok: false, message: `No quote names ${given}. Quote the passage that names this ${RELATION_WORD[relation]}.` };
  if (surname && !nameAppears(texts, surname)) return { ok: false, message: `The surname ${surname} is in none of the cited sources. Give it as the source has it, or leave it empty.` };
  // Named in the same words, the two are tied together by the record itself rather than by inference.
  const wordsOf = (e: Evidence) => `${e.quote} ${e.translation ?? ''}`;
  const names = evidence.map((e) => ({ relative: nameAppears(wordsOf(e), given), subject: subjectGiven.some((n) => nameAppears(wordsOf(e), n)) }));
  const together = evidence.some((a, i) => names[i].relative && evidence.some((b, j) => names[j].subject && (i === j || (used[i] === used[j] && sameEntry(used[i].text, a.quote, b.quote)))));
  if (!together && independent.size < 2) cap = lowest(cap, 'probable');

  const birth = facts.find((f) => f.tag === 'BIRT') ?? facts.find((f) => f.tag === 'BAPM');
  const death = facts.find((f) => f.tag === 'DEAT') ?? facts.find((f) => f.tag === 'BURI');
  const person: ClaimedPerson = {
    given, surname, gender: GENDER[relation] ?? input.person!.sex,
    ...(facts.some((f) => f.tag === 'BIRT') ? { birthDate: birth?.date, birthPlace: birth?.place } : birth?.date ? { birthDate: beforeOrAbout(birth.date) } : {}),
    ...(facts.some((f) => f.tag === 'DEAT') ? { deathDate: death?.date, deathPlace: death?.place } : death?.date ? { deathDate: beforeOrAbout(death.date) } : {}),
    altNames: (input.person!.other_names ?? []).filter((n) => nameAppears(texts, n)).slice(0, 8),
  };
  const birthYear = comparableYear(null, person.birthDate);
  const deathYear = comparableYear(null, person.deathDate);
  const subjectBirth = comparableYear(subject.birthDate, subject.birthDateText);
  const subjectDeath = comparableYear(subject.deathDate, subject.deathDateText);
  const bornBy = gedcomYearRange(person.birthDate).to;

  const bornBefore = PARENT.has(relation) ? (subjectBirth === null ? null : subjectBirth - 12)
    : relation === 'spouse' ? (subjectBirth === null ? null : subjectBirth + 40)
    : subjectDeath !== null ? subjectDeath + 1 : subjectBirth === null ? null : subjectBirth + (subject.gender === 'female' ? 55 : 80);
  if (mayBeLiving({ hasDeath: Boolean(death), birth: bornBy === null ? undefined : { year: bornBy } }, bornBefore, now)) {
    return { ok: false, message: `${given} could still be living. Living people are never added from research; a record of the death or a birth more than 110 years ago is needed first.` };
  }

  const conflicts: string[] = [];
  if (relation !== 'spouse') {
    const parentIsNew = PARENT.has(relation);
    const role = parentIsNew ? (relation as 'father' | 'mother') : subject.gender === 'female' ? 'mother' : 'father';
    const check = checkParent(parentIsNew
      ? { childBirth: subjectBirth, parentBirth: birthYear, parentDeath: deathYear, role }
      : { childBirth: birthYear, parentBirth: subjectBirth, parentDeath: subjectDeath, role });
    const who = parentIsNew ? given : personName(subject);
    if (check.verdict === 'impossible') return { ok: false, message: `Impossible: ${who} would have been ${check.reason}. This is probably a different person of the same name.` };
    if (check.verdict === 'odd') { conflicts.push(`${who} would have been ${check.reason}.`); cap = lowest(cap, 'probable'); }
  }
  if (deathYear !== null && birthYear !== null && (deathYear < birthYear || deathYear - birthYear > 110)) return { ok: false, message: `The dates cannot belong to one person (${birthYear}–${deathYear}).` };

  const candidate: CandidatePerson = {
    given, surname, altNames: person.altNames, gender: person.gender, birthYear, deathYear, birthPlace: person.birthPlace, deathPlace: person.deathPlace,
    relatives: [personName(subject)],
  };
  const placement: Placement = {};
  const related = relatedPeople(index, subjectId, relation);
  const match = related.map((p) => ({ p, same: sameRelation(p, index, candidate, relation) })).filter((m) => m.same !== 'different');
  const kin = kinPeople(index, subjectId, relation).map((p) => ({ p, same: sameRelation(p, index, candidate, relation) }));
  const inFamily = kin.find((m) => m.same === 'same');
  if (match.length > 0) {
    const best = match.find((m) => m.same === 'same') ?? match[0];
    if (best.same === 'unsure' && match.length > 0) { conflicts.push(`The tree already has ${personName(best.p)} as a ${RELATION_WORD[relation]}; this may be the same person or a different one.`); cap = lowest(cap, 'probable'); }
    placement.existingId = best.p.id;
  } else if (PARENT.has(relation) && related.length > 0) {
    conflicts.push(`The tree already has ${related.map(personName).join(' and ')} as ${relation}.`);
    cap = lowest(cap, 'possible');
  } else if (inFamily) {
    // Found from another branch already: the mother's husband is the father, a wife's child is a child.
    placement.existingId = inFamily.p.id;
  } else {
    const unsure = relation === 'child' ? undefined : kin.find((m) => m.same === 'unsure');
    if (unsure) { conflicts.push(`The tree already has ${personName(unsure.p)} in this family; this may be the same person or a different one.`); cap = lowest(cap, 'probable'); }
    const elsewhere = sameElsewhere(index, candidate, subjectId);
    if (elsewhere) placement.existingId = elsewhere.id;
  }
  if (placement.existingId && isTreatedAsLiving(index.byId.get(placement.existingId)!, now)) return { ok: false, message: 'That relative is marked as living in the tree and is left alone.' };
  if (placement.existingId && isAncestorOf(index, placement.existingId, subjectId) && relation === 'child') return { ok: false, message: 'That would make a person their own ancestor.' };
  if (placement.existingId && PARENT.has(relation) && isAncestorOf(index, subjectId, placement.existingId)) return { ok: false, message: 'That would make a person their own ancestor.' };
  if (placement.existingId) conflicts.push(...factConflicts(index.byId.get(placement.existingId)!, facts));
  if (conflicts.length) cap = lowest(cap, 'probable');

  const key = [subjectId, relation, fold(given).split(' ')[0], fold(surname)].join('|');
  if (!placement.existingId) {
    placement.newId = `r-ai-${hash(key)}`;
    if (removed.has(placement.newId)) return { ok: false, message: 'The user removed this person from the tree before, so it is not added again.' };
    if (index.byId.has(placement.newId)) placement.existingId = placement.newId;
  }
  const id = `f-${hash(`${key}|${gedcomDateStringYear(person.birthDate) ?? ''}`)}`;
  if (dismissed.has(id)) return { ok: false, message: 'The user has already turned this down.' };

  const otherParentId = relation === 'child' && input.other_parent ? refs.get(input.other_parent.trim().toUpperCase()) : undefined;
  const marriageDate = supportedDate(input.marriage?.date, quotes);
  const marriagePlace = factPlaceSupported(input.marriage?.place, used) ? clip(input.marriage?.place, 200) : undefined;
  return {
    ok: true, cap, placement, sources: used,
    finding: {
      ...base, id, relation, person, facts, conflicts,
      ...(otherParentId && otherParentId !== subjectId ? { otherParentId } : {}),
      ...(relation === 'spouse' && (marriageDate || marriagePlace) ? { marriage: { date: marriageDate, place: marriagePlace } } : {}),
    },
  };
}

/** A baptism or burial bounds the birth or death without being one. */
const beforeOrAbout = (date: string) => {
  const year = gedcomDateStringYear(date);
  return year === null ? undefined : `ABT ${year}`;
};

function relatedPeople(index: FamilyIndex, subjectId: string, relation: RelationKind): Person[] {
  const ids = relation === 'spouse' ? index.spouses.get(subjectId) ?? []
    : relation === 'child' ? index.children.get(subjectId) ?? []
    : (index.parents.get(subjectId) ?? []).filter((p) => p.pedigree === 'birth').map((p) => p.id);
  const people = ids.map((id) => index.byId.get(id)).filter((p): p is Person => Boolean(p));
  const gender = GENDER[relation];
  return gender ? people.filter((p) => p.gender === gender || p.gender === 'unknown') : people;
}

/** Who else in the family could be this relative, although not yet joined to the subject. */
function kinPeople(index: FamilyIndex, subjectId: string, relation: RelationKind): Person[] {
  const parents = (id: string) => (index.parents.get(id) ?? []).filter((p) => p.pedigree === 'birth').map((p) => p.id);
  const spouses = (id: string) => index.spouses.get(id) ?? [];
  const children = (id: string) => index.children.get(id) ?? [];
  const own = parents(subjectId);
  const ids = relation === 'child' ? spouses(subjectId).flatMap(children)
    : relation === 'spouse' ? children(subjectId).flatMap(parents)
    : own.flatMap((p) => [...spouses(p), ...children(p).flatMap(parents)]).filter((id) => !own.includes(id));
  const gender = GENDER[relation];
  return [...new Set(ids)].filter((id) => id !== subjectId).map((id) => index.byId.get(id))
    .filter((p): p is Person => Boolean(p)).filter((p) => !gender || p.gender === gender || p.gender === 'unknown');
}

/** Children were often given the name of one who had died, so for them the birth has to agree closely. */
function sameRelation(p: Person, index: FamilyIndex, candidate: CandidatePerson, relation: RelationKind): 'same' | 'unsure' | 'different' {
  const known = knownPerson(p, index);
  if (relation === 'child' && known.birthYear && candidate.birthYear && Math.abs(known.birthYear - candidate.birthYear) > 1) return 'different';
  return sameParent(known, candidate);
}

/** The same person already in the tree on another branch (cousins who married share ancestors). */
function sameElsewhere(index: FamilyIndex, candidate: CandidatePerson, subjectId: string): Person | null {
  if (candidate.birthYear === null || !candidate.surname) return null;
  const scored = [...index.byId.values()]
    .filter((p) => p.id !== subjectId && !p.isLiving)
    .map((p) => ({ p, result: scoreMatch(knownPerson(p, index), candidate) }))
    .sort((a, b) => b.result.score - a.result.score);
  return scored[0] && decideMatch(scored[0].result, scored[1]?.result.score ?? 0) === 'accept' ? scored[0].p : null;
}

function isAncestorOf(index: FamilyIndex, ancestorId: string, personId: string): boolean {
  const seen = new Set<string>();
  const queue = [personId];
  for (let i = 0; i < queue.length; i++) {
    for (const p of index.parents.get(queue[i]) ?? []) {
      if (p.id === ancestorId) return true;
      if (!seen.has(p.id)) { seen.add(p.id); queue.push(p.id); }
    }
  }
  return false;
}

export function factConflicts(person: Person, facts: Pick<ClaimedFact, 'tag' | 'date'>[]): string[] {
  const out: string[] = [];
  for (const [tag, label, date, text] of [['BIRT', 'birth', person.birthDate, person.birthDateText], ['DEAT', 'death', person.deathDate, person.deathDateText]] as const) {
    const year = yearOf(date, text);
    const own = text ? gedcomYearRange(text) : { from: year, to: year };
    const given = facts.find((f) => f.tag === tag)?.date;
    const found = gedcomYearRange(given);
    const apart = (own.to !== null && found.from !== null && found.from - own.to > 2) || (own.from !== null && found.to !== null && own.from - found.to > 2);
    if (apart) out.push(`The tree has the ${label} of ${personName(person)} in ${text && comparableYear(date, text) === null ? text : year}; this source says ${comparableYear(null, given) ?? given}.`);
  }
  return out;
}

export const sourceDocId = (url: string) => `web-${hash(url)}`;

const KIND_NOTE: Partial<Record<Evidence['kind'], string>> = {
  transcription: 'Read from an image by AI. Check the wording against the original.',
  excerpt: 'Quoted by a search engine; the page itself could not be opened.',
};

export function evidenceCitation(e: Evidence): PersonCitation {
  const notes = [e.translation && `Translation: ${e.translation}`, KIND_NOTE[e.kind]].filter((n): n is string => Boolean(n));
  return { sourceId: sourceDocId(e.url), sourceTitle: e.title.slice(0, 300), page: e.site, text: e.quote.slice(0, 900), url: e.url, ...(notes.length ? { notes } : {}) };
}

export const findingName = (f: Pick<Finding, 'person' | 'subjectName'>) => (f.person ? [f.person.given, f.person.surname].filter(Boolean).join(' ') : f.subjectName);
export const findingLife = (f: Pick<Finding, 'person'>) => (f.person ? lifeSpan(gedcomDateStringYear(f.person.birthDate), gedcomDateStringYear(f.person.deathDate)) : '');

const FACT_WORDS: Record<string, string> = {
  BIRT: 'birth', BAPM: 'baptism', DEAT: 'death', BURI: 'burial', MARR: 'marriage', RESI: 'home', CENS: 'census entry', OCCU: 'occupation', IMMI: 'arrival', EMIG: 'departure',
  NATU: 'naturalization', EDUC: 'schooling', RELI: 'religion', WILL: 'will', PROB: 'probate', _MILT: 'military service', EVEN: 'event',
};
/** One line for the live feed. */
export function findingLine(f: Pick<Finding, 'relation' | 'person' | 'subjectName' | 'facts'>): string {
  if (f.relation) return `${findingName(f)}, ${f.relation === 'child' ? 'child' : f.relation === 'spouse' ? 'married to' : f.relation} ${f.relation === 'spouse' ? '' : 'of '}${f.subjectName}`.replace('  ', ' ');
  const words = [...new Set(f.facts.map((x) => FACT_WORDS[x.tag] ?? 'detail'))];
  return `${f.subjectName}: ${words.slice(0, 3).join(', ')}${words.length > 3 ? ' and more' : ''}`;
}

export interface StepSource { id: string; title: string; url: string; site: string }

/** Turn an accepted finding into tree changes, in the same shape the open-source engine writes. */
export function findingStep(finding: Finding, placement: Placement, entry: Pick<JournalEntry, 'runId' | 'seq' | 'userId'>, acceptedLead = false): { step: StepWrite; sources: StepSource[] } {
  const { person, relation, subjectId } = finding;
  const personId = placement.existingId ?? placement.newId!;
  const ext = `ai:${finding.id}`;
  const citations = finding.evidence.map(evidenceCitation);
  const facts: PersonFact[] = finding.facts.map((f, i) => ({
    id: `ai-${hash(`${finding.id}|${i}|${f.tag}`)}`, tag: f.tag, value: f.value, date: f.date, place: f.place, citations: f.evidence.map((n) => citations[n]),
  }));
  const birth = finding.facts.find((f) => f.tag === 'BIRT');
  const death = finding.facts.find((f) => f.tag === 'DEAT');
  const draft: Omit<PersonDraft, 'id' | 'ext' | 'firstName' | 'lastName' | 'gender'> = {
    birthDateText: person?.birthDate ?? birth?.date, birthPlace: person?.birthPlace ?? birth?.place,
    deathDateText: person?.deathDate ?? death?.date, deathPlace: person?.deathPlace ?? death?.place,
    places: [...new Set(facts.map((f) => f.place).filter((p): p is string => Boolean(p)))].slice(0, 50),
    altNames: person?.altNames ?? [], facts, citations, extra: [],
  };
  const notes = [finding.why, `Second check: ${finding.check}`, ...(finding.remarks?.length ? [`Where the sources differ: ${finding.remarks.join(' ')}`] : []), ...(acceptedLead ? [`Offered as a ${finding.grade} lead and added by a member of the family.`] : [])];
  const relate: RelationshipDraft[] = [];
  const link = (parentId: string, childId: string) => relate.push({ id: parentRelId(parentId, childId), type: 'parent-child', person1Id: parentId, person2Id: childId, citations, notes });
  if (relation === 'father' || relation === 'mother') link(personId, subjectId);
  if (relation === 'child') {
    link(subjectId, personId);
    if (finding.otherParentId) link(finding.otherParentId, personId);
  }
  if (relation === 'spouse') {
    const [person1Id, person2Id] = [subjectId, personId].sort();
    relate.push({ id: spouseRelId(subjectId, personId), type: 'spouse', person1Id, person2Id, marriageDateText: finding.marriage?.date, marriagePlace: finding.marriage?.place, citations, notes });
  }
  const gen = finding.gen + (relation === 'father' || relation === 'mother' ? 1 : relation === 'child' ? -1 : 0);
  const create: PersonDraft[] = placement.existingId || !person ? [] : [{
    ...draft, id: personId, ext, firstName: person.given, lastName: person.surname || 'Unknown', gender: person.gender,
  }];
  return {
    sources: [...new Map(finding.evidence.map((e) => [e.url, { id: sourceDocId(e.url), title: e.title, url: e.url, site: e.site }])).values()],
    step: {
      requires: [subjectId, ...(placement.existingId ? [placement.existingId] : []), ...(finding.otherParentId ? [finding.otherParentId] : [])],
      create, relate,
      fill: placement.existingId ? [{ personId: placement.existingId, draft }] : [],
      entry: {
        ...entry, k: 'step',
        adds: create.map((p) => ({ id: p.id, name: findingName(finding), life: findingLife(finding), gen: Math.max(0, gen), ext, confidence: acceptedLead ? 'fair' as const : 'strong' as const, why: finding.why })),
        rels: relate.map((r) => r.id),
        feed: [{ icon: relation ? 'person' : 'record', text: findingLine(finding), personId, url: finding.evidence[0].url, why: finding.why }],
      },
    },
  };
}
