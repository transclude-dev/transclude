// Type checking and type extraction, both by TypeScript 7: the Go compiler as
// a child process, driven through its API over a synchronous channel.
//
// Shims live in memory at `<file>.html.js`, never on disk. Naming them after the
// source file is what makes their relative imports resolve the way the author
// wrote them. A shim in a parallel directory would have to rewrite every import,
// and rewriting is where source mapping breaks down.
//
// JavaScript rather than TypeScript because a JSDoc `@type` in the author's own
// `<script element>` is honored in a .js file and silently ignored in a .ts one.
//
// Shims are self-contained: route contexts and component props are inlined as
// type literals rather than imported. transclude-env.d.ts is written *from* the shims,
// so it cannot also be an input to them.

import fs from 'node:fs';
import path from 'node:path';
import { version as tsVersion } from 'typescript';
import { AMBIENT_NAMES } from './compiler/ambient.js';
import { buildEndpointShim, buildShim, originalOffset } from './compiler/shim.js';
import { readBehavior, readFlags } from './compiler/index.js';
import {
  LAYOUT_FILE,
  layoutChain,
  layoutId,
  resolveRoutesDir,
  scanLayouts,
  scanRoutes,
} from './routes.js';
// Aliased: this file has its own `sourceOf`, which is the one that reads disk.
import { MARKDOWN_EXT, sourceOf as htmlFrom } from './markdown.js';
import { elementDirs, inElementDirs } from './elements.js';

// The version is checked before the API is imported, because the import is what
// fails on the wrong version: 5.x has no sync API to import, and a resolution
// error names a package path rather than the fix.
if (!/^7\./.test(tsVersion)) {
  throw new Error(
    `[transclude] transclude-check drives TypeScript 7 and this project has ${tsVersion}. ` +
      `Install it: npm install -D typescript@7`,
  );
}

// The 7.x API: a Go compiler as a child process, spoken to synchronously. A
// 7.x minor has moved it once already, so the import and the shape are both
// checked rather than trusted. A moved subpath fails loudly with the wrong
// name. A renamed flag does not fail at all: an undefined bit ORs into
// TYPE_FORMAT as nothing and types print wrong without a word. Either way the
// refusal names what moved and the version that held still.
const TESTED = '7.1.2';

/**
 * The compiler's API, or the refusal naming what moved.
 *
 * Exported for its test, which is the only way to falsify a failure that needs
 * a TypeScript that does not exist yet.
 *
 * @param {{ API?: object, DiagnosticCategory?: object,
 *   NodeBuilderFlags?: Record<string, number> }|null} api what importing the
 *   sync API gave
 * @param {string} version the TypeScript that gave it
 * @returns {{ API: any, DiagnosticCategory: any, NodeBuilderFlags: Record<string, number> }}
 *   the module, once its shape holds
 * @throws when the subpath or a name this file drives is gone
 */
export function refuseMovedAPI(api, version) {
  const missing = ['API', 'DiagnosticCategory', 'NodeBuilderFlags'].filter(
    (name) => !api?.[name],
  );
  for (const flag of [
    'NoTruncation',
    'InTypeAlias',
    'UseFullyQualifiedType',
    'UseSingleQuotesForStringLiteralType',
  ]) {
    // Only once the enum itself is there: a missing enum already says enough.
    if (api?.NodeBuilderFlags && typeof api.NodeBuilderFlags[flag] !== 'number') {
      missing.push(`NodeBuilderFlags.${flag}`);
    }
  }

  if (missing.length) {
    throw new Error(
      `[transclude] TypeScript ${version} moved the API this checker drives: ` +
        `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} gone. ` +
        `Pin the version that held still: npm install -D typescript@${TESTED}`,
    );
  }
  // On one line on purpose. A block comment holding a newline between `return`
  // and its operand is a line terminator to the parser, and ASI turns the whole
  // thing into `return;`. Measured: the checker came back undefined.
  const held = /** @type {{ API: any, DiagnosticCategory: any, NodeBuilderFlags: Record<string, number> }} */ (api);
  return held;
}

// 7.1 dropped `unstable` from the path and left nothing at the old one, so each
// version answers to exactly one of these.
const stable = await import('typescript/sync').catch(() => null);
// @ts-ignore The TypeScript checking this file is 7.1, which has no such path.
const unstable = await import('typescript/unstable/sync').catch(() => null);
const syncAPI = stable ?? unstable;

const { API, DiagnosticCategory, NodeBuilderFlags } = refuseMovedAPI(syncAPI, tsVersion);

// What a filesystem callback answers to mean "not mine, ask the disk". 7.1 has a
// value for it and reads `undefined` as "no such file". 7.0 has no such value
// and reads `undefined` as this, which is what the name holds there.
const callbacks = await import('typescript/fs').catch(() => null);
const ASK_DISK = callbacks?.serverFS.useOS;

/**
 * A filesystem that answers from memory first and from the disk after.
 *
 * Every callback is named because 7.1 refuses a filesystem that leaves one out.
 *
 * @param {(name: string) => string|undefined} contentOf the file's text, or
 *   undefined for a file that is not in memory
 */
const overDisk = (contentOf) => ({
  fileExists: (name) => (contentOf(name) === undefined ? ASK_DISK : true),
  readFile: (name) => contentOf(name) ?? ASK_DISK,
  directoryExists: ASK_DISK,
  getAccessibleEntries: ASK_DISK,
  realpath: ASK_DISK,
  stat: ASK_DISK,
  writeFile: ASK_DISK,
  removeFile: ASK_DISK,
});

/**
 * The first snapshot of a project.
 *
 * This and the two below are the calls 7.1 renamed, one function each, so the
 * checker reads the same on both. They go when the peer range drops 7.0.
 */
const openSnapshot = (api, configPath) => {
  if (api.createSnapshot) return api.createSnapshot({ openProjects: [configPath] });
  return api.updateSnapshot({ openProjects: [configPath] });
};

/**
 * The snapshot after `snapshot`, with only the named files read again.
 *
 * 7.1 notes the change and leaves the old program standing unless it is told to
 * `ensurePrograms`. Without that an edited file goes on answering with its old
 * types, and a new file is not found.
 */
const nextSnapshot = (api, snapshot, configPath, files) => {
  if (snapshot.update) return snapshot.update({ fileNotifications: files, ensurePrograms: true });
  return api.updateSnapshot({ openProjects: [configPath], fileChanges: files });
};

/** The project a config file names. 7.1's own `getProject` takes an id. */
const projectIn = (snapshot, configPath) => {
  if (snapshot.getConfiguredProject) return snapshot.getConfiguredProject(configPath);
  return snapshot.getProject(configPath);
};

/**
 * Annotations are optional, so `noImplicitAny` is off: an unannotated parameter
 * is `any` rather than an error, and the author writes plain modern JavaScript.
 * That would normally allow reading an undeclared property on a type that came
 * from an object literal. The shim gets that back by remapping the keys, so
 * `${user.nmae}` is still an error.
 *
 * `strictNullChecks` stays on: `querySelector` really can return null, and that
 * is a bug rather than a matter of taste. `typecheckStrict: true` in the config turns the
 * rest on for anyone who wants it.
 *
 * Written as tsconfig JSON rather than option objects, because the 7.x API
 * loads a project from a config file. Ours never exists: the filesystem the
 * compiler is given serves it from memory, next to the shims.
 */
const configJson = (strict, files) =>
  JSON.stringify({
    compilerOptions: {
      target: 'esnext',
      module: 'esnext',
      moduleResolution: 'bundler',
      lib: ['esnext', 'dom'],
      strict,
      strictNullChecks: true,
      noImplicitAny: strict,
      noEmit: true,
      skipLibCheck: true,
      allowJs: true,
      checkJs: true,
      types: [],
    },
    files,
  });

// `UseFullyQualifiedType` is what makes a name the app declared resolvable
// somewhere else. Without it a `@typedef {…} Post` in the app prints as `Post`,
// which means something in the file it came from and nothing in
// transclude-env.d.ts, where it landed as an undeclared name. These were
// `TypeFormatFlags` before 7; the four names survived the move.
const TYPE_FORMAT =
  NodeBuilderFlags.NoTruncation |
  NodeBuilderFlags.InTypeAlias |
  NodeBuilderFlags.UseFullyQualifiedType |
  NodeBuilderFlags.UseSingleQuotesForStringLiteralType;


/**
 * The checker, and everything it needs held in one closure.
 *
 * This is long and stays long: every helper below reads the language service,
 * the shim map or the resolved project, and handing each of them five arguments
 * instead would be more to read rather than less. It is a list of small named
 * functions, in this order:
 *
 *   the language service     host, install, sourceOf
 *   reading a type back      exportTypeOf, expand, resolveNames, and the four
 *                            `…TypeOf` shorthands
 *   finding the project      elementFiles, ancestorsOf; layouts come from routes.js
 *   what a shim is given     contextLiteral, endpointLiteral, mergeTypes
 *   building them            build, refresh
 *   what callers use         the returned object
 *
 * `build` is the one to read first. It compiles every shim in dependency order,
 * which is the only order that resolves: an element depends on nothing, a layout
 * on the layouts above it, a page on its whole chain.
 *
 * @param {import('./defaults.js').Config & { root: string }} options the config,
 *   with the root `loadProject` found. Everything past the four directories is
 *   ignored, and taking the whole config is what lets a caller pass it through.
 * @returns {{ files: Function, sourceFor: Function, update: Function,
 *   rebuild: Function, check: Function, quickInfo: Function, describe: Function,
 *   dispose: Function }}
 */
/**
 * The checker, as its callers use it.
 *
 * Written out because two of them are not `bin/check.js`: the editor server
 * holds one open, and the dev server reports through one in the background. A
 * member typed `Function` satisfies every call and checks none of them.
 *
 * @typedef {{
 *   files: () => string[],
 *   sourceFor: (file: string) => string,
 *   update: (file: string, source: string) => void,
 *   rebuild: () => void,
 *   dispose: () => void,
 *   check: (file: string) => import('./diagnostics.js').Diagnostic[],
 *   quickInfo: (file: string, offset: number) =>
 *     { text: string, documentation: string }|null,
 *   describe: () => Parameters<typeof import('./compiler/types.js').emitTypes>[0],
 * }} Checker
 */

/**
 * @param {{ root: string, appDir?: string, elementsDir?: string|string[],
 *   routesDir?: string, typecheckStrict?: boolean,
 *   markdown?: ((source: string, file: string) => string)|null }} options
 * @returns {Checker}
 */
export function createChecker({
  root,
  appDir = 'app',
  elementsDir = 'elements',
  routesDir = 'routes',
  typecheckStrict = false,
  markdown = null,
}) {
  const app = path.resolve(root, appDir);
  const shims = new Map();
  const overlays = new Map();

  const shimPath = (file) => `${file}.js`;

  // The project file the compiler is asked to open. It never touches disk: the
  // filesystem below serves it from memory, regenerated whenever the shim set
  // changes, because its `files` list is the shim list.
  const configPath = path.join(root, '.transclude-check.tsconfig.json');

  // The compiler, a child process. The config and the shims come from memory.
  // Everything else is on disk, which is how the app's own imports and the libs
  // resolve without this file listing them.
  const api = new API({
    cwd: root,
    fs: overDisk((name) => {
      if (name === configPath) return configJson(Boolean(typecheckStrict), [...shims.keys()]);
      return shims.get(name)?.code;
    }),
  });

  // One snapshot at a time, rebuilt lazily. `install` records what changed and
  // the next question re-snapshots with exactly those invalidations, so a
  // build's forty installs cost one program rather than forty.
  let snapshot = null;
  const dirty = { changed: new Set(), created: new Set() };

  const current = () => {
    if (snapshot && !dirty.changed.size && !dirty.created.size) return snapshot;

    // The open is ref-counted and persists across snapshots, so the project is
    // named once and invalidated after. The old snapshot goes last, because 7.1
    // builds the new one from it.
    const previous = snapshot;
    snapshot = previous
      ? nextSnapshot(api, previous, configPath, {
          changed: [...dirty.changed, configPath],
          created: [...dirty.created],
        })
      : openSnapshot(api, configPath);
    previous?.dispose();
    dirty.changed.clear();
    dirty.created.clear();

    const project = projectIn(snapshot, configPath);
    if (!project) throw new Error('[transclude] the compiler did not open the shim project');
    return snapshot;
  };

  const projectOf = () => projectIn(current(), configPath);
  const programOf = () => projectOf().program;
  const checkerOf = () => projectOf().checker;

  const install = (file, built) => {
    const name = shimPath(file);
    (shims.has(name) ? dirty.changed : dirty.created).add(name);
    shims.set(name, built);
    return built;
  };

  // An overlay is already HTML: the editor hands over what it is checking, and a
  // Markdown page is checked as the page it compiles to. Off disk, it is not.
  const sourceOf = (file) =>
    overlays.get(file) ?? htmlFrom(file, fs.readFileSync(file, 'utf8'), markdown);

  /** The type of one of a shim's marker exports. What tsc made of the file. */
  const exportTypeOf = (file, name) => {
    const source = programOf().getSourceFile(shimPath(file));
    if (!source) return 'unknown';

    const checker = checkerOf();
    const moduleSymbol = checker.getSymbolAtLocation(source);
    const data =
      moduleSymbol &&
      checker.getExportsOfModule(moduleSymbol).find((symbol) => symbol.name === name);
    if (!data) return 'unknown';

    const type = checker.getTypeOfSymbol(data);
    const text = type ? checker.typeToString(type, undefined, TYPE_FORMAT) : 'unknown';
    return text === 'any' ? 'unknown' : text;
  };

  // `UseFullyQualifiedType` prints a named type as `import('/abs/file').Name`.
  // Inside a shim that resolves and is what keeps a prop structurally checked.
  // In transclude-env.d.ts it does not: a shim path is `<file>.js` for an .html
  // file nobody can import, and an absolute path would name this machine.
  // Either quote: 5.x printed double and 7 prints single.
  const QUALIFIED = /import\((["'])([^"']+)\1\)\.([A-Za-z_$][\w$]*)/g;

  /**
   * The type a name stands for, expanded. `InTypeAlias` is what stops tsc
   * printing the alias for the type it was asked to print, so this returns the
   * shape rather than the name again. A type naming itself terminates: the
   * placeholder is in place before the expansion is resolved.
   */
  const expand = (file, name, into) => {
    const key = `${file}\0${name}`;
    const already = into.byKey.get(key);
    if (already) return already;

    const program = programOf();
    // tsc prints the path with no extension, and a shim is the source it names
    // plus `.js`.
    const source = program.getSourceFile(file) ?? program.getSourceFile(`${file}.js`);
    const checker = checkerOf();
    const moduleSymbol = source && checker.getSymbolAtLocation(source);
    const symbol =
      moduleSymbol && checker.getExportsOfModule(moduleSymbol).find((s) => s.name === name);
    // Two files can each declare a `Post`, and one name cannot mean both.
    let display = name;
    for (let n = 2; into.text.has(display); n++) display = `${name}_${n}`;
    if (!symbol) return display;

    into.byKey.set(key, display);
    into.text.set(display, '');
    const declared = checker.getDeclaredTypeOfSymbol(symbol);
    into.text.set(display, resolveNames(checker.typeToString(declared, undefined, TYPE_FORMAT), into));
    return display;
  };

  /**
   * Every qualified name in a type string, replaced by a bare one. What the
   * compiler declares for itself is left to the emitted file, which writes the
   * same shapes from `ambient.js`; anything else is the app's and is expanded.
   */
  const resolveNames = (type, into) =>
    type.replace(QUALIFIED, (_, quote, file, name) =>
      AMBIENT_NAMES.has(name) ? name : expand(file, name, into),
    );

  const dataTypeOf = (file) => exportTypeOf(file, '__data');
  const propTypeOf = (file) => exportTypeOf(file, '__propTypes');
  const memberTypeOf = (file) => exportTypeOf(file, '__members');
  const stateTypeOf = (file) => exportTypeOf(file, '__state');

  // ---- the project, in the only order that resolves ------------------------

  const elementFiles = (dir) =>
    readDirSafe(dir)
      .filter((entry) => entry.endsWith('.html') && entry.slice(0, -5).includes('-'))
      .map((entry) => path.join(dir, entry));

  // Every element directory, as the plugin reads them. A directory only the
  // plugin knew would compile an element this would check as a page.
  const elementRoots = elementDirs(app, elementsDir);
  const componentFiles = () => elementRoots.flatMap(elementFiles);

  // The file decides whether the element has a shadow root, so it also decides
  // what `this.shadowRoot` means inside its <script element>. Read with the compiler's
  // own reader, or the types would describe a different element than the one
  // that ships.
  const isShadow = (file) => Boolean(safeFlags(file).shadow);

  const safeFlags = (file) => {
    try {
      return readFlags(fs.readFileSync(file, 'utf8'), path.basename(file));
    } catch {
      // A file that will not parse is reported by the checker itself. Guessing
      // light here only decides which shim shape it gets while that is fixed.
      return {};
    }
  };

  /** The layouts above one layout, outermost first. Its own id is left out. */
  const ancestorsOf = (id, layouts) => {
    const dir = id === 'root' ? '' : id.split('-').join(path.sep);
    return layoutChain(path.join(dir, LAYOUT_FILE), layouts).filter((above) => above !== id);
  };

  /** Later wins, which is what a nearer layout should do. */
  const mergeTypes = (types) =>
    types
      .filter((type) => type && type !== 'unknown')
      .reduce(
        (left, right) => (left === '{}' ? right : `Omit<${left}, keyof ${right}> & ${right}`),
        '{}',
      );

  // `request` is the platform's `Request`, not a router's wrapper. Reading a form
  // is `await request.formData()` and nothing to look up. It is null while
  // prerendering, where there is no request to read.
  //
  // `action` is whatever the page's handler for this method returned, so a POST
  // and a GET render through the same loader.
  //
  // `response` is the part of the answer that is not markup. Change it, since the
  // object is shared with every loader in the chain and with the server, or return
  // a `Response` to answer the request yourself and skip rendering.
  //
  // `cookies` reads the request and writes into that same envelope. `__Cookies`
  // is defined by the shim, which is the only thing that reads this string.
  /**
   * What an endpoint's handler is handed. The same route context a loader gets,
   * without the two parts that only exist because a page renders: `layout` is
   * added by the chain walk, and `request` is never null because prerendering
   * never runs an endpoint.
   */
  const endpointLiteral = (params) =>
    `{ url: string; params: { ${params.map((name) => `${name}: string`).join('; ')} }; ` +
    `route: { id: string; pattern: string; path: string }; ` +
    `request: Request; fragment: string | null; ` +
    `response: { status: number; headers: Headers }; cookies: __Cookies; ` +
    `absolute: (path: string) => string; revalidateTag: (tag: string) => void; ` +
    `after: (work: Promise<unknown>) => void }`;

  const contextLiteral = (params, layoutType) =>
    `{ url: string; params: { ${params.map((name) => `${name}: string`).join('; ')} }; ` +
    `route: { id: string; pattern: string; path: string }; ` +
    `layout: ${layoutType}; request: Request | null; fragment: string | null; ` +
    `action: unknown; response: { status: number; headers: Headers }; ` +
    `cookies: __Cookies; ` +
    `absolute: (path: string) => string; revalidateTag: (tag: string) => void; ` +
    `after: (work: Promise<unknown>) => void }`;

  /**
   * Builds every shim in dependency order: components depend on nothing, a
   * layout on the layouts above it, a page on its whole chain. Each step asks
   * tsc what the previous one produced.
   */
  const build = () => {
    // Light and shadow elements take props the same way, so they are checked
    // the same way and their prop types reach whatever renders them.
    const componentProps = new Map();
    const componentMembers = new Map();
    const files = componentFiles();
    for (const file of files) {
      install(file, buildShim(sourceOf(file), { kind: 'component', shadow: isShadow(file) }));
    }
    for (const file of files) {
      const tag = path.basename(file, '.html');
      componentProps.set(tag, propTypeOf(file));
      // An element with no behavior registers nothing, so it has no accessors
      // and no members. Saying otherwise in transclude-env.d.ts would be a claim
      // the browser does not back up.
      // The shim is what knows the member types. Whether the element registers
      // at all is one rule, read out of the block by `readBehavior`, because the
      // compiler and the plugin ask the same question and have to agree.
      const members = memberTypeOf(file);
      const declares = readBehavior(sourceOf(file), tag);
      componentMembers.set(tag, {
        members: members && members !== '{}' ? members : null,
        state: declares.state ? stateTypeOf(file) : null,
        upgrades: declares.behavior,
      });
    }

    const layouts = scanLayouts(resolveRoutesDir(app, routesDir));
    const layoutData = new Map();

    for (const [id, file] of [...layouts].sort((a, b) => depthOf(a[0]) - depthOf(b[0]))) {
      const above = mergeTypes(ancestorsOf(id, layouts).map((ancestor) => layoutData.get(ancestor)));
      install(
        file,
        buildShim(sourceOf(file), {
          kind: 'layout',
          contextType: contextLiteral([], above),
          componentProps,
        }),
      );
      layoutData.set(id, dataTypeOf(file));
    }

    const { routes, endpoints, notFound } = scanRoutes(resolveRoutesDir(app, routesDir));

    for (const route of endpoints) {
      install(route.file, buildEndpointShim(sourceOf(route.file), {
        contextType: endpointLiteral(route.params),
      }));
    }

    const pages = new Map();
    for (const route of [...routes, notFound].filter(Boolean)) {
      const above = mergeTypes(layoutChain(route.rel, layouts).map((id) => layoutData.get(id)));
      const context = contextLiteral(route.params, above);
      install(
        route.file,
        buildShim(sourceOf(route.file), { kind: 'page', contextType: context, componentProps }),
      );
      pages.set(route.id, { route, context });
    }

    return { componentProps, componentMembers, layouts, layoutData, pages };
  };

  let project = build();

  const endpointFor = (file) => {
    const { endpoints } = scanRoutes(resolveRoutesDir(app, routesDir));
    return endpoints.find((route) => route.file === file) ?? null;
  };

  const contextFor = (file) => {
    if (path.basename(file) === LAYOUT_FILE) {
      const id = layoutId(path.relative(resolveRoutesDir(app, routesDir), path.dirname(file)));
      return contextLiteral(
        [],
        mergeTypes(ancestorsOf(id, project.layouts).map((a) => project.layoutData.get(a))),
      );
    }
    for (const { route, context } of project.pages.values()) {
      if (route.file === file) return context;
    }
    return null;
  };

  const kindOf = (file) => {
    if (inElementDirs(file, elementRoots)) return 'component';
    return path.basename(file) === LAYOUT_FILE ? 'layout' : 'page';
  };

  const refresh = (file) => {
    if (file.endsWith('.js')) {
      const route = endpointFor(file);
      return install(file, buildEndpointShim(sourceOf(file), {
        contextType: endpointLiteral(route?.params ?? []),
      }));
    }
    const kind = kindOf(file);
    return install(
      file,
      buildShim(sourceOf(file), {
        kind,
        shadow: isShadow(file),
        contextType: kind === 'component' ? null : contextFor(file),
        componentProps: project.componentProps,
      }),
    );
  };

  return {
    files() {
      const found = componentFiles();
      const dir = resolveRoutesDir(app, routesDir);
      walkPages(dir, found);
      for (const route of scanRoutes(dir).endpoints) found.push(route.file);
      return found;
    },

    /**
     * The source the diagnostics were measured against.
     *
     * For an `.html` page that is the file on disk. For a Markdown page it is
     * the HTML it converted to, and the difference is why this exists: an offset
     * from a shim built out of the converted HTML, printed against the Markdown,
     * points at the wrong column and looks authoritative doing it.
     */
    sourceFor(file) {
      return sourceOf(file);
    },

    /** Replaces a file's contents without touching disk, for an editor buffer. */
    update(file, source) {
      overlays.set(file, source);
      refresh(file);
    },

    /** Re-derives every type. Needed after a file is added, renamed or removed. */
    rebuild() {
      project = build();
    },

    /**
     * Stops the compiler. It is a child process, so a caller that finishes,
     * like `bin/check.js`, closes it rather than leaving the exit to wait on
     * an orphan. The editor's server never calls this: it dies with the editor.
     */
    dispose() {
      snapshot?.dispose();
      snapshot = null;
      api.close();
    },

    check(file) {
      const shim = refresh(file);
      const name = shimPath(file);

      // A file that does not parse gets one diagnostic, not a cascade of type
      // errors derived from the half of it that survived.
      if (shim.syntaxErrors?.length) {
        return shim.syntaxErrors.map((error) => ({
          file,
          offset: error.offset,
          length: 1,
          code: 1005,
          message: error.message,
          severity: 'error',
        }));
      }

      const program = programOf();
      const out = [];
      for (const diagnostic of [
        ...program.getSyntacticDiagnostics(name),
        ...program.getSemanticDiagnostics(name),
      ]) {
        const offset = originalOffset(shim.chunks, diagnostic.pos ?? 0);
        // A diagnostic with no home is one about generated scaffolding. Dropping
        // it is right, but it means anything that can carry a diagnostic has to be
        // mapped, or it disappears without a word.
        if (offset === null) continue;

        out.push({
          file,
          offset,
          length: Math.max(1, (diagnostic.end ?? 0) - (diagnostic.pos ?? 0)),
          code: diagnostic.code,
          message: flatten(diagnostic),
          severity: diagnostic.category === DiagnosticCategory.Error ? 'error' : 'warning',
        });
      }
      return out.sort((a, b) => a.offset - b.offset);
    },

    /** Type of the expression at a source offset, for editor hovers. */
    quickInfo(file, offset) {
      const shim = shims.get(shimPath(file)) ?? refresh(file);
      const target = shim.chunks.find(
        (chunk) =>
          chunk.source !== null &&
          offset >= chunk.source &&
          offset < chunk.source + chunk.text.length,
      );
      if (!target) return null;

      const name = shimPath(file);
      const position = target.start + (offset - target.source);
      const checker = checkerOf();

      // Assembled rather than asked for: the 7.x API has no quick-info call, and
      // the symbol plus its printed type is what the old one's display parts
      // said. Documentation rides on the JSDoc tags when the symbol carries any.
      const symbol = checker.getSymbolAtPosition(name, position);
      const type = symbol
        ? checker.getTypeOfSymbol(symbol)
        : checker.getTypeAtPosition(name, position);
      if (!type) return null;

      const printed = checker.typeToString(type, undefined, NodeBuilderFlags.NoTruncation);
      const tags = symbol?.getJsDocTags?.(checker) ?? [];

      return {
        text: symbol ? `${symbol.name}: ${printed}` : printed,
        documentation: tags
          .map((tag) => [tag.name, tag.text?.map((part) => part.text).join('')].filter(Boolean).join(' '))
          .join('\n'),
      };
    },

    /**
     * Everything transclude-env.d.ts is written from.
     *
     * Every type string is passed through `named`, which turns a qualified
     * reference into a bare name and collects what that name is. A type the app
     * declared is reachable from the file it was written in and from nowhere
     * else, so the emitted file carries its own copy rather than an import: one
     * declared in an .html file has no module to be imported from at all.
     */
    describe() {
      const aliases = { byKey: new Map(), text: new Map() };
      const named = (type) => resolveNames(type, aliases);
      // Light elements are described separately: they have props but no shadow
      // root, so nothing about `this.shadowRoot` applies to them.
      const partialTags = new Set(
        componentFiles()
          .filter((file) => !isShadow(file))
          .map((file) => path.basename(file, '.html')),
      );
      const element = ([tag, type]) => {
        const { members, state, upgrades } = project.componentMembers.get(tag) ?? {};
        return {
          tag,
          type: named(type),
          upgrades,
          members: members ? named(members) : members,
          state: state ? named(state) : state,
        };
      };

      const described = {
        components: [...project.componentProps]
          .filter(([tag]) => !partialTags.has(tag))
          .map(element),
        partials: [...project.componentProps].filter(([tag]) => partialTags.has(tag)).map(element),
        layouts: [...project.layoutData].map(([id, type]) => ({
          id,
          type: named(type),
          context: named(contextFor(project.layouts.get(id))),
        })),
        pages: [...project.pages].map(([id, { route, context }]) => ({
          id,
          params: route.params,
          pattern: route.pattern,
          context: named(context),
          type: named(dataTypeOf(route.file)),
        })),
      };

      // Collected while the above was named, so it is read after, not during.
      return { ...described, types: [...aliases.text].map(([name, type]) => ({ name, type })) };
    },
  };
}

/**
 * Diagnostics for one TypeScript file, compiled alone.
 *
 * The guard `bin/check.js` runs over the emitted transclude-env.d.ts, and what
 * `test/types.test.js` asserts against, so the two cannot disagree about what
 * the file is allowed to name. `skipLibCheck` is off on purpose: a .d.ts is
 * the one kind of file that flag skips, and with it on this guard checked
 * nothing at all. `types: []` keeps the compile to this file, so a project's
 * own `@types` failing to resolve does not read as our file being broken.
 *
 * @param {string} file an absolute path to a .ts or .d.ts on disk
 * @returns {Array<{ offset: number, message: string }>}
 */
export function checkAlone(file) {
  const dir = path.dirname(file);
  const configPath = path.join(dir, '.transclude-alone.tsconfig.json');
  const config = JSON.stringify({
    compilerOptions: {
      noEmit: true,
      skipLibCheck: false,
      types: [],
      target: 'esnext',
      lib: ['esnext', 'dom'],
    },
    files: [path.basename(file)],
  });
  const api = new API({
    cwd: dir,
    fs: overDisk((name) => (name === configPath ? config : undefined)),
  });

  try {
    const program = projectIn(openSnapshot(api, configPath), configPath).program;
    return [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()].map(
      (diagnostic) => ({ offset: diagnostic.pos, message: flatten(diagnostic) }),
    );
  } finally {
    api.close();
  }
}

/**
 * A diagnostic's text with its chained reasons behind it, space-joined.
 *
 * The reasons are the useful half: "not assignable" without the "because" is a
 * verdict with no evidence. 5.x flattened chains before handing them over; 7
 * sends them structured, so the joining moved here.
 *
 * @param {{ text: string, messageChain?: readonly any[] }} diagnostic
 * @returns {string}
 */
function flatten(diagnostic) {
  const parts = [String(diagnostic.text)];
  for (const chained of diagnostic.messageChain ?? []) parts.push(flatten(chained));
  return parts.join(' ');
}

/**
 * Line and column for an offset, for anything that reports to a human.
 *
 * @param {string} source
 * @param {number} offset
 * @returns {{ line: number, column: number }} both 1-based, for a message a reader can follow
 */
export function positionAt(source, offset) {
  const before = source.slice(0, offset);
  const line = before.split('\n').length;
  const column = offset - (before.lastIndexOf('\n') + 1);
  return { line, column };
}

function depthOf(layoutId) {
  return layoutId === 'root' ? 0 : layoutId.split('-').length;
}

function readDirSafe(dir) {
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

function walkPages(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkPages(full, out);
    else if (entry.name.endsWith('.html') || entry.name.endsWith(MARKDOWN_EXT)) out.push(full);
  }
  return out;
}
