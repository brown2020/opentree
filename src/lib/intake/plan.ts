import { formatGedcomDateValue, gedcomDateStringYear, parseGedcomDate } from '@/lib/gedcom/date';
import { knownPerson, mayBeLiving, type PersonDraft } from '@/lib/research/drafts';
import { parentRelId, spouseRelId, type RelationshipDraft, type StepWrite } from '@/lib/research/engine';
import { fingerprint, type JournalEntry } from '@/lib/research/journal';
import { scoreMatch } from '@/lib/research/match';
import { givenNameSimilarity } from '@/lib/research/names';
import { checkParent } from '@/lib/research/plausibility';
import { factConflicts } from '@/lib/researcher/findings';
import type { FamilyIndex } from '@/lib/tree/familyIndex';
import type { PersonCitation, PersonFact } from '@/lib/types/genealogy';
import type { Person } from '@/lib/types';
import { KIND_LABEL, type ReadFact, type Reading, type ReadLink, type ReadPerson } from './material';

/** What the family decided about one person in the material. */
export interface PersonChoice {
  ref: string;
  include: boolean;
  /** Someone already in the tree; null adds a new person. */
  matchId: string | null;
  given: string;
  surname: string;
  living: boolean;
}

export const displayGiven = (p: ReadPerson) => p.given || (p.teller ? 'Me' : '');
const factYear = (p: ReadPerson, tag: string) => gedcomDateStringYear(p.facts.find((f) => f.tag === tag)?.date);

/** Unless the material shows otherwise, someone new is treated as living, which keeps them private. */
export function seemsLiving(p: ReadPerson, reading: Reading, now = new Date()): boolean {
  if (p.living === 'no' || p.facts.some((f) => f.tag === 'DEAT' || f.tag === 'BURI')) return false;
  const born = factYear(p, 'BIRT') ?? factYear(p, 'BAPM');
  if (p.living === 'yes') return born === null || born > now.getFullYear() - 110;
  const children = reading.links.filter((l) => l.relation === 'parent' && l.a === p.ref).map((l) => reading.people.find((x) => x.ref === l.b)).filter((x): x is ReadPerson => Boolean(x));
  const childBorn = children.map((c) => factYear(c, 'BIRT')).filter((y): y is number => y !== null);
  return mayBeLiving({ hasDeath: false, birth: born === null ? undefined : { year: born } }, childBorn.length ? Math.min(...childBorn) - 12 : null, now);
}

/** Suggest who in the tree each person is. The family has the last word. */
export function suggestChoices(reading: Reading, index: FamilyIndex, homeId: string | null, now = new Date()): PersonChoice[] {
  const taken = new Set<string>();
  const nameOf = (ref: string) => { const p = reading.people.find((x) => x.ref === ref); return p ? `${p.given} ${p.surname}`.trim() : ''; };
  // A letter of 1933 cannot name someone born in 1951, whatever they are called.
  const written = gedcomDateStringYear(reading.date);
  return reading.people.map((p) => {
    const relatives = reading.links.filter((l) => l.a === p.ref || l.b === p.ref).map((l) => nameOf(l.a === p.ref ? l.b : l.a)).filter(Boolean);
    const scored = [...index.byId.values()].filter((t) => !taken.has(t.id)).map((t) => ({ t, known: knownPerson(t, index) })).filter(({ known }) => written === null || !known.birthYear || known.birthYear <= written + 1).map(({ t, known }) => {
      const surnames = [p.surname, p.marriedName].filter((s): s is string => Boolean(s));
      const results = (surnames.length ? surnames : [t.lastName]).map((surname) => scoreMatch(known, {
        given: p.given, surname, gender: p.gender, birthYear: factYear(p, 'BIRT'), deathYear: factYear(p, 'DEAT'),
        birthPlace: p.facts.find((f) => f.tag === 'BIRT')?.place, deathPlace: p.facts.find((f) => f.tag === 'DEAT')?.place, relatives,
      }));
      // With only a first name, something else has to agree before it counts.
      const best = results.sort((a, b) => b.score - a.score)[0];
      return { id: t.id, score: surnames.length || best.agreements.length ? best.score : 0, clash: best.conflicts.length > 0, exact: givenNameSimilarity(t.firstName, p.given) >= 0.9 };
    }).filter((s) => s.score >= 27 && !s.clash && s.exact).sort((a, b) => b.score - a.score);
    const clear = scored[0] && (scored.length === 1 || scored[0].score - scored[1].score >= 12) ? scored[0].id : null;
    const matchId = clear ?? (p.teller && reading.kind === 'memories' && homeId && !taken.has(homeId) && index.byId.has(homeId) ? homeId : null);
    if (matchId) taken.add(matchId);
    return { ref: p.ref, include: Boolean(matchId || p.given), matchId, given: p.given, surname: p.surname, living: matchId ? index.byId.get(matchId)!.isLiving : seemsLiving(p, reading, now) };
  });
}

export interface IntakeSource { id: string; title: string }

export interface IntakePlan {
  steps: StepWrite[];
  source: IntakeSource;
  /** Tree id of everyone saved, by reference. */
  ids: Map<string, string>;
  /** Links this adds. */
  joined: ReadLink[];
  /** Links that were not added, and why. */
  skipped: string[];
  /** Where the material disagrees with the tree. The tree is left as it is. */
  conflicts: string[];
}

const withoutEmpty = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

/**
 * Turn a reading and the family's choices into tree changes: blanks are
 * filled, nothing is replaced, and every addition cites the paper it came
 * from. Each step is small enough for the security rules to check.
 */
export function planIntake(reading: Reading, choices: PersonChoice[], index: FamilyIndex, run: { runId: string; userId: string; seq: number }): IntakePlan {
  const chosen = new Map(choices.filter((c) => c.include && (c.matchId || c.given.trim())).map((c) => [c.ref, c]));
  const key = fingerprint(`${run.runId}|${reading.title}|${reading.text.slice(0, 500)}|${run.seq}`);
  // Source titles can be read by everyone who can open the tree, so they never carry names.
  const parsed = parseGedcomDate(reading.date);
  const when = parsed?.start || parsed?.end ? formatGedcomDateValue(parsed) : undefined;
  const source: IntakeSource = { id: `family-${key}`, title: `${KIND_LABEL[reading.kind]}${when ? `, ${when}` : ''} (family papers)` };
  const cite = (quote: string): PersonCitation => withoutEmpty({ sourceId: source.id, sourceTitle: source.title, text: quote.slice(0, 900) });
  // Relationships can be read by everyone who can open the tree, so they name the source without its words.
  const citeLink = [withoutEmpty({ sourceId: source.id, sourceTitle: source.title })];
  const ids = new Map([...chosen].map(([ref, c]) => [ref, c.matchId ?? `f-${key}-${ref.toLowerCase().replace(/[^a-z0-9]/g, '')}`]));
  const conflicts: string[] = [];
  const skipped: string[] = [];
  const steps: StepWrite[] = [];
  let seq = run.seq;
  const entry = (change: Partial<JournalEntry>): JournalEntry => ({ k: 'step', runId: run.runId, seq: seq++, userId: run.userId, ...change });

  const nameOf = (ref: string) => { const c = chosen.get(ref)!; const t = c.matchId ? index.byId.get(c.matchId) : null; return t ? `${t.firstName} ${t.lastName}` : `${c.given} ${c.surname}`.trim(); };
  for (const p of reading.people) {
    const choice = chosen.get(p.ref);
    if (!choice) continue;
    const id = ids.get(p.ref)!;
    const facts = p.facts.map((f: ReadFact, i): PersonFact => withoutEmpty({ id: `${key}-${p.ref}-${i}`, tag: f.tag, value: f.value, date: f.date, place: f.place, citations: [cite(f.quote)] }));
    const birth = p.facts.find((f) => f.tag === 'BIRT');
    const death = p.facts.find((f) => f.tag === 'DEAT');
    const draft = {
      birthDateText: birth?.date, birthPlace: birth?.place, deathDateText: death?.date, deathPlace: death?.place,
      places: [...new Set(p.facts.map((f) => f.place).filter((x): x is string => Boolean(x)))], altNames: [], facts, citations: [cite(p.quote || reading.title)], extra: [],
    };
    if (choice.matchId) {
      conflicts.push(...factConflicts(index.byId.get(choice.matchId)!, p.facts).map((c) => c.replace('this source', 'this')));
      steps.push({ requires: [choice.matchId], create: [], relate: [], fill: [{ personId: choice.matchId, draft }], entry: entry({ feed: [{ icon: 'record', text: source.title, personId: choice.matchId }] }) });
    } else {
      const person: PersonDraft = {
        ...draft, id, ext: `family:${key}`, firstName: choice.given.trim().slice(0, 100), lastName: choice.surname.trim().slice(0, 100) || 'Unknown', gender: p.gender, living: choice.living,
        altNames: p.marriedName ? [`${choice.given.trim()} ${p.marriedName}`] : [],
      };
      steps.push({ requires: [], create: [person], relate: [], fill: [], entry: entry({
        // Members who may not see living people's details can read the journal, so it holds no dates for them.
        adds: [{ id, name: nameOf(p.ref), life: '', gen: 0, ext: person.ext, confidence: 'good', why: source.title }], feed: [{ icon: 'person', text: nameOf(p.ref), personId: id }],
      }) });
    }
  }

  const relate = new Map<string, RelationshipDraft>();
  const parentsOf = (id: string) => [...(index.parents.get(id) ?? []).map((x) => x.id), ...[...relate.values()].filter((r) => r.type === 'parent-child' && r.person2Id === id).map((r) => r.person1Id)];
  const connected = (a: string, b: string) => parentsOf(a).includes(b) || parentsOf(b).includes(a) || (index.spouses.get(a) ?? []).includes(b);
  const isAbove = (ancestor: string, id: string, seen = new Set<string>()): boolean => parentsOf(id).some((p) => p === ancestor || (!seen.has(p) && (seen.add(p), isAbove(ancestor, p, seen))));
  const joined: ReadLink[] = [];
  const link = (a: string, b: string, l: ReadLink) => {
    if (connected(a, b)) return;
    const names = `${nameOf(l.a)} and ${nameOf(l.b)}`;
    if (l.relation === 'spouse') {
      const [person1Id, person2Id] = [a, b].sort();
      relate.set(`s${person1Id}${person2Id}`, { id: spouseRelId(a, b), type: 'spouse', person1Id, person2Id, marriageDateText: l.marriageDate, marriagePlace: l.marriagePlace, citations: citeLink, notes: [] });
      joined.push(l);
      return;
    }
    if (isAbove(b, a)) { skipped.push(`${names}: that would make someone their own ancestor.`); return; }
    const parents = parentsOf(b).map((id) => index.byId.get(id)).filter((p): p is Person => Boolean(p));
    const gender = reading.people.find((p) => p.ref === l.a)?.gender;
    if (parents.length >= 2 || (gender !== 'unknown' && parents.some((p) => p.gender === gender))) { skipped.push(`${names}: the tree already has another ${gender === 'female' ? 'mother' : gender === 'male' ? 'father' : 'parent'} for ${nameOf(l.b)}.`); return; }
    const year = (ref: string, tag: 'BIRT' | 'DEAT') => { const p = reading.people.find((x) => x.ref === ref)!; return factYear(p, tag) ?? (chosen.get(ref)!.matchId ? knownPerson(index.byId.get(chosen.get(ref)!.matchId!)!, index)[tag === 'BIRT' ? 'birthYear' : 'deathYear'] : null); };
    const age = checkParent({ childBirth: year(l.b, 'BIRT'), parentBirth: year(l.a, 'BIRT'), parentDeath: year(l.a, 'DEAT'), role: gender === 'female' ? 'mother' : 'father' });
    if (age.verdict === 'impossible') { skipped.push(`${names}: the dates do not fit (${age.reason}).`); return; }
    relate.set(`p${a}${b}`, { id: parentRelId(a, b), type: 'parent-child', person1Id: a, person2Id: b, citations: citeLink, notes: [] });
    joined.push(l);
  };
  const usable = reading.links.filter((l) => chosen.has(l.a) && chosen.has(l.b));
  for (const l of usable.filter((x) => x.relation !== 'sibling')) {
    if (l.sure) link(ids.get(l.a)!, ids.get(l.b)!, l);
    else skipped.push(`${nameOf(l.a)} and ${nameOf(l.b)}: this only suggests how they are related. Link them yourself if you know.`);
  }
  // Brothers and sisters are joined through parents they share; without a known parent there is nothing to join them to.
  for (const l of usable.filter((x) => x.relation === 'sibling' && x.sure)) {
    const [a, b] = [ids.get(l.a)!, ids.get(l.b)!];
    const [pa, pb] = [parentsOf(a), parentsOf(b)];
    if (pa.some((p) => pb.includes(p))) continue;
    const [parents, child] = pa.length && !pb.length ? [pa, b] : pb.length && !pa.length ? [pb, a] : [[], ''];
    if (!parents.length) { skipped.push(`${nameOf(l.a)} and ${nameOf(l.b)} were brothers or sisters. Add a parent they share to join them.`); continue; }
    joined.push(l);
    for (const parent of parents) relate.set(`p${parent}${child}`, { id: parentRelId(parent, child), type: 'parent-child', person1Id: parent, person2Id: child, citations: citeLink, notes: ['Joined as a brother or sister of someone whose parents are known.'] });
  }
  const rels = [...relate.values()];
  for (let i = 0; i < rels.length; i += 4) {
    const part = rels.slice(i, i + 4);
    steps.push({ requires: [...new Set(part.flatMap((r) => [r.person1Id, r.person2Id]))], create: [], relate: part, fill: [], entry: entry({ rels: part.map((r) => r.id) }) });
  }
  return { steps, source, ids, joined, skipped: [...new Set(skipped)], conflicts: [...new Set(conflicts)] };
}
