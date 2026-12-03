import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan } from '@/lib/gedcom/importPlan';
import { planToRecords } from '@/lib/gedcom/testRecords';
import type { AiContextInput } from './context';

export const FIXTURE_NOW = new Date(2026, 11, 3);

/**
 * Synthetic family for AI tests (no real people):
 *   Patrick Brown (d. 1860) ─ John William Brown (1850–abt 1920) + Mary Kelly (1855–1910)
 *     children: Ann Brown (1878–1950); and a living great-grandchild, Zoe Quill (b. 1990),
 *     linked through Ann. John's note names Zoe, which must be scrubbed.
 */
export const FIXTURE_GED = [
  '0 @I1@ INDI', '1 NAME John William /Brown/', '1 SEX M',
  '1 BIRT', '2 DATE 12 MAR 1850', '2 PLAC Cork, County Cork, Ireland', '2 SOUR @S2@', '3 PAGE Baptisms p. 4',
  '1 RESI', '2 DATE 1880', '2 PLAC Lowell, Middlesex, Massachusetts, USA', '2 SOUR @S1@', '3 PAGE ED 12 p. 9',
  '1 OCCU Carpenter', '2 DATE 1880',
  '1 DEAT', '2 DATE ABT 1920', '2 PLAC Lowell, Middlesex, Massachusetts, USA', '2 SOUR @S3@',
  '1 NOTE Family Bible kept by Zoe Quill lists his birth as 1849.',
  '1 FAMS @F1@', '1 FAMC @F0@',
  '0 @I2@ INDI', '1 NAME Mary /Kelly/', '1 SEX F', '1 BIRT', '2 DATE 1855', '1 DEAT', '2 DATE 1910', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Ann /Brown/', '1 SEX F', '1 BIRT', '2 DATE 4 JUL 1878', '1 DEAT', '2 DATE 1950', '1 FAMC @F1@', '1 FAMS @F2@',
  '0 @I4@ INDI', '1 NAME Patrick /Brown/', '1 SEX M', '1 DEAT', '2 DATE 1860', '1 FAMS @F0@',
  '0 @I5@ INDI', '1 NAME Zoe /Quill/', '1 SEX F', '1 BIRT', '2 DATE 14 FEB 1990', '2 PLAC Austin, Travis, Texas, USA', '1 FAMC @F2@',
  '0 @F0@ FAM', '1 HUSB @I4@', '1 CHIL @I1@',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1876', '2 PLAC Boston, Suffolk, Massachusetts, USA', '1 CHIL @I3@',
  '0 @F2@ FAM', '1 WIFE @I3@', '1 CHIL @I5@',
  '0 @S1@ SOUR', '1 TITL 1880 United States Federal Census',
  '0 @S2@ SOUR', '1 TITL Ireland, Catholic Parish Registers, 1655-1915',
  '0 @S3@ SOUR', '1 TITL Ancestry Family Trees',
  '0 TRLR',
].join('\n');

export function fixtureInput(focusId = 'I1'): AiContextInput {
  const r = planToRecords(buildImportPlan(parseGedcomDocument(FIXTURE_GED), FIXTURE_NOW));
  return { focusId, persons: r.persons, genealogy: r.genealogy, relationships: r.relationships, sources: r.sources, now: FIXTURE_NOW };
}
