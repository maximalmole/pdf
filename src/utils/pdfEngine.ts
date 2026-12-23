import * as pdfjsLib from 'pdfjs-dist';
import {
  PDFDocument,
  PDFName,
  PDFArray,
  PDFDict,
  PDFRawStream,
  decodePDFRawStream,
  degrees,
  rgb,
  StandardFonts,
} from 'pdf-lib';
import PptxGenJS from 'pptxgenjs';
import type {
  DocumentPage,
  LoadedPdfDocument,
  PageAnnotations,
  DrawingPath,
  EditablePdfText,
  FontFamilyType,
  StructuredDocument,
  StructuredDocElement,
  FormFieldAnnotation,
  PageNumberConfig,
  WatermarkConfig,
  PdfMetadataInfo,
} from '../types/pdf';

// Configure pdfjs worker once
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
  } catch (e) {
    console.warn('PDF.js worker initialization:', e);
  }
}

/**
 * Loads a PDF from ArrayBuffer / Uint8Array and returns document details
 */
export async function loadPdfDocument(
  data: Uint8Array | ArrayBuffer,
  fileName: string = 'documento.pdf'
): Promise<LoadedPdfDocument> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice(0) });
  const pdfDoc = await loadingTask.promise;

  const pages: DocumentPage[] = [];
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    pages.push({
      pageNumber: i,
      displayIndex: i - 1,
      rotation: 0,
      width: viewport.width,
      height: viewport.height,
    });
  }

  return {
    name: fileName,
    sizeBytes: bytes.byteLength,
    pageCount: pdfDoc.numPages,
    bytes,
    pages,
  };
}

/**
 * Renders a specific page onto an HTML5 Canvas element
 */
export async function renderPageToCanvas(
  pdfBytes: Uint8Array,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number = 1.2,
  userRotation: number = 0
): Promise<{ width: number; height: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const pdfDoc = await loadingTask.promise;
  const page = await pdfDoc.getPage(pageNumber);

  const totalRotation = ((page.rotate || 0) + userRotation) % 360;
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  // Handle high-DPI screens
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo obtener el contexto 2D del canvas');

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const renderContext = {
    canvasContext: ctx,
    viewport,
  };

  // @ts-ignore
  await page.render(renderContext).promise;

  return {
    width: viewport.width,
    height: viewport.height,
  };
}

function rgbToHexStr(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function medianChannel(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Samples the real background color around a text run and the real foreground ink color
 * from the rendered PDF page canvas.
 */
function sampleTextAndBgColors(
  imgData: ImageData,
  canvasW: number,
  canvasH: number,
  scale: number,
  pageHeightPt: number,
  pdfX: number,
  pdfY: number,
  pdfWidth: number,
  fontSize: number
): { textColor: string; bgColor: string; hasVisibleInk: boolean } {
  const data = imgData.data;
  const left = Math.max(0, Math.floor(pdfX * scale));
  const right = Math.min(canvasW - 1, Math.ceil((pdfX + Math.max(6, pdfWidth)) * scale));
  const top = Math.max(0, Math.floor((pageHeightPt - pdfY - fontSize * 0.85) * scale));
  const bottom = Math.min(canvasH - 1, Math.ceil((pageHeightPt - pdfY + fontSize * 0.2) * scale));

  const readPx = (x: number, y: number): [number, number, number] => {
    const cx = Math.max(0, Math.min(canvasW - 1, x));
    const cy = Math.max(0, Math.min(canvasH - 1, y));
    const idx = (cy * canvasW + cx) * 4;
    return [data[idx], data[idx + 1], data[idx + 2]];
  };

  // Sample background from a quiet ring right outside the original glyph box
  const bgR: number[] = [];
  const bgG: number[] = [];
  const bgB: number[] = [];
  const stepX = Math.max(1, Math.floor((right - left) / 24));

  for (let x = Math.max(0, left - 2); x <= Math.min(canvasW - 1, right + 2); x += stepX) {
    for (const dy of [-2, -3]) {
      const pTop = readPx(x, top + dy);
      bgR.push(pTop[0]);
      bgG.push(pTop[1]);
      bgB.push(pTop[2]);
    }
    for (const dy of [2, 3]) {
      const pBot = readPx(x, bottom + dy);
      bgR.push(pBot[0]);
      bgG.push(pBot[1]);
      bgB.push(pBot[2]);
    }
  }
  const midY = Math.floor((top + bottom) / 2);
  for (const dx of [-3, -2]) {
    const pL = readPx(left + dx, midY);
    bgR.push(pL[0]);
    bgG.push(pL[1]);
    bgB.push(pL[2]);
  }
  for (const dx of [2, 3]) {
    const pR = readPx(right + dx, midY);
    bgR.push(pR[0]);
    bgG.push(pR[1]);
    bgB.push(pR[2]);
  }

  const bR = bgR.length > 0 ? medianChannel(bgR) : 255;
  const bG = bgG.length > 0 ? medianChannel(bgG) : 255;
  const bB = bgB.length > 0 ? medianChannel(bgB) : 255;
  const bgColor = rgbToHexStr(bR, bG, bB);

  // Sample foreground ink color: find pixels inside the glyph box with highest contrast vs bg
  const samples: { dist: number; r: number; g: number; b: number }[] = [];
  const sampleStepX = Math.max(1, Math.floor((right - left) / 48));
  const sampleStepY = Math.max(1, Math.floor((bottom - top) / 14));

  for (let y = top; y <= bottom; y += sampleStepY) {
    for (let x = left; x <= right; x += sampleStepX) {
      const [r, g, b] = readPx(x, y);
      const dist = Math.hypot(r - bR, g - bG, b - bB);
      if (dist >= 32) {
        samples.push({ dist, r, g, b });
      }
    }
  }

  if (samples.length === 0) {
    const luma = 0.299 * bR + 0.587 * bG + 0.114 * bB;
    return {
      textColor: luma < 128 ? '#ffffff' : '#000000',
      bgColor,
      hasVisibleInk: false,
    };
  }

  // Take the strongest 35% contrasting pixels (core strokes, avoiding anti-aliased edges)
  samples.sort((a, b) => b.dist - a.dist);
  const coreCount = Math.max(1, Math.floor(samples.length * 0.35));
  const core = samples.slice(0, coreCount);
  const tR = medianChannel(core.map((s) => s.r));
  const tG = medianChannel(core.map((s) => s.g));
  const tB = medianChannel(core.map((s) => s.b));

  return {
    textColor: rgbToHexStr(tR, tG, tB),
    bgColor,
    hasVisibleInk: true,
  };
}

/**
 * Extracts native text elements on a page with exact coordinates (in PDF points)
 * and groups adjacent runs on the same line into coherent editable text blocks.
 * Also samples each line's real ink color and underlying background color from the rendered page.
 */
export async function extractPageNativeTexts(
  pdfBytes: Uint8Array,
  pageNumber: number
): Promise<EditablePdfText[]> {
  try {
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    const pdfDoc = await loadingTask.promise;
    const page = await pdfDoc.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const baseViewport = page.getViewport({ scale: 1 });
    const sampleScale = 1.5;
    let sampledImgData: ImageData | null = null;
    let sampleW = 0;
    let sampleH = 0;
    try {
      const sv = page.getViewport({ scale: sampleScale });
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.floor(sv.width));
      off.height = Math.max(1, Math.floor(sv.height));
      const offCtx = off.getContext('2d', { willReadFrequently: true });
      if (offCtx) {
        // @ts-ignore
        await page.render({ canvasContext: offCtx, viewport: sv }).promise;
        sampleW = off.width;
        sampleH = off.height;
        sampledImgData = offCtx.getImageData(0, 0, sampleW, sampleH);
      }
    } catch {
      sampledImgData = null;
    }

    interface RawRun {
      str: string;
      pdfX: number;
      pdfY: number;
      width: number;
      height: number;
      fontSize: number;
      fontName: string;
    }

    const rawRuns: RawRun[] = [];

    for (const item of textContent.items as any[]) {
      if (!('str' in item) || !item.str || item.str.trim().length === 0) continue;
      const tx = item.transform[4];
      const ty = item.transform[5];
      const fontSize = Math.round(Math.hypot(item.transform[0], item.transform[1])) || 11;
      const width = item.width || (item.str.length * fontSize * 0.55);
      const height = item.height || fontSize;

      rawRuns.push({
        str: item.str,
        pdfX: tx,
        pdfY: ty,
        width,
        height,
        fontSize,
        fontName: item.fontName || '',
      });
    }

    // Sort by Y descending (PDF origin is bottom-left, so higher Y is top of page), then X ascending
    rawRuns.sort((a, b) => {
      if (Math.abs(b.pdfY - a.pdfY) > 3) {
        return b.pdfY - a.pdfY;
      }
      return a.pdfX - b.pdfX;
    });

    // Deduplicate simulated-bold / exact duplicate runs drawn at virtually identical coordinates
    const dedupedRuns: RawRun[] = [];
    for (const run of rawRuns) {
      const isDuplicate = dedupedRuns.some(
        (prev) =>
          prev.str.trim() === run.str.trim() &&
          Math.abs(prev.pdfX - run.pdfX) <= 1.2 &&
          Math.abs(prev.pdfY - run.pdfY) <= 1.2
      );
      if (!isDuplicate) dedupedRuns.push(run);
    }

    const lines: EditablePdfText[] = [];
    const lineInkVisibility: boolean[] = [];
    let currentGroup: RawRun[] = [];

    const flushGroup = () => {
      if (currentGroup.length === 0) return;
      const first = currentGroup[0];
      const last = currentGroup[currentGroup.length - 1];

      let fullStr = '';
      for (let i = 0; i < currentGroup.length; i++) {
        const cur = currentGroup[i];
        if (i > 0) {
          const prev = currentGroup[i - 1];
          const gap = cur.pdfX - (prev.pdfX + prev.width);
          if (gap > 1.2 && !fullStr.endsWith(' ') && !cur.str.startsWith(' ')) {
            fullStr += ' ';
          }
        }
        fullStr += cur.str;
      }

      const trimmed = fullStr.trim();
      if (trimmed.length > 0) {
        const totalWidth = (last.pdfX + last.width) - first.pdfX;
        const fontNameLower = first.fontName.toLowerCase();
        const isBold = /bold|black|heavy/i.test(first.fontName);
        const isItalic = /italic|oblique/i.test(first.fontName);
        
        let detectedFamily: FontFamilyType = 'Helvetica';
        if (/times|roman|serif|cambria|georgia/i.test(fontNameLower)) {
          detectedFamily = 'TimesRoman';
        } else if (/courier|mono|consolas|fixed/i.test(fontNameLower)) {
          detectedFamily = 'Courier';
        }

        const lineWidth = Math.max(totalWidth, trimmed.length * first.fontSize * 0.5);
        const sampled = sampledImgData
          ? sampleTextAndBgColors(
              sampledImgData,
              sampleW,
              sampleH,
              sampleScale,
              baseViewport.height,
              first.pdfX,
              first.pdfY,
              lineWidth,
              first.fontSize
            )
          : { textColor: '#000000', bgColor: '#ffffff', hasVisibleInk: true };

        lineInkVisibility.push(sampled.hasVisibleInk);
        lines.push({
          id: `native-${pageNumber}-${lines.length}-${Math.round(first.pdfX)}-${Math.round(first.pdfY)}`,
          pageNumber,
          originalText: trimmed,
          currentText: trimmed,
          pdfX: first.pdfX,
          pdfY: first.pdfY,
          originalPdfY: first.pdfY,
          pdfWidth: lineWidth,
          pdfHeight: first.height || first.fontSize,
          fontSize: first.fontSize,
          originalFontSize: first.fontSize,
          fontName: first.fontName,
          fontFamily: detectedFamily,
          isBold,
          isItalic,
          isUnderline: false,
          color: sampled.textColor,
          bgColor: 'transparent',
          detectedBgColor: sampled.bgColor,
          maskBackground: false,
          isModified: false,
        });
      }
      currentGroup = [];
    };

    for (const run of dedupedRuns) {
      if (currentGroup.length === 0) {
        currentGroup.push(run);
      } else {
        const prev = currentGroup[currentGroup.length - 1];
        const sameLine = Math.abs(run.pdfY - prev.pdfY) <= 3;
        const nearbyX = (run.pdfX - (prev.pdfX + prev.width)) < (prev.fontSize * 2.2);

        if (sameLine && nearbyX) {
          currentGroup.push(run);
        } else {
          flushGroup();
          currentGroup.push(run);
        }
      }
    }
    flushGroup();

    // Remove hidden original lines that are completely covered by an opaque patch AND overlapped by a visible replacement line
    const visibleLines = lines.filter((line, idx) => {
      if (lineInkVisibility[idx]) return true;
      const overlappedByVisible = lines.some((other, oIdx) => {
        if (oIdx === idx || !lineInkVisibility[oIdx]) return false;
        const yClose = Math.abs(other.pdfY - line.pdfY) <= Math.max(line.fontSize, other.fontSize) * 1.15;
        if (!yClose) return false;
        const overlapX =
          Math.min(line.pdfX + line.pdfWidth, other.pdfX + other.pdfWidth) -
          Math.max(line.pdfX, other.pdfX);
        const minW = Math.max(4, Math.min(line.pdfWidth, other.pdfWidth));
        return overlapX >= minW * 0.35;
      });
      return !overlappedByVisible;
    });

    return visibleLines;
  } catch (err) {
    console.error('Error extrayendo texto nativo editable:', err);
    return [];
  }
}

/**
 * Generates thumbnail preview data URL for a page
 */
export async function generatePageThumbnail(
  pdfBytes: Uint8Array,
  pageNumber: number,
  rotation: number = 0
): Promise<string> {
  try {
    const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
    const pdfDoc = await loadingTask.promise;
    const page = await pdfDoc.getPage(pageNumber);

    const totalRotation = ((page.rotate || 0) + rotation) % 360;
    const viewport = page.getViewport({ scale: 0.28, rotation: totalRotation });

    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // @ts-ignore
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch (err) {
    console.error('Error generando miniatura:', err);
    return '';
  }
}

/**
 * Extracts raw textual content from all or selected pages
 */
export async function extractPdfText(
  pdfBytes: Uint8Array,
  selectedPages?: number[]
): Promise<string> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const pdfDoc = await loadingTask.promise;

  let fullText = '';
  const pagesToProcess = selectedPages && selectedPages.length > 0
    ? selectedPages
    : Array.from({ length: pdfDoc.numPages }, (_, i) => i + 1);

  for (const pageNum of pagesToProcess) {
    if (pageNum > pdfDoc.numPages) continue;
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    
    let lastY: number | null = null;
    let pageText = '';

    for (const item of textContent.items as any[]) {
      if (!('str' in item)) continue;
      const currentY = item.transform ? item.transform[5] : null;
      if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 8) {
        pageText += '\n';
      } else if (pageText.length > 0 && !pageText.endsWith(' ') && !pageText.endsWith('\n')) {
        pageText += ' ';
      }
      pageText += item.str;
      lastY = currentY;
    }

    fullText += `\n--- PÁGINA ${pageNum} ---\n` + pageText.trim() + '\n';
  }

  return fullText.trim();
}

/**
 * Extracts structured layout matching the exact spatial positions of the PDF:
 * - Detects 2-column side-by-side blocks (e.g. Emisor / Cliente, Signatures)
 * - Detects tabular rows and columns
 * - Detects headings and regular paragraphs
 */
export async function extractExactLayoutFromPdf(
  pdfBytes: Uint8Array,
  documentTitle: string
): Promise<StructuredDocument> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const pdfDoc = await loadingTask.promise;
  const elements: StructuredDocElement[] = [];

  let detectedTitle = documentTitle;
  let titleFound = false;

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const lines = await extractPageNativeTexts(pdfBytes, pageNum);
    if (lines.length === 0) continue;

    let idx = 0;
    while (idx < lines.length) {
      const line = lines[idx];

      // 1. Detect Main Title if on page 1
      if (!titleFound && pageNum === 1 && (line.fontSize >= 14 || line.isBold) && line.currentText.length < 90) {
        detectedTitle = line.currentText;
        titleFound = true;
        idx++;
        continue;
      }

      // 2. Check for 2-column layout
      const currentY = line.pdfY;
      const sameYLines: EditablePdfText[] = [];
      let nextIdx = idx;
      while (nextIdx < lines.length && Math.abs(lines[nextIdx].pdfY - currentY) <= 8) {
        sameYLines.push(lines[nextIdx]);
        nextIdx++;
      }

      const leftColRuns = sameYLines.filter((l) => l.pdfX < 260);
      const rightColRuns = sameYLines.filter((l) => l.pdfX >= 260);

      if (leftColRuns.length > 0 && rightColRuns.length > 0 && sameYLines.length >= 2) {
        const leftLines: string[] = [];
        const rightLines: string[] = [];

        let colYScan = idx;
        let lastLeftY = currentY;
        let lastRightY = currentY;

        while (colYScan < lines.length) {
          const l = lines[colYScan];
          const isLeft = l.pdfX < 260 && Math.abs(l.pdfY - lastLeftY) < 40;
          const isRight = l.pdfX >= 260 && Math.abs(l.pdfY - lastRightY) < 40;

          if (isLeft) {
            leftLines.push(l.currentText);
            lastLeftY = l.pdfY;
            colYScan++;
          } else if (isRight) {
            rightLines.push(l.currentText);
            lastRightY = l.pdfY;
            colYScan++;
          } else {
            break;
          }
        }

        if (leftLines.length > 0 || rightLines.length > 0) {
          elements.push({
            type: 'two_column',
            twoColumn: {
              leftTitle: leftLines[0] || '',
              leftLines: leftLines.slice(1),
              rightTitle: rightLines[0] || '',
              rightLines: rightLines.slice(1),
            },
          });
          idx = colYScan;
          continue;
        }
      }

      // 3. Check for Data Table
      if (
        line.currentText.includes('€') ||
        line.currentText.includes('$') ||
        /CANT\.|PRECIO|TOTAL|IVA|BASE/i.test(line.currentText)
      ) {
        const tableLines: EditablePdfText[] = [];
        let tIdx = idx;
        while (tIdx < lines.length) {
          const tl = lines[tIdx];
          if (
            tl.currentText.includes('€') ||
            tl.currentText.includes('$') ||
            /CANT\.|PRECIO|TOTAL|IVA|BASE|Fase|Servicio|Mantenimiento/i.test(tl.currentText) ||
            (tableLines.length > 0 && Math.abs(tl.pdfY - tableLines[tableLines.length - 1].pdfY) < 25)
          ) {
            tableLines.push(tl);
            tIdx++;
          } else {
            break;
          }
        }

        if (tableLines.length >= 2) {
          const headers = ['Descripción del Concepto', 'Detalle / Importe'];
          const rows: string[][] = [];

          for (const tl of tableLines) {
            const matchPrice = tl.currentText.match(/(\d+[\.,]\d+\s*€|\d+[\.,]\d+\s*\$|\d+\s*€)/);
            if (matchPrice && matchPrice.index) {
              const desc = tl.currentText.slice(0, matchPrice.index).trim();
              const val = tl.currentText.slice(matchPrice.index).trim();
              rows.push([desc || tl.currentText, val]);
            } else {
              rows.push([tl.currentText, '']);
            }
          }

          elements.push({
            type: 'table',
            headers,
            rows,
          });
          idx = tIdx;
          continue;
        }
      }

      // 4. Headings
      if (
        line.fontSize >= 13 ||
        line.isBold ||
        /^(CLÁUSULA|PRIMERA|SEGUNDA|TERCERA|CUARTA|QUINTA|REUNIDOS|EXPONEN|FIRMAS)/i.test(line.currentText)
      ) {
        elements.push({
          type: line.fontSize >= 15 ? 'heading1' : 'heading2',
          text: line.currentText,
        });
        idx++;
        continue;
      }

      // 5. Bullet list
      if (line.currentText.startsWith('•') || line.currentText.startsWith('- ')) {
        const itemText = line.currentText.replace(/^[•\-]\s*/, '');
        const lastEl = elements[elements.length - 1];
        if (lastEl && lastEl.type === 'bullet_list' && lastEl.items) {
          lastEl.items.push(itemText);
        } else {
          elements.push({
            type: 'bullet_list',
            items: [itemText],
          });
        }
        idx++;
        continue;
      }

      // 6. Normal paragraph text
      elements.push({
        type: 'paragraph',
        text: line.currentText,
      });
      idx++;
    }
  }

  return {
    title: detectedTitle,
    summary: 'Documento estructurado con fidelidad exacta de columnas y tablas a partir del PDF.',
    elements,
  };
}

/**
 * Merges multiple PDF Uint8Arrays into one single PDF
 */
export async function mergePdfDocuments(documents: { name: string; bytes: Uint8Array }[]): Promise<Uint8Array> {
  if (documents.length === 0) {
    throw new Error('No hay archivos PDF para unir.');
  }

  const mergedPdf = await PDFDocument.create();

  for (const doc of documents) {
    let srcDoc: PDFDocument;
    try {
      srcDoc = await PDFDocument.load(doc.bytes.slice(0), { ignoreEncryption: false });
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('encrypted') || msg.includes('password')) {
        throw new Error(`El archivo "${doc.name}" está protegido con contraseña. Desbloquéalo antes de unirlo.`);
      }
      throw new Error(`No se pudo procesar "${doc.name}". Verifica que sea un PDF válido.`);
    }

    const indices = srcDoc.getPageIndices();
    if (indices.length === 0) continue;
    const copiedPages = await mergedPdf.copyPages(srcDoc, indices);
    copiedPages.forEach((page) => mergedPdf.addPage(page));
  }

  if (mergedPdf.getPageCount() === 0) {
    throw new Error('Los archivos seleccionados no contienen páginas válidas.');
  }

  return await mergedPdf.save();
}

/**
 * Helper to convert hex color to RGB 0-1
 */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  const num = parseInt(clean, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

/**
 * Renders drawing strokes to an offscreen image to embed into pdf-lib
 * Points are in PDF points from top-left (0,0).
 */
function rasterizeDrawingsToPng(
  drawings: DrawingPath[],
  pageWidthPt: number,
  pageHeightPt: number
): string | null {
  if (!drawings || drawings.length === 0) return null;

  const canvas = document.createElement('canvas');
  // Use 2x DPI for super sharp strokes in PDF
  const dpr = 2;
  canvas.width = Math.round(pageWidthPt * dpr);
  canvas.height = Math.round(pageHeightPt * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(dpr, dpr);

  for (const path of drawings) {
    if (path.points.length < 2) continue;
    ctx.beginPath();
    ctx.strokeStyle = path.color;
    ctx.lineWidth = path.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (path.isHighlighter) {
      ctx.globalAlpha = 0.35;
    } else {
      ctx.globalAlpha = 1.0;
    }

    ctx.moveTo(path.points[0].x, path.points[0].y);
    for (let i = 1; i < path.points.length; i++) {
      ctx.lineTo(path.points[i].x, path.points[i].y);
    }
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}

/**
 * Formats a page number string from a 0-based page index and config.
 * Shared between live viewer preview and final PDF export.
 */
export function formatPageNumberText(
  pageIndex0: number,
  totalPages: number,
  config: PageNumberConfig
): string {
  const num = config.startNumber + pageIndex0;
  const totalDisplay = config.startNumber + totalPages - 1;
  switch (config.format) {
    case 'number':
      return `${num}`;
    case 'x_of_y':
      return `${num} / ${totalDisplay}`;
    case 'page_x':
      return `Página ${num}`;
    case 'page_x_of_y':
      return `Página ${num} de ${totalDisplay}`;
    case 'dash_x':
      return `- ${num} -`;
    default:
      return `${num}`;
  }
}

/**
 * Parses a range string like "1-3, 5, 8-10" into unique 1-indexed page numbers.
 */
export function parsePageRanges(rangeStr: string, totalPages: number): number[] {
  const result: number[] = [];
  const seen = new Set<number>();
  const parts = rangeStr.split(/[,;\s]+/).filter(Boolean);

  for (const part of parts) {
    const dashMatch = part.match(/^(\d+)-(\d+)$/);
    if (dashMatch) {
      const start = Math.max(1, parseInt(dashMatch[1], 10));
      const end = Math.min(totalPages, parseInt(dashMatch[2], 10));
      const step = start <= end ? 1 : -1;
      for (let p = start; step === 1 ? p <= end : p >= end; p += step) {
        if (p >= 1 && p <= totalPages && !seen.has(p)) {
          seen.add(p);
          result.push(p);
        }
      }
    } else if (/^\d+$/.test(part)) {
      const p = parseInt(part, 10);
      if (p >= 1 && p <= totalPages && !seen.has(p)) {
        seen.add(p);
        result.push(p);
      }
    }
  }
  return result;
}

/**
 * Splits a PDF keeping only the specified 1-indexed pages in the given order.
 */
export async function splitPdfByPages(
  pdfBytes: Uint8Array,
  selectedPages1Indexed: number[]
): Promise<Uint8Array> {
  if (selectedPages1Indexed.length === 0) {
    throw new Error('Selecciona al menos una página para crear el PDF.');
  }
  const srcDoc = await PDFDocument.load(pdfBytes.slice(0));
  const outDoc = await PDFDocument.create();
  const maxPage = srcDoc.getPageCount();
  const validIndices = selectedPages1Indexed
    .filter((p) => p >= 1 && p <= maxPage)
    .map((p) => p - 1);

  if (validIndices.length === 0) {
    throw new Error('Ninguna de las páginas seleccionadas es válida.');
  }

  const copiedPages = await outDoc.copyPages(srcDoc, validIndices);
  copiedPages.forEach((p) => outDoc.addPage(p));
  return await outDoc.save();
}

/**
 * Renders a PDF page to a JPEG or PNG data URL (high-DPI ready).
 */
export async function renderPageToImageDataUrl(
  pdfBytes: Uint8Array,
  pageNumber: number,
  format: 'jpeg' | 'png' = 'jpeg',
  scale: number = 2,
  quality: number = 0.92
): Promise<{ dataUrl: string; widthPt: number; heightPt: number; pixelWidth: number; pixelHeight: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const pdfDoc = await loadingTask.promise;
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo inicializar el canvas para convertir la página.');

  // Fill white background so JPEG never turns transparency black
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // @ts-ignore
  await page.render({ canvasContext: ctx, viewport }).promise;

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const dataUrl = format === 'png' ? canvas.toDataURL(mime) : canvas.toDataURL(mime, quality);

  return {
    dataUrl,
    widthPt: baseViewport.width,
    heightPt: baseViewport.height,
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
  };
}

export interface ImageToPdfItem {
  name: string;
  dataUrl: string;
  rotation?: number; // 0, 90, 180, 270
}

export interface ImageToPdfOptions {
  pageSize: 'fit' | 'letter' | 'a4';
  orientation: 'auto' | 'portrait' | 'landscape';
  margin: 'none' | 'small' | 'normal';
}

async function normalizeImageForPdf(
  dataUrl: string,
  rotation: number = 0
): Promise<{ dataUrl: string; isPng: boolean; width: number; height: number }> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    img.src = dataUrl;
  });

  const rot = ((rotation % 360) + 360) % 360;
  const isSwapped = rot === 90 || rot === 270;
  const isPng = dataUrl.startsWith('data:image/png');
  const isJpg = dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg');

  if (rot === 0 && (isPng || isJpg)) {
    return { dataUrl, isPng, width: img.naturalWidth, height: img.naturalHeight };
  }

  const canvas = document.createElement('canvas');
  canvas.width = isSwapped ? img.naturalHeight : img.naturalWidth;
  canvas.height = isSwapped ? img.naturalWidth : img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar la imagen.');

  if (!isPng) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  return {
    dataUrl: isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92),
    isPng,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Converts multiple images (JPG, PNG, WebP) into a single PDF document.
 */
export async function imagesToPdf(
  items: ImageToPdfItem[],
  options: ImageToPdfOptions
): Promise<Uint8Array> {
  if (items.length === 0) {
    throw new Error('Agrega al menos una imagen para convertir a PDF.');
  }

  const outDoc = await PDFDocument.create();
  const marginMap = { none: 0, small: 18, normal: 36 };
  const margin = marginMap[options.margin];

  for (const item of items) {
    const normalized = await normalizeImageForPdf(item.dataUrl, item.rotation || 0);
    const embedded = normalized.isPng
      ? await outDoc.embedPng(normalized.dataUrl)
      : await outDoc.embedJpg(normalized.dataUrl);

    const imgW = normalized.width;
    const imgH = normalized.height;
    let pageW: number;
    let pageH: number;

    if (options.pageSize === 'fit') {
      // Map pixels to points at ~150dpi fallback clamped reasonably, keeping exact aspect ratio
      const scaleToPt = imgW > 1200 || imgH > 1600 ? 0.5 : 0.75;
      pageW = imgW * scaleToPt + margin * 2;
      pageH = imgH * scaleToPt + margin * 2;
    } else {
      const baseW = options.pageSize === 'a4' ? 595.28 : 612;
      const baseH = options.pageSize === 'a4' ? 841.89 : 792;
      const wantLandscape =
        options.orientation === 'landscape' ||
        (options.orientation === 'auto' && imgW > imgH);
      pageW = wantLandscape ? baseH : baseW;
      pageH = wantLandscape ? baseW : baseH;
    }

    const page = outDoc.addPage([pageW, pageH]);
    const maxW = Math.max(10, pageW - margin * 2);
    const maxH = Math.max(10, pageH - margin * 2);
    const fitScale = Math.min(maxW / imgW, maxH / imgH);
    const drawW = imgW * fitScale;
    const drawH = imgH * fitScale;
    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;

    page.drawImage(embedded, { x, y, width: drawW, height: drawH });
  }

  return await outDoc.save();
}

/**
 * Exports selected PDF pages into a real PowerPoint (.pptx) deck via PptxGenJS.
 * Each page is rendered at high resolution matching its exact orientation & aspect ratio.
 */
export async function pdfToPowerPoint(
  pdfBytes: Uint8Array,
  selectedPages1Indexed: number[],
  options: { scale?: number; includeSpeakerNotes?: boolean; title?: string } = {},
  onProgress?: (current: number, total: number) => void
): Promise<Blob> {
  if (selectedPages1Indexed.length === 0) {
    throw new Error('Selecciona al menos una página para exportar a PowerPoint.');
  }

  const pptx = new PptxGenJS();
  pptx.title = options.title || 'Presentación desde PDF';
  pptx.author = 'Lunaider PDF Editor';

  const firstInfo = await renderPageToImageDataUrl(
    pdfBytes,
    selectedPages1Indexed[0],
    'jpeg',
    options.scale ?? 1.8,
    0.9
  );
  // Convert PDF points (1/72 in) to inches for exact slide aspect ratio
  const slideWidthIn = Number((firstInfo.widthPt / 72).toFixed(3));
  const slideHeightIn = Number((firstInfo.heightPt / 72).toFixed(3));

  pptx.defineLayout({
    name: 'PDF_EXACT',
    width: slideWidthIn,
    height: slideHeightIn,
  });
  pptx.layout = 'PDF_EXACT';

  for (let i = 0; i < selectedPages1Indexed.length; i++) {
    const pageNum = selectedPages1Indexed[i];
    onProgress?.(i + 1, selectedPages1Indexed.length);

    const rendered =
      i === 0
        ? firstInfo
        : await renderPageToImageDataUrl(pdfBytes, pageNum, 'jpeg', options.scale ?? 1.8, 0.9);

    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };

    const imgAspect = rendered.widthPt / rendered.heightPt;
    const slideAspect = slideWidthIn / slideHeightIn;
    let w = slideWidthIn;
    let h = slideHeightIn;
    let x = 0;
    let y = 0;

    if (Math.abs(imgAspect - slideAspect) > 0.01) {
      if (imgAspect > slideAspect) {
        h = slideWidthIn / imgAspect;
        y = (slideHeightIn - h) / 2;
      } else {
        w = slideHeightIn * imgAspect;
        x = (slideWidthIn - w) / 2;
      }
    }

    slide.addImage({
      data: rendered.dataUrl,
      x,
      y,
      w,
      h,
    });

    if (options.includeSpeakerNotes) {
      try {
        const text = await extractPdfText(pdfBytes, [pageNum]);
        const cleanNotes = text.replace(/^--- PÁGINA \d+ ---\s*/i, '').trim();
        if (cleanNotes) {
          slide.addNotes(cleanNotes.slice(0, 4000));
        }
      } catch {
        // Ignore notes extraction failure for image-only pages
      }
    }
  }

  const output = await pptx.write({ outputType: 'blob' });
  return output as Blob;
}

/**
 * Dual-engine form field detector:
 * 1) Real PDF AcroForm widget annotations (Tx text, Btn checkbox, Ch select)
 * 2) Smart visual blank-line / underscore / trailing-colon detector for flat PDFs
 */
export async function extractPageFormFields(
  pdfBytes: Uint8Array,
  pageNumber: number
): Promise<FormFieldAnnotation[]> {
  const fields: FormFieldAnnotation[] = [];
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
  const pdfDoc = await loadingTask.promise;
  const page = await pdfDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const pageW = viewport.width;
  const pageH = viewport.height;

  // 1. Real AcroForm Widgets
  try {
    const annots = await page.getAnnotations({ intent: 'display' });
    for (const a of annots as any[]) {
      if (a.subtype !== 'Widget' || !Array.isArray(a.rect) || a.rect.length < 4) continue;
      const [rx1, ry1, rx2, ry2] = a.rect;
      const x = Math.min(rx1, rx2);
      const yBottom = Math.min(ry1, ry2);
      const yTop = Math.max(ry1, ry2);
      const width = Math.max(12, Math.abs(rx2 - rx1));
      const height = Math.max(12, yTop - yBottom);
      const topLeftY = pageH - yTop;

      if (a.fieldType === 'Btn' && !a.pushButton) {
        fields.push({
          id: `acro-${pageNumber}-${a.id || fields.length}`,
          name: a.fieldName || undefined,
          source: 'acroform',
          type: 'checkbox',
          x,
          y: topLeftY,
          width: Math.min(22, Math.max(12, width)),
          height: Math.min(22, Math.max(12, height)),
          value: '',
          checked: a.fieldValue === 'Yes' || a.fieldValue === 'On' || a.fieldValue === true,
          label: a.alternativeText || a.fieldName || 'Casilla',
        });
      } else if (a.fieldType === 'Ch' && Array.isArray(a.options) && a.options.length > 0) {
        const opts = a.options
          .map((o: any) => (typeof o === 'string' ? o : o?.displayValue || o?.exportValue || ''))
          .filter(Boolean);
        fields.push({
          id: `acro-${pageNumber}-${a.id || fields.length}`,
          name: a.fieldName || undefined,
          source: 'acroform',
          type: 'select',
          x,
          y: topLeftY,
          width,
          height,
          value: typeof a.fieldValue === 'string' ? a.fieldValue : '',
          options: opts,
          fontSize: Math.min(12, Math.max(8, Math.round(height * 0.6))),
          textColor: '#0f172a',
          label: a.alternativeText || a.fieldName || 'Selector',
        });
      } else if (a.fieldType === 'Tx' || !a.fieldType) {
        fields.push({
          id: `acro-${pageNumber}-${a.id || fields.length}`,
          name: a.fieldName || undefined,
          source: 'acroform',
          type: 'text',
          x,
          y: topLeftY,
          width,
          height,
          value: typeof a.fieldValue === 'string' ? a.fieldValue : '',
          fontSize: Math.min(12, Math.max(8, Math.round(height * 0.58))),
          textColor: '#0f172a',
          placeholder: a.alternativeText || a.fieldName || 'Escribir...',
          label: a.alternativeText || a.fieldName || 'Campo de texto',
        });
      }
    }
  } catch (err) {
    console.warn('Error leyendo campos AcroForm:', err);
  }

  // Helper to avoid overlapping an existing AcroForm field
  const overlapsExisting = (x: number, y: number, w: number, h: number) =>
    fields.some(
      (f) =>
        x < f.x + f.width - 2 &&
        x + w > f.x + 2 &&
        y < f.y + f.height - 2 &&
        y + h > f.y + 2
    );

  // 2. Smart visual blank detection for flat PDFs (underscores, trailing colons, checkboxes)
  if (fields.length === 0) {
    const lines = await extractPageNativeTexts(pdfBytes, pageNumber);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const text = line.originalText;
      const topY = pageH - line.pdfY - line.fontSize * 0.95;
      const fieldH = Math.max(15, line.fontSize * 1.38);

      // A) Underscore / dotted blanks inside or at end of text (e.g. "Nombre: ___________")
      const blankRegex = /(_{3,}|\.{5,})/g;
      let match: RegExpExecArray | null;
      let foundBlankInLine = false;

      while ((match = blankRegex.exec(text)) !== null) {
        foundBlankInLine = true;
        const startRatio = match.index / Math.max(1, text.length);
        const lenRatio = match[0].length / Math.max(1, text.length);
        const fx = line.pdfX + line.pdfWidth * startRatio;
        const fw = Math.max(48, line.pdfWidth * lenRatio);
        if (!overlapsExisting(fx, topY, fw, fieldH)) {
          const prefixLabel = text.slice(0, match.index).replace(/[:\s]+$/, '').trim();
          fields.push({
            id: `visual-blank-${pageNumber}-${i}-${match.index}`,
            source: 'visual',
            type: 'text',
            x: fx,
            y: topY,
            width: Math.min(fw, pageW - fx - 12),
            height: fieldH,
            value: '',
            fontSize: Math.min(12, Math.max(8, line.fontSize)),
            textColor: '#0f172a',
            placeholder: prefixLabel ? prefixLabel.slice(0, 24) : 'Escribir...',
            label: prefixLabel || 'Campo en blanco',
          });
        }
      }

      // B) Checkbox glyphs (☐, □, [ ])
      if (/[☐□]|\[\s*\]/.test(text)) {
        const cbMatch = /[☐□]|\[\s*\]/.exec(text);
        if (cbMatch) {
          const startRatio = cbMatch.index / Math.max(1, text.length);
          const fx = line.pdfX + line.pdfWidth * startRatio;
          const sz = Math.max(12, Math.min(18, line.fontSize * 1.15));
          if (!overlapsExisting(fx, topY, sz, sz)) {
            fields.push({
              id: `visual-cb-${pageNumber}-${i}`,
              source: 'visual',
              type: 'checkbox',
              x: fx,
              y: topY,
              width: sz,
              height: sz,
              value: '',
              checked: false,
              label: text.slice(cbMatch.index + cbMatch[0].length).trim().slice(0, 30) || 'Casilla',
            });
          }
        }
      }

      // C) Label ending in colon with open space to the right (e.g. "Nombre:", "Fecha:", "Firma:")
      if (!foundBlankInLine && /:\s*$/.test(text) && text.length <= 45) {
        const rightEdge = line.pdfX + line.pdfWidth;
        const remaining = pageW - rightEdge - 36;
        // Look for the next item on the same Y band so we don't cover adjacent labels
        let maxEndX = pageW - 36;
        for (const other of lines) {
          if (other.id !== line.id && Math.abs(other.pdfY - line.pdfY) <= 5 && other.pdfX > rightEdge + 4) {
            maxEndX = Math.min(maxEndX, other.pdfX - 8);
          }
        }
        const availWidth = maxEndX - (rightEdge + 6);
        if (remaining > 55 && availWidth > 55) {
          const fx = rightEdge + 6;
          const fw = Math.min(220, availWidth);
          if (!overlapsExisting(fx, topY, fw, fieldH)) {
            const label = text.replace(/:\s*$/, '').trim();
            fields.push({
              id: `visual-colon-${pageNumber}-${i}`,
              source: 'visual',
              type: 'text',
              x: fx,
              y: topY,
              width: fw,
              height: fieldH,
              value: '',
              fontSize: Math.min(12, Math.max(8, line.fontSize)),
              textColor: '#0f172a',
              placeholder: `Escribir ${label.toLowerCase()}`,
              label,
            });
          }
        }
      }
    }
  }

  return fields;
}

/**
 * Checks whether a string can be safely encoded by pdf-lib WinAnsi standard fonts.
 */
function canUseWinAnsi(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 255) return false;
  }
  return true;
}

/**
 * Wraps text into lines that fit inside maxWidth using a caller-supplied width measurer.
 * Breaks individual oversized words gracefully so no line ever leaves the page.
 */
function wrapTextToWidth(
  text: string,
  maxWidth: number,
  measureWidth: (s: string) => number
): string[] {
  const safeMax = Math.max(12, maxWidth);
  const paragraphs = text.split(/\r?\n/);
  const result: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      result.push('');
      continue;
    }
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }

    let current = '';
    const pushLongToken = (token: string) => {
      let chunk = '';
      for (let i = 0; i < token.length; i++) {
        const next = chunk + token[i];
        if (chunk && measureWidth(next) > safeMax) {
          result.push(chunk);
          chunk = token[i];
        } else {
          chunk = next;
        }
      }
      current = chunk;
    };

    for (const word of words) {
      if (!current) {
        if (measureWidth(word) <= safeMax) {
          current = word;
        } else {
          pushLongToken(word);
        }
      } else {
        const candidate = `${current} ${word}`;
        if (measureWidth(candidate) <= safeMax) {
          current = candidate;
        } else {
          result.push(current);
          if (measureWidth(word) <= safeMax) {
            current = word;
          } else {
            pushLongToken(word);
          }
        }
      }
    }
    if (current) result.push(current);
  }
  return result.length > 0 ? result : [''];
}

let cachedMeasureCanvas: HTMLCanvasElement | null = null;

function createCanvasTextMeasurer(
  fontFamily: FontFamilyType | undefined,
  fontSize: number,
  isBold: boolean | undefined,
  isItalic: boolean | undefined
): (s: string) => number {
  if (typeof document === 'undefined') {
    return (s: string) => s.length * fontSize * 0.56;
  }
  if (!cachedMeasureCanvas) {
    cachedMeasureCanvas = document.createElement('canvas');
  }
  const ctx = cachedMeasureCanvas.getContext('2d');
  if (!ctx) {
    return (s: string) => s.length * fontSize * 0.56;
  }
  const cssFamily =
    fontFamily === 'TimesRoman'
      ? '"Times New Roman", Times, Georgia, serif'
      : fontFamily === 'Courier'
        ? '"Courier New", Courier, monospace'
        : 'Arial, Helvetica, sans-serif';
  ctx.font = `${isItalic ? 'italic ' : ''}${isBold ? 'bold ' : ''}${fontSize}px ${cssFamily}`;
  return (s: string) => ctx.measureText(s).width;
}

export interface ReflowResult {
  items: EditablePdfText[];
  autoFitted: boolean;
  scaleFactor: number;
}

/**
 * Reflows extracted page text blocks vertically and horizontally so:
 * - Multi-column rows remain side-by-side without smashing into adjacent columns
 * - Lines wrap strictly inside page margins / column gutters
 * - No two rows ever overlap vertically when font sizes grow
 * - Shrinking font sizes pulls rows smoothly back toward their original positions
 * - If text would overflow the bottom of the page, sizes auto-scale gently so everything fits
 */
export function reflowPageNativeTexts(
  lines: EditablePdfText[],
  pageWidth: number,
  pageHeight: number
): ReflowResult {
  if (lines.length === 0) {
    return { items: [], autoFitted: false, scaleFactor: 1 };
  }

  const rightMargin = Math.min(20, pageWidth * 0.03);
  const topMargin = 14;
  const bottomMargin = 14;

  const cloned = lines.map((l) => ({
    ...l,
    originalPdfY: l.originalPdfY ?? l.pdfY,
    originalFontSize: l.originalFontSize ?? l.fontSize,
  }));

  interface RowGroup {
    origY: number;
    maxOrigFontSize: number;
    items: EditablePdfText[];
  }

  const activeItems = cloned
    .filter((l) => !l.isDeleted)
    .sort((a, b) => {
      const ay = a.originalPdfY ?? a.pdfY;
      const by = b.originalPdfY ?? b.pdfY;
      if (Math.abs(by - ay) > 2.5) return by - ay;
      return a.pdfX - b.pdfX;
    });

  const rows: RowGroup[] = [];
  for (const item of activeItems) {
    const iy = item.originalPdfY ?? item.pdfY;
    const iOrigSize = item.originalFontSize ?? item.fontSize ?? 11;
    const existingRow = rows.find(
      (r) => Math.abs(r.origY - iy) <= Math.max(iOrigSize, r.maxOrigFontSize) * 0.45
    );
    if (existingRow) {
      existingRow.items.push(item);
      existingRow.maxOrigFontSize = Math.max(existingRow.maxOrigFontSize, iOrigSize);
    } else {
      rows.push({
        origY: iy,
        maxOrigFontSize: iOrigSize,
        items: [item],
      });
    }
  }

  rows.sort((a, b) => b.origY - a.origY);

  // Precompute column max widths per row
  const maxWidthById = new Map<string, number>();
  for (const row of rows) {
    row.items.sort((a, b) => a.pdfX - b.pdfX);
    for (let i = 0; i < row.items.length; i++) {
      const item = row.items[i];
      const pageAvail = Math.max(24, pageWidth - item.pdfX - rightMargin);
      let colAvail = pageAvail;
      if (i < row.items.length - 1) {
        const next = row.items[i + 1];
        const distToNext = next.pdfX - item.pdfX;
        if (distToNext > 28) {
          colAvail = Math.min(pageAvail, Math.max(24, distToNext - 8));
        }
      }
      maxWidthById.set(item.id, colAvail);
    }
  }

  const runLayoutPass = (factor: number): { lowestY: number; positions: Map<string, { pdfY: number; fontSize: number; maxWidthPt: number }> } => {
    const positions = new Map<string, { pdfY: number; fontSize: number; maxWidthPt: number }>();
    let prevLastBaselineY = Infinity;
    let prevMaxFont = 0;
    let lowestY = Infinity;

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx];
      let rowMaxFont = 6;
      const itemSizes = row.items.map((item) => {
        const s = factor === 1 ? item.fontSize : Math.max(6, Number((item.fontSize * factor).toFixed(1)));
        rowMaxFont = Math.max(rowMaxFont, s);
        return s;
      });

      let rowY: number;
      if (rIdx === 0) {
        rowY = Math.min(pageHeight - topMargin - rowMaxFont * 0.85, row.origY);
      } else {
        const minGap = Math.max(prevMaxFont * 0.32 + rowMaxFont * 0.90 + 3, rowMaxFont * 1.24);
        rowY = Math.min(row.origY, prevLastBaselineY - minGap);
      }

      let rowLowestBaseline = rowY;
      for (let i = 0; i < row.items.length; i++) {
        const item = row.items[i];
        const size = itemSizes[i];
        const maxW = maxWidthById.get(item.id) ?? Math.max(24, pageWidth - item.pdfX - rightMargin);
        const measurer = createCanvasTextMeasurer(item.fontFamily, size, item.isBold, item.isItalic);
        const wrapped = wrapTextToWidth(item.currentText || ' ', maxW, measurer);
        const lineH = size * 1.18;
        const lastBase = rowY - Math.max(0, wrapped.length - 1) * lineH;
        const bottomEdge = lastBase - size * 0.22;
        if (lastBase < rowLowestBaseline) rowLowestBaseline = lastBase;
        if (bottomEdge < lowestY) lowestY = bottomEdge;

        positions.set(item.id, { pdfY: rowY, fontSize: size, maxWidthPt: maxW });
      }

      prevLastBaselineY = rowLowestBaseline;
      prevMaxFont = rowMaxFont;
    }

    return { lowestY, positions };
  };

  let scaleFactor = 1;
  let pass = runLayoutPass(1);
  let autoFitted = false;

  // If enlarged/wrapped lines would overflow the bottom edge of the page, auto-scale smoothly until all fit
  if (pass.lowestY < bottomMargin && rows.length > 0) {
    let low = 0.4;
    let high = 1.0;
    let best = runLayoutPass(low);
    let bestFactor = low;
    for (let iter = 0; iter < 8; iter++) {
      const mid = (low + high) / 2;
      const trial = runLayoutPass(mid);
      if (trial.lowestY >= bottomMargin) {
        best = trial;
        bestFactor = mid;
        low = mid;
      } else {
        high = mid;
      }
    }
    pass = best;
    scaleFactor = Number(bestFactor.toFixed(3));
    autoFitted = scaleFactor < 0.99;
  }

  const updated = cloned.map((item) => {
    const pos = pass.positions.get(item.id);
    if (!pos) return item;
    const origSize = item.originalFontSize ?? item.fontSize;
    return {
      ...item,
      pdfY: pos.pdfY,
      fontSize: pos.fontSize,
      maxWidthPt: pos.maxWidthPt,
      isModified:
        pos.fontSize !== origSize ||
        item.currentText !== item.originalText ||
        Math.abs(pos.pdfY - (item.originalPdfY ?? pos.pdfY)) > 0.2 ||
        Boolean(item.isDeleted),
    };
  });

  return { items: updated, autoFitted, scaleFactor };
}

function isPdfWhitespace(b: number): boolean {
  return b === 0x00 || b === 0x09 || b === 0x0a || b === 0x0c || b === 0x0d || b === 0x20;
}

function isPdfDelimiter(b: number): boolean {
  return (
    b === 0x28 || // (
    b === 0x29 || // )
    b === 0x3c || // <
    b === 0x3e || // >
    b === 0x5b || // [
    b === 0x5d || // ]
    b === 0x7b || // {
    b === 0x7d || // }
    b === 0x2f || // /
    b === 0x25 // %
  );
}

/**
 * Neutralizes PDF text-showing operators (Tj, TJ, ', ") inside BT...ET blocks
 * while keeping ALL images, vector shapes, tables, colors, borders, and graphics state intact.
 */
function neutralizeTextOperatorsInContentBytes(bytes: Uint8Array): { bytes: Uint8Array; modified: boolean } {
  const len = bytes.length;
  interface ByteEdit {
    start: number;
    end: number;
    rep: Uint8Array;
  }
  const edits: ByteEdit[] = [];
  const emptyStr = new Uint8Array([0x28, 0x29]); // ()
  const emptyArr = new Uint8Array([0x5b, 0x5d]); // []

  let i = 0;
  let inTextBlock = false;
  let lastStringRange: { start: number; end: number } | null = null;
  let lastArrayRange: { start: number; end: number } | null = null;

  const skipLiteralString = (startIdx: number): number => {
    let idx = startIdx + 1;
    let depth = 1;
    while (idx < len && depth > 0) {
      const ch = bytes[idx];
      if (ch === 0x5c) {
        idx += 2; // skip escaped char
        continue;
      }
      if (ch === 0x28) depth++;
      else if (ch === 0x29) depth--;
      idx++;
    }
    return idx;
  };

  const skipHexString = (startIdx: number): number => {
    let idx = startIdx + 1;
    while (idx < len && bytes[idx] !== 0x3e) idx++;
    return idx < len ? idx + 1 : len;
  };

  const skipArray = (startIdx: number): number => {
    let idx = startIdx + 1;
    let depth = 1;
    while (idx < len && depth > 0) {
      const ch = bytes[idx];
      if (ch === 0x28) idx = skipLiteralString(idx);
      else if (ch === 0x3c) {
        if (bytes[idx + 1] === 0x3c) idx += 2;
        else idx = skipHexString(idx);
      } else if (ch === 0x25) {
        while (idx < len && bytes[idx] !== 0x0a && bytes[idx] !== 0x0d) idx++;
      } else if (ch === 0x5b) {
        depth++;
        idx++;
      } else if (ch === 0x5d) {
        depth--;
        idx++;
      } else {
        idx++;
      }
    }
    return idx;
  };

  const readToken = (startIdx: number): { token: string; end: number } => {
    let idx = startIdx;
    while (idx < len && !isPdfWhitespace(bytes[idx]) && !isPdfDelimiter(bytes[idx])) {
      idx++;
    }
    let s = '';
    for (let k = startIdx; k < idx; k++) s += String.fromCharCode(bytes[k]);
    return { token: s, end: idx };
  };

  while (i < len) {
    const ch = bytes[i];
    if (isPdfWhitespace(ch)) {
      i++;
      continue;
    }
    if (ch === 0x25) {
      // Comment
      while (i < len && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
      continue;
    }
    if (ch === 0x28) {
      const end = skipLiteralString(i);
      if (inTextBlock) lastStringRange = { start: i, end };
      i = end;
      continue;
    }
    if (ch === 0x3c) {
      if (bytes[i + 1] === 0x3c) {
        i += 2;
        continue;
      }
      const end = skipHexString(i);
      if (inTextBlock) lastStringRange = { start: i, end };
      i = end;
      continue;
    }
    if (ch === 0x5b) {
      const end = skipArray(i);
      if (inTextBlock) lastArrayRange = { start: i, end };
      i = end;
      continue;
    }
    if (ch === 0x27) {
      // Single-quote text-showing operator: (string) '
      if (inTextBlock && lastStringRange) {
        edits.push({ start: lastStringRange.start, end: lastStringRange.end, rep: emptyStr });
        lastStringRange = null;
      }
      i++;
      continue;
    }
    if (ch === 0x22) {
      // Double-quote text-showing operator: aw ac (string) "
      if (inTextBlock && lastStringRange) {
        edits.push({ start: lastStringRange.start, end: lastStringRange.end, rep: emptyStr });
        lastStringRange = null;
      }
      i++;
      continue;
    }
    if (isPdfDelimiter(ch)) {
      i++;
      continue;
    }

    const { token, end } = readToken(i);
    if (token === 'BI') {
      // Inline image: skip until ID <whitespace> <binary> <whitespace> EI <ws/delim>
      let p = end;
      while (p < len - 2) {
        if (
          bytes[p] === 0x49 &&
          bytes[p + 1] === 0x44 &&
          (p === 0 || isPdfWhitespace(bytes[p - 1]) || isPdfDelimiter(bytes[p - 1])) &&
          (isPdfWhitespace(bytes[p + 2]) || isPdfDelimiter(bytes[p + 2]))
        ) {
          p += 3;
          break;
        }
        p++;
      }
      while (p < len - 2) {
        if (
          isPdfWhitespace(bytes[p]) &&
          bytes[p + 1] === 0x45 &&
          bytes[p + 2] === 0x49 &&
          (p + 3 >= len || isPdfWhitespace(bytes[p + 3]) || isPdfDelimiter(bytes[p + 3]))
        ) {
          p += 3;
          break;
        }
        p++;
      }
      i = p;
      continue;
    }

    if (token === 'BT') {
      inTextBlock = true;
      lastStringRange = null;
      lastArrayRange = null;
    } else if (token === 'ET') {
      inTextBlock = false;
      lastStringRange = null;
      lastArrayRange = null;
    } else if (inTextBlock) {
      if (token === 'Tj' && lastStringRange) {
        edits.push({ start: lastStringRange.start, end: lastStringRange.end, rep: emptyStr });
        lastStringRange = null;
      } else if (token === 'TJ' && lastArrayRange) {
        edits.push({ start: lastArrayRange.start, end: lastArrayRange.end, rep: emptyArr });
        lastArrayRange = null;
      }
    }
    i = end;
  }

  if (edits.length === 0) {
    return { bytes, modified: false };
  }

  // Sort & rebuild in one pass
  edits.sort((a, b) => a.start - b.start);
  let totalDelta = 0;
  for (const e of edits) totalDelta += e.rep.length - (e.end - e.start);
  const out = new Uint8Array(Math.max(0, len + totalDelta));
  let srcPos = 0;
  let dstPos = 0;
  for (const e of edits) {
    if (e.start < srcPos) continue;
    out.set(bytes.subarray(srcPos, e.start), dstPos);
    dstPos += e.start - srcPos;
    out.set(e.rep, dstPos);
    dstPos += e.rep.length;
    srcPos = e.end;
  }
  out.set(bytes.subarray(srcPos, len), dstPos);
  dstPos += len - srcPos;
  return { bytes: dstPos === out.length ? out : out.subarray(0, dstPos), modified: true };
}

function concatByteChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    total += chunks[i].length + (i > 0 ? 1 : 0);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    if (i > 0) out[offset++] = 0x0a; // newline separator
    out.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return out;
}

function decodeStreamObjectToBytes(obj: unknown): Uint8Array | null {
  if (!(obj instanceof PDFRawStream)) return null;
  try {
    return decodePDFRawStream(obj).decode();
  } catch {
    return null;
  }
}

function stripTextFromResourcesXObjects(
  doc: PDFDocument,
  resources: PDFDict | undefined,
  depth: number
): boolean {
  if (!resources || depth > 5) return false;
  const xObjEntry = resources.get(PDFName.of('XObject'));
  if (!xObjEntry) return false;
  const xObjDict = doc.context.lookupMaybe(xObjEntry, PDFDict);
  if (!xObjDict) return false;

  let anyModified = false;
  // Clone the XObject dictionary so modifying a Form XObject for one page never corrupts another unstripped page
  const clonedXObjDict = xObjDict.clone(doc.context);

  for (const key of xObjDict.keys()) {
    const val = xObjDict.get(key);
    const looked = doc.context.lookup(val);
    if (!(looked instanceof PDFRawStream)) continue;
    const subtype = looked.dict.get(PDFName.of('Subtype'));
    if (!(subtype instanceof PDFName) || subtype.asString() !== '/Form') continue;

    const rawBytes = decodeStreamObjectToBytes(looked);
    if (!rawBytes) continue;

    const res = neutralizeTextOperatorsInContentBytes(rawBytes);
    const subResEntry = looked.dict.get(PDFName.of('Resources'));
    const subResDict = subResEntry ? doc.context.lookupMaybe(subResEntry, PDFDict) : undefined;
    const clonedSubRes = subResDict ? subResDict.clone(doc.context) : undefined;
    const subModified = clonedSubRes
      ? stripTextFromResourcesXObjects(doc, clonedSubRes, depth + 1)
      : false;

    if (res.modified || subModified) {
      const nextDict: Record<string, any> = {};
      for (const dk of looked.dict.keys()) {
        const name = dk.asString();
        if (name === '/Filter' || name === '/DecodeParms' || name === '/Length') continue;
        nextDict[name.slice(1)] = looked.dict.get(dk);
      }
      if (clonedSubRes) {
        nextDict.Resources = clonedSubRes;
      }
      const newFormStream = doc.context.flateStream(res.bytes, nextDict);
      const newRef = doc.context.register(newFormStream);
      clonedXObjDict.set(key, newRef);
      anyModified = true;
    }
  }

  if (anyModified) {
    resources.set(PDFName.of('XObject'), clonedXObjDict);
  }
  return anyModified;
}

function stripTextFromPageNode(doc: PDFDocument, page: ReturnType<PDFDocument['getPage']>): boolean {
  let modified = false;
  try {
    const contentsEntry = page.node.Contents();
    if (contentsEntry) {
      const resolved = doc.context.lookup(contentsEntry);
      const chunks: Uint8Array[] = [];
      if (resolved instanceof PDFRawStream) {
        const dec = decodeStreamObjectToBytes(resolved);
        if (dec) chunks.push(dec);
      } else if (resolved instanceof PDFArray) {
        for (let i = 0; i < resolved.size(); i++) {
          const item = doc.context.lookup(resolved.get(i));
          const dec = decodeStreamObjectToBytes(item);
          if (dec) chunks.push(dec);
        }
      }
      if (chunks.length > 0) {
        const combined = concatByteChunks(chunks);
        const res = neutralizeTextOperatorsInContentBytes(combined);
        if (res.modified) {
          const newStream = doc.context.flateStream(res.bytes);
          const newRef = doc.context.register(newStream);
          page.node.set(PDFName.of('Contents'), newRef);
          modified = true;
        }
      }
    }

    const resEntry = page.node.get(PDFName.of('Resources'));
    const resDict = resEntry ? doc.context.lookupMaybe(resEntry, PDFDict) : undefined;
    if (resDict) {
      const clonedRes = resDict.clone(doc.context);
      const xMod = stripTextFromResourcesXObjects(doc, clonedRes, 0);
      if (xMod) {
        page.node.set(PDFName.of('Resources'), clonedRes);
        modified = true;
      }
    }
  } catch (err) {
    console.warn('No se pudo limpiar completamente el stream de texto original:', err);
  }
  return modified;
}

/**
 * Returns a copy of pdfBytes with ALL text-showing operators removed on the specified 1-based pages,
 * leaving images, vector drawings, tables, borders, and page backgrounds 100% intact.
 */
export async function stripTextFromPdfPages(
  pdfBytes: Uint8Array,
  pageNumbers: number[]
): Promise<{ bytes: Uint8Array; strippedPages: number[] }> {
  try {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const strippedPages: number[] = [];
    const total = doc.getPageCount();
    const uniquePages = Array.from(new Set(pageNumbers));

    for (const pNum of uniquePages) {
      if (pNum < 1 || pNum > total) continue;
      const page = doc.getPage(pNum - 1);
      if (stripTextFromPageNode(doc, page)) {
        strippedPages.push(pNum);
      }
    }

    if (strippedPages.length === 0) {
      return { bytes: pdfBytes, strippedPages: [] };
    }
    const outBytes = await doc.save();
    return { bytes: outBytes, strippedPages };
  } catch (err) {
    console.warn('Error eliminando texto original del PDF:', err);
    return { bytes: pdfBytes, strippedPages: [] };
  }
}

/**
 * Renders Unicode text (e.g., Chinese, Japanese, Korean, Arabic, Russian) onto a transparent PNG
 * so pdf-lib can embed any language cleanly without WinAnsi errors.
 * Automatically wraps lines inside maxWidthPt when provided.
 */
function renderUnicodeTextToPng(
  text: string,
  fontSize: number,
  color: string,
  fontFamily?: FontFamilyType,
  isBold?: boolean,
  isItalic?: boolean,
  maxWidthPt?: number
): { dataUrl: string; widthPt: number; heightPt: number; lines: string[]; lineHeightPt: number } {
  const dpr = 3;
  const cssFamily =
    fontFamily === 'TimesRoman'
      ? '"Times New Roman", Times, serif'
      : fontFamily === 'Courier'
      ? '"Courier New", Courier, monospace'
      : 'Arial, Helvetica, sans-serif';
  const fontStr = `${isItalic ? 'italic ' : ''}${isBold ? 'bold ' : ''}${fontSize}px ${cssFamily}`;

  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = fontStr;
  const lineHeightPt = fontSize * 1.18;
  const lines =
    maxWidthPt && maxWidthPt > 12
      ? wrapTextToWidth(text, maxWidthPt - 4, (s) => measure.measureText(s).width)
      : text.split(/\r?\n/);

  const widest = lines.reduce((m, l) => Math.max(m, measure.measureText(l).width), 0);
  const widthPt = Math.max(8, Math.ceil(widest) + 4);
  const heightPt = Math.ceil(fontSize * 0.35 + lines.length * lineHeightPt);

  const canvas = document.createElement('canvas');
  canvas.width = widthPt * dpr;
  canvas.height = heightPt * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.font = fontStr;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  lines.forEach((line, idx) => {
    ctx.fillText(line, 1, fontSize + idx * lineHeightPt);
  });

  return { dataUrl: canvas.toDataURL('image/png'), widthPt, heightPt, lines, lineHeightPt };
}

/**
 * Exports the final edited PDF with pages reordered, rotated,
 * in-place native text edits replaced cleanly with exact coordinates,
 * filled form fields, optional page numbers, and all annotations baked without ANY position shift.
 */
export async function exportEditedPdf(
  originalBytes: Uint8Array,
  pages: DocumentPage[],
  allAnnotations: Record<number, PageAnnotations>,
  pageNumbers?: PageNumberConfig
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(originalBytes.slice(0));
  const outDoc = await PDFDocument.create();

  const fonts = {
    helvetica: await outDoc.embedFont(StandardFonts.Helvetica),
    helveticaBold: await outDoc.embedFont(StandardFonts.HelveticaBold),
    helveticaOblique: await outDoc.embedFont(StandardFonts.HelveticaOblique),
    helveticaBoldOblique: await outDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    times: await outDoc.embedFont(StandardFonts.TimesRoman),
    timesBold: await outDoc.embedFont(StandardFonts.TimesRomanBold),
    timesItalic: await outDoc.embedFont(StandardFonts.TimesRomanItalic),
    timesBoldItalic: await outDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    courier: await outDoc.embedFont(StandardFonts.Courier),
    courierBold: await outDoc.embedFont(StandardFonts.CourierBold),
    courierOblique: await outDoc.embedFont(StandardFonts.CourierOblique),
    courierBoldOblique: await outDoc.embedFont(StandardFonts.CourierBoldOblique),
  };

  const getFont = (family?: FontFamilyType, isBold?: boolean, isItalic?: boolean) => {
    const fam = family || 'Helvetica';
    if (fam === 'TimesRoman') {
      if (isBold && isItalic) return fonts.timesBoldItalic;
      if (isBold) return fonts.timesBold;
      if (isItalic) return fonts.timesItalic;
      return fonts.times;
    }
    if (fam === 'Courier') {
      if (isBold && isItalic) return fonts.courierBoldOblique;
      if (isBold) return fonts.courierBold;
      if (isItalic) return fonts.courierOblique;
      return fonts.courier;
    }
    if (isBold && isItalic) return fonts.helveticaBoldOblique;
    if (isBold) return fonts.helveticaBold;
    if (isItalic) return fonts.helveticaOblique;
    return fonts.helvetica;
  };

  for (let i = 0; i < pages.length; i++) {
    const pageMeta = pages[i];
    const [copiedPage] = await outDoc.copyPages(srcDoc, [pageMeta.pageNumber - 1]);
    
    if (pageMeta.rotation !== 0) {
      const currentRot = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((currentRot + pageMeta.rotation) % 360));
    }

    const { width: pWidth, height: pHeight } = copiedPage.getSize();
    const ann = allAnnotations[pageMeta.pageNumber] || {
      texts: [],
      drawings: [],
      signatures: [],
      stamps: [],
      redactions: [],
      images: [],
      nativeTexts: [],
    };

    // 0. Handle In-Place Native Text Edits:
    //    - If ann.textStripped is true: physically REMOVE original PDF text operators from the page stream
    //      and render ALL non-deleted nativeTexts cleanly at their reflowed positions (NO erase rectangles!).
    //    - Otherwise: Two-pass exact-footprint erase + redraw for surgical single-line edits.
    if (ann.nativeTexts && ann.nativeTexts.length > 0) {
      const useStripMode = Boolean(ann.textStripped) && stripTextFromPageNode(outDoc, copiedPage);
      const editedEntries = useStripMode
        ? ann.nativeTexts.filter((nt) => !nt.isDeleted && nt.currentText.trim().length > 0)
        : ann.nativeTexts.filter((nt) => nt.isModified || nt.isDeleted);

      // PASS 1 (only when NOT stripped): Erase strictly the original glyph footprint for every modified/deleted line
      if (!useStripMode) {
        for (const nt of editedEntries) {
          const textFont = getFont(nt.fontFamily, nt.isBold, nt.isItalic);
          const hasOpaqueMask = Boolean(
            nt.maskBackground && nt.bgColor && nt.bgColor !== 'transparent' && nt.bgColor !== 'none'
          );
          const eraseColorHex = hasOpaqueMask
            ? nt.bgColor!
            : nt.detectedBgColor || '#ffffff';
          const eraseRgb = hexToRgb(eraseColorHex);

          const origText = nt.originalText || '';
          const origHasDescenders = /[gpyqjç,;()[\]{}]/i.test(origText);
          const origFontSize = nt.originalFontSize ?? nt.fontSize;

          // Generous vertical envelope on the ORIGINAL glyph box so accents (Á É Ó Ñ) and descenders (g p y q j) never ghost
          const origCapHeight = origFontSize * 0.92;
          const origDescender = origHasDescenders ? origFontSize * 0.30 : origFontSize * 0.14;
          const origSafe = origText.trim() || 'A';
          const origTextWidth = canUseWinAnsi(origSafe)
            ? textFont.widthOfTextAtSize(origSafe, origFontSize)
            : Math.max(12, origSafe.length * origFontSize * 0.65);

          const eraseX = Math.max(0, nt.pdfX - 1);
          const eraseWidth = Math.min(
            Math.max(8, pWidth - eraseX),
            Math.max(nt.pdfWidth || 0, origTextWidth) + 2.5
          );

          copiedPage.drawRectangle({
            x: eraseX,
            y: Math.max(0, nt.pdfY - origDescender),
            width: eraseWidth,
            height: origCapHeight + origDescender,
            color: rgb(eraseRgb.r, eraseRgb.g, eraseRgb.b),
          });
        }
      }

      // PASS 2: Draw updated text wrapped strictly inside page width / column gutter
      for (const nt of editedEntries) {
        if (nt.isDeleted || !nt.currentText.trim()) continue;

        const textFont = getFont(nt.fontFamily, nt.isBold, nt.isItalic);
        const fontRgb = hexToRgb(nt.color || '#000000');

        const rightMargin = Math.min(20, pWidth * 0.03);
        const bottomMargin = 10;
        const pageAvailableWidth = Math.max(24, pWidth - nt.pdfX - rightMargin);
        const availableWidth = nt.maxWidthPt
          ? Math.max(24, Math.min(pageAvailableWidth, nt.maxWidthPt))
          : pageAvailableWidth;

        const hasOpaqueMask = Boolean(
          nt.maskBackground && nt.bgColor && nt.bgColor !== 'transparent' && nt.bgColor !== 'none'
        );
        const maskRgb = hasOpaqueMask ? hexToRgb(nt.bgColor!) : fontRgb;
        const hasDescenders = /[gpyqjç,;]/i.test(nt.currentText);
        const isWinAnsiSafe = canUseWinAnsi(nt.currentText);

        if (isWinAnsiSafe) {
          let effectiveSize = nt.fontSize;
          let wrappedLines = wrapTextToWidth(
            nt.currentText,
            availableWidth,
            (s) => textFont.widthOfTextAtSize(s, effectiveSize)
          );
          let lineHeight = effectiveSize * 1.18;

          // Ensure wrapped multi-line block does not run off the bottom of the page
          while (
            effectiveSize > 6 &&
            nt.pdfY - (wrappedLines.length - 1) * lineHeight < bottomMargin
          ) {
            effectiveSize = Math.max(6, Number((effectiveSize - 0.5).toFixed(1)));
            lineHeight = effectiveSize * 1.18;
            wrappedLines = wrapTextToWidth(
              nt.currentText,
              availableWidth,
              (s) => textFont.widthOfTextAtSize(s, effectiveSize)
            );
          }

          const capH = effectiveSize * 0.72;
          const descH = hasDescenders ? effectiveSize * 0.15 : effectiveSize * 0.04;

          wrappedLines.forEach((line, idx) => {
            const lineY = nt.pdfY - idx * lineHeight;
            if (lineY < 2) return;
            const lineW = Math.min(
              availableWidth,
              textFont.widthOfTextAtSize(line || ' ', effectiveSize)
            );
            if (hasOpaqueMask) {
              copiedPage.drawRectangle({
                x: nt.pdfX,
                y: Math.max(0, lineY - descH),
                width: lineW,
                height: capH + descH,
                color: rgb(maskRgb.r, maskRgb.g, maskRgb.b),
              });
            }
            copiedPage.drawText(line, {
              x: nt.pdfX,
              y: lineY,
              size: effectiveSize,
              font: textFont,
              color: rgb(fontRgb.r, fontRgb.g, fontRgb.b),
            });
            if (nt.isUnderline) {
              copiedPage.drawLine({
                start: { x: nt.pdfX, y: lineY - 1.5 },
                end: { x: nt.pdfX + lineW, y: lineY - 1.5 },
                thickness: Math.max(0.75, effectiveSize * 0.06),
                color: rgb(fontRgb.r, fontRgb.g, fontRgb.b),
              });
            }
          });
        } else {
          const rendered = renderUnicodeTextToPng(
            nt.currentText,
            nt.fontSize,
            nt.color || '#000000',
            nt.fontFamily,
            nt.isBold,
            nt.isItalic,
            availableWidth
          );
          const png = await outDoc.embedPng(rendered.dataUrl);
          const drawY = Math.max(
            bottomMargin,
            nt.pdfY + nt.fontSize - rendered.heightPt
          );
          if (hasOpaqueMask) {
            copiedPage.drawRectangle({
              x: nt.pdfX,
              y: Math.max(0, drawY - 1),
              width: Math.min(availableWidth, rendered.widthPt),
              height: rendered.heightPt + 1,
              color: rgb(maskRgb.r, maskRgb.g, maskRgb.b),
            });
          }
          copiedPage.drawImage(png, {
            x: nt.pdfX,
            y: drawY,
            width: Math.min(availableWidth, rendered.widthPt),
            height: rendered.heightPt,
          });
          if (nt.isUnderline) {
            copiedPage.drawLine({
              start: { x: nt.pdfX, y: drawY },
              end: { x: nt.pdfX + Math.min(availableWidth, rendered.widthPt), y: drawY },
              thickness: Math.max(0.75, nt.fontSize * 0.06),
              color: rgb(fontRgb.r, fontRgb.g, fontRgb.b),
            });
          }
        }
      }
    }

    // 1. Redactions (red.x, red.y are in points from top-left)
    for (const red of ann.redactions) {
      const rgbColor = hexToRgb(red.color || '#000000');
      // In PDF user space, origin is bottom-left
      const pdfY = pHeight - red.y - red.height;
      copiedPage.drawRectangle({
        x: red.x,
        y: Math.max(0, pdfY),
        width: red.width,
        height: red.height,
        color: rgb(rgbColor.r, rgbColor.g, rgbColor.b),
      });
    }

    // 2. Freehand Drawings / Highlighters (rasterized to pWidth x pHeight canvas)
    if (ann.drawings.length > 0) {
      const drawingsDataUrl = rasterizeDrawingsToPng(ann.drawings, pWidth, pHeight);
      if (drawingsDataUrl) {
        const imageBytes = await fetch(drawingsDataUrl).then((r) => r.arrayBuffer());
        const pngImage = await outDoc.embedPng(imageBytes);
        copiedPage.drawImage(pngImage, {
          x: 0,
          y: 0,
          width: pWidth,
          height: pHeight,
        });
      }
    }

    // 3. Image Overlays & PNG Stamps (img.x, img.y are in points from top-left)
    for (const img of ann.images) {
      try {
        let embeddedImg;
        if (img.dataUrl.startsWith('data:image/png')) {
          embeddedImg = await outDoc.embedPng(img.dataUrl);
        } else if (img.dataUrl.startsWith('data:image/jpeg') || img.dataUrl.startsWith('data:image/jpg')) {
          embeddedImg = await outDoc.embedJpg(img.dataUrl);
        } else {
          const normalized = await normalizeImageForPdf(img.dataUrl, 0);
          embeddedImg = normalized.isPng
            ? await outDoc.embedPng(normalized.dataUrl)
            : await outDoc.embedJpg(normalized.dataUrl);
        }
        const pdfY = pHeight - img.y - img.height;
        copiedPage.drawImage(embeddedImg, {
          x: img.x,
          y: Math.max(0, pdfY),
          width: img.width,
          height: img.height,
        });
      } catch (e) {
        console.warn('Error incrustando imagen overlay:', e);
      }
    }

    // 4. Signatures (sig.x, sig.y are in points from top-left)
    for (const sig of ann.signatures) {
      try {
        const sigImg = sig.dataUrl.startsWith('data:image/png')
          ? await outDoc.embedPng(sig.dataUrl)
          : sig.dataUrl.startsWith('data:image/jpeg') || sig.dataUrl.startsWith('data:image/jpg')
          ? await outDoc.embedJpg(sig.dataUrl)
          : await (async () => {
              const normalized = await normalizeImageForPdf(sig.dataUrl, 0);
              return normalized.isPng
                ? outDoc.embedPng(normalized.dataUrl)
                : outDoc.embedJpg(normalized.dataUrl);
            })();
        const pdfY = pHeight - sig.y - sig.height;
        copiedPage.drawImage(sigImg, {
          x: sig.x,
          y: Math.max(0, pdfY),
          width: sig.width,
          height: sig.height,
        });
      } catch (e) {
        console.warn('Error incrustando firma:', e);
      }
    }

    // 5. Official Stamps (st.x, st.y are in points from top-left)
    for (const st of ann.stamps) {
      const stampColor = hexToRgb(st.color || '#dc2626');
      const pdfY = pHeight - st.y - st.height;

      copiedPage.drawRectangle({
        x: st.x,
        y: Math.max(0, pdfY),
        width: st.width,
        height: st.height,
        borderColor: rgb(stampColor.r, stampColor.g, stampColor.b),
        borderWidth: 2,
        color: rgb(1, 1, 1),
        opacity: 0.95,
      });

      copiedPage.drawText(st.text.toUpperCase(), {
        x: st.x + 8,
        y: Math.max(0, pdfY + st.height - 20),
        size: 11,
        font: fonts.helveticaBold,
        color: rgb(stampColor.r, stampColor.g, stampColor.b),
      });

      if (st.date) {
        copiedPage.drawText(`VERIFICADO: ${st.date}`, {
          x: st.x + 8,
          y: Math.max(0, pdfY + 8),
          size: 7.5,
          font: fonts.helvetica,
          color: rgb(stampColor.r, stampColor.g, stampColor.b),
        });
      }
    }

    // 6. Text Annotations (txt.x, txt.y are in points from top-left)
    for (const txt of ann.texts) {
      if (!txt.text.trim()) continue;
      const textColor = hexToRgb(txt.fontColor || '#000000');
      const fontToUse = getFont(txt.fontFamily, txt.isBold, txt.isItalic);
      const rightMargin = Math.min(20, pWidth * 0.03);
      const bottomMargin = 10;
      const pdfX = Math.max(4, Math.min(txt.x, pWidth - 28));
      const availableWidth = Math.max(24, pWidth - pdfX - rightMargin);
      const pdfY = pHeight - txt.y - txt.fontSize;
      const hasBg = txt.bgColor && txt.bgColor !== 'transparent' && txt.bgColor !== 'none';
      const bgRgb = hasBg ? hexToRgb(txt.bgColor!) : null;

      if (canUseWinAnsi(txt.text)) {
        const lines = wrapTextToWidth(
          txt.text,
          availableWidth,
          (s) => fontToUse.widthOfTextAtSize(s, txt.fontSize)
        );
        const lineHeight = txt.fontSize * 1.2;

        lines.forEach((line, idx) => {
          const lineY = pdfY - idx * lineHeight;
          if (lineY < bottomMargin - txt.fontSize) return;
          const lineWidth = Math.min(
            availableWidth,
            fontToUse.widthOfTextAtSize(line || ' ', txt.fontSize)
          );
          if (bgRgb) {
            copiedPage.drawRectangle({
              x: pdfX - 2,
              y: Math.max(0, lineY - 2),
              width: lineWidth + 4,
              height: txt.fontSize + 4,
              color: rgb(bgRgb.r, bgRgb.g, bgRgb.b),
            });
          }
          copiedPage.drawText(line, {
            x: pdfX,
            y: Math.max(0, lineY),
            size: txt.fontSize,
            font: fontToUse,
            color: rgb(textColor.r, textColor.g, textColor.b),
          });
          if (txt.isUnderline) {
            copiedPage.drawLine({
              start: { x: pdfX, y: lineY - 1.5 },
              end: { x: pdfX + lineWidth, y: lineY - 1.5 },
              thickness: Math.max(0.75, txt.fontSize * 0.06),
              color: rgb(textColor.r, textColor.g, textColor.b),
            });
          }
        });
      } else {
        const rendered = renderUnicodeTextToPng(
          txt.text,
          txt.fontSize,
          txt.fontColor || '#000000',
          txt.fontFamily,
          txt.isBold,
          txt.isItalic,
          availableWidth
        );
        const png = await outDoc.embedPng(rendered.dataUrl);
        const drawY = Math.max(
          0,
          pHeight - txt.y - rendered.heightPt
        );
        if (bgRgb) {
          copiedPage.drawRectangle({
            x: pdfX - 2,
            y: Math.max(0, drawY - 2),
            width: Math.min(availableWidth, rendered.widthPt) + 4,
            height: rendered.heightPt + 4,
            color: rgb(bgRgb.r, bgRgb.g, bgRgb.b),
          });
        }
        copiedPage.drawImage(png, {
          x: pdfX,
          y: drawY,
          width: Math.min(availableWidth, rendered.widthPt),
          height: rendered.heightPt,
        });
        if (txt.isUnderline) {
          copiedPage.drawLine({
            start: { x: pdfX, y: drawY },
            end: { x: pdfX + Math.min(availableWidth, rendered.widthPt), y: drawY },
            thickness: Math.max(0.75, txt.fontSize * 0.06),
            color: rgb(textColor.r, textColor.g, textColor.b),
          });
        }
      }
    }

    // 7. Form Fields (AcroForm, visually detected, or manual fillable fields)
    if (ann.formFields && ann.formFields.length > 0) {
      for (const ff of ann.formFields) {
        const pdfY = pHeight - ff.y - ff.height;
        const textColor = hexToRgb(ff.textColor || '#0f172a');

        if (ff.type === 'checkbox') {
          if (ff.checked) {
            const pad = Math.max(2, ff.width * 0.18);
            copiedPage.drawLine({
              start: { x: ff.x + pad, y: pdfY + ff.height * 0.48 },
              end: { x: ff.x + ff.width * 0.42, y: pdfY + pad },
              thickness: Math.max(1.2, ff.width * 0.12),
              color: rgb(textColor.r, textColor.g, textColor.b),
            });
            copiedPage.drawLine({
              start: { x: ff.x + ff.width * 0.42, y: pdfY + pad },
              end: { x: ff.x + ff.width - pad, y: pdfY + ff.height - pad },
              thickness: Math.max(1.2, ff.width * 0.12),
              color: rgb(textColor.r, textColor.g, textColor.b),
            });
          }
        } else if (ff.value && ff.value.trim()) {
          const fSize = ff.fontSize || Math.min(11, Math.max(8, ff.height * 0.6));
          const baselineY = pdfY + (ff.height - fSize) / 2 + fSize * 0.12;
          const textX = ff.x + 2;

          if (canUseWinAnsi(ff.value)) {
            copiedPage.drawText(ff.value, {
              x: textX,
              y: Math.max(0, baselineY),
              size: fSize,
              font: fonts.helvetica,
              color: rgb(textColor.r, textColor.g, textColor.b),
            });
          } else {
            const rendered = renderUnicodeTextToPng(
              ff.value,
              fSize,
              ff.textColor || '#0f172a'
            );
            const png = await outDoc.embedPng(rendered.dataUrl);
            copiedPage.drawImage(png, {
              x: textX,
              y: Math.max(0, baselineY - fSize * 0.3),
              width: rendered.widthPt,
              height: rendered.heightPt,
            });
          }
        }
      }
    }

    // 8. Page Numbers
    if (pageNumbers && pageNumbers.enabled) {
      const shouldSkip = pageNumbers.skipFirstPage && i === 0;
      if (!shouldSkip) {
        const label = formatPageNumberText(i, pages.length, pageNumbers);
        const fSize = Math.max(6, pageNumbers.fontSize || 10);
        const margin = Math.max(8, pageNumbers.margin ?? 24);
        const pnColor = hexToRgb(pageNumbers.color || '#334155');
        const labelWidth = canUseWinAnsi(label)
          ? fonts.helvetica.widthOfTextAtSize(label, fSize)
          : label.length * fSize * 0.55;

        let x = margin;
        if (pageNumbers.position.endsWith('center')) {
          x = (pWidth - labelWidth) / 2;
        } else if (pageNumbers.position.endsWith('right')) {
          x = Math.max(margin, pWidth - margin - labelWidth);
        }

        const y = pageNumbers.position.startsWith('top')
          ? pHeight - margin - fSize
          : margin;

        copiedPage.drawText(label, {
          x,
          y: Math.max(4, y),
          size: fSize,
          font: fonts.helvetica,
          color: rgb(pnColor.r, pnColor.g, pnColor.b),
        });
      }
    }

    outDoc.addPage(copiedPage);
  }

  return await outDoc.save();
}

/**
 * Applies a customizable text watermark (diagonal, center, top, bottom, or tiled)
 * across selected 1-indexed pages of a PDF.
 */
export async function applyWatermarkToPdf(
  pdfBytes: Uint8Array,
  selectedPages1Indexed: number[],
  config: WatermarkConfig
): Promise<Uint8Array> {
  const text = config.text.trim();
  if (!text) {
    throw new Error('Escribe el texto de la marca de agua.');
  }
  const pdfDoc = await PDFDocument.load(pdfBytes.slice(0));
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const wmColor = hexToRgb(config.color || '#0a8f45');
  const opacity = Math.max(0.05, Math.min(1, config.opacity));
  const fontSize = Math.max(10, Math.min(120, config.fontSize || 48));
  const pageSet = new Set(selectedPages1Indexed);
  const total = pdfDoc.getPageCount();
  const isWinAnsi = canUseWinAnsi(text);
  const unicodeStamp = isWinAnsi
    ? null
    : renderUnicodeTextToPng(text, fontSize, config.color || '#0a8f45', 'Helvetica', true, false);
  const unicodeImg = unicodeStamp ? await pdfDoc.embedPng(unicodeStamp.dataUrl) : null;

  for (let i = 0; i < total; i++) {
    if (pageSet.size > 0 && !pageSet.has(i + 1)) continue;
    const page = pdfDoc.getPage(i);
    const { width, height } = page.getSize();
    const textWidth = isWinAnsi
      ? font.widthOfTextAtSize(text, fontSize)
      : unicodeStamp!.widthPt;

    const drawAt = (x: number, y: number, angleDeg: number) => {
      if (isWinAnsi) {
        page.drawText(text, {
          x,
          y,
          size: fontSize,
          font,
          color: rgb(wmColor.r, wmColor.g, wmColor.b),
          opacity,
          rotate: degrees(angleDeg),
        });
      } else if (unicodeImg && unicodeStamp) {
        page.drawImage(unicodeImg, {
          x,
          y,
          width: unicodeStamp.widthPt,
          height: unicodeStamp.heightPt,
          opacity,
          rotate: degrees(angleDeg),
        });
      }
    };

    if (config.position === 'tile') {
      const stepX = Math.max(140, textWidth + 90);
      const stepY = Math.max(120, fontSize * 3.2);
      for (let y = 40; y < height; y += stepY) {
        for (let x = -40; x < width; x += stepX) {
          drawAt(x, y, config.angle ?? 35);
        }
      }
    } else if (config.position === 'top') {
      drawAt((width - textWidth) / 2, height - fontSize - 32, 0);
    } else if (config.position === 'bottom') {
      drawAt((width - textWidth) / 2, 28, 0);
    } else if (config.position === 'center') {
      drawAt((width - textWidth) / 2, (height - fontSize) / 2, 0);
    } else {
      // Diagonal centered
      const angleRad = ((config.angle ?? 45) * Math.PI) / 180;
      const dx = (textWidth / 2) * Math.cos(angleRad);
      const dy = (textWidth / 2) * Math.sin(angleRad);
      drawAt(width / 2 - dx, height / 2 - dy, config.angle ?? 45);
    }
  }

  return await pdfDoc.save();
}

/**
 * Compresses a PDF client-side by rasterizing pages at a chosen DPI & JPEG quality.
 * Ideal for shrinking large scanned or image-heavy PDFs.
 */
export async function compressPdf(
  pdfBytes: Uint8Array,
  options: { scale: number; quality: number },
  onProgress?: (current: number, total: number) => void
): Promise<{ bytes: Uint8Array; originalSize: number; compressedSize: number }> {
  const originalSize = pdfBytes.byteLength;
  const loaded = await loadPdfDocument(pdfBytes.slice(0), 'compress.pdf');
  const outDoc = await PDFDocument.create();

  for (let i = 0; i < loaded.pageCount; i++) {
    const pageNum = i + 1;
    onProgress?.(pageNum, loaded.pageCount);
    const rendered = await renderPageToImageDataUrl(
      pdfBytes,
      pageNum,
      'jpeg',
      options.scale,
      options.quality
    );
    const jpgImg = await outDoc.embedJpg(rendered.dataUrl);
    const page = outDoc.addPage([rendered.widthPt, rendered.heightPt]);
    page.drawImage(jpgImg, {
      x: 0,
      y: 0,
      width: rendered.widthPt,
      height: rendered.heightPt,
    });
  }

  const outBytes = await outDoc.save({ useObjectStreams: true });
  return {
    bytes: outBytes,
    originalSize,
    compressedSize: outBytes.byteLength,
  };
}

/**
 * Reorders, duplicates, removes, and rotates pages according to the provided plan.
 */
export async function organizePdfPages(
  pdfBytes: Uint8Array,
  plan: { pageNumber: number; rotation: number }[]
): Promise<Uint8Array> {
  if (plan.length === 0) {
    throw new Error('Debe quedar al menos una página en el documento.');
  }
  const srcDoc = await PDFDocument.load(pdfBytes.slice(0));
  const outDoc = await PDFDocument.create();
  const maxPage = srcDoc.getPageCount();

  for (const item of plan) {
    if (item.pageNumber < 1 || item.pageNumber > maxPage) continue;
    const [copied] = await outDoc.copyPages(srcDoc, [item.pageNumber - 1]);
    if (item.rotation) {
      const baseAngle = copied.getRotation().angle;
      copied.setRotation(degrees(((baseAngle + item.rotation) % 360 + 360) % 360));
    }
    outDoc.addPage(copied);
  }

  return await outDoc.save();
}

/**
 * Reads document metadata and structural properties from a PDF.
 */
export async function readPdfMetadata(pdfBytes: Uint8Array): Promise<PdfMetadataInfo> {
  const doc = await PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
  const pageCount = doc.getPageCount();
  let firstPageSize = '—';
  if (pageCount > 0) {
    const { width, height } = doc.getPage(0).getSize();
    const wMm = Math.round((width / 72) * 25.4);
    const hMm = Math.round((height / 72) * 25.4);
    firstPageSize = `${Math.round(width)}×${Math.round(height)} pt (${wMm}×${hMm} mm)`;
  }

  return {
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    keywords: doc.getKeywords() || '',
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
    pageCount,
    sizeBytes: pdfBytes.byteLength,
    firstPageSize,
  };
}

/**
 * Updates or scrubs PDF document metadata properties.
 */
export async function updatePdfMetadata(
  pdfBytes: Uint8Array,
  meta: Pick<PdfMetadataInfo, 'title' | 'author' | 'subject' | 'keywords' | 'creator' | 'producer'>
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes.slice(0));
  doc.setTitle(meta.title || '');
  doc.setAuthor(meta.author || '');
  doc.setSubject(meta.subject || '');
  doc.setKeywords(
    meta.keywords
      ? meta.keywords
          .split(/[,;]+/)
          .map((k) => k.trim())
          .filter(Boolean)
      : []
  );
  doc.setCreator(meta.creator || '');
  doc.setProducer(meta.producer || '');
  return await doc.save();
}

