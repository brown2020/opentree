/**
 * Builds public/geo/gazetteer.txt, the place list behind the migration map.
 *
 *   npx tsx scripts/build-gazetteer.ts
 *
 * Sources: Natural Earth (countries, provinces) and the US Census Bureau's
 * 2023 Gazetteer (counties, towns), both public domain, and GeoNames (towns
 * outside the US), CC BY 4.0, https://www.geonames.org. Historic counties and
 * regions that none of them list are added by hand below.
 *
 * Format, one place per line, coordinates in hundredths of a degree:
 *   =Country|lat|lon   +Region|lat|lon   -County|lat|lon   Town|lat|lon
 * Every line belongs to the country and region above it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';

const NATURAL_EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const CENSUS = 'https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2023_Gazetteer';

const GEONAMES = 'https://download.geonames.org/export/dump';
/** Countries many family trees reach, listed down to villages of 1,000. Elsewhere towns need 15,000. */
const DETAILED = new Set('GB IE IM JE GG NL BE LU FR DE AT CH LI DK NO SE FI IS IT PT ES PL CZ SK HU LT LV EE CA AU NZ'.split(' '));

const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
  NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
/** States where townships and New England towns, not cities, are what old records name. */
const TOWN_STATES = new Set(['CT', 'MA', 'ME', 'NH', 'RI', 'VT', 'NY', 'NJ', 'PA']);

/** Approximate centers of historic units and English names for others. */
const EXTRA: Record<string, [string, number, number][]> = {
  'United Kingdom': [
    ['Yorkshire', 54, -1.5], ['Berkshire', 51.45, -1], ['Middlesex', 51.55, -0.3], ['Sussex', 50.95, 0], ['Cheshire', 53.2, -2.5],
    ['Cumberland', 54.7, -3.1], ['Westmorland', 54.5, -2.6], ['Huntingdonshire', 52.35, -0.2], ['Bedfordshire', 52.05, -0.45],
    ['Tyrone', 54.6, -7.2], ['Londonderry', 54.95, -6.9], ['Perthshire', 56.6, -3.9], ['Ayrshire', 55.5, -4.5], ['Lanarkshire', 55.6, -3.8],
    ['Argyll', 56.2, -5.2], ['Inverness-shire', 57.1, -4.9], ['Ross-shire', 57.6, -5], ['Sutherland', 58.2, -4.5], ['Caithness', 58.4, -3.4],
    ['Roxburghshire', 55.5, -2.6], ['Berwickshire', 55.75, -2.45], ['Dumfriesshire', 55.2, -3.5], ['Kirkcudbrightshire', 54.95, -4.1],
    ['Glamorgan', 51.6, -3.5], ['Cardiganshire', 52.3, -4.1], ['Caernarfonshire', 53, -4.2], ['Montgomeryshire', 52.6, -3.5],
    ['Merionethshire', 52.8, -3.8], ['Brecknockshire', 51.95, -3.4], ['Radnorshire', 52.25, -3.25],
  ],
  Ireland: [['Tipperary', 52.65, -7.9], ['Laois', 53, -7.4], ['Connacht', 53.8, -8.9], ['Munster', 52.3, -8.7], ['Leinster', 53.1, -6.9]],
  Germany: [
    ['Bavaria', 48.9, 11.4], ['Hesse', 50.6, 9], ['Lower Saxony', 52.8, 9.2], ['North Rhine-Westphalia', 51.5, 7.5], ['Westphalia', 51.9, 8],
    ['Rhineland-Palatinate', 49.9, 7.4], ['Palatinate', 49.4, 8], ['Saxony', 51, 13.3], ['Thuringia', 50.9, 11], ['Hanover', 52.6, 9.5],
    ['Württemberg', 48.7, 9.3], ['Wurttemberg', 48.7, 9.3], ['Baden', 48.6, 8.2], ['Pomerania', 53.8, 13.8], ['Mecklenburg', 53.7, 12.2], ['Prussia', 52.6, 13.4],
  ],
  Netherlands: [['North Holland', 52.6, 4.8], ['South Holland', 52, 4.5], ['North Brabant', 51.6, 5.1], ['Holland', 52.3, 4.7]],
  Poland: [['Silesia', 51, 17], ['Galicia', 49.9, 21.5], ['West Prussia', 53.8, 18.6], ['Posen', 52.4, 16.9]],
  Italy: [['Sicily', 37.6, 14.1], ['Tuscany', 43.4, 11.2], ['Lombardy', 45.6, 9.8], ['Piedmont', 45, 7.9], ['Sardinia', 40.1, 9]],
};

interface Region { at?: [number, number]; counties: Map<string, [number, number]>; towns: Map<string, [number, number]> }
interface Country { at?: [number, number]; regions: Map<string, Region>; towns: Map<string, [number, number]> }

const countries = new Map<string, Country>();
const countryOf = (name: string) => countries.get(name) ?? countries.set(name, { regions: new Map(), towns: new Map() }).get(name)!;
const regionOf = (country: Country, name: string) => country.regions.get(name) ?? country.regions.set(name, { counties: new Map(), towns: new Map() }).get(name)!;
const USA = 'United States of America';

type Features = { features: { properties: Record<string, string | number | null>; geometry: { coordinates: [number, number] } }[] };
const natural = async (file: string) => (await (await fetch(`${NATURAL_EARTH}/${file}`)).json()) as Features;

async function census(kind: string): Promise<Record<string, string>[]> {
  const zip = await JSZip.loadAsync(await (await fetch(`${CENSUS}/2023_Gaz_${kind}_national.zip`)).arrayBuffer());
  const text = await Object.values(zip.files)[0].async('string');
  const [head, ...rows] = text.trim().split('\n').map((line) => line.split('\t').map((cell) => cell.trim()));
  return rows.map((row) => Object.fromEntries(head.map((key, i) => [key, row[i]])));
}

async function main() {
  for (const { properties: p } of (await natural('ne_50m_admin_0_countries.geojson')).features) {
    countryOf(String(p.ADMIN)).at = [Number(p.LABEL_Y), Number(p.LABEL_X)];
  }
  const provinces = (await natural('ne_10m_admin_1_label_points.geojson')).features
    .filter(({ properties: p }) => p.name && p.admin !== USA && p.featurecla !== 'Admin-1 minor island' && !/minor island/.test(String(p.name)))
    .sort((a, b) => Number(a.properties.scalerank) - Number(b.properties.scalerank));
  for (const { properties: p, geometry } of provinces) {
    regionOf(countryOf(String(p.admin)), String(p.name)).at ??= [geometry.coordinates[1], geometry.coordinates[0]];
  }
  for (const [country, list] of Object.entries(EXTRA)) {
    for (const [name, lat, lon] of list) regionOf(countryOf(country), name).at ??= [lat, lon];
  }
  const codes = new Map<string, string>();
  for (const { properties: p } of (await natural('ne_50m_admin_0_countries.geojson')).features) {
    const code = [p.ISO_A2_EH, p.ISO_A2, p.WB_A2].find((c) => /^[A-Z]{2}$/.test(String(c)));
    if (code && !codes.has(String(code))) codes.set(String(code), String(p.ADMIN));
  }
  const zip = await JSZip.loadAsync(await (await fetch(`${GEONAMES}/cities1000.zip`)).arrayBuffer());
  const cities = (await Object.values(zip.files)[0].async('string')).trim().split('\n').map((row) => row.split('\t'))
    // PPLX is a district inside a town, PPLQ and PPLH are abandoned.
    .filter((c) => c[8] !== 'US' && codes.has(c[8]) && c[7] !== 'PPLX' && Number(c[14]) >= (DETAILED.has(c[8]) ? 1000 : 15000))
    .sort((a, b) => Number(b[14]) - Number(a[14]));
  for (const [, name, , , lat, lon, , , code] of cities) {
    const { towns } = countryOf(codes.get(code)!);
    if (!towns.has(name)) towns.set(name, [Number(lat), Number(lon)]);
  }

  const usa = countryOf(USA);
  const at = (row: Record<string, string>): [number, number] => [Number(row.INTPTLAT), Number(row.INTPTLONG)];
  for (const row of await census('counties')) {
    const state = STATES[row.USPS];
    if (state) regionOf(usa, state).counties.set(row.NAME.replace(/ (County|Parish|Borough|Census Area|Municipality|Planning Region|city)$/, ''), at(row));
  }
  for (const row of await census('place')) {
    const state = STATES[row.USPS];
    if (state) regionOf(usa, state).towns.set(row.NAME.replace(/ (city|town|village|borough|CDP|municipality)( \(balance\))?$/, ''), at(row));
  }
  for (const row of await census('cousubs')) {
    const name = row.NAME.replace(/ (town|city|Town city|township|borough|plantation|gore|grant)$/, '').replace(/ Town$/, '');
    if (!TOWN_STATES.has(row.USPS) || /not defined| CCD$/.test(row.NAME)) continue;
    const { towns } = regionOf(usa, STATES[row.USPS]);
    if (!towns.has(name)) towns.set(name, at(row));
  }
  for (const region of usa.regions.values()) {
    const points = [...region.counties.values()];
    if (points.length) region.at = [0, 1].map((i) => points.reduce((sum, point) => sum + point[i], 0) / points.length) as [number, number];
  }

  const line = (mark: string, name: string, point?: [number, number]) => `${mark}${name}|${point ? `${Math.round(point[0] * 100)}|${Math.round(point[1] * 100)}` : '|'}`;
  const sorted = <T,>(map: Map<string, T>) => [...map].sort(([a], [b]) => (a < b ? -1 : 1));
  const lines: string[] = [];
  for (const [name, country] of sorted(countries)) {
    lines.push(line('=', name, country.at), ...sorted(country.towns).map(([town, point]) => line('', town, point)));
    for (const [region, r] of sorted(country.regions)) {
      lines.push(line('+', region, r.at), ...sorted(r.counties).map(([county, point]) => line('-', county, point)), ...sorted(r.towns).map(([town, point]) => line('', town, point)));
    }
  }
  mkdirSync('public/geo', { recursive: true });
  writeFileSync('public/geo/gazetteer.txt', `${lines.join('\n')}\n`);
  console.log(`${lines.length} places`);
}

void main();
