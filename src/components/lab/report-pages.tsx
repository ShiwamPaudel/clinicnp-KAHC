"use client";

import { useEffect, useRef, useState } from "react";
import {
  ReportBody,
  ReportFooter,
  ReportHeader,
  ReportLastPageNote,
  ReportPageNote,
  ReportSheet,
  ReportSignatures,
  type ReportViewData,
} from "@/components/lab/report-sheet";
import { PAGE_HEIGHT_MM, PAGE_WIDTH_MM, PAGE_SLACK_MM } from "@/lib/report-page";

/**
 * report-pages.tsx — the lab report cut into A4 pages here, not by the
 * browser (owner, 2083-08-17).
 *
 * The browser's own paging put "Page X of Y" in the page margin, which a print
 * with Margins: None removes, and drew the last page's foot over the repeating
 * one, which printed the signatures twice when the margins changed. Now each
 * page is drawn whole: the header, its share of the results, then the foot:
 * the signatures (every page, or the last only, 0040), "Page X of Y" right
 * under them, the every-page note, the last-page note on the last page, the
 * footer. Nothing depends on the print dialog's margins.
 *
 * How the results are shared out: they are laid once into columns exactly as
 * tall as a page's room for them (the browser breaks columns with the same
 * rules as pages: a box stays whole where it fits, a long one splits), and
 * page k shows column k. If the last page's foot (taller with the last-page
 * note or the signatures) does not fit under what is left, it gets a page of
 * its own.
 *
 * Until measured (first paint, or with scripts off) the continuous sheet shows.
 */

export interface ReportLayout {
  /** pages that carry results */
  bodyPages: number;
  /** the room for results on a page, in mm */
  bodyMm: number;
  /** the same on the last page, under its taller foot */
  lastBodyMm: number;
  /** the last page's foot did not fit under the results: it has a page of its own */
  ownLastPage: boolean;
}

export function totalPages(l: ReportLayout): number {
  return l.bodyPages + (l.ownLastPage ? 1 : 0);
}

/** Whether the signatures print in a page's foot. */
function signaturesOn(d: ReportViewData, last: boolean): boolean {
  return last || !d.signaturesLastPageOnly;
}

/** A page's foot: signatures, the page number right under them, the notes, the footer. */
export function ReportPageFoot({
  d,
  page,
  total,
  last,
  showFooter,
}: {
  d: ReportViewData;
  page: number;
  total: number;
  last: boolean;
  showFooter: boolean;
}) {
  return (
    <div className="report-page-foot" style={{ flexShrink: 0 }}>
      {signaturesOn(d, last) && <ReportSignatures d={d} />}
      <div className="report-page-number" style={{ textAlign: "center", fontSize: 11.5, fontStyle: "italic", padding: "1mm 0 0.5mm" }}>
        Page {page} of {total}
      </div>
      <ReportPageNote d={d} />
      {last && <ReportLastPageNote d={d} />}
      <div style={{ minHeight: `${d.margins.bottomMm}mm` }}>
        <ReportFooter d={d} show={showFooter} />
      </div>
    </div>
  );
}

function HeaderBand({ d, showHeader }: { d: ReportViewData; showHeader: boolean }) {
  return (
    <div style={{ minHeight: `${d.margins.topMm}mm`, flexShrink: 0 }}>
      <ReportHeader d={d} show={showHeader} />
    </div>
  );
}

/** The results laid into page-high columns; page k looks at column k. */
function BodyColumns({ d, heightMm, column }: { d: ReportViewData; heightMm: number; column: number }) {
  const x = d.margins.xMm;
  return (
    <div
      className="report-columns"
      style={{
        position: "absolute",
        top: 0,
        left: `${x - column * PAGE_WIDTH_MM}mm`,
        width: `${PAGE_WIDTH_MM - 2 * x}mm`,
        height: `${heightMm}mm`,
        columnCount: 1,
        columnGap: `${2 * x}mm`,
        columnFill: "auto",
      }}
    >
      <div style={{ padding: "3mm 0" }}>
        <ReportBody d={d} />
        <div className="report-columns-end" />
      </div>
    </div>
  );
}

/** One A4 page. */
export function ReportPage({
  d,
  layout,
  index,
  showHeader,
  showFooter,
}: {
  d: ReportViewData;
  layout: ReportLayout;
  index: number;
  showHeader: boolean;
  showFooter: boolean;
}) {
  const total = totalPages(layout);
  const last = index === total - 1;
  const hasBody = index < layout.bodyPages;
  const roomMm = last && hasBody ? layout.lastBodyMm : layout.bodyMm;
  return (
    <div
      className="report-page"
      data-page={index + 1}
      style={{
        width: `${PAGE_WIDTH_MM}mm`,
        height: `${PAGE_HEIGHT_MM}mm`,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        background: "#fff",
        color: "#000",
        breakAfter: last ? "auto" : "page",
        breakInside: "avoid",
      }}
    >
      <HeaderBand d={d} showHeader={showHeader} />
      <div style={{ position: "relative", height: hasBody ? `${roomMm}mm` : 0, overflow: "hidden", flexShrink: 0 }}>
        {hasBody && <BodyColumns d={d} heightMm={layout.bodyMm} column={index} />}
      </div>
      <div style={{ flex: 1 }} />
      <ReportPageFoot d={d} page={index + 1} total={total} last={last} showFooter={showFooter} />
    </div>
  );
}

/** Resolves when every image under `root` has loaded (or failed). */
function imagesLoaded(root: HTMLElement): Promise<void> {
  const pending = Array.from(root.querySelectorAll("img")).filter((img) => !img.complete);
  return Promise.all(
    pending.map(
      (img) =>
        new Promise<void>((resolve) => {
          img.addEventListener("load", () => resolve(), { once: true });
          img.addEventListener("error", () => resolve(), { once: true });
        }),
    ),
  ).then(() => undefined);
}

/** Measure the hidden copy and work out the pages; null when it cannot be done. */
function measure(root: HTMLElement): ReportLayout | null {
  const ref = root.querySelector<HTMLElement>(".m-ref");
  const head = root.querySelector<HTMLElement>(".m-head");
  const every = root.querySelector<HTMLElement>(".m-foot-every");
  const lastFoot = root.querySelector<HTMLElement>(".m-foot-last");
  const cols = root.querySelector<HTMLElement>(".m-body .report-columns");
  const end = root.querySelector<HTMLElement>(".m-body .report-columns-end");
  if (!ref || !head || !every || !lastFoot || !cols || !end) return null;
  const pxPerMm = ref.getBoundingClientRect().width / PAGE_WIDTH_MM;
  if (!pxPerMm) return null;
  const mm = (px: number) => px / pxPerMm;

  const headMm = mm(head.getBoundingClientRect().height);
  const everyMm = mm(every.getBoundingClientRect().height);
  const lastMm = mm(lastFoot.getBoundingClientRect().height);
  const bodyMm = Math.floor((PAGE_HEIGHT_MM - headMm - everyMm - PAGE_SLACK_MM) * 10) / 10;
  if (bodyMm < 30) return null;

  cols.style.height = `${bodyMm}mm`;
  const c = cols.getBoundingClientRect();
  const e = end.getBoundingClientRect();
  let column = Math.max(0, Math.round(mm(e.left - c.left) / PAGE_WIDTH_MM));
  let usedMm = mm(e.top - c.top);
  // the end fell exactly at the top of a fresh column: nothing is on it
  if (usedMm < 0.5 && column > 0) {
    column -= 1;
    usedMm = bodyMm;
  }
  const extraMm = Math.max(0, lastMm - everyMm);
  const ownLastPage = usedMm + extraMm > bodyMm;
  return { bodyPages: column + 1, bodyMm, lastBodyMm: Math.max(0, bodyMm - extraMm), ownLastPage };
}

/** The report as A4 pages, measured and cut here. */
export function ReportPages({
  d,
  showHeader = true,
  showFooter = true,
  onLaidOut,
}: {
  d: ReportViewData;
  showHeader?: boolean;
  showFooter?: boolean;
  /** told when the pages are ready (true) or are being worked out again (false) */
  onLaidOut?: (ready: boolean) => void;
}) {
  const [layout, setLayout] = useState<ReportLayout | null>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLayout(null);
    onLaidOut?.(false);
    const root = measureRef.current;
    if (!root) return;
    (async () => {
      await imagesLoaded(root);
      if (typeof document !== "undefined" && document.fonts) await document.fonts.ready;
      if (cancelled) return;
      const l = measure(root);
      setLayout(l);
      onLaidOut?.(true);
    })();
    return () => {
      cancelled = true;
    };
    // onLaidOut is a notification only; the layout depends on what is drawn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, showHeader, showFooter]);

  // the hidden copy used for measuring: same widths, same content
  const probe = (
    <div
      ref={measureRef}
      className="report-probe"
      aria-hidden="true"
      style={{ position: "absolute", left: "-30000px", top: 0, width: `${PAGE_WIDTH_MM}mm`, visibility: "hidden", pointerEvents: "none" }}
    >
      <div className="m-ref" style={{ width: `${PAGE_WIDTH_MM}mm`, height: 0 }} />
      <div className="m-head">
        <HeaderBand d={d} showHeader={showHeader} />
      </div>
      <div className="m-foot-every">
        <ReportPageFoot d={d} page={88} total={88} last={false} showFooter={showFooter} />
      </div>
      <div className="m-foot-last">
        <ReportPageFoot d={d} page={88} total={88} last showFooter={showFooter} />
      </div>
      <div className="m-body" style={{ position: "relative", width: `${PAGE_WIDTH_MM}mm`, height: 0, overflow: "visible" }}>
        <BodyColumns d={d} heightMm={200} column={0} />
      </div>
    </div>
  );

  return (
    <div className="report-pages" style={{ position: "relative" }}>
      {/* the measuring copy never prints: it would only add blank paper */}
      <style>{`@media print { .report-probe { display: none !important; } }`}</style>
      {probe}
      {layout ? (
        Array.from({ length: totalPages(layout) }, (_, i) => (
          <ReportPage key={i} d={d} layout={layout} index={i} showHeader={showHeader} showFooter={showFooter} />
        ))
      ) : (
        <ReportSheet d={d} showHeader={showHeader} showFooter={showFooter} />
      )}
    </div>
  );
}
