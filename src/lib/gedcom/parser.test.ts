import { describe, expect, it } from 'vitest';
import { lexGedcom, formatLine } from './lexer';
import { parseGedcomDocument } from './parser';
import { buildImportPlan } from './importPlan';
import { inferLivingStatus } from './living';

const ANCESTRY_SAMPLE = [
  '\ufeff0 HEAD',
  '1 SOUR Ancestry.com Family Trees',
  '2 VERS 2024.11',
  '1 GEDC',
  '2 VERS 5.5.1',
  '1 CHAR UTF-8',
  '1 _TREE Brown Family Tree',
  '2 RIN 180123456',
  '0 @I1@ INDI',
  '1 NAME John William /Brown/ Jr.',
  '2 GIVN John William',
  '2 SURN Brown',
  '1 NAME Jack /Brown/',
  '2 TYPE aka',
  '1 SEX M',
  '1 BIRT',
  '2 DATE ABT 1850',
  '2 PLAC Cork, County Cork, Ireland',
  '2 SOUR @S-2100843417@',
  '3 PAGE Year: 1850; Roll: M432_123',
  '3 _APID 1,8054::12345678',
  '3 DATA',
  '4 TEXT Household of John Brown',
  '1 RESI',
  '2 DATE BET 1870 AND 1875',
  '2 PLAC Boston, Suffolk, Massachusetts, USA',
  '1 DEAT',
  '2 DATE 3 FEB 1920',
  '2 CAUS Influenza',
  '1 NOTE @N1@',
  '1 OBJE @O1@',
  '1 _PHOTO @O1@',
  '1 _MTTAG @T1@',
  '1 _UID 0A1B2C3D',
  '1 FAMS @F1@',
  '1 FAMS @F2@',
  '0 @I2@ INDI',
  '1 NAME Mary /Kelly/',
  '1 SEX F',
  '1 DEAT Y',
  '1 FAMS @F1@',
  '0 @I3@ INDI',
  '1 NAME Ann /Brown/',
  '1 SEX F',
  '1 BIRT',
  '2 DATE 1878',
  '1 FAMC @F1@',
  '0 @I4@ INDI',
  '1 NAME Peter /Walsh/',
  '1 SEX M',
  '1 BIRT',
  '2 DATE 1880',
  '1 FAMC @F2@',
  '2 PEDI adopted',
  '0 @I5@ INDI',
  '1 NAME Sarah /Walsh/',
  '1 SEX F',
  '1 FAMS @F2@',
  '0 @I6@ INDI',
  '1 NAME Living /Brown/',
  '1 SEX M',
  '1 BIRT',
  '2 DATE 1990',
  '1 FAMC @F1@',
  '0 @F1@ FAM',
  '1 HUSB @I1@',
  '1 WIFE @I2@',
  '1 MARR',
  '2 DATE BEF 1878',
  '2 PLAC Boston, Suffolk, Massachusetts, USA',
  '1 CHIL @I3@',
  '1 CHIL @I6@',
  '0 @F2@ FAM',
  '1 HUSB @I1@',
  '1 WIFE @I5@',
  '1 CHIL @I4@',
  '2 _FREL Step',
  '2 _MREL Natural',
  '0 @S-2100843417@ SOUR',
  '1 TITL 1850 United States Federal Census',
  '1 AUTH Ancestry.com',
  '1 REPO @R1@',
  '0 @R1@ REPO',
  '1 NAME Ancestry.com',
  '0 @N1@ NOTE John emigrated in 1868',
  '1 CONT and worked on the railroad',
  '1 CONC  for twenty years.',
  '0 @O1@ OBJE',
  '1 FILE https://example.com/john.jpg',
  '2 FORM jpg',
  '2 TITL John portrait',
  '0 @T1@ _MTTAG',
  '1 NAME DNA Match',
  '0 TRLR',
].join('\r\n');

describe('lexGedcom', () => {
  it('builds a node tree, folds CONT/CONC, and tolerates BOM and CRLF', () => {
    const { records, warnings } = lexGedcom(ANCESTRY_SAMPLE);
    expect(warnings).toEqual([]);
    expect(records[0].tag).toBe('HEAD');
    const note = records.find((r) => r.xref === 'N1');
    expect(note?.value).toBe('John emigrated in 1868\nand worked on the railroad for twenty years.');
  });

  it('reports malformed lines without throwing', () => {
    const { records, warnings } = lexGedcom('0 HEAD\nthis is not gedcom\n0 @I1@ INDI\n1 NAME A /B/\n0 TRLR');
    expect(records).toHaveLength(3);
    expect(warnings[0]).toMatch(/Line 2/);
  });

  it('splits long values with CONC without breaking around spaces', () => {
    const long = 'word '.repeat(100).trim();
    const lines = formatLine(1, 'NOTE', long);
    expect(lines.length).toBeGreaterThan(1);
    const rebuilt = lexGedcom(['0 @N1@ NOTE x', ...lines.map((l) => l.replace(/^1 NOTE/, '1 NOTE'))].join('\n'));
    const noteNode = rebuilt.records[0].children[0];
    expect(noteNode.value).toBe(long);
  });
});

describe('parseGedcomDocument', () => {
  const doc = parseGedcomDocument(ANCESTRY_SAMPLE);
  const john = doc.individuals.find((i) => i.xref === 'I1')!;

  it('reads the header including the Ancestry tree name', () => {
    expect(doc.header).toMatchObject({
      sourceSystem: 'Ancestry.com Family Trees',
      gedcomVersion: '5.5.1',
      treeName: 'Brown Family Tree',
    });
  });

  it('reads names, alternate names, facts, and citations with _APID', () => {
    expect(john.names[0]).toMatchObject({ given: 'John William', surname: 'Brown', suffix: 'Jr.' });
    expect(john.names[1]).toMatchObject({ given: 'Jack', type: 'aka' });
    const birth = john.facts.find((f) => f.tag === 'BIRT')!;
    expect(birth).toMatchObject({ date: 'ABT 1850', place: 'Cork, County Cork, Ireland' });
    expect(birth.citations?.[0]).toMatchObject({
      sourceXref: 'S-2100843417',
      title: '1850 United States Federal Census',
      page: 'Year: 1850; Roll: M432_123',
      apid: '1,8054::12345678',
      text: 'Household of John Brown',
    });
    expect(john.facts.find((f) => f.tag === 'DEAT')?.cause).toBe('Influenza');
  });

  it('resolves note records, media records, _PHOTO and _MTTAG', () => {
    expect(john.notes[0]).toContain('railroad for twenty years');
    expect(john.media[0]).toMatchObject({ file: 'https://example.com/john.jpg', title: 'John portrait', primary: true });
    expect(john.tags).toEqual(['DNA Match']);
    expect(john.extra.map((e) => e.t)).toContain('_UID');
  });

  it('reads multiple families, step (_FREL) and adoptive (PEDI) links', () => {
    expect(john.fams).toEqual(['F1', 'F2']);
    const f2 = doc.families.find((f) => f.xref === 'F2')!;
    expect(f2.children[0]).toMatchObject({ xref: 'I4', fatherPedigree: 'step', motherPedigree: 'birth' });
    expect(doc.individuals.find((i) => i.xref === 'I4')!.famc[0].pedigree).toBe('adopted');
    expect(doc.sources[0]).toMatchObject({ title: '1850 United States Federal Census', repository: 'Ancestry.com' });
    expect(doc.customTags._APID).toBe(1);
  });

  it('never throws on garbage', () => {
    expect(() => parseGedcomDocument('\u0000\u0001 nonsense')).not.toThrow();
    expect(parseGedcomDocument('').individuals).toEqual([]);
  });
});

describe('living status and import plan', () => {
  const doc = parseGedcomDocument(ANCESTRY_SAMPLE);
  const now = new Date(2026, 10, 29);

  it('treats people with no death fact born in the last 100 years as living', () => {
    const living = inferLivingStatus(doc, now);
    expect(living.get('I1')).toBe(false); // death fact
    expect(living.get('I2')).toBe(false); // DEAT Y
    expect(living.get('I3')).toBe(false); // born 1878, no death fact
    expect(living.get('I6')).toBe(true); // born 1990
    expect(living.get('I5')).toBe(false); // no dates, but her child was born in 1880
  });

  it('defaults to living when there is no evidence at all', () => {
    const lone = parseGedcomDocument('0 @I1@ INDI\n1 NAME No /Dates/\n0 TRLR');
    expect(inferLivingStatus(lone, now).get('I1')).toBe(true);
  });

  it('maps to OpenTree persons, relationships, and sources', () => {
    const plan = buildImportPlan(doc, now);
    const john = plan.persons.find((p) => p.key === 'I1')!;
    expect(john).toMatchObject({
      firstName: 'John',
      middleName: 'William',
      lastName: 'Brown',
      gender: 'male',
      isLiving: false,
      birthDateText: 'ABT 1850',
      birthPlace: 'Cork, County Cork, Ireland',
      altNames: ['Jack Brown'],
    });
    expect(john.places).toContain('Boston, Suffolk, Massachusetts, USA');
    expect(john.genealogy.facts.find((f) => f.tag === 'BIRT')?.citations?.[0].sourceId).toBe('S-2100843417');

    const spouses = plan.relationships.filter((r) => r.type === 'spouse');
    expect(spouses).toHaveLength(2);
    expect(spouses.find((r) => r.person2Key === 'I2')).toMatchObject({
      marriageDateText: 'BEF 1878',
      marriagePlace: 'Boston, Suffolk, Massachusetts, USA',
    });
    const peter = plan.relationships.filter((r) => r.person2Key === 'I4');
    expect(peter.find((r) => r.person1Key === 'I1')?.pedigree).toBe('step');
    expect(peter.find((r) => r.person1Key === 'I5')?.pedigree).toBeUndefined();
    expect(plan.sources[0]).toMatchObject({ id: 'S-2100843417', repository: 'Ancestry.com' });
    expect(plan.stats).toMatchObject({ people: 6, spouseLinks: 2, approximateDates: 1, dateRanges: 2 });
  });

  it('uses Unknown placeholders for missing names and dedupes links', () => {
    const text = [
      '0 @I1@ INDI', '1 SEX F',
      '0 @I2@ INDI', '1 NAME Bob //',
      '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@',
      '0 @F2@ FAM', '1 HUSB @I2@', '1 CHIL @I1@', '1 CHIL @I404@',
      '0 TRLR',
    ].join('\n');
    const plan = buildImportPlan(parseGedcomDocument(text), now);
    expect(plan.persons[0]).toMatchObject({ firstName: 'Unknown', lastName: 'Unknown' });
    expect(plan.relationships).toHaveLength(1);
    expect(plan.warnings.some((w) => w.includes('not in the file'))).toBe(true);
  });
});

describe('Ancestry 2025 export structures', () => {
  // Invented data in the exact shapes found in a real Ancestry Member Trees 2025.08 export.
  const text = [
    '0 HEAD',
    '1 SOUR Ancestry.com Family Trees',
    '2 NAME Ancestry.com Member Trees',
    '2 VERS 2025.08',
    '2 _TREE Example Family Tree',
    '3 RIN 1',
    '1 CHAR UTF-8',
    '0 @I_1@ INDI',
    '1 NAME Ada /Example/',
    '2 SOUR @S1@',
    '3 _APID 1,1788::1',
    '1 SEX F',
    '2 SOUR @S1@',
    '3 _APID 1,1788::2',
    '1 BIRT',
    '2 DATE 24Oct1824',
    '2 SOUR @S1@',
    '3 DATA',
    '4 WWW https://example.com/clipping/1',
    '1 MARR',
    '2 DATE Bet. 1845–1850',
    '1 NOTE Line one\u2028still line one',
    '1 OBJE @O1@',
    '2 _PRIM Y',
    '2 _CROP',
    '3 _LEFT 0',
    '1 OBJE @O2@',
    '1 _WLNK',
    '2 TITL Obituary',
    '2 NOTE https://example.com/obituary',
    '0 @S1@ SOUR',
    '1 TITL Example Records',
    '1 PUBL Example Publisher',
    '2 DATE 2014',
    '2 PLAC Provo, UT, USA',
    '0 @O1@ OBJE',
    '1 FILE',
    '2 FORM jpg',
    '3 TYPE image',
    '3 _SIZE 0',
    '2 TITL Portrait of Ada',
    '1 DATE 1870',
    '1 PLAC Boston',
    '1 _OID 00000000-0000-0000-0000-000000000001',
    '1 _USER abc',
    '2 _ENCR 1',
    '0 @O2@ OBJE',
    '1 FILE',
    '2 FORM',
    '3 TYPE story',
    '2 TITL Ada’s story',
    '1 _DSCR https://example.com/memorial/1',
    '1 _META <metadataxml><content><line>&lt;p&gt;Ada was born &amp;amp; raised&lt;br&gt;in Boston, near Bj&amp;oslash;rnstad &amp;Aring;s.&lt;/p&gt;</line></content></metadataxml>',
    '0 TRLR',
  ].join('\n');
  const doc = parseGedcomDocument(text);
  const ada = doc.individuals[0];

  it('parses without warnings, including U+2028 inside values', () => {
    expect(doc.warnings).toEqual([]);
    expect(ada.notes[0]).toBe('Line one\u2028still line one');
    expect(doc.header.treeName).toBe('Example Family Tree');
  });

  it('keeps name and sex citations, citation URLs, and source publication details', () => {
    expect(ada.names[0].citations?.[0].apid).toBe('1,1788::1');
    expect(ada.citations.map((c) => c.apid)).toContain('1,1788::2');
    expect(ada.facts.find((f) => f.tag === 'BIRT')?.citations?.[0].url).toBe('https://example.com/clipping/1');
    expect(doc.sources[0].publication).toBe('Example Publisher (Provo, UT, USA, 2014)');
  });

  it('reads person-level MARR, en-dash ranges, and glued dates', () => {
    expect(ada.facts.find((f) => f.tag === 'MARR')?.date).toBe('Bet. 1845–1850');
    const plan = buildImportPlan(doc, new Date(2026, 0, 1));
    expect(plan.stats.unparsedDates).toBe(0);
    expect(plan.persons[0].birthDate?.getFullYear()).toBe(1824);
  });

  it('keeps Ancestry media metadata, stories as text, primary photos, and web links', () => {
    const [photo, story, link] = ada.media;
    expect(photo).toMatchObject({
      xref: 'O1', type: 'image', title: 'Portrait of Ada', date: '1870', place: 'Boston',
      ancestryId: '00000000-0000-0000-0000-000000000001', primary: true,
    });
    expect(photo.file).toBeUndefined();
    expect(story).toMatchObject({ type: 'story', description: 'https://example.com/memorial/1', text: 'Ada was born & raised\nin Boston, near Bjørnstad Ås.' });
    expect(link).toMatchObject({ type: 'link', title: 'Obituary', file: 'https://example.com/obituary' });
  });

  it('reports Ancestry-internal tags it does not import', () => {
    expect(doc.droppedTags).toMatchObject({
      'OBJE._USER': 1,
      'OBJE._USER._ENCR': 1,
      'OBJE.FILE.FORM._SIZE': 1,
      'INDI.OBJE._CROP': 1,
    });
    expect(doc.droppedTags['INDI.NAME.SOUR']).toBeUndefined();
  });
});
