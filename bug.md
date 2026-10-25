# Bug

I got this bug:

```sh
$ junior *.js REVIEW.md
Junior: my mind is not working well!
SyntaxError: Unterminated string in JSON at position 15419 (line 1 column 15420)
```

## What it means

The error is thrown by `JSON .parse ( text )` inside `#parse`, so the answer
reached us but it was not a complete JSON object: the parser walked into a
string and never found its closing quote before the text ran out.

Position 15419 is not a bad character in our data, it is simply where the
answer stopped.

## Why it happened

The model is asked to return every file it was given, in full, inside one JSON
string. With `*.js` plus `REVIEW.md` the answer has to repeat the whole of
`index.js`, `server.js` and `REVIEW.md`, escaped, in a single line. That answer
got cut off in the middle of one of those file strings.

Two things make the cut silent:

* We never look at why the model stopped. `claude ()` calls `.finalText ()` and
  ignores `stop_reason`, `gemini ()` ignores `finishReason`, `openAI ()` ignores
  `status` and `incomplete_details`. A truncated answer looks exactly like a
  finished one.
* `#maxTokens` is only sent to Claude. Gemini and OpenAI run on whatever default
  output limit they have, which is easily smaller than what a full echo of the
  files needs.

And one thing makes the message confusing instead of obvious:

* `#parse` cuts the text with `indexOf ( '{' )` and `lastIndexOf ( '}' )`. When
  the answer is truncated there is no closing brace of the object left, so
  `lastIndexOf` lands on some `}` that lives inside the file content (a block
  marker `}=`, or any brace in the JavaScript we sent back). We then slice in
  the middle of a string and hand that fragment to `JSON .parse`, which reports
  an unterminated string rather than "the answer is incomplete".

## How to fix it

* Check the stop reason of each provider and fail with
  `Junior: my answer was cut short, give me fewer files!` when the limit was hit.
* Pass `#maxTokens` to Gemini (`maxOutputTokens`) and OpenAI (`max_output_tokens`)
  too, so all three providers share one budget.
* Stop asking for whole files back. Returning only the replacement text of each
  `={ ... }=` block keeps the answer small and independent of file size.
* In `#parse`, when parsing fails, say the answer is incomplete and print the
  tail of the raw text instead of leaking the raw `SyntaxError`.

As a workaround right now, run `junior` on one file at a time, or raise
`JUNIOR_MAX_TOKENS`.
