# @mantaq/utils

Zero-dependency utility library for the mantaq actor system.

## Either

An `Either<L, R>` is a plain 2-tuple: left is `[value, undefined]`, right is
`[undefined, value]`. Exactly one slot is populated.

```ts
import { Either } from "@mantaq/utils";

const err = Either.left(new Error("boom"));
const ok = Either.right({ done: true });

Either.isRight(ok); // true
Either.getRight(ok); // { done: true }
Either.map(ok, { onRight: (v) => v.done }); // [undefined, true]
```

A right with nothing to carry is `Either.right()`, typed `Right<void>`:

```ts
import { Either } from "@mantaq/utils";

const done: Either<Error, void> = Either.right(); // [undefined, undefined]
Either.isRight(done); // true
```

`Either.from(fn)` runs `fn` and gives its value as a right, or what it threw as
a left. A right holds a value, so when `fn` returns `null` or `undefined` the
result is a left with an `Error` that says so. It is synchronous: an async `fn` gives a right that holds the promise,
and a rejection of that promise is not caught. Turn the rejection into a left
yourself:

```ts
import { Either } from "@mantaq/utils";

const parsed = Either.from(() => JSON.parse("{")); // [SyntaxError, undefined]

const load = async () => ({ id: 1 });
const loaded = await load().then(
  (value) => Either.right(value),
  (error: unknown) => Either.left(error ?? new Error("rejected without a reason")),
);
```

Errors flow as values. No exceptions.
