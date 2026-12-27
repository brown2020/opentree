/** The most each piece of work can take. What it really cost is charged, and the rest is given back. */
export const MAX_CREDITS = { read: 30, transcribe: 8, restore: 25, story: 30, picture: 14, narrate: 12 } as const;
/** One stretch of recording. Short enough to upload anywhere, and nothing longer is lost if one fails. */
export const RECORDING_PART_SECONDS = 180;
export const MAX_AUDIO_BYTES = 3_500_000;
