import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

/* Folders in the Library: what a typed name becomes, what counts as "inside", and where the
   automatic sort puts a file. */
const src = fs.readFileSync(new URL("../src/lib/foldermath.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fold-")), "foldermath.mjs");
fs.writeFileSync(out, js);
const { tidyFolder, inFolder, folderList, suggestFolder, renamedFolder } = await import(pathToFileURL(out).href);

test("a typed folder name is tidied into a safe path", () => {
  assert.equal(tidyFolder("  Shoots / Diwali   2026 /"), "Shoots/Diwali 2026");
  assert.equal(tidyFolder("a\\b"), "a/b");
  assert.equal(tidyFolder('bad:name*?"<>|'), "bad name");
  assert.equal(tidyFolder("one/two/three/four/five"), "one/two/three");
  assert.equal(tidyFolder("///"), "");
  assert.equal(tidyFolder(null), "");
  assert.equal(tidyFolder("x".repeat(90)).length, 40);
});

test("a file is inside its folder and inside that folder's parents, and nowhere else", () => {
  assert.equal(inFolder("Competitors/TVS", "Competitors"), true);
  assert.equal(inFolder("Competitors/TVS", "Competitors/TVS"), true);
  assert.equal(inFolder("Competitors/TVS", "Comp"), false);
  assert.equal(inFolder("CompetitorsX", "Competitors"), false);
  assert.equal(inFolder(undefined, "Competitors"), false);
});

test("the folder list counts files in a folder and below it, and keeps empty folders", () => {
  const list = folderList([{ folder: "Competitors/TVS" }, { folder: "Competitors/TVS" }, { folder: "Competitors/Ather" }, { folder: "Products" }, { folder: "" }, {}], ["New one"]);
  assert.deepEqual(list.map((f) => [f.path, f.count, f.depth]), [
    ["Competitors", 3, 0], ["Competitors/Ather", 1, 1], ["Competitors/TVS", 2, 1], ["New one", 0, 0], ["Products", 1, 0],
  ]);
  assert.equal(list[2].name, "TVS");
});

test("the automatic sort uses what Traction already knows about a file", () => {
  assert.equal(suggestFolder({ kind: "inspiration" }, { competitor: "TVS" }), "Competitors/TVS");
  assert.equal(suggestFolder({ kind: "inspiration" }, {}), "References");
  assert.equal(suggestFolder({ kind: "own_post", created_at: "2026-11-02T10:00:00Z" }, { posted_at: "2025-03-01" }), "Our posts/2025");
  assert.equal(suggestFolder({ kind: "own_post", created_at: "2026-11-02T10:00:00Z" }), "Our posts/2026");
  assert.equal(suggestFolder({ kind: "product" }), "Products");
  assert.equal(suggestFolder({ kind: "generated" }), "Made in Studio");
  assert.equal(suggestFolder({ kind: "intel" }), "Reports");
  assert.equal(suggestFolder({ kind: "upload", brand: 1 }), "Ours");
  assert.equal(suggestFolder({ kind: "upload", brand: 0 }), "");
});

test("renaming a folder takes the folders inside it along and leaves the rest alone", () => {
  assert.equal(renamedFolder("Competitors", "Competitors", "Other brands"), "Other brands");
  assert.equal(renamedFolder("Competitors/TVS", "Competitors", "Other brands"), "Other brands/TVS");
  assert.equal(renamedFolder("CompetitorsX/TVS", "Competitors", "Other brands"), "CompetitorsX/TVS");
  assert.equal(renamedFolder("Products", "Competitors", "Other brands"), "Products");
});
