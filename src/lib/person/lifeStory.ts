import type { Person } from '@/lib/types';
import type { PersonCitation } from '@/lib/types/genealogy';
import { formatDateDisplay, parseGedcomDate, type DatePart } from '@/lib/gedcom/date';
import { birthYearOf } from '@/lib/tree/search';
import { chartParents, childrenWith, siblingsOf, type FamilyIndex } from '@/lib/tree/familyIndex';
import type { LifeEvent, SourceGroup } from './lifeEvents';

/** One sentence of the story; `refs` are 1-based numbers into the person's Sources list. */
export interface StorySentence {
  text: string;
  refs: number[];
}

export interface LifeStory {
  paragraphs: StorySentence[][];
  /** Facts the story could not use, so the reader knows it is incomplete rather than wrong. */
  gaps: string[];
}

function exactPart(part: DatePart): string {
  return formatDateDisplay({ original: '', qualifier: 'exact', start: part });
}

/** "on 12 Mar 1850", "in 1850", "around 1850", "between 1850 and 1855", or "" for phrases. */
export function datePhrase(raw: string | undefined): string {
  const d = parseGedcomDate(raw);
  if (!d || !d.start && !d.end) return '';
  const s = d.start ? exactPart(d.start) : '';
  const e = d.end ? exactPart(d.end) : '';
  switch (d.qualifier) {
    case 'exact':
    case 'interpreted':
      return d.start?.day ? `on ${s}` : `in ${s}`;
    case 'about':
    case 'calculated':
    case 'estimated':
      return `around ${s}`;
    case 'before':
      return `before ${s}`;
    case 'after':
      return `after ${s}`;
    case 'between':
      return `between ${s} and ${e}`;
    case 'from':
      return `from ${s}`;
    case 'to':
      return `until ${e}`;
    case 'from-to':
      return `from ${s} to ${e}`;
    default:
      return '';
  }
}

function yearOf(raw: string | undefined): string {
  const d = parseGedcomDate(raw);
  const part = d?.start ?? d?.end;
  return part ? String(part.year) : '';
}

function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function article(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

function shortPlace(place: string): string {
  const parts = place.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 3 ? [parts[0], ...parts.slice(-2)].join(', ') : parts.join(', ');
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A readable life sketch written only from facts already in the tree, with
 * every sentence footnoted to the sources behind it. Nothing is inferred
 * beyond the data: missing facts are listed as gaps instead of guessed.
 * Callers pass privacy-redacted relatives, so living relatives are named
 * only as the viewer is allowed to see them.
 */
export function buildLifeStory(input: {
  person: Person;
  events: LifeEvent[];
  sources: SourceGroup[];
  index: FamilyIndex;
}): LifeStory {
  const { person, events, sources, index } = input;
  const he = person.gender === 'male' ? 'he' : person.gender === 'female' ? 'she' : 'they';
  const his = person.gender === 'male' ? 'his' : person.gender === 'female' ? 'her' : 'their';
  const was = he === 'they' ? 'were' : 'was';
  const first = person.firstName || 'This person';
  const full = [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ') || 'This person';
  const nameOf = (id: string | null | undefined) => {
    const p = id ? index.byId.get(id) : undefined;
    return p ? `${p.firstName} ${p.lastName}`.trim() : null;
  };

  const groupNumber = new Map<string, number>();
  sources.forEach((g, i) => groupNumber.set(g.key, i + 1));
  const refsFor = (...evs: (LifeEvent | undefined)[]) => {
    const nums = new Set<number>();
    for (const e of evs) {
      for (const c of e?.citations ?? []) {
        const n = groupNumber.get(citationKey(c));
        if (n) nums.add(n);
      }
    }
    return [...nums].sort((a, b) => a - b);
  };

  const byTag = (tag: string) => events.filter((e) => e.tag === tag);
  const birth = byTag('BIRT')[0];
  const death = byTag('DEAT')[0];
  const gaps: string[] = [];

  // Origins
  const origins: StorySentence[] = [];
  const [fatherId, motherId] = chartParents(index, person.id);
  const parentNames = [nameOf(fatherId), nameOf(motherId)].filter((n): n is string => !!n);
  const childWord = person.gender === 'male' ? 'son' : person.gender === 'female' ? 'daughter' : 'child';
  const when = birth ? datePhrase(rawDateOf(birth)) : '';
  const where = birth?.place ? ` in ${shortPlace(birth.place)}` : '';
  if (when || where) {
    const parents = parentNames.length ? `, the ${childWord} of ${list(parentNames)}` : '';
    origins.push({ text: `${full} ${was} born ${when}${where}${parents}.`.replace(/\s+/g, ' ').replace(' ,', ','), refs: refsFor(birth) });
  } else {
    gaps.push('birth date and place');
    origins.push({
      text: parentNames.length ? `${full} ${was} the ${childWord} of ${list(parentNames)}.` : `${full}’s origins are not yet recorded in this tree.`,
      refs: [],
    });
  }
  if (!parentNames.length) gaps.push('parents');
  const siblings = siblingsOf(index, person.id);
  if (siblings.length > 0) {
    origins.push({ text: `${cap(he)} ${was} one of ${siblings.length + 1} children in the family.`, refs: [] });
  }
  for (const e of [...byTag('CHR'), ...byTag('BAPM')].slice(0, 1)) {
    const phrase = datePhrase(rawDateOf(e));
    if (phrase || e.place) {
      origins.push({ text: `${cap(he)} ${was} ${e.tag === 'CHR' ? 'christened' : 'baptized'} ${phrase}${e.place ? ` in ${shortPlace(e.place)}` : ''}.`.replace(/\s+/g, ' '), refs: refsFor(e) });
    }
  }

  // Life: work, homes, migration, marriages and children
  const life: StorySentence[] = [];
  const occupations = byTag('OCCU').filter((e) => e.value?.trim());
  if (occupations.length) {
    const seen = new Set<string>();
    const parts: string[] = [];
    for (const e of occupations) {
      const job = e.value!.trim();
      if (seen.has(job.toLowerCase())) continue;
      seen.add(job.toLowerCase());
      const year = yearOf(rawDateOf(e));
      parts.push(`${article(job)} ${job.toLowerCase()}${year ? ` (${year})` : ''}`);
    }
    life.push({ text: `${cap(he)} worked as ${list(parts.slice(0, 4))}.`, refs: refsFor(...occupations) });
  }

  for (const e of [...byTag('EMIG'), ...byTag('IMMI'), ...byTag('NATU')]) {
    const phrase = datePhrase(rawDateOf(e));
    const verb = e.tag === 'EMIG' ? 'emigrated' : e.tag === 'IMMI' ? 'immigrated' : `${was} naturalized`;
    const place = e.place ? (e.tag === 'NATU' ? ` in ${shortPlace(e.place)}` : ` ${e.tag === 'EMIG' ? 'from' : 'to'} ${shortPlace(e.place)}`) : '';
    life.push({ text: `${cap(he)} ${verb}${place}${phrase ? ` ${phrase}` : ''}.`, refs: refsFor(e) });
  }

  const homes = [...byTag('RESI'), ...byTag('CENS')].filter((e) => e.place);
  if (homes.length) {
    const byPlace = new Map<string, { years: string[]; events: LifeEvent[] }>();
    for (const e of homes) {
      const key = shortPlace(e.place!);
      const entry = byPlace.get(key) ?? { years: [], events: [] };
      const y = yearOf(rawDateOf(e));
      if (y && !entry.years.includes(y)) entry.years.push(y);
      entry.events.push(e);
      byPlace.set(key, entry);
    }
    const parts = [...byPlace.entries()].slice(0, 5).map(([place, v]) => `${place}${v.years.length ? ` (${v.years.join(', ')})` : ''}`);
    life.push({ text: `Records place ${person.gender === 'male' ? 'him' : person.gender === 'female' ? 'her' : 'them'} in ${list(parts)}.`, refs: refsFor(...homes) });
  }

  for (const e of byTag('_MILT')) {
    const phrase = datePhrase(rawDateOf(e));
    life.push({ text: `${cap(he)} served in the military${phrase ? ` ${phrase}` : ''}${e.place ? ` (${shortPlace(e.place)})` : ''}.`, refs: refsFor(e) });
  }

  const spouses = index.spouses.get(person.id) ?? [];
  const isStepChild = (childId: string) =>
    (index.parents.get(childId) ?? []).some((l) => l.id === person.id && l.pedigree === 'step');
  const stepKids: string[] = [];
  for (const spouseId of spouses) {
    const spouseName = nameOf(spouseId);
    if (!spouseName) continue;
    const marriage = events.find((e) => e.tag === 'MARR' && e.relatedPersonId === spouseId);
    if (marriage) {
      const phrase = datePhrase(rawDateOf(marriage));
      const age = marriage.age ? `, at ${marriage.age.replace('Age ~', 'about age ').replace('Age ', 'age ')}` : '';
      life.push({ text: `${cap(phrase ? `${phrase}, ${he}` : he)} married ${spouseName}${marriage.place ? ` in ${shortPlace(marriage.place)}` : ''}${age}.`, refs: refsFor(marriage) });
    } else {
      life.push({ text: `${cap(he)} ${he === 'they' ? 'were' : 'was'} partnered with ${spouseName}.`, refs: [] });
    }
    const all = childrenWith(index, person.id, spouseId);
    stepKids.push(...all.filter(isStepChild));
    const kids = all.filter((k) => !isStepChild(k));
    if (kids.length) life.push({ text: `Together they had ${kids.length === 1 ? 'one child' : `${kids.length} children`}: ${childList(index, kids)}.`, refs: [] });
    const divorce = events.find((e) => e.tag === 'DIV' && e.relatedPersonId === spouseId);
    if (divorce) life.push({ text: `They divorced ${datePhrase(rawDateOf(divorce))}.`.replace(' .', '.'), refs: refsFor(divorce) });
    const spouseDeath = events.find((e) => e.tag === 'SPOUSE_DEATH' && e.relatedPersonId === spouseId);
    if (spouseDeath) life.push({ text: `${cap(spouseName)} died ${datePhrase(rawDateOf(spouseDeath))}.`.replace(' .', '.'), refs: [] });
  }
  const solo = childrenWith(index, person.id, null);
  stepKids.push(...solo.filter(isStepChild));
  const soloKids = solo.filter((k) => !isStepChild(k));
  if (soloKids.length) {
    life.push({ text: `${cap(his)} ${soloKids.length === 1 ? 'child was' : 'children were'} ${childList(index, soloKids)}.`, refs: [] });
  }
  if (stepKids.length) {
    const role = person.gender === 'male' ? 'stepfather' : person.gender === 'female' ? 'stepmother' : 'step-parent';
    life.push({ text: `${cap(he)} ${was} also ${role} to ${childList(index, [...new Set(stepKids)])}.`, refs: [] });
  }

  // Death
  const end: StorySentence[] = [];
  if (death) {
    const phrase = datePhrase(rawDateOf(death));
    const age = death.age ? `, at ${death.age.replace('Age ~', 'about age ').replace('Age ', 'age ')}` : '';
    end.push({ text: `${cap(he)} died ${phrase}${death.place ? ` in ${shortPlace(death.place)}` : ''}${age}.`.replace(/\s+/g, ' ').replace(' .', '.').replace(' ,', ','), refs: refsFor(death) });
    if (death.description?.startsWith('Cause: ')) end.push({ text: `The recorded cause was ${death.description.slice(7).toLowerCase()}.`, refs: refsFor(death) });
  } else if (!person.isLiving && person.firstName !== 'Living') {
    gaps.push('death');
  }
  const burial = byTag('BURI')[0] ?? byTag('CREM')[0];
  if (burial && (burial.place || burial.date)) {
    end.push({ text: `${cap(he)} ${was} ${burial.tag === 'CREM' ? 'cremated' : 'buried'}${burial.place ? ` in ${shortPlace(burial.place)}` : ''}${burial.date ? ` ${datePhrase(rawDateOf(burial))}` : ''}.`.replace(' .', '.'), refs: refsFor(burial) });
  }
  if (sources.length === 0) gaps.push('sources');

  const paragraphs = [origins, life, end].filter((p) => p.length > 0);
  // Keep the first name short after the opening sentence.
  for (const para of paragraphs.slice(1)) {
    if (para[0] && para[0].text.startsWith(cap(he)) && he !== 'they') para[0].text = para[0].text.replace(cap(he), first);
  }
  return { paragraphs, gaps };
}

function citationKey(c: PersonCitation): string {
  return c.sourceId ?? c.sourceTitle ?? 'Untitled source';
}

function rawDateOf(e: LifeEvent): string | undefined {
  return e.rawDate;
}

function childList(index: FamilyIndex, ids: string[]): string {
  const names = ids.map((id) => {
    const c = index.byId.get(id);
    if (!c) return null;
    const y = birthYearOf(c);
    return `${c.firstName}${y !== null ? ` (b. ${y})` : ''}`;
  }).filter((n): n is string => !!n);
  return list(names.length > 8 ? [...names.slice(0, 8), `${names.length - 8} more`] : names);
}

/** Plain-text version with [n] markers and a numbered source list, for copying. */
export function lifeStoryToText(story: LifeStory, sources: SourceGroup[]): string {
  const body = story.paragraphs
    .map((p) => p.map((s) => `${s.text}${s.refs.length ? ` [${s.refs.join(', ')}]` : ''}`).join(' '))
    .join('\n\n');
  const used = new Set(story.paragraphs.flat().flatMap((s) => s.refs));
  const notes = sources
    .map((g, i) => ({ n: i + 1, title: g.title }))
    .filter((s) => used.has(s.n))
    .map((s) => `[${s.n}] ${s.title}`);
  return notes.length ? `${body}\n\nSources\n${notes.join('\n')}` : body;
}
