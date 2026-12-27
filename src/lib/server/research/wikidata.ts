import type { Gender } from '@/lib/types';
import { isHuman, parseWikidataPerson, referencedItems, WIKIDATA_LANGUAGES, type WikidataEntity } from '@/lib/research/wikidataParse';
import type { ExternalPerson, ExternalPlace, FamousDescendant } from '@/lib/research/types';
import { fold } from '@/lib/research/names';
import { createCache, HOUR } from './cache';
import { sourceJson, withParams } from './http';

const API = 'https://www.wikidata.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';
const MAX_IDS = 50;

const people = createCache<ExternalPerson | null>(4000, 6 * HOUR);
const labels = createCache<string>(20_000, 24 * HOUR);
const places = createCache<ExternalPlace>(8000, 24 * HOUR);

const chunk = <T,>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

async function entities(ids: string[], props: string): Promise<WikidataEntity[]> {
  const batches = await Promise.all(
    chunk(ids, MAX_IDS).map((batch) =>
      sourceJson<{ entities?: Record<string, WikidataEntity> }>(
        withParams(API, {
          action: 'wbgetentities', ids: batch.join('|'), props, languages: WIKIDATA_LANGUAGES, sitefilter: 'enwiki', format: 'json',
        }),
        { maxBytes: 40_000_000, timeoutMs: 25_000 }
      )
    )
  );
  return batches.flatMap((b) => Object.values(b.entities ?? {}));
}

async function loadLabels(ids: string[]): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => labels.get(id) === undefined);
  if (missing.length === 0) return;
  for (const entity of await entities(missing, 'labels')) {
    const map = entity.labels ?? {};
    const label = WIKIDATA_LANGUAGES.split('|').map((l) => map[l]?.value).find(Boolean) ?? Object.values(map)[0]?.value;
    labels.set(entity.id, label ?? '');
  }
}

interface SparqlRow { [key: string]: { value: string } | undefined }

/** Place name with its region and country, plus coordinates. Falls back to the bare label if the query service is busy. */
async function loadPlaces(ids: string[]): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => places.get(id) === undefined);
  await Promise.all(chunk(missing, 80).map(async (batch) => {
    const query = `SELECT ?p ?pLabel ?coord ?adminLabel ?regionLabel ?countryLabel WHERE {
      VALUES ?p { ${batch.map((id) => `wd:${id}`).join(' ')} }
      OPTIONAL { ?p wdt:P625 ?coord } OPTIONAL { ?p wdt:P131 ?admin OPTIONAL { ?admin wdt:P131 ?region } } OPTIONAL { ?p wdt:P17 ?country }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,nl,de,fr,es,it" } }`;
    const body = new URLSearchParams({ query, format: 'json' });
    const result = await sourceJson<{ results: { bindings: SparqlRow[] } }>(SPARQL, {
      method: 'POST', body, headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 12_000, retries: 1,
    });
    for (const row of result.results.bindings) {
      const id = row.p?.value.split('/').pop();
      const name = row.pLabel?.value;
      if (!id || !name || /^Q\d+$/.test(name) || places.get(id)) continue;
      const country = row.countryLabel?.value;
      const parts = [name];
      for (const part of [row.adminLabel?.value, row.regionLabel?.value, country]) {
        if (part && !/^Q\d+$/.test(part) && !parts.some((p) => fold(p) === fold(part))) parts.push(part);
      }
      const point = /^Point\((-?[\d.]+) (-?[\d.]+)\)$/.exec(row.coord?.value ?? '');
      places.set(id, {
        name: parts.join(', ').slice(0, 200),
        ...(country && !/^Q\d+$/.test(country) ? { country } : {}),
        ...(point ? { lon: Number(Number(point[1]).toFixed(4)), lat: Number(Number(point[2]).toFixed(4)) } : {}),
      });
    }
  })).catch(async () => loadLabels(missing));
  const unresolved = missing.filter((id) => places.get(id) === undefined);
  if (unresolved.length > 0) await loadLabels(unresolved);
}

async function normalize(items: WikidataEntity[]): Promise<void> {
  const needed = items.filter((e) => e.missing === undefined && isHuman(e)).map(referencedItems);
  await Promise.all([loadLabels(needed.flatMap((n) => n.labels)), loadPlaces(needed.flatMap((n) => n.places))]);
  const lookup = { label: (id: string) => labels.get(id) || undefined, place: (id: string) => places.get(id) };
  for (const entity of items) people.set(entity.id, parseWikidataPerson(entity, lookup));
}

/** People by Wikidata item id ("Q123"), in the order given; unknown ids and non-people are dropped. */
export async function wikidataPeople(ids: string[]): Promise<ExternalPerson[]> {
  const wanted = ids.filter((id) => /^Q\d{1,12}$/.test(id)).slice(0, MAX_IDS);
  const missing = wanted.filter((id) => people.get(id) === undefined);
  if (missing.length > 0) await normalize(await entities(missing, 'labels|descriptions|aliases|claims|sitelinks'));
  return wanted.map((id) => people.get(id)).filter((p): p is ExternalPerson => Boolean(p));
}

export interface PersonQuery {
  given: string;
  surname: string;
  birthYear?: number;
  deathYear?: number;
}

/** Candidates for a named person, best text matches first. The caller scores them. */
export async function searchWikidata({ given, surname, birthYear, deathYear }: PersonQuery): Promise<ExternalPerson[]> {
  const clean = (v: string) => v.replace(/["\\:|]/g, ' ').replace(/\s+/g, ' ').trim();
  const name = `${clean(given)} ${clean(surname)}`.trim();
  if (name.length < 3) return [];
  const search = (terms: string, limit: number) =>
    sourceJson<{ query?: { search?: { title: string }[] } }>(
      withParams(API, { action: 'query', list: 'search', srsearch: `${terms} haswbstatement:P31=Q5`, srlimit: limit, srprop: '', format: 'json' })
    ).then((r) => (r.query?.search ?? []).map((s) => s.title));
  const first = clean(given).split(' ')[0];
  const queries = [search(name, 12)];
  if (first !== clean(given)) queries.push(search(`${first} ${clean(surname)}`, 10));
  // Dates written as statements let the index narrow a common name.
  if (birthYear) queries.push(search(`${first} ${clean(surname)} ${birthYear}`, 6));
  if (deathYear) queries.push(search(`${first} ${clean(surname)} ${deathYear}`, 6));
  const found = [...new Set((await Promise.all(queries)).flat())].filter((id) => /^Q\d+$/.test(id)).slice(0, 30);
  return found.length > 0 ? wikidataPeople(found) : [];
}

const FAME = 25;
const MAX_FAMOUS = 40;
const MAX_DEPTH = 16;
const LIVING_PARENTS_BORN_AFTER = 1930;
const GENDERS: Record<string, Gender> = { Q6581097: 'male', Q6581072: 'female' };
const famous = createCache<FamousDescendant[]>(400, 24 * HOUR);

/** Every descendant within reach, breadth first, with the parent each was reached through. */
const descent = (id: string, select: string, more = '') => `SELECT ${select} WHERE {
  SERVICE gas:service {
    gas:program gas:gasClass "com.bigdata.rdf.graph.analytics.BFS"; gas:in wd:${id}; gas:traversalDirection "Forward";
      gas:out ?d; gas:out1 ?depth; gas:out2 ?parent; gas:linkType wdt:P40; gas:maxIterations ${MAX_DEPTH} . }
  ${more} }`;

const sparql = async (query: string) =>
  (await sourceJson<{ results: { bindings: SparqlRow[] } }>(SPARQL, {
    method: 'POST', body: new URLSearchParams({ query, format: 'json' }), headers: { Accept: 'application/sparql-results+json' }, timeoutMs: 25_000, maxBytes: 20_000_000, retries: 1,
  })).results.bindings;
const itemId = (value: string | undefined) => /Q\d+$/.exec(value ?? '')?.[0];

/** Well-known people who have died and descend from this person, best known first. */
export async function famousDescendants(id: string): Promise<FamousDescendant[]> {
  const cached = famous.get(id);
  if (cached) return cached;
  const [notable, all] = await Promise.all([
    sparql(`${descent(id, '?d ?fame (MIN(?b) AS ?born) (MAX(?x) AS ?died) (SAMPLE(?i) AS ?image) (SAMPLE(?g) AS ?gender)',
      `?d wikibase:sitelinks ?fame. FILTER(?fame >= ${FAME}) ?d wdt:P570 ?x. OPTIONAL { ?d wdt:P569 ?b } OPTIONAL { ?d wdt:P18 ?i } OPTIONAL { ?d wdt:P21 ?g }`)} GROUP BY ?d ?fame ORDER BY DESC(?fame) LIMIT ${MAX_FAMOUS}`),
    sparql(descent(id, '?d ?parent')),
  ]);
  const parentOf = new Map(all.map((row) => [itemId(row.d?.value), itemId(row.parent?.value)]));
  const pathTo = (person: string) => {
    const path = [person];
    for (let at = parentOf.get(person); at && path.length <= MAX_DEPTH; at = parentOf.get(at)) {
      path.unshift(at);
      if (at === id) return path;
    }
    return null;
  };
  const found = notable.flatMap((row) => {
    const person = itemId(row.d?.value);
    const died = parseInt(row.died?.value ?? '', 10);
    const path = person && person !== id ? pathTo(person) : null;
    return person && path && died > 0 ? [{ person, path, died, born: parseInt(row.born?.value ?? '', 10) || undefined, fame: Number(row.fame?.value), gender: GENDERS[itemId(row.gender?.value) ?? ''] ?? 'unknown', image: row.image?.value }] : [];
  });
  // Someone who died young may have parents who are alive; those are not named.
  const recent = [...new Set(found.filter((f) => (f.born ?? 0) > LIVING_PARENTS_BORN_AFTER).flatMap((f) => f.path.slice(-4, -1)))];
  const living = new Set(recent.length === 0 ? [] : (await sparql(
    `SELECT ?d WHERE { VALUES ?d { ${recent.map((r) => `wd:${r}`).join(' ')} } FILTER NOT EXISTS { ?d wdt:P570 ?x } }`
  )).map((row) => itemId(row.d?.value)));
  const [described] = await Promise.all([entities(found.map((f) => f.person), 'descriptions'), loadLabels(found.flatMap((f) => f.path))]);
  const descriptions = new Map(described.map((e) => [e.id, e.descriptions?.en?.value]));
  const people = found.map(({ person, path, image, ...rest }): FamousDescendant => ({
    ...rest, id: person, name: labels.get(person) || person, description: descriptions.get(person),
    image: image ? decodeURIComponent(image.split('/').pop()!) : undefined,
    path: path.map((step) => ({ id: step, name: living.has(step) ? 'Private' : labels.get(step) || 'Unnamed' })),
  }));
  famous.set(id, people);
  return people;
}

export async function wikidataReachable(): Promise<boolean> {
  try {
    await sourceJson(withParams(API, { action: 'query', meta: 'siteinfo', format: 'json' }), { timeoutMs: 5000, retries: 0 });
    return true;
  } catch {
    return false;
  }
}
