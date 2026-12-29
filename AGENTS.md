# Helpers

Agent instructions for this repo. The app follows the AIOE's apps spec, in a local AIOE checkout at `../AIOE` (or `AIOE_HOME`). Read that repo's `GLOSSARY.md` for the words.

## Issues

Its tickets live in the AIOE's repository, `Peatti/aioe`, not here: the parent is #157. Read the parent's decisions and rules before a ticket.

## Checks

- `npm run check` runs every test. It is what Stoneworks runs at a merge, after `npm ci`.
- Keep `package-lock.json` committed and in step with `package.json`: `npm ci` fails without it, and then so does every merge. After changing dependencies, run `npm install`.
- Use only made-up notes in tests, fixtures, examples and screenshots. Never read or copy a real brain or calendar.
