/**
 * report-page.ts — the printed lab report's page (A4), cut into pages by
 * components/lab/report-pages.tsx.
 *
 * The page has no margin of its own (`@page { margin: 0 }`): the report draws
 * the whole sheet, header to footer, with "Page X of Y" under the signatures
 * (owner, 2083-08-17). So a print with Margins: None or Default comes out the
 * same. (A 30 mm lift of a margin page number was tried the same day and
 * dropped.)
 */

export const PAGE_WIDTH_MM = 210;
export const PAGE_HEIGHT_MM = 297;
/** Kept free on every page, so a rounding difference never spills a line onto the next sheet. */
export const PAGE_SLACK_MM = 2;
