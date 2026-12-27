import type { LifeEvent } from './lifeEvents';

/**
 * What was going on around a person, by where they lived at the time. Each
 * line is about the world and never says the person took part.
 */
export interface WorldMoment {
  key: string;
  from: number;
  to: number;
  text: string;
}

type Region = 'US' | 'NE' | 'EN' | 'SCT' | 'IE' | 'DE' | 'FR' | 'NL' | 'BE' | 'IT' | 'RU' | 'UA' | 'PL' | 'AT' | 'ES' | 'SE' | 'NO' | 'CA' | 'MX' | 'AU' | 'IN';
const EUROPE: Region[] = ['EN', 'SCT', 'IE', 'DE', 'FR', 'NL', 'BE', 'IT', 'RU', 'UA', 'PL', 'AT', 'ES', 'SE', 'NO'];
const EVERYWHERE: Region[] = [...EUROPE, 'US', 'NE', 'CA', 'MX', 'AU', 'IN'];
const AMERICA: Region[] = ['US', 'NE'];

/** Weight 3 shaped most lives in the region, 1 is background. `own` skips it when the person's own events already say so. */
type Entry = [from: number, to: number, regions: Region[], weight: 1 | 2 | 3, text: string, own?: RegExp];

const HISTORY: Entry[] = [
  [1347, 1351, EUROPE, 3, 'The Black Death kills at least a third of the people of Europe.'],
  [1415, 1415, ['EN', 'FR'], 1, 'Henry V’s army defeats the French at Agincourt.'],
  [1455, 1487, ['EN'], 3, 'The Wars of the Roses divide England.'],
  [1492, 1492, EUROPE, 2, 'Columbus crosses the Atlantic.'],
  [1517, 1517, EUROPE, 2, 'Martin Luther’s Ninety-five Theses set off the Reformation.'],
  [1534, 1534, ['EN'], 2, 'Henry VIII breaks with Rome and becomes head of the Church of England.'],
  [1538, 1538, ['EN'], 3, 'English parishes are ordered to write down every baptism, marriage and burial.'],
  [1558, 1558, ['EN'], 1, 'Elizabeth I becomes queen of England.'],
  [1568, 1648, ['NL', 'BE'], 3, 'The Dutch fight for independence from Spain.'],
  [1588, 1588, ['EN'], 2, 'The Spanish Armada is turned back from England.'],
  [1603, 1603, ['EN', 'SCT'], 2, 'James VI of Scotland also becomes king of England.'],
  [1607, 1607, ['EN', 'US'], 1, 'Jamestown, the first lasting English settlement in America, is founded.'],
  [1618, 1648, ['DE', 'AT'], 3, 'The Thirty Years’ War devastates the German lands.'],
  [1620, 1620, ['EN', 'NL', 'NE'], 2, 'The Mayflower reaches Cape Cod. About half of those aboard die by spring.', /mayflower/i],
  [1621, 1621, ['NE'], 1, 'The Fortune brings 35 more settlers to Plymouth.', /fortune/i],
  [1630, 1640, ['NE', 'EN'], 2, 'In ten years some 20,000 people leave England for New England.'],
  [1636, 1638, ['NE'], 2, 'The Pequot War devastates the Pequot people of Connecticut.'],
  [1642, 1651, ['EN', 'SCT', 'IE'], 3, 'Civil war divides England, Scotland and Ireland.'],
  [1665, 1666, ['EN'], 2, 'Plague and then the Great Fire strike London.'],
  [1675, 1678, ['NE'], 3, 'King Philip’s War destroys towns and Native communities across New England.'],
  [1685, 1685, ['FR'], 3, 'Louis XIV outlaws Protestant worship, and Huguenots flee France.'],
  [1692, 1693, ['NE'], 2, 'Twenty people are put to death in the Salem witch trials.'],
  [1707, 1707, ['EN', 'SCT'], 2, 'England and Scotland unite as Great Britain.'],
  [1740, 1741, ['IE'], 3, 'A great frost brings famine to Ireland.'],
  [1746, 1746, ['SCT'], 2, 'The Jacobite rising ends at Culloden.'],
  [1752, 1752, ['EN', 'SCT', 'US', 'NE'], 1, 'Britain and its colonies change calendars and skip eleven days in September.'],
  [1754, 1763, ['US', 'NE', 'CA'], 2, 'Britain and France fight for North America.'],
  [1755, 1755, ['CA'], 2, 'The British begin expelling the Acadians from Nova Scotia.'],
  [1775, 1783, AMERICA, 3, 'The American colonies fight for independence.', /revolution|independence|continental army|militia/i],
  [1788, 1788, ['AU'], 3, 'The First Fleet lands at Sydney Cove, on Gadigal land.'],
  [1789, 1799, ['FR'], 3, 'The French Revolution overthrows the monarchy.'],
  [1790, 1790, AMERICA, 1, 'The first United States census counts 3.9 million people.'],
  [1795, 1795, ['PL'], 3, 'Russia, Prussia and Austria divide the last of Poland. It is off the map until 1918.'],
  [1798, 1798, ['IE'], 2, 'Irish rebels rise against British rule.'],
  [1801, 1801, ['EN', 'SCT'], 1, 'Great Britain takes its first national census.'],
  [1803, 1803, AMERICA, 1, 'The Louisiana Purchase doubles the size of the United States.'],
  [1803, 1815, EUROPE, 2, 'The Napoleonic Wars sweep across Europe.'],
  [1812, 1815, ['US', 'NE', 'CA'], 2, 'The United States and Britain fight the War of 1812.', /1812/],
  [1814, 1814, ['NO'], 2, 'Norway adopts its constitution.'],
  [1816, 1816, ['US', 'NE', 'EN', 'IE', 'DE', 'FR'], 2, 'After a volcano erupts in Indonesia, summer never comes and crops fail.'],
  [1825, 1825, AMERICA, 1, 'The Erie Canal opens the way west.'],
  [1830, 1838, ['US'], 2, 'The United States forces Native nations of the Southeast from their homelands.'],
  [1837, 1837, ['EN'], 2, 'England and Wales begin registering every birth, marriage and death.'],
  [1845, 1852, ['IE'], 3, 'The Great Famine kills about a million people, and at least a million more leave Ireland.'],
  [1846, 1848, ['US', 'MX'], 1, 'The United States and Mexico are at war.'],
  [1848, 1849, ['DE', 'AT', 'FR', 'IT'], 2, 'Revolutions break out across Europe.'],
  [1848, 1855, ['US'], 1, 'Gold draws hundreds of thousands of people to California.'],
  [1851, 1851, ['AU'], 2, 'Gold is found in New South Wales and Victoria.'],
  [1861, 1861, ['IT'], 3, 'The Kingdom of Italy is proclaimed.'],
  [1861, 1861, ['RU', 'UA'], 3, 'Russia frees its serfs.'],
  [1861, 1865, AMERICA, 3, 'The Civil War divides the United States and ends slavery.', /civil war|union army|confederate/i],
  [1862, 1862, ['US'], 1, 'The Homestead Act offers settlers 160 acres in the West.'],
  [1864, 1864, ['IE'], 2, 'Ireland begins registering every birth, marriage and death.'],
  [1867, 1867, ['CA'], 3, 'Canada becomes a self-governing dominion.'],
  [1867, 1869, ['SE'], 3, 'Failed harvests bring famine to Sweden, and many leave for America.'],
  [1869, 1869, AMERICA, 1, 'The railroad joins the American coasts.'],
  [1870, 1871, ['FR', 'DE'], 3, 'France and Prussia go to war, and Germany becomes one empire.'],
  [1881, 1884, ['RU', 'UA', 'PL'], 2, 'Pogroms in the Russian Empire drive many Jewish families to leave.'],
  [1892, 1892, ['US'], 1, 'Ellis Island opens in New York harbor.'],
  [1905, 1905, ['NO', 'SE'], 2, 'Norway becomes independent of Sweden.'],
  [1910, 1920, ['MX'], 3, 'The Mexican Revolution transforms the country.'],
  [1914, 1918, ['EN', 'SCT', 'IE', 'DE', 'FR', 'BE', 'IT', 'RU', 'UA', 'PL', 'AT', 'CA', 'AU', 'IN'], 3, 'The First World War.', /world war|wwi\b/i],
  [1917, 1917, ['RU'], 3, 'Revolution ends the rule of the tsars.'],
  [1917, 1918, AMERICA, 2, 'The United States fights in the First World War.', /world war|wwi\b/i],
  [1918, 1919, EVERYWHERE, 2, 'An influenza pandemic kills tens of millions of people worldwide.', /influenza/i],
  [1919, 1922, ['IE'], 3, 'Ireland fights for and wins independence. A fire destroys centuries of its records.'],
  [1920, 1920, AMERICA, 2, 'Women win the right to vote across the United States.'],
  [1928, 1928, ['EN', 'SCT'], 1, 'British women win the vote on the same terms as men.'],
  [1929, 1939, ['US', 'NE', 'CA'], 3, 'The Great Depression puts a quarter of workers out of a job at its worst.'],
  [1932, 1933, ['UA'], 3, 'A famine caused by Soviet policy kills millions in Ukraine.'],
  [1936, 1939, ['ES'], 3, 'Civil war divides Spain.'],
  [1939, 1945, [...EUROPE, 'CA', 'AU', 'IN'], 3, 'The Second World War.', /world war|wwii/i],
  [1941, 1945, AMERICA, 3, 'The United States fights in the Second World War.', /world war|wwii/i],
  [1947, 1947, ['IN'], 3, 'India becomes independent and is divided. Millions are displaced.'],
  [1969, 1969, EVERYWHERE, 1, 'People watch the first Moon landing on television.'],
  [1989, 1989, EUROPE, 2, 'The Berlin Wall comes down.'],
];

const NEW_ENGLAND = /\b(massachusetts|connecticut|rhode island|new hampshire|vermont|maine|plymouth colony|new england)\b/i;
const COUNTRIES: [RegExp, Region][] = [
  [/\b(united states( of america)?|usa|u\.s\.a?\.?|american colonies|thirteen colonies|virginia|pennsylvania|new york|maryland|carolina|georgia|new jersey|delaware|ohio|kentucky|tennessee|illinois|texas|california)$/i, 'US'],
  [/\bscotland\b/i, 'SCT'],
  [/\bireland$/i, 'IE'],
  [/\b(england|wales|united kingdom|great britain|uk)$/i, 'EN'],
  [/\b(germany|prussia|bavaria|saxony|hesse|württemberg|baden|hanover)$/i, 'DE'],
  [/\b(austria|hungary|bohemia|austria-hungary)$/i, 'AT'],
  [/\bfrance$/i, 'FR'],
  [/\b(netherlands|holland|dutch republic)$/i, 'NL'],
  [/\bbelgium$/i, 'BE'],
  [/\b(italy|sicily)$/i, 'IT'],
  [/\b(russia|russian empire)$/i, 'RU'],
  [/\bukraine$/i, 'UA'],
  [/\bpoland$/i, 'PL'],
  [/\bspain$/i, 'ES'],
  [/\bsweden$/i, 'SE'],
  [/\bnorway$/i, 'NO'],
  [/\b(canada|nova scotia|ontario|quebec|new france)$/i, 'CA'],
  [/\bmexico$/i, 'MX'],
  [/\baustralia$/i, 'AU'],
  [/\bindia$/i, 'IN'],
];

export function regionOf(place: string | null | undefined): Region | null {
  if (!place) return null;
  const text = place.trim();
  if (NEW_ENGLAND.test(text) && !/\b(england|united kingdom|uk|france)$/i.test(text.replace(/new england$/i, ''))) return 'NE';
  return COUNTRIES.find(([name]) => name.test(text))?.[1] ?? null;
}

const yearOf = (e: LifeEvent) => (e.sortKey === null ? null : Number(/\d{3,4}/.exec(e.rawDate ?? '')?.[0] ?? NaN) || null);

/** Events that say where the person was, rather than where a relative was. */
const isTheirPlace = (e: LifeEvent) => e.kind !== 'family' || e.tag === 'MARR' || e.tag === 'CHILD_BIRTH';

/** The few world events that mattered most where the person was living, oldest first. */
export function worldMoments(events: LifeEvent[], isLiving: boolean, limit = 5, now = new Date()): WorldMoment[] {
  const born = events.find((e) => e.tag === 'BIRT');
  const birth = born ? yearOf(born) : null;
  if (birth === null) return [];
  const died = events.find((e) => e.tag === 'DEAT');
  const years = events.filter((e) => e.tag !== 'BURI').map(yearOf).filter((y): y is number => y !== null);
  const end = (died && yearOf(died)) ?? (isLiving ? now.getFullYear() : Math.max(...years));
  const places = events
    .filter((e) => e.place && isTheirPlace(e) && e.tag !== 'BURI')
    .map((e) => ({ year: yearOf(e), region: regionOf(e.place) }))
    .filter((p): p is { year: number; region: Region } => p.year !== null && p.region !== null);
  const own = events.map((e) => `${e.label} ${e.description ?? ''} ${e.value ?? ''}`).join('\n');

  return HISTORY
    .filter(([from, to, regions, , , mine]) => {
      // Something that began before they were born is still theirs if it lasted into their childhood.
      if (from > end || to < birth + 4 || mine?.test(own)) return false;
      const at = Math.max(from, birth);
      const home = places.filter((p) => p.year <= at).pop() ?? places[0];
      return !!home && regions.includes(home.region);
    })
    .sort((a, b) => b[3] - a[3] || a[0] - b[0])
    .slice(0, limit)
    .sort((a, b) => a[0] - b[0])
    .map(([from, to, , , text]) => ({ key: `world-${from}-${text.length}`, from, to, text }));
}
