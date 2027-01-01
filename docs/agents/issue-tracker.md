# Issue tracker: Local Markdown

Issues and specs for this repo live as markdown files in `.scratch/`.

## Conventions

- One feature per directory. Existing legacy directories keep their original names; new feature directories use `.scratch/NNNN-<feature-slug>/`, where `NNNN` is the next monotonically increasing spec number. A larger number means a newer spec. The current sequence starts at `0019-pi-1-native-migration`; the next new spec is `0020`. Do not renumber existing entries, reuse numbers, or rename legacy directories.
- The spec is `<spec-directory>/spec.md`
- Implementation issues are one file per ticket at `<spec-directory>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Issue state is recorded as a `Status:` line near the top of each issue file
- Comments and conversation history append to the bottom of the file under a `## Comments` heading

## When a skill says "publish to the issue tracker"

Create a new file under the spec directory (creating the directory if needed). For new specs, use `.scratch/NNNN-<feature-slug>/`, where `NNNN` is one greater than the largest existing numbered spec directory. Do not create a separate index file.

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map's Decisions-so-far in `map.md`.
