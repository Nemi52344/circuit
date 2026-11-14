/* The brand's colour, turned into the tokens the interface is built from.

   Until now `brand.colors` was a sentence - "Emerald, graphite, bone" - handed to ChatGPT when
   it wrote copy, and nothing else. The interface itself was one brand's green, written into the
   stylesheet in 110 places. Changing the brand colour changed nothing you could see.

   So: one colour in, a set of tokens out, derived rather than typed. Two things here are worth
   not getting wrong.

   The first is contrast. A brand whose colour is pale yellow cannot have white button text, and
   a brand whose colour is navy cannot have black. `readableOn` measures it the way the WCAG
   formula does and picks the side that actually wins, instead of assuming white like most
   hand-written themes do.

   The second is the accent used as *text* - links, counts, small labels on the page ground.
   Lightening a dark brand colour by a fixed amount is fine for a mid-green and unreadable for a
   pale one, so `readableText` walks the colour until it genuinely clears the threshold against
   the background it will sit on, and gives up honestly at the ends rather than returning
   something that only looks adjusted. */

export type Rgb = { r: number; g: number; b: number };

const clamp = (n: number, lo = 0, hi = 255) => Math.min(hi, Math.max(lo, n));

export function parseHex(hex: string): Rgb | null {
  const s = String(hex || "").trim().replace(/^#/, "");
  const full = s.length === 3 ? s.split("").map((c) => c + c).join("") : s;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

export const toHex = ({ r, g, b }: Rgb) =>
  "#" + [r, g, b].map((n) => Math.round(clamp(n)).toString(16).padStart(2, "0")).join("");

/* Straight blend in sRGB. Not perceptually even, but it is what every stylesheet already does
   when it writes a tint by hand, and it keeps the tokens predictable. */
export function mix(a: string, b: string, amount: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  if (!x || !y) return a;
  const t = Math.min(1, Math.max(0, amount));
  return toHex({
    r: x.r + (y.r - x.r) * t,
    g: x.g + (y.g - x.g) * t,
    b: x.b + (y.b - x.b) * t,
  });
}

export const lighten = (hex: string, amount: number) => mix(hex, "#ffffff", amount);
export const darken = (hex: string, amount: number) => mix(hex, "#000000", amount);

/* WCAG relative luminance: sRGB channels linearised, then weighted for the eye's response. */
export function luminance(hex: string): number {
  const c = parseHex(hex);
  if (!c) return 0;
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/* Black or white, whichever actually reads on this colour.

   The softened near-black is preferred because pure black on a coloured button is harsh. But
   it is not quite black, and that costs coverage: against #0B0F0D a background only clears
   4.5:1 once its luminance passes 0.195, while white stops clearing at 0.183. Colours landing
   in that gap - BNC's own emerald, lifted for dark mode, is one - fail both and the test that
   caught it was right to. So the soft pair is tried first and the true extremes are the
   fallback, where the two bands overlap and every colour is covered. */
export function readableOn(bg: string, target = 4.5): string {
  const soft = contrast(bg, "#0B0F0D") >= contrast(bg, "#FFFFFF") ? "#0B0F0D" : "#FFFFFF";
  if (contrast(bg, soft) >= target) return soft;
  return contrast(bg, "#000000") >= contrast(bg, "#FFFFFF") ? "#000000" : "#FFFFFF";
}

/* Walks the colour towards or away from the background until it clears `target`, rather than
   nudging it by a fixed amount and hoping. Returns the best it managed if the colour cannot
   get there - a near miss is still better than the original, and the caller can measure it. */
export function readableText(colour: string, bg: string, target = 4.5): string {
  if (!parseHex(colour) || !parseHex(bg)) return colour;
  if (contrast(colour, bg) >= target) return colour;
  const towards = luminance(bg) > 0.5 ? "#000000" : "#ffffff";
  let best = colour;
  let bestRatio = contrast(colour, bg);
  for (let step = 1; step <= 20; step++) {
    const candidate = mix(colour, towards, step / 20);
    const ratio = contrast(candidate, bg);
    if (ratio > bestRatio) { best = candidate; bestRatio = ratio; }
    if (ratio >= target) return candidate;
  }
  return best;
}

export const rgbaOf = (hex: string, alpha: number) => {
  const c = parseHex(hex);
  return c ? `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})` : `rgba(16, 163, 126, ${alpha})`;
};

export type Mode = "light" | "dark";

/* The grounds the tokens are judged against. They match the two :root blocks in globals.css;
   if those move, these move with them. */
export const GROUND: Record<Mode, string> = { light: "#F6F6F3", dark: "#0E0F0E" };

export function brandTokens(accent: string, mode: Mode): Record<string, string> {
  const base = parseHex(accent) ? accent : "#0A4938";
  const ground = GROUND[mode];

  if (mode === "dark") {
    /* On a dark ground a deep brand colour disappears, so the accent itself is lifted before
       anything is derived from it. */
    const lifted = luminance(base) < 0.12 ? lighten(base, 0.3) : base;
    return {
      "--accent": lifted,
      "--accent-hover": lighten(lifted, 0.12),
      "--accent-text": readableText(lighten(lifted, 0.18), ground),
      "--accent-soft": mix(lifted, ground, 0.86),
      "--accent-line": mix(lifted, ground, 0.62),
      "--accent-on": readableOn(lifted),
      "--focus": rgbaOf(lifted, 0.32),
    };
  }

  return {
    "--accent": base,
    "--accent-hover": luminance(base) < 0.3 ? lighten(base, 0.1) : darken(base, 0.1),
    "--accent-text": readableText(base, ground),
    "--accent-soft": mix(base, "#ffffff", 0.9),
    "--accent-line": mix(base, "#ffffff", 0.68),
    "--accent-on": readableOn(base),
    "--focus": rgbaOf(base, 0.28),
  };
}

/* The <style> block the layout emits. Written as plain text rather than a stylesheet import
   because it changes per brand, and the brand is only known once the request is in hand. */
export function brandCss(accent: string): string {
  const line = (tokens: Record<string, string>) =>
    Object.entries(tokens).map(([k, v]) => `${k}:${v}`).join(";");
  /* `:root:root` rather than `:root`, so this wins over globals.css whichever order the two
     end up in the head. Doubling the selector raises specificity without reaching for
     !important, which would then have to be fought everywhere else. */
  return `:root:root{${line(brandTokens(accent, "light"))}}`
    + `:root:root[data-theme="dark"]{${line(brandTokens(accent, "dark"))}}`;
}
