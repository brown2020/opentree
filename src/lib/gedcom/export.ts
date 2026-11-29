import { formatLine } from './lexer';
import { jsDateToGedcom } from './date';
import type { Person, Relationship, Tree, TreeMember } from '@/lib/types';
import type {
  Pedigree,
  PersonCitation,
  PersonFact,
  PersonGenealogy,
  PersonMediaLink,
  PreservedTag,
  TreeSource,
} from '@/lib/types/genealogy';
import { canViewFullPerson } from '@/lib/utils/personPrivacy';

export interface GedcomExportOptions {
  tree?: Pick<Tree, 'isPublic' | 'userId'> | null;
  userId?: string | null;
  members?: Pick<TreeMember, 'userId' | 'accessLevel'>[];
  /** Per-person genealogy detail (facts, names, notes, citations, media). */
  genealogy?: Map<string, PersonGenealogy>;
  sources?: TreeSource[];
  now?: Date;
}

interface ExportFamily {
  id: string;
  parents: string[];
  children: { id: string; pedigrees: Map<string, Pedigree> }[];
  rel: Relationship | null;
}

const PEDIGREE_TO_FREL: Record<Pedigree, string> = {
  birth: 'Natural',
  adopted: 'Adopted',
  step: 'Step',
  foster: 'Foster',
  sealing: 'Sealing',
  guardian: 'Guardian',
  unknown: 'Unknown',
};

function toDate(value: { toDate(): Date } | null | undefined): Date | null {
  return value ? value.toDate() : null;
}

function dateValue(text: string | null | undefined, ts: { toDate(): Date } | null | undefined): string | null {
  if (text) return text;
  const d = toDate(ts);
  return d ? jsDateToGedcom(d) : null;
}

/** Group parent-child links into GEDCOM families (couples or single parents). */
function buildFamilies(persons: Person[], relationships: Relationship[]): ExportFamily[] {
  const ids = new Set(persons.map((p) => p.id));
  const spouseRel = new Map<string, Relationship>();
  const pairKey = (a: string, b: string) => [a, b].sort().join('|');
  for (const rel of relationships) {
    if (rel.type === 'spouse' && ids.has(rel.person1Id) && ids.has(rel.person2Id)) {
      if (!spouseRel.has(pairKey(rel.person1Id, rel.person2Id))) {
        spouseRel.set(pairKey(rel.person1Id, rel.person2Id), rel);
      }
    }
  }

  const parentsOf = new Map<string, { id: string; pedigree: Pedigree }[]>();
  for (const rel of relationships) {
    if (rel.type !== 'parent-child' || !ids.has(rel.person1Id) || !ids.has(rel.person2Id)) continue;
    const list = parentsOf.get(rel.person2Id) ?? [];
    if (!list.some((p) => p.id === rel.person1Id)) {
      list.push({ id: rel.person1Id, pedigree: rel.pedigree ?? 'birth' });
    }
    parentsOf.set(rel.person2Id, list);
  }

  const families = new Map<string, ExportFamily>();
  const familyFor = (parents: string[]): ExportFamily => {
    const key = parents.length === 2 ? pairKey(parents[0], parents[1]) : parents[0];
    let fam = families.get(key);
    if (!fam) {
      fam = {
        id: `F${families.size + 1}`,
        parents,
        children: [],
        rel: parents.length === 2 ? spouseRel.get(key) ?? null : null,
      };
      families.set(key, fam);
    }
    return fam;
  };

  for (const rel of spouseRel.values()) familyFor([rel.person1Id, rel.person2Id]);

  for (const [childId, parents] of parentsOf) {
    const ordered = [...parents].sort(
      (a, b) => Number(a.pedigree !== 'birth') - Number(b.pedigree !== 'birth')
    );
    const unpaired = new Set(ordered.map((p) => p.id));
    const pedigreeOf = new Map(ordered.map((p) => [p.id, p.pedigree]));
    const groups: string[][] = [];

    for (const p of ordered) {
      if (!unpaired.has(p.id)) continue;
      unpaired.delete(p.id);
      const partner = ordered.find((q) => unpaired.has(q.id) && spouseRel.has(pairKey(p.id, q.id)));
      if (partner) {
        unpaired.delete(partner.id);
        groups.push([p.id, partner.id]);
      } else {
        groups.push([p.id]);
      }
    }
    // Two unmarried parents still form one family.
    const singles = groups.filter((g) => g.length === 1);
    if (groups.length === 2 && singles.length === 2) {
      groups.splice(0, 2, [singles[0][0], singles[1][0]]);
    }
    // A lone parent (typically a step-parent) is placed in a family with the
    // child's other parent they married, so the child appears in both families.
    for (const g of groups) {
      if (g.length !== 1) continue;
      const spouse = ordered.find((q) => q.id !== g[0] && spouseRel.has(pairKey(q.id, g[0])));
      if (spouse) g.unshift(spouse.id);
    }

    for (const g of groups) {
      const fam = familyFor(g);
      fam.children.push({
        id: childId,
        pedigrees: new Map(g.map((id) => [id, pedigreeOf.get(id) ?? 'birth'])),
      });
    }
  }

  return [...families.values()];
}

/** Export persons and relationships to GEDCOM 5.5.1. */
export function exportToGedcom(
  treeName: string,
  persons: Person[],
  relationships: Relationship[],
  options: GedcomExportOptions = {}
): string {
  const lines: string[] = [];
  const out = (level: number, tag: string, value?: string | null, xref?: string) =>
    lines.push(...formatLine(level, tag, value, xref));
  const genealogy = options.genealogy ?? new Map<string, PersonGenealogy>();
  const personById = new Map(persons.map((p) => [p.id, p]));
  const indiId = new Map(persons.map((p, i) => [p.id, `I${i + 1}`]));
  const families = buildFamilies(persons, relationships);

  const visible = new Map(
    persons.map((p) => [
      p.id,
      canViewFullPerson(options.tree, p, options.userId, options.members ?? []),
    ])
  );

  // Sources: tree sources plus ad-hoc ones for citations with only a title.
  const sourceXref = new Map<string, string>();
  const sourceRecords: TreeSource[] = [];
  for (const s of options.sources ?? []) {
    sourceXref.set(s.id, `S${sourceRecords.length + 1}`);
    sourceRecords.push(s);
  }
  const titleXref = new Map<string, string>();
  const citationXref = (c: PersonCitation): string | null => {
    if (c.sourceId && sourceXref.has(c.sourceId)) return sourceXref.get(c.sourceId)!;
    const title = c.sourceTitle?.trim();
    if (!title) return null;
    if (!titleXref.has(title)) {
      const xref = `S${sourceRecords.length + 1}`;
      titleXref.set(title, xref);
      sourceRecords.push({ id: `title:${title}`, title });
      sourceXref.set(`title:${title}`, xref);
    }
    return titleXref.get(title)!;
  };

  const writePreserved = (tags: PreservedTag[] | undefined, level: number) => {
    for (const t of tags ?? []) {
      out(level, t.t, t.v);
      writePreserved(t.c, level + 1);
    }
  };
  const writeNotes = (notes: string[] | undefined, level: number) => {
    for (const n of notes ?? []) out(level, 'NOTE', n);
  };
  const writeCitations = (citations: PersonCitation[] | undefined, level: number) => {
    for (const c of citations ?? []) {
      const xref = citationXref(c);
      if (!xref) continue;
      out(level, 'SOUR', `@${xref}@`);
      if (c.page) out(level + 1, 'PAGE', c.page);
      if (c.date || c.text) {
        out(level + 1, 'DATA');
        if (c.date) out(level + 2, 'DATE', c.date);
        if (c.text) out(level + 2, 'TEXT', c.text);
      }
      if (c.quality) out(level + 1, 'QUAY', c.quality);
      writeNotes(c.notes, level + 1);
      if (c.apid) out(level + 1, '_APID', c.apid);
      if (c.url && !c.date && !c.text) {
        out(level + 1, 'DATA');
        out(level + 2, 'WWW', c.url);
      } else if (c.url) {
        out(level + 1, 'WWW', c.url);
      }
      writePreserved(c.extra, level + 1);
    }
  };
  const writeMedia = (media: PersonMediaLink[] | undefined, level: number) => {
    for (const m of media ?? []) {
      if (!m.file && !m.title && !m.text && !m.description && !m.ancestryId) continue;
      out(level, 'OBJE');
      out(level + 1, 'FILE', m.file ?? '');
      out(level + 2, 'FORM', m.form || (m.file ? guessForm(m.file) : m.type === 'story' ? 'txt' : 'jpg'));
      if (m.type) out(level + 3, 'TYPE', m.type);
      if (m.title) out(level + 2, 'TITL', m.title);
      if (m.date) out(level + 1, 'DATE', m.date);
      if (m.place) out(level + 1, 'PLAC', m.place);
      if (m.description) out(level + 1, '_DSCR', m.description);
      if (m.text) out(level + 1, 'NOTE', m.text);
      if (m.ancestryId) out(level + 1, '_OID', m.ancestryId);
      if (m.primary) out(level + 1, '_PRIM', 'Y');
    }
  };
  const writeFact = (f: PersonFact, level: number) => {
    out(level, f.tag, f.value ?? (f.date || f.place ? undefined : 'Y'));
    if (f.type) out(level + 1, 'TYPE', f.type);
    if (f.date) out(level + 1, 'DATE', f.date);
    if (f.place) {
      out(level + 1, 'PLAC', f.place);
      if (f.latitude || f.longitude) {
        out(level + 2, 'MAP');
        if (f.latitude) out(level + 3, 'LATI', f.latitude);
        if (f.longitude) out(level + 3, 'LONG', f.longitude);
      }
    }
    if (f.address) out(level + 1, 'ADDR', f.address);
    if (f.age) out(level + 1, 'AGE', f.age);
    if (f.cause) out(level + 1, 'CAUS', f.cause);
    if (f.agency) out(level + 1, 'AGNC', f.agency);
    writeNotes(f.notes, level + 1);
    writeCitations(f.citations, level + 1);
    writeMedia(f.media, level + 1);
    writePreserved(f.extra, level + 1);
  };

  const famc = new Map<string, { fam: ExportFamily; pedigree?: Pedigree }[]>();
  const fams = new Map<string, ExportFamily[]>();
  for (const fam of families) {
    for (const p of fam.parents) fams.set(p, [...(fams.get(p) ?? []), fam]);
    for (const c of fam.children) {
      const peds = [...c.pedigrees.values()];
      const shared = peds.every((p) => p === peds[0]) && peds[0] !== 'birth' ? peds[0] : undefined;
      famc.set(c.id, [...(famc.get(c.id) ?? []), { fam, pedigree: shared }]);
    }
  }

  const tags = new Map<string, string>();

  // Header
  out(0, 'HEAD');
  out(1, 'SOUR', 'OpenTree');
  out(2, 'VERS', '2.0');
  out(2, 'NAME', 'OpenTree');
  out(1, 'DATE', jsDateToGedcom(options.now ?? new Date()).toUpperCase());
  out(1, 'GEDC');
  out(2, 'VERS', '5.5.1');
  out(2, 'FORM', 'LINEAGE-LINKED');
  out(1, 'CHAR', 'UTF-8');
  out(1, '_TREE', treeName);

  for (const person of persons) {
    const id = indiId.get(person.id)!;
    const g = genealogy.get(person.id);
    const full = visible.get(person.id);

    out(0, 'INDI', undefined, id);
    if (!full) {
      out(1, 'NAME', `Living /${person.lastName}/`);
      out(2, 'GIVN', 'Living');
      out(2, 'SURN', person.lastName);
      out(1, 'SEX', sexCode(person.gender));
      for (const link of famc.get(person.id) ?? []) out(1, 'FAMC', `@${link.fam.id}@`);
      for (const fam of fams.get(person.id) ?? []) out(1, 'FAMS', `@${fam.id}@`);
      continue;
    }

    const given = [person.firstName, person.middleName].filter(Boolean).join(' ');
    const primary = g?.names[0];
    out(1, 'NAME', `${given} /${person.lastName}/${primary?.suffix ? ` ${primary.suffix}` : ''}`);
    if (given) out(2, 'GIVN', given);
    if (person.lastName) out(2, 'SURN', person.lastName);
    if (primary?.prefix) out(2, 'NPFX', primary.prefix);
    if (primary?.suffix) out(2, 'NSFX', primary.suffix);
    if (primary?.nickname) out(2, 'NICK', primary.nickname);
    writeCitations(primary?.citations, 2);
    if (person.maidenName) {
      out(1, 'NAME', `${given} /${person.maidenName}/`);
      out(2, 'TYPE', 'birth');
    }
    for (const alt of g?.names.slice(1) ?? []) {
      out(1, 'NAME', `${alt.given} /${alt.surname}/${alt.suffix ? ` ${alt.suffix}` : ''}`);
      if (alt.given) out(2, 'GIVN', alt.given);
      if (alt.surname) out(2, 'SURN', alt.surname);
      if (alt.nickname) out(2, 'NICK', alt.nickname);
      if (alt.type) out(2, 'TYPE', alt.type);
      writeCitations(alt.citations, 2);
    }
    out(1, 'SEX', sexCode(person.gender));

    // Facts: profile birth/death win over imported ones (they may have been edited).
    const facts = [...(g?.facts ?? [])];
    const applyVital = (
      tag: 'BIRT' | 'DEAT',
      date: string | null,
      place: string | null
    ) => {
      const index = facts.findIndex((f) => f.tag === tag);
      if (index >= 0) {
        facts[index] = { ...facts[index], date: date ?? undefined, place: place ?? undefined };
      } else if (date || place) {
        facts.unshift({ id: tag, tag, date: date ?? undefined, place: place ?? undefined });
      }
    };
    applyVital('BIRT', dateValue(person.birthDateText, person.birthDate), person.birthPlace);
    applyVital('DEAT', dateValue(person.deathDateText, person.deathDate), person.deathPlace);
    for (const f of facts) writeFact(f, 1);
    // Imported people keep exactly the death facts they came with; "deceased" may only be inferred.
    if (!g && !person.isLiving && !facts.some((f) => f.tag === 'DEAT')) out(1, 'DEAT', 'Y');

    const notes = [...(g?.notes ?? [])];
    if (person.bio && !notes.some((n) => n.startsWith(person.bio!.slice(0, 200)))) notes.unshift(person.bio);
    writeNotes(notes, 1);
    writeCitations(g?.citations, 1);
    writeMedia(g?.media, 1);
    for (const tag of g?.tags ?? []) {
      if (!tags.has(tag)) tags.set(tag, `T${tags.size + 1}`);
      out(1, '_MTTAG', `@${tags.get(tag)}@`);
    }
    writePreserved(g?.extra, 1);

    for (const link of famc.get(person.id) ?? []) {
      out(1, 'FAMC', `@${link.fam.id}@`);
      if (link.pedigree) out(2, 'PEDI', link.pedigree);
    }
    for (const fam of fams.get(person.id) ?? []) out(1, 'FAMS', `@${fam.id}@`);
  }

  for (const fam of families) {
    out(0, 'FAM', undefined, fam.id);
    const [a, b] = fam.parents.map((id) => personById.get(id)!);
    const roles = assignRoles(a, b);
    for (const [role, person] of roles) out(1, role, `@${indiId.get(person.id)}@`);

    const allVisible = fam.parents.every((id) => visible.get(id));
    const rel = fam.rel;
    if (rel && allVisible) {
      const facts = [...(rel.facts ?? [])];
      const marrDate = dateValue(rel.marriageDateText, rel.marriageDate);
      const divDate = dateValue(rel.divorceDateText, rel.divorceDate);
      const upsert = (tag: string, date: string | null, place?: string | null) => {
        const index = facts.findIndex((f) => f.tag === tag);
        if (index >= 0) facts[index] = { ...facts[index], date: date ?? facts[index].date, place: place ?? facts[index].place };
        else if (date || place) facts.push({ id: tag, tag, date: date ?? undefined, place: place ?? undefined });
      };
      upsert('MARR', marrDate, rel.marriagePlace);
      upsert('DIV', divDate);
      for (const f of facts) writeFact(f, 1);
      writeNotes(rel.notes, 1);
      writeCitations(rel.citations, 1);
    }

    for (const c of fam.children) {
      out(1, 'CHIL', `@${indiId.get(c.id)}@`);
      const peds = [...c.pedigrees.values()];
      if (peds.some((p) => p !== 'birth')) {
        for (const [role, person] of roles) {
          const ped = c.pedigrees.get(person.id) ?? 'birth';
          out(2, role === 'HUSB' ? '_FREL' : '_MREL', PEDIGREE_TO_FREL[ped]);
        }
      }
    }
  }

  // Repositories referenced by sources
  const repoXref = new Map<string, string>();
  for (const s of sourceRecords) {
    if (s.repository && !repoXref.has(s.repository)) repoXref.set(s.repository, `R${repoXref.size + 1}`);
  }

  for (const s of sourceRecords) {
    out(0, 'SOUR', undefined, sourceXref.get(s.id));
    out(1, 'TITL', s.title);
    if (s.author) out(1, 'AUTH', s.author);
    if (s.publication) out(1, 'PUBL', s.publication);
    if (s.abbreviation) out(1, 'ABBR', s.abbreviation);
    if (s.text) out(1, 'TEXT', s.text);
    if (s.repository) {
      out(1, 'REPO', `@${repoXref.get(s.repository)}@`);
      if (s.callNumber) out(2, 'CALN', s.callNumber);
    }
    writeNotes(s.notes, 1);
    writeMedia(s.media, 1);
    if (s.apid) out(1, '_APID', s.apid);
    writePreserved(s.extra, 1);
  }
  for (const [name, xref] of repoXref) {
    out(0, 'REPO', undefined, xref);
    out(1, 'NAME', name);
  }
  for (const [name, xref] of tags) {
    out(0, '_MTTAG', undefined, xref);
    out(1, 'NAME', name);
  }

  out(0, 'TRLR');
  return lines.join('\n') + '\n';
}

function sexCode(gender: Person['gender']): string {
  return gender === 'male' ? 'M' : gender === 'female' ? 'F' : 'U';
}

function guessForm(file: string): string {
  const ext = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(file)?.[1]?.toLowerCase();
  return ext ?? 'jpg';
}

/** HUSB/WIFE by gender, falling back to order when genders are equal or unknown. */
function assignRoles(a: Person | undefined, b: Person | undefined): ['HUSB' | 'WIFE', Person][] {
  if (!a) return [];
  if (!b) return [[a.gender === 'female' ? 'WIFE' : 'HUSB', a]];
  if (a.gender === 'female' && b.gender !== 'female') return [['HUSB', b], ['WIFE', a]];
  return [['HUSB', a], ['WIFE', b]];
}
