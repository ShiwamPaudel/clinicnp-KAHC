"use client";

import { useEffect, useRef } from "react";

/**
 * report-last-page.tsx — puts the last page's foot (signatures, the every-page
 * note, the last-page note, the footer image) at the very bottom of the last
 * printed page (0038, owner 2083-08-15).
 *
 * The ordinary foot is drawn by the browser identically on every page and
 * cannot know which page is the last. So when a last-page note is set, a copy
 * of the foot with the note under the signatures is placed after the report,
 * pushed down to the bottom of the last page, and painted over the ordinary
 * foot there. How far to push it is worked out here, just before printing:
 * the report body is laid into page-high columns, which the browser breaks
 * with the same rules as printed pages, and the end of the last column says
 * how much of the last page is used. If the note does not fit under what is
 * already there, the foot starts a page of its own.
 */

/** A4 height less the bottom margin "Page X of Y" sits in (report-print-view). */
const PAGE_MM = 297 - 7;
/** Slack, so a rounding difference never pushes the foot onto a page of its own. */
const SLACK_MM = 1.5;

export function LastPagePlacer() {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = anchor.current?.closest<HTMLElement>(".lab-a4");
    if (!root) return;

    const place = () => {
      const thead = root.querySelector("thead");
      const cell = root.querySelector<HTMLElement>(".report-body-cell");
      const foot = root.querySelector<HTMLElement>(".report-last-foot");
      const note = root.querySelector<HTMLElement>(".report-last-note");
      if (!thead || !cell || !foot || !note) return;

      // everything in millimetres, measured against the sheet's own 210 mm
      const scale = root.getBoundingClientRect().width / 210;
      if (!scale) return;
      const mm = (px: number) => px / scale;
      const theadMm = mm(thead.getBoundingClientRect().height);
      const noteMm = mm(note.getBoundingClientRect().height);
      const footMm = mm(foot.getBoundingClientRect().height) - noteMm;
      const bodyMm = PAGE_MM - theadMm - footMm;
      if (bodyMm <= 20) return;

      // the body, laid into page-high columns: where it ends is where it ends on paper
      const cs = getComputedStyle(cell);
      const probe = document.createElement("div");
      probe.setAttribute("aria-hidden", "true");
      Object.assign(probe.style, {
        position: "absolute",
        left: "-30000px",
        top: "0",
        visibility: "hidden",
        width: "210mm",
        height: `${bodyMm}mm`,
        columnWidth: "210mm",
        columnGap: "0",
        columnFill: "auto",
      });
      const inner = document.createElement("div");
      inner.style.padding = cs.padding;
      for (const child of Array.from(cell.childNodes)) inner.appendChild(child.cloneNode(true));
      const marker = document.createElement("div");
      inner.appendChild(marker);
      probe.appendChild(inner);
      root.appendChild(probe);
      const usedMm = mm(marker.getBoundingClientRect().top - probe.getBoundingClientRect().top) + mm(parseFloat(cs.paddingBottom) || 0);
      probe.remove();

      const room = bodyMm - usedMm - noteMm - SLACK_MM;
      const ownPage = room < 0;
      root.style.setProperty("--report-foot-mm", `${footMm}mm`);
      root.style.setProperty("--report-last-spacer", `${Math.max(0, ownPage ? PAGE_MM - footMm - noteMm - SLACK_MM : room)}mm`);
      root.classList.toggle("report-last-own-page", ownPage);
    };

    place();
    const ro = new ResizeObserver(() => place());
    ro.observe(root);
    window.addEventListener("beforeprint", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("beforeprint", place);
    };
  }, []);

  return <span ref={anchor} hidden />;
}
