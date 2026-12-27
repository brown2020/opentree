/**
 * Finds places on the map without sending them anywhere: place names in a
 * tree are private, so they are matched in the browser against a bundled list
 * (public/geo/gazetteer.txt, built by scripts/build-gazetteer.ts).
 */

export type Point = [lat: number, lon: number];
export type Precision = 'town' | 'area' | 'country';
export interface LocatedPlace { point: Point; precision: Precision }

interface Region { at: Point | null; counties: Map<string, Point>; towns: Map<string, Point> }
interface Country { at: Point | null; regions: Map<string, Region>; towns: Map<string, Point> }
export interface Gazetteer {
  countries: Map<string, Country>;
  /** Region name to the countries that have one, for places written without a country. */
  regionHomes: Map<string, string[]>;
}

export const foldPlace = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[.'’]/g, '').replace(/\bsaint\b/g, 'st').replace(/\s+/g, ' ').trim();

export function parseGazetteer(text: string): Gazetteer {
  const countries = new Map<string, Country>();
  const regionHomes = new Map<string, string[]>();
  let country: Country = { at: null, regions: new Map(), towns: new Map() };
  let countryName = '';
  let region: Region | null = null;
  for (const line of text.split('\n')) {
    if (!line) continue;
    const mark = line[0];
    const [label, lat, lon] = line.split('|');
    const name = foldPlace('=+-'.includes(mark) ? label.slice(1) : label);
    const at: Point | null = lat ? [Number(lat) / 100, Number(lon) / 100] : null;
    if (mark === '=') {
      countryName = name;
      region = null;
      countries.set(name, (country = { at, regions: new Map(), towns: new Map() }));
    } else if (mark === '+') {
      country.regions.set(name, (region = { at, counties: new Map(), towns: new Map() }));
      regionHomes.set(name, [...(regionHomes.get(name) ?? []), countryName]);
    } else if (at) {
      (mark === '-' && region ? region.counties : (region ?? country).towns).set(name, at);
    }
  }
  return { countries, regionHomes };
}

const USA = 'united states of america';
const UK = 'united kingdom';

/** Other names for countries, and states that no longer exist, as `country` or `country/region`. */
const ALIASES: Record<string, string> = {
  usa: USA, us: USA, 'united states': USA, america: USA,
  uk: UK, 'great britain': UK, britain: UK, england: UK, scotland: UK, wales: UK, 'northern ireland': UK,
  'republic of ireland': 'ireland', eire: 'ireland', 'irish free state': 'ireland',
  holland: 'netherlands', 'the netherlands': 'netherlands', 'dutch republic': 'netherlands', nederland: 'netherlands',
  deutschland: 'germany', 'german empire': 'germany', 'holy roman empire': 'germany', 'west germany': 'germany',
  prussia: 'germany/prussia', bavaria: 'germany/bavaria', saxony: 'germany/saxony', wurttemberg: 'germany/wurttemberg', baden: 'germany/baden', hanover: 'germany/hanover',
  'czech republic': 'czechia', bohemia: 'czechia', moravia: 'czechia', 'russian empire': 'russia', 'soviet union': 'russia', ussr: 'russia',
  serbia: 'republic of serbia', 'austria-hungary': 'austria', 'austrian empire': 'austria',
  'plymouth colony': `${USA}/massachusetts/plymouth`, 'massachusetts bay colony': `${USA}/massachusetts`, 'massachusetts bay': `${USA}/massachusetts`,
  'new netherland': `${USA}/new york`, 'new haven colony': `${USA}/connecticut/new haven`, 'british america': USA, 'thirteen colonies': USA, 'new france': 'canada/quebec', 'lower canada': 'canada/quebec', 'upper canada': 'canada/ontario',
};

/** The parts of the United Kingdom have centers of their own. */
const HOME_NATIONS: Record<string, Point> = { england: [52.6, -1.5], scotland: [56.8, -4.2], wales: [52.3, -3.7], 'northern ireland': [54.6, -6.7] };

const FAR_FROM_REGION_KM = 300;

const strip = (name: string) =>
  name.replace(/^(?:(?:british )?(?:colony|province|commonwealth|state|kingdom|duchy|grand duchy|electorate|republic|county|city|town) of |county |co )/, '').replace(/ (?:county|co|colony|province|state|shire|township|parish)$/, '');

/** Prefer these when a region is written alone and several countries have one by that name. */
const LIKELY = [USA, UK, 'ireland', 'canada', 'germany', 'france', 'netherlands', 'italy'];

function findCountry(gaz: Gazetteer, part: string): { country: string; region?: string; county?: string; at?: Point } | null {
  for (const name of [part, strip(part)]) {
    const [country, region, county] = (ALIASES[name] ?? '').split('/');
    if (country) return { country, region, county, at: HOME_NATIONS[name] };
    if (gaz.countries.has(name) && !gaz.countries.get(USA)?.regions.has(name)) return { country: name };
    const homes = gaz.regionHomes.get(name);
    if (homes) return { country: LIKELY.find((c) => homes.includes(c)) ?? homes[0], region: name };
    if (gaz.countries.has(name)) return { country: name };
  }
  return null;
}

/** Where a free-text place is, as precisely as the list allows, or null when it is not recognized. */
export function locatePlace(gaz: Gazetteer, place: string): LocatedPlace | null {
  const parts = place.split(',').map(foldPlace).filter(Boolean);
  let home: ReturnType<typeof findCountry> = null;
  while (parts.length > 0 && !home) home = findCountry(gaz, parts.pop()!);
  const country = home && gaz.countries.get(home.country);
  if (!home || !country) return null;

  let region = home.region ? country.regions.get(home.region) : undefined;
  let county = home.county ? region?.counties.get(home.county) : undefined;
  if (!region) {
    for (let i = parts.length - 1; i >= 0 && !region; i--) {
      region = country.regions.get(parts[i]) ?? country.regions.get(strip(parts[i])) ?? country.regions.get(`${strip(parts[i])}shire`);
      // "Cork, Ireland" more often means the city than the county, but "New York, USA" means the state.
      if (region && (i > 0 || home.country === USA)) parts.splice(i, 1);
    }
  }
  for (const part of parts) {
    const isCounty = / county$|^county of |^co /.test(part);
    let town = isCounty ? undefined : region?.towns.get(part) ?? region?.towns.get(strip(part));
    if (!town && !isCounty) {
      const namesake = country.towns.get(part);
      // Newport in Wales is not the Newport of "Newport, Shropshire".
      if (namesake && (!region?.at || distanceKm(namesake, region.at) < FAR_FROM_REGION_KM)) town = namesake;
    }
    if (town) return { point: town, precision: 'town' };
    county ??= region?.counties.get(strip(part));
  }
  if (county) return { point: county, precision: 'area' };
  if (region?.at) return { point: region.at, precision: 'area' };
  const at = home.at ?? country.at;
  return at ? { point: at, precision: 'country' } : null;
}

let loading: Promise<Gazetteer> | null = null;

/** The place list, fetched once per visit and only when a map is opened. */
export function loadGazetteer(): Promise<Gazetteer> {
  loading ??= fetch('/geo/gazetteer.txt')
    .then((res) => {
      if (!res.ok) throw new Error('The place list could not be loaded.');
      return res.text();
    })
    .then(parseGazetteer)
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** Great-circle distance in kilometers. */
export function distanceKm([lat1, lon1]: Point, [lat2, lon2]: Point): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}
