import type { Person } from '@/lib/types';
import { birthYearOf, deathYearOf } from '@/lib/tree/search';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';

export interface SearchLink {
  label: string;
  url: string;
  description: string;
}

/**
 * Prefilled searches on free record sites for a deceased person. Built from
 * the tree, not by the AI, so the links are never invented. Living people get
 * none.
 */
export function recordSearchLinks(person: Person, now = new Date()): SearchLink[] {
  if (isTreatedAsLiving(person, now) || !person.firstName || person.firstName === 'Living') return [];
  const first = person.firstName.trim();
  const last = person.lastName.trim();
  if (!first || !last) return [];
  const born = birthYearOf(person);
  const died = deathYearOf(person);
  const links: SearchLink[] = [];

  const fs = new URLSearchParams({ 'q.givenName': first, 'q.surname': last });
  if (born !== null) {
    fs.set('q.birthLikeDate.from', String(born - 2));
    fs.set('q.birthLikeDate.to', String(born + 2));
  }
  if (person.birthPlace) fs.set('q.birthLikePlace', person.birthPlace);
  if (died !== null) {
    fs.set('q.deathLikeDate.from', String(died - 2));
    fs.set('q.deathLikeDate.to', String(died + 2));
  }
  links.push({ label: 'FamilySearch records', url: `https://www.familysearch.org/search/record/results?${fs}`, description: 'Free historical records: census, vital, church, immigration' });

  const fg = new URLSearchParams({ firstname: first, lastname: last });
  if (born !== null) {
    fg.set('birthyear', String(born));
    fg.set('birthyearfilter', '2');
  }
  if (died !== null) {
    fg.set('deathyear', String(died));
    fg.set('deathyearfilter', '2');
  }
  links.push({ label: 'Find a Grave', url: `https://www.findagrave.com/memorial/search?${fg}`, description: 'Memorials and gravestone photos' });

  const from = Math.max(1770, born ?? 1770);
  const to = Math.min(1963, died !== null ? died + 1 : (born !== null ? born + 90 : 1963));
  if (from <= to) {
    const ca = new URLSearchParams({ phrasetext: `${first} ${last}`, date1: String(from), date2: String(to), dateFilterType: 'yearRange' });
    links.push({ label: 'Chronicling America', url: `https://chroniclingamerica.loc.gov/search/pages/results/?${ca}`, description: 'US newspapers 1770–1963 (Library of Congress)' });
  }
  return links;
}
