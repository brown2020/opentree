/** Biographies hold 2,000 characters. */
const MAX_BIO = 2000;
export const BIO_CREDIT = 'Written with AI from the facts in this tree.';

/** A polished life story as a biography: no citation marks, whole paragraphs only, and it says who wrote it. */
export function storyAsBiography(paragraphs: string[]): { bio: string; shortened: boolean } {
  const kept: string[] = [];
  let left = MAX_BIO - BIO_CREDIT.length - 2;
  for (const paragraph of paragraphs) {
    const text = paragraph.replace(/\s*\[[^\]]+\]/g, '').trim();
    if (text.length + 2 > left) break;
    kept.push(text);
    left -= text.length + 2;
  }
  return { bio: kept.length > 0 ? [...kept, BIO_CREDIT].join('\n\n') : '', shortened: kept.length < paragraphs.length };
}
