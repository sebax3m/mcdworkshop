import { useEffect, useRef, useState } from "react";
import { FileDown, Loader2, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createDocumentPdf, downloadDocumentPdf } from "@/lib/document-pdf";
import { toast } from "sonner";

/**
 * Pixel-faithful invoice preview.
 *
 * Unlike the generic `PrintPreview`, this component does NOT restyle anything:
 * it clones the live invoice sheet into an iframe together with the app's own
 * stylesheets, so the preview (and the printout) is exactly what is rendered
 * on screen. The only extra rules are the ones the invoice's own `@media print`
 * block already applies (white paper, hidden screen-only controls).
 */
export function InvoicePrintPreview({
  open,
  onOpenChange,
  title,
  getHtml,
  pdfFilename,
  downloadOnOpen = false,
  onPdfReady,
  onPdfError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  getHtml: () => string;
  pdfFilename?: string;
  downloadOnOpen?: boolean;
  onPdfReady?: (pdf: Blob) => void;
  onPdfError?: (error: Error) => void;
}) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const downloadedRef = useRef(false);
  const preparedRef = useRef(false);
  const [downloading, setDownloading] = useState(false);
  const download = async () => {
    const doc = frameRef.current?.contentDocument;
    if (!doc || !pdfFilename || downloading) return;
    setDownloading(true);
    try {
      await downloadDocumentPdf(doc, pdfFilename);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download PDF");
    } finally {
      setDownloading(false);
    }
  };
  // Standard format for every invoice: A4 portrait, 10mm margins, 100% scale.
  const zoom = 100;
  const paper = "A4" as const;
  const orientation = "portrait" as "portrait" | "landscape";
  /** Only lowered automatically when an invoice would need a 3rd page. */
  const [printScale, setPrintScale] = useState(100);
  const margin = "narrow" as "none" | "narrow" | "normal";
  /** Vertical density: 100 = normal spacing, lower = tighter gaps (no font rescaling). */
  const [density, setDensity] = useState(100);
  const showGuides = true;
  const [pages, setPages] = useState(1);

  // Every time the preview opens, start from the standard format.
  useEffect(() => {
    if (open) {
      downloadedRef.current = false;
      preparedRef.current = false;
      setPrintScale(100);
      setDensity(100);
    }
  }, [open]);

  const PAPER: Record<string, { w: string; h: string; css: string }> = {
    A4: { w: "210mm", h: "297mm", css: "A4" },
    Letter: { w: "216mm", h: "279mm", css: "Letter" },
    Legal: { w: "216mm", h: "356mm", css: "Legal" },
  };
  const MARGIN = { none: "0mm", narrow: "10mm", normal: "15mm" } as const;
  const landscape = orientation === "landscape";
  const pageW = landscape ? PAPER[paper].h : PAPER[paper].w;
  const pageH = landscape ? PAPER[paper].w : PAPER[paper].h;
  const usablePx =
    ((parseFloat(pageH) - 2 * parseFloat(MARGIN[margin])) / 25.4) * 96;

  /** Natural, unscaled content height without the artificial whole-page minimum. */
  const measureNaturalHeight = () => {
    const d = frameRef.current?.contentDocument;
    const page = d?.querySelector(".invoice-page") as HTMLElement | null;
    const sheet = d?.querySelector(".invoice-sheet") as HTMLElement | null;
    if (!page || !sheet) return 0;
    const previousMin = sheet.style.getPropertyValue("--sheetmin");
    const previousZoom = page.style.zoom;
    sheet.style.setProperty("--sheetmin", "0px");
    page.style.zoom = "1";
    const h = sheet.scrollHeight;
    page.style.zoom = previousZoom;
    if (previousMin) sheet.style.setProperty("--sheetmin", previousMin);
    else sheet.style.removeProperty("--sheetmin");
    return h;
  };


  useEffect(() => {
    if (!open) return;
    const frame = frameRef.current;
    if (!frame) return;

    // The app's stylesheets, verbatim — including the invoice route's own
    // <style> tag (React renders it in the body, hence the document query).
    const styles = Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]'),
    )
      .map((n) => n.outerHTML)
      .join("\n");

    const rootClass = document.documentElement.className;
    const rootStyle = document.documentElement.getAttribute("style") ?? "";
    const bodyClass = document.body.className;

    const doc = `<!doctype html>
<html class="${rootClass}" style="${rootStyle.replace(/"/g, "&quot;")}; --pzoom:${zoom / 100}; --pscale:${printScale / 100}; --pdense:${density / 100}">
<head><meta charset="utf-8"><title>${title.replace(/</g, "&lt;")}</title>
${styles}
<style>
  @page { size: ${PAPER[paper].css} ${orientation}; margin: ${MARGIN[margin]}; }
  html, body { margin:0; padding:0; background:#f4f4f5; }
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .preview-viewport { padding: 16px 0; }
  .page-wrap { position: relative; width: calc(${pageW} - 2 * ${MARGIN[margin]}); margin: 0 auto; background:#ffffff; }
  .invoice-page {
    width: 100%;
    margin: 0;
    zoom: var(--pscale, 1);
    background:#ffffff;
  }
  /* Keep the sheet exactly one page tall so the bottom-anchored blocks
     (notes + payment details + totals) stay pinned to the bottom edge,
     just like on screen and in the direct printout. */
  .invoice-page .invoice-sheet {
    width: 100% !important;
    margin: 0 !important;
    border: 0 !important;
    display: flex !important;
    flex-direction: column !important;
    min-height: var(--sheetmin, calc((${pageH} - 2 * ${MARGIN[margin]}) / var(--pscale, 1))) !important;
    padding-block: ${margin === "none" ? "6mm" : "0mm"} !important;
    overflow: visible !important;
    background:#ffffff !important;
  }



  /* --- Vertical density: shrink gaps only, never the type size ---
     Applied ONLY when the user actually tightens the spacing, so at 100% the
     preview is byte-for-byte the same layout as the live invoice. */
${
  density === 100
    ? ""
    : `  .invoice-page td, .invoice-page th { padding-top: calc(0.25rem * var(--pdense)) !important; padding-bottom: calc(0.25rem * var(--pdense)) !important; }
  .invoice-page .space-y-5 > * + * { margin-top: calc(1.25rem * var(--pdense)) !important; }
  .invoice-page .space-y-4 > * + * { margin-top: calc(1rem * var(--pdense)) !important; }
  .invoice-page .space-y-3 > * + * { margin-top: calc(0.75rem * var(--pdense)) !important; }
  .invoice-page .space-y-2 > * + * { margin-top: calc(0.5rem * var(--pdense)) !important; }
  .invoice-page .gap-y-4 { row-gap: calc(1rem * var(--pdense)) !important; }
  .invoice-page .gap-y-2 { row-gap: calc(0.5rem * var(--pdense)) !important; }
  .invoice-page .py-4 { padding-top: calc(1rem * var(--pdense)) !important; padding-bottom: calc(1rem * var(--pdense)) !important; }
  .invoice-page .pt-4 { padding-top: calc(1rem * var(--pdense)) !important; }
  .invoice-page .pb-3 { padding-bottom: calc(0.75rem * var(--pdense)) !important; }
  .invoice-page .pt-3 { padding-top: calc(0.75rem * var(--pdense)) !important; }
  .invoice-page .mt-2 { margin-top: calc(0.5rem * var(--pdense)) !important; }
  .invoice-page .mt-3 { margin-top: calc(0.75rem * var(--pdense)) !important; }`
}

  /* The live invoice route ships its own screen-only zoom; inside the preview
     the sheet must always render at its natural size. */
  .invoice-page .invoice-sheet { zoom: 1 !important; }


  /* Only screen-only controls are dropped; everything else renders exactly as
     it does in the app so the preview equals the printout. */
  .invoice-page .no-print, .invoice-page .print\\:hidden { display:none !important; }
  .invoice-page .print-only { display:inline !important; }
  .invoice-page .print-hide-empty { display:none !important; }
  .invoice-sheet { box-shadow:none !important; border-radius:0 !important; }
  .invoice-sheet::after { content:none !important; display:none !important; background:none !important; }

  /* Page-break guides (screen only) */
  .page-guides {
    position:absolute; inset:0; pointer-events:none; display:${showGuides ? "block" : "none"};
    background: repeating-linear-gradient(
      to bottom,
      transparent 0,
      transparent calc(${usablePx}px - 2px),
      rgba(239,68,68,0.9) calc(${usablePx}px - 2px),
      rgba(239,68,68,0.9) ${usablePx}px
    );
  }

  @media screen {
    .preview-viewport { zoom: var(--pzoom, 1); }
  }
  @media print {
    /* Print exactly the sheet the preview shows: one continuous flow that the
       browser paginates naturally. No cropping and no cloned slices, so no
       content can ever be lost between pages. */
    html, body, .preview-viewport, .page-wrap, .invoice-page, .invoice-sheet { background:#ffffff !important; }
    .invoice-sheet .bg-background { background:#ffffff !important; }
    .invoice-sheet .border-border { border-color: var(--border) !important; }
    .preview-viewport { display:block !important; padding:0 !important; zoom:1 !important; }
    .page-guides, .invoice-sheet::after, .invoice-page .invoice-sheet::after { content:none !important; display:none !important; background:none !important; }
    .page-wrap { width: calc(${pageW} - 2 * ${MARGIN[margin]}); margin:0 auto !important; }
    /* The invoice route's own print rules pull the page out of flow
       (position:absolute + full-viewport width). Inside this preview the page
       box is provided by @page, so keep the sheet exactly where the preview
       shows it. */
    .invoice-page {
      position: static !important;
      left: auto !important; top: auto !important;
      width: 100% !important; max-width: none !important;
      margin: 0 !important; padding: 0 !important;
      visibility: visible !important;
    }
    body * { visibility: visible !important; }
    html, body { height:auto !important; overflow:visible !important; }
    /* Never let the route's keep-together rules push whole sections onto the
       next page — that left blank gaps and made content vanish between pages.
       Breaks may happen anywhere between lines, matching the preview guides. */
    .invoice-page,
    .invoice-page *,
    .invoice-page [data-print-section],
    .invoice-page table,
    .invoice-page tr {
      break-before:auto !important;
      break-after:auto !important;
      break-inside:auto !important;
      page-break-before:auto !important;
      page-break-after:auto !important;
      page-break-inside:auto !important;
    }
    /* An ITEM and its DESCRIPTION must never split across A4 sheets. */
    .invoice-page table[data-invoice-items] tbody tr:not([data-page-spacer]) {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    /* When the items table continues onto page 2, repeat its header row so
       every column stays labelled on the second sheet. */
    .invoice-page table[data-invoice-items] thead {
      display: table-header-group !important;
      break-after: avoid !important;
      page-break-after: avoid !important;
    }
    .invoice-page table[data-invoice-items] thead tr {
      break-after: avoid !important;
      page-break-after: avoid !important;
    }
    /* The totals block (subtotal / GST / TOTAL) must stay together — it may
       move to page 2 as one block, but never split across sheets. */
    .invoice-page [data-invoice-totals] {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
    }
    /* The invoice header (logo, invoice number, customer, bike) stays as one
       block at the top of page 1. */
    .invoice-page [data-invoice-header] {
      break-inside: avoid !important;
      page-break-inside: avoid !important;
      break-after: avoid !important;
      page-break-after: avoid !important;
    }
    /* The sheet is a flex column exactly N pages tall so notes + payment +
       TOTAL stay pinned to the bottom of the last page. */
    .invoice-page .invoice-sheet {
      display:flex !important;
      flex-direction:column !important;
      height:auto !important;
      max-height:none !important;
      overflow:visible !important;
      margin-bottom:0 !important;
    }
  }


</style>
</head>
<body class="${bodyClass}">
  <div class="preview-viewport"><div class="page-wrap"><div class="page-guides"></div><div class="invoice-page">${getHtml()}</div></div></div>
  <script>
    (function () {
      // Rule for every invoice: it never prints on more than 2 sheets, and the
      // sheet always ends on a whole page boundary so notes + payment details +
      // TOTAL stay pinned to the bottom of the last page.
      var USABLE = ${usablePx};
      // Safety gap: browsers round mm -> device px when paginating, so a block
      // that is exactly N pages tall can spill onto an extra sheet. Keep a
      // comfortable gap so the totals never tip onto a third page.
      var SAFETY = 24;
      var MAX_PAGES = 2;
       var ITEM_FOOT_CLEARANCE = 12 / 25.4 * 96;

      function naturalHeight(page, sheet) {
        var prevMin = sheet.style.getPropertyValue('--sheetmin');
        var prevZoom = page.style.zoom;
        sheet.style.setProperty('--sheetmin', '0px');
        page.style.zoom = '1';
        var h = sheet.scrollHeight;
        page.style.zoom = prevZoom;
        if (prevMin) sheet.style.setProperty('--sheetmin', prevMin);
        else sheet.style.removeProperty('--sheetmin');
        return h;
      }

      function fit() {
        var page = document.querySelector('.invoice-page');
        var sheet = document.querySelector('.invoice-sheet');
        if (!page || !sheet) return;
        var scale = ${printScale} / 100;
        var usable = USABLE - SAFETY;
         var h = 0;
         // No artificial spacer rows: page breaks are handled natively by CSS
         // (rows never split, header never orphaned and repeated on page 2).
         document.querySelectorAll('[data-page-spacer]').forEach(function (el) { el.remove(); });
         for (var attempt = 0; attempt < 6; attempt++) {
           sheet.style.setProperty('--sheetmin', '0px');
           document.documentElement.style.setProperty('--pscale', String(scale));
           h = naturalHeight(page, sheet);
           if (!h || h * scale <= MAX_PAGES * usable) break;
           scale = Math.max(0.1, scale * (MAX_PAGES * usable) / (h * scale) * 0.99);
        }
         if (!h) return;
         document.documentElement.style.setProperty('--pscale', String(scale));
         var pages = Math.max(1, Math.min(MAX_PAGES, Math.ceil((h * scale - 2) / USABLE)));
         window.__invoicePages = pages;
        // Unzoomed height of the printed page box, minus the safety gap, so the
        // sheet ends on a whole page boundary and the totals stay pinned to the
        // bottom of the last page. The content itself is one continuous flow —
        // the browser paginates it naturally and nothing can be clipped away.
        var unit = usable / scale;
        sheet.style.setProperty('--sheetmin', (pages * unit) + 'px');
      }

      window.__fitInvoice = fit;
      fit();
      setTimeout(fit, 150);
      window.addEventListener('load', fit);
      window.addEventListener('beforeprint', fit);
    })();
  </script>
</body></html>`;


    frame.srcdoc = doc;
    const t = setTimeout(() => {
      const w = frame.contentWindow as (Window & { __fitInvoice?: () => void; __invoicePages?: number }) | null;
      w?.__fitInvoice?.();
      if (w?.__invoicePages) setPages(w.__invoicePages);
      if (downloadOnOpen && pdfFilename && !downloadedRef.current) {
        downloadedRef.current = true;
        void download();
      }
    }, 300);
    return () => clearTimeout(t);
  }, [open, title, getHtml, paper, orientation, margin, printScale, density, showGuides, usablePx]);

  useEffect(() => {
    const d = frameRef.current?.contentDocument;
    if (d) d.documentElement.style.setProperty("--pzoom", String(zoom / 100));
  }, [zoom, open]);

  /** Squeeze vertical spacing (never the font size) until the invoice fits one page. */
  const fitOnePageByDensity = () => {
    const d = frameRef.current?.contentDocument;
    const page = d?.querySelector(".invoice-page") as HTMLElement | null;
    const sheet = d?.querySelector(".invoice-sheet") as HTMLElement | null;
    if (!d || !page) return;
    sheet?.style.setProperty("--sheetmin", "0px");
    let value = 100;
    for (let v = 100; v >= 30; v -= 2) {
      d.documentElement.style.setProperty("--pdense", String(v / 100));
      value = v;
      if (measureNaturalHeight() * (printScale / 100) <= usablePx) break;
    }
    const content = measureNaturalHeight() * (printScale / 100);
    setDensity(value);
    setPages(Math.max(1, Math.ceil(content / usablePx)));
    sheet?.style.removeProperty("--sheetmin");
  };




  if (!open) return null;

  const print = () => {
    const w = frameRef.current?.contentWindow as
      | (Window & { __fitInvoice?: () => void })
      | null
      | undefined;
    if (!w) return;
    w.focus();
    // Re-run the 2-page rule against the real paper box right before printing.
    w.__fitInvoice?.();
    w.print();
  };

  if (onPdfReady) return (
    <iframe ref={frameRef} title={`${title} — email attachment`} aria-hidden="true"
      className="fixed -left-[10000px] top-0 h-[1200px] w-[900px] border-0"
      onLoad={async () => {
        const doc = frameRef.current?.contentDocument;
        if (!doc?.querySelector(".invoice-sheet") || !pdfFilename || preparedRef.current) return;
        preparedRef.current = true;
        try {
          const pdf = await createDocumentPdf(doc, pdfFilename, true);
          onPdfReady(pdf.output("blob"));
        } catch (error) {
          onPdfError?.(error instanceof Error ? error : new Error("Could not prepare invoice PDF"));
        }
      }}
    />
  );

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center bg-black/90 p-4 sm:p-8"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
    >
      {/* Floating preview window */}
      <div className="flex h-full w-full max-w-6xl overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
        {/* Left tool rail */}
        <aside className="flex w-60 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border bg-muted/30 p-4">
          <div className="min-w-0">
            <div className="text-[0.6rem] uppercase tracking-[0.18em] text-muted-foreground">
              Preview
            </div>
            <div className="truncate text-sm font-semibold">{title}</div>
          </div>

          <div className="rounded-md border border-border bg-background p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Standard A4</span>
              <span className="font-semibold tabular-nums">
                {pages} {pages === 1 ? "page" : "pages"}
              </span>
            </div>
            <p className="mt-1 text-[0.6rem] leading-snug text-muted-foreground">
              Same size on every invoice. Long invoices continue onto a 2nd page — never more.
            </p>
          </div>

          {/* Setting 1: compact a slightly-too-long invoice onto one page */}
          <button
            onClick={fitOnePageByDensity}
            disabled={pages === 1 && density === 100}
            className="w-full rounded-md border border-primary/60 px-2 py-2 text-xs font-semibold text-primary hover:bg-primary/10 disabled:opacity-40"
          >
            Compact to 1 page
          </button>

          {/* Setting 2: back to the standard format */}
          <button
            onClick={() => {
              setDensity(100);
              setPrintScale(100);
            }}
            className="w-full rounded-md border border-border px-2 py-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Reset to standard
          </button>



          <div className="mt-auto space-y-2">
            {pdfFilename && (
              <Button variant="outline" className="w-full gap-2" onClick={download} disabled={downloading}>
                {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                {downloading ? "Preparing PDF…" : "Download PDF"}
              </Button>
            )}
            <Button className="red-surface w-full gap-2" onClick={print}>
              <Printer className="h-4 w-4" /> Print / Save PDF
            </Button>
            <Button variant="outline" className="w-full gap-2" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4" /> Close
            </Button>
            <p className="text-[0.65rem] leading-snug text-muted-foreground">
              Edit any field on the document behind this window — close, adjust and re-open to see
              changes.
            </p>
          </div>
        </aside>

        <iframe
          ref={frameRef}
          title={title}
          className="min-h-0 min-w-0 flex-1 border-0 bg-neutral-200"
        />
      </div>
    </div>
  );
}
