# Internals

How this repository is put together, and what has broken in it before. The
gotchas are the useful half: nearly every one was written after something failed
quietly, and each says what the failure looked like so the next person recognizes
it. `design/voice.md` covers how anything here is written.

## Writing code here

The reader is someone tired, at night, who did not write this. Everything below
follows from that. Most of it is [grugbrain.dev](https://grugbrain.dev) applied
to this codebase.

**Name the steps.** A condition with three clauses gets three names, and the
`if` reads as a sentence. The same goes for a value built by four chained calls:
give the middle one a name and let the next line use it. A debugger can stop on a
named line and cannot stop inside an expression.

**One `?` per line.** A ternary inside a ternary is a table written sideways.
Write the table, or write `if`.

**Repeat yourself before you build a mechanism.** Two copies of six plain lines
cost less than one clever thing that serves both. The rule is about knowledge,
not characters: two pieces of code that look alike and change for different
reasons were never one piece.

**Wait for the shape.** An abstraction invented before the third case is a guess,
and the guess sets the shape everything after it has to fit. Three call sites
that agree are the signal, not two that might.

**Keep behavior together.** A page's loader lives in the page. The reason this
framework exists is that reading one file should answer what one thing does.

**Small steps, green at each one.** A refactor that cannot be stopped halfway is
a rewrite. Run the tests between steps, and keep the working state one commit
away.

**Say no.** The cheapest complexity is the kind never added. A feature refused is
a decision, and it belongs in `/docs/decisions` so it is refused once.

**Say when it is too much.** Code nobody can follow is a fact about the code. If
a function cannot be read in one pass, that goes in a comment or a gotcha rather
than into the next reader's evening.

## Layout

- `src/compiler/`. `index.js` splits blocks and assembles the module. `codegen.js`
  emits render. `bind.js` emits bind and update. `shim.js` emits the JS that tsc
  checks. `script.js` does every acorn rewrite.
- `src/runtime/index.js`. Shared by the server render and the browser element.
- `src/server.js`. The Hono app both servers start from, plus endpoints.
- `src/production.js`. The built app. `bin/serve.js` (Node), `bin/serve.bun.js`
  and `bin/serve.deno.js` are adapters that only listen.
- `src/project.js`. Finds the project root and loads its config. The one place
  that answers where the app is.
- `src/vite.js`. The one import of `vite`, which is an optional peer. Not the
  plugin: that is `plugin.js`.
- `src/prerender.js`. What a page may be if it is going to be a file, and the
  `ctx` the build hands it. Split out of `bin/build.js` because nothing can
  import that: it runs a build the moment it is loaded, so anything left in it
  is testable by hand only. Put logic worth checking here, and keep that file
  to wiring.
- `examples/showcase/scripts/coverage.js`. Drives the same checks
  `browser.js` does, through the DevTools protocol, and reads V8's precise
  coverage back. The only way to learn what the browser half runs. Against the
  dev server, so an offset is a line in a file somebody can open.
- `scripts/smoke.sh`. Serves a built app on one runtime and asks it for a page.
  The only thing here that runs Bun, Deno and workerd; `ci.yml` calls it once
  per runtime.
- `tsconfig.types.json`. Emits the published declarations from the JSDoc into
  `types/api`, which is committed because nothing builds at publish time.
  Separate from `tsconfig.src.json` because that one checks and emits nothing.
  `npm run types` after changing a signature, or the test says so.
- `test/`. They need no app, and a change that makes them need one is
  the boundary breaking.
- `examples/showcase/`. An app, on the far side of the boundary. It depends on the
  package by name, and a test says nothing in the package reaches into `examples/`.
  Its own rules are in `examples/showcase/design/internals.md`.

`elements/` holds every custom element, and the file says which kind it is:
`export const shadow = true` for a shadow root, nothing for light. An app may
name several element directories, its own and a package's, and they read as
one set; `src/elements.js` is the one place that turns `elementsDir` into
directories. In `routes/`,
extension decides: `.html` is a page, `.js` is an endpoint. `icons/` holds one
SVG file per icon, and `src/icons.js` compiles the directory into the single
`/icons.svg` a `<use href>` points at. `iconsDir` may be a list too, read
through `iconDirs` and `readAllLibraries` in the same file.

An app owns `transclude.config.js`, its `worker.js`, its own tests, and `app/`
with the routes, elements and public files. The browser checks live
in `examples/showcase/app/routes/check.html`, because they need an app to run
against.

## Gotchas

- **`<template>` children are not `childNodes`.** They live on `.content`. Use
  `childrenOf()` from `codegen.js`. Walking `childNodes` sees nothing and says
  nothing.
- **`setHTMLUnsafe()`, never `innerHTML`.** `innerHTML` does not process nested
  declarative shadow roots; a child component becomes a dead `<template>`.
- **Empty type shapes must be `{}`, not `Record<string, never>`.** The second one
  carries an index signature, which makes every template typo legal. This was
  wrong in every component that declared no `state` and nothing failed.
- **The shim is `.js` on purpose.** JSDoc `@type` is honored in `.js` and
  ignored in `.ts`. Do not "clean it up" into TypeScript.
- **`transclude-check` drives TypeScript 7, and refuses anything else by
  name.** The 7 package exports two names from its main entry; the compiler is
  a Go child process behind `typescript/sync`, and `typecheck.js` is the one
  file in `src/` that imports it, so a move in a 7.x minor is one file to
  follow. The import and its shape are both checked by `refuseMovedAPI`,
  because a renamed flag is the quiet break: an undefined bit ORs into
  `TYPE_FORMAT` as nothing and types print wrong without a word. The refusal
  names what moved and the pinned version that held still. Four differences crossed the port. A diagnostic's chained reasons
  arrive structured rather than flattened, so `flatten` joins them, or every
  "not assignable" loses its because. Qualified type names print
  single-quoted, so `QUALIFIED` accepts either quote. Union order in a message
  is the compiler's, not the source's: `Response | Promise<Response>` prints
  reversed, and three tests assert 7's order. And a `let x = null` that a
  closure reads is no longer an evolving type, which is how the showcase's
  checks endpoint earned an annotation 5.9 never asked for. The compiler being
  a child process is why `createChecker` has `dispose` and `bin/check.js`
  calls it: without that, the exit waits on an orphan.
- **TypeScript 7.1 moved the API, and a 7.0 range had already accepted it.**
  `typescript/unstable/sync` became `typescript/sync` with nothing left at the
  old path. The peer and the starter templates said `^7.0`, so a new project
  installed 7.1.2 and both `transclude-check` and `transclude-dev` threw on
  startup. `typecheck.js` drives both versions, and four things differ. The
  path is one. `updateSnapshot` became `createSnapshot` and then
  `snapshot.update`. `getProject` takes an id, and `getConfiguredProject` takes
  the config's path. And a filesystem callback that answers `undefined` meant
  "ask the disk" on 7.0 and means "no such file" on 7.1, where asking the disk
  is `serverFS.useOS`.
  The quiet one is `ensurePrograms`. Without it 7.1 accepts a changed file and
  leaves the old program standing, so an edited page goes on being checked as it
  was before the edit. `an editor buffer is checked without touching disk` is
  the test that sees it.
- **A shim diagnostic that does not map is dropped.** An error landing in
  generated scaffolding disappears. A check that passes very quietly usually means
  the position did not map, not that the code is right. This happened for real.
  TypeScript reports `TS1360: type '() => void' does not satisfy` at the
  `@satisfies` comment, which the shim generates, so a handler returning no
  `Response` type-checked and said nothing. `Builder.pin` exists for this: it
  emits generated text whose every offset maps to one source position. Use it for
  any annotation, not `add`.
- **A type name JSDoc cannot resolve is `any`, not an error.** The endpoint shim
  named `__Cookies` without emitting the typedef, so it checked nothing about
  cookies and said nothing. `COOKIES_TYPEDEF` is emitted by every shim whose
  context mentions it.
- **TypeScript ignores `@satisfies` on a function declaration.** Measured. It
  reports nothing. `export const GET = (ctx) => …` is typed from it;
  `export function GET(ctx)` is not, and gets a trailing `@type` assignment
  instead, which holds the return type but leaves the parameter untyped. So
  `export const` is the better spelling for a handler.
- **The shim's globals come from `expr.js`, and used not to.** Two lists of the
  same names, written out separately, drifted: `json` was in the compiler's and
  not the shim's. So `${json(rows)}` compiled, rendered the right bytes, and then
  failed `npm run check` claiming `json` was not a field of the page's data. The
  shim already declared it as a parameter of `__template`; only the rewrite did
  not know, so it emitted `__d.json(...)` against a name sitting right there in
  scope. Worse than a missing feature, because the compiler's own raw-text error
  tells the author to reach for `json()`: follow the advice, get a type error.
  `GLOBALS` is now `expr.js`'s set plus the three literals acorn hands back as
  identifiers, and a test walks every name in it. Nothing in this repo uses
  `json()` as live markup — it appears only inside code samples, which are
  strings — so `transclude-check` on `www` could not have caught it.
- **Report parse failures directly.** A syntax error in a `<script>` block used
  to surface as a confusing tsc error in a different file. `buildShim` records
  them with mapped offsets. Keep it that way.
- **Never bind twice.** Moving an element in the DOM reconnects it, and a second
  `bind` splits an already split text node. Guarded by `#bound`.
- **A keyed `each` that met one key twice left a row behind.** The rows live in
  a map from key to row, which has room for one. `updateKeyed` knew a repeated
  key had to build a row of its own, and then stored that row over the first
  one; `adoptKeyed` did the same on the first bind. The row it replaced was in
  the document and in nothing else, so no later update ever removed it:
  `[{ id: 1 }, { id: 1 }]` updated to `[]` kept one `<dd>`. A repeated row now
  goes into `state.repeated`, and every update removes those and builds them
  again, which is cheap because a repeated key is a mistake in the data, not a
  thing to optimize. The `bind and update` invariant found it when fast-check
  happened to generate two equal ids, about one run in six, so half its
  generated lists now end with their first item again. `test/bind.test.js` holds
  two cases. `spec: elements/every-binding`.
- **`createElement` cannot express a namespace, and the parser will not enter one
  without a real tag.** A re-render parses its new markup inside a scratch
  element of the destination's kind, because a bare `<tr>` in a `<div>` is thrown
  away. For an `<svg>` parent that scratch element was
  `document.createElement('svg')`, which is an HTMLUnknownElement in the HTML
  namespace: the parser never enters foreign content inside one, so every `<g>`,
  `<use>` and `<circle>` parsed there came back HTML. They are in the document,
  they carry the right attributes, and they draw nothing. The first paint always
  looked right, because that one arrives through `setHTMLUnsafe` on the shadow
  root, where the parser does see a real `<svg>`. Only a block rebuilt afterwards
  vanished, and an item the keyed walk reused kept its good node, so it presented
  as "some of them draw". Reported from an app, confirmed in Chrome, and MathML
  had exactly the same bug. `holderFor` answers with a tag to create and a tag to
  wrap the markup in: foreign markup goes into a written-out `<svg>` or `<math>`
  inside a div, and that wrapper is what the caller walks. Two traps around it.
  The wrap is refused at an HTML integration point, which is `<foreignObject>`,
  `<desc>`, `<title>` and an `<annotation-xml>` whose `encoding` says HTML. Those
  children are HTML again, and an HTML start tag inside foreign content takes the
  parser *out* of the `<svg>`, so wrapping them does not fix a block, it empties
  one: the first patch tried crashed the whole check page on a node it did not
  have, rather than losing one region. And the namespace table is a `Map`,
  because `createElementNS('constructor', 'x')` is a thing somebody can write.
  Nothing in Node models any of this. `spec/runner/dom.js` has no `namespaceURI` at all,
  so all 1,287 Node tests passed for as long as it was broken:
  `test/namespaces.test.js` holds the decision, and the browser checks hold what
  a browser does with it.
- **Directive values are expressions, not interpolations.** `each="tag of tags"`
  has no `${}`. Parse it as an expression or the volatile set is wrong.
- **A loop name is checked where it is parsed, because two passes use it.**
  `codegen.js` renames every loop name, so `each="class of classes"` rendered.
  The type-check shim writes the name as it is, and tsc reported
  `for (const class of …)` as a syntax error on a line the author never wrote.
  `each="tag, tag of tags"` rendered the index where the page wrote `${tag}`,
  and the shim agreed, because its `const tag: number` hid the item. The
  pattern also took ASCII only, so `entrée` was "malformed". `parseEach` now
  takes any identifier, and refuses a reserved word and the same name twice.
  `spec: diagnostics/each-name-reserved`, `spec: diagnostics/each-same-name`,
  `spec: routing/each-name-not-ascii`.
- **Fragment mode emits components bare, and the flag has to reach all the way
  down.** A fragment is swapped into a live document, and nothing that swaps HTML
  processes declarative shadow DOM, so `shadow()` returns `''` and the element
  paints itself on connect. `__fragment` threads through both `emitShadow` and
  `emitLight`. Drop it from the second one and a shadow element inside a light one emits
  a shadow root nobody will process.
  `spec: elements/shadow-inside-light-in-a-fragment`.
- **A reference target has two places to be written, and missing one says
  nothing.** `export const referenceTarget` sends a `<label for>` or an
  `aria-labelledby` that names the host to one id inside the shadow root.
  `shadow()` writes it as `shadowrootreferencetarget`, and `connectedCallback`
  passes it to `attachShadow` for the element a fragment delivered bare. Drop
  either one and only half the elements forward, with the label connected on a
  full page and dead after a swap. A target that names no element fails the
  same way: the browser connects nothing and reports nothing, which looks
  exactly like a browser without the feature. So the compiler refuses a
  missing id, a bound one, and one inside an `each`. TypeScript's lib has no
  `referenceTarget` on `ShadowRootInit`, which is why the runtime declares its
  own `ShadowInit`. In Chrome, a form-associated host with a target reports no
  `internals.labels`, because the label now belongs to the inner element.
  `spec: elements/reference-target`.
- **A module variable does not bridge the two bundles.** An app holding `env`
  from `worker.js` for its loaders has to keep it on `globalThis`, because the
  build inlines a copy of that module into `dist/server/entry.js` and wrangler
  bundles `worker.js` with a second one. Written as `let current`, `hold` set one
  copy and `bindings` read the other. The failure is quiet in the worst way: the
  form answered, the reader was told to check their inbox, and the row went to a
  dev fallback instead of D1. Found on the live site, not in a test. The
  runtimes page and the skill both teach the symbol now.
- **A `<script>` with a non-JavaScript type is markup, not a client block.**
  `splitBlocks` reads anything without a marker as client code to compile, which
  swallowed every data block: JSON-LD, import maps, hand-written speculation
  rules, a hyperscript `behavior`. `isDataBlock` sends those to `nodes` for the
  same reason a `src` goes there, and the JS list is `''`, `module`,
  `text/javascript`, `application/javascript`. Widening it until `module` matched
  would stop every client block in a project from compiling, which is what one
  falsification does on purpose. Interpolation into one is still refused by
  `assertRawTextSafe`, since being markup does not make raw text safe.
  `spec: recipes/data-block`.
- **A client entry is one module, so a layout's relative import is rewritten.**
  Every `<script>` in the chain goes into the page's entry, and `origin` can
  name one file for a virtual module, which is the page. A layout's
  `../lib/cursor.js` was read beside the page, so it worked for `index.html` and
  failed the build for `guide/[task].html`, looking for `routes/lib/cursor.js`.
  Found in whispers.news, where the workaround was a root-relative import.
  `rebaseImports` now writes each relative specifier as an absolute path from
  the file it was written in, and `compileClientEntry` takes a `rebase` per
  source. An `import()` built at runtime cannot be read, so it still resolves
  against the page. `spec: layouts/client-import-nested`.
- **The dev server builds its own `ctx` too, and `test/context-shape.test.js` is
  what notices.** `ctx.after` shipped in 0.7.0 and was undefined in dev, so a form
  calling it worked in the build and threw `after is not a function` while you
  were writing it. `revalidateTag` had been the same since it was added. Four
  files carry the field list: `src/app.js`, `bin/dev.js`, `src/prerender.js` and
  the literal in `src/typecheck.js`. Adding a field means all four and the list in
  that test. It is a text check, because `bin/dev.js` starts a server when it is
  imported and nothing can build its context and look. It reads the files with
  comments stripped, since the first version was satisfied by prose containing
  the word "after".
- **The check ran one direction, and the type promised a field for three
  weeks.** `ctx.htmlAttrs` stayed in `contextLiteral` after the commit that
  removed the feature, so every generated project's type said the field existed
  and every read of it was `undefined` that type-checked clean. The shape test
  only asked whether the literal held everything the servers build, never
  whether it held more. It asks both now, and the twelfth field it blessed on
  the way is `layout`: real, typed, spread in by `document.js` per loader
  rather than built in `contextFor`, and documented on the routing page's
  context table with the other eleven.
- **The dev server mounts its own routes, so `createApp` is not the only list.**
  `bin/dev.js` builds a Hono app with `baseApp` and registers what it needs.
  Anything `createApp` mounts from config has to be added there too, or it works
  in the build and 404s in dev, which is the direction nobody checks. `/feed.xml`
  and `/sitemap.xml` were missing for as long as the config keys existed, and the
  proxy route with them. The sitemap then lacked `gated`, because dev read only
  the default export of `app/server.js`, so it listed the paths production
  leaves out. `/precache.json` is the exception and stays one: it
  names hashed filenames only the build knows. Adding a config-driven route means
  touching both files.
- **Config defaults are applied in `createApp`, not in `loadProject`.** They used
  to be in `project.js`, which reads a disk, so only Node ever applied them. A
  worker imports `transclude.config.js` and hands over exactly what the author
  wrote, so every key they left out was undefined on the one runtime the docs
  recommend deploying to. `fragmentParam` undefined reads as "no parameter
  configured", so `?fragment=` was answered with the whole document, and a swap
  wrote a second copy of the page into the element it should have replaced. It
  looked like a compiler bug for as long as anyone looked at the compiler. Seven
  of the nine examples were shipped that way; `www` and `showcase` were fine only
  because their configs happen to set the key. `DEFAULTS` lives in `defaults.js`
  now, which imports nothing, and `withDefaults` runs on the first line of
  `createApp` so no entry can skip it.
- **`draft` is filtered out of `manifest.routes` once, and the manifest is
  reassigned.** Three steps in `bin/build.js` read that list: the render pass,
  the sitemap and `routes.json`. Carrying the published routes alongside the
  manifest would leave a fourth one added later publishing drafts, so the filter
  replaces the list rather than sitting beside it. The dev server never sees any
  of this: it scans the directory, which is what makes a draft previewable and is
  the whole point. That is a deliberate dev-versus-production difference, in a
  file that has had three accidental ones, so the build prints what it skipped
  under everything it wrote. A page missing from production and silent about it is
  the failure this feature would otherwise create.
  `spec: routing/draft-left-out`.
- **The build's context refuses rather than omits.** `revalidateTag` and `after`
  are on the prerender context as functions that throw. Leaving them off is what
  it did before, and a loader calling one failed with `revalidateTag is not a
  function`, which names neither what the page did nor how to stop. Both are in
  the generated type either way, because the checker cannot know which pages
  become files. All seven refusals live in `src/prerender.js` rather than in
  `bin/build.js`, for the reason below. `spec: diagnostics/prerender-after`.
- **A page with an action was written to a file, and its fragment was not.**
  The build prerenders every page that does not say `prerender = false`, and an
  action did not stop it. After a POST, `GET /` answered the build's file and
  `GET /?fragment=list` rendered live, so the list was empty in one and full in
  the other. The fragment equivalence invariant found it in two `fragments/`
  cases. `refuseAction` in `src/prerender.js` stops the build before the render,
  because the module says it and no render changes it. `export const prerender
  = true` is the way past, for a page whose action changes nothing it shows.
  `spec: diagnostics/prerender-action`.
- **The cache's own background work forgot `after`, which is the rule `after`
  exists for.** `src/after.js` says it in its first paragraph: workerd may stop
  the isolate when the response is sent, and work nothing holds stops with it.
  `src/cache.js` then wrote `refresh(...).catch(() => {})` behind a stale
  response and held nothing. Two failures follow. The rebuild never happens, so a
  revalidating page is permanently stale on Cloudflare and correct on the other
  three. And the `finally` that frees the key never runs, so `inFlight` keeps a
  promise that will never settle, and any later request reaching the *miss* path
  waits on it for as long as the isolate lives. The stale path does not await, so
  expiry alone does not hang: the store entry has to be gone as well, which
  `revalidateTag`, `revalidatePath`, eviction at `max`, or a render that stopped
  being cacheable all do. Found on a deployed site, not here, because nothing in
  this repository runs on workerd. `read` takes the request's `after` now, and
  `ABANDONED_MS` bounds how long one unfinished render may hold a key.
- **`ctx.after` catches the rejection before `waitUntil` sees it.** Nothing awaits
  the work, so an unhandled rejection ends the process on Node. `after.js` hands
  `waitUntil` the already-caught promise, not the original, or workerd logs the
  same failure a second time on its own. The `try` in `executionCtxOf` covers
  Hono's getter and nothing else: it throws when the runtime has no
  ExecutionContext rather than answering undefined, and widening the `try` over
  the `waitUntil` call would swallow a real failure. A test asserts each of those
  three separately, because any one of them passes while the other two are wrong.
  `spec: runtimes/after-rejects`.
- **`contextFor` names no runtime, and that is why it has no `env`.** A loader is
  handed `ctx` from `app.js`, which the no-`node:` test keeps portable. Hono has
  `c.env` right there and it is tempting to forward: do not. It is the bindings on
  workerd, `{ incoming, outgoing }` under `@hono/node-server`, and the server
  object on Bun. One property, four meanings, and a loader written against it
  typechecks everywhere and runs in one place. An app reaching a binding holds
  `env` in its own module from its own `worker.js`, which also types it properly,
  because the app knows what is in there and the framework does not. Documented on
  `/docs/runtimes`.
- **The form value is reported before the render, not after.** A form can be
  submitted between an attribute changing and the microtask that repaints, and what
  it sends has to match what the attribute already says, so `reportFormValue` runs
  at the top of `attributeChangedCallback`. It serializes the same way the
  attribute does, with objects as JSON, so what is submitted is what the DOM says
  rather than `[object Object]`.
- **`formResetCallback` removes the value attribute.** Setting it to an empty
  string would submit an empty string. Removing it is what makes the getter fall
  back to the default `export const properties` declared.
- **`static formAssociated` can only be checked in a browser.** Nothing in Node
  models a form, so setting it to `false` broke no test until one read the flag
  directly. Whether a `<form>` counts it as a field is checked in
  `app/routes/check.html`.
- **Nothing is hoisted out of `<script element>`, and that is the design.** The
  block is a module: what the author wrote at the top level stays at the top
  level, in the order they wrote it, and only the six reserved names are rebound
  in place. `bindElementModule` in `script.js` pads every splice with spaces, so
  a line and column in the generated module is that line and column of the .html
  file. This replaced a transitive dependency walk (`planLift`) and a per-element
  reach check, both of which existed only because a `<script>` body had four
  names injected into it that a hoisted member must not see. With no injection
  there is nothing to check: `this` is the element, and a bare `host` is a free
  name that tsc already reports.
- **`connected`, `disconnected` and `updated` are members the framework calls.**
  No class can declare them, because a class field is an own property set in the
  constructor and would shadow the prototype member `defineMembers` installed.
  So the runtime reads them through `hooks(this)`, which is the one line that
  says what shape the framework expects. `connected` and `disconnected` both run
  on every connect and disconnect rather than once, because moving an element is
  both; the `AbortSignal` is per connection, so a moved element gets a fresh one.
- **Every export in `<script element>` declares one name, and `splice` works
  back to front.** Two branches read a statement, and only one of them asked how
  many declarators it had: `export const properties = {…}, shadow = true` matched
  the flag, blanked the statement whole, and dropped `properties` in silence, so
  the element coerced no attributes and a template read the raw string. Asking
  once, before either branch, removes the question rather than answering it
  twice. `splice` used to promise length and now promises lines: `export const
  state=` is nineteen characters and `const __stateDefs = ` is twenty, so legal
  code failed to build over one character. A replacement may now be longer than
  what it replaced, which is why the cuts are applied in descending order — the
  offsets all came from the original, and rewriting front to back leaves each
  later cut off by however much the ones before it grew.
  `spec: diagnostics/export-declares-two`.
- **A prop or a state field cannot be named for a member the framework calls.**
  `defineProps` puts an accessor on the prototype where `connected` belongs, and
  `defineMembers` catches nothing, because it checks a member against what the
  element already has and there is no member here. The runtime then calls what
  the attribute holds, which is a string. `assertNoHookShadow` refuses the name
  where it is declared. `RESERVED_LIFECYCLE` is the other half of this and covers
  the `*Callback` spellings on the prototype itself.
  `spec: diagnostics/element-prop-named-for-hook`.
- **A synchronous cleanup runs synchronously, and the order depends on it.**
  `release` handed every cleanup to `Promise.resolve().then()`, so it was
  deferred by a microtask even when it was already a function. Moving an element
  is a disconnect and a connect in one task, so the first connection's cleanup
  ran *after* the second `connected` had set everything up, and tore down what it
  had just built. Nothing reported it, and no test looked until `disconnected`
  needed an order that could be written down. That order is: abort the signal,
  run what `connected` returned, then call `disconnected`. An `async connected`
  is the exception nothing can fix, because its cleanup is a promise.
- **The reserved names are not module-scope declarations.** They are rebound or
  blanked before the generated module is assembled, so `bindElementModule`
  filters them out of `declared`. Without that filter `export const
  formAssociated` collided with the module's own `formAssociated` export, which
  is the very name the block is meant to use. `spec: elements/form-associated`.

- **A light element writes; only a shadow one rebuilds.** Both react to a prop
  change. The light one updates the text and attributes already in the document
  and never replaces a child, because it does not own its children: the caller's
  slotted markup sits among them and the page's script may hold them. So an `if`
  or an `each` over a value that changes is a compile error naming `shadow`. The
  guard reads `bindings.volatile`, which is what the compiler could *not* bind:
  with a boundary the same `each` compiles to a block of its own and is written
  rather than rebuilt, so a shadow element's list is not volatile at all. Removing
  the guard failed no test until one was written for it. State is held to the same
  rule, because a volatile name is whatever the template read and not where the
  value came from. `spec: diagnostics/light-element-structural-directive`.
- **The unused-prop check reads code and skips comments, and the `[^:]` in that
  regex is doing real work.** `unusedProps` in `compiler/index.js` matches a
  declared name by word against `<style>` and `<script element>`, because a prop
  can fairly never appear in a template: `compact` drives `:host([compact])` and
  is toggled from the block. A word match is what keeps the warning quiet enough
  to leave on. Comments are cut first, since a name left in a sentence is what a
  half-done rename leaves behind most often, and counting that as a use took the
  check away from the one case it exists for. The guard is that `//` after a
  colon is a scheme: without it `url(https://x/tone.png)` reads as a CSS comment,
  which has no such thing, and the rest of that line goes with it along with any
  prop used on it. Measured across the 19 elements in this repository before and
  after: no new warning, and a synthetic prop named only in a comment goes from
  quiet to reported. `spec: diagnostics/warn-unused-prop`.
- **A light element's styles are `@scope`, and `@scope` reached the last engine
  in March 2026.** `scopeCss` in `compiler/index.js` writes the wrapper, and there
  is no fallback because there is no fallback to write: a browser skips an at-rule
  it does not know, and everything inside it. So an element in an older browser
  renders with its markup and none of its own styles, and nothing errors anywhere.
  The same rules in the app's stylesheet reach a light element, since it sits in
  the page's own DOM, and that is the answer for a site that has to go back
  further. `/docs/browsers` says this to a reader, with the dates for the other
  four platform features.
- **`@scope` made an element's style win against the page, so it sits in a
  layer.** `/docs/styles` and `adoptStyles` both say a page's rules override an
  element's, and the element's `<style>` goes before the page's for that. Then
  the styles moved into `@scope`, and when specificity is equal, scoping
  proximity decides before source order does: `:scope { color: blue }` beat a
  page's `.themed { color: green }` on the same element. Nothing outside a
  browser could see it. `styles/boundary-in-browser` found it in Chrome.
  `scopeCss` now wraps the scope in `@layer transclude`, and page CSS outside
  any layer beats a layered rule at any specificity. A layer an app declares
  after this one also beats it. `spec: styles/boundary-in-browser`.
- **Both halves fence a block. Only the shadow half compiles one.** `anchored()`
  and `standalone()` in `codegen.js` are two questions, and they were one until
  the answers had to differ. A light element is compiled as a layout, where
  `<slot>` is a compile-time hole reading `__slots`, a parameter of `render` that
  a module-scope block function would not have. So its blocks stay inline, which
  is `standalone()`. The walk that binds the nodes *after* a block still has to
  know where the block ends, and only the anchors say, which is `anchored()`.
  While the two were one, everything from the first `if` to the end of a light
  element's template was volatile, so `<p if="true">fixed</p><span>${name}</span>`
  was refused over a name the block never read.
  `spec: elements/light-block-then-binding`.
- **A `<slot>` is as wide as the caller says.** It is fenced for the reason a
  block is. A light element's slot renders what was passed to it, which is no
  nodes or twenty, and the binder counted it as one: with two nodes slotted in,
  the update wrote the element's own text into the caller's second node and left
  its own alone. Nothing failed, because no test slotted markup into an element
  that also bound something after the slot.
- **The caller sorts a light element's children into its slots.** The
  element's `<slot name>` was a hole from the start, and `emitLight` passed it
  only `default`, so every child landed in the default slot and a named one
  showed its fallback, while the docs said named slots worked. `slottedBy`
  sorts them now: `slot="x"` on a child, or a `<template slot="x">`. An
  `else` stays in its `if`'s slot, because a chain split across two would be
  two halves that each render alone, and naming another slot on it is an
  error. `spec: elements/light-slots`.
- **The tag tells a fenced hole from a bare block.** `anchoredOf` holds both, and
  a branch reaches its own part *bare*, with its directive already consumed, so a
  block's node arrives at the walk as an ordinary element and is in that set.
  `isHole` asks for `<slot>` as well. Asking the set alone steps over every shadow
  branch instead of binding it, which is 17 tests.
- **State is behavior, so it defines the element.** Nothing observes state: its
  accessor is what schedules the write, the way an attribute change does for a
  prop. So a light element that exports nothing but `state` still has to be
  registered, or `el.n = 1` sets a value no node will ever hear about. Three
  places ask that question, and `readBehavior` in the compiler is the one reader
  all three go through: `defined` in the compile, `hasScript` in the plugin and
  `upgrades` in the type extractor. The early return in `defineLight` is the
  fourth spelling and has to agree with it. `spec: elements/state-only-defines`.
- **`data()` is what a template sees, and the server has to build it too.**
  State defaults sit under the props. `shadow()` and `fragment()` rendered
  `def.coerce(props)` alone, so any template naming state wrote `undefined` into
  the page and the value only appeared once the element connected. This was wrong
  for shadow elements the whole time and nothing failed, because no test rendered
  one with state through the server. Props go on top of state in both places: put
  them the other way and the first paint disagrees with every paint after it.
  `spec: elements/state-default`.
- **Reacting costs a definition, and only a definition.** `defineLight` returns
  before registering unless there is behavior, members or form association, so
  `observedAttributes` costs a page nothing it was not already paying. No element
  on the docs site costs a client entry: the one bundle the site ships is
  `/explorer`, which has a `<script>` of its own. That sentence used to read "0
  client entries" and was true when it was written, which is the reason the count
  is a test now rather than a claim. `www/test/site.test.js` names the pages
  allowed to ship one and fails on any other, so a page that grows a bundle is a
  decision somebody made rather than a number that moved.
  `spec: elements/javascript-shipped`.

- **The dev check is synchronous, and the yield between files is why that is
  fine.** `checker.check` drives the Go compiler through `typescript/sync`, so
  a pass blocks the loop. Measured on the
  showcase: 92ms to start the compiler, 100ms for a pass over 22 files, 29ms to
  rebuild, and 26ms for the slowest single file. The `await Promise.resolve()`
  in `typeReporter`'s loop is what keeps that slowest file from sitting in front
  of a request, and it is the reason this needs no worker. The 0.785s that
  `npm run check` takes is mostly Node starting and the types file being
  written, neither of which happens here.
- **The dev check prints on a clean run, and that is not noise.** A checker that
  prints only on failure makes a run that passed and a run that never happened
  look the same. The same rule is why a missing
  TypeScript says so once at startup: `typecheck: false` is a decision somebody
  made and needs no line, and an absent optional peer is not.
- **The dev check writes no `transclude-env.d.ts`, and scheduling comes before
  the routing branch.** The file belongs to `transclude-check`. Writing it here
  would land inside `appDir`, wake Vite's watcher and schedule the run that
  wrote it. And in `bin/dev.js` the watcher's routing branch returns early for a
  plain edit, so `types?.schedule` sits above it: an edit is what types react to
  most, and scheduling after that return reported only on a file being added or
  removed.
- **`createChecker` has a `Checker` typedef because three callers hold one.**
  `bin/check.js` runs one pass and disposes, the editor server keeps one for the
  session, and the dev server reports through one in the background. Every
  member was `Function` before that, which satisfies every call and checks
  none: passing the real checker into `typeReporter` was the first thing to ask
  for a signature, and it got `Type 'Function' is not assignable`.
- **The `No-Vary-Search` guard reads a header instead of writing one, and it
  has to run at request time.** A fragment is a different body at the same path,
  so `except=()` on that header lets a cache answer `?fragment=list` with the
  whole document and a swap writes the page into the element. Neither half of
  that reports anything: both responses are a 200 with markup. It cannot be a
  compile-time refusal, because the realistic way in is a middleware in
  `app/server.js` that no page mentions, and middleware does not run during a
  build. It cannot be a boot check either, since a loader can write the header
  from `ctx.response`. So `no-vary-search.js` is a reader, called from a
  `baseApp` middleware registered ahead of the app's own, which is what lets it
  see a header that middleware set on the way out. `bin/dev.js` passes
  `fragmentParam` where it deliberately does not pass `csp`: a value that would
  break production has to break dev first, and this one costs dev nothing
  because it writes no header of its own. An unreadable value counts as hiding.
  Wrong that way is an error naming the author's own header; wrong the other way
  is the silent swap. The header is a structured-field dictionary, and the
  reader takes it member by member, as a cache does. Three regular expressions
  read it before that. They let `params;x` through, which a browser that
  shipped the older draft reads as every parameter, and refused `params=?0`,
  which hides nothing. A regeneration drill found both: `spec/DRILLS.md`.
  A second drill found three more that a cache reads differently. It decodes
  each name, so `params=("fr%61gment")` hides `?fragment=`. It ignores a
  header that does not parse, and one with `except` beside a `params` list.
  The last two are refused when they name `params` or `except`, and `PARAMS`
  passes, because it names neither.
  A third drill found that "does not parse" needs the whole grammar: the
  reader checked commas and keys, so `foo=1.2345, params=("utm_source")`
  passed, and a cache ignores it. It also refused a parameter on an item in a
  list, which the grammar allows. `no-vary-search.js` now parses all of
  RFC 9651, section 4.2.
  A fourth drill read the older draft and refused `except=("fragment")`, the
  value the refusal itself tells an author to write. Two drafts are in use, so
  a value passes only when neither hides the parameter, and the comments in
  the module say which draft reads what. It also parsed RFC 8941 and refused
  a date.
  A fifth drill refused `key-order=1, params=(…)`, which parses and which a
  cache ignores, and `main` passed it. A header a cache ignores for its shape
  now counts as one that does not parse.
  A sixth drill read the key of a member that does not parse as the grammar
  spells a key, and split only at commas outside a string. `main` read
  `params x` as the key `params x`, and let `bad(` hide the `except` after it.
  `spec: fragments/no-vary-search-hides-fragment`,
  `fragments/no-vary-search-shapes`.
- **A throw after the response exists answered with that response's headers.**
  Hono's default error handler builds its 500 with `c.text`, and the `res`
  setter copies every header of the response it replaces onto the new one. The
  `No-Vary-Search` refusal throws after `next()`, when the page already exists,
  so its 500 went out with the page's ETag, `public` caching and a
  `Content-Length` of 208 on a body of 21 bytes. `app.request()` never minds a
  wrong length, so the spec passed. Over HTTP, Node waited for the 187 bytes
  that never came, and `npm run spec:runtimes` found it. `app.onError` in
  `app.js` sets `c.res = undefined` before it answers. `internalError` returns
  a new `Response` instead of `c.text`, because `c.text` builds on the headers a
  render prepared before its body existed. An `HTTPException`, such as CSRF's
  403, still answers itself, as Hono's own handler let it. `internalError`
  writes `nosniff` itself too: a reused `Response` fails inside the `nosniff`
  middleware, where `c.header` copies a body already read and throws, so that
  500 went out without it.
  `spec: fragments/no-vary-search-hides-fragment`.
- **`baseApp` refuses an option it does not know.** `dev.js` passed `publicRoot`
  to a function that takes `publicFiles`, so dev served no public files at all
  while production served them. The only sign was a Vite warning about one of the
  three files. Two guards now: the unknown key throws, and a test reads both
  servers' source for `publicFiles` and `serveStatic`, because leaving the key out
  entirely is still legal.
- **Nothing here may import upward.** No `../../` and no `transclude.config.js`.
  Both were everywhere before:
  six files imported the config by relative path and four worked out the root as
  two directories up from themselves. That is true only while the package sits
  inside the app. Installed, two directories up is another package.
  `portable.test.js` checks module specifiers only, because `cookies.js` names the
  config file in an error message and should. A test that starts needing an app is
  the same boundary breaking from the other side: `production.js` loads whatever
  project it runs in, so its test writes a config into a temp directory.
- **An app has one port, and `PORT` beats the config.** `portOf` in `project.js`
  is the only answer, shared by `dev.js` and `production.js`, so dev and
  production listen on the same place rather than two. The default was 3000 and
  5173, which are the two most crowded ports on a developer's machine: a Next.js
  server someone else started answers on 3000 happily and looks exactly like
  yours. `PORT=` in a `.env` file reads as an empty string and `Number('')` is 0,
  which binds to whatever the OS hands out, so the value is checked rather than
  coerced.
- **A bin needs `#!/usr/bin/env node`.** Without it npm's `node_modules/.bin` entry
  is handed to the shell, which reads `import fs from 'node:fs';` as a command and
  hangs with no output. It only shows up once the bins are run as bins, which is
  what turning the directory into a package does.
- **A rename has to cover `dataset.x` as well as `data-x`.** `data-hf` became
  `data-transclude` everywhere and `s.dataset.hf` in `check.html` did not, so
  `adoptStyles` looked fine and one browser check failed. Nothing in Node models
  `dataset`, so the whole Node suite passed. The browser checks caught it.
- **Check that the listener is yours before believing a server test.** Three wrong
  diagnoses so far. "Something is listening on :1961" is not the check. A server
  someone else started, including the person you are helping, in their own browser,
  answers happily and serves an old `dist`, while your own `npm start` dies with
  `EADDRINUSE` into a log you did not read. Kill the port, wait for it to free,
  start, then confirm the listener is younger than the build:

  ```sh
  pid=$(lsof -nP -iTCP:1961 -sTCP:LISTEN -t); [ -n "$pid" ] && kill $pid
  for i in $(seq 20); do lsof -nP -iTCP:1961 -sTCP:LISTEN -t >/dev/null || break; sleep 0.5; done
  # start it, then:
  ps -o lstart= -p "$(lsof -nP -iTCP:1961 -sTCP:LISTEN -t)"   # vs. stat -f %Sm dist/server/entry.js
  grep -c EADDRINUSE <the server log>                          # must be 0
  ```
- **`<style data-transclude="tag">` in `<head>` is an agreement, not decoration.** It is
  the only record of which light elements the document already has styles for, and
  `adoptStyles` reads it with exactly that selector before adding any. Change how
  `renderDocument` writes it without changing the selector and a swapped-in light element
  quietly gets a second copy of its rules. `data-transclude-page` marks the page's own
  block, which is where an adopted one is inserted before. Appending would let an
  element override the page.
- **`define()` is transitive, and it is safe to call twice.** Both matter. An
  element found by the watcher has only itself to start from, and whatever it
  paints into a shadow root is out of reach of anything watching the document, so a
  module's `define` calls its children's. The `__defined` flag stops a cycle,
  because an element may render itself.
- **The swap watcher is opt-in, and used to follow `fragmentParam`.** Any app
  that could serve a fragment paid for the script whether or not a swap ever
  brought in an element, which is most of them: a page that renders its own
  elements defines them without it. `watchElements` in the config, off by
  default. The starter went from three client entries to none.
  `spec: fragments/watch-elements`, `spec: routing/index-page`.
- **A listener on `document` outlives the element that added it.** One on the
  element is collected with it, so it needs nothing; one on `document`,
  `window` or `globalThis` holds its closure forever and every element after it
  adds another. `warnUnsignaled` in `script.js` reports a missing `signal` for
  those targets only. A boolean third argument is `capture` and counts as
  missing; a variable is left alone, because guessing would make the warning
  something to switch off. `spec: diagnostics/warn-document-listener`.
- **A warning prints once per version of a file, not once per compile.** The
  build compiles an element that ships JavaScript twice, for the client and
  for the server, and each compile printed the element's warnings, so every
  one appeared twice. `report` in `plugin.js` keeps the source it last printed
  for each file and skips the same source. The record is at module scope
  because `bin/build.js` makes two instances of the plugin in one process. It
  is not keyed on the build: an element only the client entry reaches, with
  `watchElements` on, compiles in the client build alone, and an element with
  no behavior in the server build alone. An edit changes the source, so the dev
  server prints again. `spec: diagnostics/warn-document-listener`.
- **One rule decides who ships a client entry, in `clientManifest`.** The dev
  server and the build both read `client.needed`. They each had their own copy of
  that condition once, and only one got updated, so dev served a page with no entry
  while the build gave it one.
- **The two element classes are duplicated on purpose, and a test holds them
  together.** `defineLight` and `defineComponent` each carry their own
  `schedule`, `updateComplete`, `reportFormValue`, `#data`, `#snapshot` and the
  rest: nine methods that are identical today. A shared base class would put
  indirection into the one file that ships to a browser, so the copies stay and
  a test compares them instead. Only `connectedCallback` and `#apply` may
  differ, and those two *are* the difference between the halves: a light element
  writes into nodes that are already there, a shadow one may rebuild. Changing
  one half's `schedule` and not the other fails that test even when the change
  behaves identically. Measured before deciding again: one class with two
  `if (shadow)` branches is 1.2 KB smaller minified and 46 bytes smaller over
  brotli, out of 4.2 KB. The compression already folds the copy, so the wire
  gains nothing worth the indirection.
- **A test that loops over the thing it checks proves nothing.** The list of void
  elements moved into `html.js`, and a test walked `VOID` asserting each one
  emits without a closing tag. Deleting `br` from the set passed: the loop just
  had one fewer thing to check. The tags are written out in the test now and a
  second test says the two lists match, so removing one from either side fails.
  The same shape caught it the first time: before any of this, only `input` and
  `meta` were covered, and only because other tests happened to use them.
- **The compiler leaves `>` in an attribute and escapes it in text.** Both are
  correct, and the difference is why `mergeHead` has to be quote-aware. The
  runtime escapes it in both, so an interpolated value and a static one are
  spelled differently and parse the same. That is deliberate: the runtime ships
  to a browser and must not import from the compiler. `escapeAttr` and
  `escapeText` live in `compiler/html.js`; the runtime's are its own.
- **A `<pre>` or a `<textarea>` lost the newline its content began with.** A
  browser drops the first newline after either start tag. `emitElement` wrote
  the start tag and then the content, so `<pre>\n\ntext</pre>` in the source,
  whose content begins with a newline, reached the browser as `text`. A `${}`
  whose value began with a newline lost it the same way. No test saw it, because
  a test compares the string the server wrote, and the string was right until a
  parser read it. `EATS_NEWLINE` in `html.js` names the three elements, and a
  newline follows each start tag of one, for the browser to drop. The `escaping`
  property in `security/escaping-generated` found it with the value `"\n"`.
  `spec: routing/leading-newline-kept`.
- **An action runs after the region is known to exist.** `POST ?fragment=nope`
  used to change data and then 404. Anything that can refuse a request has to
  refuse it before `runAction`, not after. `hasRegion` is that check, in both
  servers. `spec: fragments/post-unknown-name`.
- **A layout guard is one of the things that can refuse a request, and it did
  not.** The same rule as above, missed for the case that matters most. A layout
  loader returning a `Response` stopped the render, and the render is after the
  action, so a signed-out `POST` reached the handler, mutated, and then met the
  guard on the way out. The response was the guard's redirect either way, so the
  hole was invisible from outside: a test asserting `303 → /login` passed, and so
  did the logs. `runGuards` walks `page.layouts` before `runAction` in both
  servers, throws the data away, and lets `renderRoute` load the chain again, so
  the render sees what the action did rather than what was true before it. That
  is a second run of every layout loader on an action request, on purpose.
  `examples/auth` could not catch this because every page under its guard was
  read-only; it has a `POST` under there now, and the test asserts nothing
  changed rather than asserting the status, which was never wrong.
  `spec: layouts/guard-action`.
- **`transclude-env.d.ts` has to compile, and one flag is why nobody saw that it
  did not.** Every context type named `__Cookies` and the file declared it
  nowhere, in every project, from the first `npm run check`. A `.d.ts` is the one
  kind of file `skipLibCheck` skips: `bin/check.js` passed that option to the
  program written to catch exactly this, and a `jsconfig.json` *implies* it,
  along with `allowJs` and `maxNodeModuleJsDepth: 2`, so an editor said nothing
  either. Two skips, one flag, and the guard's own comment says a bad identifier
  must not ship silently. `ambient.js` now holds `__Cookies`, `__CookieOptions`
  and `__Shape` once, as TypeScript text that the shim wraps in JSDoc and the
  emitted file declares. Declaring only what the body mentions has to close over
  what it adds, or `__Cookies` arrives and `__CookieOptions` does not, which is
  the same bug one level down. A type the *app* wrote is a second problem: tsc
  prints a bare name that means something in the file it came from and nothing
  in the emitted one, so `UseFullyQualifiedType` says which file, `InTypeAlias`
  expands it, and the file carries a copy. An import would not work, because a
  `@typedef` written in an `.html` file has no module to be imported from.
- **A project needs no `vite.config.js`, so both bins register the compiler
  themselves.** `dev.js` did not: it passed no plugins at all and took the whole
  compiler from the app's own config file, so an app without one answered every
  page with 500 and `Failed to load url virtual:transclude-page/index` while the
  build carried on working, because `build.js` already passed it. Vite merges the
  two plugin lists rather than deduping, so an app that keeps `transclude(config)`
  in a file of its own registers a second one, and the app's is ordered first and
  wins. That one is built from the raw config rather than from what `loadProject`
  filled in, which held only because the factory carries its own copy of four of
  those defaults. A duplicate is inert now: it would scan the app again and add a
  second dev watcher, and one edit then reloads the browser twice. `api` is the
  only part of a plugin Vite keeps by reference when it copies one, which is how
  an instance knows whether it is the first.
- **A page's handlers are verb exports, the same as an endpoint's.** `export
  const POST`, and the same for PUT, PATCH and DELETE. They used to be an
  `actions` object, because `export const delete` is a syntax error and an object
  key is not, but `export const DELETE` is legal and endpoints already relied on
  that. `assertNoActionsObject` refuses a leftover `actions` export, because
  nothing reads one now and a page that kept it would answer 405 to every form
  and say nothing about why. The shim types each handler's `ctx` from the same
  route context as the loader, and adds `{ request: Request }`: the request is
  null only while prerendering, and prerendering never runs an action.
  `spec: forms/verbs`.
- **A verb is a name on a list, not a shape.** Both shims key on the methods the
  router really dispatches: `ACTION_METHODS` from `document.js` for a page,
  `ENDPOINT_METHODS` from `server.js` for an endpoint. The endpoint rule was
  `/^[A-Z]+$/`, so `export const LIMIT = 10` beside a handler was held to
  `Response | Promise<Response>` and reported as an error about correct code. The
  test meant to cover that used a lowercase helper, which the old rule already
  allowed, so it passed for as long as it was wrong. `runEndpoint` checks
  membership as well as shape: `mod.HELPERS` may well be a function, and a request
  naming it would otherwise reach it. `spec: endpoints/verb-not-a-handler`.
- **`ctx.response` is shared by reference, and has to be.** Loaders are called with
  `{ ...ctx, layout }`, so `ctx.status = 404` would be written to a copy nobody
  reads. `responseOf()` returns the one object every loader in the chain and the
  server all hold, which is why changing it works at all.
  `spec: layouts/layout-status`.
- **A loader returning a `Response` answers the request and skips the render.** It
  is the same rule an action already had, so there is one rule rather than two.
  When a layout does it, nothing below it runs, which is what makes a login
  redirect a layout's job. `spec: routing/loader-response`.
- **`serve.js` registers every route, not just `manifest.dynamic`.** A prerendered
  URL is answered by the static handler before it gets there. What gets there is a
  URL the pattern matches but `paths` never listed. Leaving those to the not-found
  handler is what made dev answer 200 with the page's own "not found" body while
  production answered the 404 page. Different status and different body.
  `spec: routing/unlisted-param`.
- **The order middleware is registered in is the behavior, so it lives in one
  function.** `baseApp` registers, in this order: the trailing-slash redirect,
  CSRF, `app/server.js`, the public-file handler, and then whatever routes the
  caller adds. Every position does a job. The redirect is first because it cleans
  up the URL everything else reads. `app/server.js` comes before anything that
  serves bytes, so a guard can cover prerendered pages and public files. Public
  files come before the route table, so a real file beats a `[...path]` catch-all.
  Both servers call the same builder, so there is no second copy of that order to
  get wrong. `spec: middleware/order`.
- **Vite needs the http server, so the server is built first.** In middleware
  mode with no `hmr` option Vite starts its own WebSocket on port 24678, the
  browser refuses that socket as cross-origin, and nothing is ever delivered. The
  watcher still works and the terminal still prints `hmr update`, so the only
  place the failure shows is the browser, where `[vite] connecting...` is never
  followed by `connected.` and every edit needs a manual reload. `hmr: { server }`
  puts the socket on the page's own origin. With it, a CSS edit hot-updates and a
  page, element or layout edit reloads the tab, all from Vite.
- **Invalidate before `ssrLoadModule` in dev.** The file watcher and Vite's own
  invalidation are separate handlers on the same event, so loading first hands back
  the module as it was. Measured: the first edit to `app/server.js` was ignored and
  the second appeared to work.
- **`strict: false` and `trimTrailingSlash` exclude each other.** The loose router
  strips the slash from `c.req.path` before any middleware runs, so the redirect can
  never fire. Measured. `trailingSlash` is therefore one config key that sets both.
  `'never'` is strict routing plus a 301. `'ignore'` is the loose router and two
  URLs for one page. `alwaysRedirect: true` matters: without it Hono only redirects
  a request that already 404'd, and `/docs/:path{.+}` answers `/docs/intro/` as
  `intro/` with a 200 first. `spec: routing/trailing-slash-catch-all`.
- **`publicDir` is relative to `appDir`, like every other directory key.** It
  landed at the project root first, which put the one directory of site content
  outside the boundary the config's own opening line draws. A favicon in
  `app/public/`, which is where it belongs, was not served and nothing said so.
  `spec: config/dirs-renamed`.
- **The public copy skips what an operating system left there.** `.DS_Store` was
  copied into the build and served: `/.DS_Store` answered 200 on the docs site
  and lists every file beside it. Being in `.gitignore` does nothing about this,
  which is the trap: the build reads the directory, not the index. Dotfiles are
  not skipped wholesale, because `.well-known` is a directory people mean to
  publish, so the filter names the three files nobody ever puts there on purpose.
  `spec: production/public-junk`.
- **`app/public/` is copied to `dist/public`, and Vite's own `publicDir` is off.**
  Left on, Vite serves it in dev ahead of Hono and copies it into both the client
  and SSR outputs, and production served none of it. Dev 200, prod 404. Both
  servers now mount the same Hono `serveStatic`. Only the root differs, and
  production's is under `dist` so the stale-build warning stays true.
  `spec: production/public-files`.
- **A public file's validator is its size and mtime, not a hash of it.** These
  went out with `Last-Modified` and nothing else, so a browser guessed how long
  to hold a favicon. Hashing is what the in-memory cache does and is wrong here:
  a video would be read in full to answer a request for its first megabyte.
  Weak on purpose, because a size and a second can collide. `serveStatic` reads
  no request condition, so the 304 is done around it in `public-files.js`, which
  both Node servers now share. `spec: production/public-validator`.
- **A `serveStatic` wrapper has to return what it was given.** A range is
  answered by *returning* a Response rather than by setting `c.res`, so a wrapper
  that awaits and returns nothing leaves the context unfinalized and every Range
  request becomes a 500 saying "Context is not finalized". Nothing in the suite
  caught it, so the public-file tests run against a real listener on a port the
  OS picks. `spec: production/public-files`.
- **A cache store may answer with a promise.** `/docs/production` offers
  `cache` as the way several servers share held pages, and a store they share
  is across a network. `src/cache.js` read `store.get` without `await`, so the
  promise itself was taken for a hit: the first request answered 500 reading
  `html` off it, and every one after rendered again with nothing held. Every
  store call is awaited now. A read reaches its render a turn later than it
  did, which is why the cache tests that move the clock give each read a turn
  first. `spec: production/cache-store-async`.
- **A header set in `onFound` lands only under `serve`.** `serveStatic` builds
  the Response it returns before it calls `onFound`. `@hono/node-server`'s
  `serve` replaces the global `Response`, and under it a header set on the
  context afterwards still reaches that Response. Without it, through
  `app.request()`, it does not. So a real server sent `text/vtt` and an app's
  own test of the same file saw `application/octet-stream`. `public-files.js`
  sets the validator, the cache rule and the type on the returned Response
  itself. `test/public-files-in-process.test.js` asks through `app.request()`
  and must never load `serve`, or it passes for the wrong reason.
  `spec: production/public-files`.
- **One table says what a file is, and there were three.** `static-cache.js` had
  thirteen types, `bin/build.js` had eleven, and public files on Node took
  whatever Hono's own table said, which has no `.m4a`, `.wav`, `.mov` or `.vtt`.
  So an audio file in `app/public/` went out as `application/octet-stream`, and
  `nosniff` is on every response, which means the browser was forbidden to look
  at the bytes and find the AAC it would otherwise have played. It did not play
  badly. It did not play. `.mp3` was the worse half of it: `audio/mpeg` on Node
  and `application/octet-stream` on workerd, one app, two deployments, two
  answers. `src/mime.js` is the one answer now, and it imports nothing so the
  build, both servers and anything later can all reach it. Four things hold it
  up. It is a superset of Hono's table, asserted against `hono/utils/mime`,
  because `public-files.js` writes its own type over the one `serveStatic`
  already set and an extension Hono knows and we do not would go backwards.
  `serveStatic` hands `onFound` the `.br` twin it chose, so `page.css.br` is
  typed past that suffix, and only when the `Content-Encoding` it set says a
  twin was chosen: a `backup.tar.gz` nobody compressed is a download and stays
  `application/gzip`. The lookup is `Object.hasOwn`, because the name comes off
  a URL and `/x.constructor` otherwise finds a function on `Object.prototype`
  and sends its source as a content type. And the build prints the kinds of
  public file it has no type for, the way it prints a draft it skipped, since
  the alternative is a file that silently cannot be used. The fix for a wrong
  type is the right type; `nosniff` is not the thing to reconsider.
  `spec: production/public-type-prototype`.
- **Public files are served by Hono, build output by the in-memory cache.** These
  are different on purpose. Build output is small, used often and never changes, and
  gets a strong ETag for each encoding. Public files belong to the author, can be
  large, and can be media. Media needs byte ranges, and the in-memory path answers
  200 where a 206 was asked for. `spec: production/public-files`.
- **A release tag is written `--cleanup=verbatim`, or markdown loses its
  headings.** The notes live in the annotated tag and `publish.yml` makes the
  release page out of them, so the tag is the only copy. git's default cleanup
  treats a line beginning with `#` as a comment and drops it, which deletes every
  markdown heading and leaves the paragraphs that were under them. Nothing
  errors, the page is just missing its structure, and a tag is immutable by the
  time anyone reads it. `test/release.test.js` runs the default against real git
  first, so the day that stops being true the flag stops being justified.
- **The `release` job's checkout is not shallow.** `%(contents)` reads the tag
  object, and a shallow checkout of a tag gives the commit without it. The notes
  come back empty and the release page is blank, which looks like the notes were
  never written. `fetch-depth: 0` and `fetch-tags` are set on that job and no
  other. The other two read files rather than tag objects and stay shallow.
- **One job in `publish.yml` holds `id-token: write`, and it installs nothing.**
  That permission mints the identity npm accepts in place of a token, so
  everything running beside it can publish. The tests install the framework, the
  demo and the site, which is hundreds of packages that would each get the same
  reach. So `test` installs and holds no identity, `publish` holds the identity
  and runs `npm stage publish` against a tree it never ran an install into, and
  `release` writes the page with `contents: write`. Merging any two of them back
  together undoes the whole arrangement, and nothing would fail to warn you.
- **`stage publish` stages, and a human publishes.** Both packages deny plain
  `npm publish` at the registry, so a green run does not put a version on npm. It
  waits in Staged Packages until someone approves it with their second factor.
  The release page goes up before that approval, so for as long as it takes to
  press the button GitHub names a version the registry does not serve.
- **A repeated `view-transition-name` is a compile error, because the browser's
  answer is silence.** The name has to be unique in the document, and a browser
  that finds two runs no transition rather than reporting one. `emitAttrs` checks
  it whenever `this.loops` is non-empty, which covers the element carrying `each`
  and everything inside it, because `emitEach` pushes the loop before emitting
  the element. Only the `style` attribute: a name from a class lives in a
  stylesheet this compiler never reads, so the check is the spelling everyone
  writes rather than every spelling there is. `none` is allowed, being the one
  value two elements can share.
  `spec: diagnostics/view-transition-name-repeated`.
- **A rule nothing checks is a rule that drifts, and spelling was the proof.**
  `design/voice.md` asked for American spelling from the day it was written, and
  56 British ones accumulated across 18 files: a comment, the README built from
  it, and the docs page about it disagreed with each other. Nobody was wrong on
  purpose. `test/spelling.test.js` walks what `git ls-files` lists, so it covers
  the examples and the site as well as the package, and needs no app to do it.
  The words are in `scripts/spelling.js` rather than in the test, because
  `.claude/settings.json` runs the same file as a `PostToolUse` hook and two
  copies of one word list is the failure this repository has already had twice.
  Three exclusions, each found by running it rather than by reasoning: a vendored
  `.min.js`, the module `scripts/source-data.js` generates, and the lockfiles,
  where npm records what somebody else called their package. `scripts/spelling.js`
  excludes itself for the same reason the first run after committing it failed.
- **A template file whose name starts with `_` becomes a dot on scaffold.**
  `_gitignore` and `_vscode/` are both spelled that way because a tool that
  finds the real name acts on it: git and npm apply a `.gitignore` wherever they
  see one, and editor tooling reads a `.vscode` as a project. Only the first
  segment is rewritten, so a `_partial.html` inside a directory keeps its name.
- **The editor's built-in HTML validation misreads every element with props and
  state.** The script blocks in one `.html` file are separate modules and it
  reads them as one, so two `export default` blocks become "A module cannot have
  multiple default exports". The file is right. `html.validate.scripts: false`
  is in this repository's `.vscode/settings.json` and is scaffolded into new
  projects, because `transclude-check` and the language server in `editor/` are
  the two things that read these files the way the compiler does.
- **The extension looked for a package that does not exist.** Its server lookup
  said `node_modules/transclude/editor/server.js`, and the package is
  `@transclude/core`, so the server was found only inside this repository,
  through the fallback, and the extension worked for exactly the people who did
  not need it. Nothing errored anywhere: a lookup that finds nothing is an
  extension that quietly does nothing. `test/editor.test.js` pins the path to
  the name in `package.json`, and pins `editor/server.js` into the publish list,
  which is the same failure from the other side. To package it:
  `cd editor/vscode && npm install && npm run package`. `publish.yml` runs that
  on a tag and attaches the `.vsix` to the release page, so installing it is a
  download and `code --install-extension` rather than a clone and a toolchain.
  It does not update itself, which is the whole difference between that and a
  marketplace. Listing it there needs a publisher whose id matches `publisher`
  in the extension's `package.json` and a long-lived token, which is why it is
  not done from CI; `npx ovsx publish` covers Open VSX, and Cursor, VSCodium and
  Windsurf read that one rather than Microsoft's. `test/editor.test.js` pins the
  script, the version and the filename to each other: three files have to agree
  for the upload to carry anything, and a rename in one says so only in a job
  nobody reads until a release.
- **A release page here is immutable, so an asset goes up with it or not at
  all.** `gh release upload` against one that already exists is a 422. That is
  how `v1.0.0-rc.1` shipped a page whose own notes said the extension was
  attached below it: the vsix had built and had nowhere to go. `publish.yml`
  builds it *before* the page now and passes the file to `gh release create`.
  That ordering is the opposite of what it wants for a different reason — a
  registry blip in `npm ci` must not cost the notes — so the build is allowed to
  fail, the page goes up either way, and the step exits 1 afterwards. A release
  with no extension on it is red rather than quiet.

  There is no repair. Deleting the page and making another for the same tag
  looks like the obvious fix and is not available: a tag whose release was
  immutable is refused a second one, so the delete is the end of it. That was
  learned by doing it. `gh release edit` does work, which is how `v1.0.0-rc.2`
  got its prerelease flag after the fact. Prefer it to anything that deletes.

  Deleting the *tag* afterwards does not free the name either. GitHub keeps
  refusing a release for it, while `assertUntagged` in `bin/release.js` sees no
  tag and lets the version be cut again — so a re-run stages both packages to
  npm and then fails at the page, which is the worst order for that to happen
  in. A withdrawn version is spent. Take the next one.
- **A candidate has to be marked a prerelease twice.** `publish.yml` stages a
  suffixed version to npm's `next` tag, which VERSIONING promises, and GitHub
  knows nothing about that: without `--prerelease` the page shows as the latest
  release above the last real one. The tag carrying a `-` is what decides both.
- **`npm run check:src` was red for 476 errors, and nothing ran it.** The script
  existed, the framework type checks its own JSDoc through it, and no job called
  it, so the count only ever went up. Nearly all of them were one shape: a
  parameter documented `@param {object}`, which says opaque rather than a shape,
  so every read of a field on it is an error. It is zero now, and
  `test/typed.test.js` fails on the first one that comes back.

  What fixed it was not an annotation per function. It was a name for each thing
  that gets passed around, written once where the thing lives, and then used.
  `Config` in `src/defaults.js` was the model: `app.js` read fifty-four keys off
  an `{object}`, and that same table is one `VERSIONING.md` calls settled, so the
  type and the promise are one list. The rest followed the same rule.

  | | |
  | --- | --- |
  | `Config` | `src/defaults.js` |
  | `Manifest`, `BuiltRoute`, `PluginManifest`, `ManifestRoute`, `Route`, `Segment` | `src/routes.js` |
  | `Ctx`, `PageModule`, `RenderOptions` | `src/document.js` |
  | `Definition`, `Block`, `Part`, `BlockState`, `KeyedEntry` | `src/runtime/index.js` |
  | `ParsedNode` | `src/compiler/html.js` |
  | `AcornNode`, `ElementModule` | `src/compiler/script.js` |
  | `Fragment`, `Lines` | `src/compiler/codegen.js` |
  | `Blocks`, `HeadBlock` | `src/compiler/index.js` |
  | `Entry`, `ByteStore`, `Store` | `src/static-cache.js` |
  | `CacheStore`, `CacheEntry`, `Window` | `src/cache.js` |
  | `Indexed` | `src/extract.js` |
  | `ProxyConfig`, `Held`, `DocumentStore` | `src/proxy.js` |
  | `FeedConfig`, `FeedItem` | `src/feed.js` |
  | `SitemapConfig` | `src/sitemap.js` |
  | `ElementTypes`, `RouteTypes` | `src/compiler/types.js` |
  | `Chunk` | `src/compiler/shim.js` |
  | `Encoded` | `src/worker.js` |

  Two are permissive on purpose. `ParsedNode` and `AcornNode` have one required
  field and everything else optional, because both walks read across a
  discriminated union and have already established which kind they hold. Naming
  the real union would mean narrowing at every read, in trees these files know
  the shape of.

  `ManifestRoute` and `BuiltRoute` look like one thing twice, and the reason is
  `client`. In the plugin's manifest it is what the route needs: its tags, and
  whether it has a script. In `dist/routes.json` it is the hashed URL the build
  wrote. Same field, two answers, because each manifest answers the question its
  own reader asks.

  Write a type from the call site, not from memory. The first `Config` said
  `onError` takes one argument and the code passes two, and the checker caught
  the annotation rather than the call. Several `@returns` were simply wrong:
  `absoluteFrom` was documented as returning a `URL` and returns a function,
  `windowOf` as returning a number and returns an object or null, `assertModule`
  as returning void and returns a string. Each was a sentence written from
  memory about code somebody had just finished.
- **`return` and a block comment holding a newline is `return;`.** Writing
  `return /** @type {…} */ (value);` with the cast wrapped across two lines puts
  a line terminator between `return` and its operand, ASI closes the statement,
  and `refuseMovedAPI` came back `undefined`. The checker then failed to
  destructure its own module at import, on the next line. Keep a cast on one
  line, or name the value first and return the name.
- **A refusal knew where it was and could not say.** Every `CompileError` is
  raised with a parse5 node, so every one has a line and a column. Only the line
  was read, and it was appended to the message as `(line 84)`. That tells a
  reader which row to open; it does not tell them which of the four elements on
  it. `CompileError` carries `column` now, `frameOf` in `codegen.js` draws the
  two lines either side with a caret, and `src/plugin.js` attaches `loc` and
  `frame` to anything it catches — the shape Vite already renders, in the
  overlay and in the terminal, so no reporter had to be written.
  Attached in the plugin rather than in the error, because the compiler is
  handed a source and never a path: the file name lives where the read happened.
  A `ScriptError`, from a script block, was left out of this and printed a bare
  `index.html <script server>`. It carries the line of the statement when it
  knows one, and the plugin gives every compile error its file as `id`, so a
  refusal with no line still names a path an editor opens.
  `spec: diagnostics/script-syntax-error`.
- **The promise nothing pinned was the API itself.** The docs said the config
  keys and the loader context are settled and that tests pin both to the code,
  and both were true. The `exports` map was neither: a subpath could be renamed
  in a manifest edit and nothing would read it as the major it is.
  `test/package.test.js` holds the list now, and it fails in both directions —
  a name gone is a major, a name added is a minor to acknowledge.
  `VERSIONING.md` is the policy, and it is the only copy: the site's decisions
  page links to it rather than restating it, because a promise kept in two
  places gets made twice and differently. A test checks that the tests it names
  still exist, since a policy naming a guarantee nothing keeps is worse than one
  that claims nothing.
- **Nine refusals said `region`, a word no page of the documentation
  contains.** `design/voice.md` spends its jargon on three words and `fragment`
  is one; `region` is what the compiler calls the same thing inside itself. The
  site has checked its own prose for the word since the day it leaked in there,
  and that check says "only what a reader sees is checked" and then reads prose
  alone. A refusal is read too. So a reader learned `fragment` from every page,
  wrote a bad one, and was told about regions. One of the nine was written while
  improving that same message two passes earlier, which is how quietly it
  spreads. `test/spelling.test.js` holds the rule now, for the compiler and for
  `src/`, and it parses rather than greps: `export const regions` is generated
  code inside a template literal and `this.regions` is a field, so reading only
  what is handed to an `Error` says exactly the rule. Identifiers keep their own
  names, which is what the site's check already allowed.
  `spec: diagnostics/fragment-without-id`.
- **A docs sample was wrong for as long as it had existed, and nothing read
  it.** `/docs/includes` showed three refusals in one block, and two of the
  three were written `<transclude src="…">` with no closing tag. That is refused
  on its own and earlier, so the reader got "`<transclude>` is never closed"
  rather than the sentence in the comment beside it, and the block taught a
  spelling the compiler rejects. `site.test.js` puts every markup sample on the
  site through the compiler now, with the three that teach a rule by breaking it
  named. Two things it needed on the way: samples are read out of the built
  pages, because in the source they are template literals inside a loader; and
  the highlighter's entities have to be decoded in one pass over every
  reference, since a list of the six that came to mind missed `&#x26;` and `&&`
  read back as `&#x26;&#x26;` and would not parse.
- **Five of the seven mistakes a beginner makes compiled silently.** Run them
  through and only two were caught: `each="note in notes"` and a `fragment` with
  no id. The other five said nothing, and the worst was a `<script server>` that
  exports nothing. Somebody writes `const notes = [...]` there and expects the
  markup to see the name, because that is Svelte's rule; here the page compiles,
  the interpolation reads undefined, and a blank spot is the only clue.
  `exportsNothing` warns on it now, for pages and for layouts. A warning and not
  a refusal: a block exporting only `POST` is a page that takes a form and reads
  no data, which is why the check reads `exports` and not the default alone, and
  top-level code with a side effect and nothing to export is rare but real.
  `{{ name }}` and `v-if` still compile silently and should: the first is
  legitimate text, and this site's own pages write it.
  `spec: diagnostics/warn-server-exports-nothing`.
- **The expression error described jsep's grammar, not this one.**
  `${items.map((i) => i.name)}` came back "Expected comma at character 12", which
  sends a reader hunting a comma instead of telling them arrow functions are not
  in the language. `await` and a backtick read just as badly, and those three are
  what somebody reaches for first. `badExpression` keeps the parser's sentence,
  because it carries the position, and names the rule after it. The rule was
  already written down on `/docs/decisions`, which is the page explaining why it
  is small, and nowhere near where `${}` is taught. `/docs/routing` states it now
  and links there for the reason. `spec: diagnostics/expression-malformed`.
- **The config table was pinned by its defaults and not by its types.** Two
  tests read `DEFAULTS`: one asserts an empty config derives it, and the site's
  own compares it against the documented table. Neither read the `Config`
  typedef above it, and that is the half that ships. `tsconfig.types.json` emits
  it to `types/api/defaults.d.ts`, so the union is what an app's editor
  believes. `trailingSlash` named `'never'|'always'|'ignore'` from the first
  commit and nothing ever implemented the middle one: `baseApp` threw on it,
  `test/server.test.js` asserted the throw, `/docs/config` listed two values,
  and every generated project was told there were three. `csrf` and
  `fragmentParam` had drifted the other way, and the runtime took more than the
  type admitted — an object and a `null`, both documented — so an app writing
  what the docs said got a red line from its editor instead.
  `test/defaults.test.js` reads the union out of the source now and hands
  `baseApp` every value it names, which is the shape the context check two
  hundred lines up already had.
- **The type printer is a dependency, and now there is a canary for it.**
  `src/typecheck.js` drives `typescript/sync` and says in its own comments what
  it cannot defend against: a flag that is renamed ORs into TYPE_FORMAT as
  `undefined`, and types print differently with nothing failing.
  `refuseMovedAPI` catches a gone subpath or a missing enum, which is the loud
  half. `test/typecheck.test.js` now pins the exact strings the printer returns
  for a fixed element: an alias printed by name rather than expanded, and the
  definition `describe` collects for it. If TypeScript renders a type
  differently the test says so, instead of the difference reaching
  `transclude-env.d.ts` and reading as the author's mistake.
- **A guard that exits first hides everything behind it.** `bin/check.js` writes
  `transclude-env.d.ts`, hands it to `checkAlone`, and exits on a bad
  identifier before it checks a single page. That guard is right: nothing
  downstream reads that file, so a bad name would otherwise ship in silence.
  What it also does is stop the run, and the showcase sat behind it for a day.
  A migration dropped two `@typedef` blocks out of `card-list.html`, so `Person`
  resolved to nothing, so the guard fired, so the twenty-two pages after it were
  never checked. Four unrelated errors in `tag-picker.html` were sitting there
  the whole time. Nothing noticed, because no job ran an example's `check` —
  `ci.yml` built them and ran their tests, and that was all. It runs their
  checks now.
  Read the failure as "the run stopped here", not as "this is the error". The
  first thing to do with a `checkAlone` refusal is fix the name and run it
  again, because what comes back the second time is the real list.
- **The canary for the next TypeScript ran on the pinned one.** CI installed
  `typescript@next` in the showcase, printed that version and ran the
  showcase's check. The showcase links to this package, Node resolves a link to
  where it points, and the checker loaded the root's 7.0.2. So the job passed
  whatever TypeScript had shipped, and 7.1 reached new projects with nothing red
  here. The job installs at the root now, and prints the version by
  resolving it from `typecheck.js` rather than from the directory it installed
  into.
- **The first thing `typescript-next` reported was not about TypeScript.** It
  went red on `7.1.0-dev`, and the reading that suggests itself is that the
  printer moved: the checker drives `typescript/unstable/sync`, `refuseMovedAPI`
  cannot see a printer that spells a type differently, and the failure was a
  type name the generated file could not resolve. Every part of that is true and
  it was still the wrong answer. The same failure reproduced on 7.0.2, and on
  v0.19.0 and v0.18.1 before that. It was the dropped `@typedef` above, and the
  job was the first thing that had ever run that check.
  Establish the baseline before believing a new tool's first finding. Running it
  on the pinned version costs one command, and it is the difference between
  "the new thing broke it" and "the new thing found it".
- **`npm test` reports `src/runtime/index.js` at 43%, and the number is an
  artifact.** `withDom` in `test/element.test.js` imports the runtime as
  `../src/runtime/index.js?${random}`, so nothing leaks between cases. Node's
  coverage does not attribute a query-string import back to the file, and the
  element tests do drive the real element class. Read the 43% as "not measured
  here", never as "not covered". Anyone tempted to raise it should check what a
  test imports before writing one.
- **Sixty-one passing checks were the whole of what anybody knew.** What a fake
  DOM cannot answer is the part that needs a real one: `attachShadow`,
  `setHTMLUnsafe`, a declarative shadow root the parser built. The checks in the
  showcase cover that, and they answer whether they pass, not how much they
  reach. Nobody could say, which is why the shadow half sat in "still moving"
  for as long as it did. `examples/showcase/scripts/coverage.js` asks V8
  directly, through the DevTools protocol: 98.5% over 63 checks.
  Measuring it is what found the gap. Every shadow check started from markup the
  server had sent, so `connectedCallback` always adopted a root the parser built
  and the first render was a bind over nodes that already existed. The other
  branch — `attachShadow` and a paint with nothing to bind to — is what
  `document.createElement` takes, and it had no check at all. Two now. Note the
  shape of the failure: not a wrong answer, but a question nobody had asked,
  behind two numbers that both looked like answers and were not.
  The `browser` job runs the measurement with `--floor 95`, because a number the
  documentation prints is a number something has to keep true. Without it the
  checks would go on passing while the coverage rotted, and the claim would go
  on being made: the same shape as the four-runtime claim below.
- **The four-runtime claim ran on one runtime.** The README opens by promising
  Node, Bun, Deno and workerd. CI ran Node 22, and only Node 22:
  `test/portable.test.js` proves the core imports nothing from `node:`, which is
  the shape of portability and not the fact of it, and workerd was exercised
  only by deploying the site, which reports success for a page nobody asked for.
  All four worked when `scripts/smoke.sh` was written, which is the point rather
  than the relief: the claim was true and unwatched, so the day one of them
  broke it would have kept its line in the README and nothing would have failed.
  TodoMVC is the app it serves, because it renders a compiled page and has
  nothing but forms, so one GET and one POST cover both paths through the app.
- **Bun keeps a text body's type out of its headers.** The Fetch standard
  writes `text/plain;charset=UTF-8` into `headers` when a string body is given,
  and Node, Deno and workerd do. Bun decides it at send time. Hono's `res`
  setter copies a response from its headers and its body stream whenever a
  middleware already read `c.res`, so on Bun the copy had no type and went out
  as `application/octet-stream`: every `new Response('ok')` from an endpoint
  that set a cookie, and every CSRF 403. `bin/bun-response.js`, imported first
  by `serve.bun.js`, wraps the constructor in a `Proxy` that adds the header.
  Not a subclass: `Response.json()` and `fetch()` make Bun's own class however
  the global is replaced, and those would fail `instanceof Response`, which is
  how an endpoint's answer is told from data. That broke an endpoint answering
  `Response.json()` the first time this was tried. Only a string body was
  missing its type, so only that one is filled in. `npm run spec:runtimes`
  found it, and 21 cases fail on Bun without the file.
- **The Node adapter swapped the global `Response`, and the framework asks
  `instanceof Response`.** `@hono/node-server` puts a lighter `Response` class on
  the global when `serve` runs, unless it is told not to. Its instances pass
  `instanceof` for Node's class, and Node's own do not pass for its class. So a
  `Response` made before the first request, such as one at module level, or one
  that `fetch` returned, was not a `Response` to `runAction` or to an endpoint:
  `forms/shared-response` rendered the page with 200 on Node where every other
  runtime and `app.request()` answered 400. `serve.js` and `dev.js` pass
  `overrideGlobalObjects: false`, so the global stays Node's. The lighter class
  is faster to make, and that was all it was for. `npm run spec:runtimes`
  found it.
- **A worker made its own ETag for the same bytes.** The Node server's is the
  first 20 characters of a SHA-1 in base64url. The worker hashed with FNV-1a and
  the length, because WebCrypto is async and the byte store is built in sync,
  so a page had one validator on Node and another on workerd. Nothing is wrong
  with either alone, but a cache in front of both, or a move from one to the
  other, revalidates everything, and `npm run spec:runtimes` counted 143
  answers that differed. The build now writes each file's ETag into the worker
  module with `etagOf` from `static-cache.js`, the function the Node server
  uses, so the worker hashes nothing at start. The prerendered 404 page carries
  one too, where it used to be `"error"`.
- **A worker served a public file with less than Node did.** Node's public
  files go through `serveStatic` and `public-files.js`: a validator made from
  the size and the modified time, `Last-Modified`, `Cache-Control`, a 304, and
  byte ranges. The worker's `fileHandler` sent the type and its own hash, and a
  200 for everything, and the docs called that a fact of platforms, because a
  worker has no disk. A worker has the bytes, though, and a range is a slice of
  them. The build now measures each public file as Node will, with
  `validatorFor` and the file's `mtime`, and writes both into `assets.js`.
  `fileHandler` answers 304, 206 and 416 by the rules `serveStatic` uses,
  written out again in `byteRange` because that module reads a disk. Files the
  edge serves from `dist/edge` still get no ranges, which is the edge's.
  `npm run spec:runtimes` found 27 answers that differed.
- **A compiled binary is started outside the project it carries.** `deno
  compile` puts the app under `deno-compile-<name>` in the system temp
  directory, a path that exists only while the binary runs. No working
  directory is inside it, and nobody can type its name. So `serve.deno.js` sets
  `TRANSCLUDE_ROOT` to its own directory when `Deno.build.standalone` is true,
  and `findRoot` climbs out of `node_modules` to the app. The adapter imports
  `production.js` after that line: a static import runs first, and
  `production.js` finds the project the moment it loads. The variable is read
  in `findRoot` and not in one bin. Read by the server alone, it let a build
  and the server it feeds look in two places. The public directory goes to
  `serveStatic` as an absolute path. The binary's file system answers a path
  under the project and not a relative one that climbs to it from the working
  directory, so every page worked and every public file was a 404. CI starts
  the binary from an empty directory, because from the app it reads the files
  on disk and passes for the wrong reason. It installs the framework packed:
  TodoMVC's `file:../..` link points back at this repository, which holds
  TodoMVC, and `deno compile` follows the loop until its stack overflows.
  Bun is different. `bun build --compile` bundles what a literal import reaches
  and carries no other file, so the Bun adapter cannot work compiled, from
  anywhere. From the app directory, the binary reads the disk and looks
  correct, and from anywhere else it throws "no transclude.config.js". Bun
  compiles `worker.js` in its place, which imports everything by name. The
  binary then has the workerd limits and Bun's port rule: `PORT`, or 3000.
- **A dotfile made the build look stale.** `newestSource` in
  `src/production.js` walked every file under the app and the framework and took
  the newest. Finder writes `.DS_Store` whenever somebody opens a directory, so
  on macOS the newest file was usually that, and starting the server printed
  "changed 13926s after the last build. Run `npm run build`" for an edit nobody
  made. Nothing was wrong and nothing was broken, which is worse than either: a
  warning that is usually wrong gets read as decoration, and the one time it is
  right is the time it needed to be read. Dotfiles are skipped now.
- **The package shipped no type declarations.** `exports` mapped every subpath
  straight at a `.js` file, so a TypeScript project importing
  `@transclude/core/app` got TS2307 and `any`, from a framework whose fourth
  selling point is types without writing TypeScript. The JSDoc was already
  there; nothing emitted it. `tsconfig.types.json` writes `types/api`, and
  `test/package.test.js` pins the mapping, because a subpath added to `exports`
  with no `types` condition fails nowhere: it types as `any` and the build stays
  green. `types` is listed above `default` for the same reason conditions have
  an order.
- **Nothing builds at publish time, so a generated file has to be committed.**
  The declarations above were written to `dist/types` and generated by a
  `prepack`, which is how a package normally does this and is wrong here.
  `publish.yml` stages the tarball with `npm stage publish --ignore-scripts`
  and runs no `npm ci` in that job, both on purpose: it holds the only identity
  that can release, and installing hundreds of packages into it is what the
  three-job split exists to prevent. So `prepack` would have run nowhere, `tsc`
  would not have been installed to run, and every `types` condition would have
  named a file the tarball did not carry. Types that resolve to nothing are
  worse than no types: a missing file is an error, and an absent condition is a
  fallback. Nothing here would have failed either — `npm test` passed, the pack
  on a developer's machine was correct, and only a real publish differed. The
  output is committed, and the test regenerates it into a temporary directory
  and compares, because a committed generated file drifts the first time
  somebody edits one and not the other. Pack the way that job does before
  trusting a tarball: `npm pack --ignore-scripts`.
- **`typescript` was a required peer for a command most projects never run.**
  It is imported by `src/typecheck.js` and nothing else, which is
  `transclude-check`. Every install pulled it anyway. It is optional now, and
  `bin/check.js` loads the checker dynamically to say so: a static import is
  hoisted above any guard, so the missing package would have spoken for itself
  in `ERR_MODULE_NOT_FOUND`, naming a dependency the author never chose.
- **A documented snippet named a package that does not exist.**
  `docs/testing.html` imported `transclude/production`; the package is
  `@transclude/core`. The same mistake the VS Code extension had already made
  from the other side, one gotcha up, and both were silent for the same reason:
  a specifier in prose is not run, and the reader who runs it gets a resolution
  error naming a package they never wrote. `test/specifiers.test.js` reads every
  `from`, `import()` and `require()` in every tracked file and checks the name
  and the subpath against the two manifests. Only a real call counts, so prose
  can name a wrong specifier, which is what lets the gotcha above quote one. It
  cannot write one out as a call, though: this paragraph said
  `import(…)` around the bad name and the test failed on its own
  documentation, which is the check working.
- **A directory in `files` publishes what git ignores.** `files` said `editor`,
  to ship the one file the extension starts. It shipped the directory: an
  installed `editor/vscode/node_modules` and a built `.vsix`, 324 files and
  2.2 MB, 77% of the package, into the `node_modules` of everyone who installed
  the framework. Both are untracked, and untracked is not the same as unpacked:
  `.gitignore` keeps a file out of the repository, and npm reads it only where
  no `files` list overrides it. A releaser who had run `vsce package` published
  a different tarball than one who had not, and nothing said so. Name the file,
  not the directory holding it, whenever a directory is also somewhere work
  happens. `npm pack --dry-run` is the check, and it is the only one that
  answers this question: the publish list is not what `git status` shows.
- **A directive rule that matches the name alone leaves the value to the HTML
  grammar, which has moved past it.** `each` was highlighted by one pattern
  matching the word. HTML's own attribute rule had already passed the position
  where an attribute may start, so the `=` came out
  `invalid.illegal.character-not-allowed-here`, `of` and `inks` came out as two
  more attribute names, and a `>` inside the value ended the tag and dropped the
  rest of the line on the floor. 263 error tokens across the committed `.html`
  files, and `if="hop.count > 1"` in four of them. It reads as a string colored
  red rather than as a mistake, which is why it stood. A directive that takes a
  value is a `begin`/`end` block now, opening on the quote and closing on it, and
  the value is `source.js`: `each` names its item and its index, `of` is an
  operator, and everything after it is an expression, which is what the compiler
  does with it.
- **A directive is only a directive inside a tag.** `else`, `if` and `each` are
  ordinary English words, and `injectionSelector: "L:text.html -comment"` reaches
  the whole document, so "nothing else matters" had a keyword in the middle of it.
  The directives live in `transclude.directives.json` under
  `L:text.html meta.tag` for this, and `transclude.injection.json` keeps the
  whole-document selector, which `${…}` and a `<script server>` block both need.
  Two files because a grammar has one selector.
- **The sprite is written after the public copy and before anything that reads
  `dist/public`.** The asset module a worker imports, the precache list and
  precompression each build themselves by walking that directory. Written earlier
  and the public copy overwrites it; written later and all three miss it, so Node
  serves `/icons.svg` off disk and a worker 404s it with nothing to say why.
  `dist/edge` walks it too, so it is written after the sprite as well.
  `spec: icons/sprite-in-precache`.
- **A file the edge serves never passes through `baseApp`.** `dist/server/assets.js`
  put every public file inside the worker, and an app with a large public
  directory went far over Cloudflare's 64 MiB limit: the Bible table's came to
  316 MB in a dry run. So the build also writes `dist/edge` and
  `dist/server/pages.js`, which has no `assets` and no `publicFiles`, and a
  worker that imports it points its assets at `dist/edge`. Cloudflare then
  answers those files before the worker runs, which means none of the headers
  `baseApp` adds reach them. `src/edge.js` writes them into `_headers` instead,
  from the same config, and `test/edge.test.js` asks the app for an asset to
  keep the copy of `IMMUTABLE` equal to the one `app.js` keeps unexported.
  Four things hold it up. The prerendered pages stay in the worker, because
  the edge matches a path alone and would answer `/about?fragment=list` with
  the whole page. `html_handling: "none"` in the wrangler config, because the
  default answers `/about` with `about.html` and Node does not. The files are
  hard links, and the `_headers` link is removed before the file is written,
  or writing it would change `dist/public/_headers` too. And `dist/edge` is
  written before compression, so no `.br` twin counts against the platform's
  file limit. A Range request still gets the whole file with a 200: the edge
  does not answer ranges. A worker that carries its files in `assets.js`
  answers them, from memory.
- **`dist/edge` is made before `_headers` is written, not by the links.**
  `linkTree` makes a directory only for a file it links. An app with no public
  files and no client JavaScript has none, so `dist/edge` did not exist and the
  build threw `ENOENT` on `dist/edge/_headers` after every page had rendered.
  Every example has one or the other, so nothing here met it; the smallest app
  the docs describe did. `spec: routing/index-page`, and every case after it.
- **Internals are attached for a boolean state field, not for any state.** A
  custom state is a name, so a number or a string has nothing to reflect.
  Attaching for every stateful element gave `user-card` internals it never uses
  and broke the check asserting an ordinary element has none, which is how the
  narrow rule was found rather than reasoned to.
- **A custom state lands with the render, not with the assignment.** It is
  reflected from the one place both element classes work out current state, so
  the state and the markup it styles change in the same frame. A check asserting
  it synchronously after a setter fails, and it should: `updateComplete` is the
  point at which either is true.
- **`updateComplete` is the microtask's own promise.** It was a `new Promise`
  settled by hand from a `queueMicrotask`, and a throw in `#apply` left it
  pending for good: `await el.updateComplete` never returned, and nothing said
  so. The `.then` that runs the render is the promise now, so the same throw
  rejects it and an `await` reports it.
- **`formDisabledCallback` reflects to a state, not the `disabled` attribute.**
  It wrote the attribute once, and that is a latch: a form-associated element
  with its own `disabled` attribute is disabled by the browser's own reckoning,
  so once it is set the browser stops firing `formDisabledCallback(false)` — the
  element is still disabled, as far as it can tell, by the attribute it is
  holding. A `<tag-picker>` a `<fieldset disabled>` turned off then stayed off
  after the fieldset let go, because the `false` call that clears it never came.
  A custom state reflects the container without feeding back into what disabled
  means, so both calls arrive. Found by the browser check written to cover the
  callback: the re-enable assertion failed, and the `else` branch that clears it
  was dead code for exactly this reason. `:host(:state(disabled))` styles it,
  and the showcase's `tag-picker` styles the element's own `[disabled]` attribute
  and the container's state together.
- **A prerender runs the page; a prefetch does not.** That is the whole split in
  `speculate.js`. A URL the build wrote to a file has no loader left, so the
  browser may run it. Everything in `dynamic` is a server render whose loader may
  read a cookie or count a view, so it is prefetch only. Put a dynamic route in
  the prerender list and a reader who merely hovered a link has visited it.
  `spec: production/speculate`.
- **The rules are computed before the render pass and carried in the manifest.**
  Every page embeds the block, so it cannot be computed from what the render pass
  produced, and `targets` already says which URLs will be files. Carried in
  `routes.json` because the server renders the dynamic routes and has to send
  what the files send. Computing it twice is two answers about what a browser may
  run, and only one of them was ever checked. `spec: production/speculate`.
- **A crawler reads the speculation block and asks for the pattern.** Googlebot
  took `{"href_matches":"/source/*"}` out of the JSON as a link and requested
  `/source/*`, which matches the catch-all route, names no file and answers 404.
  That was one of four not-found URLs Search Console reported for
  `transclude.dev`. Nothing in the emitted rules is wrong: the pattern is what
  makes the prefetch work, the 404 is the right answer, and `speculate.exclude`
  is the only lever. `/docs/production` says so, because the report arrives for
  anyone who turns `speculate` on with a dynamic route.
- **The speculation block is hashed by the CSP that already exists.**
  `inlineSources` matches every `<script>`, so nothing was added for this and
  nothing should be: a policy built from what the page inlines covers a block the
  page inlines. Verified in Chrome with `csp: true`, no violation reported.
  `spec: security/csp-speculation`.
- **A library is a directory, so the URLs the sprite claims are not a fixed
  list.** `app/icons/lucide/` is `/lucide.svg`, which is the point: a downloaded
  icon set is put here whole and nothing is renamed. `refuseSpriteClash` takes
  the libraries rather than one name, and dev answers `/:file{[^/]+\.svg}`
  because it has no list until it reads the disk. That route is registered after
  `baseApp`, so the author's own `public/favicon.svg` is answered by the public
  handler first and never reaches it. Register it earlier and every public SVG
  becomes an icon-sheet lookup. `check.html` holds that ordering.
- **A directory inside a library is refused, not flattened or skipped.**
  Flattening gave `lucide/arrows/up.svg` and `lucide/up.svg` one id, which is the
  collision the flat reading used to stop the build over. Skipping loses icons
  and says nothing. One level, and the message names the path.
  `spec: diagnostics/icon-library-nested`.
- **One thing answers for `/icons.svg`, and the two servers pick opposite
  winners.** The build copies `app/public/` and then writes the sprite over it;
  dev asks the public handler first and never reaches the sprite. Same two files,
  different answer per server. `refuseSpriteClash` stops both rather than picking,
  which is why it is called in `bin/build.js` and again in `bin/dev.js`.
  `spec: diagnostics/icon-sprite-public-collision`.
- **parse5 closes an SVG element by namespace, not by tag name.** The sprite is
  served as `image/svg+xml`, so a browser parses it as XML, where nothing is void
  and every tag closes. `<image>` or `<use>` serialized the HTML way would take
  the whole document down and every icon with it, not just the one. `test/icons.test.js`
  holds that claim, because it is one parse5 version away from changing.
  `spec: icons/svg-close`.
- **An icon with no `viewBox` is refused, not warned.** A symbol scales by its
  viewBox. Without one the icon renders at some other size, which reads as a CSS
  problem and is not one. Same for two files claiming one id: the second would
  quietly never be reachable, so the build stops and names both.
  `spec: diagnostics/icon-needs-viewbox`.
- **A library of one name in two icon directories is merged, not refused.**
  `iconsDir` may be a list, as `elementsDir` may, and the case it is for is a
  package that shares an icon set: the app's `lucide/` and the package's are
  one `/lucide.svg`, so an app adds an icon to the set by putting it in its
  own. Refusing the name would make every app that adds one rename a set it
  downloaded. One icon in both is still refused, by `buildSprite`, which names
  both files. A directory named twice is read once, in `iconDirs`, or each of
  its icons would be refused as its own twin. `spec: icons/shared-dirs`.
- **Dev builds the sprite per request; the build writes it once.** Both call
  `iconDirs`, `readAllLibraries` then `buildSprite`, and that is the point. Two copies of those two
  lines is how `/icons.svg` comes to work in production and 404 in dev, which is
  the same failure `include.js` was written to end.
- **A `Response` that answers early still needs the envelope.** An action that sets
  a session cookie and then returns a redirect is an ordinary thing to write, and
  the cookie was dropped. The `Response` is returned directly and nothing looked at
  `ctx.response` on that path. `Response.redirect()` also has headers that cannot be
  changed, so appending throws rather than being ignored. `withEnvelope` copies with
  `new Response(body, response)`, which keeps the status and gives headers that can
  be written to. `spec: layouts/guard-redirect`, `spec: cookies/flash`.
- **`parseSigned` says `false` for a forged cookie, not `undefined`.** Absent is a
  missing key, present but invalid is `false`, and `?? fallback` would sail past the
  second one. `cookies.signed.get` turns both into `undefined`.
  `spec: cookies/forged`.
- **`cookies.all()` has a null prototype.** That is Hono's doing and worth keeping.
  A cookie named `constructor` is attacker input, and on a plain object it would
  collide with something real. `spec: cookies/all`.
- **Only the dev server invents a cookie secret.** A fresh clone should run, so dev
  signs with a random value for that process and prints a notice. Production does
  not. A server that invented one would invalidate every session on restart and
  share none with a second instance, and a 500 naming `cookieSecret` is better than
  finding that out later. `spec: cookies/signed-needs-secret`.
- **A prerendered page hides what its loader needs.** The www site highlights its
  code samples with shiki, which at the time compiled WebAssembly, and workerd
  refuses that at runtime. Every page still answered, because a prerendered page
  is bytes and never runs its loader in production. The one URL that renders
  live, `/?fragment=demo`, returned 500. So "it works on workerd" is a claim
  about the routes that render there, not about the build. Two fixes hold: the
  landing page's loader returns early when `ctx.fragment` is set, and shiki now
  runs on its JavaScript regex engine, so nothing compiles Wasm at all.
- **The core has no `node:` imports and no Node-only globals, and both are tested.**
  `app.js` is given bytes, hashing and compression. `production.js` is the Node
  wiring. An import creeping in would be caught by the import graph test. A global
  would not, which is how swapping `TextEncoder` for `Buffer.from` broke nothing at
  first. There is a second test for `Buffer`, `process`, `__dirname` and `require`.
- **A header naming a region is a hint; the query parameter is strict.**
  `?fragment=nope` is a 404, because someone typed it. `HX-Target: nope` is ignored,
  because htmx sends that header on every request, including ones that want the
  whole document. Turning on `fragmentHeader` also adds a header to `Vary`, which is
  why it is off by default. `spec: fragments/header-unknown-name-ignored`.
- **Strip comments before grepping source in a test.** Two of these guards failed
  on the comment that explains the rule rather than on code breaking it: the
  Node-globals check and the `process.env` one.
- **Use `fileURLToPath`, never `url.pathname`.** A space in the project path stays
  percent-encoded in the second one, and `Atelier%20Dakroub` is not a directory.
  That is how the extraction above broke on the first run.
- **`404.html` and `500.html` are reached for, not routed to.** Both are prerendered
  to files and sent as bytes. An error page that has to be rendered when a request
  has already failed can fail too. Production sends the 500 page with `no-store` and
  no ETag, because nothing about a failure should be cached or revalidated, and logs
  the throw without putting it in the body. Dev sends the stack instead, which is
  what you want when you are the one fixing it.
  `spec: production/error-pages`, `spec: production/cache-control`.
- **The directory holds routes; a page is one kind of route.** `routes/` was
  `pages/` until it started holding endpoints. Only the directory and its config key
  were renamed. `virtual:transclude-page/`, `pageModuleId` and the SSR entry's `pages`
  export still mean the `.html` kind, which is why `endpoints` sits beside it.
  `resolveRoutesDir` throws if the old name is still there, because the alternative
  is an empty route table and a site of 404s.
  `spec: diagnostics/routes-dir-named-pages`.
- **The framework ships nothing that swaps a region into a page, on purpose.** A
  region has a plain HTTP URL and that is the whole agreement. htmx, Turbo or a
  short `fetch` drives it. `watch` and `adoptStyles` are the exception, for one
  reason: they make somebody else's swap work, by noticing a tag that landed and
  loading its definition and styles. Adding a trigger attribute back would be
  building a second htmx, which was considered and rejected.
- **`hx-*`, `data-*` and `aria-*` are not props.** `PASS_THROUGH` in `shim.js`
  keeps them out of `emitComponentProps`, or `hx-get="/x?id=${id}"` on a component
  is a type error for a page that works. They are still checked as expressions.
  Only the claim that the name is declared goes away. The regular expression needs
  the trailing dash: `database` is not `data-`.
- **How an element renders is read from the file, before anything is compiled.**
  `shadow` used to be the directory a file sat in, which the scan knew for free.
  Now `plugin.js` calls `readFlags` on every element first, because how a tag
  renders decides how every *other* file that mentions it compiles: `shadowTags`
  is passed to every page, layout and element compile. Read it lazily and a page
  compiled before its element would emit the wrong thing for that tag, with
  nothing said. `readFlags` and `compileComponent` share `ELEMENT_FLAGS` and the
  same extractors, so there is one answer to what a file declares.
  `spec: elements/shadow-element`.
- **Every reader of `elementsDir` goes through `src/elements.js`.** The plugin
  finds an element by tag, the checker decides by path which files are
  elements, and the dev server decides which edits change types. Each resolved
  the one string itself, and once it may be a list, a reader that kept its own
  `path.resolve(app, elementsDir)` would compile an element that another reads
  as a page. A tag in two directories is refused in the scan, naming both files:
  letting the first win meant an edit to the second changed nothing, with
  nothing said. The dev watcher adds a directory outside the root itself, since
  Vite watches only the root. `spec: diagnostics/element-in-two-dirs`.
- **`loadProject` refuses `partialsDir` and `componentsDir`.** Both are one
  `elementsDir` now. Left alone the old keys would be ignored, the app would look
  in `app/elements/`, find nothing, and every tag would render as an unmatched
  custom element with no styles and no error. Same guard as the old `pages`
  directory name.
  `spec: diagnostics/config-partials-dir`, `spec: diagnostics/config-components-dir`.
- **`<html>` is read with a second parse, because the fragment parser drops it.**
  A nested html start tag cannot appear in a body, so `parseFragment` throws it
  away attributes and all, and it never reaches `emitElement`. `splitBlocks`
  parses the source again in document mode purely to read that element. Using the
  real parser rather than searching the text is what makes `<html>` inside a
  script block or a comment stay a string.
  `spec: layouts/html-in-text-stays-text`.
- **`Secure` follows the connection, and `X-Forwarded-Proto` is trusted only to
  turn it on.** A cookie had `Path`, `HttpOnly` and `SameSite=Lax` and no
  `Secure`, so a session could go over plain HTTP. Always on breaks
  `http://localhost`, and an author who cannot keep a session in dev turns the
  whole thing off, so it follows the request. Behind a proxy that terminates TLS
  the request's own URL says `http:`, and the forwarded header is what closes
  that. Believing a client-set header is safe in exactly one direction: a lie
  turns `Secure` *on* and the cookie is then withheld over plain HTTP, which
  fails closed. Nothing reads it to turn `Secure` off.
  `spec: cookies/write-defaults`.
- **`nosniff` is sent always; `X-Frame-Options` and HSTS are not.** Nothing
  legitimate depends on a browser second-guessing a declared Content-Type, so
  that header has no judgment in it and is on for every response including a
  404 and a public file. The other two refuse something an app may actually
  want, one being embedded and one being reachable over HTTP at all, so they
  stay the author's to set. `spec: middleware/security-headers-default`.
- **Most of what `check:src` reported was the JSDoc being wrong, not the code
  being untypeable.** It was called noise from parse5 node shapes and it was not:
  of 180 diagnostics, 115 were annotations that disagreed with the thing they
  described, nearly all written in one pass from memory rather than read off the
  code. `scanRoutes` was documented as returning an array and returns four named
  lists. `checkUrl` was documented as returning an object and returns a string or
  null. `createApp`'s parameter never listed `endpoints`. The gate in
  `test/source-types.test.js` includes TS2353, TS2741, TS2739 and TS2740, which
  are that class in both directions, so it cannot come back.
- **A source map is handed back from `load`, not written into the code.** Vite
  composes a map a plugin returns and does not read a `//# sourceMappingURL`
  comment on the code it was given, so the inline version changed nothing and a
  dev stack still named `virtual:transclude-page/x` and a generated line. With
  the map returned, it names the `.html` and the line of markup.
  `compiler/sourcemap.js` writes the v3 encoding: line level, because a
  generated line is one statement from one expression and a column would claim
  precision the codegen does not have. The blocks are found by a marker the
  assembler writes above each one, resolved **in the order they appear** rather
  than the order the caller listed them: removing a marker shifts every line
  already noted below it, silently, one per marker, and the first test passed
  only because it listed them in file order.
- **The `\0` prefix was what kept the production bundle from mapping.** The
  suspicion in an earlier version of this entry, confirmed on Vite 8.2.1:
  rolldown leaves `\0`-prefixed ids out of the map it composes, so
  `dist/server/entry.js.map` listed no `.html` at all while the `load` hook
  returned a valid map for every page. The ids now carry no prefix,
  `sourcemap: true` is on for the SSR build, and every page and layout is a
  source, loader lines included. Three things around it have to stay right. The
  `// @ts-nocheck` banner is prepended after the bundle is written, so the
  build shifts the map one line to match, or every position is off by one. A
  failure's stack is resolved by `src/stack.js`, exactly, not by Node: Node's
  consumer takes the nearest earlier mapping when a position has none, and in
  a bundle that can be another file, which is how a throw in `colophon.html`
  was once reported as `app/lib/code.js:81` with full confidence. And the dev
  URL is the prefix's other half: `clientEntryUrl` said `__x00__`, Vite's
  spelling of `\0`, and with unprefixed ids that URL was a 404 on every page
  that ships JS, in dev only. The map costs `dist/server` an `entry.js.map`
  about the size of `entry.js`; nothing serves it.
  `spec: diagnostics/prerender-throws`.
- **A preload hint is set on the way out, never on `ctx.response`.** A header on
  that object is one of the things that makes a page too personal to cache, so
  writing the `Link` there would turn every page in the app into a miss.
  `sendRendered` sets it on the response instead, after `cacheable` has been
  decided. A test renders twice and counts, and the mutation that catches it is
  writing the header inside the render closure rather than at send time: doing it
  later in `sendRendered` is already too late to break anything, so that
  mutation proves nothing. `spec: production/cache-control`.
- **The page cache sees a cookie read and a header write, and nothing else.**
  `isShareable` asks `ctx.cookies.personal` and whether `ctx.response` has a
  header. A loader that reads `ctx.request.headers` directly is invisible to
  it, and so is a host taken from the request URL when `metadataBase` is unset.
  `ctx.request` is the platform's own object on purpose, so neither read can be
  recorded without wrapping it. The rule is written on the production page
  instead: such a page does not set `revalidate`.
- **A cache hit is sent the way a file is, and the work is kept beside the entry.**
  `sendRendered` encoded, hashed and compressed the markup on every request,
  hit or miss: 110 of the 120 µs a held page cost, and every brotli hit crossed
  the thread pool. `cache.read` returns the store's entry object rather than
  its markup, so the bytes, the ETag and each compressed copy can be kept in a
  `WeakMap` keyed by it and go when the entry does. The store's contract did
  not change: nothing is written into the entry, so a store that serializes
  still works, and one that returns a fresh object per read pays the old cost
  and is still correct. An entry now stands for the markup twice, as a string
  and as bytes, plus one copy per encoding served: about two and a half times
  the page, bounded by the store's `max`.
- **A page does not stream, and the synchronous render is why.** An endpoint
  does: it returns a `Response` the app never touches the body of, so a
  `ReadableStream` reaches the client through `runEndpoint` and `withEnvelope`,
  and Node flushes it as it is written. Measured against a live server, with a
  header set on `ctx.response` so the envelope had to rebuild the `Response`,
  which is the step that could have dropped the body. `examples/live` is that.
  For a page it is still true, and every render
  function is `__o += …` to the last component, which is what lets an external
  include resolve before the render and a prerendered page stay a file. Async
  render would tax every component call for something most pages here do not
  need. The mitigation that is portable is a `Link: rel=preload` header for the
  stylesheet and the client entry, which come from the route table rather than
  from a loader and so are known before any loader runs. A proxy that reads it
  sends a 103. 103 cannot be sent from here directly: a `Response` carries one
  status, and the Fetch API does not model an informational one.
  `spec: endpoints/stream`.
- **The chunks behind the entry are named up front, and only the build can name
  them.** A client entry is a few imports and a call: the runtime chunk, one
  chunk per element the page renders, and the loader map. A browser found them
  only after it had fetched the entry and read it, so every cold page with
  elements paid a round trip nobody asked for. `preloadsOf` in `prerender.js`
  follows each entry's static imports as far as they go, the build writes them
  into `routes.json` as `preload`, the document lists them as
  `<link rel="modulepreload">` after the stylesheet, and the `Link` header
  carries them in the same form as the entry. Dynamic imports are left out on
  purpose: the `watch` loaders are on demand by design, and preloading every
  element in the app would undo that. Dev has no list, because Vite serves the
  modules unbundled and there is nothing to name. The two render paths in
  `app.js` spell their options once, in `renderOptions`, because they drifted
  the day this landed: the build passed `preload` and neither app path did, and
  the showcase test saw nothing wrong because it rendered through a helper of
  its own that did pass it. A serve test now reads the links off a response.
  `spec: decisions/link-preload`.
- **The precache list is a build artifact, and cannot be anything else.** Only
  the build knows an asset's hashed name, and a runtime with no disk cannot be
  asked: `bytesFrom` in `worker.js` returns `{ get }` and nothing that
  enumerates. So `bin/build.js` writes `dist/static/precache.json` before the
  asset module and before compression, the module carries it for workerd, and
  `production.js` reads it back. `revision: null` means the URL is the version,
  which is true of a hashed asset and false of everything else, so
  `precacheList` throws on a page with no ETag rather than emitting null and
  having a service worker hold it forever. The revision is a build-time hash and
  is not compared against a served ETag: public files go out through Hono's
  `serveStatic`, which sends none. `spec: production/precache`.
- **The framework's own `<meta>` defaults go through the merge too.** The shell
  wrote `viewport` and so did anything that wanted its own, and both shipped.
  The default is now the outermost level handed to `mergeHead`, so a page or a
  layout replaces it, and it is emitted back in its old position above `<title>`
  rather than wherever the merged list puts it. `charset` stays hardcoded: it has
  to be inside the first 1024 bytes and is not something to override. Found by
  generating a project with the new CLI and reading the output, which is the
  first time anything here rendered a page that writes its own viewport.
  `frameworkHead` is that level, and `canonical: true` puts its `<link>` there
  for the same reason. Anything else the shell ever writes belongs in that
  function rather than in the template below it. The default is
  `width=device-width` alone: `initial-scale=1` worked around zoom bugs in old
  iOS and a few other browsers, all of them fixed, so it costs 19 bytes on
  every page and buys nothing. A test pins the omission, because the habit is
  strong enough that somebody will put it back.
  `spec: layouts/viewport-replaced`.
- **A config key lives in two lists, and only one of them is checked against.**
  `withDefaults` refuses a key it does not know, and `KEYS` is what it knows:
  `DEFAULTS` plus `UNDEFAULTED`. A key with a default needs no second entry,
  because `KEYS` derives from `DEFAULTS`. A key with no default — `feed`, `cache`,
  `port`, anything whose absence has to mean something other than a value — is
  real only because `UNDEFAULTED` names it. Add one and forget that list and the
  key is refused as a typo, which is the same failure as never adding it, worn as
  an error message. The site's own suite compares the documented table against
  `KEYS`, so a key added to neither list and no page fails there too. The check
  itself replaced a silent loss: `stylesheeet` for `stylesheet` took a site's
  whole stylesheet away and said nothing, and the config page claimed this throw
  for months before anything did it. `settings` in `src/proxy.js` refuses the
  proxy's own keys the same way, its `KEYS` being `DEFAULTS` plus `lookup`. Its
  first run caught `fetch: undefined` in this repository's own test suite, a
  key nothing had ever read. `spec: diagnostics/config-unknown-key`.
- **`canonical: true` is refused in `withDefaults`, not at the render.** Four
  places render a page: two in `app.js`, one in `bin/dev.js`, one in
  `bin/build.js`. Only the first three hold a request whose origin `absolute()`
  could fall back to, so a canonical URL built without `metadataBase` would be a
  localhost URL in dev and a thrown error in the build. `withDefaults` runs on
  every path into the framework, which is what makes it the one place that can
  refuse both halves the same way. The URL itself is built in `renderRoute`, from
  `ctx.route.path`, so the four callers pass a flag rather than each computing
  one. Under `trailingSlash: 'ignore'` that path already has its trailing slash
  stripped by Hono's loose router, so the tag names the one form without asking.
  `spec: diagnostics/canonical-needs-metadata-base`.
- **Two packages, and `@transclude/create` depends on neither.** Scaffolding six
  files should not download a compiler, so the CLI carries its own copy of the
  templates and names `@transclude/core` in what it writes rather than importing
  it. `npm create @transclude` resolves to `@transclude/create`, which is npm's
  own rule: `npm init <@scope>` is `npx <@scope>/create`. The unscoped
  `transclude` on the registry is somebody else's, published in 2017 and
  untouched since, and is not worth a dispute.
- **`create/templates/` is what a new project is, and `_gitignore` is why.** A real
  `.gitignore` inside a template is applied to the template itself by everything
  that reads one, npm included when the package is packed, so the file is stored
  under a name nothing recognizes and renamed on the way out. The tests assert
  the files rather than the copying: neither template ships a fragment, an
  include or an element, because those are decisions a project makes and the
  showcase already demonstrates.
- **`<head>` merges across the chain, `<meta>` and canonical by key.** The chain
  was concatenated, so a root layout with a default `og:image` and a page with
  its own shipped both, and two of those is not an override: a crawler reads two
  images and takes the first, which is the outermost, which is backwards. Same
  rule as `renderHtmlAttrs`, which `<head>` never got. `name`, `property` and
  `http-equiv` are separate keys, and among links only `rel="canonical"` is
  unique, because a page has several `alternate`s and several `preload`s on
  purpose. Across levels only: two `og:image` written at one level are meant.
  The scan is quote-aware because `escapeAttr` escapes `& " <` and *not* `>`, so
  `content="a > b"` is legal and stopping at the first `>` cuts the tag inside
  its value and leaves the tail in the document. The test for that was vacuous
  at first: it searched for the whole value, which a truncated cut does not
  leave behind either. It counts the surviving tags now.
  `spec: layouts/head-merge-by-key`.
- **A hoisted tag's directive has to be decided before anything is emitted.**
  `<title>`, `<meta>`, `<link>` and `<base>` at the top level of a page are
  written into the head buffer, and `emitElement` used to be where that was
  decided. That is too late for `if`: `emitBranches` has already written
  `if (…) {` into the body buffer, so the condition guarded an empty block and
  the tag went into `<head>` on every request. `<link rel="next" if="older">`
  shipped to everyone. Nothing failed, and the attribute was stripped as a
  directive on the way, so the source did not show it either. `hoistTargetOf`
  picks the buffer in `emitChildren`, before the chain is emitted, and
  `anchored()` is off inside `<head>` because nothing there is ever re-rendered
  and the block anchors would be comments nobody looks for. A chain mixing a
  hoisted tag with an ordinary one has no single buffer, so it is refused, and so
  is a directive on `<title>`: which level's title wins is settled at compile
  time from `hasTitle`, and a false condition would leave the document untitled
  with the layout's title already ruled out. `spec: routing/head-tags`.
- **`renderHtmlAttrs` returns an object, not markup.** The chain merges by name,
  innermost winning per attribute, so a root layout setting the theme and a page
  setting `dir` both survive. Concatenating serialized attributes instead would
  put two `data-theme` in one tag, and the parser takes the *first*, which is the
  outermost, which is backwards. `renderDocument` serializes once. Values are
  escaped with the same four characters `attr` escapes in the runtime, because a
  theme comes from a cookie. Names are checked against a pattern rather than
  escaped: a name needing an escape is a mistake and should say so.
  `spec: layouts/html-attrs`.
- **An endpoint's `Response` goes through the envelope too.** Every other path
  wrapped one and this did not, so an endpoint that set a cookie and answered a
  redirect lost the cookie. The redirect worked, which is what made it hard to
  see. Found by writing an endpoint that stores a preference and sends you back,
  which is the shape that hits it. `spec: endpoints/envelope`.
- **A feed reads no clock.** `src/feed.js` stamps the document from the newest
  item it holds, and takes `updated` from the config when there is none. A
  prerendered feed is a file, written once and compressed once, so a build-time
  `new Date()` would change the bytes on every run for a feed whose contents did
  not change, and every ETag with them. Atom requires both an author and a date,
  so it refuses rather than inventing either. `spec: feeds/feed-updated`.
- **A feed item with no title or path was published as `undefined`.** The docs
  said each item needs both, and nothing checked. The item went out as
  `<title>undefined</title>` with a link to `https://acme.comundefined`, and
  `/feed.xml` answered 200. `itemsOf` refuses it now, and checks every item, not
  only those under `limit`: one past the cap is published the day a newer item
  goes away. `spec: feeds/feed-item-needs-title`.
- **`]]>` has to be split, and it turns up in ordinary code.** A CDATA section
  cannot hold that sequence, and `<script>if (a[b[c]]>0)</script>` is markup
  someone will put in a feed item. Writing it as two sections is what a parser
  puts back together as the three original characters.
  `spec: feeds/feed-cdata-split`.
- **`prerender` is read off the page, never off its layouts.** `build.js` checks
  `pages[route.id]?.prerender`, so a layout that reads the request makes every
  page under it request-dependent and nothing says so. The prerendered ones are
  written with no request and quietly render whatever the default is. A theme
  read from a cookie in the root layout is the case that shows it: half the site
  honors the cookie and half serves a file, and both look fine on their own.
  `spec: diagnostics/prerender-reads-cookie`.
- **The CSP is hashes, not a nonce, because a prerendered page is a file.** A
  nonce has to be fresh per request, so a page carrying one cannot be written
  once and compressed once, and every prerendered page here is exactly that.
  Swapping a nonce into the body on the way out would mean decompressing and
  recompressing every response, which is the whole point of `dist` gone. A hash
  is fixed when the page renders, survives being written to disk, and is
  correct on a host that has never heard of this framework. `withPolicy` runs in
  `renderRoute`, after the document exists, because the policy is built from what
  the document inlined. `spec: security/csp-per-page`.
- **A hash never covers a `style` attribute, so `style-src` is not hashed.**
  Hashing `<style>` blocks worked, the policy named every one of them, and the
  docs site lost all its syntax colors: shiki puts `style="--shiki-light:…"` on
  every token, and a hash in `style-src` applies to blocks only. `'unsafe-inline'`
  does not rescue it either, because a directive carrying any hash *ignores*
  `'unsafe-inline'` outright. The two exclude each other, so the default hashes
  scripts and leaves styles inline. CSS cannot run code; script is where the
  protection is. Checking that the policy covered every inline block was the
  wrong check, and it passed. `spec: security/csp-meta`.
- **`csp.js` uses `crypto.subtle`, not the injected `hash`.** That one is an
  ETag, documented as a cache key and not a signature, and `portable.test.js`
  hands it a fake that returns a length. A CSP hash the browser does not agree
  with means the script is refused, so this needs a real digest. `crypto.subtle`
  and `btoa` are globals on all four runtimes, so the core keeps its no-`node:`
  property. `spec: security/csp-meta`.
- **Reading a cookie is what makes a page personal, not writing one.** The cache
  first refused to hold a page whose loader set a header, which is the rule the
  build uses to decide a route can be a file. It is not enough. `/notes` renders
  "you have added N of these" from a cookie it only *reads*, sets nothing, and
  was cached: the next visitor got the first one's count. `cookiesOf` records the
  read and `cacheable` checks it. The unit test for the flag passed the whole
  time; only a request through `createApp` catches this.
  `spec: production/revalidate-not-held`.
- **Three servers render pages, so the include context is built in one place.**
  `src/app.js`, `bin/dev.js` and `bin/build.js` each render, and each was handed
  its own resolver. Dev got the external half and not the route half, so
  `<transclude src="/x#y">` worked in production and threw in dev with
  nothing to suggest why, and the build had the same gap waiting behind a
  server-rendered page. `includeContext` in `src/include.js` answers it for all
  three, and a test reads all three files for the call. This is the same shape as
  `clientManifest` deciding who ships a client entry, and it broke the same way.
  `spec: includes/another-route`, `spec: includes/route-twice-loads-once`.
- **Building the include context is half of it. Every render call site has to be
  handed it.** All three servers built one and only `renderRoute` was given it,
  so a page holding any include served its whole document and answered 500 for
  every one of its regions: `/` was 200 and `/?fragment=matches` threw "no way to
  reach one". Three call sites had the same omission, `src/app.js` twice for GET
  and for the render after an action, and `bin/dev.js` once. The source-reading
  test above could not see it, because every one of those files does call
  `includeContext`. Only a request through `createApp` reaches it, which is the
  same lesson as the cookie cache flag. `renderFragment` makes its own
  `includeMemo` for the reason `renderRoute` does. `spec: includes/call-sites`.
- **An included route reads cookies through the host's, and that is the point.**
  The cache refuses to hold a page whose loader *reads* a cookie, and a route
  include is a second loader running inside the first page's render. Giving it
  its own `cookiesOf` would make the host look shareable, and the second visitor
  would be handed the first one's page. Sharing the object makes the read
  contagious for free. The build refuses to prerender a page whose
  `ctx.cookies.personal` came out true, whether the page read one or something
  it includes did. `spec: diagnostics/include-reads-cookie`.
- **One route included twice loads once, and the memo dies with the request.**
  `includeMemo` is created in `renderRoute` per call. A store that outlived the
  request would be a second page cache with none of the rules the real one has,
  and it would serve one visitor's render to the next. It holds a route's
  loaded data by path, not a fragment's markup by path and id: keyed by both,
  `/count#count` and `/count#again` each ran the loader, and one page showed
  two different answers from one route. `loadFragment` runs the chain once and
  `renderLoaded` renders each fragment from it. The key is the load alone, not
  the chain of loads above it: a drill keyed it by the chain, and a route
  included from the page and again from inside another include ran twice. For
  the same reason the included loader reads `ctx.fragment` as `null`, since
  the one load serves every fragment. `spec: includes/route-twice-loads-once`,
  `spec: includes/nested-route-loads-once`,
  `spec: includes/loader-reads-no-fragment`.
- **A route include is rendered, not fetched.** It is the same process. Asking
  ourselves over HTTP would run the whole middleware stack, take a second trip
  through CSRF and the trailing-slash redirect, and need a URL the server can
  reach, which behind a proxy it may not know. `paramsFor` answers what the
  router would have said, for the two pattern shapes a route can have.
- **The loop guard is a chain, not a counter.** A page including itself is caught
  by name, so the error can say the way round; ten pages each including the next
  is not a loop and is caught by depth. Both are needed and neither finds the
  other's case.
  `spec: diagnostics/include-cycle`, `spec: diagnostics/include-chain-too-deep`.
- **A loop of route loads waits forever unless the load graph is checked.**
  Loading a route resolves every include on it, and the memo shares one load
  per route. So `/y#a` reaching `/z#c` reaching `/y#d` asks for `/y` inside its
  own load, with a `src` the chain has not seen, and the memo hands back the
  promise still waiting on itself. Nothing threw, and the request never
  answered: in the spec runner the case process ended with "unsettled
  top-level await". A check of the chain is not enough, because a page that
  includes `/y` and `/z` starts both loads at once and neither chain repeats.
  `src/include.js` records, per request, which load includes which, and
  refuses the edge that closes a loop before anything waits on it.
  `spec: includes/loop-of-loads`.
- **An include of a fragment another route does not have is refused, before its
  loaders run.** It used to fall back, which hid a typo, and the loaders ran for
  nothing: one that read a cookie made the page private while it showed the
  fallback. A route's fragments are fixed when it compiles, because one may not
  sit under an `if`, so the name cannot be right on another request.
  `resolveIncludes` rethrows "names no fragment" with the other mistakes.
  `spec: diagnostics/include-route-has-no-fragment`.
- **An external include is resolved before the render, because render is
  synchronous.** Every render function down to the last component is
  `__o += …` string building, and a fetch is not that. So the compiler collects
  what a page declares into `export const externals` and `renderRoute` has the
  answers ready before it calls render, keyed by the src string. That is also
  what lets a prerendered page carry one: it reads the source once at build time
  and is still a file. Making render async instead would have taxed every
  component call for a feature few pages use.
  `spec: includes/prerendered-reads-once`.
- **Includes of one document share the read in progress, not only the copy.**
  A page's includes are resolved together, so two fragments of one document
  start in the same tick, before either read has a copy for the store to hold.
  Both read it: a page that named two sections of one guide asked the source
  twice, which the store's own comment says it exists to prevent.
  `includeResolver` holds each read in flight by URL until it settles.
  `spec: includes/remote-section`.
- **A source nobody allowed throws; a source that is down falls back.** Both
  reached the include as a refusal from the read, and one `catch` turned both
  into the fallback, so a host missing from `proxy.allow` rendered the
  children and the build passed. The src is a literal in the page, so
  `includeResolver` checks it with `checkUrl` before reading and throws a
  message `resolveIncludes` rethrows. A redirect to a host not allowed is
  still the source's doing and still falls back.
  `spec: diagnostics/include-host-not-allowed`.
- **A src that is interpolated cannot be an include.** The set has to be known
  before the render that would produce it, so `src="/docs/${slug}#a"` is a
  compile error rather than a value nobody could resolve in time.
  `spec: diagnostics/include-src-interpolated`.
- **An included region drops its id, and the region keeps it.** A region is
  always rendered where it is declared, so `<transclude src="#id">` is
  always a second copy in the same document. Both carrying the id would be
  invalid HTML, and worse: a swap aimed at `#id` finds whichever came first and
  leaves the other stale. The region's root id is emitted as
  `__named ? ' id="x"' : ''`, the page's render declares `__named = true`, and
  the include calls the region function with `false`. The fragment served over
  HTTP keeps the name, because that is what a swap is matched against. This was
  shipped as a warning first, which was wrong: the warning fired on every use.
  `spec: includes/same-page`.
- **`<transclude>` has no dash, and that is only safe because it never reaches
  the browser.** The compiler consumes it: every form is resolved server-side and
  the tag leaves no trace, so it does not need to be a valid custom element name.
  Two things follow. An app cannot define one, because the build refuses any file
  in `elements/` whose tag has no dash. And an undashed tag reads like it might be void, so
  `<transclude src="#a" />` is the mistake people will make: HTML has no
  self-closing tag here, `/>` is read as `>`, and since the children are the
  fallback the rest of the page becomes them. Silent, and the include still
  works. `sourceCodeLocation.endTag` is absent exactly in that case, which is
  what the guard reads. `spec: diagnostics/include-never-closed`.
- **A file in `elements/` with no dash in its name stops the build.** It used to
  be dropped with a warning, which scrolled past with the rest of the build
  output, and its tag reached the page as written: `<note>` in the page, with
  nothing behind it, and the build green. `spec: diagnostics/element-name-needs-dash`.
- **`transclude` is read before the component table.** An app defining
  `elements/transclude.html` would otherwise shadow the include, and a
  page using it would compile to something else entirely with nothing said.
- **The proxy follows redirects itself, and that is the point.** `redirect:
  'follow'` hands the whole decision to the first response: the check that passed
  on the URL somebody configured says nothing about where hop three landed, and
  a redirect to `169.254.169.254` is the standard way in. `fetchChecked` loops
  with `redirect: 'manual'` and re-runs the allowlist and the address check on
  every hop. `spec: includes/redirects`.
- **Resolving a name is injected, because one runtime cannot do it.** `address.js`
  decides what an address *means* and imports nothing; `lookup.js` turns a name
  into addresses and imports `node:dns`. The core reaches the first and never the
  second, which `portable.test.js` now asserts by name. On workerd there is no
  resolver at all, so the allowlist is the whole defense and the docs say so
  rather than implying the address checks are running everywhere.
- **One IPv4 address has four spellings in IPv6, and only one was read.**
  `::ffff:169.254.169.254` was classified and `::ffff:0:169.254.169.254`,
  `64:ff9b::169.254.169.254` and `::169.254.169.254` all came back allowed. In a
  URL that costs nothing, because the allowlist runs first and nobody writes a
  NAT64 address on one. On the DNS path it costs everything: `lookup.js` hands
  `blockedAddress` whatever the resolver answered, a DNS64 resolver answers in
  `64:ff9b::/96` for a name with no A record, and there the name is allowed and
  only the address is not. `V6_EMBEDS_V4` holds the four prefixes now. The rules
  are disjoint by construction, and the unspecified address and the loopback are
  decided before the table is read, so `::` and `::1` keep their own answers
  rather than reading as an embedded `0.0.0.0`. Two tests were missing in the
  other direction too: nothing asserted that a hat over a *public* address is
  still public, so a rule that matched a prefix and blocked whatever it held
  would have passed the suite. `spec: includes/private-addresses-v6`.
- **Sanitize, then rewrite, then index.** The base is read before `<base>` is
  stripped, cleaning happens before rewriting so nothing rewrites a URL on an
  element about to be removed, and the id table is built last. Indexing first
  leaves the table naming elements the cleaning took out, so `listFragments`
  advertises a fragment that then fails to resolve.
  `spec: includes/sanitize-then-index`.
- **`<base>`, `<link>` and `<style>` are stripped from foreign markup for the
  host page's sake, not the fragment's.** None of them stops at the fragment. A
  `<base>` retargets every relative URL in the document the fragment is inserted
  into, a `<link>` can pull a stylesheet from anywhere, and a `<style>` block is
  unscoped CSS: `p { display: none }` from the source empties the page it lands
  in. `<style>` was missed at first, which left the `<link>` rule half applied.
  A `style` attribute is the other kind and is kept, because it paints one
  element; `proxy.styles: 'strip'` drops those for an app that wants its own
  look. The value is checked, since a misspelling would keep every attribute and
  read exactly like the setting working.
  `spec: diagnostics/proxy-styles-misspelled`.
- **`src/extract.js` never runs on our own pages.** A region here is compiled:
  `<div id="x" fragment>` becomes its own render function and the same markup
  serves it inline and alone, so nothing in that path parses HTML. `extract.js`
  is for a document somebody else wrote, where there is no attribute to read and
  no compiler output to reuse. Pointing it at a page of ours would be a second
  fragment system that disagrees with the first about what an id returns.
- **The slug table is built for the whole document, once.** Working a heading's
  slug out on demand would make the suffix depend on which fragment was asked
  for, so `#notes-1` would name different headings on different requests.
  Explicit ids are all reserved before the first slug is handed out, which is why
  an id further down the document still beats a heading further up.
  `spec: includes/generated-ids`.
- **Template content is not addressable, and `childNodes` is why it looks like it
  is.** A `<template>`'s children live on `.content`, so a walk over
  `childNodes` finds nothing and an id inside one silently resolves to null. That
  is the behavior we want here, but for a reason worth stating: the content is
  inert, so a URL returning it would return markup the source document never
  showed. `kidsOf` returns `[]` for a template on purpose rather than by
  accident. `src/rewrite.js` asks the other question and gets the other answer,
  so the two files keep their own `kidsOf`.
  `spec: includes/template-not-addressable`.
- **The cleaning descends into a template, because a declarative shadow root is
  not inert.** `src/rewrite.js` read `childNodes` too, and there it was a hole
  rather than a decision: nothing inside a `<template>` was visited, so a script,
  an `on*` handler and a `javascript:` URL all traveled untouched. Inert content
  would make that harmless, and `<template shadowrootmode="open">` is not inert.
  It becomes a real shadow tree in the page that includes it and a `<script>` in
  there runs, on the including page's origin. So `kidsOf` in that file reads
  `.content` when a node has one, and asks for the field rather than the tag
  name: `<template>` inside `<svg>` is an ordinary foreign element whose children
  are on `childNodes`, and a check for the name walks past them. `baseOf` keeps
  `ownKidsOf`, which does not descend, and takes a `<base>` only in the HTML
  namespace. Both are the same rule: honor a base the browser would have honored.
  Template content is inert and `<base>` inside `<svg>` is an SVG element of that
  name, so either one would point every relative URL in the document at a host
  the source never used. `spec: includes/sanitize`.
- **SVG animation is stripped, because it writes an attribute after the check has
  read it.** `<animate attributeName="href" to="javascript:alert(1)">` inside an
  `<a>` leaves an anchor navigating to a value the scheme check never saw, and
  `<set>` does the same with no animation at all. `to` is not the only carrier:
  `from` holds one, and `values` is a semicolon list where the URL can be any
  item, so a scheme check there has to split the list and know which attribute
  names hold a URL. Refusing `animate`, `set`, `animateMotion` and
  `animateTransform` is the smaller rule. It costs animation in foreign SVG,
  which is less than this sanitizer already spends on `<style>`.
  `spec: includes/sanitize`.
- **A scheme is what the browser reads, not what the bytes spell.** The
  sanitizer read a URL attribute's scheme with a regex on the raw value, so
  `href="java&#9;script:alert(1)"` — a tab inside the word — matched no scheme,
  read as a relative URL, and was kept. Then `absolutize` ran it through
  `new URL`, which strips the tab the way a browser does, and wrote a live
  `javascript:` back out. A leading control character did the same, and it
  reached `href`, `xlink:href`, `action` and every other URL attribute, so a
  click on transcluded markup ran script on the including page's origin. The
  browser removes ASCII tab, newline and return from a URL wherever they sit and
  ignores leading C0 controls before it reads the scheme; `schemeOf` in
  `src/rewrite.js` normalizes the same way before matching, and `absolutize` now
  rebases only a relative URL or an `http`/`https`/`ftp` one rather than running
  everything through `new URL`. A form feed inside the scheme is left alone,
  because the URL parser does not strip that one either. Eight vectors in
  `test/rewrite.test.js`. `spec: includes/sanitize`.
- **XML 1.0 cannot carry a C0 control, so one has to be dropped before it is
  written.** A feed and a sitemap escape the five metacharacters and stop there,
  which is right for injection and silent about control characters: a `\x00` or
  a `\x08` in a title an app built from user content is legal in none of escaped
  text, a CDATA section, or anywhere else, and one makes the whole document
  unparseable for every reader — a denial of service off a single item.
  `xmlSafe` in `src/feed.js` and `src/sitemap.js` strips the C0 range except
  tab, newline and return, which are the three XML keeps. Stripped rather than
  escaped, because none of them stands for a character.
  `spec: feeds/xml-control-chars`.
- **A parser reads some elements' content as text, and the walk never cleans
  it.** parse5 keeps the content of `<xmp>`, `<plaintext>`, `<listing>`,
  `<noembed>` and `<noframes>` as raw text, so `sanitize` recursed past a
  `<img onerror>` hidden in one without seeing it, and it survived to the page
  that included the fragment. Whether a browser reads that content as text is not
  a settled question either: `<noembed>` depends on embed support and
  `<noframes>` on the frames flag, neither of which parse5 models, so the two can
  disagree and the markup parses live. The five are on `STRIP` now, next to
  `<script>`. Comments go the same way and for a neighboring reason: a foreign
  comment renders nothing, its boundary is a known confusion surface — a
  conditional comment, a stray `--!>` — and the compiler already drops comments
  from a page it builds, so a fragment matches. `test/rewrite.test.js` covers
  both, and the mutation vectors that found them are in the commit.
  `spec: includes/sanitize`.
- **A route that is not in the table still fails like one.** `/sitemap.xml` and
  the feed had no `try`, so a throw in a page's `paths()` or a feed's `items()`
  — both usually a database read — slipped past the app's `internalError` to
  Hono's default handler, which the app never configured and cannot report
  through. Both are wrapped now, with phases `sitemap` and `feed` and a null
  `route`, which is why `report` reads `at?.route` rather than assuming a truthy
  `at` carries one. The seam that pages a human covers every failed request
  again, not most of them. `spec: production/on-error-sitemap-feed`.
- **Report-only is a header, never a meta.** A browser ignores
  `content-security-policy-report-only` in a `<meta>`, and the policy went out
  that way: `reportOnly: true` reported nothing for scripts and styles, and
  only `frame-ancestors`, which rode in the shared header, could report. Now
  `withPolicy` writes no meta in that mode, `headerPolicy` sends no shared
  header, and `reportOnlyHeader` builds the whole policy from each document.
  `sendRendered`, the static handler in `app.js` (once per file, kept on the
  entry) and `renderPage` in `bin/dev.js` set it. A fragment gets none. A page
  on a static host that runs none of this carries no policy in this mode.
  `spec: security/csp-report-only`.
- **`${}` in a `<script>` or a `<style>` is a compile error, and `json()` is the
  one way through.** Text in those two is raw text: escaping it would change what
  the browser reads, since `&amp;` is an ampersand in prose and four characters
  in JavaScript. So `emitText` emitted `__str`, which does not escape, and
  `<div><script>var a = "${x}"</script></div>` wrote a value straight into code.
  A top-level `<script>` in a page is read as a block and never hit this; a
  nested one is markup and did. No escape fixes it either: a value closing the
  string it was written into runs whatever follows, which is a fact about
  JavaScript rather than about markup. `json()` answers the narrower question,
  JSON with `< > &` and U+2028/9 as `\uXXXX`, and `assertRawTextSafe` allows it
  only as the entire text of the script. It is in `GLOBALS` so it resolves to the
  runtime rather than to a field of the page's data. For a style there is no
  carve-out: read the value through a custom property, which is an attribute and
  is escaped. Write U+2028 and U+2029 as escapes in source, never as literals; a
  raw one inside a regex literal is a line terminator and the file will not
  parse, which happened twice writing this.
  A top-level `<style>` is a block too, the page's or the element's stylesheet,
  and it went out as written: `${color}` reached the browser as those
  characters with the build green. `splitBlocks` now runs it through
  `assertRawTextSafe` as well. A top-level `<script>` does not: it is client
  code, bundled, and `${}` there is JavaScript's own template syntax.
  `spec: diagnostics/page-style-takes-no-expression`.
- **A region name is attacker input, so look it up with `Object.hasOwn`.**
  `page.regions?.[region]` answered for everything on `Object.prototype`:
  `?fragment=constructor` found `Object`, truthy and callable, so the region was
  "found". `hasRegion` is the check an action runs behind, so that name ran the
  action and then replied with whatever `Object(data)` stringifies to instead of
  the 404 the guard exists to send. `__proto__` gave a 500 instead. `regionOf` is
  the one lookup now, own properties only and the value has to be a function.
  `spec: fragments/prototype-name`.
- **A literal `${` is written `\${`, and the comment above the scanner said for a
  long time that it could not be written at all.** The escape is in
  `splitInterpolations` and has been. A bare `${` is read as an interpolation, so
  `${}` in prose still fails with `bad expression "": empty expression` and a line
  number in the compiled file rather than the source. Passing examples in from the
  loader also works and is what most of `www/` does, because a JS string can hold
  them without either escape. `spec: markdown/escape`.
- **The escape was applied to text and not to attributes.** `emitAttrs` took the
  static branch and wrote `attr.value` rather than the parts
  `splitInterpolations` had already unescaped, so `title="\${name}"` in the
  source put a backslash in the page. Text was right the whole time, which is why
  nobody saw it. If you touch either path, `test/markdown.test.js` asserts both.
  `spec: routing/escape-in-attribute`.
- **Markdown is converted in exactly two readers, and they must not disagree.**
  `plugin.js`'s `read` compiles the page; `typecheck.js`'s `sourceOf` reads the
  same page to collect its names. Both go through `sourceOf` in `src/markdown.js`.
  A third reader that calls `fs.readFileSync` directly type-checks Markdown as
  HTML, which parses, produces no names, and reports nothing.
- **A diagnostic in a `.md` page is an offset into the converted HTML.**
  `bin/check.js` asks `checker.sourceFor(file)` rather than reading disk. Reading
  disk put the caret under an unrelated word several lines from the mistake, and
  looked authoritative doing it. A real position needs a source map from the
  conversion, and the conversion belongs to the app.
- **A closing script tag inside a `<script server>` block ends it in Markdown
  too.** This is the ordinary HTML parser rule, and it bites harder here: the
  rest of the loader renders as prose and the page still builds. `examples/markdown`
  hit it on the first run, in a comment.
- **Three places decide what a page file is.** `PAGE_EXTS` in `routes.js`, the
  watcher in `plugin.js`, and the watcher in `bin/dev.js`. The dev server is a
  separate program and this is the fifth thing that has to change in two places.
- **The build cannot see a gate in `app/server.js`, and the failure looks like a
  success.** Middleware never runs during a build, so a page behind a payment or
  auth check is rendered, written to `dist/static`, counted in "4 pages
  prerendered" and then served by any static host. A layout guard is caught
  because the build runs layout loaders and a guard reads a cookie. Nothing runs
  `app/server.js`. `export const gated` is the declaration, `src/gate.js` is the
  matcher, and every mistake here fails open, so both mistakes are refused:
  `readGated` takes anything that is not a list of paths, and the build takes an
  entry that covers no route, no URL a `paths()` names, and no public file.
  `spec: middleware/gated`, `spec: diagnostics/gated-not-a-path`,
  `spec: diagnostics/gated-covers-nothing`.
- **`gated` reaches the runtime through `routes.json`, not through a second
  config key.** `sitemapEntries` reads `manifest.gated`, which is how the written
  sitemap and the `/sitemap.xml` route leave out the same URLs. Two lists would
  be two answers about what a crawler is invited to. `spec: middleware/gated`.
- **The sitemap merges a path it already has, rather than keeping the first copy
  of it.** A page that exports `paths()` puts its URLs in the list with nothing
  but the path on them, because the route table holds no dates. The documented
  way to date those pages is `entries: posts.map((post) => ({ path, lastmod }))`,
  which names the same URLs a second time. Keeping the first mention and dropping
  the second added a `lastmod` to nothing: 133 posts, a sitemap without one date
  in it, and no error anywhere. `sitemapEntries` keys a `Map` by path, and a
  later mention fills its fields in on the first. A field the later mention
  leaves `undefined` keeps the earlier value. A spread did not, so
  `{ lastmod: post.updated }` for a post with no date cleared the date a first
  mention gave. The key is the path as the `loc` writes it, encoded: keyed as
  written, `/p/a b` from `paths()` and `/p/a%20b` from `entries` were listed
  twice. `urlFor` encodes each param, so `/p/a?b` is no longer another URL.
  A later
  `null` is a value, so it clears the field: a fourth drill kept the earlier
  one. A sixth drill found two more spellings of one URL that stayed two: an
  escape in lowercase hex beside the same one in capitals, and an entry for
  `/p/a%20b` beside `gated: ['/p/a b']`, which the gate matched as written.
  The key writes escapes in capitals, and every mention meets the gate
  decoded. `[`, `]`, `|` and `^` are encoded, as RFC 3986 asks.
  `spec: feeds/sitemap-entries`, `spec: feeds/sitemap-values`,
  `spec: feeds/sitemap-param-characters`, `spec: feeds/sitemap-gated-entry`.
- **A sitemap field outside the protocol fails the build, rather than being
  written as given.** `changefreq: 'often'` and `priority: 7` went out as they
  were, in a sitemap the schema refuses, and a crawler drops such a field
  without a word. A fourth drill left them out with no error, which hides the
  same mistake. `checkEntries` refuses a `changefreq` that is not one of the
  seven words, and a `priority` that is not a number from 0 to 1, the string
  `'0.5'` too. A falsy `changefreq` and a `priority` of `null` or `''` are
  none, as before.
  `spec: diagnostics/sitemap-changefreq`, `diagnostics/sitemap-priority`.
- **A param is encoded in its URL and decoded in its file name.** `urlFor`
  joined params as they were, and two readers disagreed about the result. The
  build wrote `a?b` to `p/a?b/index.html` and listed `/p/a?b` as prerendered,
  which a browser reads as `/p/a` with a query. A request for `/p/a%3Fb` or
  `/p/50%25` missed the file, because Hono leaves `%3F` and `%25` encoded in
  `c.req.path`, and the server rendered the page again. A param `a/b` wrote
  the file of the nested URL `/p/a/b`, and `..` wrote over the home page. Now
  `urlFor` encodes each param, and a rest param keeps its slashes. `pathFor`
  gives the same path decoded: the build writes the file there and matches a
  gate against it, as before. The prerendered handler decodes each segment of
  the request path before it looks a page up. `refuseParams` fails the build
  on a `/` in a param that is not a rest param, and on an empty segment, `.`
  or `..`.
  `spec: production/prerender-param-characters`,
  `diagnostics/prerender-param-slash`, `diagnostics/prerender-param-dot`,
  `feeds/sitemap-param-characters`.
- **A sitemap's sheets are files, not `?p=`.** Past `limit`, the index once
  named `/sitemap.xml?p=0` and on, and the build wrote only the index to
  `dist/static`. A static host ignores a query, so every sheet it served was the
  index again: a crawler read a loop and no URL. `sitemapFiles` returns every
  file by its path, the build writes them all, and the server answers the same
  paths from the same list. A sheet the list does not name is a 404 in both.
  `spec: feeds/sitemap-index`.
- **An `exclude` pattern is read with `search`, not `test`.** `RegExp.test` on
  a pattern with the `g` flag starts where the last call stopped, so
  `/^\/draft\//g` left out `/draft/a`, kept `/draft/b`, and left out
  `/draft/c`. Nothing failed, and the sitemap listed half the drafts. `search`
  starts at the beginning every time. It also reads a number as a pattern, so
  `5` in `exclude` left out every path with a 5 in it. An item that is not a
  string or a `RegExp` is refused. A rule was tested on each mention as it was
  written, before the merge, so `exclude: ['/p/a b']` left out the route's
  mention and kept the entry for `/p/a%20b`, and the URL was listed. A fifth
  drill found it. A rule is now tested on the encoded path, the merge key.
  `spec: feeds/sitemap-values`, `spec: diagnostics/sitemap-exclude`,
  `spec: feeds/sitemap-exclude-encoded`.
- **`src/gate.js` has no imports on purpose.** The sitemap reads it at runtime on
  every runtime, so it must not drag `prerender.js` and its context builder into
  a worker bundle. `test/portable.test.js` names every module the core reaches,
  so adding one there is a decision rather than a side effect.
- **Nothing installs Vite or TypeScript for you.** Both are optional peers, and
  npm skips an optional peer rather than installing it alongside the package. It
  also brings no peer at all for `file:..`, which is how the apps here depend on
  the package. So every app in this repository lists Vite and TypeScript in its
  own `devDependencies`, and so does what `create/templates/*` scaffolds. Those
  entries look redundant and are the only thing that installs either one.
  Measured both ways when Vite was still required: from a tarball it landed, from
  a path it did not.
- **Only `src/vite.js` may import `vite`.** It is an optional peer because
  `bin/build.js` and `bin/dev.js` are the only two things that load it and
  nothing on the serve path does, so a container running a built app should not
  carry a bundler it will never call. A static `import … from 'vite'` anywhere
  else puts it back and says nothing: the module graph resolves at load, so the
  first symptom is a server that will not start, with a resolver error naming a
  file inside this package. `loadVite()` is a dynamic import behind a message
  that says what to install, and `test/vite.test.js` runs a copy of the module
  where vite cannot resolve, because that is the only way to see what the
  author sees.

## Testing

The rule the tests are built on: **after `bind` and `update`, the DOM must
serialize to exactly what a full render of those props produces.** One assertion
catches index errors, bad splits, escaping drift and missed attributes.
`spec/runner/dom.js` is a parse5-backed DOM to run it in Node.

Falsify before trusting. Break a mechanism on purpose and confirm only its own
tests fail. Several gaps in coverage were found exactly this way.
