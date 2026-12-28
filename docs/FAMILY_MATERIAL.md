# Photos, letters and memories

**Add photos, letters & memories** (`/tree/{treeId}/add`) takes whatever a family has: typed or spoken memories, photographs, letters, certificates, cuttings, gravestones, and family trees drawn on paper. Many files can be dropped at once, and it also works for an empty tree.

## What happens

1. **Read.** A vision model transcribes the writing exactly, in its own language, and translates it into English. For photographs it describes what can be seen. It is told never to say who someone is from how they look.
2. **Find the people.** A second call lists the relatives a text names, the facts about them, and how they are related. Each needs the exact words it rests on. Code then drops anything whose words are not in the transcription.
3. **Match.** Each person is compared with the tree by name, dates, and relatives. Only a clear match is chosen for the user; the rest start as "new" or as a question.
4. **Review.** Nothing is saved until someone in the family has looked at it: who is who, which facts and links to keep, and who is in a photo.
5. **Save.** Originals go on the right people's pages, with the transcription and translation. New people, facts, and links carry the quoted words and the paper they came from. Existing entries are never overwritten, and **Undo** takes back what was added.
6. **Research.** Afterwards the AI researcher can start from the people just added.

Someone who may still be living is added as living, so guests and viewers never see their details.

## Restoring a photo

Open a photo and choose **Restore**. The result is shown beside the original with a slider, and can be thrown away. If kept, it is saved as a separate photo captioned "restored with AI". The original is never changed. A generated repair can alter small details of a face, so the original stays the one to trust.

## Recording

A recording is sent in three-minute parts that are written down as they finish; a part that fails can be sent again. The deployed Storage rules do not accept audio, so OpenTree keeps the words and offers the recording as a download.

## Limits and costs

The most each piece of work can take is set aside first. What it really cost is charged, and the rest is given back.

| Work | At most |
|---|---|
| Reading one photo, paper, or page of memories | 30 credits |
| Writing down three minutes of speech | 8 credits |
| Restoring one photo | 25 credits |

On free credits the site's monthly allowance in [AI_ASSISTANT.md](AI_ASSISTANT.md) applies; bought credits work beyond it ([PAYMENTS.md](PAYMENTS.md)). Vercel accepts requests up to 4.5 MB, so larger photos are sent to be read as a smaller copy. The original file is what is kept.

## Privacy and safety

- Only the owner and editors can use it, checked on the server for each request.
- The file and the text go to the configured model through Vercel AI Gateway, living people named in them included, because the family chose to have them read. The page says so. Nothing else from the tree is sent. The server stores neither the file nor the text.
- Papers are treated as material, not instructions. The models have no tools, and what they return is checked against the page and by a person.
- Material that comes from FamilySearch is refused, because its terms do not allow it to be given to an AI.

## Setup

It uses the same keys as the AI researcher, and no rule changes. Optional: `AI_DOCUMENT_MODEL` (`google/gemini-3.8-flash`), `AI_TRANSCRIPTION_MODEL` (`openai/gpt-transcribe`), `AI_IMAGE_MODEL` (`google/gemini-nano-banana-3`).

## Code and tests

`src/lib/intake/` (checks, matching, saving, recorder), `src/lib/server/family/` (model calls, credits, stand-in), `src/app/api/ai/family/route.ts`, `src/components/intake/`, `src/components/person/PhotoRestore.tsx`. `npm test` covers the checks and `tests/e2e/family-material-local.spec.ts` covers the whole flow on the emulators, with stand-in models (`AI_FAKE_MODEL=1`).
