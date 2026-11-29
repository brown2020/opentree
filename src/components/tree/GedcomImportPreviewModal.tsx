'use client';

import Link from 'next/link';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { GedcomImportSummary } from '@/lib/utils/gedcomImport';
import type { GedcomDuplicateMatch } from '@/lib/utils/duplicatePerson';
import type { ImportProgress } from '@/lib/tree/commitGedcomImport';

interface GedcomImportPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  summary: GedcomImportSummary;
  fileName: string;
  existingPersonCount: number;
  treeId: string;
  duplicateMatches?: GedcomDuplicateMatch[];
  loading?: boolean;
  progress?: ImportProgress | null;
  error?: string | null;
}

const PHASE_LABEL: Record<ImportProgress['phase'], string> = {
  sources: 'Saving sources',
  people: 'Saving people',
  relationships: 'Linking families',
  done: 'Finishing',
};

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
        {label}
      </dt>
      <dd className="mt-0.5 text-lg font-semibold text-gray-900 dark:text-gray-100">
        {value.toLocaleString()}
      </dd>
    </div>
  );
}

export function GedcomImportPreviewModal({
  isOpen,
  onClose,
  onConfirm,
  summary,
  fileName,
  existingPersonCount,
  treeId,
  duplicateMatches = [],
  loading = false,
  progress = null,
  error = null,
}: GedcomImportPreviewModalProps) {
  const isMerge = existingPersonCount > 0;
  const remainingNames = summary.personCount - summary.sampleNames.length;
  const { stats } = summary;
  const percent = progress && progress.total > 0
    ? Math.round((progress.written / progress.total) * 100)
    : 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Import GEDCOM"
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={onConfirm} loading={loading}>
            Import {summary.personCount.toLocaleString()} people
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Review the contents of{' '}
          <span className="font-medium text-gray-900 dark:text-gray-100">{fileName}</span>{' '}
          before adding them to your tree.
          {summary.sourceSystem && (
            <span className="block text-xs text-gray-500 dark:text-gray-400">
              Exported by {summary.sourceSystem}
              {summary.treeName ? ` · ${summary.treeName}` : ''}
            </span>
          )}
        </p>

        <dl className="grid grid-cols-2 gap-3 rounded-lg border border-gray-200 bg-gray-50 p-4 sm:grid-cols-4 dark:border-gray-700 dark:bg-gray-900/40">
          <Stat label="People" value={summary.personCount} />
          <Stat label="Families" value={summary.familyCount} />
          <Stat label="Facts" value={stats.facts} />
          <Stat label="Sources" value={stats.sources} />
          <Stat label="Citations" value={stats.citations} />
          <Stat label="Notes" value={stats.notes} />
          <Stat label="Media links" value={stats.mediaLinks} />
          <Stat label="Living (private)" value={stats.living} />
        </dl>

        <ul className="space-y-1 text-xs text-gray-500 dark:text-gray-400">
          <li>
            {stats.spouseLinks.toLocaleString()} marriages and {stats.parentLinks.toLocaleString()} parent links
            {stats.nonBirthParentLinks > 0 && ` (${stats.nonBirthParentLinks} step, adopted, or foster)`}.
          </li>
          <li>
            {stats.approximateDates.toLocaleString()} approximate dates and {stats.dateRanges.toLocaleString()} date ranges kept as written
            {stats.unparsedDates > 0 && `; ${stats.unparsedDates} free-text dates kept as text`}.
          </li>
          {summary.customTags.length > 0 && (
            <li>
              Ancestry and vendor tags kept: {summary.customTags.slice(0, 6).map(([t, n]) => `${t} (${n})`).join(', ')}
              {summary.customTags.length > 6 ? '…' : ''}
            </li>
          )}
        </ul>

        {summary.warnings.length > 0 && (
          <details className="rounded-lg border border-gray-200 px-4 py-2 text-sm dark:border-gray-700">
            <summary className="cursor-pointer text-gray-700 dark:text-gray-300">
              {summary.warnings.length} warning{summary.warnings.length === 1 ? '' : 's'} (import can still continue)
            </summary>
            <ul className="mt-2 max-h-32 list-disc space-y-1 overflow-y-auto pl-5 text-xs text-gray-600 dark:text-gray-400">
              {summary.warnings.slice(0, 100).map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </details>
        )}

        {loading && progress && (
          <div aria-live="polite">
            <div className="mb-1 flex justify-between text-xs text-gray-600 dark:text-gray-300">
              <span>{PHASE_LABEL[progress.phase]}…</span>
              <span>
                {progress.written.toLocaleString()} / {progress.total.toLocaleString()} records ({percent}%)
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
              <div className="h-full bg-emerald-600 transition-all" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Keep this tab open until the import finishes.
            </p>
          </div>
        )}

        {summary.sampleNames.length > 0 && (
          <div>
            <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">
              Sample names
            </h3>
            <ul className="mt-2 space-y-1 text-sm text-gray-600 dark:text-gray-300">
              {summary.sampleNames.map((name, index) => (
                <li key={`${name}-${index}`} className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                  {name}
                </li>
              ))}
              {remainingNames > 0 && (
                <li className="text-gray-500 dark:text-gray-400">
                  and {remainingNames} more…
                </li>
              )}
            </ul>
          </div>
        )}

        {duplicateMatches.length > 0 && (
          <div
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-900/20"
          >
            <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Possible duplicates ({duplicateMatches.length})
            </h3>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
              Some people in this file may already exist in your tree. You can
              still import — nothing will be replaced.
            </p>
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-sm">
              {duplicateMatches.map((match) => (
                <li key={match.existingPerson.id}>
                  <Link
                    href={`/person/${match.existingPerson.id}?tree=${treeId}`}
                    className="text-emerald-700 underline hover:text-emerald-800 dark:text-emerald-400"
                  >
                    View possible duplicate: {match.existingPerson.firstName}{' '}
                    {match.existingPerson.lastName}
                    {match.importBirthYear != null
                      ? ` (import b. ${match.importBirthYear})`
                      : ''}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {isMerge && (
          <div
            role="alert"
            className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-300"
          >
            This tree already has {existingPersonCount}{' '}
            {existingPersonCount === 1 ? 'person' : 'people'}. Importing will{' '}
            <strong>merge</strong> new records into the existing tree — nothing will be
            replaced or deleted.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-400"
          >
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
