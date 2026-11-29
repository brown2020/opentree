/**
 * Dry-run a GEDCOM import locally: parse the file exactly as the app does and
 * print what would be imported, without touching Firebase.
 *
 *   npm run gedcom:inspect -- "Brown Family Tree.ged"
 *   npm run gedcom:inspect -- file.ged --json report.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseGedcomDocument } from '../src/lib/gedcom/parser';
import { buildImportPlan } from '../src/lib/gedcom/importPlan';
import { estimateImportWrites } from '../src/lib/gedcom/importSize';

const file = process.argv[2];
if (!file || file.startsWith('--')) {
  console.error('Usage: npm run gedcom:inspect -- <file.ged> [--json report.json]');
  process.exit(1);
}

const started = performance.now();
const text = readFileSync(file, 'utf8');
const doc = parseGedcomDocument(text);
const plan = buildImportPlan(doc);
const elapsed = Math.round(performance.now() - started);
const writes = estimateImportWrites(plan);

const header = doc.header;
console.log(`File: ${file} (${(text.length / 1024 / 1024).toFixed(1)} MB, ${doc.stats.lines} lines, parsed in ${elapsed} ms)`);
console.log(`Source: ${header.sourceSystem ?? 'unknown'} ${header.sourceVersion ?? ''}`.trim());
if (header.treeName) console.log(`Tree:   ${header.treeName}`);
console.log(`GEDCOM: ${header.gedcomVersion ?? 'unknown'}, charset ${header.charset ?? 'unknown'}`);
console.log('');
console.log('Will import');
console.table({
  people: plan.stats.people,
  'living (privacy-protected)': plan.stats.living,
  families: plan.stats.families,
  'spouse links': plan.stats.spouseLinks,
  'parent-child links': plan.stats.parentLinks,
  '  of which step/adopted/foster': plan.stats.nonBirthParentLinks,
  facts: plan.stats.facts,
  'alternate names': plan.stats.alternateNames,
  sources: plan.stats.sources,
  citations: plan.stats.citations,
  notes: plan.stats.notes,
  'media links': plan.stats.mediaLinks,
  'approximate dates (ABT/EST/CAL)': plan.stats.approximateDates,
  'date ranges (BEF/AFT/BET/FROM)': plan.stats.dateRanges,
  'free-text dates': plan.stats.unparsedDates,
});
console.log(`Firestore writes: ~${writes.writes} in ${writes.batches} batches`);

const custom = Object.entries(doc.customTags).sort((a, b) => b[1] - a[1]);
if (custom.length > 0) {
  console.log('\nVendor tags (kept where attached to people, facts, citations, and sources):');
  console.log(custom.map(([tag, n]) => `  ${tag} ×${n}`).join('\n'));
}
const skipped = Object.entries(doc.skippedRecords);
if (skipped.length > 0) {
  console.log(`\nSkipped record types: ${skipped.map(([t, n]) => `${t} ×${n}`).join(', ')}`);
}
if (plan.warnings.length > 0) {
  console.log(`\nWarnings (${plan.warnings.length}):`);
  for (const w of plan.warnings.slice(0, 40)) console.log(`  - ${w}`);
  if (plan.warnings.length > 40) console.log(`  …${plan.warnings.length - 40} more`);
}

const jsonIndex = process.argv.indexOf('--json');
if (jsonIndex >= 0 && process.argv[jsonIndex + 1]) {
  writeFileSync(
    process.argv[jsonIndex + 1],
    JSON.stringify({ header, stats: plan.stats, warnings: plan.warnings, customTags: doc.customTags }, null, 2)
  );
}
