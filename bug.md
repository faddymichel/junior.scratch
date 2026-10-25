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
