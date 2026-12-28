import type { Gender } from '@/lib/types';
import type { JournalEntry } from '@/lib/research/journal';

/**
 * Shared shapes of the AI researcher. A finding is one claim about the family
 * together with the passages that support it and the result of the second,
 * independent check.
 */

/** `confirmed` goes into the tree. The other two stay beside it as leads. */
export type Grade = 'confirmed' | 'probable' | 'possible';
export type RelationKind = 'father' | 'mother' | 'spouse' | 'child';

/** How a source was read. An excerpt is what a search engine quoted from a page that could not be opened. */
export type SourceKind = 'page' | 'transcription' | 'record' | 'excerpt';

export interface ReadSource {
  id: string;
  url: string;
  title: string;
  site: string;
  kind: SourceKind;
  /** Everything the researcher was shown from this source; quotes are checked against it. */
  text: string;
}

export interface Evidence {
  url: string;
  title: string;
  site: string;
  kind: SourceKind;
  quote: string;
  /** English translation of a quote in another language. */
  translation?: string;
}

export interface ClaimedPerson {
  given: string;
  surname: string;
  gender: Gender;
  birthDate?: string;
  birthPlace?: string;
  deathDate?: string;
  deathPlace?: string;
  altNames?: string[];
}

export interface ClaimedFact {
  /** GEDCOM tag: BIRT, DEAT, BAPM, BURI, OCCU, RESI, IMMI, EMIG, CENS, NATU, WILL, PROB, MARR, EDUC, RELI or EVEN. */
  tag: string;
  value?: string;
  date?: string;
  place?: string;
  /** Position in the finding's evidence list. */
  evidence: number[];
}

export interface Finding {
  id: string;
  grade: Grade;
  /** The person in the tree this is about. */
  subjectId: string;
  subjectName: string;
  gen: number;
  /** Set when the finding adds a relative; absent when it adds facts to the subject. */
  relation?: RelationKind;
  person?: ClaimedPerson;
  /** The other parent in the tree, when a child's record names both. */
  otherParentId?: string;
  marriage?: { date?: string; place?: string };
  facts: ClaimedFact[];
  evidence: Evidence[];
  /** Why the researcher believes it, in plain words. */
  why: string;
  /** What the second check said. */
  check: string;
  conflicts: string[];
  /** Where the sources differ without putting it in doubt. */
  remarks?: string[];
  /** What would settle it, for leads. */
  needs?: string;
}

export interface ResearchTask {
  id: string;
  personId: string;
  name: string;
  gen: number;
  state: 'todo' | 'doing' | 'done' | 'stalled';
  attempt: number;
  /** 0: the direct line, parents unknown. 1: the direct line. 2: in-laws, brothers and sisters, and their ancestors. 3: descendants of the direct line, and their families. */
  rank: number;
  /** What to try this time, from the previous attempt or an open lead. */
  angle?: string;
  /** Searches and pages already tried, so a second attempt goes elsewhere. */
  tried: string[];
  /** Money held for this task while it runs, charged in full if the server dies under it. */
  heldUsd?: number;
  /** The attempt that money was held under. */
  heldAttempt?: number;
  /** Whose money that is: the site's monthly allowance, or credits the person bought. */
  fund?: 'capped' | 'paid';
  /** What the researcher concluded. */
  summary?: string;
}

/** `pausing` lets the people being researched finish first. */
export type RunStatus = 'running' | 'pausing' | 'paused' | 'stopping' | 'finished';
export type RunReason = 'done' | 'paused' | 'budget' | 'stopped' | 'month' | 'error' | 'access';

/** Live progress, readable by the tree's members through the activity collection. */
export interface RunView {
  type: 'ai-research-run';
  runId: string;
  startPersonId: string;
  question?: string;
  status: RunStatus;
  reason?: RunReason;
  message?: string;
  startedAt: number;
  beatAt: number;
  creditsLimit: number;
  creditsUsed: number;
  /** Branches being worked on right now. */
  lanes: { personId: string; name: string; doing: string }[];
  counts: RunCounts;
  userId: string;
}

export interface RunCounts { tasksDone: number; tasksLeft: number; searches: number; pages: number; documents: number; rejected: number }

/** The page as opened, before the researcher is shown any of it. */
export interface OpenedPage {
  url: string;
  title: string;
  text: string;
  links: { text: string; url: string }[];
  images: { text: string; url: string }[];
  /** Set when the address is a scan or photo that has to be read by eye. */
  scan?: { bytes: Uint8Array; mediaType: string };
}

/** Where a checked finding goes in the tree. */
export interface Placement {
  /** Someone already in the tree is this person. */
  existingId?: string;
  /** New person's document id. */
  newId?: string;
}

/** A journal entry of the AI researcher, with the evidence kept beside the change. */
export interface AiEntry extends JournalEntry {
  finding?: Finding;
  /** Not certain enough for the tree. Shown separately until someone decides. */
  lead?: Finding;
  placement?: Placement;
  /** What the researcher concluded about one person. */
  note?: { personId: string; name: string; text: string; stalled: boolean };
}

/** The server's own record of a run. Browsers never see or change it. */
export interface RunRecord {
  runId: string;
  treeId: string;
  userId: string;
  startPersonId: string;
  question?: string;
  status: RunStatus;
  reason?: RunReason;
  message?: string;
  /** What the current stretch may spend and has spent. Going on after a pause begins a new stretch. */
  budgetUsd: number;
  spentUsd: number;
  /** The part of that covered by bought credits. The rest shares the site's monthly allowance. */
  paid?: { credits: number; usd: number; spentUsd: number };
  /** Credits used in earlier stretches, included in `creditsUsed` and `creditsLimit`. */
  usedBefore?: number;
  /** The debit that holds this stretch's credits. */
  holdKey?: string;
  creditsLimit: number;
  creditsUsed: number;
  creditsPerUsd: number;
  tasks: ResearchTask[];
  counts: RunCounts;
  peopleAdded: number;
  startedAt: number;
  beatAt: number;
  lastSeq: number;
  /** The worker that may write this run, and until when. */
  leaseId: string | null;
  leaseUntil: number;
}
