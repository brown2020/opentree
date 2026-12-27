import { describe, expect, it } from 'vitest';
import { childOf, person } from '@/lib/research/testkit';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import type { Person, Relationship } from '@/lib/types';
import { fromFamilySearch } from '@/lib/ai/withheld';
import { buildBrief } from './brief';
import { assessProposal, findingStep, type Assessment, type Proposal } from './findings';
import { excerpt, quoteAppears } from './sourceText';
import { readSource } from './testkit';
import type { ReadSource } from './types';

const asa = person('asa', 'Asa', 'Fennimore', { gender: 'male', birthDateText: '1850', deathDateText: '1910' });
const TEXT = 'Asa Fennimore, born at Elmcroft in 1850, was the son of Joel Fennimore, born 1820, and his wife Comfort Quillon. His daughter Pearl Fennimore was born in 1955.';

function assess(proposal: Partial<Proposal>, { sources = [readSource('S1', 'https://history.example.org/a', TEXT)], people = [asa], rels = [] as Relationship[] }: { sources?: ReadSource[]; people?: Person[]; rels?: Relationship[] } = {}): Assessment {
  return assessProposal(
    { about: 'T1', relation: 'father', person: { given: 'Joel', surname: 'Fennimore', sex: 'male' }, facts: [{ tag: 'BIRT', date: '1820', evidence: [0] }], evidence: [{ source: 'S1', quote: 'Asa Fennimore, born at Elmcroft in 1850, was the son of Joel Fennimore, born 1820' }], reasoning: 'Named.', ...proposal },
    { index: buildFamilyIndex(people, rels), refs: new Map(people.map((p, i) => [`T${i + 1}`, p.id])), sources: new Map(sources.map((s) => [s.id, s])), gen: 0, removed: new Set(), dismissed: new Set(), now: new Date('2026-01-01') },
  );
}
const ok = (a: Assessment) => { if (!a.ok) throw new Error(a.message); return a; };

describe('quotes', () => {
  it('matches across line breaks, accents and typographic marks, but not changed words', () => {
    expect(quoteAppears('Fran\u00e7ois  Dub\u00e9, n\u00e9\nle 3 mai 1799', 'François Dubé, né le 3 mai 1799')).toBe(true);
    expect(quoteAppears('the “old” mill at Elmcroft', 'the "old" mill at Elmcroft')).toBe(true);
    expect(quoteAppears(TEXT, 'was the son of Noel Fennimore, born 1820')).toBe(false);
  });
  it('is not satisfied by a scrap or by words from two separate passages', () => {
    expect(quoteAppears(TEXT, 'the son')).toBe(false);
    const parts = excerpt(`Asa Fennimore lived here. ${'x '.repeat(9000)} Joel Fennimore was his neighbour.`, { find: ['Fennimore'], maxChars: 4000 }).text;
    expect(quoteAppears(parts, 'Asa Fennimore lived here. Joel Fennimore was his neighbour.')).toBe(false);
  });
});

describe('checking a proposal', () => {
  it('accepts a relative the source names, with only the details it states', () => {
    const { finding, cap } = ok(assess({ facts: [{ tag: 'BIRT', date: '1820', evidence: [0] }, { tag: 'DEAT', date: '1899', evidence: [0] }, { tag: 'RESI', place: 'Boston, Massachusetts', evidence: [0] }] }));
    expect(cap).toBe('confirmed');
    expect(finding.person).toMatchObject({ given: 'Joel', birthDate: '1820' });
    expect(finding.facts.find((f) => f.tag === 'DEAT')?.date).toBeUndefined();
    expect(finding.facts.some((f) => f.tag === 'RESI')).toBe(false);
  });

  it('is less sure when one source does not name both people together', () => {
    expect(ok(assess({ evidence: [{ source: 'S1', quote: 'was the son of Joel Fennimore, born 1820' }] })).cap).toBe('probable');
  });

  it('refuses names, sources, and people that are not there', () => {
    expect(assess({ evidence: [{ source: 'S9', quote: 'was the son of Joel Fennimore' }] }).ok).toBe(false);
    expect(assess({ about: 'T7' }).ok).toBe(false);
    expect(assess({ person: { given: 'Obadiah', surname: 'Fennimore', sex: 'male' } }).ok).toBe(false);
    expect(assess({ person: { given: 'Joel', surname: 'Smithers', sex: 'male' } }).ok).toBe(false);
  });

  it('refuses anyone who could be living', () => {
    const result = assess({ relation: 'child', person: { given: 'Pearl', surname: 'Fennimore', sex: 'female' }, facts: [{ tag: 'BIRT', date: '1955', evidence: [0] }], evidence: [{ source: 'S1', quote: 'His daughter Pearl Fennimore was born in 1955' }] });
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.message).toMatch(/living/);
  });

  it('refuses impossible parents and people who would be their own ancestors', () => {
    const young = readSource('S1', 'https://history.example.org/a', 'Asa Fennimore, son of Joel Fennimore, born 1846.');
    expect(assess({ facts: [{ tag: 'BIRT', date: '1846', evidence: [0] }], evidence: [{ source: 'S1', quote: 'Asa Fennimore, son of Joel Fennimore, born 1846' }] }, { sources: [young] }).ok).toBe(false);
    const joel = person('joel', 'Joel', 'Fennimore', { gender: 'male', birthDateText: '1820', deathDateText: '1889' });
    const loop = assess({ relation: 'child', evidence: [{ source: 'S1', quote: 'was the son of Joel Fennimore, born 1820' }] }, { people: [asa, joel], rels: [childOf('joel', 'asa')] });
    expect(loop.ok).toBe(false);
  });

  it('never takes a family tree site or a search excerpt as proof on its own', () => {
    const quote = 'Asa Fennimore, born at Elmcroft in 1850, was the son of Joel Fennimore, born 1820';
    expect(ok(assess({ evidence: [{ source: 'S1', quote }] }, { sources: [readSource('S1', 'https://www.wikitree.com/wiki/F-1', TEXT)] })).cap).toBe('probable');
    expect(ok(assess({ evidence: [{ source: 'S1', quote }] }, { sources: [readSource('S1', 'https://history.example.org/a', TEXT, 'excerpt')] })).cap).toBe('probable');
  });

  it('recognizes a relative who is already there and only adds to them', () => {
    const joel = person('joel', 'Joel', 'Fennimore', { gender: 'male', deathDateText: '1889' });
    const { finding, placement } = ok(assess({}, { people: [asa, joel], rels: [childOf('joel', 'asa')] }));
    expect(placement.existingId).toBe('joel');
    const { step } = findingStep({ ...finding, grade: 'confirmed', check: '' }, placement, { runId: 'r', seq: 1, userId: 'u' });
    expect(step.create).toEqual([]);
    expect(step.fill[0].personId).toBe('joel');
  });

  it('recognizes relatives another branch has already added', () => {
    const wife = person('wife', 'Comfort', 'Quillon', { gender: 'female', birthDateText: '1822', deathDateText: '1891' });
    const joel = person('joel', 'Joel', 'Fennimore', { gender: 'male', deathDateText: '1889' });
    const married = { id: 'm', type: 'spouse', person1Id: 'joel', person2Id: 'wife' } as Relationship;
    // The mother is there with her husband: he is the father.
    expect(ok(assess({}, { people: [asa, wife, joel], rels: [childOf('wife', 'asa'), married] }))).toMatchObject({ cap: 'confirmed', placement: { existingId: 'joel' } });
    // A brother's father is the father.
    const hugh = person('hugh', 'Hugh', 'Fennimore', { gender: 'male', birthDateText: '1853', deathDateText: '1900' });
    expect(ok(assess({}, { people: [asa, wife, hugh, joel], rels: [childOf('wife', 'asa'), childOf('wife', 'hugh'), childOf('joel', 'hugh')] })).placement.existingId).toBe('joel');
    // A wife's child is a child, unless born years apart: names were given again.
    const asChild = { about: 'T1', relation: 'child' as const, person: { given: 'Asa', surname: 'Fennimore', sex: 'male' as const }, facts: [{ tag: 'BIRT' as const, date: '1850', evidence: [0] }] };
    expect(ok(assess(asChild, { people: [joel, wife, asa], rels: [married, childOf('wife', 'asa')] })).placement.existingId).toBe('asa');
    const elder = person('elder', 'Asa', 'Fennimore', { gender: 'male', birthDateText: '1846', deathDateText: '1847' });
    expect(ok(assess(asChild, { people: [joel, wife, elder], rels: [married, childOf('wife', 'elder')] })).placement.existingId).toBeUndefined();
  });

  it('reads "before" and "after" as limits, not as the year itself', () => {
    const wife = person('wife', 'Comfort', 'Quillon', { gender: 'female', birthDateText: 'BEF 1840', deathDateText: 'AFT 1845' });
    const joel = person('joel', 'Joel', 'Fennimore', { gender: 'male', birthDateText: '1805', deathDateText: '1889' });
    const asSpouse = { about: 'T1', relation: 'spouse' as const, person: { given: 'Joel', surname: 'Fennimore', sex: 'male' as const }, facts: [{ tag: 'BIRT' as const, date: 'BEF 1830', evidence: [0] }] };
    const text = 'Joel Fennimore, born before 1830, married Comfort Quillon';
    const asked = (people: ReturnType<typeof person>[], rels: Relationship[]) => ok(assess({ ...asSpouse, evidence: [{ source: 'S1', quote: text }] }, { people, rels, sources: [readSource('S1', 'https://history.example.org/a', text)] }));
    const found = asked([wife, joel, asa], [childOf('wife', 'asa'), childOf('joel', 'asa')]);
    expect(found.placement.existingId).toBe('joel');
    expect(found.finding.conflicts).toEqual([]);
    const late = person('joel', 'Joel', 'Fennimore', { gender: 'male', birthDateText: '1838', deathDateText: '1889' });
    expect(asked([wife, late], [{ id: 'm', type: 'spouse', person1Id: 'wife', person2Id: 'joel' } as Relationship]).finding.conflicts[0]).toMatch(/1838.*BEF 1830/);
    // Her child was born after 1845, the last time she is known to have lived; that is possible.
    const child = { about: 'T1', relation: 'child' as const, person: { given: 'Asa', surname: 'Fennimore', sex: 'male' as const }, facts: [{ tag: 'BIRT' as const, date: '1850', evidence: [0] }], evidence: [{ source: 'S1', quote: 'Asa Fennimore, son of Comfort Quillon, born 1850' }] };
    expect(assess(child, { people: [wife], sources: [readSource('S1', 'https://history.example.org/a', 'Asa Fennimore, son of Comfort Quillon, born 1850, died 1910')] })).toMatchObject({ ok: true });
  });

  it('counts each book in a library as its own witness, and two scans of one book as one', () => {
    const quote = 'Asa Fennimore, born at Elmcroft in 1850, was the son of Joel Fennimore, born 1820';
    const book = (id: string, title: string) => ({ ...readSource(id, `https://archive.org/stream/${id}`, TEXT, 'excerpt'), title });
    const cap = (a: string, b: string) => ok(assess({ evidence: [{ source: 'S1', quote }, { source: 'S2', quote }] }, { sources: [book('S1', a), book('S2', b)] })).cap;
    expect(cap('History of the town of Elmcroft', 'Full text of "Fennimore genealogy"')).toBe('confirmed');
    expect(cap('History of the town of Elmcroft', 'Full text of "History of the Town of Elmcroft"')).toBe('probable');
  });

  it('takes a family entry as naming them together, but not two far passages', () => {
    const evidence = [{ source: 'S1', quote: 'Joel Fennimore, a miller, married Comfort Quillon' }, { source: 'S1', quote: 'Children: Asa, b. 1850' }];
    const cap = (between: string) => ok(assess({ facts: [], evidence }, { sources: [readSource('S1', 'https://history.example.org/a', `Joel Fennimore, a miller, married Comfort Quillon. ${between} Children: Asa, b. 1850; Hugh.`)] })).cap;
    expect(cap('He built the mill.')).toBe('confirmed');
    expect(cap('Other families of the town. '.repeat(200))).toBe('probable');
  });

  it('flags a date that disagrees with the tree instead of replacing it', () => {
    const { finding, cap } = ok(assess({ relation: 'facts', person: undefined, facts: [{ tag: 'BIRT', date: '1850', evidence: [0] }], evidence: [{ source: 'S1', quote: 'Asa Fennimore, born at Elmcroft in 1850' }] }, { people: [person('asa', 'Asa', 'Fennimore', { gender: 'male', birthDateText: '1842', deathDateText: '1910' })] }));
    expect(cap).toBe('probable');
    expect(finding.conflicts[0]).toMatch(/1842.*1850/);
  });
});

describe('what the model is told', () => {
  it('leaves out living relatives and everything from FamilySearch', () => {
    const people = [asa, person('kid', 'Wilhelmina', 'Fennimore', { isLiving: true }), person('r-fs-1', 'Barnabas', 'Fennimore', { gender: 'male', birthDateText: '1815', deathDateText: '1880' })];
    const brief = buildBrief({ index: buildFamilyIndex(people, [childOf('asa', 'kid'), childOf('r-fs-1', 'asa')]), subjectId: 'asa', genealogy: new Map() })!;
    expect(brief.text).toContain('Asa Fennimore');
    expect(brief.text).not.toMatch(/Wilhelmina|Barnabas/);
    expect(brief.withheld).toBe(2);
    expect(buildBrief({ index: buildFamilyIndex(people, []), subjectId: 'kid', genealogy: new Map() })).toBeNull();
    expect(fromFamilySearch({ id: 'x' }, { names: [], facts: [], notes: [], media: [], tags: [], citations: [{ sourceTitle: 'Tree', url: 'https://www.familysearch.org/ark:/1' }] } as never)).toBe(true);
  });
});
