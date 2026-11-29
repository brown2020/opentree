import {
  child,
  childValue,
  children,
  isPointer,
  lexGedcom,
  stripXref,
  type GedcomNode,
} from './lexer';
import { FAMILY_FACT_TAGS, INDIVIDUAL_FACT_TAGS } from './factTypes';
import type {
  GedcomCitation,
  GedcomDocument,
  GedcomFact,
  GedcomFamily,
  GedcomHeader,
  GedcomIndividual,
  GedcomMediaObject,
  GedcomMediaRef,
  GedcomName,
  GedcomSource,
  Pedigree,
  PreservedTag,
} from './types';

/** Limits on preserved (unmodeled) tags so one odd record cannot bloat a document. */
const MAX_PRESERVED_PER_RECORD = 60;
const MAX_PRESERVED_VALUE = 500;

interface Context {
  notes: Map<string, string>;
  media: Map<string, GedcomMediaObject>;
  sources: Map<string, GedcomSource>;
  repositories: Map<string, { name: string }>;
  tags: Map<string, string>;
  warnings: string[];
  customTags: Record<string, number>;
  citationCount: number;
  factCount: number;
}

/** Parse GEDCOM 5.5.1 text into a structured document. Never throws on bad data. */
export function parseGedcomDocument(content: string): GedcomDocument {
  const { records, warnings, lineCount } = lexGedcom(content);
  const ctx: Context = {
    notes: new Map(),
    media: new Map(),
    sources: new Map(),
    repositories: new Map(),
    tags: new Map(),
    warnings: [...warnings],
    customTags: {},
    citationCount: 0,
    factCount: 0,
  };
  for (const record of records) countCustomTags(record, ctx.customTags);

  const skippedRecords: Record<string, number> = {};
  let header: GedcomHeader = {};

  // Pass 1: records others point at.
  for (const record of records) {
    switch (record.tag) {
      case 'NOTE':
        if (record.xref) ctx.notes.set(record.xref, record.value);
        break;
      case 'REPO':
        if (record.xref) ctx.repositories.set(record.xref, { name: childValue(record, 'NAME') });
        break;
      case 'OBJE':
        if (record.xref) ctx.media.set(record.xref, parseMediaRecord(record, ctx));
        break;
      case '_MTTAG':
        if (record.xref) ctx.tags.set(record.xref, childValue(record, 'NAME') || record.value);
        break;
    }
  }
  for (const record of records) {
    if (record.tag === 'SOUR' && record.xref) {
      ctx.sources.set(record.xref, parseSourceRecord(record, ctx));
    }
  }

  // Pass 2: people and families.
  const individuals: GedcomIndividual[] = [];
  const families: GedcomFamily[] = [];
  for (const record of records) {
    switch (record.tag) {
      case 'HEAD':
        header = parseHeader(record);
        break;
      case 'INDI':
        if (!record.xref) {
          ctx.warnings.push(`Line ${record.line}: INDI record without an ID was skipped`);
          break;
        }
        individuals.push(parseIndividual(record, ctx));
        break;
      case 'FAM':
        if (!record.xref) {
          ctx.warnings.push(`Line ${record.line}: FAM record without an ID was skipped`);
          break;
        }
        families.push(parseFamily(record, ctx));
        break;
      case 'NOTE':
      case 'SOUR':
      case 'REPO':
      case 'OBJE':
      case 'TRLR':
        break;
      default:
        skippedRecords[record.tag] = (skippedRecords[record.tag] ?? 0) + 1;
    }
  }

  if (header.charset && !/^(UTF-?8|UNICODE|ASCII)$/i.test(header.charset)) {
    ctx.warnings.push(
      `File declares character set ${header.charset}; it was read as UTF-8, so accented letters may look wrong.`
    );
  }

  validateLinks(individuals, families, ctx.warnings);

  const droppedTags: Record<string, number> = {};
  const walk = (node: GedcomNode, path: string) => {
    for (const c of node.children) {
      const childPath = `${path}.${c.tag}`;
      if (!c.used) droppedTags[childPath] = (droppedTags[childPath] ?? 0) + 1;
      walk(c, childPath);
    }
  };
  for (const record of records) {
    if (['INDI', 'FAM', 'SOUR', 'OBJE', 'NOTE', 'REPO'].includes(record.tag)) walk(record, record.tag);
  }

  return {
    header,
    individuals,
    families,
    sources: [...ctx.sources.values()],
    media: [...ctx.media.values()],
    warnings: ctx.warnings,
    stats: {
      lines: lineCount,
      individuals: individuals.length,
      families: families.length,
      sources: ctx.sources.size,
      notes: ctx.notes.size,
      media: ctx.media.size,
      repositories: ctx.repositories.size,
      citations: ctx.citationCount,
      facts: ctx.factCount,
    },
    customTags: ctx.customTags,
    droppedTags,
    skippedRecords,
  };
}

function countCustomTags(node: GedcomNode, counts: Record<string, number>) {
  if (node.tag.startsWith('_')) counts[node.tag] = (counts[node.tag] ?? 0) + 1;
  for (const c of node.children) countCustomTags(c, counts);
}

function preserve(node: GedcomNode): PreservedTag {
  node.used = true;
  const tag: PreservedTag = { t: node.tag };
  if (node.value) tag.v = node.value.slice(0, MAX_PRESERVED_VALUE);
  if (node.children.length > 0) tag.c = node.children.slice(0, 20).map(preserve);
  return tag;
}

function pushPreserved(list: PreservedTag[], node: GedcomNode) {
  if (list.length < MAX_PRESERVED_PER_RECORD) list.push(preserve(node));
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', bull: '•', ndash: '–',
  mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', aelig: 'æ',
  AElig: 'Æ', copy: '©',
};

// Latin letters with diacritics: &aring; &oslash; &eacute; &Uuml; &ccedil; …
const MARKS: Record<string, string> = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030a', cedil: '\u0327' };
for (const base of 'aeiouyAEIOUYncNC') {
  for (const [name, mark] of Object.entries(MARKS)) {
    const composed = (base + mark).normalize('NFC');
    if (composed.length === 1) ENTITIES[`${base}${name}`] = composed;
  }
}
Object.assign(ENTITIES, { oslash: 'ø', Oslash: 'Ø', szlig: 'ß', eth: 'ð', ETH: 'Ð', thorn: 'þ', THORN: 'Þ', oelig: 'œ', OElig: 'Œ', laquo: '«', raquo: '»', deg: '°', frac12: '½', sect: '§', para: '¶', middot: '·', times: '×', iexcl: '¡', iquest: '¿', reg: '®', trade: '™', euro: '€', pound: '£' });

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code] ?? match;
  });
}

const MAX_STORY = 20000;

/** Plain text from an Ancestry story (_META: XML lines wrapping escaped HTML). */
export function ancestryStoryText(meta: string): string {
  const html = decodeEntities(
    meta.replace(/<line\s*\/>/g, '\n').replace(/<\/line>/g, '\n').replace(/<[^>]+>/g, '')
  );
  const text = decodeEntities(
    html
      .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, '\n')
      .replace(/<\/td>/gi, ' ')
      .replace(/<[^>]+>/g, '')
  );
  const cleaned = text
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((l, i, all) => l || (i > 0 && all[i - 1]))
    .join('\n')
    .trim();
  return cleaned.length > MAX_STORY ? `${cleaned.slice(0, MAX_STORY)}…` : cleaned;
}

function parseHeader(record: GedcomNode): GedcomHeader {
  const sour = child(record, 'SOUR');
  const gedc = child(record, 'GEDC');
  // Ancestry nests _TREE under HEAD.SOUR; older exports put it at level 1.
  const tree = child(record, '_TREE') ?? (sour ? child(sour, '_TREE') : undefined);
  return {
    sourceSystem: sour?.value.trim() || undefined,
    sourceName: sour ? childValue(sour, 'NAME') || undefined : undefined,
    sourceVersion: sour ? childValue(sour, 'VERS') || undefined : undefined,
    treeName: tree?.value.trim() || undefined,
    gedcomVersion: gedc ? childValue(gedc, 'VERS') || undefined : undefined,
    charset: childValue(record, 'CHAR') || undefined,
    date: childValue(record, 'DATE') || undefined,
    fileName: childValue(record, 'FILE') || undefined,
  };
}

function resolveNote(node: GedcomNode, ctx: Context): string {
  if (isPointer(node.value)) {
    const id = stripXref(node.value);
    const text = ctx.notes.get(id);
    if (text === undefined) ctx.warnings.push(`Line ${node.line}: note @${id}@ not found`);
    return text ?? '';
  }
  return node.value;
}

function parseNotes(node: GedcomNode, ctx: Context): string[] {
  return children(node, 'NOTE')
    .map((n) => resolveNote(n, ctx).trim())
    .filter(Boolean);
}

function mediaType(file: GedcomNode | undefined): string | undefined {
  const form = file ? child(file, 'FORM') : undefined;
  if (!form) return undefined;
  return (childValue(form, 'TYPE') || childValue(form, '_MTYPE') || '').toLowerCase() || undefined;
}

function parseMediaRecord(record: GedcomNode, ctx: Context): GedcomMediaObject {
  const outerForm = childValue(record, 'FORM') || undefined;
  const outerTitle = childValue(record, 'TITL') || undefined;
  const media: GedcomMediaObject = {
    xref: record.xref ?? '',
    files: children(record, 'FILE').map((f) => ({
      file: f.value.trim(),
      form: childValue(f, 'FORM') || outerForm,
      title: childValue(f, 'TITL') || outerTitle,
      type: mediaType(f),
    })),
    title: outerTitle,
    notes: parseNotes(record, ctx),
  };
  const date = childValue(record, 'DATE');
  const place = childValue(record, 'PLAC');
  const description = childValue(record, '_DSCR');
  const meta = childValue(record, '_META');
  const oid = childValue(record, '_OID');
  if (date) media.date = date;
  if (place) media.place = place;
  if (description) media.description = description;
  if (meta) {
    const text = ancestryStoryText(meta);
    if (text) media.text = text;
  }
  if (oid) media.ancestryId = oid;
  return media;
}

function mediaRefFromRecord(xref: string, record: GedcomMediaObject | undefined): GedcomMediaRef {
  const file = record?.files[0];
  const ref: GedcomMediaRef = { xref };
  if (file?.file) ref.file = file.file;
  if (file?.form) ref.form = file.form;
  if (file?.title ?? record?.title) ref.title = file?.title ?? record?.title;
  if (file?.type) ref.type = file.type;
  if (record?.date) ref.date = record.date;
  if (record?.place) ref.place = record.place;
  if (record?.description) ref.description = record.description;
  if (record?.text) ref.text = record.text;
  else if (record?.notes.length) ref.text = record.notes.join('\n\n');
  if (record?.ancestryId) ref.ancestryId = record.ancestryId;
  return ref;
}

function parseMediaRefs(node: GedcomNode, ctx: Context): GedcomMediaRef[] {
  const refs: GedcomMediaRef[] = [];
  for (const obje of children(node, 'OBJE')) {
    let ref: GedcomMediaRef;
    if (isPointer(obje.value)) {
      const xref = stripXref(obje.value);
      const record = ctx.media.get(xref);
      if (!record) ctx.warnings.push(`Line ${obje.line}: media @${xref}@ not found`);
      ref = mediaRefFromRecord(xref, record);
    } else {
      ref = mediaRefFromRecord('', parseMediaRecord(obje, ctx));
      delete ref.xref;
    }
    if (/^y/i.test(childValue(obje, '_PRIM'))) ref.primary = true;
    refs.push(ref);
  }
  return refs;
}

function parseSourceRecord(record: GedcomNode, ctx: Context): GedcomSource {
  const source: GedcomSource = {
    xref: record.xref ?? '',
    title: childValue(record, 'TITL') || childValue(record, 'ABBR') || record.value.trim() || 'Untitled source',
    notes: parseNotes(record, ctx),
    media: parseMediaRefs(record, ctx),
    extra: [],
  };
  const known = new Set(['TITL', 'NOTE', 'OBJE', 'AUTH', 'PUBL', 'ABBR', 'TEXT', 'REPO', '_APID']);
  const author = childValue(record, 'AUTH');
  const publication = childValue(record, 'PUBL');
  const abbreviation = childValue(record, 'ABBR');
  const text = childValue(record, 'TEXT');
  const apid = childValue(record, '_APID');
  if (author) source.author = author;
  if (publication) {
    // Ancestry adds PUBL.PLAC and PUBL.DATE; fold them into the publication text.
    const publ = child(record, 'PUBL')!;
    const details = [childValue(publ, 'PLAC'), childValue(publ, 'DATE')].filter(Boolean).join(', ');
    source.publication = details ? `${publication} (${details})` : publication;
  }
  if (abbreviation) source.abbreviation = abbreviation;
  if (text) source.text = text;
  if (apid) source.apid = apid;
  const repo = child(record, 'REPO');
  if (repo) {
    const name = isPointer(repo.value)
      ? ctx.repositories.get(stripXref(repo.value))?.name
      : repo.value.trim() || childValue(repo, 'NAME');
    if (name) source.repository = name;
    const caln = childValue(repo, 'CALN');
    if (caln) source.callNumber = caln;
  }
  for (const c of record.children) {
    if (!known.has(c.tag)) pushPreserved(source.extra, c);
  }
  return source;
}

function parseCitations(node: GedcomNode, ctx: Context): GedcomCitation[] {
  const citations: GedcomCitation[] = [];
  for (const sour of children(node, 'SOUR')) {
    ctx.citationCount++;
    const citation: GedcomCitation = {};
    if (isPointer(sour.value)) {
      citation.sourceXref = stripXref(sour.value);
      const source = ctx.sources.get(citation.sourceXref);
      if (source) citation.title = source.title;
      else ctx.warnings.push(`Line ${sour.line}: source @${citation.sourceXref}@ not found`);
    } else if (sour.value.trim()) {
      citation.title = sour.value.trim();
    }
    const extra: PreservedTag[] = [];
    for (const c of sour.children) {
      c.used = true;
      switch (c.tag) {
        case 'PAGE': citation.page = c.value.trim(); break;
        case 'QUAY': citation.quality = c.value.trim(); break;
        case '_APID': citation.apid = c.value.trim(); break;
        case 'NOTE': {
          const text = resolveNote(c, ctx).trim();
          if (text) (citation.notes ??= []).push(text);
          break;
        }
        case 'DATA': {
          const date = childValue(c, 'DATE');
          const text = children(c, 'TEXT').map((t) => t.value).join('\n').trim();
          const www = childValue(c, 'WWW');
          if (date) citation.date = date;
          if (text) citation.text = text;
          if (www) citation.url = www;
          break;
        }
        case 'TEXT': citation.text = c.value.trim(); break;
        case 'WWW': citation.url = c.value.trim(); break;
        case 'OBJE': break;
        default: pushPreserved(extra, c);
      }
    }
    const media = parseMediaRefs(sour, ctx);
    if (media.length > 0) citation.media = media;
    if (extra.length > 0) citation.extra = extra;
    citations.push(citation);
  }
  return citations;
}

function parseFact(node: GedcomNode, ctx: Context): GedcomFact {
  ctx.factCount++;
  node.used = true;
  const fact: GedcomFact = { tag: node.tag };
  const value = node.value.trim();
  if (value && value !== 'Y') fact.value = value;
  const extra: PreservedTag[] = [];
  for (const c of node.children) {
    c.used = true;
    switch (c.tag) {
      case 'TYPE': fact.type = c.value.trim(); break;
      case 'DATE': fact.date = c.value.trim(); break;
      case 'PLAC': {
        fact.place = c.value.trim();
        const map = child(c, 'MAP');
        if (map) {
          const lat = childValue(map, 'LATI');
          const long = childValue(map, 'LONG');
          if (lat) fact.latitude = lat;
          if (long) fact.longitude = long;
        }
        break;
      }
      case 'ADDR': fact.address = c.value.trim(); break;
      case 'AGE': fact.age = c.value.trim(); break;
      case 'CAUS': fact.cause = c.value.trim(); break;
      case 'AGNC': fact.agency = c.value.trim(); break;
      case 'NOTE': case 'SOUR': case 'OBJE': break;
      default: pushPreserved(extra, c);
    }
  }
  const notes = parseNotes(node, ctx);
  const citations = parseCitations(node, ctx);
  const media = parseMediaRefs(node, ctx);
  if (notes.length > 0) fact.notes = notes;
  if (citations.length > 0) fact.citations = citations;
  if (media.length > 0) fact.media = media;
  if (extra.length > 0) fact.extra = extra;
  return fact;
}

export function parseNameValue(value: string): { given: string; surname: string; suffix?: string } {
  const match = /^([^/]*)(?:\/([^/]*)\/?(.*))?$/.exec(value.trim());
  if (!match) return { given: value.trim(), surname: '' };
  const given = match[1].trim();
  const surname = (match[2] ?? '').trim();
  const suffix = (match[3] ?? '').trim();
  return suffix ? { given, surname, suffix } : { given, surname };
}

function parseName(node: GedcomNode, ctx: Context): GedcomName {
  const parsed = parseNameValue(node.value);
  const name: GedcomName = {
    full: node.value.replace(/\//g, '').replace(/\s+/g, ' ').trim(),
    given: childValue(node, 'GIVN') || parsed.given,
    surname: childValue(node, 'SURN') || parsed.surname,
  };
  const prefix = childValue(node, 'NPFX');
  const suffix = childValue(node, 'NSFX') || parsed.suffix;
  const nickname = childValue(node, 'NICK');
  const type = childValue(node, 'TYPE') || childValue(node, '_TYPE');
  if (prefix) name.prefix = prefix;
  if (suffix) name.suffix = suffix;
  if (nickname) name.nickname = nickname;
  if (type) name.type = type.toLowerCase();
  const citations = parseCitations(node, ctx);
  if (citations.length > 0) name.citations = citations;
  return name;
}

function parsePedigree(value: string | undefined): Pedigree | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  if (!v) return undefined;
  if (v === 'birth' || v === 'natural' || v === 'biological') return 'birth';
  if (v.startsWith('adopt')) return 'adopted';
  if (v.startsWith('step')) return 'step';
  if (v.startsWith('foster')) return 'foster';
  if (v.startsWith('seal')) return 'sealing';
  if (v.startsWith('guardian')) return 'guardian';
  return 'unknown';
}

const INDI_HANDLED = new Set(['NAME', 'SEX', 'FAMC', 'FAMS', 'NOTE', 'SOUR', 'OBJE', '_MTTAG', '_PHOTO', '_WLNK']);

function parseIndividual(record: GedcomNode, ctx: Context): GedcomIndividual {
  const sexValue = childValue(record, 'SEX').toUpperCase();
  const indi: GedcomIndividual = {
    xref: record.xref ?? '',
    names: children(record, 'NAME').map((n) => parseName(n, ctx)),
    sex: sexValue === 'M' || sexValue === 'F' ? sexValue : 'U',
    facts: [],
    famc: children(record, 'FAMC')
      .filter((f) => isPointer(f.value))
      .map((f) => {
        const pedigree = parsePedigree(childValue(f, 'PEDI'));
        return pedigree
          ? { familyXref: stripXref(f.value), pedigree }
          : { familyXref: stripXref(f.value) };
      }),
    fams: children(record, 'FAMS')
      .filter((f) => isPointer(f.value))
      .map((f) => stripXref(f.value)),
    notes: parseNotes(record, ctx),
    citations: parseCitations(record, ctx),
    media: parseMediaRefs(record, ctx),
    tags: children(record, '_MTTAG')
      .map((t) => (isPointer(t.value) ? ctx.tags.get(stripXref(t.value)) : t.value.trim()))
      .filter((t): t is string => !!t),
    extra: [],
  };

  // Ancestry puts record citations on SEX too; keep them with the person's citations.
  const sex = child(record, 'SEX');
  if (sex) indi.citations.push(...parseCitations(sex, ctx));

  // Ancestry web links: TITL plus the URL in NOTE.
  for (const link of children(record, '_WLNK')) {
    const url = childValue(link, 'NOTE') || link.value.trim();
    const title = childValue(link, 'TITL');
    if (url || title) indi.media.push({ type: 'link', ...(url ? { file: url } : {}), ...(title ? { title } : {}) });
  }

  const photo = child(record, '_PHOTO');
  if (photo && isPointer(photo.value)) {
    const xref = stripXref(photo.value);
    const existing = indi.media.find((m) => m.xref === xref);
    if (existing) existing.primary = true;
    else indi.media.unshift({ ...mediaRefFromRecord(xref, ctx.media.get(xref)), primary: true });
  }

  for (const c of record.children) {
    if (INDIVIDUAL_FACT_TAGS.has(c.tag)) indi.facts.push(parseFact(c, ctx));
    else if (!INDI_HANDLED.has(c.tag)) pushPreserved(indi.extra, c);
  }
  return indi;
}

const FAM_HANDLED = new Set(['HUSB', 'WIFE', 'CHIL', 'NOTE', 'SOUR', 'OBJE']);

function parseFamily(record: GedcomNode, ctx: Context): GedcomFamily {
  const fam: GedcomFamily = {
    xref: record.xref ?? '',
    children: children(record, 'CHIL')
      .filter((c) => isPointer(c.value))
      .map((c) => {
        const pedi = parsePedigree(childValue(c, 'PEDI'));
        const fatherPedigree = parsePedigree(childValue(c, '_FREL')) ?? pedi;
        const motherPedigree = parsePedigree(childValue(c, '_MREL')) ?? pedi;
        return {
          xref: stripXref(c.value),
          ...(fatherPedigree ? { fatherPedigree } : {}),
          ...(motherPedigree ? { motherPedigree } : {}),
        };
      }),
    facts: [],
    notes: parseNotes(record, ctx),
    citations: parseCitations(record, ctx),
    media: parseMediaRefs(record, ctx),
    extra: [],
  };
  const husb = child(record, 'HUSB');
  const wife = child(record, 'WIFE');
  if (husb && isPointer(husb.value)) fam.husband = stripXref(husb.value);
  if (wife && isPointer(wife.value)) fam.wife = stripXref(wife.value);

  for (const c of record.children) {
    if (FAMILY_FACT_TAGS.has(c.tag)) fam.facts.push(parseFact(c, ctx));
    else if (!FAM_HANDLED.has(c.tag)) pushPreserved(fam.extra, c);
  }
  return fam;
}

function validateLinks(
  individuals: GedcomIndividual[],
  families: GedcomFamily[],
  warnings: string[]
) {
  const indiIds = new Set(individuals.map((i) => i.xref));
  const seen = new Set<string>();
  for (const indi of individuals) {
    if (seen.has(indi.xref)) warnings.push(`Duplicate individual ID @${indi.xref}@`);
    seen.add(indi.xref);
  }
  let missing = 0;
  for (const fam of families) {
    for (const id of [fam.husband, fam.wife, ...fam.children.map((c) => c.xref)]) {
      if (id && !indiIds.has(id)) missing++;
    }
  }
  if (missing > 0) {
    warnings.push(`${missing} family link(s) point to people not in the file; those links were skipped.`);
  }
}
