import type { Person } from '@/lib/types';
import type { PersonGenealogy } from '@/lib/types/genealogy';
import { isSearchable, personName, yearOf } from '@/lib/research/drafts';
import { siblingsOf, type FamilyIndex } from '@/lib/tree/familyIndex';
import { fromFamilySearch } from '@/lib/ai/withheld';
import type { RelationKind, ResearchTask } from './types';

/** More than the largest run gets through, and little enough to save in one record. */
export const MAX_TASKS = 500;
/** Records that name ordinary people get very thin before this. */
const EARLIEST_YEAR = 1400;

export const taskFor = (p: Person, gen: number, rank: number, angle?: string): ResearchTask => ({
  id: p.id, personId: p.id, name: personName(p), gen, rank, state: 'todo', attempt: 0, tried: [], ...(angle ? { angle } : {}),
});

const canResearch = (p: Person, genealogy: Map<string, PersonGenealogy>, now: Date) => {
  const born = yearOf(p.birthDate, p.birthDateText);
  return isSearchable(p, now) && !fromFamilySearch(p, genealogy.get(p.id)) && (born === null || born >= EARLIEST_YEAR);
};

/** Everyone worth researching from this person: the line back first, then their families. */
export function seedTasks(index: FamilyIndex, startId: string, genealogy: Map<string, PersonGenealogy>, now = new Date()): ResearchTask[] {
  const gens = new Map([[startId, 0]]);
  const queue = [startId];
  for (let i = 0; i < queue.length; i++) {
    for (const { id } of index.parents.get(queue[i]) ?? []) {
      if (!gens.has(id)) { gens.set(id, gens.get(queue[i])! + 1); queue.push(id); }
    }
  }
  const tasks: ResearchTask[] = [];
  const have = new Set<string>();
  const add = (id: string, gen: number, rank: number) => {
    const p = index.byId.get(id);
    if (!p || have.has(id) || !canResearch(p, genealogy, now)) return;
    have.add(id);
    tasks.push(taskFor(p, gen, rank));
  };
  for (const [id, gen] of gens) add(id, gen, (index.parents.get(id)?.length ?? 0) < 2 ? 0 : 1);
  for (const [id, gen] of gens) {
    if (gen > 0 && gen <= 4) for (const s of siblingsOf(index, id)) add(s, gen, 2);
  }
  return sortTasks(tasks).slice(0, MAX_TASKS);
}

/** The direct line back always comes first; children and their families last. */
export const rankOf = (relation: RelationKind, from: number): number =>
  relation === 'father' || relation === 'mother' ? (from < 2 ? 0 : from) : Math.max(from, relation === 'spouse' ? 2 : 3);

export const sortTasks = (tasks: ResearchTask[]) => [...tasks].sort((a, b) => a.rank - b.rank || a.attempt - b.attempt || a.gen - b.gen);

export function nextTask(tasks: ResearchTask[]): ResearchTask | undefined {
  return sortTasks(tasks.filter((t) => t.state === 'todo'))[0];
}

/** Add someone new to research. Someone already waiting moves up when they turn out to be closer to the direct line. */
export function queueTask(tasks: ResearchTask[], task: ResearchTask): void {
  const known = tasks.find((t) => t.personId === task.personId);
  if (known?.state === 'todo') known.rank = Math.min(known.rank, task.rank);
  if (!known && tasks.length < MAX_TASKS) tasks.push(task);
}

/** Long runs keep hundreds of people, so forget what only mattered while someone was being researched. */
export function slimTask(task: ResearchTask): void {
  task.tried = [];
  delete task.angle;
  if (task.summary) task.summary = task.summary.slice(0, 200);
}

/** Give a person another go with a different idea. Two attempts are the limit. */
export function retryTask(task: ResearchTask, angle: string | undefined, tried: string[]): void {
  task.tried = [...task.tried, ...tried].slice(-14);
  if (angle && task.attempt < 1) {
    task.attempt++;
    task.angle = angle;
    task.state = 'todo';
  } else task.state = 'done';
}
