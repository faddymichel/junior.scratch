# Junior

Junior is a small helper that edits your code for you.

You write **what you want** right inside your files, between two markers.
Junior sends those files to a language model, puts the answer back exactly where the markers were, and commits the result with git.

**You stay in charge:** you choose the files, you choose the spots, you read the commit.

---

## The idea in one picture

Before:

```js
const items = [ 1, 2, 3 ];

={ sum the items here }=

console .log ( total );
```

After running Junior:

```js
const items = [ 1, 2, 3 ];

const total = items .reduce ( ( a, b ) => a + b, 0 );

console .log ( total );
```

Everything outside the markers is untouched. Not reformatted, not "improved", not moved.

---

## How it works, step by step

1. You write a block inside a file: `={ your instruction }=`
2. You run Junior and name that file.
3. Junior reads the **whole** file, so the model sees the full picture.
4. Junior numbers every block it finds (`={#0 ... }=`, `={#1 ... }=`, ...).
5. The model answers with JSON: one text per block, plus a commit message.
6. Junior pastes each answer over its block and leaves the rest of the file alone.
7. Junior stages the files it wrote and makes one git commit.

---

## What you need

* **Node.js 18 or newer**
* A **git repository** (Junior refuses to run outside one)
* An **API key** for the provider you want to use
* The provider packages installed:

```sh
npm install @anthropic-ai/sdk @google/genai openai
```

---

## Setup

Set the key for the provider you plan to use:

```sh
# Claude (the default)
export ANTHROPIC_API_KEY="sk-ant-..."

# Gemini
export GEMINI_API_KEY="..."

# OpenAI
export OPENAI_API_KEY="sk-..."
```

That is the whole setup. There is no config file.

---

## Your first edit

1. Open a file that git already tracks.
2. Add a block where you want new code:

```js
={ write a function that greets a name }=
```

3. Save the file.
4. Run Junior on it:

```sh
node junior.js src/app.js
```

5. Read the commit:

```sh
git show
```

Don't like it? Undo the last commit and keep your files as they are now:

```sh
git reset --soft HEAD~1
```

---

## Running Junior

One file:

```sh
node junior.js src/app.js
```

Several files at once:

```sh
node junior.js src/app.js src/utils.js README.md
```

Try it without touching anything:

```sh
node junior.js src/app.js --dry-run
```

Good to know:

* The order of the files does not matter.
* The same file named twice is only used once.
* Paths are read relative to the **repository root**, not to your current folder.
* Junior never guesses files. If you did not name it, it is not sent and not edited.

---

## Dry run

`--dry-run` does everything except writing and committing.

It prints:

* the commit message the model wrote,
* one line per file, with the block numbers that would change,
* a small `- old` / `+ new` diff when the model replaced a whole file.

Use it when you are unsure, when the file is important, or when you just want to see what the model understood.

---

## Writing good blocks

A block is simply:

```
={ your instruction in plain words }=
```

Tips that make a big difference:

* **Write intent, not code.** "sort the users by last login" beats half-written code.
* **One job per block.** Two unrelated wishes in one block give messy results.
* **Several small blocks are fine.** Junior numbers them for you.
* **Blocks can span many lines.** Put a list of requirements inside if you need to.
* **Do not write the number yourself.** Junior adds `#0`, `#1`, `#2` before sending.
* **A block can replace existing code.** Wrap the old code's place with the markers and say what the new version should do.

What happens to the markers:

* The model's text replaces the **whole block, markers included**, so the markers disappear.
* If the model skips a block, that block stays in your file **exactly as it was**, markers and all. Run Junior again if you still want it done.

---

## Whole-file answers

Most answers are block by block. Sometimes that is not enough, for example:

* renaming something across the file,
* deleting code around a block,
* adding an `import` the new code needs.

In those cases the model may return the **entire new file** instead. Junior accepts it, and in a dry run it shows you a diff so you can see what moved.

---

## Choosing the provider

Pick one with the `JUNIOR_PROVIDER` variable:

* `claude` — the default, uses `claude-opus-5`, needs `ANTHROPIC_API_KEY`
* `gemini` — uses `gemini-flash-latest`, needs a Google API key in your environment
* `openAI` — uses `gpt-5.2`, needs `OPENAI_API_KEY`

Examples:

```sh
JUNIOR_PROVIDER=gemini node junior.js src/app.js
JUNIOR_PROVIDER=openAI node junior.js src/app.js
```

Any other value stops Junior with a clear message.

---

## Settings

All settings are environment variables:

* `JUNIOR_PROVIDER` — `claude` (default), `gemini` or `openAI`
* `JUNIOR_MAX_TOKENS` — how long an answer is allowed to be, default `32000`
* `ANTHROPIC_API_KEY` — key for Claude
* `OPENAI_API_KEY` — key for OpenAI
* Google key for Gemini, read by the Google SDK from your environment

---

## Safety rules Junior always follows

* It only works inside a **git repository**.
* It only touches files **git already tracks**. A brand new file must be `git add`-ed first.
* It refuses any path that points **outside the repository**.
* It refuses files you did not name.
* It refuses block numbers that do not exist.
* It stages **only** the files it actually wrote.
* It makes one commit. It never pushes, never rebases, never deletes.

---

## The commit message

Junior asks the model to fill a small template:

* a short title,
* one line per file saying what changed there.

The message is used as-is with `git commit -m`. If you want to reword it:

```sh
git commit --amend
```

---

## Messages you may see

* **"give me files to work on!"** — you ran Junior without naming any file.
* **"this is not a git repository, I give up!"** — run it inside a repository.
* **"X is not in the repository, I give up!"** — git does not track that file yet.
* **"I cannot read X!"** — wrong path, or no permission.
* **"I refuse to touch X, it is outside the repository!"** — the path escapes the project.
* **"my answer was cut short, give me fewer files!"** — the answer hit the token limit. Send fewer files, or raise `JUNIOR_MAX_TOKENS`.
* **"my mind is not working well!"** — the provider failed, or the answer was not usable JSON. The details follow the message.
* **"X has no block N, I give up!"** — the model named a block that does not exist. Nothing was written.
* **"I never read X, I give up!"** — the model invented a file. Nothing was written.
* **"I had nothing to edit!"** — the answer contained no edits at all.
* **"I do not know the provider X!"** — check `JUNIOR_PROVIDER`.

When Junior gives up, it gives up **before writing anything**. Your files are safe.

---

## Habits that work well

* Commit your own work **before** running Junior, so the diff is easy to read.
* Start with `--dry-run` on files you care about.
* Send **few files per run**. Long answers get cut short.
* Keep blocks short and specific.
* Read the diff before moving on. Junior is a junior, not an oracle.
* Markers inside documentation examples count as real blocks, so be careful when you let Junior edit a file that *talks about* markers.

---

## Using Junior from code

Junior is a class with one entry point:

```js
import Junior from './index.js';

await new Junior () .main ( 'src/app.js', 'src/utils.js' );
await new Junior () .main ( 'src/app.js', '--dry-run' );
```

Errors are thrown as plain strings, already written for humans.

---

## What is in this project

* `index.js` — the whole tool: marker handling, git work, provider calls.
* `instructions.md` — the prompt sent to the model, telling it how to answer. Edit it to change Junior's behaviour.
* `README.md` — this file.
