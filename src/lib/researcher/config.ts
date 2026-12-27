import { getAiConfig, type AiConfig } from '@/lib/ai/config';

export interface ResearchDepth { id: 'quick' | 'standard' | 'deep'; label: string; hint: string; credits: number }

/** What one run may use. Credits not used are given back when it ends. */
export const RESEARCH_DEPTHS: ResearchDepth[] = [
  { id: 'quick', label: 'A first look', hint: '2 or 3 ancestors', credits: 150 },
  { id: 'standard', label: 'A good search', hint: 'about 10 ancestors', credits: 500 },
  { id: 'deep', label: 'As far as it goes', hint: '20 or more', credits: 1000 },
];

/** Credits per dollar of AI cost: a dollar of model time takes 200 credits, about $2 at the Starter price. */
export const DEFAULT_CREDITS_PER_USD = 200;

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
    creditsPerUsd: Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_CREDITS_PER_USD,
  };
}
