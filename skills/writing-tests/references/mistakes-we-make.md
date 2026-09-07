# Mistakes we actually make

Use this to aim a test at a failure mode we really hit, not a hypothetical. Find the shape your change touches, then write the test at the level noted.

Two headlines:

- Most bugs that a test can cheaply prevent are **boundary and contract mistakes**: a mis-classified error, a null or wrong-shape response, a URL joined wrong, a non-UTC time. A test at the bottom of the pyramid catches all of them.
- Some real and costly failure modes are **not cheaply testable**: throughput under load, a generator that drifts from its specification, a resource leak, a refactor regression on an axis no test covers. A unit test for those gives false confidence. Know which kind you have before you write anything.

> **This file is a starter, not evidence.** PostHog's original was derived from their own merged `fix:` and `revert:` PRs, and each entry cited the PR and the test level. The shapes below are the ones that recur in a typed HTTP SDK, but they carry no citations yet.
>
> **Grow it.** Every time a `fix:` or `revert:` lands, add or sharpen an entry here, and cite the PR and the test that catches it. An entry with a real PR number is worth ten without one. Delete a shape that never actually bites us.

## Bugs a cheap test catches: write these

### URL and path joining

A base URL, a metro host, a plugin prefix, and an operation path get joined, and the result carries a double slash, a dropped segment, a duplicated version prefix, or a lost trailing component. Every caller inherits the break, and it usually surfaces as a 404 that looks like a server problem.

- **Catch it at:** a pure unit test on the URL builder. No client, no fetch. Parameterize the awkward inputs together: a bare host, a full URL, a URL with a trailing slash, a URL that already carries the version prefix.
- The value is in the boring rows, not the happy path. The happy path is the one case that already works.

### Mis-classified retryable and non-retryable errors

The client maps a permanent failure, such as a bad token, a deleted resource, or a revoked key, to a retryable error, so it retries forever and burns the caller's budget. Or the inverse: a transient failure becomes terminal, and one network blip fails an operation that would have succeeded.

- **Catch it at:** a pure unit test that asserts the mapping from a given status or error body to the right retryable or non-retryable class. No network.
- **Assert both directions.** A test that only proves "auth failure is terminal" leaves the inverse regression uncovered, and the inverse is the one that wakes somebody up.

### A 200 that carries a logical error

The transport succeeds and the envelope reports a failure in its body. Code that branches on the HTTP status alone resolves with an error payload as if it were data, and the failure surfaces later as a confusing type error far from its cause.

- **Catch it at:** an injected-fake test that queues a 200 with an error envelope, and asserts the call rejects with the SDK's own error type.
- Also assert the error carries the useful fields, such as the message and the status, because an error that loses its detail sends the caller to the network tab.

### Null, empty, or wrong-shape response

The code assumes a field is present or well-formed, such as a list, a nested object, or a data envelope, and it crashes instead of degrading. A typed codebase hides this: the type says the field exists, and the server is what decides.

- **Catch it at:** the cheapest level that exercises the boundary, which is an injected fake returning the bad payload.
- The type system does not cover this shape, so it is one of the few input-validation tests that genuinely earns its place. Do not confuse it with testing what the compiler already rejects.

### Pagination and iteration

An auto-paginating helper drops the last page, loops forever on a repeated cursor, re-requests page one, or loses the accumulated items on an empty final page.

- **Catch it at:** an injected fake that queues a specific page sequence, then asserts both the collected items and the sequence of outgoing requests.
- The request sequence is the half people leave out, and it is the half that catches the infinite loop.

### Authentication and header construction

The token stops reaching the request, or it reaches the wrong host. A missing header reads as an auth outage. A header sent to a third-party host leaks a credential, which is much worse than a broken test.

- **Catch it at:** an injected fake that records the calls, then asserts the header is present, is correctly formed, and goes only to the intended host.

### Configuration precedence

An explicit argument, an environment variable, and a default disagree, and the resolution order is wrong or accidentally environment-dependent. A test that does not stub the environment passes on your machine and fails in CI, or the reverse.

- **Catch it at:** a unit test that stubs the environment, then parameterizes the precedence matrix.
- **Stub the environment in `beforeEach`, always.** A developer's real values otherwise pin the scope and silently change what the test exercises.

### Timezone and non-UTC correctness

Code assumes UTC, and a date bucket, a cursor, or a formatted label shifts by a day for a caller in another zone. CI running in UTC hides it completely.

- **Catch it at:** a pure unit test parameterized over several zones, plus one daylight-saving boundary.

## Real bugs where a checked-in unit test is the wrong tool

These failure modes are real and costly, but a cheap test either cannot catch them or gives false confidence. Reach for the right tool instead of writing a test that proves nothing.

- **A generated client that drifts from its specification.**
  The generator's output stops matching the API. The catch is regenerating in CI and failing on a diff, plus a contract test against a specification-derived mock. It is not a hand-written test that asserts a generated symbol exists, which only proves the generator ran once.

- **A refactor regression on an uncovered axis.**
  A behavior-preserving refactor regresses on something the tests do not assert. The lesson is not "add a characterization test", it is "cover the behavior that actually changes". A large snapshot taken to feel safe is a change-detector test that breaks on everything except the regression you feared.

- **A resource leak.**
  An undisposed dispatcher, an unaborted controller, or a listener that accumulates. A single-call test never sees it. The catch is an explicit lifecycle assertion, or a soak run, and not a happy-path test.

- **Bundle, export, and packaging breakage.**
  A subpath export that does not resolve, a type declaration that does not ship, a dual-format build where one format is broken. The unit suite imports from source and never touches the built artifact, so it cannot see any of it. The catch is a build-and-import smoke check against the packed tarball.

## Not test-shaped at all

These prevent through monitoring and process, never through a unit test.

- **Upstream API behavior change.** The server changes a response and every version of the SDK in the wild is wrong at once. Contract tests against the live API on a schedule catch it. A checked-in mock cannot, because the mock encodes the old behavior.
- **Rate limits and quota exhaustion under real load.** Load-dependent, so prevention is a retry policy plus alerting.
- **Infrastructure and third-party failure.** A DNS change, an outage, an expired certificate. The root cause sits below the SDK.
