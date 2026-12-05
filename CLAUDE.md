# <App name>

<One paragraph: what it is, who it is for, the stack, and how it is built
and served. Keep it to what a new session needs before touching anything.>

## Branches: read this before committing

| Branch | What it is |
|---|---|
| `main` | <Live or not? If something deploys from it, say what and where, and that every push reaches users.> |
| `<work branch>` | <Where work is built; merged into `main` after a preview and, where it applies, a review.> |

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
- Preview link: <add once it exists, and publish to it in place from then on>.

## Backlog lives in GitHub issues

- Bugs, feedback, unfixed review findings and ideas are issues in
  `<owner/repo>`, not just chat. When something is reported, offer to file it.
- Reference the issue in the commit that works on it ("Fixes #12").
- **Close an issue with evidence**: a comment naming the commit and how it
  was verified, not just a state change.

## Code review

- Suggest a `/code-review` (high) before merging into the live branch and
  after any significant feature.
- Review only the commits since the last review, and update the marker below.
- Report findings first; fix only what is picked. Don't push review fixes to
  a live branch without asking.

last reviewed: 2026-12-04, through "Make hush the breath sound" (on claude/where-are-we-nb23zu)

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
```

## Where things stand

- <What is done, what is next, what is waiting on whom. Keep it current:
  stale lines here mislead every later session.>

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
