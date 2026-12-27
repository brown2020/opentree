import { nameAppears, quoteAppears } from '@/lib/researcher/sourceText';
import { supportedDate } from '@/lib/researcher/findings';
import { fold } from '@/lib/research/names';
import type { Look, RawPeople, ReadFact, Reading, ReadLink, ReadPerson } from './material';

const trimmed = (text: string | undefined, max = 200) => text?.replace(/\s+/g, ' ').trim().slice(0, max) || undefined;

/** Words shorter than the research checks accept are fine here: a caption may only say "Anna, 1912". */
const said = (text: string, quote: string) => quoteAppears(text, quote) || (fold(quote).length >= 3 && ` ${fold(text)} `.includes(` ${fold(quote)} `));

/**
 * Keep only what the text really says. The model must quote its words for
 * every person, fact, and link, and anything whose words are not there is
 * dropped, however plausible.
 */
export function checkReading(look: Look, raw: RawPeople | null): Reading {
  const text = look.transcription.trim();
  const translation = look.translation.trim();
  const all = `${text}\n${translation}`;
  const people: ReadPerson[] = [];
  for (const p of raw?.people ?? []) {
    const given = trimmed(p.given, 100) ?? '';
    const surname = trimmed(p.surname, 100) ?? '';
    if (people.some((x) => x.ref === p.ref)) continue;
    if (given ? !nameAppears(all, given) && !said(all, p.quote) : !p.is_teller && !surname) continue;
    if (given && !nameAppears(all, given)) continue;
    const facts = p.facts.flatMap((f): ReadFact[] => {
      if (!said(all, f.quote)) return [];
      const date = supportedDate(f.date, f.quote);
      const place = f.place && nameAppears(all, f.place.split(',')[0]) ? trimmed(f.place) : undefined;
      const value = trimmed(f.value, 400);
      if (!date && !place && !value && f.tag !== 'DEAT') return [];
      return [{ tag: f.tag === 'MILI' ? '_MILT' : f.tag, date, place, value, quote: f.quote.trim() }];
    });
    people.push({
      ref: p.ref, given, surname: surname && nameAppears(all, surname) ? surname : '', gender: p.sex, teller: p.is_teller, living: p.living,
      ...(p.married_name && nameAppears(all, p.married_name) ? { marriedName: trimmed(p.married_name, 100) } : {}),
      quote: said(all, p.quote) ? p.quote.trim() : '', facts,
    });
  }
  const refs = new Set(people.map((p) => p.ref));
  const seen = new Set<string>();
  const links = (raw?.links ?? []).flatMap((l): ReadLink[] => {
    const key = l.relation === 'parent' ? `${l.a}>${l.b}` : `${l.relation}:${[l.a, l.b].sort().join()}`;
    if (l.a === l.b || !refs.has(l.a) || !refs.has(l.b) || seen.has(key) || !said(all, l.quote)) return [];
    seen.add(key);
    const marriagePlace = l.marriage_place && nameAppears(all, l.marriage_place.split(',')[0]) ? trimmed(l.marriage_place) : undefined;
    return [{ relation: l.relation, a: l.a, b: l.b, quote: l.quote.trim(), sure: l.sure, ...(l.relation === 'spouse' ? { marriageDate: supportedDate(l.marriage_date, l.quote), marriagePlace } : {}) }];
  });
  return {
    kind: look.kind, title: trimmed(look.title, 120) ?? 'Untitled', date: trimmed(look.date, 60), about: trimmed(look.about, 600) ?? '', language: look.language.trim(),
    text, ...(translation ? { translation } : {}), people, links, unclear: (raw?.unclear ?? []).map((u) => u.trim()).filter(Boolean),
  };
}
