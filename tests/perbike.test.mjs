import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/* "One poster for each bike."

   The trap is in the products table: it holds one row per photograph, not per machine. BNC has
   eight rows and two bikes - six Challengers in four colours, and two Etrols. Read naively,
   "each bike" queues eight drafts, six of them the same machine, and the person who asked for
   a set across the range gets a pile of Challengers and a bill for it.

   The other half is that a set has to look like a set. Told to make each one meaningfully
   different - which is the right instruction for variations of a single poster - the bikes come
   back in unrelated layouts and the set is unusable.

   The route reaches the database and the image providers, so it is read rather than imported.
   The grouping was checked against the real products table: 8 rows, 2 bikes, both front-on. */

const src = fs.readFileSync(new URL("../src/app/api/slots/[id]/iterate/route.ts", import.meta.url), "utf8");

test("bikes are grouped by name, not taken a photograph at a time", () => {
  const block = src.match(/const bikes[\s\S]*?\}\)\(\);/);
  assert.ok(block, "the per-bike grouping has gone");
  assert.match(block[0], /byName/, "rows must be grouped by product name");
  assert.doesNotMatch(block[0], /SELECT \* FROM products"\s*\)\s*\.all\(\)\s*as[^;]*;\s*return rows/,
    "every product row must not be treated as its own bike");
});

test("a front-on photograph is preferred where there is one", () => {
  /* a poster usually wants the bike facing the reader; a side-on shot is the fallback */
  const block = src.match(/const bikes[\s\S]*?\}\)\(\);/)[0];
  assert.match(block, /front/i, "nothing prefers a front-on photo any more");
});

test("the set is told to stay a set", () => {
  assert.match(src, /Keep the layout, type and treatment identical across the set/,
    "without this the bikes come back in unrelated layouts");
  /* and the "make it different" line must not also be applied across bikes */
  const vary = src.match(/Variation \$\{i \+ 1\}[^"]*/);
  assert.ok(vary, "the variation instruction has gone");
  assert.match(src, /count > 1 \?/, "the variation line must be tied to the option count, not the bike count");
});

test("per bike means one each by default, not three each", () => {
  /* "a poster for each bike" asks for a set, not three attempts at every machine - and each
     one costs a render */
  const count = src.match(/const count = b\.per_bike[\s\S]*?;/);
  assert.ok(count, "the per-bike count rule has gone");
  assert.match(count[0], /b\.count \|\| 1/, "the default must be one per bike");
});

test("the slot is left pointing at a real product", () => {
  /* it used to store the single chosen product; with a set it must store one of the bikes, not
     undefined, or the next round has no photo to work from */
  assert.match(src, /product_id = \?[\s\S]{0,200}bikes\[0\]\.id/,
    "the slot must keep a product id after a per-bike run");
});

test("the reply says which bikes were queued", () => {
  assert.match(src, /bikes: bikes\.map/, "the screen cannot name them if the reply does not");
});
