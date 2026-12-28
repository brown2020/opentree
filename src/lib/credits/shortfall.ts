import type { CreditsSummary } from './handlers';

/** Why someone cannot do what takes up to `need` credits, and whether buying more would help. Null when they can. */
export function shortfall({ balance, usable, testMode }: Pick<CreditsSummary, 'balance' | 'usable' | 'testMode'>, need: number): { message: string; buy: boolean } | null {
  if (usable >= need) return null;
  if (balance < need) return { message: `This can take up to ${need.toLocaleString('en-US')} credits, and you have ${balance.toLocaleString('en-US')}.`, buy: true };
  // Test payments bring in no money, so what they buy stays within the site's own monthly limit.
  if (testMode) return { message: 'Test credits share this site’s monthly AI limit, and what is left of it does not cover this.', buy: false };
  return { message: 'Free credits share a monthly limit with everyone on OpenTree, and what is left of it does not cover this. Credits you buy work right away.', buy: true };
}
