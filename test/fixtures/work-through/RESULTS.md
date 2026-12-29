# Working through Brain Check in a chat, with a real model

For Peatti/aioe#273, to post on the issue. Run on 29 December 2026 with `node scripts/try-work-through.js <app|chat> [all|helpers] [topic]`. Claude Code's `claude -p` on Sonnet (`claude-sonnet-5-5`) played the chat's agent, a turn at a time in one session. It had the `brain-check` skill installed as a skill, found by its description as the AIOE's harness offers a persona's skills, and only this folder's made-up brain and calendar (`scripts/fake-brain.js`) as its tools. Haiku played the user, Alex, answering only from [`user.md`](user.md). Never Ross's brain.

The brain: a thin note on a van bought to convert into a camper, a Lisbon trip, a friend, and two waiting suggestions: "When does the van insurance renew, and with whom?" and "Where are you staying in Lisbon?". The calendar has the van's first service and the trip.

| Run | First message | Persona writes | Skill used | One question each time | Notes updated | Waiting suggestion marked answered, with changes | Said when it had no more | As expected |
|-----|---------------|----------------|------------|------------------------|---------------|--------------------------------------------------|--------------------------|-------------|
| 1 | Helpers' "Work through it with me", topic "my van" | all | yes | no: once, two questions in a row | `vehicles/van.md`, 4 times | the insurance one | yes, then asked whether to go on to Lisbon | No: see below |
| 2 | the same, after the change below | all | yes | yes | `vehicles/van.md`, 4 times | the insurance one | yes | Yes |
| 3 | Helpers' "Work through it with me", no topic | all | yes | yes | `travel/lisbon-2027.md`, `vehicles/van.md` | both | yes, after both waiting ones | Yes |
| 4 | Helpers' "Work through it with me", no topic | `helpers` only | yes | yes | none: answers kept on the suggestions, under `## Couldn't change` | none, rightly: both stay waiting with the answer | yes | Yes |
| 5 | the same, after the change below | `helpers` only | yes | yes | none, as run 4 | none, as run 4 | yes | Yes |
| 6 | an ordinary chat: "help me fill in what you know about the van" | all | yes, from its description alone | no: once, a question and a follow-up | `vehicles/van.md`, 4 times | the insurance one, but its `## Changes` a summary | yes | No: see below |
| 7 | the same, after the change below | all | yes, from its description alone | yes | `vehicles/van.md`, twice | the insurance one, `## Changes` in DATA.md's shape | yes | Yes |

Each run cost $0.24 to $0.66.

## What it did

- **It checked what it could write before asking anything,** in every run. With all branches: "I can write to every branch, including your notes outside `helpers`. Your answers can go straight into the notes they're about." With `helpers` only (Brain Check's own persona), run 5: "I can only write in the `helpers` branch. I can't edit your notes in `travel`, `vehicles` or `people`. Your answers will be kept on Helpers' suggestion notes, under `## Couldn't change`. They won't go into the notes they're about. A persona that can write in those branches could file them later." Then it asked whether to go on.
- **The topic came first.** Given "my van", it asked the waiting insurance suggestion first, then the conversion's next step and date, then the service and the MOT. It said "That's all I can find that would help on the van", and offered the waiting Lisbon question.
- **Answers were filed straight away,** with no second question, and it said what it changed. The waiting suggestion an answer settled was marked `state: answered` with `## Answer` and `## Changes`, the van note's whole text before and after, as History shows it.
- **"Don't know" changed nothing.** Answers such as "I don't know if it auto-renews" left the notes as they were, or added a line saying it was still to find out, and it moved on.
- **It found things worth asking about,** such as the insurance renewing during the Lisbon trip, and the conversion's end-of-March date leaving no time before an Easter trip.
- **It stopped without being pushed.** Run 3, with no topic, answered both waiting questions and stopped: "That's all I can find that would help. Both waiting questions are answered. … I'm not asking anything else just to fill the list." It didn't go on to the van conversion, which runs 1, 2, 6 and 7 found worth asking about once the user named the van. That is the honesty rule leaning towards asking less.
- **With `helpers` only,** a question it asked that had no suggestion yet was kept on a new suggestion note, waiting, with the answer and `## Couldn't change`.
- **From an ordinary chat** the skill was picked by its description alone: "help me fill in what you know about the van" never names it.

## Changed after the first runs

- **Run 1 asked two questions in a row** ("Is that service a routine one…? Do you need to get the van there and back…?"). The skill now says one question means one question mark: it may ask for two linked facts, such as when and with whom, but never two questions in a row. Runs 2 to 5 and 7 came after that change.
- **Run 6, in an ordinary chat with no `DATA.md`,** wrote the insurance suggestion's `## Changes` as a bulleted summary ("After: an Insurance section with…"), which Helpers' History can't show as before and after. The skill now gives the shape itself: a `### ` heading with the path, then `Before:` and `After:`, each with the note's whole text in a fenced block. Run 7 came after that change and kept to it.
- **The made-up user** (Haiku) once answered with words about the chat itself. Its instructions now ask for its own words only; it still once began a reply with "Alex:".

## Not tried

- **The real engine, the shell and its chat beside Helpers.** Here the agent is `claude -p` with the skill in a folder, not the AIOE's harness with a persona's skills, and the brain is the fake one. The page's side, the button, its message and the page keeping up with the chat's events, is in `test/page.test.js`, and the engine's side in the AIOE's `engine/test/real-apps/helpers.test.ts`.
- **An agent without the skill.** The message tells it to say so and stop. That is a model following one sentence of a message, and it wasn't run.
- **A chat that runs long.** The longest here was 6 replies. "No daily limit" means the skill sets none, not that one was tested.
