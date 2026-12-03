"use client";

import { useEffect, useState } from "react";
import { Printer, ArrowLeft } from "lucide-react";
import { ReportSheet, type ReportViewData } from "@/components/lab/report-sheet";
import { ReportPages } from "@/components/lab/report-pages";
import { trimSignature } from "@/lib/signature-trim";

/**
 * The printable report: whole A4 pages, cut by report-pages.tsx (owner,
 * 2083-08-17), each with its header, its share of the results, the
 * signatures, "Page X of Y" right under them, the notes and the footer. The
 * page has no margin of its own, so the print dialog's margin setting does not
 * move anything. (Before: one table whose header and footer the browser
 * repeated, with the page number in the page margin; before that, paged.js.)
 */
export function ReportPrintView({ d, backHref, forPatient = false }: { d: ReportViewData; backHref?: string; forPatient?: boolean }) {
  const [showHeader, setShowHeader] = useState(true);
  const [showFooter, setShowFooter] = useState(true);
  // printing waits until the pages are cut
  const [ready, setReady] = useState(false);
  // The signatures cropped to their ink first, so each fills the same height
  // (owner, 2083-08-17); the pages are measured with them as they will print.
  const [trimmed, setTrimmed] = useState<ReportViewData | null>(null);
  useEffect(() => {
    let cancelled = false;
    setTrimmed(null);
    Promise.all(d.signatories.map(async (s) => ({ ...s, image: await trimSignature(s.image) })))
      .then((signatories) => !cancelled && setTrimmed({ ...d, signatories }))
      .catch(() => !cancelled && setTrimmed(d));
    return () => {
      cancelled = true;
    };
  }, [d]);
  // On a phone the A4 page is scaled down to the screen's width rather than
  // scrolling sideways; printing always uses the real size.
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const fit = () => setZoom(Math.min(1, (window.innerWidth - 16) / 794));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <div className="lab-print min-h-screen bg-[#eef1ee]">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-cream-50 px-4 py-3">
        {backHref ? (
          <a href={backHref} className="inline-flex items-center gap-1.5 rounded-[8px] px-3 py-2 text-[14px] text-sage-700 hover:bg-cream-200">
            <ArrowLeft className="h-4 w-4" /> Back
          </a>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap items-center gap-4 text-[14px]">
          {!forPatient && (
            <>
              <span className="text-[12px] text-sage-500">Printing on a pre-printed pad? Turn these off.</span>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={showHeader} onChange={(e) => setShowHeader(e.target.checked)} /> Header
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={showFooter} onChange={(e) => setShowFooter(e.target.checked)} /> Footer
              </label>
            </>
          )}
          <button
            onClick={() => window.print()}
            disabled={!ready}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-sage-700 px-4 py-2 text-cream-50 hover:bg-sage-900 disabled:opacity-50"
          >
            <Printer className="h-4 w-4" /> {ready ? "Print" : "Preparing pages..."}
          </button>
        </div>
      </div>

      <style>{`
        .report-screen .lab-a4 { box-shadow: 0 1px 8px rgba(0,0,0,.12); }
        .report-screen .report-page { margin: 0 auto 16px; box-shadow: 0 1px 8px rgba(0,0,0,.12); }
        /* the report draws the whole sheet: no margin of the page's own */
        @page { size: A4; margin: 0; }
        @media print {
          /* the app's print sheet shows only a bill's .print-area; this page is the report itself */
          .lab-print, .lab-print * { visibility: visible !important; }
          .no-print { display: none !important; }
          html, body, .lab-print { background: #fff !important; }
          .report-screen { padding: 0 !important; }
          .report-screen .lab-a4 { box-shadow: none; }
          .report-screen .report-page { margin: 0; box-shadow: none; }
          .report-zoom { zoom: 1 !important; }
        }
      `}</style>

      <div className="report-zoom" style={{ zoom }}>
        <div className="report-screen py-6">
          {trimmed ? (
            <ReportPages d={trimmed} showHeader={showHeader} showFooter={showFooter} onLaidOut={setReady} />
          ) : (
            <ReportSheet d={d} showHeader={showHeader} showFooter={showFooter} />
          )}
        </div>
      </div>
    </div>
  );
}
