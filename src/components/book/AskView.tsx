'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RecordButton, RecorderStatus } from '@/components/intake/RecordButton';
import { CreditsHint } from '@/components/credits/CreditsHint';
import { Button } from '@/components/ui/Button';
import { MAX_CREDITS } from '@/lib/intake/costs';
import { interviewText, questionsAsText, questionsFor, type AskQuestion } from '@/lib/book/questions';
import { addMaterial } from '@/lib/intake/session';
import { useRecorder } from '@/lib/intake/useRecorder';
import { isTreatedAsLiving } from '@/lib/utils/personPrivacy';
import type { Person } from '@/lib/types';
import { ChoosePerson } from './ChoosePerson';
import { quiet, type FamilyWorkspace } from './FamilyPage';

const area = 'w-full rounded-2xl border border-gray-300 bg-white p-4 text-lg leading-relaxed text-gray-900 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

type Answers = Record<string, string>;
const draftKey = (treeId: string, personId: string) => `opentree:interview:${treeId}:${personId}`;
function readDraft(key: string): Answers {
  try { return JSON.parse(localStorage.getItem(key) ?? '{}') as Answers; } catch { return {}; }
}

export function AskView(w: FamilyWorkspace) {
  const { persons, index, canEdit, getLifespanLabel } = w;
  const [relativeId, setRelativeId] = useState<string | null>(null);
  const oldest = useMemo(() => persons.filter((p) => isTreatedAsLiving(p)).sort((a, b) => (a.birthDate?.toMillis() ?? Infinity) - (b.birthDate?.toMillis() ?? Infinity)).slice(0, 6), [persons]);
  if (!canEdit) return <p className="mt-10 text-lg text-gray-700 dark:text-gray-300">Only the owner and editors of this tree can add answers to it.</p>;
  const relative = relativeId ? index.byId.get(relativeId) : undefined;
  if (relative) return <Interview key={relative.id} {...w} relative={relative} onBack={() => setRelativeId(null)} />;
  return (
    <>
      <h1 className="mt-6 text-5xl leading-tight tracking-tight text-gray-900 dark:text-gray-100">Who will you ask?</h1>
      <p className="mt-3 max-w-[52ch] text-lg leading-relaxed text-gray-700 dark:text-gray-300">The oldest relatives remember people no record mentions. Nothing is sent to them: you ask, in your own way.</p>
      {oldest.length === 0 && <p className="mt-4 max-w-[52ch] text-lg leading-relaxed text-gray-700 dark:text-gray-300">Nobody in the tree is marked as living yet. Add the relative you want to ask, then come back.</p>}
      <div className="mt-8"><ChoosePerson likely={oldest} persons={persons} getLifespanLabel={getLifespanLabel} onChoose={setRelativeId} /></div>
    </>
  );
}

function Interview({ treeId, index, relative, onBack }: FamilyWorkspace & { relative: Person; onBack: () => void }) {
  const router = useRouter();
  const key = draftKey(treeId, relative.id);
  const [questions, setQuestions] = useState<AskQuestion[]>(() => questionsFor(index, relative.id));
  const [answers, setAnswers] = useState<Answers>(() => readDraft(key));
  const [step, setStep] = useState<number | 'list' | 'end'>('list');
  const [own, setOwn] = useState('');
  const [copied, setCopied] = useState(false);
  const [audios, setAudios] = useState<Record<string, { url: string; extension: string }>>({});
  const name = relative.firstName;
  const answered = questions.filter((q) => answers[q.id]?.trim()).length;
  useEffect(() => {
    // An hour of someone's memories should survive a closed tab.
    try { if (Object.values(answers).some((a) => a.trim())) localStorage.setItem(key, JSON.stringify(answers)); } catch { /* Private windows may refuse; the answers are still on the page. */ }
  }, [key, answers]);
  const change = useCallback((id: string, edit: (before: string) => string) => setAnswers((a) => ({ ...a, [id]: edit(a[id] ?? '') })), []);
  const heard = useCallback((id: string, audio: { url: string; extension: string }) => setAudios((a) => ({ ...a, [id]: audio })), []);

  const text = questionsAsText(relative, questions.map((q) => q.text));
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setCopied(false); }
  };
  const addOwn = () => {
    if (!own.trim()) return;
    setQuestions((q) => [{ id: `own-${crypto.randomUUID()}`, text: own.trim(), gap: false }, ...q]);
    setOwn('');
  };
  const read = () => {
    addMaterial(treeId, [], interviewText(relative, questions.map((q) => ({ question: q.text, answer: answers[q.id] ?? '' }))));
    try { localStorage.removeItem(key); } catch { /* Nothing was kept, then. */ }
    router.push(`/tree/${treeId}/add`);
  };
  const saveAudio = async () => {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (const [i, q] of questions.entries()) {
      const audio = audios[q.id];
      if (!audio) continue;
      const sound: ArrayBuffer = await (await fetch(audio.url)).arrayBuffer();
      zip.file(`${String(i + 1).padStart(2, '0')} ${q.text.replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 60)}.${audio.extension}`, sound);
    }
    const url = URL.createObjectURL(await zip.generateAsync({ type: 'blob' }));
    Object.assign(document.createElement('a'), { href: url, download: `Interview with ${name}.zip` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  if (step === 'list') {
    return (
      <>
        <h1 className="mt-6 text-5xl leading-tight tracking-tight text-gray-900 dark:text-gray-100">Questions for {name}</h1>
        <div className="mt-6 flex flex-wrap gap-3 print:hidden">
          <Button size="lg" className="min-h-14 text-lg" onClick={() => setStep(0)}>{answered > 0 ? 'Go on with the interview' : 'Start the interview'}</Button>
          <Button size="lg" variant="secondary" className="min-h-14 text-lg" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy as a letter'}</Button>
          <Button size="lg" variant="secondary" className="min-h-14 text-lg" onClick={() => window.print()}>Print</Button>
        </div>
        <ol className="mt-8 font-serif text-xl leading-relaxed text-gray-900 print:text-[13pt] dark:text-gray-100">
          {questions.map((q) => (
            <li key={q.id} className="flex items-start justify-between gap-4 border-t border-gray-200 py-3 print:block print:pb-[2.2cm] dark:border-gray-700">
              <span>{q.text}</span>
              <button type="button" onClick={() => setQuestions((all) => all.filter((x) => x.id !== q.id))} aria-label={`Leave out: ${q.text}`} className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full font-sans text-2xl text-gray-500 hover:bg-gray-100 hover:text-gray-900 print:hidden dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100">×</button>
            </li>
          ))}
        </ol>
        <form className="mt-6 flex flex-col gap-3 sm:flex-row print:hidden" onSubmit={(e) => { e.preventDefault(); addOwn(); }}>
          <input value={own} onChange={(e) => setOwn(e.target.value)} maxLength={300} aria-label="Your own question" placeholder="Add your own question" className={`${area} py-3`} />
          <Button size="lg" variant="secondary" type="submit" className="min-h-14 shrink-0 text-lg" disabled={!own.trim()}>Add</Button>
        </form>
        <button type="button" onClick={onBack} className={`${quiet} mt-4 print:hidden`}>Ask someone else</button>
      </>
    );
  }

  return (
    <div className="mt-4">
      <p className="text-[15px] text-gray-600 dark:text-gray-400" aria-live="polite">{step === 'end' ? `Interview with ${name}` : `Question ${step + 1} of ${questions.length}`}</p>
      {/* Every question stays on the page, so its recording is still being written down when the next one is asked. */}
      {questions.map((q, i) => <Answer key={q.id} treeId={treeId} question={q} value={answers[q.id] ?? ''} view={step === 'end' ? 'review' : step === i ? 'ask' : 'hidden'} onChange={change} onAudio={heard} />)}
      <CreditsHint need={step === 'end' ? MAX_CREDITS.read : MAX_CREDITS.transcribe} className="mt-6" />
      {step === 'end' ? (
        <div className="mt-8 border-t border-gray-200 pt-6 dark:border-gray-700">
          {answered === 0 && <p className="text-lg text-gray-700 dark:text-gray-300">No answers yet.</p>}
          {Object.keys(audios).length > 0 && <p className="mb-5 max-w-[56ch] text-lg text-gray-700 dark:text-gray-300">OpenTree keeps the words, not {name}’s voice. <button type="button" onClick={() => void saveAudio()} className="font-semibold text-emerald-700 underline dark:text-emerald-400">Save the recordings to this device</button> before you go on.</p>}
          <div className="flex flex-wrap gap-3">
            {answered > 0 && <Button size="lg" className="min-h-14 text-lg" onClick={read}>Find people and facts in the answers</Button>}
            <Button size="lg" variant="secondary" className="min-h-14 text-lg" onClick={() => setStep('list')}>Back to the questions</Button>
          </div>
          {answered > 0 && <p className="mt-3 max-w-[56ch] text-[15px] text-gray-600 dark:text-gray-400">The answers are sent to an AI model, for about 5 to 10 credits. You look at everything it found before any of it goes into the tree.</p>}
        </div>
      ) : (
        <div className="mt-10 flex items-center justify-between gap-3">
          <Button size="lg" variant="ghost" className="min-h-14 text-lg" onClick={() => setStep(step === 0 ? 'list' : step - 1)}>Back</Button>
          <button type="button" onClick={() => setStep('end')} className={quiet}>Finish</button>
          <Button size="lg" className="min-h-14 text-lg" onClick={() => setStep(step + 1 < questions.length ? step + 1 : 'end')}>Next</Button>
        </div>
      )}
    </div>
  );
}

function Answer({ treeId, question, value, view, onChange, onAudio }: { treeId: string; question: AskQuestion; value: string; view: 'ask' | 'review' | 'hidden'; onChange: (id: string, edit: (before: string) => string) => void; onAudio: (id: string, audio: { url: string; extension: string }) => void }) {
  const { id } = question;
  const recorder = useRecorder(treeId, useCallback((text: string) => onChange(id, (before) => [before.trim(), text].filter(Boolean).join(' ')), [id, onChange]));
  const { audio, stop } = recorder;
  useEffect(() => { if (view !== 'ask') stop(); }, [view, stop]);
  useEffect(() => { if (audio) onAudio(id, audio); }, [audio, id, onAudio]);
  if (view === 'hidden') return null;
  if (view === 'review' && !value.trim() && recorder.pending === 0 && recorder.failed === 0) return null;
  return (
    <section className={view === 'review' ? 'mt-7' : 'mt-3'}>
      <h2 className={`text-balance text-gray-900 dark:text-gray-100 ${view === 'review' ? 'text-2xl' : 'text-4xl leading-tight sm:text-5xl'}`}>{question.text}</h2>
      {view === 'ask' && recorder.supported && <div className="mt-7"><RecordButton recorder={recorder} label={value ? 'Record more' : 'Record the answer'} large /></div>}
      <div className="mt-4"><RecorderStatus recorder={recorder} /></div>
      <textarea value={value} onChange={(e) => onChange(id, () => e.target.value)} rows={view === 'review' ? Math.min(8, Math.ceil(value.length / 70) + 1) : 4} aria-label={question.text} placeholder="Or write it here" className={`${area} mt-3`} />
    </section>
  );
}
