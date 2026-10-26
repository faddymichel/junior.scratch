# Bug

I got this bug:

```sh
$ junior *.js REVIEW.md
Junior: my answer was cut short, give me fewer files!
```

# how to fix

as a user I want to use junior without this kind of limitations

## why it happens

One run is one request, and the request asks the model to hand back the **whole content of every file**.
The answer is therefore always at least as long as everything we sent, plus the JSON escaping around it.
`#maxTokens` defaults to 32000, so as soon as the files add up to more than that the model stops mid-answer and every provider branch throws `#cutShort`.
Nothing was wrong with the request, the answer simply did not fit.

So the ceiling is on what comes **back**, not on what we send.
That gives two directions: make the answer smaller, or stop forcing the whole job into a single answer.

## 1. only ask for the blocks, not the files

This is the real fix.
The instructions already mark the parts to edit with `={ ... }=`, so Junior can do the splicing itself:

* keep sending the full files as context, the input side has plenty of room,
* split each file on the markers and number the blocks,
* ask for `{ "edits": { "index.js": { "0": "...", "1": "..." } }, "commit": "..." }`,
* paste each replacement back into the file locally and write the result.

The answer then grows with the size of the edits, not with the size of the repository.
A ten file review that only touches three blocks becomes a tiny answer.
It also removes the risk of the model quietly reformatting untouched code on its way back.

## 2. one request per file

Files are independent, nothing in `main` needs them answered together except the commit message.
Send one request per file (`Promise.all`, so it is also faster), merge the returned files, then ask for the commit message in a last short request, or build it from the per file summaries.
Each answer only ever carries a single file, so the limit stops depending on how many files I pass.

## 3. continue instead of giving up

When the answer still hits `max_tokens`, do not throw straight away:

* keep the partial text,
* ask again with it as an assistant prefill (Anthropic) or as a previous turn plus "continue exactly where you stopped" (Gemini, OpenAI),
* concatenate and parse once `#close` finds the matching brace.

Two or three rounds, then give up with the current message.
This is the safety net, not the plan, retries cost money and can drift.

## 4. stop hardcoding 32000

32000 is below what the models actually allow to write.
Make the default per provider and only fall back to an env value when it is set, so the common case gets the full output window for free.

## 5. tell me before spending

In `--dry-run`, estimate the payload (characters divided by four is close enough) and print how it compares to the output limit.
Then a run that cannot fit is visible before the request, not after it.

## what I would do first

1 and 4 together remove the limitation for every realistic run, 2 makes it scale with any number of files, 3 stays as the last resort, 5 is a one line courtesy.

## 2 is wrong, the files are not independent

Only `main` treats them as separate entries in a list, the work does not.
An edit in `index.js` is only correct if it agrees with what `instructions.md` promises, what `package.json` exports and what a review file says about the code it reviews.
If each request sees one file, the model answers every cross file question by guessing, and it guesses confidently.
More requests for worse edits is a bad trade, so 2 is out, and with it the idea of a commit message stitched from summaries of things nobody read together.

The run stays **one request holding every file**.
Only the answer shrinks.

* **flexibility** comes from 1: the whole project stays in the input, blocks can sit in any file and in any number, and the size of the answer follows the size of the edits instead of the size of the repository. Passing one more file for context costs input, never output.
* **reliability** comes from splicing locally: untouched code is never rewritten, a missing block means we keep what was already there, an unknown block index is an error we can name, and nothing but the marked ranges can ever change on disk. 3 stays behind it as the net, and 4 makes hitting that net rare.

So: 1 and 4 now, 3 behind them, 5 whenever, 2 never.

## 1 has a hole: a block can ask for edits outside itself

The marker says *where I am writing*, not *where the edit lands*.
I regularly write inside a block things like "rename this everywhere", "the helper above is dead now, drop it", "add the import this needs" or "and update the signature in `instructions.md` to match".
The instruction lives in the block, the edit does not.
If the answer can only carry the marked ranges, those edits cannot be expressed at all: the model either silently drops them, or stuffs them into the block where they do not belong and the file stops making sense.

So block only is too narrow. The answer has to be able to reach the rest of the file, and the rest of the project.

### blocks by default, whole file when the edit escapes

Let the model answer per file in one of two shapes, and let it choose:

```json
{
  "edits": {
    "index.js": { "0": "…", "3": "…" },
    "instructions.md": "…the whole file…"
  },
  "commit": "…"
}
```

* an **object** means splicing: keys are block indices, a missing key keeps what was already there, an unknown key is an error we can name,
* a **string** means the whole file, used only when an instruction asks for something the marked ranges cannot hold.

The rule for the model is one sentence: *return blocks, unless the edit has to happen outside a block, then return that whole file*.
Files nobody edits are simply absent from `edits`, which is already how the splicing path behaves.

### why this keeps the fix

The cost is paid per file that actually escapes its blocks, not per file in the run.
A ten file run where one instruction says "rename this everywhere" sends back nine small block lists and one full file, instead of ten full files.
The common case stays tiny, the hard case stays possible, and nothing ever becomes impossible to ask for, which was the whole point of "without this kind of limitations".

The safety the splicing gave us is kept where it still applies, and replaced where it does not:

* for spliced files, untouched bytes are untouched, same as before,
* for whole file answers, diff against what we read before writing, and in `--dry-run` print that diff instead of only the file name, so a model that "helpfully" reformats the rest of the file is visible and not a surprise in the commit.

So: 1 with a whole file escape hatch, 4 now, 3 behind them, 5 whenever, 2 never.

## streaming changes when the bytes arrive, not how many there are

Streaming and `max_tokens` answer two different questions, and only one of them is ours.

* **It is still one completion.** Streaming does not split the work, it splits the delivery. The model generates exactly the same sequence of tokens it would have generated without a stream, we just receive it in chunks instead of in one response body. Same request, same answer, same length.
* **The stop reason is the limit.** Every provider ends the stream by telling us why it ended: `max_tokens` on Anthropic, `length` on OpenAI, `MAX_TOKENS` on Gemini. That flag is precisely what each branch reads before throwing `#cutShort`. The stream finished cleanly, the answer did not.
* **The output window is not the context window.** We can push hundreds of thousands of tokens of files *in*, while a model is only allowed to write a few thousand to a few tens of thousands *out*. That ceiling belongs to the model, not to the transport, so no amount of streaming moves it. `#maxTokens` 32000 just sits below it, which is 4.
* **JSON makes it fatal.** A truncated paragraph is still half useful. A truncated JSON object does not parse at all, so the run is lost even though almost all of the answer already reached us.

What streaming does buy us is that last point in reverse: when the cut happens we are already holding every byte that arrived.
That is what makes 3 cheap — instead of dropping the partial text we keep it, ask for the continuation, concatenate and parse once `#close` finds the matching brace.
Streaming is what makes the net possible, it is not the net.

So the ceiling stays where it was, on the answer, and the only way under it is to make the answer smaller. That is 1.

## the actual maximums, per model

The number we care about is the **output** window, the second column, not the context window:

| provider | model | max output tokens | context window |
| --- | --- | --- | --- |
| Anthropic | Claude Sonnet 4 | 64000 | 200000 |
| Anthropic | Claude 3.7 Sonnet | 64000 (128000 behind a beta header) | 200000 |
| Anthropic | Claude Opus 4 | 32000 | 200000 |
| Anthropic | Claude 3.5 Sonnet / 3.5 Haiku | 8192 | 200000 |
| Anthropic | Claude 3 Haiku | 4096 | 200000 |
| OpenAI | o3 / o4-mini | 100000 | 200000 |
| OpenAI | GPT-4.1 (mini, nano too) | 32768 | 1047576 |
| OpenAI | GPT-4o / 4o-mini | 16384 | 128000 |
| Google | Gemini 2.5 Pro / 2.5 Flash | 65536 | 1048576 |
| Google | Gemini 1.5 Pro / 1.5 Flash | 8192 | 1048576 (2097152 on 1.5 Pro) |

Three things fall out of that table, and they are exactly 4:

* **32000 is wrong in both directions.** It leaves half the window unused on Sonnet 4, two thirds on o3, and it is four times *over* the limit on Claude 3.5 Sonnet or Gemini 1.5, where the provider rejects the request outright instead of truncating. A single hardcoded number cannot be right for a list that spans 4096 to 100000, so the default has to come from the model id, with the env value only overriding it when it is set.
* **The ratio is the real problem.** Context is 200000 to 2000000, output is 4096 to 100000: models are allowed to read ten to a hundred times more than they are allowed to write. Any design that echoes the input back into the output is fighting that ratio and loses as soon as the run gets interesting.
* **Even the best ceiling is small.** 100000 tokens is roughly 400000 characters, and that is the single most generous model on the list; the one we actually run is more likely 64000, so ~256000 characters, JSON escaping included. A handful of source files plus a review file reaches that without trying.

So raising the number buys headroom, not a fix. 4 stops us from throwing away window we already paid for, and 1 is still what removes the limitation.

## done: 1 is in

The answer no longer carries the files, only the edits.

* every file still goes in whole as context, with its blocks numbered on the way out: `={#0 ... }=`,
* the answer is `{ "edits": { "index.js": { "0": "…" }, "instructions.md": "…whole file…" }, "commit": "…" }`,
* an object is spliced back locally, block by block: a missing key keeps the text that was already there, a key that names no block is an error saying which file and which number,
* a string is the escape hatch for edits that have to happen outside a block, and `--dry-run` prints its diff against what we read, so a quiet reformat is visible before the commit,
* a file nobody edited is absent from `edits` and is never written, never staged; a run with no edits says so instead of committing nothing,
* `instructions.md` now describes those two shapes and the one sentence rule: return blocks, unless the edit has to happen outside a block, then return that whole file.

The output now grows with the size of the edits instead of the size of the run, so passing one more file for context costs input only.

Still open: 4 (per model defaults instead of the hardcoded 32000), 3 (continue from a partial answer) behind it, 5 whenever, 2 never.
