/**
 * Shared fast-check generators for haunting-rules tests.
 * Imported by test files only, never by production code.
 */
import fc from "fast-check";
import type {
  FileEntry,
  KiroFiles,
  LastChanged,
  RepoSnapshot,
  SpecDocs,
  TodoMarker,
} from "./types";

const segment = fc.constantFrom(
  "src", "lib", "docs", "test", "app", "core", "ui", "api", "build", ".github", "a", "b", "node-x", "Zed",
);
const fileName = fc.constantFrom(
  "index.ts", "main.js", "README.md", "a.txt", "util.py", "LICENSE", "x.json", "style.css", "Makefile",
);

/** Path of a blob or tree. Root-level files have a single segment. */
export const pathArb: fc.Arbitrary<string> = fc
  .tuple(fc.array(segment, { minLength: 0, maxLength: 3 }), fileName)
  .map(([dirs, f]) => [...dirs, f].join("/"));

export const folderPathArb: fc.Arbitrary<string> = fc
  .array(segment, { minLength: 1, maxLength: 3 })
  .map((s) => s.join("/"));

/** Valid ISO dates across a wide range, including far past and future. */
export const isoDateArb: fc.Arbitrary<string> = fc
  .date({ min: new Date("1971-01-01T00:00:00Z"), max: new Date("2035-01-01T00:00:00Z"), noInvalidDate: true })
  .map((d) => d.toISOString());

export const unparsableDateArb: fc.Arbitrary<string> = fc.constantFrom(
  "", "not-a-date", "2024-13-45", "yesterday", "NaN", "0000-00-00T00:00:00Z", "   ",
);

export const lastChangedArb: fc.Arbitrary<LastChanged> = fc.oneof(
  { weight: 4, arbitrary: isoDateArb.map((value): LastChanged => ({ kind: "date", value })) },
  { weight: 2, arbitrary: fc.constant<LastChanged>({ kind: "ancient" }) },
  { weight: 1, arbitrary: unparsableDateArb.map((value): LastChanged => ({ kind: "date", value })) },
);

export const fileEntryArb: fc.Arbitrary<FileEntry> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc
      .record({ path: pathArb, size: fc.nat({ max: 5_000_000 }), lastChanged: lastChangedArb })
      .map((r): FileEntry => ({ ...r, type: "blob" })),
  },
  {
    weight: 1,
    arbitrary: fc
      .record({ path: folderPathArb, lastChanged: lastChangedArb })
      .map((r): FileEntry => ({ ...r, type: "tree" })),
  },
);

export const entriesArb: fc.Arbitrary<FileEntry[]> = fc.array(fileEntryArb, { maxLength: 30 });

const markerTextArb = fc.string({ maxLength: 60 }).map((s) => s.replace(/[\r\n]/g, " ").trim());

export const todoMarkerArb = (paths: fc.Arbitrary<string> = pathArb): fc.Arbitrary<TodoMarker> =>
  fc.record({
    path: paths,
    kind: fc.constantFrom<"TODO" | "FIXME">("TODO", "FIXME"),
    line: fc.integer({ min: 1, max: 5000 }),
    text: markerTextArb,
  });

// ---------------------------------------------------------------------------
// tasks.md-shaped text
// ---------------------------------------------------------------------------

const taskTextArb = fc.constantFrom(
  "Set up project", "Write tests", "Fix login", "Add `code` span", "Refactor module", "Docs", "Deploy", "1.1 Implement parser",
);

const checkboxMark = fc.constantFrom(" ", "x", "X", "-", "~", "");

export const taskLineArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom("", "  ", "    ", "\t", "      "),
    fc.constantFrom("-", "*", "+"),
    checkboxMark,
    taskText(),
  )
  .map(([indent, bullet, mark, text]) => `${indent}${bullet} [${mark}] ${text}`);

function taskText() {
  return taskTextArb;
}

const proseLineArb = fc.constantFrom(
  "# Implementation Plan", "## Phase 1", "Some notes here.", "", "- plain bullet", "1. numbered item", "- [] not a checkbox", "-[ ] no space", "> quote",
);

const fenceArb: fc.Arbitrary<string[]> = fc
  .tuple(
    fc.constantFrom("```", "~~~", "````"),
    fc.constantFrom("", "md", "ts"),
    fc.array(fc.oneof(taskLineArb, proseLineArb), { maxLength: 4 }),
    fc.boolean(),
  )
  .map(([fence, lang, body, closed]) => [fence + lang, ...body, ...(closed ? [fence] : [])]);

/** tasks.md-like document: nested checkboxes, prose, and fenced blocks holding checkbox-looking lines. */
export const tasksMdArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.array(
      fc.oneof(
        { weight: 6, arbitrary: taskLineArb.map((l) => [l]) },
        { weight: 2, arbitrary: proseLineArb.map((l) => [l]) },
        { weight: 1, arbitrary: fenceArb },
      ),
      { maxLength: 20 },
    ),
    fc.constantFrom("\n", "\r\n"),
    fc.boolean(),
  )
  .map(([chunks, eol, trailing]) => chunks.flat().join(eol) + (trailing ? eol : ""));

// ---------------------------------------------------------------------------
// steering-shaped text
// ---------------------------------------------------------------------------

const ruleTextArb = fc.constantFrom(
  "Use only the three palette colours", "Never mutate input", "Prefer pure functions", "Keep files small",
  "Always write tests", "Avoid `any`", "Name things clearly",
);

const frontMatterArb: fc.Arbitrary<string[]> = fc
  .tuple(
    fc.constantFrom("inclusion: always", "inclusion: manual", "title: Style", "description: Rules", "fileMatchPattern: '**/*.ts'"),
    fc.boolean(),
  )
  .map(([line, closed]) => ["---", line, ...(closed ? ["---"] : [])]);

const headingArb = fc
  .tuple(fc.integer({ min: 1, max: 6 }), fc.constantFrom("Style Guide", "Palette", "Testing", "Notes", "Rules"))
  .map(([n, t]) => `${"#".repeat(n)} ${t}`);

const listLineArb = fc
  .tuple(fc.constantFrom("", "  ", "    "), fc.constantFrom("-", "*", "+", "1.", "2)"), ruleTextArb)
  .map(([i, m, t]) => `${i}${m} ${t}`);

const steeringFenceArb: fc.Arbitrary<string[]> = fc
  .tuple(
    fc.constantFrom("```", "~~~"),
    fc.array(fc.oneof(headingArb, listLineArb, fc.constant("")), { maxLength: 4 }),
    fc.boolean(),
  )
  .map(([fence, body, closed]) => [fence, ...body, ...(closed ? [fence] : [])]);

/** Steering-like markdown: optional front matter, headings, list markers, fences containing heading/list lookalikes. */
export const steeringMdArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.option(frontMatterArb, { nil: undefined }),
    fc.array(
      fc.oneof(
        { weight: 3, arbitrary: headingArb.map((l) => [l]) },
        { weight: 5, arbitrary: listLineArb.map((l) => [l]) },
        { weight: 2, arbitrary: fc.constantFrom("Plain paragraph text.", "").map((l) => [l]) },
        { weight: 1, arbitrary: steeringFenceArb },
      ),
      { maxLength: 20 },
    ),
    fc.constantFrom("\n", "\r\n"),
  )
  .map(([fm, chunks, eol]) => [...(fm ?? []), ...chunks.flat()].join(eol));

// ---------------------------------------------------------------------------
// Kiro files and snapshots
// ---------------------------------------------------------------------------

const optionalDoc = (doc: fc.Arbitrary<string>) => fc.option(doc, { nil: undefined });

const mdDocArb = fc.constantFrom("# Doc\n", "", "Some text", "## Requirements\n- a");

const specDocsArb: fc.Arbitrary<SpecDocs> = fc
  .record({
    requirementsMd: optionalDoc(mdDocArb),
    designMd: optionalDoc(mdDocArb),
    tasksMd: optionalDoc(tasksMdArb),
  })
  .map((r) => {
    // omit undefined keys so docs stay JSON-safe
    const out: SpecDocs = {};
    if (r.requirementsMd !== undefined) out.requirementsMd = r.requirementsMd;
    if (r.designMd !== undefined) out.designMd = r.designMd;
    if (r.tasksMd !== undefined) out.tasksMd = r.tasksMd;
    return out;
  });

const specNameArb = fc.constantFrom("auth", "billing", "haunting-rules", "ui", "repo-ingestion", "a", "z-spec");
const steeringNameArb = fc.constantFrom("product.md", "tech.md", "style.md", "structure.md", "a.md", "palette.md");
const hookNameArb = fc.constantFrom("lint-on-save", "test-on-commit", "format", "a.kiro.hook", "docs-sync", "");

export const kiroFilesArb: fc.Arbitrary<KiroFiles> = fc.record({
  specs: fc.dictionary(specNameArb, specDocsArb, { maxKeys: 5 }),
  steering: fc.dictionary(steeringNameArb, steeringMdArb, { maxKeys: 4 }),
  // Duplicates are allowed on purpose.
  hookNames: fc.array(hookNameArb, { maxLength: 8 }),
});

/** Snapshot with `kiroFiles` null or populated. */
export const snapshotArb: fc.Arbitrary<RepoSnapshot> = entriesArb.chain((entries) => {
  const blobPaths = entries.filter((e) => e.type === "blob").map((e) => e.path);
  const allPaths = entries.map((e) => e.path);
  // Markers mostly point at blobs, sometimes at trees or paths not in entries.
  const markerPath: fc.Arbitrary<string> = fc.oneof(
    { weight: 4, arbitrary: blobPaths.length ? fc.constantFrom(...blobPaths) : pathArb },
    { weight: 1, arbitrary: allPaths.length ? fc.constantFrom(...allPaths) : folderPathArb },
    { weight: 1, arbitrary: pathArb },
  );
  return fc.record({
    repoRef: fc.record({ owner: fc.constantFrom("octo", "acme", "x"), repo: fc.constantFrom("repo", "manor", "lib") }),
    defaultBranch: fc.constantFrom("main", "master", "develop"),
    fetchTime: isoDateArb,
    truncated: fc.boolean(),
    entries: fc.constant(entries),
    kiroFiles: fc.option(kiroFilesArb, { nil: null }),
    todoMarkers: fc.array(todoMarkerArb(markerPath), { maxLength: 20 }),
  });
});
