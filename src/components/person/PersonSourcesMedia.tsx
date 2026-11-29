'use client';

import type { PersonGenealogy } from '@/lib/types/genealogy';
import { ancestryRecordUrl, type SourceGroup } from '@/lib/person/lifeEvents';

function isWebUrl(value: string | undefined): value is string {
  return !!value && /^https?:\/\//i.test(value);
}

/** Notes recorded for the person (imported NOTEs and the biography). */
export function PersonNotes({ bio, genealogy }: { bio: string | null; genealogy: PersonGenealogy | null }) {
  const notes = [...(genealogy?.notes ?? [])];
  if (bio && !notes.some((n) => n.startsWith(bio.slice(0, 200)))) notes.unshift(bio);
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="notes-heading">
      <h2 id="notes-heading" className="mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">Notes</h2>
      {notes.length === 0 ? (
        <p className="text-sm italic text-gray-400 dark:text-gray-500">No notes yet.</p>
      ) : (
        <div className="space-y-3">
          {notes.map((n, i) => (
            <p key={i} className="whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">{n}</p>
          ))}
        </div>
      )}
    </section>
  );
}

/** Sources and citations, grouped by source, with the facts each citation supports. */
export function PersonSources({ groups }: { groups: SourceGroup[] }) {
  const total = groups.reduce((n, g) => n + g.citations.length, 0);
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="sources-heading">
      <h2 id="sources-heading" className="mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">
        Sources {total > 0 && <span className="text-sm font-normal text-gray-500">({groups.length} sources, {total} citations)</span>}
      </h2>
      {groups.length === 0 ? (
        <p className="text-sm italic text-gray-400 dark:text-gray-500">No sources cited.</p>
      ) : (
        <ol className="space-y-4">
          {groups.map((g, i) => (
            <li key={g.key} className="text-sm">
              <div className="font-medium text-gray-900 dark:text-gray-100">
                {i + 1}. {g.title}
              </div>
              <ul className="mt-1 space-y-1 pl-4">
                {g.citations.map((c, j) => {
                  const url = ancestryRecordUrl(c.apid);
                  return (
                    <li key={j} className="text-gray-600 dark:text-gray-300">
                      {c.page && <span>{c.page}</span>}
                      {c.text && <span className="block italic text-gray-500 dark:text-gray-400">“{c.text}”</span>}
                      <span className="block text-xs text-gray-500 dark:text-gray-400">
                        Supports: {c.supports.join(', ')}
                        {c.quality && ` · Quality ${c.quality}`}
                        {url && (
                          <>
                            {' · '}
                            <a href={url} target="_blank" rel="noopener noreferrer" className="text-emerald-600 hover:underline dark:text-emerald-400">
                              View record on Ancestry
                            </a>
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Media links kept from the GEDCOM file; the files themselves may live elsewhere. */
export function PersonMediaLinks({
  genealogy,
  onOpenPhotos,
}: {
  genealogy: PersonGenealogy | null;
  onOpenPhotos: () => void;
}) {
  const media = genealogy?.media ?? [];
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800" aria-labelledby="media-heading">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="media-heading" className="text-lg font-semibold text-gray-900 dark:text-gray-100">Media</h2>
        <button type="button" onClick={onOpenPhotos} className="text-sm text-emerald-600 hover:text-emerald-700 dark:text-emerald-400">
          Photos &amp; uploads
        </button>
      </div>
      {media.length === 0 ? (
        <p className="text-sm italic text-gray-400 dark:text-gray-500">No linked media. Upload photos and documents from the Photos and Documents tabs.</p>
      ) : (
        <ul className="space-y-2">
          {media.map((m, i) => (
            <li key={i} className="flex items-start gap-2 text-sm">
              <span className="mt-0.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                {m.form || 'file'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-gray-900 dark:text-gray-100">
                  {m.title || m.file?.split(/[\\/]/).pop() || 'Untitled media'}
                  {m.primary && <span className="ml-2 text-xs font-normal text-emerald-600 dark:text-emerald-400">Primary photo</span>}
                </span>
                {isWebUrl(m.file) ? (
                  <a href={m.file} target="_blank" rel="noopener noreferrer" className="block truncate text-xs text-emerald-600 hover:underline dark:text-emerald-400">
                    {m.file}
                  </a>
                ) : (
                  m.file && <span className="block truncate text-xs text-gray-500 dark:text-gray-400" title="File not included in the GEDCOM; upload it to attach">{m.file}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
