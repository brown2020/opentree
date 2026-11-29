'use client';

import type { PersonGenealogy, PersonMediaLink } from '@/lib/types/genealogy';
import { ancestryRecordUrl, type SourceGroup } from '@/lib/person/lifeEvents';
import { displayGedcomDateString } from '@/lib/gedcom/date';

function isWebUrl(value: string | undefined): value is string {
  return !!value && /^https?:\/\//i.test(value.trim());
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
                        {isWebUrl(c.url) && (
                          <>
                            {' · '}
                            <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-emerald-600 hover:underline dark:text-emerald-400">
                              Open link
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

function MediaItem({ m }: { m: PersonMediaLink }) {
  const label = m.type || m.form || 'file';
  const name = m.title || m.file?.split(/[\\/]/).pop() || 'Untitled';
  const when = [displayGedcomDateString(m.date), m.place].filter(Boolean).join(' · ');
  return (
    <li className="flex items-start gap-2 text-sm">
      <span className="mt-0.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-gray-600 dark:bg-gray-700 dark:text-gray-300">
        {label}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-gray-900 dark:text-gray-100">
          {isWebUrl(m.file) ? (
            <a href={m.file} target="_blank" rel="noopener noreferrer" className="hover:text-emerald-600 dark:hover:text-emerald-400">
              {name}
            </a>
          ) : (
            name
          )}
          {m.primary && <span className="ml-2 text-xs font-normal text-emerald-600 dark:text-emerald-400">Primary photo</span>}
        </span>
        {when && <span className="block text-xs text-gray-500 dark:text-gray-400">{when}</span>}
        {m.description &&
          (isWebUrl(m.description) ? (
            <a href={m.description.trim()} target="_blank" rel="noopener noreferrer" className="block truncate text-xs text-emerald-600 hover:underline dark:text-emerald-400">
              {m.description}
            </a>
          ) : (
            <span className="block whitespace-pre-wrap text-xs text-gray-600 dark:text-gray-300">{m.description}</span>
          ))}
        {m.file && !isWebUrl(m.file) && (
          <span className="block truncate text-xs text-gray-500 dark:text-gray-400" title="File not included in the GEDCOM; upload it to attach">
            {m.file}
          </span>
        )}
        {m.text && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-emerald-600 dark:text-emerald-400">
              Read {m.type === 'story' ? 'story' : 'text'} ({Math.max(1, Math.round(m.text.length / 1000))}k characters)
            </summary>
            <p className="mt-1 max-h-96 overflow-y-auto whitespace-pre-wrap rounded bg-gray-50 p-3 text-xs text-gray-700 dark:bg-gray-900/40 dark:text-gray-300">
              {m.text}
            </p>
          </details>
        )}
      </span>
    </li>
  );
}

/**
 * Media kept from the GEDCOM file. Ancestry exports titles, dates, places,
 * descriptions, and story text, but not the image files themselves.
 */
export function PersonMediaLinks({
  genealogy,
  onOpenPhotos,
}: {
  genealogy: PersonGenealogy | null;
  onOpenPhotos: () => void;
}) {
  const media = genealogy?.media ?? [];
  const missingFiles = media.some((m) => m.type === 'image' && !m.file);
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
        <>
          <ul className="space-y-3">
            {media.map((m, i) => (
              <MediaItem key={i} m={m} />
            ))}
          </ul>
          {missingFiles && (
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
              Image files are not part of an Ancestry GEDCOM export. Download them from Ancestry and upload them in the Photos tab.
            </p>
          )}
        </>
      )}
    </section>
  );
}
