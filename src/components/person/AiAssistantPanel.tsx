'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Person } from '@/lib/types';
import type { AssistantSuccess, CitedItem } from '@/lib/ai/assistant';
import type { AskOutput, AssistantMode, ResearchOutput, StoryOutput } from '@/lib/ai/prompts';
import { recordSearchLinks } from '@/lib/ai/searchLinks';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import { storyAsBiography } from '@/lib/book/biography';
import { getPerson, updatePerson } from '@/lib/firebase/firestore';
import { useCreditsStore } from '@/lib/stores/creditsStore';
import { useTreeStore } from '@/lib/stores/treeStore';
import { CreditsHint } from '@/components/credits/CreditsHint';
import { useAiAssistant } from '@/lib/hooks/useAiAssistant';

const CONSENT_KEY = 'opentree:ai-consent:v1';

interface AiAssistantPanelProps {
  treeId: string;
  person: Person;
  draftStory?: string;
}

const MODES: { key: AssistantMode; label: string; help: string }[] = [
  { key: 'ask', label: 'Ask a question', help: 'Answers come only from this person’s and their family’s facts, with citations.' },
  { key: 'research', label: 'Next research steps', help: 'Where the evidence is thin, and which records could fill the gaps.' },
  { key: 'story', label: 'Polish life story', help: 'Rewrites the life story as readable prose without adding facts.' },
];

const GRADE_STYLE: Record<string, string> = {
  strong: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  moderate: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
  weak: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  unsourced: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};

function readConsent(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(CONSENT_KEY) === 'yes';
  } catch {
    return false;
  }
}

/**
 * The AI research assistant for one person. Owners and editors only; the
 * server checks this again. Living people are never sent to the model.
 */
export function AiAssistantPanel({ treeId, person, draftStory }: AiAssistantPanelProps) {
  const { status, statusError, pending, results, error, clearError, run } = useAiAssistant();
  const [mode, setMode] = useState<AssistantMode>('ask');
  const [question, setQuestion] = useState('');
  const [draft, setDraft] = useState('');
  const [showDraft, setShowDraft] = useState(false);
  const [consented, setConsented] = useState(readConsent);
  const living = isTreatedAsLiving(person);
  const name = `${person.firstName} ${person.lastName}`.trim();
  const links = useMemo(() => recordSearchLinks(person), [person]);

  const summary = useCreditsStore((s) => s.summary);
  const short = summary && status?.credits && summary.usable < status.credits.costs[mode];

  const consent = () => {
    setConsented(true);
    try {
      window.localStorage.setItem(CONSENT_KEY, 'yes');
    } catch {
      // Consent still applies for this visit.
    }
  };

  const suggestions = [
    `What do we know about where ${person.firstName} lived, and how sure are we?`,
    `Which of ${person.firstName}’s facts have weak or no evidence?`,
    `Who were ${person.firstName}’s parents, and what supports that?`,
  ];

  const submit = () => {
    if (pending) return;
    void run({ treeId, personId: person.id, mode, question: mode === 'ask' ? question : undefined, draft: mode === 'story' && draft.trim() ? draft : undefined });
  };

  if (living) {
    return (
      <Card>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">AI research assistant</h2>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          {name} may be living, so their details are never sent to the AI assistant. Open a deceased relative to use it.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PrivacyNotice consented={consented || status?.enabled === false} onConsent={consent} model={status?.model} />

      {statusError && <Card><p className="text-sm text-rose-600 dark:text-rose-400">{statusError}</p></Card>}

      {status && !status.enabled && (
        <Card>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">AI assistant is turned off</h2>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{status.reason}</p>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">See “AI research assistant” in docs/AI_ASSISTANT.md for setup. The free record searches below still work.</p>
        </Card>
      )}

      {status?.enabled && consented && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav className="flex flex-wrap gap-1" aria-label="Assistant modes">
              {MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMode(m.key)}
                  aria-current={mode === m.key ? 'page' : undefined}
                  className={`rounded-full px-3 py-1.5 text-sm transition-colors ${mode === m.key ? 'bg-emerald-600 text-white' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'}`}
                >
                  {m.label}
                </button>
              ))}
            </nav>
            {!summary?.paid && <BudgetMeter status={status} />}
          </div>
          <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{MODES.find((m) => m.key === mode)!.help}</p>

          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            {mode === 'ask' && (
              <>
                <label htmlFor="ai-question" className="sr-only">Your question about {name}</label>
                <textarea
                  id="ai-question"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value.slice(0, 1000))}
                  rows={3}
                  placeholder={`Ask about ${name} or their family…`}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => setQuestion(s)} className="rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-gray-600 dark:text-gray-300 dark:hover:text-emerald-300">
                      {s}
                    </button>
                  ))}
                </div>
              </>
            )}
            {mode === 'story' && (
              <div>
                <button type="button" onClick={() => setShowDraft((v) => !v)} className="text-xs text-emerald-600 hover:underline dark:text-emerald-400" aria-expanded={showDraft}>
                  {showDraft ? 'Use the generated life story as the draft' : 'Paste your own draft to polish instead'}
                </button>
                {showDraft ? (
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value.slice(0, 8000))}
                    rows={6}
                    aria-label="Your draft"
                    placeholder="Paste a biography or notes. The assistant checks it against the tree’s facts and flags anything it cannot support."
                    className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100"
                  />
                ) : (
                  draftStory && <p className="mt-2 line-clamp-3 rounded-lg bg-gray-50 p-3 font-serif text-sm text-gray-600 dark:bg-gray-900/40 dark:text-gray-300">{draftStory}</p>
                )}
              </div>
            )}
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={!!pending || (mode === 'ask' && !question.trim())}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pending === mode && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
                {pending === mode ? 'Working…' : mode === 'ask' ? 'Ask' : mode === 'research' ? 'Suggest next steps' : 'Polish the story'}
              </button>
              {pending === mode ? (
                <span className="text-xs text-gray-500 dark:text-gray-400" role="status">Reading {person.firstName}’s family facts; this takes 5–20 seconds.</span>
              ) : status.credits ? (
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  Uses <strong className="text-gray-700 dark:text-gray-200">{status.credits.costs[mode]} credits</strong> · you have{' '}
                  <Link href="/credits" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">{summary?.balance.toLocaleString('en-US') ?? '…'}</Link>
                </span>
              ) : null}
            </div>
          </form>

          {status.credits && <CreditsHint need={status.credits.costs[mode]} onOpen={clearError} className="mt-4" />}

          {error && !(short && ['insufficient_credits', 'budget_exhausted'].includes(error.code)) && (
            <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              <span>{error.message}</span>
            </div>
          )}

          {results[mode] && <Result result={results[mode]!} treeId={treeId} person={person} />}
        </Card>
      )}

      {links.length > 0 && (
        <Card>
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Free record searches</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">Prefilled from the tree (not by AI). Opens the record site in a new tab.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-3">
            {links.map((l) => (
              <li key={l.label}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="block h-full rounded-lg border border-gray-200 p-3 text-sm hover:border-emerald-300 hover:bg-emerald-50/50 dark:border-gray-700 dark:hover:border-emerald-700 dark:hover:bg-emerald-900/20">
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">{l.label} ↗</span>
                  <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">{l.description}</span>
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <section className="rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800">{children}</section>;
}

function PrivacyNotice({ consented, onConsent, model }: { consented: boolean; onConsent: () => void; model?: string }) {
  const PROVIDERS: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', xai: 'xAI', mistral: 'Mistral' };
  const slug = model?.split('/')[0];
  const provider = slug ? PROVIDERS[slug] ?? slug : undefined;
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" aria-labelledby="ai-privacy-heading">
      <h2 id="ai-privacy-heading" className="font-semibold">Privacy: tree data is sent to an AI model</h2>
      <p className="mt-1">
        When you use the assistant, this person’s and their close relatives’ names, dates, places, facts, notes, and source citations are sent to an AI model
        {provider ? ` (${provider}, through Vercel AI Gateway)` : ' through Vercel AI Gateway'} to write the answer. Nothing is sent until you click a button below.
      </p>
      <p className="mt-1">
        <strong>Living people are never sent.</strong> They are replaced with an anonymous placeholder, and their names are removed from notes. AI can still be wrong: check the cited facts.
      </p>
      {!consented && (
        <button type="button" onClick={onConsent} className="mt-3 rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700">
          I understand, show the assistant
        </button>
      )}
    </section>
  );
}

function BudgetMeter({ status }: { status: { budget?: { spentUsd: number; capUsd: number }; testModel?: boolean } }) {
  if (!status.budget) return null;
  const pct = Math.min(100, (status.budget.spentUsd / status.budget.capUsd) * 100);
  return (
    <div className="w-60 text-xs text-gray-500 dark:text-gray-400" title="Free AI use by everyone on OpenTree this month. Credits you buy work even when it is used up.">
      <div className="flex justify-between gap-2 whitespace-nowrap">
        <span>Free AI this month{status.testModel ? ' (test model)' : ''}</span>
        <span className="tabular-nums">${status.budget.spentUsd.toFixed(2)} / ${status.budget.capUsd.toFixed(0)}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
        <div className={`h-full rounded-full ${pct > 85 ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Text with [F1, S2] markers turned into citation chips. */
function Cited({ text, cited, onPick }: { text: string; cited: Record<string, CitedItem>; onPick: (id: string) => void }) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = /^\[([^\]]+)\]$/.exec(part);
        const ids = m ? m[1].split(/[,\s]+/).filter(Boolean) : [];
        if (!m || !ids.every((id) => /^[FSNPL]\d{1,4}$/.test(id))) return <span key={i}>{part}</span>;
        return (
          <sup key={i} className="ml-0.5 font-sans">
            {ids.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onPick(id)}
                className={`mx-px rounded px-1 text-[10px] font-semibold ${cited[id] ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'}`}
                title={cited[id]?.text ?? 'Not found in the tree data'}
              >
                {id}
              </button>
            ))}
          </sup>
        );
      })}
    </>
  );
}

function Result({ result, treeId, person }: { result: AssistantSuccess; treeId: string; person: Person }) {
  const [picked, setPicked] = useState<string | null>(null);
  const cited = result.cited;
  const pick = (id: string) => setPicked((p) => (p === id ? null : id));
  const items = Object.values(cited).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

  let body: ReactNode = null;
  if (result.mode === 'ask') {
    const r = result.result as AskOutput;
    body = (
      <>
        <div className="mb-2 flex items-center gap-2 text-xs">
          <span className={`rounded px-1.5 py-0.5 font-semibold uppercase ${r.confidence === 'high' ? GRADE_STYLE.strong : r.confidence === 'medium' ? GRADE_STYLE.moderate : GRADE_STYLE.weak}`}>{r.confidence} confidence</span>
          {!r.answeredFromTree && <span className="text-amber-700 dark:text-amber-400">The tree does not contain a full answer.</span>}
        </div>
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-gray-800 dark:text-gray-200"><Cited text={r.answer} cited={cited} onPick={pick} /></p>
        <Uncertainties items={r.uncertainties} />
      </>
    );
  } else if (result.mode === 'research') {
    const r = result.result as ResearchOutput;
    body = (
      <>
        <p className="text-[15px] leading-relaxed text-gray-800 dark:text-gray-200"><Cited text={r.summary} cited={cited} onPick={pick} /></p>
        <ol className="mt-4 space-y-3">
          {r.steps.map((s, i) => (
            <li key={i} className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <div className="flex items-start justify-between gap-2">
                <span className="font-medium text-gray-900 dark:text-gray-100">{i + 1}. {s.title}</span>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${s.priority === 'high' ? GRADE_STYLE.weak : GRADE_STYLE.unsourced}`}>{s.priority}</span>
              </div>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300"><Cited text={s.why} cited={cited} onPick={pick} /></p>
              {s.recordTypes.length > 0 && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400"><span className="font-medium">Records:</span> {s.recordTypes.join('; ')}</p>}
              {s.where && <p className="text-xs text-gray-500 dark:text-gray-400"><span className="font-medium">Where:</span> {s.where}</p>}
            </li>
          ))}
        </ol>
        <Uncertainties items={r.uncertainties} />
      </>
    );
  } else {
    const r = result.result as StoryOutput;
    body = (
      <>
        <h3 className="font-serif text-xl font-semibold text-gray-900 dark:text-gray-100">{r.title}</h3>
        <div className="mt-2 space-y-3 font-serif text-[15px] leading-relaxed text-gray-800 dark:text-gray-200">
          {r.paragraphs.map((p, i) => (
            <p key={i}><Cited text={p.text} cited={cited} onPick={pick} /></p>
          ))}
        </div>
        <Uncertainties items={r.uncertainties} />
        <CopyButton text={r.paragraphs.map((p) => p.text).join('\n\n')} />
        <KeepAsBiography treeId={treeId} person={person} paragraphs={r.paragraphs.map((p) => p.text)} />
      </>
    );
  }

  return (
    <div className="mt-6 border-t border-gray-100 pt-5 dark:border-gray-700">
      {body}
      {result.warnings.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" role="note">
          <div className="font-semibold">Check before using</div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {result.warnings.map((w) => (
              <li key={w.where}>
                {w.where}:{' '}
                {w.unverified.length > 0 && <>mentions {w.unverified.map((u) => `“${u}”`).join(', ')}, which {w.unverified.length === 1 ? 'is' : 'are'} not in the tree data. </>}
                {w.unknownIds.length > 0 && <>cites {w.unknownIds.join(', ')}, which do not exist.</>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {items.length > 0 && (
        <details className="mt-4" open={!!picked}>
          <summary className="cursor-pointer text-sm font-medium text-gray-700 dark:text-gray-300">Evidence cited ({items.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {items.map((c) => (
              <li key={c.id} id={`cite-${c.id}`} className={`rounded-lg px-3 py-2 text-xs ${picked === c.id ? 'bg-emerald-50 ring-1 ring-emerald-300 dark:bg-emerald-900/30 dark:ring-emerald-700' : 'bg-gray-50 dark:bg-gray-900/40'}`}>
                <span className="mr-2 font-semibold text-emerald-700 dark:text-emerald-400">{c.id}</span>
                {c.grade && <span className={`mr-2 rounded px-1 py-0.5 text-[10px] font-semibold uppercase ${GRADE_STYLE[c.grade] ?? ''}`}>{c.grade}</span>}
                <span className="text-gray-700 dark:text-gray-300">{c.text}</span>
                {c.personIds?.map((pid) => (
                  <Link key={pid} href={`/person/${pid}?tree=${treeId}`} className="ml-2 text-emerald-600 hover:underline dark:text-emerald-400">open</Link>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-4 text-[11px] text-gray-400">
        {result.livingWithheld > 0 && `${result.livingWithheld} living ${result.livingWithheld === 1 ? 'relative was' : 'relatives were'} withheld. `}
        Model {result.model} · this request about ${result.usage.costUsd.toFixed(3)}
      </p>
    </div>
  );
}

function Uncertainties({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="mt-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Uncertain</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-gray-600 dark:text-gray-300">
        {items.map((u, i) => <li key={i}>{u}</li>)}
      </ul>
    </div>
  );
}

/** The story becomes the person's biography, but never in place of one that is already there. */
function KeepAsBiography({ treeId, person, paragraphs }: { treeId: string; person: Person; paragraphs: string[] }) {
  const [state, setState] = useState<'idle' | 'saving' | 'kept' | 'taken' | 'failed'>('idle');
  const { bio, shortened } = storyAsBiography(paragraphs);
  if (!bio || (person.bio && state !== 'kept')) return null;
  const keep = async () => {
    setState('saving');
    try {
      if ((await getPerson(treeId, person.id))?.bio) { setState('taken'); return; }
      await updatePerson(treeId, person.id, { bio });
      useTreeStore.getState().updatePerson(person.id, { bio });
      setState('kept');
    } catch {
      setState('failed');
    }
  };
  return (
    <div className="mt-3 text-sm text-gray-600 dark:text-gray-300" aria-live="polite">
      {state === 'kept' ? <p>Kept as {person.firstName}’s biography. You can change it under Edit.</p> : (
        <button type="button" disabled={state === 'saving'} onClick={() => void keep()} className="min-h-11 font-medium text-emerald-700 hover:underline disabled:opacity-60 dark:text-emerald-400">{state === 'saving' ? 'Keeping…' : `Keep as ${person.firstName}’s biography`}</button>
      )}
      {state !== 'kept' && shortened && <p className="text-xs">Only the first part fits.</p>}
      {state === 'taken' && <p role="alert">Someone has written a biography in the meantime. Reload the page to see it.</p>}
      {state === 'failed' && <p role="alert" className="text-red-700 dark:text-red-300">It could not be kept. Please try again.</p>}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text.replace(/\s*\[[^\]]+\]/g, ''));
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
      className="mt-3 rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
    >
      {copied ? 'Copied' : 'Copy story (without citation marks)'}
    </button>
  );
}
