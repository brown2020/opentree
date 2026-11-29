import type { Person, Relationship } from '@/lib/types';
import { parseGedcomDate } from '@/lib/gedcom/date';
import { buildFamilyIndex, chartParents } from './familyIndex';
import { soundex } from './search';

export type IssueKind =
  | 'death-before-birth'
  | 'child-born-before-parent'
  | 'parent-too-young'
  | 'parent-too-old'
  | 'born-after-mother-death'
  | 'born-after-father-death'
  | 'marriage-before-14'
  | 'marriage-after-death'
  | 'lived-too-long'
  | 'possible-duplicate';

export interface TreeIssue {
  kind: IssueKind;
  severity: 'error' | 'warning';
  personIds: string[];
  message: string;
}

export const ISSUE_LABELS: Record<IssueKind, string> = {
  'death-before-birth': 'Death before birth',
  'child-born-before-parent': 'Child born before parent',
  'parent-too-young': 'Parent too young',
  'parent-too-old': 'Parent too old',
  'born-after-mother-death': 'Born after mother died',
  'born-after-father-death': 'Born long after father died',
  'marriage-before-14': 'Married before age 14',
  'marriage-after-death': 'Married after death',
  'lived-too-long': 'Implausible lifespan',
  'possible-duplicate': 'Possible duplicate',
};

export const CHECK_LIMITS = {
  minParentAge: 13,
  maxMotherAge: 55,
  maxFatherAge: 80,
  minMarriageAge: 14,
  maxLifespan: 115,
};

interface Dated {
  /** Fractional year (1850.5 ≈ July 1850). */
  value: number;
  /** Uncertainty in years: 0 for exact dates, more for ABT/BET/etc. */
  slack: number;
}

function toDated(ts: { toDate(): Date } | null | undefined, text?: string | null): Dated | null {
  const parsed = text ? parseGedcomDate(text) : null;
  if (parsed && ['before', 'after', 'phrase', 'to', 'from'].includes(parsed.qualifier)) return null;
  const date = ts?.toDate();
  let value: number | null = null;
  if (date) value = date.getFullYear() + date.getMonth() / 12 + (date.getDate() - 1) / 365;
  else if (parsed?.start) value = parsed.start.year;
  if (value === null) return null;
  let slack = 0;
  if (parsed) {
    if (parsed.qualifier === 'between' && parsed.start && parsed.end) slack = (parsed.end.year - parsed.start.year) / 2 + 1;
    else if (parsed.qualifier !== 'exact') slack = 3;
    else if (!parsed.start?.month) slack = 0.5;
  }
  return { value, slack };
}

const name = (p: Person) => `${p.firstName} ${p.lastName}`.trim();
const yr = (d: Dated) => Math.floor(d.value);

/**
 * Data-quality checks in the spirit of Ancestry's Tree Checker. Approximate
 * dates get slack so "ABT 1850" is not flagged against "1851". Runs in
 * linear time (duplicates are bucketed by name), so it is instant on 3,000+
 * people.
 */
export function checkTree(persons: Person[], relationships: Relationship[], now = new Date()): TreeIssue[] {
  const issues: TreeIssue[] = [];
  const index = buildFamilyIndex(persons, relationships);
  const birth = new Map<string, Dated | null>();
  const death = new Map<string, Dated | null>();
  for (const p of persons) {
    birth.set(p.id, toDated(p.birthDate, p.birthDateText));
    death.set(p.id, toDated(p.deathDate, p.deathDateText));
  }

  for (const p of persons) {
    const b = birth.get(p.id);
    const d = death.get(p.id);
    if (b && d && d.value + d.slack < b.value - b.slack) {
      issues.push({ kind: 'death-before-birth', severity: 'error', personIds: [p.id], message: `${name(p)} died (${yr(d)}) before being born (${yr(b)}).` });
    }
    if (b && d && d.value - b.value - b.slack - d.slack > CHECK_LIMITS.maxLifespan) {
      issues.push({ kind: 'lived-too-long', severity: 'warning', personIds: [p.id], message: `${name(p)} lived about ${Math.round(d.value - b.value)} years.` });
    } else if (b && !d && p.isLiving && now.getFullYear() - b.value - b.slack > CHECK_LIMITS.maxLifespan) {
      issues.push({ kind: 'lived-too-long', severity: 'warning', personIds: [p.id], message: `${name(p)} is marked living but was born in ${yr(b)}.` });
    }

    if (!b) continue;
    for (const link of index.parents.get(p.id) ?? []) {
      if (link.pedigree !== 'birth') continue;
      const parent = index.byId.get(link.id)!;
      const pb = birth.get(link.id);
      const pd = death.get(link.id);
      if (pb) {
        const age = b.value - pb.value;
        const slack = b.slack + pb.slack;
        if (age + slack < 0) {
          issues.push({ kind: 'child-born-before-parent', severity: 'error', personIds: [p.id, link.id], message: `${name(p)} (b. ${yr(b)}) was born before parent ${name(parent)} (b. ${yr(pb)}).` });
        } else if (age + slack < CHECK_LIMITS.minParentAge) {
          issues.push({ kind: 'parent-too-young', severity: 'warning', personIds: [link.id, p.id], message: `${name(parent)} was about ${Math.round(age)} when ${name(p)} was born.` });
        } else {
          const maxAge = parent.gender === 'female' ? CHECK_LIMITS.maxMotherAge : CHECK_LIMITS.maxFatherAge;
          if (age - slack > maxAge) {
            issues.push({ kind: 'parent-too-old', severity: 'warning', personIds: [link.id, p.id], message: `${name(parent)} was about ${Math.round(age)} when ${name(p)} was born.` });
          }
        }
      }
      if (pd) {
        const gap = b.value - pd.value - b.slack - pd.slack;
        if (parent.gender === 'female' && gap > 0) {
          issues.push({ kind: 'born-after-mother-death', severity: 'error', personIds: [p.id, link.id], message: `${name(p)} (b. ${yr(b)}) was born after mother ${name(parent)} died (${yr(pd)}).` });
        } else if (parent.gender !== 'female' && gap > 1) {
          issues.push({ kind: 'born-after-father-death', severity: 'warning', personIds: [p.id, link.id], message: `${name(p)} (b. ${yr(b)}) was born over a year after father ${name(parent)} died (${yr(pd)}).` });
        }
      }
    }
  }

  for (const rel of index.spouseRel.values()) {
    const m = toDated(rel.marriageDate, rel.marriageDateText);
    if (!m) continue;
    for (const id of [rel.person1Id, rel.person2Id]) {
      const person = index.byId.get(id)!;
      const b = birth.get(id);
      const d = death.get(id);
      if (b && m.value - b.value + m.slack + b.slack < CHECK_LIMITS.minMarriageAge) {
        issues.push({ kind: 'marriage-before-14', severity: 'warning', personIds: [id], message: `${name(person)} married at about ${Math.round(m.value - b.value)} (b. ${yr(b)}, m. ${yr(m)}).` });
      }
      if (d && m.value - m.slack > d.value + d.slack) {
        issues.push({ kind: 'marriage-after-death', severity: 'error', personIds: [id], message: `${name(person)} married (${yr(m)}) after dying (${yr(d)}).` });
      }
    }
  }

  issues.push(...findDuplicates(persons, index, birth, death));
  return issues;
}

function findDuplicates(
  persons: Person[],
  index: ReturnType<typeof buildFamilyIndex>,
  birth: Map<string, Dated | null>,
  death: Map<string, Dated | null>
): TreeIssue[] {
  const buckets = new Map<string, Person[]>();
  for (const p of persons) {
    if (p.firstName === 'Living' || p.lastName === 'Unknown' || p.firstName === 'Unknown') continue;
    const first = p.firstName.trim().toLowerCase();
    const key = `${first}|${soundex(p.lastName)}`;
    buckets.set(key, [...(buckets.get(key) ?? []), p]);
  }

  const issues: TreeIssue[] = [];
  for (const group of buckets.values()) {
    if (group.length < 2 || group.length > 60) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];
        if (a.gender !== b.gender && a.gender !== 'unknown' && b.gender !== 'unknown') continue;
        const ba = birth.get(a.id);
        const bb = birth.get(b.id);
        const da = death.get(a.id);
        const db = death.get(b.id);
        const closeBirth = ba && bb && Math.abs(ba.value - bb.value) <= 1 + ba.slack + bb.slack;
        const closeDeath = da && db && Math.abs(da.value - db.value) <= 1 + da.slack + db.slack;
        const [fa, ma] = chartParents(index, a.id);
        const [fb, mb] = chartParents(index, b.id);
        const shareParent = (fa && fa === fb) || (ma && ma === mb);
        // Siblings with the same name are usually a child who died young and a namesake.
        const namesakeSiblings = shareParent && ba && bb && Math.abs(ba.value - bb.value) > 1;
        const conflictingBirth = ba && bb && !closeBirth;
        if (namesakeSiblings || conflictingBirth) continue;
        if (closeBirth || (closeDeath && !conflictingBirth) || (shareParent && (!ba || !bb))) {
          issues.push({
            kind: 'possible-duplicate',
            severity: 'warning',
            personIds: [a.id, b.id],
            message: `${name(a)}${ba ? ` (b. ${yr(ba)})` : ''} and ${name(b)}${bb ? ` (b. ${yr(bb)})` : ''} may be the same person.`,
          });
        }
      }
    }
  }
  return issues;
}
