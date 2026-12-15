"use client";

import { useEffect, useState } from "react";

/* Which brand is in front, for the few places in the frame that name it. Asked once per page
   load and shared, because switching brands reloads the page anyway. */
type Active = { slug: string; name: string };
let asked: Promise<Active | null> | null = null;

export function useActiveBrand(): Active | null {
  const [brand, setBrand] = useState<Active | null>(null);
  useEffect(() => {
    asked ??= fetch("/api/brands")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { brands?: Active[]; active?: string } | null) => d?.brands?.find((b) => b.slug === d.active) || null)
      .catch(() => null);
    let live = true;
    void asked.then((b) => { if (live) setBrand(b); });
    return () => { live = false; };
  }, []);
  return brand;
}
