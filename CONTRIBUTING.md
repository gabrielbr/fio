# Contributing to Fio

Thanks for helping. Fio is used for sensitive material (bullying, threats, harassment), so two rules come before everything else.

1. **Never commit a real chat.** No real exports, names, numbers, audio or screenshots, not even in an issue. Write made-up sample lines that copy the format.
2. **Nothing leaves the browser.** No analytics, no uploads, no remote logging. The only allowed network request is fetching model weights.

## Adding an export format

WhatsApp's export layout changes with the phone's language and OS. If a chat doesn't parse:

1. Write two or three invented lines in exactly the layout your phone produces. Include a message with an attachment, a deleted message and a system message.
2. Add a case to `tests/parser.test.ts`.
3. Adjust the regular expressions in `src/parser.ts` until `npm test` passes.

## Translations

Interface strings are in `src/i18n.ts` and report strings are at the top of `src/report.ts`. To add a language, copy the `en` object, translate it and add the language to `LangSwitch` in `src/App.tsx`.

## Pull requests

- Keep them focused, one change per PR.
- Run `npm test` and `npm run build` before opening.
- For UI changes, add a screenshot using invented data.
