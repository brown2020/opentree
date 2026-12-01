import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import { buildFamilyIndex } from '@/lib/tree/familyIndex';
import { buildLifeEvents, collectSources } from './lifeEvents';
import { buildLifeStory, datePhrase, lifeStoryToText } from './lifeStory';

const GED = [
  '0 @I1@ INDI', '1 NAME John William /Brown/', '1 SEX M',
  '1 BIRT', '2 DATE 12 MAR 1850', '2 PLAC Cork, County Cork, Munster, Ireland', '2 SOUR @S2@',
  '1 IMMI', '2 DATE 1870', '2 PLAC Boston, Massachusetts, USA',
  '1 RESI', '2 DATE 1880', '2 PLAC Lowell, Middlesex, Massachusetts, USA', '2 SOUR @S1@', '3 PAGE p. 9',
  '1 CENS', '2 DATE 1900', '2 PLAC Lowell, Middlesex, Massachusetts, USA',
  '1 OCCU Carpenter', '2 DATE 1880', '1 OCCU Mill Overseer', '2 DATE 1900',
  '1 DEAT', '2 DATE ABT 1920', '2 PLAC Lowell, Middlesex, Massachusetts, USA', '2 CAUS Influenza',
  '1 BURI', '2 PLAC St. Patrick Cemetery, Lowell, Massachusetts, USA',
  '1 FAMS @F1@', '1 FAMC @F0@',
  '0 @I2@ INDI', '1 NAME Mary /Kelly/', '1 SEX F', '1 BIRT', '2 DATE 1855', '1 DEAT', '2 DATE 1910', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Ann /Brown/', '1 SEX F', '1 BIRT', '2 DATE 4 JUL 1878', '1 DEAT', '2 DATE 1950', '1 FAMC @F1@',
  '0 @I5@ INDI', '1 NAME Peter /Brown/', '1 SEX M', '1 BIRT', '2 DATE 1881', '1 DEAT', '2 DATE 1960', '1 FAMC @F1@',
  '0 @I4@ INDI', '1 NAME Patrick /Brown/', '1 SEX M', '1 DEAT', '2 DATE 1860', '1 FAMS @F0@',
  '0 @I6@ INDI', '1 NAME Bridget /Brown/', '1 SEX F', '1 FAMC @F0@',
  '0 @F0@ FAM', '1 HUSB @I4@', '1 CHIL @I1@', '1 CHIL @I6@',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1876', '2 PLAC Boston, Suffolk, Massachusetts, USA', '2 SOUR @S3@',
  '1 CHIL @I3@', '1 CHIL @I5@',
  '0 @S1@ SOUR', '1 TITL 1880 United States Federal Census',
  '0 @S2@ SOUR', '1 TITL Ireland, Catholic Parish Registers, 1655-1915',
  '0 @S3@ SOUR', '1 TITL Massachusetts, U.S., Marriage Records, 1840-1915',
  '0 TRLR',
].join('\n');

const records = planToRecords(buildImportPlan(parseGedcomDocument(GED), new Date(2026, 10, 29)));
const index = buildFamilyIndex(records.persons, records.relationships);
const john = records.persons.find((p) => p.id === 'I1')!;
const events = buildLifeEvents({ person: john, genealogy: records.genealogy.get('I1')!, index, canView: () => true });
const sources = collectSources(records.genealogy.get('I1')!, events);
const story = buildLifeStory({ person: john, events, sources, index });
const sentences = story.paragraphs.flat();
const find = (re: RegExp) => sentences.find((s) => re.test(s.text));

describe('datePhrase', () => {
  it('phrases every kind of GEDCOM date', () => {
    expect(datePhrase('12 MAR 1850')).toBe('on 12 Mar 1850');
    expect(datePhrase('MAR 1850')).toBe('in Mar 1850');
    expect(datePhrase('ABT 1850')).toBe('around 1850');
    expect(datePhrase('BEF 1850')).toBe('before 1850');
    expect(datePhrase('BET 1850 AND 1855')).toBe('between 1850 and 1855');
    expect(datePhrase('(sometime in spring)')).toBe('');
    expect(datePhrase(undefined)).toBe('');
  });
});

describe('buildLifeStory', () => {
  it('opens with birth, place, and parents, cited', () => {
    const opening = sentences[0];
    expect(opening.text).toBe('John William Brown was born on 12 Mar 1850 in Cork, Munster, Ireland, the son of Patrick Brown.');
    const n = sources.findIndex((g) => g.title.startsWith('Ireland, Catholic')) + 1;
    expect(opening.refs).toEqual([n]);
    expect(find(/one of 2 children/)).toBeTruthy();
  });

  it('covers work, migration, homes, marriage, children, death, and burial', () => {
    expect(find(/worked as a carpenter \(1880\) and a mill overseer \(1900\)/)).toBeTruthy();
    expect(find(/immigrated to Boston, Massachusetts, USA in 1870/)).toBeTruthy();
    expect(find(/Records place him in Lowell, Massachusetts, USA \(1880, 1900\)/)).toBeTruthy();
    const marriage = find(/married Mary Kelly in Boston, Massachusetts, USA, at about age 26/)!;
    expect(marriage.text.startsWith('In 1876')).toBe(true);
    expect(marriage.refs).toHaveLength(1);
    expect(find(/Together they had 2 children: Ann \(b\. 1878\) and Peter \(b\. 1881\)/)).toBeTruthy();
    expect(find(/Mary Kelly died in 1910/)).toBeTruthy();
    expect(find(/died around 1920 in Lowell, Massachusetts, USA, at about age 70/)).toBeTruthy();
    expect(find(/cause was influenza/)).toBeTruthy();
    expect(find(/buried in St\. Patrick Cemetery, Massachusetts, USA/)).toBeTruthy();
  });

  it('uses the first name to start later paragraphs and never invents facts', () => {
    expect(story.paragraphs[1][0].text.startsWith('John ')).toBe(true);
    expect(sentences.every((s) => !/undefined|null/.test(s.text))).toBe(true);
    expect(story.gaps).toEqual([]);
  });

  it('lists gaps instead of guessing', () => {
    const bridget = records.persons.find((p) => p.id === 'I6')!;
    const e = buildLifeEvents({ person: bridget, genealogy: records.genealogy.get('I6')!, index, canView: () => true });
    const s = buildLifeStory({ person: bridget, events: e, sources: [], index });
    expect(s.paragraphs[0][0].text).toBe('Bridget Brown was the daughter of Patrick Brown.');
    expect(s.gaps).toEqual(['birth date and place', 'death', 'sources']);
  });

  it('names step-children separately from the couple’s own children', () => {
    const ged = [
      '0 @A@ INDI', '1 NAME Tom /Lee/', '1 SEX M',
      '0 @B@ INDI', '1 NAME Ann /Fox/', '1 SEX F',
      '0 @C@ INDI', '1 NAME Kim /Fox/', '1 SEX F',
      '0 @D@ INDI', '1 NAME Sam /Lee/', '1 SEX M',
      '0 @F1@ FAM', '1 HUSB @A@', '1 WIFE @B@', '1 CHIL @C@', '2 _FREL Step', '2 _MREL Natural', '1 CHIL @D@',
      '0 TRLR',
    ].join('\n');
    const r = planToRecords(buildImportPlan(parseGedcomDocument(ged), new Date(2026, 10, 29)));
    const idx = buildFamilyIndex(r.persons, r.relationships);
    const tom = r.persons.find((p) => p.id === 'A')!;
    const e = buildLifeEvents({ person: tom, genealogy: r.genealogy.get('A')!, index: idx, canView: () => true });
    const text = buildLifeStory({ person: tom, events: e, sources: [], index: idx }).paragraphs.flat().map((s) => s.text);
    expect(text).toContain('Together they had one child: Sam.');
    expect(text).toContain('He was also stepfather to Kim.');
  });

  it('exports plain text with numbered sources', () => {
    const text = lifeStoryToText(story, sources);
    expect(text).toMatch(/\[\d\]/);
    expect(text).toMatch(/\nSources\n\[\d\] /);
  });
});
