# Seasonal controls and training input

## Season

- Annual nomination is visible only in December, using Moscow time. Hidden tabs
  are excluded from keyboard navigation; direct `?tab=year` links fall back to
  the monthly tab outside December. The owner-only lab remains available.
- Annual reminders and the home annual countdown follow the same season.
- Voting reminder dialogs run only on Friday in Moscow, once per date/account
  in the browser. Closed periods and already cast votes are excluded. Other days
  do not trigger the reminder's database request; declining defers to next Friday.
- Apply `supabase-sql/101_annual_awards_december.sql` after migration 100 to
  enforce the December restriction for ballot writes on the server as well.
  The migration does not remove existing votes or results. It has not been
  applied to the live database as part of this change.
- The 2026/27 festive event ends at `2027-01-11T00:00:00+03:00` (exclusive).
  Bootstrap disposes snow, controls, music, sleigh and greeting effects; the
  screensaver and loader return to the ordinary building. Open pages update at
  the boundary, and hidden/suspended pages recheck when resumed.
- The Santa greeting's narrower December 25 through January 3 window is retained.
  Ordinary monthly award ceremonies and personal yearly statistics are not
  Christmas decorations and remain available. No music or image source files
  are deleted automatically; the event stops loading/using them in the UI.

## Training

- Both trainers share `js/features/trainingInput.js`: decimal hours in [0,24],
  up to two fractional digits, dot/comma separators; zero is empty. The day row
  additionally accepts the eight supported absence codes and known aliases.
- Invalid signs, exponent/hex notation, mixed separators, expressions, HTML,
  multiline pastes and unknown codes are rejected without silently stripping
  characters into a different valid number. The day/night sum is checked too.
- The personal trainer offers an absence picker and accessible input errors.
  Removing a dismissal restores the overwritten later entries while the
  exercise remains open. Browser storage failures do not block the trainer.
- A correct answer waits for an explicit next action. Passing the final exam
  without all preceding lessons no longer marks the whole course complete.

## Verification

Run `npm test`. Browser workflow tests are opt-in:

```powershell
$env:PLAYWRIGHT_MODULE='file:///absolute/path/to/playwright-core/index.mjs'
$env:CHROME_PATH='C:/Program Files/Google/Chrome/Application/chrome.exe'
node --test tests/training-workflow-ui.test.mjs
```

Browser tests start and stop their own loopback server, block external requests,
and use fixture data or unresolved auth/DB modules, not production user records.
SQL execution against the production database is not covered by these tests.
