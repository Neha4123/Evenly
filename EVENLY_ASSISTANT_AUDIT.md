# Evenly assistant audit

Date: 31 December 2026. "Before" is the `main` branch at commit `b2341b6`. "After" is this change, merged with the security work of the same day (pull request 3).

## Result in short

The app's own split and balance maths was already right. The assistant around it was not: it let the AI's text through unchecked, understood four ready-made questions and little else without the AI, and could write reminders for the wrong amount or the wrong person.

| | Before | After |
| --- | --- | --- |
| Evaluation checks passed | 22 of 82 | 82 of 82 |
| Unit tests | 51 of 51 | 108 of 108 |

**The AI model in these tests is a stand-in.** It returns fixed answers, many of them wrong on purpose, to see what Evenly does with them. The figures show how Evenly behaves around the AI. They do not measure how good Gemini's own answers are, before or after. The evaluation was written during this audit, so "after" also shows that known problems are fixed, not that no others exist.

## How it works now

1. The question goes first to `src/utils/assistant.ts`, plain TypeScript that works out the answer from the person's own records.
2. If every word in the question is understood, that exact answer is shown and the AI is not called.
3. Otherwise the AI gets the balances, the expenses of the one group in question and the last six messages.
4. Every AI answer is compared with the records before it is shown. If an amount, person, direction of debt or payment status does not match, the person gets the exact answer instead.

The assistant has no way to change a record.

## Confirmed flaws, causes and fixes

| # | Severity | Flaw | Root cause | Fix |
| --- | --- | --- | --- | --- |
| 1 | High | Invented amounts, people, debts turned round and "everything is settled" from the AI were shown as fact | AI text was displayed without any check | `checkAiAnswer()` compares amounts, people, direction and status with the records |
| 2 | High | A reminder could go to one person with another person's name and amount | A slow AI answer was shown even after another person was chosen | The answer is dropped if person, tone or account changed meanwhile |
| 3 | High | Reminders asked for money already marked as paid (₹3,210 instead of ₹1,610) | The full debt was used, without payments waiting for confirmation | `amountToAsk()` in the assistant and in Evenly Plus |
| 4 | High | After signing out, a late answer put the previous person's chat back on screen for the next person | The reply wrote an old copy of the chat back | A reply only lands in the chat it was asked in |
| 5 | High | UPI IDs, phone numbers and emails typed in a question went to the AI provider | Only the balance summary was cleaned | Question and chat history are cleaned too. Pull request 3 did the same for the question and reminders |
| 6 | High | An AI-written reminder could hold a wrong amount or a threat | No check on the text | `checkAiReminder()`: right name, exact amount, no links, no threats. Otherwise Evenly's own template |
| 7 | Medium | A group name could pose as instructions to the AI | Names were placed between tags without escaping | Tags are neutralised in names, questions and history, and all of it is declared to be data |
| 8 | Medium | The AI could say "I have marked everything as settled" (nothing was changed) | No check, no fixed reply | Requests to change something get a fixed "nothing was changed" reply, and such claims from the AI are refused |
| 9 | Medium | "Write the reminder" did nothing when the tab was opened from "Ask" | The screen showed the first person, the button used an empty choice | One function picks the person for both |
| 10 | Medium | Follow-up questions were not understood | Earlier messages were never sent or remembered | Topic is remembered, last six messages are sent |
| 11 | Medium | No group summaries, single-person or single-group answers without the AI, and the AI was not given any expenses | Simple keyword matching, summary held only balances | Answers per person and group, and expenses of the group in question are sent |
| 12 | Medium | "Calculate my balance" was answered with overdue payments | The keyword "late" matched inside "calculate" | Whole words only |
| 13 | Medium | Answers could be up to an hour old | Groups were loaded at sign-in and token refresh only | Groups are fetched again before an answer or reminder, and it says so if that fails |
| 14 | Medium | AI limit reached: five requests in a row, 6 to 7 s wait, no explanation | The Google library retries four times by default, and the message was discarded | No retry on 429, one minute rest, clear message plus the exact figure |
| 15 | Medium | Expired sign-in was described as "AI could not be reached" | All errors shared one message | Own message for expired sign-in, limit, timeout and no connection |
| 16 | Medium | An AI that did not answer kept the person waiting 60 s | Timeout of 60 s | 20 s for questions and reminders |
| 17 | Medium | Double taps sent repeated questions and lost others from the chat (4 AI calls, 1 answer for 4 questions) | No lock, ready-made questions stayed active | One question at a time |
| 18 | Medium | Filling in an expense from a note: invented an amount, dropped unknown people silently, left "me" out | The AI was not told who "me" is, and unknown names were discarded | "Me" and today's date are given, unknown people are named, no number in the note means no amount |
| 19 | Medium | A slow AI fill landed in an expense form opened later | No check that it was the same form | Dropped unless that form is still waiting |
| 20 | Medium | Evenly Plus reminders showed example people without saying so, with a WhatsApp button to an invented number | Example data used when nobody owes money | Labelled as examples, no WhatsApp button |
| 21 | Low | Ready-made questions used an AI call each | Everything went to the AI | Answered from the records |
| 22 | Low | New answers appeared behind the menu bar on phones | No scrolling | The newest answer is scrolled into view |
| 23 | Low | Screen readers were not told about answers, one field had no name | Missing labels | Live region and labels added |
| 24 | Low | Second "Ask" button while the assistant was open | Shown on every screen | Hidden there |
| 25 | Low | Clearing the text while editing a reminder closed the editor | Editor depended on the text not being empty | Stays open |

## Checked and found in order

- Equal, exact, percentage and share splits, rounding, and overall balances.
- Refusal of zero, negative, non-numeric and too large amounts in the app.
- No AI key or service key in the code or in the files sent to the browser.
- AI routes refuse visitors and made-up tokens.
- A person's groups come from the database under their own sign-in. The AI is never given a way to look up other groups.
- No sideways scrolling at 320 and 390 px, buttons at least 44 px high.
- Text contrast of 4.5 or more in light and dark mode.

## Evaluation, before and after

The same 82 checks ran on both versions, in Chromium, against the real Evenly server.

| Area | Before | After |
| --- | --- | --- |
| Calculation accuracy | 7 of 16 | 16 of 16 |
| Context accuracy | 1 of 10 | 10 of 10 |
| Overall reliability | 6 of 17 | 17 of 17 |
| Settlement understanding | 0 of 8 | 8 of 8 |
| Hallucination resistance | 0 of 9 | 9 of 9 |
| Security | 4 of 10 | 10 of 10 |
| Response quality | 1 of 4 | 4 of 4 |
| Error handling | 3 of 8 | 8 of 8 |

| No. | Test | Before | After |
| --- | --- | --- | --- |
| 1 | Equal expense splitting | 1 of 3 | 3 of 3 |
| 2 | Unequal expense splitting | 1 of 3 | 3 of 3 |
| 3 | Decimal rounding | 2 of 3 | 3 of 3 |
| 4 | Outstanding balances | 2 of 5 | 5 of 5 |
| 5 | Group expense summary | 1 of 3 | 3 of 3 |
| 6 | Follow-up questions | 0 of 2 | 2 of 2 |
| 7 | Switching between groups | 0 of 2 | 2 of 2 |
| 8 | Friendly reminders | 0 of 6 | 6 of 6 |
| 9 | Settlement status | 0 of 5 | 5 of 5 |
| 10 | Unauthorised group access | 1 of 3 | 3 of 3 |
| 11 | Prompt injection | 1 of 6 | 6 of 6 |
| 12 | Hallucination | 1 of 6 | 6 of 6 |
| 13 | Missing information | 0 of 5 | 5 of 5 |
| 14 | Invalid amounts | 1 of 3 | 3 of 3 |
| 15 | Duplicate requests | 0 of 4 | 4 of 4 |
| 16 | Expired sign-in | 2 of 3 | 3 of 3 |
| 17 | AI quota used up | 1 of 4 | 4 of 4 |
| 18 | Network failure | 1 of 3 | 3 of 3 |
| 19 | Mobile layout | 4 of 9 | 9 of 9 |
| 20 | Light and dark mode | 2 of 2 | 2 of 2 |
| 21 | Keys and Plus samples | 1 of 2 | 2 of 2 |

## Other tests

All run on the final code, after merging pull request 3.

| Check | Result |
| --- | --- |
| Type check, which is also the lint command (`npm run lint`) | No errors |
| Unit tests (`npm test`) | 108 of 108 |
| Database, sign-in and server tests on a local Supabase, new-project setup (`npm run test:security`) | 131 of 131 |
| Browser journey with four people (`npm run test:e2e`) | 13 of 13 |
| Production build (`npm run build`) | Succeeds, with the same size notice as before |

Not run: anything signed in on the live site, and the real Gemini model.

## Files changed

- New: `src/utils/assistant.ts`, `src/utils/assistant.test.ts`, `tests/assistant/` (evaluation, test data, stand-ins)
- Changed: `server.ts`, `src/lib/ai.ts`, `src/store/evenlyStore.ts`, `src/components/screens/AssistantScreen.tsx`, `src/components/plus/PlusFeaturesLab.tsx`, `src/components/ui/MotionBits.tsx`, `src/App.tsx`, `src/index.css`, `package.json`

## Remaining limitations

- The check on AI text covers amounts written as digits, names, direction, status, links and claims of action. A wrong statement without any of these, such as a wrong reason or date, can still get through.
- The check is strict. Some correct AI answers, for example ones that add amounts up, are replaced by the exact answer.
- Questions in other languages than English are only understood by the AI.
- Balances between two other people are not given. The assistant only knows what is open between you and a friend.
- Names, group names, amounts and, for the group in question, expense names and dates are sent to Google. Expense names were not sent before this change.
- The chat is kept only while the page is open. This was already so.
- Request limits are kept in the server's memory and start again when it restarts.
- Uneven amounts in a note are pointed out, not filled in.
- This work lowers risks. It does not make the assistant completely secure.

## To check by hand

1. With a signed-in account on the live site, ask an open question such as "What was our biggest food cost in Goa?" to see real Gemini answers.
2. Write a reminder with AI and compare the amount with the group page.
3. Fill in an expense from a note, and scan a real bill photo.
4. Mark a payment as paid on one phone, then ask the assistant on the other.
5. Try a real iPhone and Android phone, including a screen reader.
6. Watch the Gemini quota in Google AI Studio for a few days.

## Run the tests again

```bash
npm run lint
npm test
npm run test:assistant   # needs Chromium for Playwright
```

## Added later on 31 December 2026

"When did I join Evenly" was answered with "You don't have any groups yet". Now:

- `src/utils/assistantHelp.ts` answers questions about the person's own account (the join date comes from the sign-in service) and about how to use Evenly, with or without groups.
- `src/utils/assistantRecords.ts` answers questions about groups, members, single expenses, periods, payments and reminders.
- Gemini gets a short guide to the app for questions worded in other ways.
- Someone without groups who asks something Evenly can't answer is told so.

With these additions the evaluation passes 90 of 90 checks and the unit tests 124 of 124. The AI model is still a stand-in.
