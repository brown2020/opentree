import {
  collection,
  doc,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { logTreeActivity } from '@/lib/firebase/activity';
import { RESTRICTED_PROFILE_ID } from '@/lib/firebase/personRecords';
import { GENEALOGY_DOC_ID, stripUndefined } from '@/lib/firebase/genealogy';
import { IMPORT_BATCH_SIZE, estimateImportWrites } from '@/lib/gedcom/importSize';
import { BATCH_CONCURRENCY, packIntoBatches, runWithConcurrency } from '@/lib/firebase/batching';
import type { ImportPlan } from '@/lib/gedcom/importPlan';
import type { PersonCitation, PersonFact } from '@/lib/types/genealogy';

export interface ImportProgress {
  written: number;
  total: number;
  phase: 'sources' | 'people' | 'relationships' | 'done';
}

export interface ImportResult {
  personIds: Map<string, string>;
  writes: number;
}

interface Op {
  ref: DocumentReference;
  data: Record<string, unknown>;
  phase: ImportProgress['phase'];
  /** Ops sharing a group (a person's three documents) are committed in the same batch. */
  group: number;
}

const RETRYABLE = new Set(['unavailable', 'deadline-exceeded', 'resource-exhausted', 'aborted', 'internal']);

function errorCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code)
    : undefined;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function remapCitations(
  citations: PersonCitation[] | undefined,
  sourceIds: Map<string, string>
): PersonCitation[] | undefined {
  if (!citations) return undefined;
  return citations.map((c) =>
    c.sourceId ? { ...c, sourceId: sourceIds.get(c.sourceId) ?? c.sourceId } : c
  );
}

function remapFacts(facts: PersonFact[] | undefined, sourceIds: Map<string, string>) {
  return facts?.map((f) => (f.citations ? { ...f, citations: remapCitations(f.citations, sourceIds) } : f));
}

/**
 * Write an import plan to Firestore in small batches (IMPORT_BATCH_SIZE, kept
 * within the security-rules document-read limit), several in flight at once.
 *
 * Ids are generated client-side up front so relationships can reference
 * people in later batches. Sources go first, then people (public doc,
 * restricted profile, genealogy), then relationships. Transient errors are
 * retried with backoff; if a batch still fails, everything written so far
 * stays and the error says how far the import got. A person's three
 * documents are always committed together.
 */
export async function commitGedcomImport(opts: {
  treeId: string;
  plan: ImportPlan;
  user: { uid: string; displayName: string | null } | null | undefined;
  onProgress?: (progress: ImportProgress) => void;
  refetchPersons?: () => void | Promise<void>;
  refetchRels?: () => void | Promise<void>;
}): Promise<ImportResult> {
  const { treeId, plan, user, onProgress } = opts;
  const personsCol = collection(db, 'trees', treeId, 'persons');
  const sourcesCol = collection(db, 'trees', treeId, 'sources');
  const relsCol = collection(db, 'trees', treeId, 'relationships');

  const sourceIds = new Map(plan.sources.map((s) => [s.id, doc(sourcesCol).id]));
  const personIds = new Map(plan.persons.map((p) => [p.key, doc(personsCol).id]));

  const ops: Op[] = [];
  let group = 0;
  for (const source of plan.sources) {
    group++;
    const { id, ...data } = source;
    ops.push({
      ref: doc(sourcesCol, sourceIds.get(id)!),
      data: { ...stripUndefined(data), createdAt: serverTimestamp() },
      phase: 'sources',
      group,
    });
  }

  for (const p of plan.persons) {
    group++;
    const id = personIds.get(p.key)!;
    const personRef = doc(personsCol, id);
    ops.push({
      ref: personRef,
      data: {
        firstName: p.firstName,
        lastName: p.lastName,
        gender: p.gender,
        isLiving: p.isLiving,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      phase: 'people',
      group,
    });
    ops.push({
      ref: doc(personRef, 'restricted', RESTRICTED_PROFILE_ID),
      data: {
        treeId,
        middleName: p.middleName,
        maidenName: null,
        birthDate: p.birthDate ? Timestamp.fromDate(p.birthDate) : null,
        birthPlace: p.birthPlace,
        deathDate: p.deathDate ? Timestamp.fromDate(p.deathDate) : null,
        deathPlace: p.deathPlace,
        bio: p.bio,
        profilePhotoUrl: null,
        birthDateText: p.birthDateText,
        deathDateText: p.deathDateText,
        places: p.places,
        altNames: p.altNames,
        updatedAt: serverTimestamp(),
      },
      phase: 'people',
      group,
    });
    const g = p.genealogy;
    ops.push({
      ref: doc(personRef, 'restricted', GENEALOGY_DOC_ID),
      data: {
        ...stripUndefined({
          ...g,
          citations: remapCitations(g.citations, sourceIds) ?? [],
          facts: remapFacts(g.facts, sourceIds) ?? [],
        }),
        updatedAt: serverTimestamp(),
      },
      phase: 'people',
      group,
    });
  }

  for (const rel of plan.relationships) {
    const person1Id = personIds.get(rel.person1Key);
    const person2Id = personIds.get(rel.person2Key);
    if (!person1Id || !person2Id) continue;
    group++;
    ops.push({
      ref: doc(relsCol),
      data: {
        ...stripUndefined({
          type: rel.type,
          pedigree: rel.pedigree,
          marriageDateText: rel.marriageDateText,
          marriagePlace: rel.marriagePlace,
          divorceDateText: rel.divorceDateText,
          notes: rel.notes,
          gedcomFamilyId: rel.gedcomFamilyId,
          facts: remapFacts(rel.facts, sourceIds),
          citations: remapCitations(rel.citations, sourceIds),
        }),
        person1Id,
        person2Id,
        marriageDate: rel.marriageDate ? Timestamp.fromDate(rel.marriageDate) : null,
        divorceDate: rel.divorceDate ? Timestamp.fromDate(rel.divorceDate) : null,
        createdAt: serverTimestamp(),
      },
      phase: 'relationships',
      group,
    });
  }

  const total = ops.length;
  onProgress?.({ written: 0, total, phase: ops[0]?.phase ?? 'done' });

  const groups: Op[][] = [];
  for (const op of ops) {
    const last = groups[groups.length - 1];
    if (last && last[0].group === op.group) last.push(op);
    else groups.push([op]);
  }
  const batches = packIntoBatches(groups, IMPORT_BATCH_SIZE);

  let written = 0;
  let peopleWritten = 0;
  try {
    await runWithConcurrency(batches, BATCH_CONCURRENCY, async (chunk) => {
      for (let attempt = 0; ; attempt++) {
        const batch = writeBatch(db);
        for (const op of chunk) batch.set(op.ref, op.data);
        try {
          await batch.commit();
          break;
        } catch (err) {
          const code = errorCode(err);
          if (attempt < 4 && code && RETRYABLE.has(code)) {
            await sleep(1000 * 2 ** attempt);
            continue;
          }
          throw err;
        }
      }
      written += chunk.length;
      peopleWritten += chunk.filter((op) => op.phase === 'people').length / 3;
      onProgress?.({ written, total, phase: chunk[chunk.length - 1].phase });
    });
  } catch (err) {
    throw new Error(
      `Import stopped after ${written} of ${total} writes (about ${Math.round(peopleWritten)} people). ` +
        `${err instanceof Error ? err.message : String(err)}`
    );
  }
  onProgress?.({ written: total, total, phase: 'done' });

  // Reload before resolving so the tree is populated when the import dialog closes.
  await Promise.all([opts.refetchPersons?.(), opts.refetchRels?.()]);

  if (user) {
    await logTreeActivity(
      treeId,
      { userId: user.uid, userDisplayName: user.displayName },
      'gedcom_imported',
      `Imported GEDCOM (${plan.persons.length} people, ${plan.stats.families} families, ${plan.sources.length} sources)`
    );
  }

  return { personIds, writes: estimateImportWrites(plan).writes };
}
