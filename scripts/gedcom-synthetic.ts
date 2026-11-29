/**
 * Write a synthetic Ancestry-style GEDCOM file.
 *
 *   npm run gedcom:synthetic -- --people 3050 --seed 42 --out synthetic.ged
 */
import { writeFileSync } from 'node:fs';
import { generateSyntheticGedcom } from '../src/lib/gedcom/synthetic';

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const people = Number(arg('people', '3050'));
const seed = Number(arg('seed', '42'));
const out = arg('out', 'synthetic-brown-family.ged');

const result = generateSyntheticGedcom({ people, seed, lineEnding: '\r\n' });
writeFileSync(out, result.text, 'utf8');

console.log(`Wrote ${out}`);
console.log(`  individuals: ${result.individuals}`);
console.log(`  families:    ${result.families}`);
console.log(`  sources:     ${result.sources}`);
console.log(`  living:      ${result.expectedLiving}`);
console.log(`  step links:  ${result.stepLinks}, adopted links: ${result.adoptedLinks}`);
console.log(`  people with 2+ spouses: ${result.multiSpousePeople}`);
