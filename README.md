# Junior

Junior is a tiny command line helper.
You mark the spots you want changed inside your own files.
Junior sends those files to a large language model, puts the answer back exactly where you marked, and commits the result with git.

Nothing else in your files is touched.

## In one minute

1. Install Junior.
2. Set the API key of the provider you want to use.
3. Write a marker inside a file, like `={#0 rename this function to "total" }=`.
4. Run `junior.scratch path/to/file.js`.
5. Junior edits the file, stages it, and makes a commit.

That is the whole idea.

## Why it works this way

* You stay in control: Junior only changes the parts you marked.
* You keep your history clean: every run ends with one commit.
* You can always look first: `--dry-run` shows the result without writing anything.
* You cannot lose work by accident: Junior refuses files that git does not already track.

## Install

Install it in your project:

```sh
npm install @faddymichel/junior
```

Or install it once for your whole machine:

```sh
npm install --global @faddymichel/junior
```

The command you run is called `junior.scratch`.

If you installed it inside a project, run it like this:

```sh
npx junior.scratch index.js
```

## Requirements

* Node.js with support for ES modules (`"type": "module"` style imports).
* A git repository. Junior always works from the repository root. * A git repository. You can run Junior from any directory inside it, and the paths you give are read and written relative to where you run it.
* An API key for one of the supported providers.

## Markers

A marker is how you talk to Junior inside your code.

A marker starts with `={#` and ends with `}=`.
Between them you write, in plain words, what you want.

Example, before:

```js
const items = [ 1, 2, 3 ];

={# sum the items here }=

console .log ( total );
```

After running Junior:

```js
const items = [ 1, 2, 3 ];

const total = items .reduce ( ( a, b ) => a + b, 0 );

console .log ( total );
```

Things to know about markers:

* A marker can sit anywhere: in code, in comments, in Markdown, in plain text.
* A marker can span many lines.
* You can put several markers in one file.
* You can put markers in several files in the same run.
* Junior numbers the markers for you, in the order they appear in the file. You do not have to number them yourself.
* The whole marker, from `={#` to `}=`, is replaced by the answer. The marker disappears.
* A marker the model chooses not to answer stays exactly as it is.

## Running Junior

Give Junior the files you want it to look at:

```sh
junior.scratch index.js README.md src/server.js
```

What happens, step by step:

1. Junior finds the root of your git repository.
2. It checks that every file you named is tracked by git. If one is not, it stops and changes nothing.
3. It reads the full content of every file, so the model sees the whole picture, not only the marked parts.
4. It numbers the markers and sends everything to the model.
5. It reads the answer, puts each piece back where its marker was, and writes the files.
6. It stages only the files it wrote, then commits them with the message the model wrote.

Notes:

* Files you name but that have no markers are still sent. They are useful context.
* If you name the same file twice, Junior only counts it once.
* If the model returns a file you never gave it, Junior stops and changes nothing.
* If the model names a marker number that does not exist, Junior stops and changes nothing.

## Dry run

Want to look before anything is written? Add `--dry-run`:

```sh
junior.scratch --dry-run index.js
```

With `--dry-run`, Junior:

* prints the commit message it would have used,
* prints which file got which marker numbers filled,
* prints the changed lines when the model rewrote a whole file,
* writes nothing, stages nothing, commits nothing.

The flag can go anywhere in the command, before or after the file names.

## Whole file answers

Most of the time the model answers marker by marker.

Sometimes a marker asks for something that cannot fit in one spot, for example:

* renaming something across the entire file,
* adding an import at the top that the new code needs,
* removing code that sits around the marker.

In that case the model may return the whole new content of the file instead.
Junior accepts that and writes the file as given.

This is why `--dry-run` prints a before and after view for whole file answers: those answers can touch anything.

## Commits

Junior asks the model for a commit message in this shape:

* a short title line,
* then one bullet per file, saying what changed in it.

Junior then stages exactly the files it wrote and runs `git commit` with that message.

If there was nothing to edit, Junior says so and makes no commit.

## Providers

Junior can talk to three providers. Pick one with the `JUNIOR_PROVIDER` environment variable.

* `claude` — the default. Uses Anthropic. Needs `ANTHROPIC_API_KEY`.
* `gemini` — uses Google. Needs a Google API key in your environment, as expected by the Google GenAI client.
* `openAI` — uses OpenAI. Needs `OPENAI_API_KEY`.

Examples:

```sh
export ANTHROPIC_API_KEY=your-key
junior.scratch index.js
```

```sh
export JUNIOR_PROVIDER=openAI
export OPENAI_API_KEY=your-key
junior.scratch index.js
```

```sh
export JUNIOR_PROVIDER=gemini
junior.scratch index.js
```

If you set a provider name Junior does not know, it stops and tells you.

## Environment variables

* `JUNIOR_PROVIDER` — which provider to use: `claude`, `gemini`, or `openAI`. Default: `claude`.
* `JUNIOR_MAX_TOKENS` — how long an answer Junior accepts. Default: `32000`.
* `ANTHROPIC_API_KEY` — your key, when the provider is `claude`.
* `OPENAI_API_KEY` — your key, when the provider is `openAI`.
* Google API key — read from the environment by the Google client, when the provider is `gemini`.

## Safety rules

Junior is deliberately strict. It will stop and change nothing when:

* you are not inside a git repository,
* a file you named is not tracked by git,
* a path points outside the repository,
* a file cannot be read,
* the answer is not valid JSON,
* the answer was cut short because it hit the token limit,
* the answer mentions a file Junior never read,
* the answer mentions a marker number that does not exist.

When Junior stops, it exits with an error and prints a message starting with `Junior:`.

## Messages you may see

* `Junior: give me files to work on!` — you ran it with no file names.
* `Junior: "x" is not in the repository, I give up!` — git does not track that file, or it sits outside the repository.
* `Junior: I cannot read "x"!` — the file could not be opened.
* `Junior: my answer was cut short, give me fewer files!` — the answer hit the token limit. Send fewer files, or raise `JUNIOR_MAX_TOKENS`.
* `Junior: my mind is not working well!` — the provider failed, or the answer could not be understood. The real reason follows.
* `Junior: "x" has no block N, I give up!` — the answer named a marker that is not in that file.
* `Junior: I never read "x", I give up!` — the answer invented a file.
* `Junior: I had nothing to edit!` — the answer contained no edits, so nothing was written or committed.
* `Junior: I refuse to touch "x", it is outside the repository!` — the path escapes the repository root.
* `Junior: I do not know the provider "x"!` — check `JUNIOR_PROVIDER`.

## Tips

* Send fewer files per run. Shorter answers are faster, cheaper, and less likely to be cut short.
* Still send the files the change depends on, even without markers. Context helps.
* Write markers the way you would write a note to a teammate: short, direct, one job each.
* Commit or stash your own work before a run, so the commit Junior makes stays clean.
* Use `--dry-run` the first few times, until you trust the result.

## Use it from code

Junior is also a class you can import:

```js
import Junior from '@faddymichel/junior';

await new Junior () .main ( 'index.js', '--dry-run' );
```

`main` takes the same arguments as the command line, one per item.
It throws a message string when something goes wrong, so wrap it in `try` / `catch`.

## License

Unlicense.
