/**
 * Where records for a country and period are, so the researcher starts in the
 * right archive instead of searching at random. Only collections that are
 * free to read without signing in are listed as places to look; the record
 * types tell it what should exist for the period.
 */

interface Guide {
  country: string;
  places: RegExp;
  /** What was recorded, and since when. */
  records: string;
  /** Free collections worth searching, with their addresses. */
  sites: string;
  /** Languages the records are in, when not English. */
  language?: string;
}

const GUIDES: Guide[] = [
  { country: 'United States', places: /\b(usa|u\.s\.a?\.?|united states|america|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming)\b/i,
    records: 'Federal census every ten years from 1790 (every household member named from 1850; relationships from 1880; 1890 mostly lost). Statewide birth and death registration mostly starts 1880–1920; New England towns kept vital records from the 1600s. Probate and land records name heirs. Passenger lists from 1820. Newspapers carry obituaries and marriage notices. County histories (1870s–1920s) print family sketches.',
    sites: 'Library of Congress Chronicling America newspapers (chroniclingamerica.loc.gov, loc.gov), Internet Archive county and family histories (archive.org), HathiTrust, state digital archives and libraries, USGenWeb county pages (usgenweb.org and county sites), Fulton History, National Archives catalog (catalog.archives.gov)' },
  { country: 'England and Wales', places: /\b(england|wales|united kingdom|great britain|uk|london|yorkshire|lancashire|cornwall|devon|kent|essex|norfolk|suffolk|somerset|dorset|wiltshire|hampshire|surrey|sussex|cheshire|derbyshire|durham|gloucestershire|lincolnshire|nottinghamshire|shropshire|staffordshire|warwickshire|worcestershire|glamorgan|monmouthshire)\b/i,
    records: 'Civil registration of births, marriages and deaths from July 1837. Census every ten years, usable from 1841; exact ages and birthplaces from 1851. Parish registers from 1538. Wills proved in church courts before 1858.',
    sites: 'FreeBMD (freebmd.org.uk), FreeCEN and FreeREG (freecen.org.uk, freereg.org.uk), GENUKI (genuki.org.uk), National Archives Discovery (discovery.nationalarchives.gov.uk), British History Online (british-history.ac.uk), Welsh Newspapers (newspapers.library.wales), county online parish clerk pages' },
  { country: 'Scotland', places: /\b(scotland|edinburgh|glasgow|aberdeen(shire)?|ayrshire|fife|perthshire|lanarkshire|argyll|inverness|orkney|shetland|caithness|sutherland|ross-shire|dundee|angus|forfarshire)\b/i,
    records: 'Statutory registers from 1855 name both parents, including the mother’s maiden name. Church of Scotland parish registers before that. Women often kept their maiden name in records. Census from 1841.',
    sites: 'National Library of Scotland (nls.uk), Electric Scotland (electricscotland.com), GENUKI, FreeCEN, Internet Archive clan and parish histories' },
  { country: 'Ireland', places: /\b(ireland|éire|dublin|cork|kerry|galway|mayo|donegal|tyrone|antrim|down|armagh|derry|londonderry|fermanagh|sligo|leitrim|roscommon|clare|limerick|tipperary|waterford|kilkenny|wexford|wicklow|kildare|meath|louth|cavan|monaghan|longford|westmeath|offaly|laois)\b/i,
    records: 'Civil registration from 1864 (Protestant marriages 1845). Most census returns before 1901 were destroyed; 1901 and 1911 survive. Catholic parish registers mostly start 1800–1850. Griffith’s Valuation (1847–1864) and Tithe books (1820s–30s) stand in for lost censuses.',
    sites: 'Irish Genealogy civil records (irishgenealogy.ie), National Archives census (nationalarchives.ie), Catholic parish registers at the National Library (registers.nli.ie), Griffith’s Valuation (askaboutireland.ie), Ireland Reaching Out' },
  { country: 'Norway', places: /\b(norway|norge|noreg|oslo|christiania|kristiania|bergen|trondheim|telemark|hordaland|rogaland|hedmark|oppland|buskerud|sogn|voss|hallingdal|gudbrandsdal|nordland|valdres|numedal|agder|møre)\b/i, language: 'Norwegian and Danish',
    records: 'Church books from the late 1600s record baptisms with parents and sponsors, marriages with fathers, burials, and people leaving the parish. Censuses 1801, 1865, 1875, 1891, 1900, 1910. Patronymics: Ole Hansen is Hans’s son; the farm name was an address and often became the surname in America. Bygdebøker trace farm families.',
    sites: 'Digitalarkivet (digitalarkivet.no), National Library (nb.no), Norwegian-American pages (norwayheritage.com), rhd.uit.no censuses' },
  { country: 'Sweden', places: /\b(sweden|sverige|stockholm|göteborg|gothenburg|småland|skåne|värmland|dalarna|östergötland|västergötland|uppsala|halland|blekinge|gotland|jönköping|kronoberg|kalmar)\b/i, language: 'Swedish',
    records: 'Household examination books (husförhörslängder) follow each family year by year from the 1700s, with birth dates and moves. Patronymics until about 1900. Emigration lists from the 1850s.',
    sites: 'Riksarkivet (sok.riksarkivet.se), Project Runeberg (runeberg.org), Swedish-American histories at archive.org' },
  { country: 'Denmark', places: /\b(denmark|danmark|copenhagen|københavn|jutland|jylland|funen|fyn|zealand|sjælland|aarhus|odense|aalborg|bornholm)\b/i, language: 'Danish',
    records: 'Parish registers from 1645, full census 1787, 1801, 1834, then every five to ten years. Patronymics fixed as surnames after 1828.',
    sites: 'Danish National Archives (sa.dk), Danish Family Search census index (danishfamilysearch.dk, not connected with FamilySearch)' },
  { country: 'Finland', places: /\b(finland|suomi|helsinki|turku|åbo|vaasa|vasa|oulu|viipuri|pohjanmaa|ostrobothnia)\b/i, language: 'Swedish and Finnish',
    records: 'Communion books and parish registers from the 1600s, written in Swedish until the late 1800s; the same person may have a Swedish and a Finnish name.',
    sites: 'HisKi parish index (hiski.genealogia.fi), National Archives (narc.fi), digi.kansalliskirjasto.fi newspapers' },
  { country: 'Germany', places: /\b(germany|deutschland|german empire|prussia|preu(ß|ss)en|bavaria|bayern|baden|w(ü|ue?)rttemberg|hesse|hessen|saxony|sachsen|hanover|hannover|westphalia|westfalen|rhineland|pfalz|palatinate|pomerania|pommern|silesia|schlesien|mecklenburg|holstein|schleswig|oldenburg|thuringia|thüringen|berlin|hamburg|bremen|württemberg)\b/i, language: 'German (old handwriting) and Latin',
    records: 'Civil registration from 1876 (from about 1798 west of the Rhine). Church books from the 1500s–1600s name parents, occupations and godparents. Local family books (Ortsfamilienbücher) rebuild whole villages.',
    sites: 'Online Ortsfamilienbücher (online-ofb.de), CompGen (genealogy.net, gedbas.genealogy.net), Hessian archives (arcinsys.hessen.de), Baden registers at landesarchiv-bw.de, Matricula for Catholic books (data.matricula-online.eu), Deutsche Digitale Bibliothek newspapers' },
  { country: 'Austria and Bohemia', places: /\b(austria|österreich|vienna|wien|bohemia|böhmen|čechy|moravia|mähren|morava|czech|česk|tyrol|tirol|salzburg|styria|steiermark|slovakia|slovensko)\b/i, language: 'German, Czech and Latin',
    records: 'Parish registers (matriky) from the 1600s, often naming grandparents from about 1800.',
    sites: 'Matricula (data.matricula-online.eu), Porta fontium (portafontium.eu), Moravian archives (mza.cz), Třeboň archive (digi.ceskearchivy.cz), ANNO newspapers (anno.onb.ac.at)' },
  { country: 'Switzerland', places: /\b(switzerland|schweiz|suisse|z(ü|u)rich|bern|berne|basel|luzern|aargau|graub(ü|u)nden|appenzell|glarus|vaud|ticino)\b/i, language: 'German, French or Italian',
    records: 'Every family has a place of citizenship (Heimatort) whose registers hold its records, wherever it lived. Parish books from the 1500s.',
    sites: 'Historical Dictionary of Switzerland (hls-dhs-dss.ch), cantonal archives, e-newspaperarchives.ch' },
  { country: 'Netherlands', places: /\b(netherlands|nederland|holland|amsterdam|rotterdam|friesland|groningen|zeeland|gelderland|utrecht|overijssel|drenthe|limburg|brabant)\b/i, language: 'Dutch',
    records: 'Civil registration from 1811; marriage records name both sets of parents. Church books before that. Patronymics until 1811 in the north.',
    sites: 'Open Archives (use the archive search for civil records), Delpher newspapers (delpher.nl), AlleGroningers, Tresoar' },
  { country: 'Belgium', places: /\b(belgium|belgi(ë|que)|flanders|vlaanderen|wallon|antwerp|ghent|gent|liège|bruges|brugge|hainaut|namur)\b/i, language: 'Dutch or French',
    records: 'Civil registration from 1796; parish registers from about 1600.', sites: 'Open Archives, State Archives (search.arch.be), Geneanet indexes that are open' },
  { country: 'France', places: /\b(france|paris|alsace|lorraine|normand(y|ie)|brittany|bretagne|burgundy|bourgogne|provence|picardie|savoie|gascogne|languedoc|champagne)\b/i, language: 'French',
    records: 'Civil registration from 1792 with parents’ names, plus ten-yearly tables. Parish registers from 1539 and in most places from the 1600s.',
    sites: 'Departmental archives (each département has a free site), Gallica (gallica.bnf.fr), Mémoire des hommes (memoiredeshommes.defense.gouv.fr)' },
  { country: 'Italy', places: /\b(italy|italia|sicily|sicilia|naples|napoli|calabria|campania|puglia|abruzzo|molise|basilicata|piemonte|piedmont|lombardy|lombardia|veneto|toscana|tuscany|genoa|genova|palermo|roma|rome|sardinia)\b/i, language: 'Italian and Latin',
    records: 'Civil registration from 1809 in the south, 1866–1871 elsewhere; acts name parents and occupations, and marriage files hold copies of earlier acts. Women keep their maiden name for life.',
    sites: 'Portale Antenati (antenati.cultura.gov.it)' },
  { country: 'Poland and Galicia', places: /\b(poland|polska|galicia|warsaw|warszawa|krak(ó|o)w|cracow|pozna(ń|n)|lw(ó|o)w|lemberg|masovia|silesia|pozen|posen)\b/i, language: 'Polish, Latin, German or Russian',
    records: 'Parish registers in Latin; civil-church registers from 1808 in long narrative form; Russian used 1868–1918 in the Russian part. Spelling of a surname changes with the partition.',
    sites: 'Geneteka (geneteka.genealodzy.pl), Szukaj w Archiwach (szukajwarchiwach.gov.pl), Metryki (metryki.genealodzy.pl), Poznań Project (poznan-project.psnc.pl), Polona' },
  { country: 'Canada', places: /\b(canada|ontario|quebec|québec|nova scotia|new brunswick|prince edward island|manitoba|saskatchewan|alberta|british columbia|newfoundland|upper canada|lower canada|acadia)\b/i,
    records: 'Census every ten years from 1851. Quebec parish registers from 1621 name both parents, and wives keep maiden names. Provincial registration from the 1860s–1900s.',
    sites: 'Library and Archives Canada (library-archives.canada.ca), BAnQ (banq.qc.ca), Nova Scotia Archives (archives.novascotia.ca), New Brunswick Archives (archives.gnb.ca), Canadiana, Our Digital World newspapers' },
  { country: 'Australia', places: /\b(australia|new south wales|nsw|victoria, australia|queensland|tasmania|van diemen|south australia|western australia|sydney|melbourne|brisbane|hobart|adelaide|perth, )\b/i,
    records: 'Civil registration from 1838–1856 by colony; Victorian certificates name parents and birthplaces. Convict and assisted-passage lists describe individuals. No census returns survive.',
    sites: 'Trove newspapers (trove.nla.gov.au), Libraries Tasmania names index, state archives, Convict Records (convictrecords.com.au)' },
  { country: 'New Zealand', places: /\b(new zealand|aotearoa|auckland|wellington|otago|canterbury, n|dunedin|christchurch|taranaki|hawke)/i,
    records: 'Registration from 1848; passenger lists of assisted immigrants from 1839; cemetery databases by council.',
    sites: 'Papers Past newspapers (paperspast.natlib.govt.nz), Archives New Zealand, Online Cenotaph (aucklandmuseum.com), Te Ara' },
  { country: 'Spain and Latin America', places: /\b(spain|españa|mexico|méxico|cuba|puerto rico|argentina|chile|peru|perú|colombia|venezuela|guatemala|galicia, spain|asturias|andaluc|catalu|basque|jalisco|sonora)\b/i, language: 'Spanish and Latin',
    records: 'Parish registers from the 1500s, civil registration from the 1860s–1880s. Two surnames: father’s then mother’s, which gives the maternal line directly.',
    sites: 'PARES (pares.mcu.es), national digital newspaper libraries (hemerotecadigital.bne.es, hndm.unam.mx)' },
  { country: 'Portugal and Brazil', places: /\b(portugal|azores|açores|madeira|lisbo(n|a)|porto|brazil|brasil|são paulo|rio de janeiro)\b/i, language: 'Portuguese',
    records: 'Parish registers (batismos, casamentos, óbitos) from the 1500s, naming grandparents from about 1700; civil registration from 1911 in Portugal and 1889 in Brazil.',
    sites: 'Tombo (tombo.pt, digitarq.arquivos.pt), Azores archives (culturacores.azores.gov.pt), Hemeroteca Digital (memoria.bn.gov.br)' },
  { country: 'Eastern Europe and Russia', places: /\b(russia|ukraine|belarus|lithuania|latvia|estonia|romania|moldova|bessarabia|odessa|kiev|kyiv|minsk|vilnius|vilna|riga|hungary|magyar|budapest|serbia|croatia|slovenia|transylvania)\b/i, language: 'the local language, Russian, German, Hungarian or Latin',
    records: 'Church and synagogue registers from the 1700s, revision lists (tax censuses) 1772–1858, 1897 census in parts. Borders and place names changed: search the historical German, Polish, Russian and Hungarian names.',
    sites: 'Raduraksti (raduraksti.arhivi.lv), Saaga (ra.ee/dgs), epaveldas.lt, Hungaricana (library.hungaricana.hu), Black Sea German research (blackseagr.org), Odessa3 collection' },
];

const JEWISH = 'If the family was Jewish: JewishGen town pages, Yad Vashem names database, Arolsen Archives, yizkor book translations and landsmanshaft burial lists.';
const AFRICAN_AMERICAN = 'If the family was African American: before 1870 enslaved people are named mainly in owners’ probate, bills of sale and plantation papers; use Freedmen’s Bureau and Freedman’s Bank records, the 1870 census, U.S. Colored Troops files and the Last Seen advertisements (informationwanted.org).';

/** The guide with the longest match, so "New Hampshire" is not read as Hampshire nor "New South Wales" as Wales. */
const guideFor = (text: string) => GUIDES
  .map((g) => ({ g, length: g.places.exec(text)?.[0].length ?? 0 }))
  .reduce<{ g?: (typeof GUIDES)[number]; length: number }>((best, x) => (x.length > best.length ? x : best), { length: 0 }).g;

/** Places run from small to large, so the end decides: "Kent, Connecticut" is not in England. */
const guideOfPlace = (place: string) => {
  for (const part of place.split(',').reverse()) {
    const guide = guideFor(part);
    if (guide) return guide;
  }
  return guideFor(place);
};

const matching = (places: (string | null | undefined)[]) =>
  [...new Set(places.flatMap((p) => (p ? guideOfPlace(p) ?? [] : [])))].slice(0, 3);

/** ISO country hint for the search engine, when the places point to one country. */
const ISO: Record<string, string> = {
  'United States': 'us', 'England and Wales': 'gb', Scotland: 'gb', Ireland: 'ie', Norway: 'no', Sweden: 'se', Denmark: 'dk', Finland: 'fi', Germany: 'de',
  Switzerland: 'ch', Netherlands: 'nl', Belgium: 'be', France: 'fr', Italy: 'it', Canada: 'ca', Australia: 'au', 'New Zealand': 'nz',
};
export function countryCode(places: (string | null | undefined)[]): string | undefined {
  const found = matching(places);
  return found.length === 1 ? ISO[found[0].country] : undefined;
}

/** What records should exist for these places and years, and where they can be read for free. */
export function archiveGuide(places: (string | null | undefined)[], year: number | null): string {
  const found = matching(places);
  const lines = found.map((g) => `- ${g.country}: ${g.records}${g.language ? ` Records are in ${g.language}; search in that language and translate what you quote.` : ''} Free collections: ${g.sites}.`);
  if (found.length === 0) lines.push('- The country is not known yet. Work it out first from the surname, occupation, religion and later records, then use that country’s archives.');
  if (found.some((g) => g.country === 'United States')) lines.push(`- ${AFRICAN_AMERICAN}`);
  if (found.some((g) => /Germany|Austria|Poland|Eastern Europe/.test(g.country))) lines.push(`- ${JEWISH}`);
  if (year !== null && year < 1700) lines.push('- Before 1700 most families are documented only through parish registers, wills, land and court records, and printed pedigrees that are often wrong. Treat a printed pedigree without a cited record as a lead.');
  return lines.join('\n');
}
