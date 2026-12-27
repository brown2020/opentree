import type { Person } from '@/lib/types';
import { chartParents, siblingsOf, type FamilyIndex } from '@/lib/tree/familyIndex';
import { bloodLabel } from '@/lib/utils/relationshipCalculator';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';

export interface AskQuestion { id: string; text: string; /** Fills a hole in the tree, rather than asking for a story. */ gap: boolean }

const known = (value: string | null | undefined) => Boolean(value && value !== 'Unknown');
const pick = (p: Person, he: string, she: string, they: string) => (p.gender === 'male' ? he : p.gender === 'female' ? she : they);

/** How the person being asked would say it: "your grandmother Anna". */
const called = (p: Person, up: number) => `your ${bloodLabel(0, up, p.gender, false).toLowerCase()}${known(p.firstName) ? ` ${p.firstName}` : ''}`;

/**
 * Questions for one relative: first what the tree does not know about the
 * people they may remember, then a few that bring out stories.
 */
export function questionsFor(index: FamilyIndex, relativeId: string): AskQuestion[] {
  const relative = index.byId.get(relativeId);
  if (!relative) return [];
  const gaps: AskQuestion[] = [];
  const stories: AskQuestion[] = [];
  const gap = (id: string, text: string) => gaps.push({ id, text, gap: true });
  const story = (id: string, text: string) => stories.push({ id, text, gap: false });
  const hasBirth = (p: Person) => p.birthDate || p.birthDateText;

  if (!hasBirth(relative) || !relative.birthPlace) gap('own-birth', 'When and where were you born?');
  const parents = chartParents(index, relativeId);
  if (!parents[1]) gap('mother', 'What was your mother’s full name, and what was her family name before she married?');
  if (!parents[0]) gap('father', 'What was your father’s full name?');
  if (siblingsOf(index, relativeId).length === 0) gap('siblings', 'Did you have brothers and sisters? What were their names, from oldest to youngest?');

  let line: { id: string; up: number }[] = parents.filter((id) => id !== null).map((id) => ({ id, up: 1 }));
  while (line.length > 0) {
    const next: typeof line = [];
    for (const { id, up } of line) {
      const p = index.byId.get(id)!;
      const who = called(p, up);
      const [father, mother] = chartParents(index, id);
      if (!father && !mother) gap(`${id}-parents`, `What were the names of ${who}’s parents? Even a first name or a nickname helps.`);
      else if (!father || !mother) gap(`${id}-parent`, `What was the name of ${who}’s ${father ? 'mother' : 'father'}?`);
      if (p.gender === 'female' && !known(p.maidenName) && !father && (index.spouses.get(id) ?? []).some((s) => index.byId.get(s)?.lastName === p.lastName)) gap(`${id}-maiden`, `What was ${who}’s family name before she married?`);
      if (!hasBirth(p) && !p.birthPlace) gap(`${id}-born`, `Where was ${who} born, and about when?`);
      else if (!p.birthPlace) gap(`${id}-place`, `Where was ${who} born?`);
      else if (!hasBirth(p)) gap(`${id}-year`, `About when was ${who} born?`);
      if (!isTreatedAsLiving(p) && !p.deathDate && !p.deathDateText) gap(`${id}-death`, `When did ${who} die, and where is ${pick(p, 'he', 'she', 'they')} buried?`);
      if (up === 1 && siblingsOf(index, id).length === 0) gap(`${id}-siblings`, `Did ${who} have brothers or sisters? Do you remember their names?`);
      if (up <= 2) story(`${id}-like`, `What was ${who} like? What do you remember ${pick(p, 'him', 'her', 'them')} doing?`);
      // People rarely remember anyone further back than their great-grandparents.
      if (up < 3) for (const parent of [father, mother]) if (parent) next.push({ id: parent, up: up + 1 });
    }
    line = next;
  }
  for (const id of (index.spouses.get(relativeId) ?? []).slice(0, 2)) {
    const p = index.byId.get(id);
    if (p) story(`${id}-met`, `How did you meet ${known(p.firstName) ? p.firstName : pick(p, 'your husband', 'your wife', 'your partner')}?`);
  }
  story('home', 'What is the first home you remember? Who lived there with you?');
  story('work', 'What work did people in the family do, and what did they say about it?');
  story('moved', 'Did the family ever move far, or come from another country? What was told about it?');
  story('told', 'Which story does the family always tell?');
  story('papers', 'Who in the family has old photos, letters, or a family Bible?');
  story('tell', 'What would you like your great-grandchildren to know?');
  return [...gaps.slice(0, 14), ...stories];
}

/** Something to paste into a letter or message. OpenTree never sends it. */
export function questionsAsText(relative: Pick<Person, 'firstName'>, questions: string[]): string {
  return [`Dear ${relative.firstName},`, 'I am putting together our family’s history and would love to have your memories in it. Answer whichever of these you like, in any order. Rough guesses are welcome.', questions.map((q, i) => `${i + 1}. ${q}`).join('\n'), 'Thank you!'].join('\n\n');
}

/** An interview as one text, ready to be read like any other family memory. */
export function interviewText(relative: Pick<Person, 'firstName' | 'lastName'>, answers: { question: string; answer: string }[]): string {
  const name = `${relative.firstName} ${relative.lastName}`.trim();
  return [`I am ${name}. These are my answers to questions about our family.`, ...answers.filter((a) => a.answer.trim()).map((a) => `Question: ${a.question}\nAnswer: ${a.answer.trim()}`)].join('\n\n');
}
