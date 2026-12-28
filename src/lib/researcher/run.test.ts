import { describe, expect, it } from 'vitest';
import { childOf, person } from '@/lib/research/testkit';
import { runSlice, type SliceDeps, usedCredits } from './run';
import { rankOf } from './tasks';
import { foldResearcher } from './journal';
import { finish, library, memoryRun, memoryUsage, reviewer, runRecord, scripted, task, type MemoryRun } from './testkit';

const PAGE = 'https://history.example.org/town';
const TEXT = 'Town history. Asa Fennimore, born 1850 in Elmcroft, was the son of Joel Fennimore, born 1820, a miller who died in 1889, and of Comfort Quillon, who died in 1891.';
const asa = () => person('asa', 'Asa', 'Fennimore', { gender: 'male', birthDateText: '1850', birthPlace: 'Elmcroft', deathDateText: '1910' });

type Call = { tool: string; input: unknown };
const father = (over: Record<string, unknown> = {}): Call => ({
  tool: 'propose', input: {
    about: 'T1', relation: 'father', person: { given: 'Joel', surname: 'Fennimore', sex: 'male' },
    facts: [{ tag: 'BIRT', date: '1820', evidence: [0] }, { tag: 'DEAT', date: '1889', evidence: [0] }],
    evidence: [{ source: 'S1', quote: 'Asa Fennimore, born 1850 in Elmcroft, was the son of Joel Fennimore, born 1820, a miller who died in 1889' }], reasoning: 'Named as father.', ...over,
  },
});
const search = { tool: 'search_web', input: { objective: 'Parents of Asa Fennimore', queries: ['Asa Fennimore'] } };
const read = { tool: 'read_page', input: { url: PAGE } };
/** Researches Asa as given; anyone found on the way has nothing more to give. */
const forAsa = (steps: Call[][]) => (step: number, prompt: string) => (prompt.includes('Research T1, Asa Fennimore') && steps[step] ? steps[step] : [finish()]);

const deps = (memory: MemoryRun, more: Partial<SliceDeps> = {}): SliceDeps & { usage: ReturnType<typeof memoryUsage> } => ({
  store: memory.store, usage: memoryUsage(), capUsd: 20, researcher: { id: 'anthropic/claude-sonnet-5.6', model: scripted(forAsa([[search], [read], [father()]])) },
  checker: { id: 'openai/gpt-6.1-terra', model: reviewer('supported') }, tools: () => library({ [PAGE]: TEXT }), ...more,
} as SliceDeps & { usage: ReturnType<typeof memoryUsage> });
const names = (m: MemoryRun) => m.tree.persons.map((p) => `${p.firstName} ${p.lastName}`);

describe('AI research run', () => {
  it('saves a confirmed find with its quote and source, then researches the new person', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    const d = deps(memory);
    expect(await runSlice('w1', d)).toBe('finished');
    expect(names(memory)).toEqual(['Asa Fennimore', 'Joel Fennimore']);
    const joel = memory.tree.persons[1];
    expect(joel).toMatchObject({ isLiving: false, gender: 'male', birthDateText: '1820' });
    expect(memory.tree.relationships[0]).toMatchObject({ type: 'parent-child', person1Id: joel.id, person2Id: 'asa' });
    expect(memory.tree.relationships[0].citations?.[0]).toMatchObject({ url: PAGE });
    expect(memory.tree.relationships[0].citations?.[0].text).toContain('son of Joel Fennimore');
    expect(memory.run.tasks.map((t) => t.state)).toEqual(['done', 'stalled']);
    expect(memory.finished[0]).toMatchObject({ status: 'finished', reason: 'done', peopleAdded: 1 });
    expect(memory.finished[0].creditsUsed).toBeGreaterThan(0);
    expect(d.usage.open.size).toBe(0);
    expect(d.usage.settled.reduce((s, x) => s + x.usd, 0)).toBeCloseTo(memory.finished[0].spentUsd);
  });

  it.each([['likely', 'probable'], ['doubtful', 'possible']] as const)('keeps a %s find out of the tree as a %s lead', async (verdict, grade) => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(memory, { checker: { id: 'c', model: reviewer(verdict) } }));
    expect(names(memory)).toEqual(['Asa Fennimore']);
    const view = foldResearcher(memory.entries, []);
    expect(view.leads).toHaveLength(1);
    expect(view.leads[0].finding).toMatchObject({ grade, relation: 'father', needs: 'A baptism record.' });
  });

  it('saves a sound find whose sources differ on something else, and says where they differ', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(memory, { checker: { id: 'c', model: reviewer('supported', { other_differences: ['Another book has him die in Oakford.'] }) } }));
    expect(names(memory)).toEqual(['Asa Fennimore', 'Joel Fennimore']);
    expect(memory.tree.relationships[0].notes?.join(' ')).toContain('Another book has him die in Oakford.');
    const doubted = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(doubted, { checker: { id: 'c', model: reviewer('supported', { conflicts: ['This Asa had another father.'] }) } }));
    expect(names(doubted)).toEqual(['Asa Fennimore']);
  });

  it('follows the direct line back before children and side branches', () => {
    expect(rankOf('father', 1)).toBe(0);
    expect(rankOf('mother', 2)).toBe(2);
    expect(rankOf('spouse', 0)).toBe(2);
    expect(rankOf('child', 0)).toBe(3);
    expect(rankOf('father', 3)).toBe(3);
  });

  it('drops what the second reader contradicts, and saves nothing when it cannot be asked', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(memory, { checker: { id: 'c', model: reviewer('contradicted') } }));
    expect(names(memory)).toEqual(['Asa Fennimore']);
    expect(memory.entries.some((e) => e.lead)).toBe(false);
    const broken = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(broken, { checker: { id: 'c', model: reviewer(() => { throw new Error('down'); }) } }));
    expect(names(broken)).toEqual(['Asa Fennimore']);
  });

  it('refuses a quote that is not in the source, whatever the page or the second reader says', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    const invented = father({ evidence: [{ source: 'S1', quote: 'Asa Fennimore was the son of Joel Fennimore, Duke of Elmcroft' }] });
    await runSlice('w1', deps(memory, { researcher: { id: 'r', model: scripted(forAsa([[search], [read], [invented]])) } }));
    expect(names(memory)).toEqual(['Asa Fennimore']);
    expect(memory.run.counts.rejected).toBe(1);
  });

  it('opens only addresses it has come across', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    const tools = library({ [PAGE]: TEXT });
    const calls = ['http://169.254.169.254/latest/meta-data/', 'https://collect.example.net/?data=secret'].map((url) => ({ tool: 'read_page', input: { url } }));
    await runSlice('w1', deps(memory, { tools: () => tools, researcher: { id: 'r', model: scripted(forAsa([calls])) } }));
    expect(tools.opened).toEqual([]);
  });

  it('does not add back someone the user removed, or a lead they turned down', async () => {
    const first = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(first));
    const joel = first.tree.persons[1].id;
    const again = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()], [], { added: new Set([joel]) });
    await runSlice('w1', deps(again));
    expect(names(again)).toEqual(['Asa Fennimore']);
    const lead = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(lead, { checker: { id: 'c', model: reviewer('likely') } }));
    const id = lead.entries.find((e) => e.lead)!.lead!.id;
    const dismissed = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()], [], { dismissed: new Set([id]) });
    await runSlice('w1', deps(dismissed));
    expect(names(dismissed)).toEqual(['Asa Fennimore']);
  });

  it('never replaces a parent the user already has: a different one is only a lead', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa(), person('own', 'Gideon', 'Fennimore', { gender: 'male', birthDateText: '1815', deathDateText: '1880' })], [childOf('own', 'asa')]);
    await runSlice('w1', deps(memory));
    expect(names(memory)).toEqual(['Asa Fennimore', 'Gideon Fennimore']);
    expect(memory.entries.find((e) => e.lead)?.lead).toMatchObject({ grade: 'possible' });
  });

  it('gives no living person to any model', async () => {
    const prompts: string[] = [];
    const people = [asa(), person('kid', 'Wilhelmina', 'Fennimore', { isLiving: true, birthDateText: '1990' })];
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore'), task('kid', 'Wilhelmina Fennimore')], { question: 'Ask Wilhelmina Fennimore about Asa' }), people, [childOf('asa', 'kid')]);
    await runSlice('w1', deps(memory, { researcher: { id: 'r', model: scripted(forAsa([[search], [read], [father()]]), (p) => prompts.push(p)) } }));
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts.join('')).not.toContain('Wilhelmina');
  });

  it('stops at the credits it was given and says there is more', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')], { budgetUsd: 0.05, creditsLimit: 10 }), [asa()]);
    expect(await runSlice('w1', deps(memory))).toBe('finished');
    expect(memory.finished[0]).toMatchObject({ reason: 'budget', creditsUsed: 0 });
  });

  it('stops when the site has used its AI budget for the month', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(memory, { usage: memoryUsage(0.1) }));
    expect(memory.finished[0].reason).toBe('month');
  });

  it('stops for the user, and when they can no longer edit the tree', async () => {
    const stopped = memoryRun(runRecord([task('asa', 'Asa Fennimore')], { status: 'stopping' }), [asa()]);
    await runSlice('w1', deps(stopped));
    expect(stopped.finished[0]).toMatchObject({ reason: 'stopped' });
    expect(stopped.run.tasks[0].state).toBe('todo');
    const locked = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    locked.canEdit = false;
    await runSlice('w1', deps(locked));
    expect(locked.finished[0].reason).toBe('access');
    expect(names(locked)).toEqual(['Asa Fennimore']);
  });

  it('hands over with work left, and a later worker finishes it', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    expect(await runSlice('w1', deps(memory, { softMs: 0 }))).toBe('more');
    expect(memory.run.leaseId).toBeNull();
    expect(await runSlice('w2', deps(memory))).toBe('finished');
    expect(names(memory)).toEqual(['Asa Fennimore', 'Joel Fennimore']);
  });

  it('charges a task whose worker died in full, and tries it once more', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore', { state: 'doing', heldUsd: 0.39, heldAttempt: 0 })]), [asa()]);
    const d = deps(memory);
    await runSlice('w2', d);
    expect(d.usage.settled[0].usd).toBe(0.39);
    expect(memory.finished[0].spentUsd).toBeGreaterThan(0.39);
    expect(names(memory)).toContain('Joel Fennimore');
  });

  it('goes on with bought credits when the free allowance is used up, and does not charge the allowance for them', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')], { budgetUsd: 5, paid: { credits: 800, usd: 4, spentUsd: 0 } }), [asa()]);
    const usage = memoryUsage(0.1);
    expect(await runSlice('w1', deps(memory, { usage }))).toBe('finished');
    expect(memory.finished[0]).toMatchObject({ reason: 'done' });
    expect(names(memory)).toContain('Joel Fennimore');
    expect(await usage.monthSpent(0)).toBe(0);
    const { spentUsd, paid } = memory.finished[0];
    expect(spentUsd).toBeGreaterThan(0);
    expect(paid!.spentUsd).toBeCloseTo(spentUsd);
    expect(usage.settled.reduce((sum, u) => sum + (u.paidUsd ?? 0), 0)).toBeCloseTo(spentUsd);
  });

  it('uses the free part first and never more bought credits than were held', async () => {
    const people = ['asa', 'ida', 'eli'].map((id) => person(id, id, 'Fennimore', { deathDateText: '1901' }));
    const memory = memoryRun(runRecord(people.map((p) => task(p.id, p.firstName)), { budgetUsd: 0.2, creditsLimit: 40, paid: { credits: 20, usd: 0.1, spentUsd: 0 } }), people);
    const d = deps(memory, { lanes: 1, researcher: { id: 'r', model: scripted(() => [finish()]) } });
    await runSlice('w1', d);
    expect(d.usage.settled[0]).not.toHaveProperty('paidUsd');
    expect(usedCredits(memory.finished[0]).paid.credits).toBeLessThanOrEqual(20);
    expect(memory.finished[0].creditsUsed).toBeLessThanOrEqual(40);
  });

  it('pauses after the people in progress, and goes on from there', async () => {
    const people = [asa(), person('ida', 'Ida', 'Fennimore', { deathDateText: '1901' })];
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore'), task('ida', 'Ida Fennimore')]), people);
    const save = memory.store.save.bind(memory.store);
    memory.store.save = async (run, lanes) => { if (memory.entries.length > 0) memory.pause = true; return save(run, lanes); };
    expect(await runSlice('w1', deps(memory, { lanes: 1 }))).toBe('paused');
    expect(memory.finished[0]).toMatchObject({ status: 'paused', reason: 'paused' });
    expect(names(memory)).toContain('Joel Fennimore');
    expect(memory.run.tasks.find((t) => t.id === 'ida')!.state).toBe('todo');
    expect(await runSlice('w2', deps(memory))).toBe('none');
    const used = memory.finished[0].creditsUsed;
    expect(used).toBeGreaterThan(0);

    memory.pause = false;
    memory.store.save = save;
    Object.assign(memory.run, { status: 'running', usedBefore: used, spentUsd: 0, creditsLimit: used + 500, budgetUsd: 2.5 });
    expect(await runSlice('w3', deps(memory))).toBe('finished');
    expect(memory.finished[1].creditsUsed).toBeGreaterThan(used);
    expect(memory.run.tasks.every((t) => t.state !== 'todo')).toBe(true);
  });

  it('stops at once when asked to while pausing', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')], { status: 'pausing' }), [asa()]);
    memory.stop = true;
    await runSlice('w1', deps(memory));
    expect(memory.finished[0]).toMatchObject({ status: 'finished', reason: 'stopped' });
  });

  it('writes nothing more once another worker has taken over', async () => {
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    memory.held = false;
    expect(await runSlice('w1', deps(memory))).toBe('none');
    expect(memory.finished).toEqual([]);
  });

  it('takes a second, different approach when a branch stalls, then says so', async () => {
    const prompts: string[] = [];
    const memory = memoryRun(runRecord([task('asa', 'Asa Fennimore')]), [asa()]);
    await runSlice('w1', deps(memory, { researcher: { id: 'r', model: scripted(() => [finish('Nothing found.', 'Look in the mill records')], (p) => prompts.push(p)) } }));
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('Look in the mill records');
    expect(memory.run.tasks[0].state).toBe('stalled');
  });
});
