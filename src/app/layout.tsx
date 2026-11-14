import type { Metadata } from "next";
import "./globals.css";
import Nav from "@/components/Nav";
import Topbar from "@/components/Topbar";
import { Gate, Allowed } from "@/components/Gate";
import { getBrand } from "@/lib/brand";
import { brandCss } from "@/lib/theme";

/* The brand's colour is read from the database in this layout, and without this Next prerenders
   the shell at build time and bakes that colour into every static page. Changing the brand in
   Settings then changes nothing until somebody rebuilds - a feature that looks like it works
   and does not, which is worse than no feature. Verified by setting the colour and asking the
   running server for the page again.

   The cost is prerendering, which buys little here: every page fetches its data from the API
   on mount anyway, so what was being prerendered was an empty shell. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Circuit",
  description: "Local-first marketing workspace: inspiration to creation to calendar to evidence.",
};

// Applies the saved NEMI theme before first paint so the page never flashes the wrong ground.
const THEME_INIT = `(function(){try{var s=localStorage.getItem('nemi-theme');var d=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.setAttribute('data-theme',s||(d?'dark':'light'));}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  /* The brand's colour, turned into tokens on the server and written into the head, so the
     first paint is already the right colour. Doing it from the client would show one brand's
     green for a frame before switching, which on a shared machine looks like the wrong
     account opened. */
  const brand = getBrand();
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@300;400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
        <style dangerouslySetInnerHTML={{ __html: brandCss(brand.accent) }} />
      </head>
      <body>
        <Gate>
        <div className="shell">
          <Nav />
          <div className="main">
            <Topbar />
            <main className="workspace">
              <div className="workspace-inner"><Allowed>{children}</Allowed></div>
              <footer className="foot">
                <span>Circuit · BNC Motors, a division of Nemi</span>
                <span>Saved on this computer</span>
              </footer>
            </main>
          </div>
        </div>
        </Gate>
      </body>
    </html>
  );
}
