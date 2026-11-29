/**
 * Deterministic generator for realistic, Ancestry-flavoured GEDCOM 5.5.1
 * files. Used by tests and `npm run gedcom:synthetic` to exercise import at
 * the size of a real family tree (3,000+ people).
 */

export interface SyntheticOptions {
  /** Minimum number of individuals to generate. */
  people?: number;
  seed?: number;
  /** Year used to decide who is still alive. */
  currentYear?: number;
  treeName?: string;
  lineEnding?: '\n' | '\r\n';
  bom?: boolean;
}

export interface SyntheticResult {
  text: string;
  individuals: number;
  families: number;
  sources: number;
  /** Individuals given no death-related fact who were born within 100 years. */
  expectedLiving: number;
  stepLinks: number;
  adoptedLinks: number;
  multiSpousePeople: number;
}

const SURNAMES = [
  'Brown', 'Miller', 'Smith', 'Johnson', 'Walker', 'Clark', 'Hughes', 'Kelly',
  'Murphy', 'Schmidt', 'Weber', 'Fischer', 'Lindqvist', 'Rossi', 'Novak',
  'Campbell', 'Stewart', 'Baker', 'Turner', 'Collins', 'Bennett', 'Foster',
  "O'Brien", 'McAllister', 'Van der Berg', 'Duval', 'Fournier', 'Hansen',
];
const MALE = [
  'John', 'William', 'James', 'George', 'Charles', 'Thomas', 'Henry', 'Joseph',
  'Samuel', 'Robert', 'Edward', 'Frederick', 'Albert', 'Walter', 'Arthur',
  'Patrick', 'Michael', 'Daniel', 'Peter', 'Carl', 'Johann', 'Erik', 'Luigi',
];
const FEMALE = [
  'Mary', 'Elizabeth', 'Sarah', 'Margaret', 'Anna', 'Catherine', 'Jane', 'Ellen',
  'Martha', 'Alice', 'Emma', 'Clara', 'Rose', 'Bridget', 'Hannah', 'Louisa',
  'Ida', 'Greta', 'Maria', 'Sofia', 'Agnes', 'Florence', 'Ruth',
];
const PLACES = [
  'Boston, Suffolk, Massachusetts, USA',
  'Lowell, Middlesex, Massachusetts, USA',
  'Hartford, Hartford, Connecticut, USA',
  'Albany, Albany, New York, USA',
  'Brooklyn, Kings, New York, USA',
  'Philadelphia, Philadelphia, Pennsylvania, USA',
  'Pittsburgh, Allegheny, Pennsylvania, USA',
  'Columbus, Franklin, Ohio, USA',
  'Chicago, Cook, Illinois, USA',
  'Milwaukee, Milwaukee, Wisconsin, USA',
  'St. Paul, Ramsey, Minnesota, USA',
  'Richmond, Virginia, USA',
  'Cork, County Cork, Ireland',
  'Galway, County Galway, Ireland',
  'Glasgow, Lanarkshire, Scotland',
  'Liverpool, Lancashire, England',
  'Hamburg, Hamburg, Germany',
  'Bremen, Bremen, Germany',
  'Göteborg, Västra Götaland, Sweden',
  'Genova, Liguria, Italy',
  'Québec, Québec, Canada',
];
const OCCUPATIONS = [
  'Farmer', 'Laborer', 'Carpenter', 'Blacksmith', 'Teacher', 'Clerk', 'Merchant',
  'Mill Worker', 'Seamstress', 'Machinist', 'Nurse', 'Railroad Engineer', 'Minister',
];
const CENSUS_YEARS = [1850, 1860, 1870, 1880, 1900, 1910, 1920, 1930, 1940, 1950];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SynPerson {
  id: string;
  sex: 'M' | 'F';
  given: string;
  surname: string;
  birthYear: number;
  deathYear: number | null;
  famc: { fam: string; pedi?: 'adopted' | 'step' }[];
  fams: string[];
  marriedSurname?: string;
}

interface SynFamily {
  id: string;
  husb?: string;
  wife?: string;
  children: { id: string; frel?: string; mrel?: string }[];
  marriageYear: number;
  divorced: boolean;
}

export function generateSyntheticGedcom(options: SyntheticOptions = {}): SyntheticResult {
  const target = options.people ?? 3000;
  const rand = mulberry32(options.seed ?? 1850);
  const currentYear = options.currentYear ?? new Date().getFullYear();
  const treeName = options.treeName ?? 'Synthetic Brown Family Tree';

  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const chance = (p: number) => rand() < p;
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  const people: SynPerson[] = [];
  const families: SynFamily[] = [];
  let nextIndi = 102_000_000;
  let nextFam = 1;

  const newPerson = (sex: 'M' | 'F', surname: string, birthYear: number): SynPerson => {
    const lifespan = chance(0.15) ? between(0, 15) : between(45, 95);
    const deathYear = birthYear + lifespan <= currentYear - 1 ? birthYear + lifespan : null;
    const person: SynPerson = {
      id: `I${nextIndi++}`,
      sex,
      given: sex === 'M'
        ? `${pick(MALE)}${chance(0.4) ? ` ${pick(MALE)}` : ''}`
        : `${pick(FEMALE)}${chance(0.4) ? ` ${pick(FEMALE)}` : ''}`,
      surname,
      birthYear,
      deathYear,
      famc: [],
      fams: [],
    };
    people.push(person);
    return person;
  };

  const newFamily = (husb: SynPerson, wife: SynPerson, marriageYear: number): SynFamily => {
    const fam: SynFamily = {
      id: `F${nextFam++}`,
      husb: husb.id,
      wife: wife.id,
      children: [],
      marriageYear,
      divorced: chance(0.04),
    };
    husb.fams.push(fam.id);
    wife.fams.push(fam.id);
    wife.marriedSurname ??= husb.surname;
    families.push(fam);
    return fam;
  };

  const addChild = (fam: SynFamily, child: SynPerson, kind?: 'adopted' | 'step-father') => {
    if (kind === 'adopted') {
      fam.children.push({ id: child.id, frel: 'Adopted', mrel: 'Adopted' });
      child.famc.push({ fam: fam.id, pedi: 'adopted' });
    } else if (kind === 'step-father') {
      fam.children.push({ id: child.id, frel: 'Step', mrel: 'Natural' });
      child.famc.push({ fam: fam.id });
    } else {
      fam.children.push({ id: child.id });
      child.famc.push({ fam: fam.id });
    }
  };

  let stepLinks = 0;
  let adoptedLinks = 0;
  const multiSpouse = new Set<string>();

  // Founding couples, then grow generation by generation until the target.
  // Only some families are carried forward each generation so lines run deep
  // (1700s to living people) instead of exploding sideways.
  const generations = Math.max(4, Math.floor((currentYear - 1705) / 27));
  const carryForward = Math.max(6, Math.ceil(target / (generations * 7)));
  let founderBatch = 0;
  const founders = (): SynFamily[] => {
    const batch: SynFamily[] = [];
    for (let i = 0; i < 6; i++) {
      const year = between(1690, 1720);
      const husb = newPerson('M', SURNAMES[(founderBatch * 6 + i) % SURNAMES.length], year);
      husb.deathYear = year + between(50, 80);
      const wife = newPerson('F', pick(SURNAMES), year + between(-3, 5));
      wife.deathYear = wife.birthYear + between(45, 85);
      batch.push(newFamily(husb, wife, year + between(20, 28)));
    }
    founderBatch++;
    return batch;
  };
  let queue: SynFamily[] = founders();

  while (people.length < target) {
    if (queue.length === 0) queue = founders();
    const next: SynFamily[] = [];
    for (const fam of queue) {
      if (people.length >= target) break;
      const husb = people.find((p) => p.id === fam.husb)!;
      const wife = people.find((p) => p.id === fam.wife)!;
      const count = between(2, 6);
      let year = fam.marriageYear + between(1, 2);
      for (let c = 0; c < count && people.length < target; c++) {
        if (year > currentYear - 1) break;
        if (wife.deathYear !== null && year > wife.deathYear) break;
        const sex = chance(0.5) ? 'M' : 'F';
        const kid = newPerson(sex, husb.surname, year);
        const adopted = chance(0.02);
        addChild(fam, kid, adopted ? 'adopted' : undefined);
        if (adopted) adoptedLinks += 2;
        year += between(1, 4);

        // Marry most adults; their spouse sometimes arrives with parents of their own.
        if (kid.deathYear !== null && kid.deathYear - kid.birthYear < 18) continue;
        const marriageYear = kid.birthYear + between(19, 30);
        if (marriageYear > currentYear - 2 || !chance(0.82)) continue;
        const spouse = newPerson(sex === 'M' ? 'F' : 'M', pick(SURNAMES), kid.birthYear + between(-4, 6));
        if (chance(0.25) && people.length < target - 2) {
          const sf = newPerson('M', spouse.surname, spouse.birthYear - between(22, 35));
          const sm = newPerson('F', pick(SURNAMES), sf.birthYear + between(-3, 5));
          addChild(newFamily(sf, sm, spouse.birthYear - between(1, 3)), spouse);
        }
        const [h, w] = sex === 'M' ? [kid, spouse] : [spouse, kid];
        const newFam = newFamily(h, w, marriageYear);
        next.push(newFam);

        // Remarriage after the first spouse dies; a step-father joins the family.
        const firstDeath = spouse.deathYear;
        if (
          sex === 'F' && firstDeath !== null && firstDeath < (kid.deathYear ?? currentYear) - 3 &&
          firstDeath - kid.birthYear < 50 && chance(0.6) && people.length < target - 1
        ) {
          const second = newPerson('M', pick(SURNAMES), kid.birthYear + between(-6, 4));
          const fam2 = newFamily(second, kid, firstDeath + between(1, 3));
          multiSpouse.add(kid.id);
          next.push(fam2);
          // An older child of the first marriage is listed in the new family with a step-father.
          const stepKid = newPerson(chance(0.5) ? 'M' : 'F', h.surname, marriageYear + 1);
          addChild(newFam, stepKid);
          addChild(fam2, stepKid, 'step-father');
          stepLinks++;
        }
      }
    }
    // Keep a random subset; the rest of the families simply end there.
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    queue = next.slice(0, carryForward);
  }

  // Sources, repositories, media, tags
  const sources = [
    ...CENSUS_YEARS.map((y) => ({ id: `S-${2_100_000_000 + y}`, title: `${y} United States Federal Census`, apidDb: 7600 + (y % 100) })),
    { id: 'S-2100009001', title: 'Massachusetts, U.S., Birth Records, 1840-1915', apidDb: 1056 },
    { id: 'S-2100009002', title: 'Find a Grave® Index, 1600s-Current', apidDb: 60525 },
    { id: 'S-2100009003', title: 'U.S., Social Security Death Index, 1935-2014', apidDb: 3693 },
    { id: 'S-2100009004', title: 'New York, U.S., Arriving Passenger and Crew Lists, 1820-1957', apidDb: 7488 },
    { id: 'S-2100009005', title: 'Ireland, Catholic Parish Registers, 1655-1915', apidDb: 61039 },
    { id: 'S-2100009006', title: 'U.S., World War I Draft Registration Cards, 1917-1918', apidDb: 6482 },
    { id: 'S-2100009007', title: 'Germany, Lutheran Baptisms, Marriages, and Burials, 1500-1971', apidDb: 61250 },
  ];

  const lines: string[] = [];
  const L = (s: string) => lines.push(s);
  let expectedLiving = 0;

  L('0 HEAD');
  L('1 SOUR Ancestry.com Family Trees');
  L('2 NAME Ancestry.com Member Trees');
  L('2 VERS 2024.11');
  L('2 CORP Ancestry.com');
  L('1 DATE 29 NOV 2026');
  L('1 GEDC');
  L('2 VERS 5.5.1');
  L('2 FORM LINEAGE-LINKED');
  L('1 CHAR UTF-8');
  L(`1 FILE ${treeName}.ged`);
  L(`1 _TREE ${treeName}`);
  L('2 RIN 180123456');
  L('2 _ENV prd');
  L('1 SUBM @SUBM1@');
  L('0 @SUBM1@ SUBM');
  L('1 NAME Synthetic Generator');

  const dateText = (year: number, kind: 'birth' | 'death' | 'other' = 'other'): string => {
    const r = rand();
    if (r < 0.5) return `${between(1, 28)} ${pick(MONTHS)} ${year}`;
    if (r < 0.62) return `${pick(MONTHS)} ${year}`;
    if (r < 0.75) return `ABT ${year}`;
    if (r < 0.8) return kind === 'death' ? `AFT ${year - 1}` : `BEF ${year + 1}`;
    if (r < 0.85) return `BET ${year - 2} AND ${year + 2}`;
    if (r < 0.88) return `EST ${year}`;
    if (r < 0.9) return `CAL ${year}`;
    return String(year);
  };

  const citation = (src: (typeof sources)[number], level: number, year: number) => {
    L(`${level} SOUR @${src.id}@`);
    L(`${level + 1} PAGE Year: ${year}; Census Place: ${pick(PLACES).split(',')[0]}; Roll: M${between(100, 999)}_${between(1, 99)}; Page: ${between(1, 40)}A`);
    L(`${level + 1} _APID 1,${src.apidDb}::${between(1_000_000, 99_999_999)}`);
    if (chance(0.3)) {
      L(`${level + 1} DATA`);
      L(`${level + 2} TEXT Household of ${pick(SURNAMES)}, dwelling ${between(1, 300)}`);
    }
    if (chance(0.2)) L(`${level + 1} QUAY ${between(1, 3)}`);
  };

  let noteId = 1;
  let mediaId = 1;
  const noteRecords: string[][] = [];
  const mediaRecords: string[][] = [];

  for (const p of people) {
    const living = p.deathYear === null && p.birthYear > currentYear - 100;
    if (living) expectedLiving++;

    L(`0 @${p.id}@ INDI`);
    L(`1 NAME ${p.given} /${p.surname}/`);
    L(`2 GIVN ${p.given}`);
    L(`2 SURN ${p.surname}`);
    if (p.sex === 'F' && p.marriedSurname && p.marriedSurname !== p.surname && chance(0.5)) {
      L(`1 NAME ${p.given} /${p.marriedSurname}/`);
      L('2 TYPE married');
    }
    if (chance(0.06)) {
      L(`1 NAME ${p.given.split(' ')[0].slice(0, 3)} /${p.surname}/`);
      L('2 TYPE aka');
    }
    L(`1 SEX ${p.sex}`);

    const birthPlace = pick(PLACES);
    const omitBirth = !living && chance(0.06);
    if (!omitBirth) {
      L('1 BIRT');
      L(`2 DATE ${living ? `${between(1, 28)} ${pick(MONTHS)} ${p.birthYear}` : dateText(p.birthYear, 'birth')}`);
      L(`2 PLAC ${birthPlace}`);
      if (p.birthYear > 1840 && chance(0.4)) citation(sources[sources.length - 7], 2, p.birthYear);
    }
    if (chance(0.15) && p.birthYear < 1900) {
      L('1 CHR');
      L(`2 DATE ${dateText(p.birthYear)}`);
      L(`2 PLAC ${birthPlace}`);
    }

    for (const y of CENSUS_YEARS) {
      if (y < p.birthYear || (p.deathYear !== null && y > p.deathYear) || y > currentYear) continue;
      if (!chance(0.45)) continue;
      L('1 RESI');
      L(`2 DATE ${y}`);
      L(`2 PLAC ${pick(PLACES)}`);
      L(`2 AGE ${y - p.birthYear}`);
      citation(sources[CENSUS_YEARS.indexOf(y)], 2, y);
    }
    if (p.birthYear > 1700 && chance(0.4)) {
      L(`1 OCCU ${pick(OCCUPATIONS)}`);
      L(`2 DATE ABT ${p.birthYear + between(20, 40)}`);
    }
    if (p.birthYear > 1820 && p.birthYear < 1900 && chance(0.12)) {
      L('1 IMMI');
      L(`2 DATE ${dateText(p.birthYear + between(15, 30))}`);
      L('2 PLAC New York, New York, USA');
      citation(sources[sources.length - 4], 2, p.birthYear + 20);
    }
    if (p.sex === 'M' && p.birthYear > 1872 && p.birthYear < 1900 && chance(0.3)) {
      L('1 _MILT');
      L('2 DATE 1917');
      L('2 PLAC United States');
      L('2 TYPE World War I Draft Registration');
      citation(sources[sources.length - 2], 2, 1917);
    }
    if (chance(0.03)) {
      L('1 EVEN Family reunion organizer');
      L('2 TYPE Community');
      L(`2 DATE FROM ${p.birthYear + 30} TO ${p.birthYear + 40}`);
    }

    if (!living && p.deathYear !== null) {
      L('1 DEAT');
      L(`2 DATE ${dateText(p.deathYear, 'death')}`);
      L(`2 PLAC ${pick(PLACES)}`);
      if (chance(0.15)) L('2 CAUS Pneumonia');
      if (chance(0.4)) {
        L('1 BURI');
        L(`2 PLAC ${pick(PLACES)}`);
        citation(sources[sources.length - 6], 2, p.deathYear);
      }
    } else if (!living) {
      // Old enough to be dead, but the record is silent: only a death flag.
      L('1 DEAT Y');
    }

    if (chance(0.05)) {
      const nid = `N${noteId++}`;
      L(`1 NOTE @${nid}@`);
      noteRecords.push([
        `0 @${nid}@ NOTE Family story about ${p.given} ${p.surname}.`,
        `1 CONT Passed down by ${pick(FEMALE)} ${p.surname}; details unverified.`,
        `1 CONC  Long notes are split with CONC by Ancestry exports.`,
      ]);
    } else if (chance(0.08)) {
      L(`1 NOTE ${p.given} was known in the family as a ${pick(['quiet', 'cheerful', 'stubborn', 'generous'])} person.`);
    }

    if (chance(0.06)) {
      const oid = `O${mediaId++}`;
      L(`1 OBJE @${oid}@`);
      if (chance(0.5)) L(`1 _PHOTO @${oid}@`);
      mediaRecords.push([
        `0 @${oid}@ OBJE`,
        `1 FILE https://mediasvc.ancestry.com/v2/image/namespaces/1093/media/${between(10000000, 99999999)}.jpg`,
        '2 FORM jpg',
        '3 TYPE photo',
        `2 TITL ${p.given} ${p.surname} portrait`,
        '1 _CREA 2019-03-14 10:22:05.000',
      ]);
    }
    if (chance(0.03)) L('1 _MTTAG @T1@');
    if (chance(0.03)) L('1 _MTTAG @T2@');

    for (const c of p.famc) {
      L(`1 FAMC @${c.fam}@`);
      if (c.pedi) L(`2 PEDI ${c.pedi}`);
    }
    for (const f of p.fams) L(`1 FAMS @${f}@`);
  }

  for (const fam of families) {
    L(`0 @${fam.id}@ FAM`);
    if (fam.husb) L(`1 HUSB @${fam.husb}@`);
    if (fam.wife) L(`1 WIFE @${fam.wife}@`);
    if (fam.marriageYear <= currentYear) {
      L('1 MARR');
      L(`2 DATE ${dateText(fam.marriageYear)}`);
      L(`2 PLAC ${pick(PLACES)}`);
    }
    if (fam.divorced) {
      L('1 DIV');
      L(`2 DATE ${fam.marriageYear + between(3, 15)}`);
    }
    for (const c of fam.children) {
      L(`1 CHIL @${c.id}@`);
      if (c.frel) L(`2 _FREL ${c.frel}`);
      if (c.mrel) L(`2 _MREL ${c.mrel}`);
    }
  }

  for (const src of sources) {
    L(`0 @${src.id}@ SOUR`);
    L(`1 TITL ${src.title}`);
    L('1 AUTH Ancestry.com');
    L('1 PUBL Ancestry.com Operations, Inc.');
    L('1 REPO @R1@');
    L(`1 _APID 1,${src.apidDb}::0`);
  }
  L('0 @R1@ REPO');
  L('1 NAME Ancestry.com');
  L('1 ADDR');
  L('2 CITY Lehi');
  L('2 STAE UT');
  L('2 CTRY USA');
  for (const rec of noteRecords) lines.push(...rec);
  for (const rec of mediaRecords) lines.push(...rec);
  L('0 @T1@ _MTTAG');
  L('1 NAME DNA Match');
  L('0 @T2@ _MTTAG');
  L('1 NAME Brick Wall');
  L('0 TRLR');

  const eol = options.lineEnding ?? '\n';
  return {
    text: `${options.bom ? '\ufeff' : ''}${lines.join(eol)}${eol}`,
    individuals: people.length,
    families: families.length,
    sources: sources.length,
    expectedLiving,
    stepLinks,
    adoptedLinks,
    multiSpousePeople: multiSpouse.size,
  };
}
