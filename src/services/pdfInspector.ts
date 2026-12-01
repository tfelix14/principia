import * as pdfjsLib from 'pdfjs-dist';
import { PdfOutlineSection } from '../types/workbench';
import { bridgeClient } from './bridgeClient';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export async function inspectPdfBook(filePath: string): Promise<{
  totalPages: number;
  coverDataUrl?: string;
  outline: PdfOutlineSection[];
  hasDiagnosticTests: boolean;
  diagnosticNote?: string;
} | null> {
  const buffer = await bridgeClient.readFileBuffer(filePath);
  if (!buffer) return null;

  let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
  try {
    loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
    const doc = await loadingTask.promise;
    const totalPages = doc.numPages;

    // 1. Render Cover Thumbnail
    let coverDataUrl: string | undefined;
    try {
      const page1 = await doc.getPage(1);
      const unscaled = page1.getViewport({ scale: 1 });
      const scale = Math.min(0.45, 280 / Math.max(1, unscaled.width));
      const vp = page1.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) {
        await page1.render({ canvasContext: ctx, viewport: vp }).promise;
        coverDataUrl = canvas.toDataURL('image/jpeg', 0.78);
      }
    } catch {
      // Ignore cover error
    }

    // 2. Extract Outline
    const rawOutline = await doc.getOutline();
    const resolveDestPage = async (dest: any): Promise<number> => {
      try {
        let explicitDest = dest;
        if (typeof dest === 'string') {
          explicitDest = await doc.getDestination(dest);
        }
        if (Array.isArray(explicitDest) && explicitDest[0]) {
          const idx = await doc.getPageIndex(explicitDest[0]);
          return idx + 1;
        }
      } catch {}
      return 1;
    };

    const convertNodes = async (nodes: any[]): Promise<PdfOutlineSection[]> => {
      const list: PdfOutlineSection[] = [];
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const title = String(node.title || `Section ${i + 1}`).trim();
        // Skip frontmatter noise like Cover, Preface, About the Authors
        if (/^(cover|contents|preface|tribute|about the author|technology in|to the student|index)$/i.test(title)) {
          continue;
        }
        const pageNumber = await resolveDestPage(node.dest);
        const isDiagnostic = /diagnostic|preliminar|review test/i.test(title);
        const subSections =
          node.items && node.items.length > 0 ? await convertNodes(node.items) : undefined;
        list.push({
          id: `out-${pageNumber}-${i}`,
          title,
          pageNumber,
          isDiagnostic,
          subSections,
        });
      }
      // Compute endPageNumber from next sibling
      for (let i = 0; i < list.length; i++) {
        const nextPage = list[i + 1]?.pageNumber;
        if (nextPage && nextPage > list[i].pageNumber) {
          list[i].endPageNumber = nextPage - 1;
        } else {
          list[i].endPageNumber = Math.min(totalPages, list[i].pageNumber + 12);
        }
        if (list[i].subSections) {
          const subs = list[i].subSections!;
          for (let j = 0; j < subs.length; j++) {
            const nextSub = subs[j + 1]?.pageNumber || list[i].endPageNumber;
            subs[j].endPageNumber =
              nextSub && nextSub > subs[j].pageNumber ? nextSub - 1 : subs[j].pageNumber + 6;
          }
        }
      }
      return list;
    };

    const outline = rawOutline && rawOutline.length > 0 ? await convertNodes(rawOutline) : [];
    const diagNode = outline.find((o) => o.isDiagnostic);
    const hasDiagnosticTests = Boolean(diagNode);
    const diagnosticNote = diagNode
      ? `Detected "${diagNode.title}" (${
          diagNode.subSections?.length || 1
        } test sections on pp. ${diagNode.pageNumber}–${diagNode.endPageNumber}) before Chapter 1.`
      : undefined;

    await doc.destroy();
    return {
      totalPages,
      coverDataUrl,
      outline,
      hasDiagnosticTests,
      diagnosticNote,
    };
  } catch (err) {
    console.error('Error inspecting PDF:', filePath, err);
    return null;
  } finally {
    loadingTask?.destroy();
  }
}

export async function renderPdfPagesToDataUrls(
  filePath: string,
  startPage: number,
  endPage: number,
  scale = 1.65
): Promise<Array<{ pageNumber: number; dataUrl: string }>> {
  const buffer = await bridgeClient.readFileBuffer(filePath);
  if (!buffer) return [];

  let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
  const results: Array<{ pageNumber: number; dataUrl: string }> = [];
  try {
    loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
    const doc = await loadingTask.promise;
    const safeStart = Math.max(1, Math.min(doc.numPages, startPage));
    const safeEnd = Math.max(safeStart, Math.min(doc.numPages, endPage));

    for (let p = safeStart; p <= safeEnd; p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        results.push({
          pageNumber: p,
          dataUrl: canvas.toDataURL('image/png'),
        });
      }
    }
    await doc.destroy();
  } catch (err) {
    console.error('Failed rendering PDF pages:', err);
  } finally {
    loadingTask?.destroy();
  }
  return results;
}
