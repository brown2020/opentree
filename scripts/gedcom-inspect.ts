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
import { parseGedcomDate } from '../src/lib/gedcom/date';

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
  console.log('\nVendor tags seen in the file:');
  console.log(custom.map(([tag, n]) => `  ${tag} ×${n}`).join('\n'));
}
const mediaTypes: Record<string, number> = {};
for (const m of doc.media) {
  const type = m.files[0]?.type ?? 'unknown';
  mediaTypes[type] = (mediaTypes[type] ?? 0) + 1;
}
const linked = new Set<string>();
for (const i of doc.individuals) for (const m of i.media) if (m.xref) linked.add(m.xref);
const withFiles = doc.media.filter((m) => m.files.some((f) => f.file)).length;
console.log(
  `\nMedia records: ${doc.media.length} (${Object.entries(mediaTypes).map(([t, n]) => `${t} ${n}`).join(', ')}); ` +
    `${linked.size} linked from people; ${withFiles} with a file path or URL; ` +
    `${doc.media.filter((m) => m.text).length} stories with text kept.`
);

const nameCitations = doc.individuals.reduce((n, i) => n + i.names.reduce((k, nm) => k + (nm.citations?.length ?? 0), 0), 0);
console.log(`Citations on names: ${nameCitations}`);

const freeText: Record<string, number> = {};
const countFree = (date?: string) => {
  if (date && parseGedcomDate(date)?.qualifier === 'phrase') freeText[date] = (freeText[date] ?? 0) + 1;
};
for (const i of doc.individuals) i.facts.forEach((f) => countFree(f.date));
for (const f of doc.families) f.facts.forEach((x) => countFree(x.date));
const freeList = Object.entries(freeText).sort((a, b) => b[1] - a[1]);
if (freeList.length > 0) {
  console.log(`\nFree-text dates kept as written (${freeList.length} distinct; top 15):`);
  console.log(freeList.slice(0, 15).map(([d, n]) => `  "${d}" ×${n}`).join('\n'));
}

const dropped = Object.entries(doc.droppedTags).sort((a, b) => b[1] - a[1]);
if (dropped.length > 0) {
  console.log(`\nNot imported (tag path ×count):`);
  console.log(dropped.map(([tag, n]) => `  ${tag} ×${n}`).join('\n'));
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
    JSON.stringify({ header, stats: plan.stats, warnings: plan.warnings, customTags: doc.customTags, droppedTags: doc.droppedTags }, null, 2)
  );
}
