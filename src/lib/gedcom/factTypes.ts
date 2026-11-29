/** Individual event and attribute tags OpenTree models as facts. */
export const INDIVIDUAL_FACT_TAGS = new Set([
  'BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'ADOP', 'BARM', 'BASM', 'BLES',
  'CHRA', 'CONF', 'FCOM', 'ORDN', 'NATU', 'EMIG', 'IMMI', 'CENS', 'PROB', 'WILL',
  'GRAD', 'RETI', 'EVEN', 'CAST', 'DSCR', 'EDUC', 'IDNO', 'NATI', 'NCHI', 'NMR',
  'OCCU', 'PROP', 'RELI', 'RESI', 'SSN', 'TITL', 'FACT',
  // Ancestry writes a person-level MARR/DIV when the spouse is not in the tree
  'MARR', 'DIV', 'ENGA',
  // Ancestry and other vendor facts
  '_MILT', '_DCAUSE', '_EMPLOY', '_FUN', '_DEG', '_ELEC', '_MDCL', '_HEIG',
  '_WEIG', '_EXCM', '_DNA', '_ORIG', '_DEST', '_MILTID', '_MISN', '_NAMS',
]);

export const FAMILY_FACT_TAGS = new Set([
  'MARR', 'DIV', 'ENGA', 'MARB', 'MARC', 'MARL', 'MARS', 'ANUL', 'DIVF', 'CENS',
  'EVEN', 'RESI', 'FACT', '_SEPR', '_MBON', 'NCHI',
]);

export const FACT_LABELS: Record<string, string> = {
  BIRT: 'Birth', CHR: 'Christening', BAPM: 'Baptism', DEAT: 'Death', BURI: 'Burial',
  CREM: 'Cremation', ADOP: 'Adoption', BARM: 'Bar Mitzvah', BASM: 'Bat Mitzvah',
  BLES: 'Blessing', CHRA: 'Adult Christening', CONF: 'Confirmation',
  FCOM: 'First Communion', ORDN: 'Ordination', NATU: 'Naturalization',
  EMIG: 'Emigration', IMMI: 'Immigration', CENS: 'Census', PROB: 'Probate',
  WILL: 'Will', GRAD: 'Graduation', RETI: 'Retirement', EVEN: 'Event',
  CAST: 'Caste', DSCR: 'Description', EDUC: 'Education', IDNO: 'ID Number',
  NATI: 'Nationality', NCHI: 'Number of Children', NMR: 'Number of Marriages',
  OCCU: 'Occupation', PROP: 'Property', RELI: 'Religion', RESI: 'Residence',
  SSN: 'Social Security Number', TITL: 'Title', FACT: 'Fact',
  MARR: 'Marriage', DIV: 'Divorce', ENGA: 'Engagement', MARB: 'Marriage Banns',
  MARC: 'Marriage Contract', MARL: 'Marriage License', MARS: 'Marriage Settlement',
  ANUL: 'Annulment', DIVF: 'Divorce Filed', _SEPR: 'Separation', _MBON: 'Marriage Bond',
  _MILT: 'Military', _DCAUSE: 'Cause of Death', _EMPLOY: 'Employment', _FUN: 'Funeral',
  _DEG: 'Degree', _ELEC: 'Elected', _MDCL: 'Medical', _HEIG: 'Height', _WEIG: 'Weight',
  _EXCM: 'Excommunication', _DNA: 'DNA', _ORIG: 'Origin', _DEST: 'Destination',
  _MILTID: 'Military ID', _MISN: 'Mission', _NAMS: 'Namesake',
};

export function factLabel(tag: string, type?: string): string {
  if ((tag === 'EVEN' || tag === 'FACT') && type) return type;
  return FACT_LABELS[tag] ?? (type || tag.replace(/^_/, ''));
}
