import { describe, expect, it } from 'vitest';
import { EMPTY_GENEALOGY } from '@/lib/types/genealogy';
import { planFill, planUnfill, type ProfileValues } from './fill';
import { foldJournal, type JournalEntry } from './journal';
import { mayBeLiving } from './drafts';

const blank: ProfileValues = { birthDate: null, birthDateText: null, birthPlace: null, deathDate: null, deathDateText: null, deathPlace: null, bio: null, profilePhotoUrl: null, places: [] };
const entry = (seq: number, more: Partial<JournalEntry>): JournalEntry => ({ runId: 'r1', seq, k: 'step', ...more });

describe('research journal', () => {
  it('rebuilds the queue from what was added and finished, in any load order', () => {
    const state = foldJournal([
      entry(3, { done: ['search:b'], todo: [{ kind: 'lineage', personId: 'b', gen: 1, ext: 'wd:Q2' }] }),
      entry(1, { k: 'start', startPersonId: 'a', todo: [{ kind: 'search', personId: 'a', gen: 0 }, { kind: 'search', personId: 'b', gen: 1 }] }),
      entry(4, { todo: [{ kind: 'search', personId: 'b', gen: 1 }] }),
    ]);
    expect(state.latest?.pending.map((w) => `${w.kind}:${w.personId}`)).toEqual(['search:a', 'lineage:b']);
  });
  it('forgets people and identities of an undone run but remembers rejections', () => {
    const add = { id: 'p1', name: 'Asa', life: '', gen: 1, ext: 'wd:Q1', confidence: 'good' as const, why: '' };
    const state = foldJournal([
      entry(1, { k: 'start', startPersonId: 'a' }),
      entry(2, { adds: [add], links: [{ personId: 'p1', ext: 'wd:Q1' }], resolved: [{ id: 'same:a:wd:Q9', accepted: false }] }),
      entry(3, { k: 'undone' }),
    ]);
    expect(state.added.size).toBe(0);
    expect(state.links.has('p1')).toBe(false);
    expect(state.rejected.has('same:a:wd:Q9')).toBe(true);
  });
});

describe('filling in existing people', () => {
  const cite = { sourceId: 'research-wikidata', sourceTitle: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q1' };
  const draft = {
    birthDateText: '3 MAY 1801', birthPlace: 'Elmcroft', deathPlace: 'Dayton', places: ['Elmcroft'], citations: [cite],
    facts: [{ id: 'f1', tag: 'BIRT', date: '3 MAY 1801', citations: [cite] }, { id: 'f2', tag: 'OCCU', value: 'Cooper', citations: [cite] }],
  };
  it('fills blanks and can be reversed exactly', () => {
    const { profile, genealogy, filled } = planFill('p', blank, EMPTY_GENEALOGY, draft);
    expect(profile).toMatchObject({ birthDateText: '3 MAY 1801', birthPlace: 'Elmcroft', deathPlace: 'Dayton' });
    expect(genealogy?.facts).toHaveLength(2);
    const back = planUnfill({ ...blank, ...profile }, genealogy, filled);
    expect({ ...blank, ...profile, ...back.profile }).toEqual(blank);
    expect(back.genealogy).toEqual(EMPTY_GENEALOGY);
  });
  it('never replaces a value or credits a source with a different date', () => {
    const mine = { ...blank, birthDate: new Date(1799, 0, 1), birthPlace: 'My note' };
    const { profile, genealogy } = planFill('p', mine, EMPTY_GENEALOGY, draft);
    expect(profile).not.toHaveProperty('birthDate');
    expect(profile).not.toHaveProperty('birthPlace');
    expect(genealogy?.facts.map((f) => f.tag)).toEqual(['OCCU']);
  });
  it('adds a dated birth beside one that only names the place, so the date keeps its source', () => {
    const placeOnly = { ...EMPTY_GENEALOGY, facts: [{ id: 'f0', tag: 'BIRT', place: 'Elmcroft', citations: [cite] }] };
    const { profile, genealogy, filled } = planFill('p', { ...blank, birthPlace: 'Elmcroft' }, placeOnly, draft);
    expect(profile.birthDateText).toBe('3 MAY 1801');
    expect(genealogy?.facts.map((f) => f.id)).toEqual(['f0', 'f1', 'f2']);
    expect(planUnfill({ ...blank, birthPlace: 'Elmcroft', ...profile }, genealogy, filled).genealogy?.facts.map((f) => f.id)).toEqual(['f0']);
  });
  it('keeps what the user changed afterwards when undoing', () => {
    const { profile, genealogy, filled } = planFill('p', blank, EMPTY_GENEALOGY, draft);
    const back = planUnfill({ ...blank, ...profile, birthPlace: 'Corrected by me' }, genealogy, filled);
    expect(back.profile).not.toHaveProperty('birthPlace');
    expect(back.profile).toMatchObject({ birthDate: null, deathPlace: null });
  });
});

describe('mayBeLiving', () => {
  const now = new Date(2026, 5, 1);
  it('assumes living unless something shows otherwise', () => {
    expect(mayBeLiving({ hasDeath: false }, null, now)).toBe(true);
    expect(mayBeLiving({ hasDeath: false, birth: { year: 1930 } }, null, now)).toBe(true);
    expect(mayBeLiving({ hasDeath: false, birth: { year: 1900 } }, null, now)).toBe(false);
    expect(mayBeLiving({ hasDeath: false }, 1890, now)).toBe(false);
    expect(mayBeLiving({ hasDeath: true, birth: { year: 1960 } }, null, now)).toBe(false);
  });
});
