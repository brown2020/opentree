import { describe, expect, it } from 'vitest';
import { parseGedcomDocument } from './parser';
import { buildImportPlan } from './importPlan';
import { exportToGedcom } from './export';
import { generateSyntheticGedcom } from './synthetic';
import { planToRecords } from './testRecords';

const NOW = new Date(2026, 10, 29);
const owner = { tree: { isPublic: false, userId: 'owner' }, userId: 'owner', members: [] };

function roundTrip(text: string, options = owner) {
  const plan = buildImportPlan(parseGedcomDocument(text), NOW);
  const records = planToRecords(plan);
  const exported = exportToGedcom('Round Trip', records.persons, records.relationships, {
    ...options,
    genealogy: records.genealogy,
    sources: records.sources,
    now: NOW,
  });
  const reparsed = parseGedcomDocument(exported);
  return { plan, records, exported, reparsed, replan: buildImportPlan(reparsed, NOW) };
}

describe('exportToGedcom', () => {
  it('round-trips a 3,000-person synthetic tree without losing people, links, or detail', () => {
    const synthetic = generateSyntheticGedcom({ people: 3050, seed: 7, currentYear: 2026 });
    const { plan, reparsed, replan } = roundTrip(synthetic.text);

    expect(reparsed.warnings).toEqual([]);
    expect(reparsed.individuals).toHaveLength(plan.persons.length);
    expect(replan.stats.spouseLinks).toBe(plan.stats.spouseLinks);
    expect(replan.stats.parentLinks).toBe(plan.stats.parentLinks);
    expect(replan.stats.nonBirthParentLinks).toBe(plan.stats.nonBirthParentLinks);
    expect(replan.stats.citations).toBe(plan.stats.citations);
    expect(replan.stats.sources).toBe(plan.stats.sources);
    expect(replan.stats.alternateNames).toBe(plan.stats.alternateNames);
    expect(replan.stats.living).toBe(plan.stats.living);
    expect(replan.stats.approximateDates).toBe(plan.stats.approximateDates);
    expect(replan.stats.dateRanges).toBe(plan.stats.dateRanges);
    expect(reparsed.customTags._APID).toBe(parseGedcomDocument(synthetic.text).customTags._APID);

    const before = plan.persons.map((p) => `${p.firstName}|${p.lastName}|${p.birthDateText}|${p.deathDateText}|${p.places.length}`);
    const after = replan.persons.map((p) => `${p.firstName}|${p.lastName}|${p.birthDateText}|${p.deathDateText}|${p.places.length}`);
    expect(after).toEqual(before);
  });

  it('writes step and adoptive links with PEDI and _FREL/_MREL', () => {
    const text = [
      '0 @I1@ INDI', '1 NAME Dad /A/', '1 SEX M', '1 DEAT Y', '1 FAMS @F1@',
      '0 @I2@ INDI', '1 NAME Mom /B/', '1 SEX F', '1 DEAT Y', '1 FAMS @F1@', '1 FAMS @F2@',
      '0 @I3@ INDI', '1 NAME Step /C/', '1 SEX M', '1 DEAT Y', '1 FAMS @F2@',
      '0 @I4@ INDI', '1 NAME Kid /A/', '1 SEX F', '1 DEAT Y', '1 FAMC @F1@', '1 FAMC @F2@',
      '0 @I5@ INDI', '1 NAME Adoptee /C/', '1 SEX M', '1 DEAT Y', '1 FAMC @F2@', '2 PEDI adopted',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I4@',
      '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I2@', '1 CHIL @I4@', '2 _FREL Step', '2 _MREL Natural', '1 CHIL @I5@',
      '0 TRLR',
    ].join('\n');
    const { exported, replan } = roundTrip(text);
    expect(exported).toContain('2 _FREL Step');
    expect(exported).toContain('2 PEDI adopted');
    const kidLinks = replan.relationships.filter((r) => r.person2Key === 'I4' && r.type === 'parent-child');
    expect(kidLinks).toHaveLength(3);
    expect(kidLinks.find((r) => r.person1Key === 'I3')?.pedigree).toBe('step');
  });

  it('anonymizes living people for viewers', () => {
    const text = [
      '0 @I1@ INDI', '1 NAME Young /Brown/', '1 SEX F', '1 BIRT', '2 DATE 1990', '2 PLAC Boston',
      '1 NOTE secret', '0 TRLR',
    ].join('\n');
    const { exported } = roundTrip(text, {
      tree: { isPublic: true, userId: 'owner' },
      userId: 'viewer',
      members: [],
    });
    expect(exported).toContain('1 NAME Living /Brown/');
    expect(exported).not.toContain('Boston');
    expect(exported).not.toContain('secret');
  });
});
