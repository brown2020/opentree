#!/usr/bin/env node
/**
 * Fails the Vercel-preview E2E job if any signed-in test was skipped, so a
 * missing E2E_EMAIL / E2E_PASSWORD (or a broken login) can never pass as green.
 *
 *   node tests/e2e/check-skips.mjs playwright-report.json
 *
 * A test counts as signed-in when its title path matches SIGNED_IN_TITLES or
 * its skip reason mentions E2E_EMAIL / E2E_PASSWORD. Skips whose reason is an
 * explicitly optional fixture (listed in OPTIONAL_FIXTURE_SKIPS) are reported
 * but allowed. Prints titles and reasons only, never env values.
 */
import { readFileSync } from 'node:fs';

/** Skip reasons that are allowed even for signed-in tests: optional fixtures, not credentials. */
const OPTIONAL_FIXTURE_SKIPS = [
  /E2E_MAILBOX is not set/i, // OT-003, OT-008: need a real test inbox, never invented in CI
  /unverified fixture/i, // OT-012: needs an unverified demo user
];

/** Title patterns of tests that need the demo login. */
const SIGNED_IN_TITLES = [/signed[- ]in/i, /demo account can sign in/i];

const file = process.argv[2] ?? 'playwright-report.json';
let report;
try {
  report = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`::error::Could not read the Playwright JSON report at ${file}: ${error.message}`);
  process.exit(1);
}

const results = [];
function walk(suite, path) {
  const here = suite.title ? [...path, suite.title] : path;
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      const skipReasons = (t.annotations ?? [])
        .filter((a) => a.type === 'skip')
        .map((a) => a.description ?? '');
      const statuses = (t.results ?? []).map((r) => r.status);
      const skipped = t.status === 'skipped' || (statuses.length > 0 && statuses.every((s) => s === 'skipped'));
      results.push({ title: [...here, spec.title].join(' › '), skipped, skipReasons });
    }
  }
  for (const child of suite.suites ?? []) walk(child, here);
}
for (const suite of report.suites ?? []) walk(suite, []);

const isSignedIn = (r) =>
  SIGNED_IN_TITLES.some((re) => re.test(r.title)) || r.skipReasons.some((reason) => /E2E_EMAIL|E2E_PASSWORD/.test(reason));
const isOptional = (r) =>
  r.skipReasons.length > 0 && r.skipReasons.every((reason) => OPTIONAL_FIXTURE_SKIPS.some((re) => re.test(reason)));

const signedIn = results.filter(isSignedIn);
const skipped = signedIn.filter((r) => r.skipped);
const allowed = skipped.filter(isOptional);
const blocking = skipped.filter((r) => !isOptional(r));

console.log(`Signed-in tests: ${signedIn.length}, skipped: ${skipped.length} (allowed optional-fixture skips: ${allowed.length}).`);
for (const r of allowed) console.log(`::warning::Allowed skip (optional fixture): ${r.title} — ${r.skipReasons.join('; ')}`);

if (signedIn.length === 0) {
  console.error('::error::No signed-in tests were found in the report; the suite or this check is misconfigured.');
  process.exit(1);
}
if (blocking.length > 0) {
  for (const r of blocking) console.error(`::error::Signed-in test skipped: ${r.title} — ${r.skipReasons.join('; ') || 'no reason given'}`);
  console.error(`${blocking.length} signed-in test(s) were skipped. Signed-in coverage must run on the Vercel preview.`);
  process.exit(1);
}
console.log('No signed-in tests were skipped except allowed optional fixtures.');
