import type { Gender } from '@/lib/types';
import { fold, splitDisplayName, surnameSimilarity } from './names';
import type { ExternalEvent, ExternalFact, ExternalLink, ExternalPerson, ExternalPlace, LinkRole, LinkStrength } from './types';

/** The parts of the Wikidata entity JSON this app reads. */
interface Snak {
  snaktype: 'value' | 'somevalue' | 'novalue';
  datavalue?: { value: unknown };
}
interface Claim {
  mainsnak: Snak;
  rank: 'preferred' | 'normal' | 'deprecated';
  qualifiers?: Record<string, Snak[]>;
  references?: { snaks: Record<string, Snak[]> }[];
}
export interface WikidataEntity {
  id: string;
  missing?: string;
  labels?: Record<string, { value: string }>;
  descriptions?: Record<string, { value: string }>;
  aliases?: Record<string, { value: string }[]>;
  claims?: Record<string, Claim[]>;
  sitelinks?: Record<string, { title: string }>;
}

/** Labels and places looked up separately, keyed by item id. */
export interface WikidataLookup {
  label: (id: string) => string | undefined;
  place: (id: string) => ExternalPlace | undefined;
}

const LANGS = ['en', 'mul', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'sv', 'da', 'nb', 'pl'];
export const WIKIDATA_LANGUAGES = LANGS.join('|');

const pick = (map: Record<string, { value: string }> | undefined): string | undefined => {
  for (const lang of LANGS) if (map?.[lang]) return map[lang].value;
  return map ? Object.values(map)[0]?.value : undefined;
};

/** Best-ranked claims for a property: preferred if any exist, else normal; never deprecated. */
function claims(entity: WikidataEntity, property: string): Claim[] {
  const live = (entity.claims?.[property] ?? []).filter((c) => c.rank !== 'deprecated');
  const preferred = live.filter((c) => c.rank === 'preferred');
  return preferred.length > 0 ? preferred : live;
}

function itemId(snak: Snak | undefined): string | undefined {
  const value = snak?.datavalue?.value as { id?: string } | undefined;
  return typeof value?.id === 'string' && /^Q\d+$/.test(value.id) ? value.id : undefined;
}

const stringValue = (snak: Snak | undefined): string | undefined =>
  typeof snak?.datavalue?.value === 'string' ? snak.datavalue.value : undefined;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** circa, approximately */
const APPROXIMATE = new Set(['Q5727902', 'Q60070514']);
/** presumably, disputed, possibly, probably, hypothetically, unable to confirm, dubious, unconfirmed, allegedly */
const UNCERTAIN = new Set(['Q18122778', 'Q18912752', 'Q30230067', 'Q56644435', 'Q18603603', 'Q21655367', 'Q104378399', 'Q28831311', 'Q32188232']);

/** GEDCOM date text and year for a Wikidata time value; null for centuries and BC dates. */
export function wikidataDate(value: unknown): { date: string; year: number; precision: number } | null {
  const v = value as { time?: string; precision?: number } | undefined;
  const match = /^([+-])(\d{1,16})-(\d{2})-(\d{2})T/.exec(v?.time ?? '');
  if (!match || match[1] === '-' || typeof v?.precision !== 'number') return null;
  const year = Number(match[2]);
  if (year < 1 || year > 9999) return null;
  const month = Number(match[3]);
  const day = Number(match[4]);
  const text = String(year).padStart(3, '0');
  if (v.precision >= 11 && month && day) return { date: `${day} ${MONTHS[month - 1]} ${text}`, year, precision: 11 };
  if (v.precision === 10 && month) return { date: `${MONTHS[month - 1]} ${text}`, year, precision: 10 };
  if (v.precision === 9) return { date: text, year, precision: 9 };
  if (v.precision === 8) return { date: `ABT ${text}`, year, precision: 8 };
  return null;
}

function claimDate(claim: Claim): { date: string; year: number; precision: number } | null {
  const exact = wikidataDate(claim.mainsnak.datavalue?.value);
  const earliest = wikidataDate(claim.qualifiers?.P1319?.[0]?.datavalue?.value);
  const latest = wikidataDate(claim.qualifiers?.P1326?.[0]?.datavalue?.value);
  if (earliest && latest && latest.year > earliest.year) {
    return { date: `BET ${earliest.year} AND ${latest.year}`, year: Math.round((earliest.year + latest.year) / 2), precision: 8 };
  }
  if (!exact) {
    if (latest) return { date: `BEF ${latest.date}`, year: latest.year, precision: 8 };
    if (earliest) return { date: `AFT ${earliest.date}`, year: earliest.year, precision: 8 };
    return null;
  }
  const circa = (claim.qualifiers?.P1480 ?? []).some((s) => APPROXIMATE.has(itemId(s) ?? '') || UNCERTAIN.has(itemId(s) ?? ''));
  return circa && !exact.date.startsWith('ABT') ? { ...exact, date: `ABT ${exact.date}`, precision: 8 } : exact;
}

const REFERENCE_HOSTS: Record<string, string> = {
  'thepeerage.com': 'The Peerage',
  'geneall.net': 'GeneAll',
  'geni.com': 'Geni',
  'wikitree.com': 'WikiTree',
  'findagrave.com': 'Find a Grave',
  'ancestors.familysearch.org': 'FamilySearch',
  'familysearch.org': 'FamilySearch',
};

/** User-contributed trees are not independent evidence even when cited. */
const TREE_SITES = /geni|wikitree|familysearch|geneall|ancestry|myheritage|geneanet|wikipedia|wikidata/i;

/** Who a statement cites. Imports from other wikis do not count as an independent reference. */
function referenceBasis(claim: Claim, lookup: WikidataLookup): { basis?: string; independent: boolean } {
  let fallback: string | undefined;
  for (const reference of claim.references ?? []) {
    const statedIn = itemId(reference.snaks.P248?.[0]);
    const label = statedIn ? lookup.label(statedIn) : undefined;
    if (label) {
      if (!TREE_SITES.test(label)) return { basis: label, independent: true };
      fallback ??= label;
    }
    const url = stringValue(reference.snaks.P854?.[0]);
    if (url) {
      try {
        const host = new URL(url).hostname.replace(/^www\./, '');
        const name = REFERENCE_HOSTS[host] ?? host;
        if (!TREE_SITES.test(host)) return { basis: name, independent: true };
        fallback ??= name;
      } catch { /* a malformed reference URL is no reference */ }
    }
    const imported = itemId(reference.snaks.P143?.[0]);
    if (imported) fallback ??= lookup.label(imported);
  }
  return { basis: fallback, independent: false };
}

function placeOf(claim: Claim | undefined, lookup: WikidataLookup): ExternalPlace | undefined {
  const id = itemId(claim?.mainsnak);
  if (!id) return undefined;
  const place = lookup.place(id);
  if (place) return place;
  const label = lookup.label(id);
  return label ? { name: label } : undefined;
}

function lifeEvent(entity: WikidataEntity, dateProperty: string, placeProperty: string, lookup: WikidataLookup): ExternalEvent | undefined {
  const dated = claims(entity, dateProperty)
    .map((claim) => ({ claim, parsed: claimDate(claim) }))
    .filter((d) => d.parsed !== null)
    .sort((a, b) => b.parsed!.precision - a.parsed!.precision);
  const place = placeOf(claims(entity, placeProperty)[0], lookup);
  const best = dated[0];
  if (!best && !place) return undefined;
  // Sources that disagree by more than two years leave the date approximate.
  const years = dated.map((d) => d.parsed!.year);
  const disagree = years.length > 1 && Math.max(...years) - Math.min(...years) > 2;
  const date = best?.parsed!.date;
  return {
    date: date && disagree && !/^(ABT|BET|BEF|AFT)/.test(date) ? `ABT ${best!.parsed!.year}` : date,
    year: best?.parsed!.year,
    place,
    basis: best ? referenceBasis(best.claim, lookup).basis : undefined,
  };
}

/** adopted son, adopted child, adoptive father, adoptive parent, adoption */
const ADOPTIVE = new Set(['Q20746725', 'Q25858158', 'Q61740757', 'Q20746742', 'Q180472']);
/** stepparent, stepfather, stepchild */
const STEP = new Set(['Q19822352', 'Q1282201', 'Q3103421']);

function links(entity: WikidataEntity, property: string, role: LinkRole, lookup: WikidataLookup): ExternalLink[] {
  const out: ExternalLink[] = [];
  for (const claim of claims(entity, property)) {
    const id = itemId(claim.mainsnak);
    if (!id || id === entity.id) continue;
    const { basis, independent } = referenceBasis(claim, lookup);
    const doubted =
      (claim.qualifiers?.P1480 ?? []).some((s) => UNCERTAIN.has(itemId(s) ?? '')) ||
      (claim.qualifiers?.P5102 ?? []).some((s) => UNCERTAIN.has(itemId(s) ?? '')) ||
      (claim.qualifiers?.P1310 ?? []).length > 0;
    const strength: LinkStrength = doubted ? 'disputed' : independent ? 'cited' : 'stated';
    const kinds = (claim.qualifiers?.P1039 ?? []).map((s) => itemId(s) ?? '');
    const start = wikidataDate(claim.qualifiers?.P580?.[0]?.datavalue?.value);
    const marriagePlaceId = itemId(claim.qualifiers?.P2842?.[0]);
    out.push({
      id: `wd:${id}`,
      role,
      strength,
      basis,
      name: lookup.label(id),
      ...(kinds.some((k) => ADOPTIVE.has(k)) ? { pedigree: 'adopted' as const } : kinds.some((k) => STEP.has(k)) ? { pedigree: 'step' as const } : {}),
      ...(role === 'spouse' && (start || marriagePlaceId)
        ? { marriage: { date: start?.date, year: start?.year, place: marriagePlaceId ? lookup.place(marriagePlaceId) : undefined } }
        : {}),
    });
  }
  return out;
}

const GENDERS: Record<string, Gender> = { Q6581097: 'male', Q6581072: 'female', Q2449503: 'male', Q1052281: 'female', Q15145778: 'male', Q15145779: 'female' };
/** human whose existence is disputed, fictional human, fictional or mythical or legendary or biblical figure, deity */
const NOT_HISTORICAL = new Set(['Q21070568', 'Q15632617', 'Q95074', 'Q4271324', 'Q13002315', 'Q20643955', 'Q21070598', 'Q22989102', 'Q178885']);

/** Fact lists stay short: these describe a life, they are not an index of everything known. */
const MAX_OCCUPATIONS = 4;
const MAX_TITLES = 3;

export const MAYFLOWER_VOYAGE = 'Q41967248';

/** Item ids whose labels are needed before an entity can be normalized. */
export function referencedItems(entity: WikidataEntity): { labels: string[]; places: string[] } {
  const labels = new Set<string>();
  const places = new Set<string>();
  const add = (set: Set<string>, id: string | undefined) => { if (id) set.add(id); };
  for (const property of ['P22', 'P25', 'P26', 'P40']) {
    for (const claim of claims(entity, property).slice(0, 25)) {
      add(labels, itemId(claim.mainsnak));
      if (property === 'P40') continue;
      for (const reference of claim.references ?? []) {
        add(labels, itemId(reference.snaks.P248?.[0]));
        add(labels, itemId(reference.snaks.P143?.[0]));
      }
      add(places, itemId(claim.qualifiers?.P2842?.[0]));
    }
  }
  for (const property of ['P569', 'P570']) {
    for (const reference of claims(entity, property)[0]?.references ?? []) {
      add(labels, itemId(reference.snaks.P248?.[0]));
      add(labels, itemId(reference.snaks.P143?.[0]));
    }
  }
  for (const claim of claims(entity, 'P734')) add(labels, itemId(claim.mainsnak));
  for (const claim of claims(entity, 'P106').slice(0, MAX_OCCUPATIONS)) add(labels, itemId(claim.mainsnak));
  for (const property of ['P97', 'P39']) for (const claim of claims(entity, property).slice(0, MAX_TITLES)) add(labels, itemId(claim.mainsnak));
  for (const property of ['P19', 'P20', 'P119']) for (const claim of claims(entity, property).slice(0, 1)) add(places, itemId(claim.mainsnak));
  return { labels: [...labels], places: [...places] };
}

export function isHuman(entity: WikidataEntity): boolean {
  return claims(entity, 'P31').some((c) => itemId(c.mainsnak) === 'Q5') || Boolean(entity.claims?.P22 || entity.claims?.P25 || entity.claims?.P569);
}

/** Normalize one Wikidata item describing a person. */
export function parseWikidataPerson(entity: WikidataEntity, lookup: WikidataLookup): ExternalPerson | null {
  const label = pick(entity.labels);
  if (entity.missing !== undefined || !label || !isHuman(entity)) return null;

  const gender = GENDERS[itemId(claims(entity, 'P21')[0]?.mainsnak) ?? ''] ?? 'unknown';
  const parents = [...links(entity, 'P22', 'father', lookup), ...links(entity, 'P25', 'mother', lookup)];
  const spouses = links(entity, 'P26', 'spouse', lookup);
  const children = links(entity, 'P40', 'child', lookup);

  const familyNames = claims(entity, 'P734').map((c) => lookup.label(itemId(c.mainsnak) ?? '')).filter((n): n is string => Boolean(n));
  const name = splitDisplayName(label, familyNames);
  const aliases = [...new Set(['en', 'mul'].flatMap((lang) => entity.aliases?.[lang]?.map((a) => a.value) ?? []))].filter((a) => a !== label);
  let altNames = aliases.filter((a) => a.length <= 100 && /[a-z]/i.test(a) && a.includes(' ')).slice(0, 8);

  // Genealogies file women under their birth name. Use it when the source records it as another name.
  let { given, surname } = name;
  const father = parents.find((p) => p.role === 'father');
  const fatherSurname = father?.name ? splitDisplayName(father.name).surname : '';
  const underMarriedName = gender === 'female' && fatherSurname && surnameSimilarity(surname, fatherSurname) === 0 &&
    spouses.some((s) => s.name && surnameSimilarity(splitDisplayName(s.name).surname, surname) > 0);
  if (underMarriedName) {
    const maiden = altNames.map((a) => splitDisplayName(a)).find((a) => surnameSimilarity(a.surname, fatherSurname) >= 0.8 && fold(a.given)[0] === fold(given)[0]);
    if (maiden) {
      given = maiden.given;
      surname = maiden.surname;
      altNames = [label, ...altNames.filter((a) => a !== `${maiden.given} ${maiden.surname}`)].slice(0, 8);
    }
  }

  const facts: ExternalFact[] = [];
  const occupations = claims(entity, 'P106').slice(0, MAX_OCCUPATIONS).map((c) => lookup.label(itemId(c.mainsnak) ?? '')).filter(Boolean);
  if (occupations.length > 0) facts.push({ tag: 'OCCU', value: occupations.map((o) => o![0].toUpperCase() + o!.slice(1)).join(', ') });
  const titles = new Set<string>(name.title ? [name.title] : []);
  for (const property of ['P97', 'P39']) {
    for (const claim of claims(entity, property).slice(0, MAX_TITLES)) {
      const title = lookup.label(itemId(claim.mainsnak) ?? '');
      if (title) titles.add(title[0].toUpperCase() + title.slice(1));
    }
  }
  for (const value of [...titles].slice(0, MAX_TITLES)) facts.push({ tag: 'TITL', value });
  const burial = placeOf(claims(entity, 'P119')[0], lookup);
  if (burial) facts.push({ tag: 'BURI', place: burial });
  if (claims(entity, 'P1344').some((c) => itemId(c.mainsnak) === MAYFLOWER_VOYAGE)) {
    facts.push({ tag: 'EVEN', type: 'Voyage', value: 'Sailed on the Mayflower', date: '1620', place: { name: 'Plymouth, Massachusetts', lat: 41.9584, lon: -70.6673, country: 'United States' } });
  }

  const deathClaims = claims(entity, 'P570');
  const image = stringValue(claims(entity, 'P18')[0]?.mainsnak);
  const external = (property: string) => stringValue(claims(entity, property)[0]?.mainsnak);
  const otherIds = Object.fromEntries(
    Object.entries({
      wikitree: external('P2949'), familysearch: external('P2889'), geni: external('P2600'), findagrave: external('P535'), peerage: external('P4638'),
    }).filter(([, v]) => v)
  );

  return {
    id: `wd:${entity.id}`,
    source: 'wikidata',
    url: `https://www.wikidata.org/wiki/${entity.id}`,
    given,
    surname,
    fullName: label,
    altNames,
    gender,
    birth: lifeEvent(entity, 'P569', 'P19', lookup),
    death: lifeEvent(entity, 'P570', 'P20', lookup),
    hasDeath: deathClaims.some((c) => c.mainsnak.snaktype !== 'novalue') || Boolean(burial),
    ...(claims(entity, 'P31').some((c) => NOT_HISTORICAL.has(itemId(c.mainsnak) ?? '')) ? { legendary: true } : {}),
    parents,
    spouses,
    children,
    facts,
    description: entity.descriptions?.en?.value,
    image: image && /\.(jpe?g|png|gif|tiff?|webp)$/i.test(image) ? image : undefined,
    article: entity.sitelinks?.enwiki?.title,
    ...(Object.keys(otherIds).length > 0 ? { otherIds } : {}),
  };
}
