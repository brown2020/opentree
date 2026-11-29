import { parseGedcomDocument } from '@/lib/gedcom/parser';
import { buildImportPlan, type ImportPlan, type ImportStats } from '@/lib/gedcom/importPlan';
import { estimateImportWrites } from '@/lib/gedcom/importSize';

export interface GedcomImportSummary {
  personCount: number;
  familyCount: number;
  sampleNames: string[];
  stats: ImportStats;
  warnings: string[];
  sourceSystem: string | null;
  treeName: string | null;
  customTags: [string, number][];
  writes: number;
}

export function formatGedcomPersonName(person: { firstName: string; lastName: string }): string {
  const name = [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
  return name || 'Unknown';
}

export function getGedcomImportSummary(plan: ImportPlan): GedcomImportSummary {
  return {
    personCount: plan.persons.length,
    familyCount: plan.stats.families,
    sampleNames: plan.persons.slice(0, 5).map(formatGedcomPersonName),
    stats: plan.stats,
    warnings: plan.warnings,
    sourceSystem: plan.header.sourceName ?? plan.header.sourceSystem ?? null,
    treeName: plan.header.treeName ?? null,
    customTags: Object.entries(plan.customTags).sort((a, b) => b[1] - a[1]),
    writes: estimateImportWrites(plan).writes,
  };
}

export function parseGedcomForImport(content: string): {
  plan: ImportPlan;
  summary: GedcomImportSummary;
} {
  const trimmed = content.trim();
  if (!trimmed) {
    throw new Error('The selected file is empty.');
  }

  const looksLikeGedcom = /^\uFEFF?\s*0\s+HEAD\b/.test(trimmed) || /^\s*0\s+@[^@]+@\s+(INDI|FAM)\b/m.test(trimmed);
  if (!looksLikeGedcom) {
    throw new Error('This does not appear to be a valid GEDCOM file.');
  }

  const plan = buildImportPlan(parseGedcomDocument(content));

  if (plan.persons.length === 0) {
    throw new Error('No people were found in this GEDCOM file.');
  }

  return { plan, summary: getGedcomImportSummary(plan) };
}
