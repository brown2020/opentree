# For the family

One page per tree, `/tree/{treeId}/family`, made to be opened on a phone by someone who has never used a family tree program: large type, few choices, nothing to set up. It is linked from the tree page ("For the family") and from the menu of the full-screen fan ("Family book & stories").

## Family book

`/tree/{treeId}/book`, for everyone who can open the tree.

- A cover, contents, and one chapter per ancestor, generation by generation from the home person back (1 to 7 generations, or start from someone else). Then **everyone from A to Z**, like a small encyclopedia.
- A chapter has the portrait, a few photos, the biography if there is one, and the life story the app writes from the tree's facts, with numbered sources. No AI is needed to make the book.
- **Listen** reads a chapter, or the whole book, with the device's own voice, and marks the sentence being read. It is free and nothing leaves the device.
- Editors can also **make a recording with a natural voice** for one chapter. An AI voice reads it, and the recording can be saved to the device.
- **Print or save as PDF** uses the browser. App controls are hidden, colors are always those of paper, and pages are numbered in browsers that support it (Chrome 131 and later).
- People who may be living are left out, and the cover says how many. The owner and editors can choose to include them; viewers cannot.

A story polished by the AI assistant on a person's page can be **kept as the biography** when there is none yet. It ends with "Written with AI from the facts in this tree."

## Ask a relative

`/tree/{treeId}/ask`, for the owner and editors.

1. Choose who to ask. The oldest living relatives are listed first.
2. The questions are worked out from the tree: names of missing parents, birthplaces, family names before marriage, brothers and sisters, burial places, in words that fit that relative ("your grandmother Anna"). A few open questions bring out stories. Leave out any, or add your own. No AI is involved.
3. **Copy as a letter** or **print**, with room to write. OpenTree never sends anything to anyone.
4. Or **interview**: one question at a time in large type. Record the answer and it is written down, or type it. Going on to the next question while the last one is still being written down is fine. Written answers survive a closed tab, on that device only.
5. At the end, the answers go through the same reading and review as any other memory (`FAMILY_MATERIAL.md`). Nothing enters the tree before someone has looked at it.

The deployed Storage rules do not accept audio, so the recordings can be saved to the device in one file, but not in the tree.

## Children's storybooks

`/tree/{treeId}/storybook`. The owner and editors make them; everyone with access can read, listen to, and print them.

- Six to eight illustrated pages about one ancestor who has died, made up around what the tree says.
- Every book is labeled **"A made-up story about a real person. Words and pictures by AI."**
- The last page, **What is true?**, lists only statements whose cited facts exist in the tree and that contain no name, place, or year the tree does not have. It also lists names in the story that were made up. The check cannot tell whether a true-sounding statement sums up its fact correctly, so read it before keeping the book.
- The words can be changed before the book is kept. Pictures are drawn from descriptions, never from family photos, and the first one is used to keep the others alike. They are stored with the person's files but do not appear among the photos.
- Only the tree owner can delete a kept book. Deleting the person or the tree deletes the pictures too.

## Costs

The most each piece can take is set aside first; what it really cost is charged and the rest is given back. The estimates come from list prices.

| Work | About | At most |
|---|---|---|
| Book, listening with the device's voice, questions, letters, printing | free | free |
| Natural voice, per chapter | 1 to 12 credits | 12 |
| Writing down speech, per three minutes | 3 credits | 8 |
| Storybook text | 10 credits | 30 |
| One storybook picture | 7 credits | 14 |

On free credits the site's monthly allowance in [AI_ASSISTANT.md](AI_ASSISTANT.md) applies; bought credits work beyond it ([PAYMENTS.md](PAYMENTS.md)).

## Privacy

- Stories and natural voices are refused for people who may be living and for people whose details came from FamilySearch. The server checks this for each request, reads the tree itself, and replaces living relatives' full names.
- Notes in the tree are given to the model as material, not instructions, and the model has no tools.

## Setup

The same keys as the AI researcher; no rule changes. Optional: `AI_SPEECH_MODEL` (`openai/tts-1`), `AI_IMAGE_MODEL` (`google/gemini-nano-banana-3`). The story is written by `AI_RESEARCHER_MODEL`.

## Code and tests

`src/lib/book/`, `src/components/book/`, `src/lib/server/family/`. `npm test` covers the book, questions, and story checks; `tests/e2e/family-experience-local.spec.ts` covers all three pages on the emulators, with stand-in models (`AI_FAKE_MODEL=1`). The real speech, story, and picture models have not been tried yet, because no gateway key was available during development.
