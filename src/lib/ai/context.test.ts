import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { generateSyntheticGedcom } from '@/lib/gedcom/synthetic';
import { buildAiContext, CONTEXT_LIMITS, LIVING_PLACEHOLDER, makeNameScrubber } from './context';
import { estimateTokens } from './budget';
import { EMPTY_GENEALOGY } from '@/lib/types/genealogy';
import { FIXTURE_NOW, fixtureInput } from './testFixture';

describe('buildAiContext', () => {
  const ctx = buildAiContext(fixtureInput());
  const everything = `${ctx.text}\n${ctx.draftStory}\n${JSON.stringify(ctx.people)}\n${JSON.stringify(ctx.facts)}`;

  it('never sends a living person’s name, dates, places, or ID', () => {
    expect(everything).not.toMatch(/Zoe|Quill/);
    expect(everything).not.toMatch(/1990|Austin|Texas/);
    expect(everything).not.toContain('I5');
    const living = ctx.people.find((p) => p.living)!;
    expect(living).toMatchObject({ label: 'L1', name: LIVING_PLACEHOLDER, personId: undefined });
    expect(living.role).toMatch(/granddaughter/);
    expect(ctx.livingCount).toBe(1);
  });

  it('scrubs living names from other people’s notes', () => {
    expect(ctx.notes[0].text).toBe(`Family Bible kept by ${LIVING_PLACEHOLDER} lists his birth as 1849.`);
  });

  it('leaves out people and details that came from FamilySearch', () => {
    const input = fixtureInput();
    const father = input.persons.find((p) => p.id === ctx.people.find((x) => x.role === 'father')!.personId)!;
    const genealogy = new Map(input.genealogy);
    genealogy.set(father.id, { ...EMPTY_GENEALOGY, citations: [{ sourceTitle: 'Shared tree', url: 'https://www.familysearch.org/tree/person/ABCD-123' }] });
    const without = buildAiContext({ ...input, genealogy });
    expect(without.people.some((p) => p.personId === father.id)).toBe(false);
    expect(without.text).not.toMatch(/familysearch/i);
  });

  it('labels people, facts, and sources with citable IDs', () => {
    expect(ctx.focus).toMatchObject({ label: 'P1', name: 'John William Brown', role: 'focus person', personId: 'I1' });
    expect(ctx.people.map((p) => p.role)).toEqual(expect.arrayContaining(['father', 'wife', 'daughter']));
    const birth = ctx.facts.find((f) => f.label === 'Birth' && f.personLabels[0] === 'P1')!;
    expect(birth).toMatchObject({ id: 'F1', date: '12 Mar 1850', place: 'Cork, County Cork, Ireland' });
    expect(ctx.text).toMatch(/^F1 \[P1\] Birth: 12 Mar 1850; Cork, County Cork, Ireland \| sources: S\d \| evidence: moderate$/m);
    expect(ctx.text).toMatch(/Ancestry Family Trees \(another family tree, not evidence\)/);
    expect(ctx.text).toMatch(/← S\d: Baptisms p\. 4/);
  });

  it('lists each marriage once, under both spouses', () => {
    const marriages = ctx.facts.filter((f) => f.label.startsWith('Marriage'));
    expect(marriages).toHaveLength(1);
    expect(marriages[0].personLabels).toHaveLength(2);
  });

  it('includes a redacted deterministic draft story', () => {
    expect(ctx.draftStory).toMatch(/^John William Brown was born on 12 Mar 1850/);
  });

  it('refuses an unknown focus person', () => {
    expect(() => buildAiContext({ ...fixtureInput(), focusId: 'nope' })).toThrow();
  });

  it('stays within the size budget on a 3,000-person tree', () => {
    const big = planToRecords(buildImportPlan(parseGedcomDocument(generateSyntheticGedcom({ people: 3050, seed: 11 }).text), FIXTURE_NOW));
    const focus = big.persons.find((p) => !p.isLiving && (big.relationships.filter((r) => r.person2Id === p.id).length >= 2))!;
    const t0 = performance.now();
    const c = buildAiContext({ focusId: focus.id, persons: big.persons, genealogy: big.genealogy, relationships: big.relationships, sources: big.sources, now: FIXTURE_NOW });
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(c.people.length).toBeLessThanOrEqual(CONTEXT_LIMITS.maxPeople);
    expect(estimateTokens(c.text)).toBeLessThan(30_000);
    for (const p of c.people.filter((x) => x.living)) expect(p.name).toBe(LIVING_PLACEHOLDER);
  });
});

describe('makeNameScrubber', () => {
  it('replaces full names with and without middle names, case-insensitively, but not partial words', () => {
    const scrub = makeNameScrubber([
      { firstName: 'Zoe', middleName: 'Anne', lastName: 'Quill', maidenName: 'Ray' } as never,
    ]);
    expect(scrub('Zoe Quill, zoe anne quill and Zoe Ray visited; Zoey Quillan did not.')).toBe(
      `${LIVING_PLACEHOLDER}, ${LIVING_PLACEHOLDER} and ${LIVING_PLACEHOLDER} visited; Zoey Quillan did not.`
    );
    expect(makeNameScrubber([])('unchanged')).toBe('unchanged');
  });
});
