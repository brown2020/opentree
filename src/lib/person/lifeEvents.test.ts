import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { ancestryRecordUrl, buildLifeEvents, collectSources } from './lifeEvents';

const GED = [
  '0 @I1@ INDI', '1 NAME John /Brown/', '1 SEX M',
  '1 BIRT', '2 DATE 12 MAR 1850', '2 PLAC Cork, Ireland', '2 SOUR @S1@', '3 PAGE p. 4', '3 _APID 1,7602::555',
  '1 RESI', '2 DATE 1880', '2 PLAC Boston', '2 SOUR @S1@', '3 PAGE p. 9',
  '1 OCCU Carpenter', '1 DEAT', '2 DATE ABT 1920', '2 CAUS Influenza',
  '1 FAMS @F1@', '1 FAMC @F0@',
  '0 @I2@ INDI', '1 NAME Mary /Kelly/', '1 SEX F', '1 BIRT', '2 DATE 1855', '1 DEAT', '2 DATE 1910', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Ann /Brown/', '1 SEX F', '1 BIRT', '2 DATE 4 JUL 1878', '1 DEAT', '2 DATE 1950', '1 FAMC @F1@',
  '0 @I4@ INDI', '1 NAME Old /Brown/', '1 SEX M', '1 DEAT', '2 DATE 1840', '1 FAMS @F0@',
  '0 @F0@ FAM', '1 HUSB @I4@', '1 CHIL @I1@',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1876', '2 PLAC Boston', '1 CHIL @I3@',
  '0 @S1@ SOUR', '1 TITL 1880 United States Federal Census',
  '0 TRLR',
].join('\n');

const records = planToRecords(buildImportPlan(parseGedcomDocument(GED), new Date(2026, 10, 29)));
const index = buildFamilyIndex(records.persons, records.relationships);
const john = records.persons.find((p) => p.id === 'I1')!;

describe('buildLifeEvents', () => {
  const events = buildLifeEvents({ person: john, genealogy: records.genealogy.get('I1')!, index, canView: () => true });

  it('merges own facts with family events in date order', () => {
    expect(events.map((e) => e.label)).toEqual([
      'Birth',
      'Marriage to Mary Kelly',
      'Birth of daughter Ann',
      'Residence',
      'Death of wife Mary',
      'Death',
      'Occupation',
    ]);
  });

  it('computes ages and keeps approximate dates readable', () => {
    expect(events.find((e) => e.label === 'Residence')?.age).toBe('Age ~30');
    expect(events.find((e) => e.label === 'Death')).toMatchObject({ date: 'abt. 1920', description: 'Cause: Influenza' });
    expect(events.find((e) => e.label === 'Occupation')?.description).toBe('Carpenter');
  });

  it('skips a parent who died before the person was born', () => {
    expect(events.some((e) => e.label.startsWith('Death of father'))).toBe(false);
  });

  it('hides relatives the viewer may not see', () => {
    const hidden = buildLifeEvents({ person: john, genealogy: null, index, canView: (p) => p.id !== 'I3' });
    expect(hidden.some((e) => e.relatedPersonId === 'I3')).toBe(false);
  });

  it('groups citations by source with the facts they support', () => {
    const sources = collectSources(records.genealogy.get('I1')!, events);
    expect(sources).toHaveLength(1);
    expect(sources[0].title).toBe('1880 United States Federal Census');
    expect(sources[0].citations.map((c) => c.supports)).toEqual([['Birth'], ['Residence']]);
  });
});

describe('ancestryRecordUrl', () => {
  it('builds record links from _APID', () => {
    expect(ancestryRecordUrl('1,7602::555')).toBe('https://www.ancestry.com/discoveryui-content/view/555:7602');
    expect(ancestryRecordUrl('1,7602::0')).toBeNull();
    expect(ancestryRecordUrl('garbage')).toBeNull();
  });
});
