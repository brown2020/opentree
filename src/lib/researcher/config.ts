import { getAiConfig, type AiConfig } from '@/lib/ai/config';

export const DEPTH_IDS = ['quick', 'standard', 'deep', 'branch', 'branches', 'family'] as const;
export interface ResearchDepth { id: (typeof DEPTH_IDS)[number]; label: string; hint: string; credits: number }

/** What one run may use. Credits not used are given back when it ends. */
export const RESEARCH_DEPTHS: ResearchDepth[] = [
  { id: 'quick', label: 'A first look', hint: '2 or 3 ancestors', credits: 150 },
  { id: 'standard', label: 'A good search', hint: 'about 10 ancestors', credits: 500 },
  { id: 'deep', label: 'A long search', hint: 'about 20 ancestors', credits: 1000 },
  { id: 'branch', label: 'A whole branch', hint: 'about 50 ancestors', credits: 2500 },
  { id: 'branches', label: 'Several branches', hint: 'about 100 ancestors', credits: 5000 },
  { id: 'family', label: 'The whole family', hint: 'about 200 ancestors', credits: 10_000 },
];

/** Going on with a paused run with fewer credits than this would not get through one person. */
export const MIN_RESUME_CREDITS = 50;

/** The size to go on with after a run: the same again, or the largest that the credits still cover. */
export function nextDepth(depths: ResearchDepth[], limit: number, usable = Infinity): ResearchDepth {
  return depths.filter((d) => d.credits <= Math.min(limit, usable)).at(-1) ?? depths[0];
}

/** Credits per dollar of AI cost: a dollar of model time takes 200 credits, about $2 at the Starter price. */
export const DEFAULT_CREDITS_PER_USD = 200;

/** Credits sell for about a cent, so with fewer per dollar people could use more than they paid. */
const MIN_CREDITS_PER_USD = 110;

type Env = Record<string, string | undefined>;

export interface ResearcherConfig extends AiConfig {
  researcherModel: string;
  checkerModel: string;
  documentModel: string;
  searchModel: string;
  transcriptionModel: string;
  imageModel: string;
  speechModel: string;
  creditsPerUsd: number;
}

export function getResearcherConfig(env: Env = process.env): ResearcherConfig {
  const rate = Number.parseFloat(env.AI_RESEARCH_CREDITS_PER_USD ?? '');
  return {
    ...getAiConfig(env),
    researcherModel: env.AI_RESEARCHER_MODEL?.trim() || 'anthropic/claude-sonnet-5.6',
    // A different maker's model, so the two do not share the same blind spots.
    checkerModel: env.AI_RESEARCH_CHECK_MODEL?.trim() || 'openai/gpt-6.1-terra',
    documentModel: env.AI_DOCUMENT_MODEL?.trim() || 'google/gemini-3.8-flash',
    searchModel: env.AI_SEARCH_MODEL?.trim() || 'openai/gpt-6-luna',
    transcriptionModel: env.AI_TRANSCRIPTION_MODEL?.trim() || 'openai/gpt-transcribe',
    imageModel: env.AI_IMAGE_MODEL?.trim() || 'google/gemini-nano-banana-3',
    speechModel: env.AI_SPEECH_MODEL?.trim() || 'openai/tts-1',
    creditsPerUsd: Number.isFinite(rate) && rate > 0 ? Math.max(MIN_CREDITS_PER_USD, rate) : DEFAULT_CREDITS_PER_USD,
  };
}
