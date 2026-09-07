---
name: writing-tests
description: >
  Gates whether a new test should exist and forces it to be efficient, which protects CI from low-value test bloat.
  Use before any change to what a test asserts or how it sets up, down to one fixture or one assertion added to an existing block.
  Front-loads the value bar (every test must catch a realistic regression that no existing test catches; extend the nearest existing test before you write a new standalone one; test behavior through the public interface, not implementation details; collapse near-duplicates into `it.each` cases) and the efficiency bar (deterministic, isolated, fast; pick the cheapest test level; inject the boundary instead of mocking a global; no sleeps, no real network; no time bombs from an absolute date left to age against the real clock).
  Includes a "do not write it" decision tree.
  Written for TypeScript and vitest, and the rules transfer to any language.
  For the prose rules in a test name use `/writing-simplified-technical-english`.
---

# Writing tests worth keeping

This skill is the operational gate. Run it before you write a test. It carries the decision procedure plus [a catalog of the failure shapes worth aiming at](references/mistakes-we-make.md).

The gate covers added coverage, not new test functions. One fixture and one assertion added to an existing block goes through the same two questions, because that is the shape this skill asks you to prefer.

## The gate: two questions

Before writing any test, answer both in one sentence each.

### 1. Does it earn its place?

> **What realistic regression does this test catch that no existing test catches?**

If you cannot answer it concretely, and name the bug, the code path, and the input that would break, **do not write the test.** "Increases coverage", "good practice", and "the function exists" are not answers.

A good answer sounds like: _"if somebody makes `metroBaseUrl` stop dropping the trailing `/v1`, this fails"_ or _"a 200 envelope that carries a logical error used to resolve; this locks in the throw."_ That is a test worth keeping.

Aim each test at a failure mode you really hit, not a hypothetical. The shapes worth aiming at are cataloged, with the test level that catches each, in [references/mistakes-we-make.md](references/mistakes-we-make.md). If your test maps to none of them, and the behavior is not genuinely new, be skeptical it earns its place.

### 2. Where does it go?

Passing the first question buys the _coverage_, not a new test function. Find the test that already covers the nearest behavior and answer:

> **Why can't this be a case in that test?**

When your case is a variation of that behavior, extend it with an `it.each` row. A new standalone test is what you write when extending does not work, and you must be able to say why in a sentence: the setup differs, the behavior belongs to a different unit, or no relevant test exists. "It is cleaner as its own test" is not a reason on its own. Name which of those three applies.

Extend to remove duplication, not to save setup time. An `it.each` row is still its own test invocation, so `beforeEach` runs for it exactly as it would for a standalone function. That sets the limit too: fold in variations of the same behavior, and do not bolt assertions about unrelated behavior onto a test that already passes.

Search before you write. If you have not looked for the nearest existing test, you cannot answer this question.

## Do not write it: the five no's

Most low-value tests fall into one of these. Recognize them and skip them.

1. **Trivial or framework behavior.**
   Do not test a getter, a setter, a constant, a type-only construct, that a field round-trips through `JSON.stringify`, or that a library does what its documentation says. You are testing somebody else's code, not yours. In a typed codebase this extends further than people expect: if the type system already rejects the input, a runtime test for it asserts nothing.

2. **Change-detector tests.**
   A test that mirrors the implementation, and asserts which private methods ran, in what order, with mocks wired to match today's code, fails on every refactor and catches no real bug. Test _observable behavior through the public interface_: the return value, the thrown error, the request that went out, the persisted state. Do not test the choreography that produces it.
   See [Change-Detector Tests Considered Harmful](https://testing.googleblog.com/2015/01/testing-on-toilet-change-detector-tests.html) and [Prefer Testing Public APIs](https://testing.googleblog.com/2015/01/testing-on-toilet-prefer-testing-public.html).

3. **Redundant coverage.**
   Ten tests that exercise the same path with different data are one `it.each`. If a new test is a variation of an existing one, it is a row, **not** a new test function. Agent-written suites bloat here first: hundreds of near-identical cases turn a 3-second suite into 3 minutes.

4. **Coverage-chasing.**
   Do not add a test to hit a number. An uncovered line is information, not a defect. If the only reason to test a branch is the coverage report, the branch probably needs no test, or the code is dead and you should delete it instead. Generated code is excluded from coverage on purpose; do not write tests to fill that hole.

5. **Source-scraping across a boundary.**
   Never read or regex-parse one artifact's source from another's test. A test that reads a `.ts` file as text and matches `kind: '...'`, or that greps a generated client for a string, couples two trees through a brittle string match. It breaks on a rename, a reformat, a moved file, or a comment, and it proves nothing about runtime, because the two sides never run together in the test.
   If two sides genuinely must agree on a set of values, give them **one source of truth**, such as a generated artifact or a checked-in data file that both import, and assert against that. Otherwise let the drift surface where the two sides really meet, in a round-trip or a contract test, and not by scraping source for strings.

When the answer is "do not write it", the right move is often to **extend an existing test** or to **delete code** rather than test it. Both shrink the suite's surface.

## If you write it, weight it down the pyramid

A test that earns its place still has to be cheap. Cost is a ladder, and each rung is roughly an order of magnitude slower and more fragile than the one below:

```text
pure function  →  module with an injected fake boundary  →  mock HTTP dispatcher  →  live API integration
   cheapest                                                                            most expensive
```

The goal is a **ratio**, not a cap: many tests at the bottom, very few at the top. A thousand pure unit tests are cheaper and more reliable than ten that stand up a mock server, which are cheaper than one live-API run. If you want more coverage, add it at the bottom.

**When something is hard to test cheaply, that is a design signal. Extract, do not escalate.** If the only way to exercise your logic is to build a client, a request, and a response, the logic is tangled with its dependencies. Pull it into a pure function and test that directly. You get a faster test and better-factored code at once. Escalation to the next rung is the last resort, not the default.

### Inject the boundary, do not mock the global

This is the single highest-leverage rule on this list, because it decides which rung you land on.

Accept the boundary as a parameter and pass a fake in the test. A function that takes a `fetch` implementation is testable at the cheapest rung. The same function that reaches for a global `fetch` needs a dispatcher, a global mutation, and a teardown, and it leaks into every other test in the file when the teardown misses.

```ts
// Good: the fake records calls and returns queued responses. No globals touched.
const { fetch, calls } = fakeFetch([{ body: { data: { items: [] } } }]);
const client = new UnikraftCloud({ metro: "fra0", token: "t", fetch });
```

Reach for a mock dispatcher only when the code under test genuinely owns its transport and takes no injection point. Reach for the live API only in a test that is explicitly marked as an integration test, excluded from the default run, and skipped when its credentials are absent.

### TypeScript and vitest

- **Match the file's existing structure.** Several top-level `describe` blocks in one file is fine, and is the shape this repository uses. Group by the unit or the behavior under test, and do not wrap the file in one artificial block to satisfy a rule.
- **`it.each` for variations**, rather than copied test bodies.
- **Name the test as a behavior sentence** that completes the `describe`: `it("auto-paginates list() across pages")`, `it("throws when a 200 envelope reports a logical error")`. Not `it("works")`, and not `it("test 2")`.
- **No doc comment on a test.** The name says it. A comment above a test earns its place only when it explains a non-obvious _why_ about the setup, under `/writing-code-comments`.
- **Isolate the environment.** A test that reads configuration from the environment must stub it, because a developer's real values otherwise change what the test exercises. Use `vi.stubEnv` in `beforeEach` and `vi.unstubAllEnvs` in `afterEach`.
- **Mock only true boundaries**: the network, the clock, the filesystem, an external service. Never mock your own internal helper. That is how change-detector tests are born.
- **No large snapshots.** A snapshot over a big serialized blob is a change-detector test that bloats the repository and breaks on every unrelated change. Snapshot a small, intentional value, or assert specific fields instead.
- **Assert the error, not just that it threw.** `await expect(p).rejects.toThrow(UnikraftCloudError)` beats a bare `rejects.toThrow()`, which passes on a `TypeError` from your own broken test setup.
- **Do not test generated code.** A generated client is the generator's output. Test the hand-written layer around it, and test the generator separately if you own it.

### Always: determinism and isolation

- **Control the state transition instead of racing it.** Choose the control that matches the behavior under test:
  - For elapsed-time behavior, enable fake timers before the work starts, and advance exactly the duration the behavior needs.
  - For a final async result, await the observable result.
  - For an in-flight state, make the fake boundary await a promise the test controls. Assert the pending state, resolve the promise, then assert the final state.

  Do not assume a debounce, a `setTimeout`, or a fast fake is still pending on the next line. Test setup often shortens an internal delay without a change to production behavior.
- **No `sleep` and no arbitrary wait.** A sleep is a flake in waiting, and it slows every run. Replace it with the matching control above.
- **An absolute date in a test is a time bomb until you pin the clock.**
  A fixture date keeps its meaning only while the real clock stays where you left it. If anything under test measures that date against `now`, such as an age, a window, a "recent" flag, or an expiry, the assertion holds today and fails some weeks later, on every open branch at once.
  Pinning a date into application state is not pinning the clock. A test that sets an "evaluated at" value to a fixed instant, and leaves the wall clock real, still fails when real time drifts past the window, because the code re-reads `now` and the two stop agreeing.
  Pin the process clock to the instant the fixtures speak in, with `vi.useFakeTimers()` and `vi.setSystemTime()`, released by `vi.useRealTimers()` in an `afterEach`. Or write the fixture relative to `now`, such as `now - 2 days`, so the distance is what the test states.
  Ask this of every absolute date in a test, not only of an explicit clock freeze: _what does this assert when today is a year past it?_ If the answer is not "the same thing", fix it before you commit.
- **A frozen clock does not freeze anything outside the process.** Fake timers patch the clock inside your process. A token expiry checked by a real service, a signed URL, and a retention window all still run on the real clock. Make the fixture's lifetime independent of the ambient clock instead. Moving the frozen date forward only resets the timer.
- **No real network and no live external service** in the default suite. Mock the boundary.
- **No cross-test ordering.** Tests must pass in any order and in isolation. Do not depend on state a previous test left behind. `vitest --sequence.shuffle` is the check.
- **No `.skip` and no `.todo`** without a one-line reason and a linked issue. A permanently skipped test is dead weight. Delete it or fix it.
- **Never commit `.only`.** It does not skip one test, it skips every _other_ test in the file, which turns the suite green on a sliver.

## Before you open the PR

State the justification where a reviewer sees it. One line per group of tests is enough:

> _"Added 3 `it.each` rows to `metroBaseUrl` covering a bare host, a full URL, and a trailing `/v1`. Guards the double-slash bug we just fixed. Could not extend an existing test because none exercised the full-URL path."_

If you cannot write that line, you have found a test that should not be in the PR.
