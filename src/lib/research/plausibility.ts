import type { ExternalLink } from './types';

export interface ParentCheck {
  childBirth: number | null;
  parentBirth: number | null;
  parentDeath: number | null;
  role: 'father' | 'mother';
}

/** `impossible` links are never saved; `odd` ones are held for the user. */
export function checkParent({ childBirth, parentBirth, parentDeath, role }: ParentCheck): { verdict: 'ok' | 'odd' | 'impossible'; reason?: string } {
  if (childBirth === null) return { verdict: 'ok' };
  if (parentBirth !== null) {
    const age = childBirth - parentBirth;
    if (age < 12) return { verdict: 'impossible', reason: age < 0 ? 'born after the child' : `only ${age} when the child was born` };
    const max = role === 'mother' ? 55 : 80;
    if (age > max) return { verdict: 'impossible', reason: `${age} when the child was born` };
    if (age < 15 || age > (role === 'mother' ? 48 : 68)) return { verdict: 'odd', reason: `${age} when the child was born` };
  }
  if (parentDeath !== null) {
    const after = childBirth - parentDeath;
    if (after > (role === 'mother' ? 0 : 1)) return { verdict: 'impossible', reason: `died ${after} ${after === 1 ? 'year' : 'years'} before the child was born` };
  }
  return { verdict: 'ok' };
}

export type Confidence = 'strong' | 'good' | 'fair';

export interface ParentDecision {
  action: 'save' | 'review' | 'skip';
  confidence: Confidence;
  /** One sentence a non-genealogist can check. */
  why: string;
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  strong: 'Cites a reference',
  good: 'Both entries agree',
  fair: 'One source only',
};

/**
 * Decide what to do with one proposed parent. `alternatives` is how many
 * people the source lists for the same role; `reciprocal` is whether the
 * parent's own entry names this child.
 */
export function decideParent(input: {
  sourceName: string;
  childName: string;
  parentName: string;
  link: ExternalLink;
  alternatives: number;
  reciprocal: boolean;
  dates: Omit<ParentCheck, 'role'>;
}): ParentDecision {
  const { sourceName, childName, parentName, link, alternatives, reciprocal, dates } = input;
  const role = link.role === 'mother' ? 'mother' : 'father';
  const check = checkParent({ ...dates, role });
  if (check.verdict === 'impossible') {
    return { action: 'skip', confidence: 'fair', why: `${sourceName} lists ${parentName} as the ${role} of ${childName}, but ${parentName} was ${check.reason}.` };
  }
  const cites = link.basis ? `, citing ${link.basis}` : '';
  const base = `${sourceName} names ${parentName} as the ${role} of ${childName}${cites}`;
  if (alternatives > 1) return { action: 'review', confidence: 'fair', why: `${base}, but lists ${alternatives} possible ${role}s.` };
  if (link.strength === 'disputed') return { action: 'review', confidence: 'fair', why: `${base}, but marks the link as presumed or disputed.` };
  if (check.verdict === 'odd') return { action: 'review', confidence: 'fair', why: `${base}, but ${parentName} would have been ${check.reason}.` };
  const both = reciprocal ? `. ${parentName}’s own entry lists ${childName} as a child` : '';
  const confidence: Confidence = link.strength === 'cited' ? 'strong' : reciprocal ? 'good' : 'fair';
  const caveat = confidence === 'fair' ? '. No independent reference is given, so treat it as a lead to confirm' : '';
  return { action: 'save', confidence, why: `${base}${both}${caveat}.` };
}
