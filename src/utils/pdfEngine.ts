import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, degrees, rgb, StandardFonts } from 'pdf-lib';
import type {
  DocumentPage,
  LoadedPdfDocument,
  PageAnnotations,
  DrawingPath,
  EditablePdfText,
  FontFamilyType,
  StructuredDocument,
  StructuredDocElement,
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

/**
 * Extracts native text elements on a page with exact coordinates (in PDF points)
 * and groups adjacent runs on the same line into coherent editable text blocks.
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

    const lines: EditablePdfText[] = [];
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

        lines.push({
          id: `native-${pageNumber}-${lines.length}-${Math.round(first.pdfX)}-${Math.round(first.pdfY)}`,
          pageNumber,
          originalText: trimmed,
          currentText: trimmed,
          pdfX: first.pdfX,
          pdfY: first.pdfY,
          pdfWidth: Math.max(totalWidth, trimmed.length * first.fontSize * 0.5),
          pdfHeight: first.height || first.fontSize,
          fontSize: first.fontSize,
          fontName: first.fontName,
          fontFamily: detectedFamily,
          isBold,
          isItalic,
          isUnderline: false,
          color: '#000000',
          bgColor: '#ffffff',
          maskBackground: true,
          isModified: false,
        });
      }
      currentGroup = [];
    };

    for (const run of rawRuns) {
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

    return lines;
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
 * Exports the final edited PDF with pages reordered, rotated,
 * in-place native text edits replaced cleanly with exact coordinates,
 * and all annotations baked without ANY position shift.
 */
export async function exportEditedPdf(
  originalBytes: Uint8Array,
  pages: DocumentPage[],
  allAnnotations: Record<number, PageAnnotations>
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(originalBytes);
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

    // 0. Handle In-Place Native Text Edits with exact baseline matching
    if (ann.nativeTexts && ann.nativeTexts.length > 0) {
      for (const nt of ann.nativeTexts) {
        if (nt.isModified || nt.isDeleted) {
          const textFont = getFont(nt.fontFamily, nt.isBold, nt.isItalic);
          const fontRgb = hexToRgb(nt.color || '#000000');

          // Erase the original text with a matching clean background rectangle
          // Use exact typographic bounds so we NEVER cut table lines or cell borders!
          const maskRgb = (nt.bgColor && nt.bgColor !== 'transparent' && nt.bgColor !== 'none')
            ? hexToRgb(nt.bgColor)
            : { r: 1, g: 1, b: 1 };
          
          const textToCheck = (nt.currentText || '') + (nt.originalText || '');
          const hasDescenders = /[gpyqjç,;]/i.test(textToCheck);
          
          // Cap height is ~0.70 of fontSize, ascenders are ~0.72.
          // Keep cap height at 0.72 so it NEVER reaches the table line above it!
          const capHeight = nt.fontSize * 0.72;
          const descenderDepth = hasDescenders ? nt.fontSize * 0.15 : nt.fontSize * 0.02;
          
          const maskY = Math.max(0, nt.pdfY - descenderDepth);
          const maskHeight = capHeight + descenderDepth;

          // Calculate exact typographic width of characters so it NEVER bleeds left or right into borders
          const origTextWidth = textFont.widthOfTextAtSize(nt.originalText.trim() || 'A', nt.fontSize);
          const curTextWidth = textFont.widthOfTextAtSize(nt.currentText.trim() || 'A', nt.fontSize);
          const maskWidth = Math.max(origTextWidth, curTextWidth);
          const maskX = nt.pdfX;

          copiedPage.drawRectangle({
            x: maskX,
            y: maskY,
            width: maskWidth,
            height: maskHeight,
            color: rgb(maskRgb.r, maskRgb.g, maskRgb.b),
          });

          // Write updated text at exact same PDF baseline:
          if (!nt.isDeleted && nt.currentText.trim()) {
            copiedPage.drawText(nt.currentText, {
              x: nt.pdfX,
              y: nt.pdfY,
              size: nt.fontSize,
              font: textFont,
              color: rgb(fontRgb.r, fontRgb.g, fontRgb.b),
            });

            if (nt.isUnderline) {
              const textWidth = textFont.widthOfTextAtSize(nt.currentText, nt.fontSize);
              copiedPage.drawLine({
                start: { x: nt.pdfX, y: nt.pdfY - 1.5 },
                end: { x: nt.pdfX + textWidth, y: nt.pdfY - 1.5 },
                thickness: Math.max(0.75, nt.fontSize * 0.06),
                color: rgb(fontRgb.r, fontRgb.g, fontRgb.b),
              });
            }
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

    // 3. Image Overlays (img.x, img.y are in points from top-left)
    for (const img of ann.images) {
      try {
        let embeddedImg;
        if (img.dataUrl.startsWith('data:image/png')) {
          embeddedImg = await outDoc.embedPng(img.dataUrl);
        } else {
          embeddedImg = await outDoc.embedJpg(img.dataUrl);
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
        const sigPng = await outDoc.embedPng(sig.dataUrl);
        const pdfY = pHeight - sig.y - sig.height;
        copiedPage.drawImage(sigPng, {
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
      // In PDF user space, y is the baseline from bottom
      const pdfY = pHeight - txt.y - txt.fontSize;
      const pdfX = txt.x;

      if (txt.bgColor && txt.bgColor !== 'transparent' && txt.bgColor !== 'none') {
        const bgRgb = hexToRgb(txt.bgColor);
        const textWidth = fontToUse.widthOfTextAtSize(txt.text, txt.fontSize);
        copiedPage.drawRectangle({
          x: pdfX - 2,
          y: Math.max(0, pdfY - 2),
          width: textWidth + 4,
          height: txt.fontSize + 4,
          color: rgb(bgRgb.r, bgRgb.g, bgRgb.b),
        });
      }

      copiedPage.drawText(txt.text, {
        x: pdfX,
        y: Math.max(0, pdfY),
        size: txt.fontSize,
        font: fontToUse,
        color: rgb(textColor.r, textColor.g, textColor.b),
      });

      if (txt.isUnderline) {
        const textWidth = fontToUse.widthOfTextAtSize(txt.text, txt.fontSize);
        copiedPage.drawLine({
          start: { x: pdfX, y: pdfY - 1.5 },
          end: { x: pdfX + textWidth, y: pdfY - 1.5 },
          thickness: Math.max(0.75, txt.fontSize * 0.06),
          color: rgb(textColor.r, textColor.g, textColor.b),
        });
      }
    }

    outDoc.addPage(copiedPage);
  }

  return await outDoc.save();
}
