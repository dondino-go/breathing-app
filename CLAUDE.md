# Breathe (breathing-app)

A web app that guides square breathing (4 in, 4 hold, 4 out, 4 hold, 5
minutes) by vibration, for an Android phone resting on the chest: a session
starts when the phone lies still and stops when it is lifted (or on a
press and hold). A soft sound swells with the breath, if switched on (see `sound.js`).
Plain HTML, CSS and ES modules, no build step and no dependencies; tests
use node's test runner plus Playwright for the browser tests. Pure session
logic is in `breath.js`, the sound in `sound.js`, everything on screen in
`app.js` and `index.html`; `sw.js` keeps loads fresh after a deploy.

## Branches: read this before committing

| Branch | What it is |
|---|---|
| `main` | **Live.** GitHub Pages deploys it to https://dondino-go.github.io/breathing-app/ within a couple of minutes of every push. |
| `claude/where-are-we-nb23zu` | Where work was built so far; merged into `main` (fast-forward) after a preview and "ship it". A new session may use its own `claude/...` branch the same way. |

Retired, **don't commit to these**: <none yet>.

A new session may start on a detached HEAD or a random `claude/...` branch:
check `git status -sb` and switch to the branch you were asked to use before
committing. Run `git fetch` first; a stale checkout is missing whatever was
pushed from other sessions.

## Git workflow

- **Run `git push` as its own standalone command**, never chained after a
  build, test run or commit with `&&` or `;`.
- **Say which branch and remote you are pushing to before you push.**
- **Confirm before deleting or force-pushing any branch.**
- Remotes use SSH (`git@github.com:...`). There is no `gh` CLI here.

## Preview before shipping

- Changes meant for users go to a preview first, not straight to the live
  branch. Publish the preview, say what to try, and wait for "ship it".
- Exceptions: changes explicitly asked to go straight to the branch, and docs
  or test-only changes that don't affect the app.
- Say which build the preview should show, so it can be confirmed on screen.
- Preview link: the work branch's commit served by githack,
  `https://raw.githack.com/dondino-go/breathing-app/<full commit sha>/index.html`.
  Use the full sha, not the branch name (branch names contain a slash).
  It is a separate copy, so a preview can't show caching bugs: those only
  show on the live site.

## Backlog lives in GitHub issues

- Bugs, feedback, unfixed review findings and ideas are issues in
  `dondino-go/breathing-app`, not just chat. When something is reported, offer to file it.
- Reference the issue in the commit that works on it ("Fixes #12").
- **Close an issue with evidence**: a comment naming the commit and how it
  was verified, not just a state change.

## Code review

- Suggest a `/code-review` (high) before merging into the live branch and
  after any significant feature.
- Review only the commits since the last review, and update the marker below.
- Report findings first; fix only what is picked. Don't push review fixes to
  a live branch without asking.

last reviewed: 2026-12-06, through "Offer install app or open in browser on a welcome screen" (on claude/app-improvement-ideas-vpejpv); findings 1-6 fixed in the next commit, the rest are #22

## Testing

- **A test that passes without the fix proves nothing.** Put the bug back,
  confirm the test fails, then restore. Then check it measures the right
  quantity: a test can aim at the right behaviour and measure something the
  fix and the bug both produce.
- **If a test turns out weak, say so in the test.** A check that reads like a
  guard and is not one is where the next session stops looking.
- **A number lives in one place.** Tests ask the app for layout values and
  thresholds rather than restating them; a restated number silently stops
  testing anything when the real one moves.
- **Golden/reference files: re-record one at a time**, never the whole set,
  and never "re-record everything, then `git checkout` the rest" (that
  restores references that legitimately changed earlier in the session).
  A stale reference is worse than a failing one: it passes.
- **Flaky or real?** Rerun fresh; if it still fails, rerun with your changes
  stashed. If it fails without your work, it is not your work.
- **Green tests are not ergonomic validation.** Anything touch, layout or
  feel needs a real device; most real bugs so far were invisible to tests.

## Conventions

- **Comments explain why**, especially anything learnt from testing on a
  device or from user feedback.
- **Commits**: one clear subject line, then a body that says what was wrong
  or wanted and why this fixes it.
- **Visual changes: render options side by side and let me pick**, rather
  than guessing in successive pushes. Render the thing before arguing about
  whether it can work.
- Don't restyle or redesign unprompted: visual direction is mine to set.

## If it runs on phones (delete if not)

- **Testing on the Pixel is over USB**, not LAN (the Mac firewall blocks
  incoming connections): `adb reverse tcp:8000 tcp:8000`, then
  `http://localhost:8000` on the phone. Serve with no caching, and append a
  changing `?v=` to force a real reload.
- **An installed web app's address is permanent.** An iPhone keeps the URL it
  was added from, so never rename or remove an entry page, and don't change
  `start_url` without an `id`. Guard both with a test.
- **Show a build stamp on screen** (a pre-commit hook writing time and
  branch), so a tester can say which version they have.
- **Updates:** check the server's build on resume (Android resumes rather
  than restarts), give every guarded `fetch` a timeout, and never await
  `reg.update()`.
- **Safe areas:** measure the content box, not `getBoundingClientRect()`
  (which includes padding). Status bar style `black`, not
  `black-translucent`. Guard it with a test at several phone shapes.
- **Vertical swipes belong to the phone** (home gesture, sheets).
- Playwright's `setViewportSize` returns before the page has relaid out:
  wait for the layout to match before measuring or clicking.

## Commands

```sh
npm test                               # all suites (layout needs Playwright, else it skips)
npm run serve                          # run locally on :8000, no caching
git config core.hooksPath .githooks    # once per clone: writes the build stamp on commit
node icons/make-icons.js               # after editing icons/icon.svg: re-renders the app icons
```

## Where things stand

- As of 2026-12-05, `main` matches the work branch (its build stamp is in
  `build.js`). Picked on the phone so far: look A ("milk") with the blob
  animation, the "longer" vibrations, two sounds ("hush" and "bowl", both
  "really liked"; the sound button steps off → hush → bowl), charcoal colours (moss and other
  greens were tried; "ok for now"), bigger text, a timer, fullscreen kept
  on after a session.
- Confirmed on the Pixel: the live site plays hush since `sw.js`.
- Open issues #1–#15. Likely next: #12 (the sound button steps on click,
  which Android skips after a long press), #7 (hush's noise loop may pulse
  with the breath) and #8 (no build check when Android resumes the app).
- New ideas and things to do later go in as GitHub issues too.
- Looks B and C still exist behind `?look=` but haven't been chosen;
  `looks.html` shows them side by side. `vibes.html` plays each vibration
  cue for tuning.

## Things learnt the hard way

- Fullscreen, sound and the first buzz all failed silently on the phone:
  they were started from a touch `pointerdown`, which Android does not count
  as a user gesture (only the finger lifting does). Start anything that needs
  a gesture from a touch `pointerup` (and a mouse `pointerdown`, the reverse).
  Not `click`: Android sends none after a long press or a sliding finger.
  Playwright grants these regardless, so tests and desktop can't catch it;
  only the phone can.
- After a deploy the Pixel heard the old sound under a new page: GitHub
  Pages lets browsers reuse files for 10 minutes, and `?v=` on the address
  only refreshes the page, not the modules it imports. `sw.js` now makes
  every load revalidate; `update.test.js` guards it. Read the build stamp
  before trusting any test on the phone.
- Chrome's "Desktop site" setting ignores the viewport and makes all text
  tiny. If a tester says the text is tiny, ask about it first.
