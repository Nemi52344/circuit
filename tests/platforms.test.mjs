import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

/* Where the programs Circuit shells out to live, on each kind of machine it runs on.

   This has now been the same bug twice. The Chrome list was written when Circuit only ever ran
   on one Mac. It moved to Windows and every entry missed, so the poster and the morning
   briefing failed with a message about a Mac the person was not sitting at. Windows was added.
   Linux was not - and a Linux host fell through to the Mac list, so chromePath returned null
   and the poster, the briefing, every aspect export and the video end card would all have
   failed the same way again, on the machine we are about to move to.

   A list per platform, and an environment variable that beats all of them, because the next
   platform will be wrong too. */

const pdf = fs.readFileSync(new URL("../src/lib/intelpdf.ts", import.meta.url), "utf8");
const chatgpt = fs.readFileSync(new URL("../src/lib/chatgpt.ts", import.meta.url), "utf8");

test("Chrome is looked for on all three platforms, not two", () => {
  const pick = pdf.match(/const CHROME = [^;]+;/);
  assert.ok(pick, "the Chrome list has gone");
  for (const p of ["win32", "darwin"]) assert.ok(pick[0].includes(p), `${p} is not handled`);
  assert.match(pick[0], /linuxChrome/, "Linux falls through to another platform's paths");
});

test("the Linux list names what Debian and Ubuntu actually call it", () => {
  /* apt installs it as chromium or chromium-browser depending on the release; the Google
     build is google-chrome-stable. Missing these is the whole bug. */
  for (const bin of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome-stable"]) {
    assert.ok(pdf.includes(bin), `${bin} is not in the list`);
  }
});

test("an environment variable overrides the guessing", () => {
  const fn = pdf.match(/export const chromePath = [\s\S]*?\n\};/);
  assert.ok(fn, "chromePath has gone");
  assert.match(fn[0], /CHROME_PATH/, "a server needs to be told, not guessed at");
  /* and it must still be checked for existence - a wrong path set by hand should fall back
     rather than be handed to spawn */
  assert.match(fn[0], /existsSync\(set\)/, "an unset or wrong CHROME_PATH must not break the fallback");
});

test("ChatGPT is looked for in the places Linux puts it", () => {
  for (const p of [".local/bin/codex", "/usr/local/bin/codex"]) {
    assert.ok(chatgpt.includes(p), `${p} is not searched`);
  }
});
