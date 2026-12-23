import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Trash2,
  Move,
  Check,
  RotateCcw,
  Sparkles,
  Bold,
  Italic,
  Underline,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import type {
  ToolMode,
  PageAnnotations,
  TextAnnotation,
  DrawingPath,
  SignatureAnnotation,
  StampAnnotation,
  RedactionAnnotation,
  ImageAnnotation,
  EditablePdfText,
  FontFamilyType,
  PageNumberConfig,
  FormFieldAnnotation,
} from '../types/pdf';
import {
  renderPageToCanvas,
  extractPageNativeTexts,
  formatPageNumberText,
  stripTextFromPdfPages,
  reflowPageNativeTexts,
} from '../utils/pdfEngine';

interface PdfCanvasViewerProps {
  pdfBytes: Uint8Array | null;
  activePageNumber: number;
  totalPageCount: number;
  pageRotation: number;
  pageWidth?: number; // PDF points
  pageHeight?: number; // PDF points
  onPageChange: (newPage: number) => void;
  activeTool: ToolMode;
  selectedColor: string;
  onColorChange?: (color: string) => void;
  strokeWidth: number;
  fontSize: number;
  fontFamily: FontFamilyType;
  isBold: boolean;
  isItalic: boolean;
  isUnderline: boolean;
  textBgColor: string;
  annotations: PageAnnotations;
  onUpdateAnnotations: (
    newAnnotations: PageAnnotations,
    options?: { recordHistory?: boolean; forceHistory?: boolean }
  ) => void;
  pageNumbers?: PageNumberConfig;
  pageIndex0?: number;
  onAddManualFormField?: (ptX: number, ptY: number) => void;
}

export const PdfCanvasViewer: React.FC<PdfCanvasViewerProps> = ({
  pdfBytes,
  activePageNumber,
  totalPageCount,
  pageRotation,
  pageWidth = 595.28,
  pageHeight = 841.89,
  onPageChange,
  activeTool,
  selectedColor,
  onColorChange,
  strokeWidth,
  fontSize,
  fontFamily,
  isBold,
  isItalic,
  isUnderline,
  textBgColor,
  annotations,
  onUpdateAnnotations,
  pageNumbers,
  pageIndex0 = 0,
  onAddManualFormField,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  const [scale, setScale] = useState(1.15);
  const [isRendering, setIsRendering] = useState(false);
  const [canvasDimensions, setCanvasDimensions] = useState({ width: 600, height: 800 });

  // Native PDF text lines for this page
  const [editingNativeTextId, setEditingNativeTextId] = useState<string | null>(null);

  // Active selected text annotation for showing inline styling controls
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);

  // Drawing in progress (points stored in PDF points)
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentPath, setCurrentPath] = useState<DrawingPath | null>(null);

  // Redaction creation in progress (in PDF points)
  const [redactionStart, setRedactionStart] = useState<{ ptX: number; ptY: number } | null>(null);
  const [redactionPreview, setRedactionPreview] = useState<{ ptX: number; ptY: number; ptW: number; ptH: number } | null>(null);

  // Selected item for dragging (stored in PDF points)
  const [draggedItem, setDraggedItem] = useState<{
    type: 'text' | 'signature' | 'stamp' | 'redaction' | 'image';
    id: string;
    startPtX: number;
    startPtY: number;
    initialItemPtX: number;
    initialItemPtY: number;
  } | null>(null);

  const getFontCssFamily = (fam?: string) => {
    if (fam === 'TimesRoman') return '"Times New Roman", Times, Georgia, serif';
    if (fam === 'Courier') return '"Courier New", Courier, monospace';
    return 'Arial, Helvetica, sans-serif';
  };

  // Load native texts for the active page if not already extracted
  useEffect(() => {
    let isMounted = true;
    if (pdfBytes && (!annotations.nativeTexts || annotations.nativeTexts.length === 0)) {
      extractPageNativeTexts(pdfBytes, activePageNumber).then((lines) => {
        if (isMounted && lines.length > 0) {
          onUpdateAnnotations(
            {
              ...annotations,
              nativeTexts: lines,
            },
            { recordHistory: false }
          );
        }
      });
    }
    return () => {
      isMounted = false;
    };
  }, [pdfBytes, activePageNumber, annotations.nativeTexts]);

  // When Tamanho Global removes the original text, cache a background-only copy of this page's PDF
  // (images, tables, lines, colors, borders 100% preserved; text operators physically stripped)
  const [strippedPagePdf, setStrippedPagePdf] = useState<{
    sourceBytes: Uint8Array;
    pageNumber: number;
    bytes: Uint8Array;
    stripped: boolean;
  } | null>(null);

  useEffect(() => {
    let isMounted = true;
    if (!annotations.textStripped || !pdfBytes) {
      return;
    }
    if (
      strippedPagePdf &&
      strippedPagePdf.sourceBytes === pdfBytes &&
      strippedPagePdf.pageNumber === activePageNumber
    ) {
      return;
    }
    stripTextFromPdfPages(pdfBytes, [activePageNumber]).then((res) => {
      if (!isMounted) return;
      setStrippedPagePdf({
        sourceBytes: pdfBytes,
        pageNumber: activePageNumber,
        bytes: res.bytes,
        stripped: res.strippedPages.includes(activePageNumber),
      });
    });
    return () => {
      isMounted = false;
    };
  }, [annotations.textStripped, pdfBytes, activePageNumber, strippedPagePdf]);

  const strippedCacheMatches =
    Boolean(annotations.textStripped) &&
    Boolean(strippedPagePdf) &&
    strippedPagePdf!.sourceBytes === pdfBytes &&
    strippedPagePdf!.pageNumber === activePageNumber;

  const isOriginalTextRemoved = strippedCacheMatches && strippedPagePdf!.stripped;
  const effectivePdfBytes = strippedCacheMatches ? strippedPagePdf!.bytes : pdfBytes;

  // Render page when bytes, pageNumber, scale, or rotation change
  const renderPdf = useCallback(async () => {
    if (!effectivePdfBytes || !canvasRef.current) return;
    // Wait until the stripped background PDF is ready so the original text never flashes back underneath
    if (annotations.textStripped && !strippedCacheMatches) return;
    setIsRendering(true);
    try {
      const dimensions = await renderPageToCanvas(
        effectivePdfBytes,
        activePageNumber,
        canvasRef.current,
        scale,
        pageRotation
      );
      setCanvasDimensions(dimensions);
    } catch (err) {
      console.error('Error renderizando página PDF:', err);
    } finally {
      setIsRendering(false);
    }
  }, [effectivePdfBytes, activePageNumber, scale, pageRotation, annotations.textStripped, strippedCacheMatches]);

  useEffect(() => {
    renderPdf();
  }, [renderPdf]);

  // Sync selectedColor from top toolbar to currently active native text
  useEffect(() => {
    if (editingNativeTextId && selectedColor && annotations.nativeTexts) {
      const current = annotations.nativeTexts.find((t) => t.id === editingNativeTextId);
      if (current && current.color !== selectedColor) {
        updateNativeTextProps(editingNativeTextId, { color: selectedColor });
      }
    }
  }, [selectedColor, editingNativeTextId]);

  // The actual height of the page in PDF points
  const pagePtHeight = pageHeight || (canvasDimensions.height / scale);

  /**
   * Converts a mouse/touch event on the overlay directly into exact PDF points (from top-left).
   * This completely decouples user clicks from screen scale!
   */
  const getPointCoordinates = (e: React.MouseEvent | React.TouchEvent): { ptX: number; ptY: number } => {
    if (!overlayRef.current) return { ptX: 0, ptY: 0 };
    const rect = overlayRef.current.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;

    const screenX = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const screenY = Math.max(0, Math.min(rect.height, clientY - rect.top));

    return {
      ptX: screenX / scale,
      ptY: screenY / scale,
    };
  };

  /**
   * Helper to calculate screen viewport box for a native PDF text run.
   * `nt.pdfX` is from left in PDF points.
   * `nt.pdfY` is the baseline from bottom in PDF points.
   */
  // Exact footprint of the ORIGINAL PDF text glyphs (never shifts or shrinks/swells when user resizes fontSize)
  const getOriginalNativeTextViewportBox = (nt: EditablePdfText) => {
    const baselineFromTopPt = pagePtHeight - nt.pdfY;
    const origFontSize = nt.originalFontSize ?? nt.fontSize ?? 12;
    const origText = nt.originalText || '';
    const hasDescenders = /[gpyqjç,;()[\]{}]/i.test(origText);

    // Cover full cap height + Spanish accents (Á É Í Ó Ú Ñ) and full descenders (g p y q j)
    const capHeightPt = origFontSize * 0.92;
    const descenderPt = hasDescenders ? origFontSize * 0.30 : origFontSize * 0.14;

    const topPt = baselineFromTopPt - capHeightPt;
    const heightPt = capHeightPt + descenderPt;

    const widthPt = Math.max(
      nt.pdfWidth || 0,
      origText.trim().length * origFontSize * 0.56,
      12
    );

    const screenLeft = nt.pdfX * scale;
    const screenTop = topPt * scale;
    const screenWidth = Math.min(Math.max(8, canvasDimensions.width - screenLeft), widthPt * scale);
    const screenHeight = heightPt * scale;

    return { screenLeft, screenTop, screenWidth, screenHeight };
  };

  const getNativeTextViewportBox = (nt: EditablePdfText) => {
    // Distance from top of page to text baseline in PDF points
    const baselineFromTopPt = pagePtHeight - nt.pdfY;
    const textToCheck = (nt.currentText || '') + (nt.originalText || '');
    const hasDescenders = /[gpyqjç,;]/i.test(textToCheck);

    const currentFontSize = nt.fontSize || 12;
    const capHeightPt = currentFontSize * 0.84;
    const descenderPt = hasDescenders ? currentFontSize * 0.22 : currentFontSize * 0.08;

    const topPt = baselineFromTopPt - capHeightPt;
    const heightPt = capHeightPt + descenderPt;

    // Accurate typographic width of current text (or original PDF width) without drifting off baseline
    const charCount = (nt.currentText || '').trim().length;
    const textWidthPt = Math.max(
      16,
      charCount * currentFontSize * 0.54,
      currentFontSize === (nt.originalFontSize ?? currentFontSize) ? (nt.pdfWidth || 0) : 0
    );

    const screenLeft = nt.pdfX * scale;
    const screenTop = topPt * scale;
    const screenWidth = textWidthPt * scale;
    const screenHeight = heightPt * scale;

    return { screenLeft, screenTop, screenWidth, screenHeight };
  };

  // 1. Tool PointerDown
  const handleOverlayPointerDown = (e: React.MouseEvent | React.TouchEvent) => {
    if (activeTool === 'edit_native_text') {
      return;
    }

    const { ptX, ptY } = getPointCoordinates(e);

    // Text tool: Create new text annotation at exact PDF point location with transparent background by default
    if (activeTool === 'text') {
      const newId = `txt-${Date.now()}`;
      const newText: TextAnnotation = {
        id: newId,
        x: ptX,
        y: ptY,
        text: 'Escribe aquí...',
        fontSize,
        fontColor: selectedColor,
        bgColor: textBgColor || 'transparent',
        fontFamily,
        isBold,
        isItalic,
        isUnderline,
      };
      onUpdateAnnotations({
        ...annotations,
        texts: [...annotations.texts, newText],
      });
      setSelectedTextId(newId);
      return;
    }

    // Drawing / Highlighter tool
    if (activeTool === 'draw' || activeTool === 'highlight') {
      setIsDrawing(true);
      const isHighlighter = activeTool === 'highlight';
      const pathColor = isHighlighter ? (selectedColor === '#0f172a' ? '#facc15' : selectedColor) : selectedColor;
      const width = isHighlighter ? Math.max(12, strokeWidth * 3) : strokeWidth;

      setCurrentPath({
        id: `path-${Date.now()}`,
        points: [{ x: ptX, y: ptY }],
        color: pathColor,
        width,
        isHighlighter,
      });
      return;
    }

    // Redaction tool: start dragging box in PDF points
    if (activeTool === 'redaction') {
      setRedactionStart({ ptX, ptY });
      setRedactionPreview({ ptX, ptY, ptW: 0, ptH: 0 });
      return;
    }

    // Form fill tool: clicking empty space adds a manual fillable field
    if (activeTool === 'form_fill' && onAddManualFormField) {
      onAddManualFormField(ptX, ptY);
      return;
    }
  };

  // 2. Tool PointerMove
  const handleOverlayPointerMove = (e: React.MouseEvent | React.TouchEvent) => {
    const { ptX, ptY } = getPointCoordinates(e);

    if (isDrawing && currentPath) {
      setCurrentPath((prev) => (prev ? { ...prev, points: [...prev.points, { x: ptX, y: ptY }] } : null));
      return;
    }

    if (redactionStart) {
      const minX = Math.min(redactionStart.ptX, ptX);
      const minY = Math.min(redactionStart.ptY, ptY);
      const w = Math.abs(ptX - redactionStart.ptX);
      const h = Math.abs(ptY - redactionStart.ptY);
      setRedactionPreview({ ptX: minX, ptY: minY, ptW: w, ptH: h });
      return;
    }

    if (draggedItem) {
      const deltaX = ptX - draggedItem.startPtX;
      const deltaY = ptY - draggedItem.startPtY;
      const newPtX = Math.max(0, draggedItem.initialItemPtX + deltaX);
      const newPtY = Math.max(0, draggedItem.initialItemPtY + deltaY);

      if (draggedItem.type === 'text') {
        onUpdateAnnotations({
          ...annotations,
          texts: annotations.texts.map((t) => (t.id === draggedItem.id ? { ...t, x: newPtX, y: newPtY } : t)),
        });
      } else if (draggedItem.type === 'signature') {
        onUpdateAnnotations({
          ...annotations,
          signatures: annotations.signatures.map((s) => (s.id === draggedItem.id ? { ...s, x: newPtX, y: newPtY } : s)),
        });
      } else if (draggedItem.type === 'stamp') {
        onUpdateAnnotations({
          ...annotations,
          stamps: annotations.stamps.map((st) => (st.id === draggedItem.id ? { ...st, x: newPtX, y: newPtY } : st)),
        });
      } else if (draggedItem.type === 'redaction') {
        onUpdateAnnotations({
          ...annotations,
          redactions: annotations.redactions.map((r) => (r.id === draggedItem.id ? { ...r, x: newPtX, y: newPtY } : r)),
        });
      } else if (draggedItem.type === 'image') {
        onUpdateAnnotations({
          ...annotations,
          images: annotations.images.map((im) => (im.id === draggedItem.id ? { ...im, x: newPtX, y: newPtY } : im)),
        });
      }
    }
  };

  // 3. Tool PointerUp
  const handleOverlayPointerUp = () => {
    if (isDrawing && currentPath) {
      if (currentPath.points.length > 1) {
        onUpdateAnnotations({
          ...annotations,
          drawings: [...annotations.drawings, currentPath],
        });
      }
      setIsDrawing(false);
      setCurrentPath(null);
    }

    if (redactionStart && redactionPreview && redactionPreview.ptW > 5 && redactionPreview.ptH > 5) {
      const newRedaction: RedactionAnnotation = {
        id: `red-${Date.now()}`,
        x: redactionPreview.ptX,
        y: redactionPreview.ptY,
        width: redactionPreview.ptW,
        height: redactionPreview.ptH,
        color: '#000000',
      };
      onUpdateAnnotations({
        ...annotations,
        redactions: [...annotations.redactions, newRedaction],
      });
      setRedactionStart(null);
      setRedactionPreview(null);
    } else {
      setRedactionStart(null);
      setRedactionPreview(null);
    }

    if (draggedItem) {
      setDraggedItem(null);
    }
  };

  // Native text edit handlers
  const commitNativeTextsUpdate = (nextList: EditablePdfText[]) => {
    const effectivePageWidth = pageWidth || (canvasDimensions.width / scale);
    const finalList = annotations.textStripped
      ? reflowPageNativeTexts(nextList, effectivePageWidth, pagePtHeight).items
      : nextList;
    onUpdateAnnotations({
      ...annotations,
      nativeTexts: finalList,
    });
  };

  const updateNativeText = (id: string, newText: string) => {
    if (!annotations.nativeTexts) return;
    const updated = annotations.nativeTexts.map((nt) => {
      if (nt.id === id) {
        const origSize = nt.originalFontSize ?? nt.fontSize;
        return {
          ...nt,
          currentText: newText,
          isModified: newText !== nt.originalText || nt.fontSize !== origSize || Boolean(nt.isDeleted),
        };
      }
      return nt;
    });
    commitNativeTextsUpdate(updated);
  };

  const revertNativeText = (id: string) => {
    if (!annotations.nativeTexts) return;
    const updated = annotations.nativeTexts.map((nt) => {
      if (nt.id === id) {
        return {
          ...nt,
          currentText: nt.originalText,
          fontSize: nt.originalFontSize ?? nt.fontSize,
          pdfY: nt.originalPdfY ?? nt.pdfY,
          isModified: false,
          isDeleted: false,
        };
      }
      return nt;
    });
    commitNativeTextsUpdate(updated);
  };

  const deleteNativeText = (id: string) => {
    if (!annotations.nativeTexts) return;
    const updated = annotations.nativeTexts.map((nt) => {
      if (nt.id === id) {
        return {
          ...nt,
          isDeleted: true,
          isModified: true,
        };
      }
      return nt;
    });
    commitNativeTextsUpdate(updated);
  };

  const updateNativeTextProps = (id: string, updates: Partial<EditablePdfText>) => {
    if (!annotations.nativeTexts) return;
    const updated = annotations.nativeTexts.map((nt) => {
      if (nt.id === id) {
        return {
          ...nt,
          ...updates,
          isModified: true,
        };
      }
      return nt;
    });
    commitNativeTextsUpdate(updated);
  };

  const updateTextAnnotation = (id: string, updates: Partial<TextAnnotation>) => {
    onUpdateAnnotations({
      ...annotations,
      texts: annotations.texts.map((t) => (t.id === id ? { ...t, ...updates } : t)),
    });
  };

  // Delete helpers
  const deleteText = (id: string) => {
    onUpdateAnnotations({
      ...annotations,
      texts: annotations.texts.filter((t) => t.id !== id),
    });
  };

  const deleteSignature = (id: string) => {
    onUpdateAnnotations({
      ...annotations,
      signatures: annotations.signatures.filter((s) => s.id !== id),
    });
  };

  const deleteStamp = (id: string) => {
    onUpdateAnnotations({
      ...annotations,
      stamps: annotations.stamps.filter((st) => st.id !== id),
    });
  };

  const deleteRedaction = (id: string) => {
    onUpdateAnnotations({
      ...annotations,
      redactions: annotations.redactions.filter((r) => r.id !== id),
    });
  };

  const deleteImage = (id: string) => {
    onUpdateAnnotations({
      ...annotations,
      images: annotations.images.filter((im) => im.id !== id),
    });
  };

  const updateFormField = (id: string, updates: Partial<FormFieldAnnotation>) => {
    onUpdateAnnotations({
      ...annotations,
      formFields: (annotations.formFields || []).map((f) =>
        f.id === id ? { ...f, ...updates } : f
      ),
    });
  };

  const deleteFormField = (id: string) => {
    onUpdateAnnotations({
      ...annotations,
      formFields: (annotations.formFields || []).filter((f) => f.id !== id),
    });
  };

  const handleResizeElement = (
    e: React.MouseEvent,
    id: string,
    type: 'signature' | 'stamp' | 'image'
  ) => {
    e.stopPropagation();
    const startClientX = e.clientX;
    const startClientY = e.clientY;

    const targetList = type === 'signature' ? annotations.signatures : type === 'stamp' ? annotations.stamps : annotations.images;
    const item = targetList.find((x) => x.id === id);
    if (!item) return;

    const startPtW = item.width;
    const startPtH = item.height;

    const onMouseMove = (moveEvt: MouseEvent) => {
      const deltaPtW = (moveEvt.clientX - startClientX) / scale;
      const deltaPtH = (moveEvt.clientY - startClientY) / scale;
      const newPtW = Math.max(30, startPtW + deltaPtW);
      const newPtH = Math.max(20, startPtH + deltaPtH);

      if (type === 'signature') {
        onUpdateAnnotations({
          ...annotations,
          signatures: annotations.signatures.map((s) => (s.id === id ? { ...s, width: newPtW, height: newPtH } : s)),
        });
      } else if (type === 'stamp') {
        onUpdateAnnotations({
          ...annotations,
          stamps: annotations.stamps.map((st) => (st.id === id ? { ...st, width: newPtW, height: newPtH } : st)),
        });
      } else if (type === 'image') {
        onUpdateAnnotations({
          ...annotations,
          images: annotations.images.map((im) => (im.id === id ? { ...im, width: newPtW, height: newPtH } : im)),
        });
      }
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const nativeTexts = annotations.nativeTexts || [];

  return (
    <div className="flex-1 flex flex-col h-full matrix-grid-bg overflow-hidden select-none">
      {/* Viewport Floating Controls Bar */}
      <div className="h-10 bg-slate-900/90 border-b border-slate-800 px-4 flex items-center justify-between text-xs text-slate-300 z-10 shrink-0">
        {/* Pagination */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onPageChange(Math.max(1, activePageNumber - 1))}
            disabled={activePageNumber <= 1}
            title="Página anterior"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono text-xs tabular-nums text-slate-200">
            {activePageNumber} <span className="text-slate-500">/</span> {totalPageCount}
          </span>
          <button
            onClick={() => onPageChange(Math.min(totalPageCount, activePageNumber + 1))}
            disabled={activePageNumber >= totalPageCount}
            title="Página siguiente"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Status / Active Tool Hint */}
        <div className="hidden md:flex items-center gap-2 text-slate-400 text-[11px]">
          {activeTool === 'edit_native_text' ? (
            <span className="flex items-center gap-1.5 text-emerald-400 font-semibold bg-emerald-950/40 border border-emerald-800/60 px-2.5 py-0.5 rounded-full">
              <Sparkles className="w-3 h-3 text-emerald-300" />
              <span>Haz clic en cualquier texto del PDF para editarlo con posición 100% exacta</span>
            </span>
          ) : activeTool === 'form_fill' ? (
            <span className="flex items-center gap-1.5 text-cyan-300 font-semibold bg-cyan-950/40 border border-cyan-800/60 px-2.5 py-0.5 rounded-full">
              <span>Haz clic en un campo para escribir o en un espacio vacío para crear uno nuevo</span>
            </span>
          ) : (
            <>
              <span>Herramienta:</span>
              <span className="text-indigo-400 font-medium capitalize">
                {activeTool === 'select'
                  ? 'Mover elementos'
                  : activeTool === 'text'
                  ? 'Clic para añadir texto'
                  : activeTool === 'draw'
                  ? 'Dibujando'
                  : activeTool === 'highlight'
                  ? 'Resaltando'
                  : activeTool === 'redaction'
                  ? 'Arrastra para censurar'
                  : activeTool}
              </span>
            </>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))))}
            title="Reducir zoom"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[11px] tabular-nums text-slate-300 w-11 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            onClick={() => setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
            title="Aumentar zoom"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setScale(1.15)}
            title="Restablecer zoom al 100%"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Canvas Scroll Area */}
      <div
        ref={containerRef}
        className="flex-1 overflow-auto p-8 flex items-center justify-center relative"
      >
        <div
          className="relative shadow-2xl transition-all duration-75"
          style={{
            width: `${canvasDimensions.width}px`,
            height: `${canvasDimensions.height}px`,
          }}
        >
          {/* Base PDF Canvas */}
          <canvas
            ref={canvasRef}
            className="block rounded-xs bg-white shadow-xl pointer-events-none"
          />

          {isRendering && (
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center text-xs text-white">
              Cargando página...
            </div>
          )}

          {/* Interactive Annotation Overlay Layer */}
          <div
            ref={overlayRef}
            onMouseDown={handleOverlayPointerDown}
            onMouseMove={handleOverlayPointerMove}
            onMouseUp={handleOverlayPointerUp}
            onTouchStart={handleOverlayPointerDown}
            onTouchMove={handleOverlayPointerMove}
            onTouchEnd={handleOverlayPointerUp}
            className="absolute inset-0 z-10"
          >
            {/* SVG Drawings & Highlighters Layer (points mapped with scale) */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ width: `${canvasDimensions.width}px`, height: `${canvasDimensions.height}px` }}
            >
              {annotations.drawings.map((draw) => {
                if (draw.points.length < 2) return null;
                const d = draw.points.reduce(
                  (acc, pt, i) => `${acc} ${i === 0 ? 'M' : 'L'} ${pt.x * scale} ${pt.y * scale}`,
                  ''
                );
                return (
                  <path
                    key={draw.id}
                    d={d}
                    stroke={draw.color}
                    strokeWidth={draw.width * scale}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    opacity={draw.isHighlighter ? 0.4 : 1.0}
                  />
                );
              })}

              {currentPath && currentPath.points.length > 1 && (
                <path
                  d={currentPath.points.reduce(
                    (acc, pt, i) => `${acc} ${i === 0 ? 'M' : 'L'} ${pt.x * scale} ${pt.y * scale}`,
                    ''
                  )}
                  stroke={currentPath.color}
                  strokeWidth={currentPath.width * scale}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  opacity={currentPath.isHighlighter ? 0.4 : 1.0}
                />
              )}
            </svg>

            {/* Redaction preview box */}
            {redactionPreview && (
              <div
                className="absolute bg-black/80 border border-red-500 pointer-events-none"
                style={{
                  left: `${redactionPreview.ptX * scale}px`,
                  top: `${redactionPreview.ptY * scale}px`,
                  width: `${redactionPreview.ptW * scale}px`,
                  height: `${redactionPreview.ptH * scale}px`,
                }}
              />
            )}

            {/* Existing Redactions (stored in PDF points) */}
            {annotations.redactions.map((red) => (
              <div
                key={red.id}
                onMouseDown={(e) => {
                  if (activeTool === 'select') {
                    e.stopPropagation();
                    const { ptX, ptY } = getPointCoordinates(e);
                    setDraggedItem({
                      type: 'redaction',
                      id: red.id,
                      startPtX: ptX,
                      startPtY: ptY,
                      initialItemPtX: red.x,
                      initialItemPtY: red.y,
                    });
                  }
                }}
                className="absolute bg-black group transition-shadow"
                style={{
                  left: `${red.x * scale}px`,
                  top: `${red.y * scale}px`,
                  width: `${red.width * scale}px`,
                  height: `${red.height * scale}px`,
                  cursor: activeTool === 'select' ? 'move' : 'default',
                }}
              >
                {activeTool === 'select' && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteRedaction(red.id);
                    }}
                    className="absolute -top-3 -right-3 w-5 h-5 bg-rose-600 hover:bg-rose-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"
                    title="Eliminar censura"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            ))}

            {/* ---------------------------------------------------- */}
            {/* IN-PLACE NATIVE TEXT EDITORS (100% Exact Alignment)  */}
            {/* ---------------------------------------------------- */}
            {nativeTexts.map((nt) => {
              const origBox = getOriginalNativeTextViewportBox(nt);
              const { screenLeft, screenTop, screenWidth, screenHeight } = getNativeTextViewportBox(nt);
              const isEditing = editingNativeTextId === nt.id;
              const isModified = nt.isModified;
              const isDeleted = nt.isDeleted;
              const showErasePatch = !isOriginalTextRemoved;
              const renderAsReplacement = isModified || Boolean(annotations.textStripped);

              // If deleted, hide completely (and only paint an erase patch if original text wasn't already stripped)
              if (isDeleted) {
                return (
                  <div
                    key={nt.id}
                    className={`absolute rounded flex items-center justify-end px-1 z-10 ${
                      showErasePatch ? 'border border-rose-300/40' : 'opacity-40 hover:opacity-100'
                    }`}
                    style={{
                      left: `${Math.max(0, origBox.screenLeft - 1)}px`,
                      top: `${Math.max(0, origBox.screenTop - 1)}px`,
                      width: `${origBox.screenWidth + 3}px`,
                      height: `${origBox.screenHeight + 2}px`,
                      backgroundColor: showErasePatch ? nt.detectedBgColor || '#ffffff' : 'transparent',
                    }}
                  >
                    <button
                      onClick={() => revertNativeText(nt.id)}
                      className="text-[9px] text-rose-600 hover:underline flex items-center gap-0.5 bg-rose-50 px-1 rounded"
                      title="Restaurar texto borrado"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>Restaurar</span>
                    </button>
                  </div>
                );
              }

              // Active editing state (user clicked to edit this exact text)
              const rightMarginPx = Math.min(20, pageWidth * 0.03) * scale;
              const pageMaxAvailableWidth = Math.max(32, canvasDimensions.width - screenLeft - rightMarginPx);
              const maxAvailableWidth = nt.maxWidthPt
                ? Math.max(32, Math.min(pageMaxAvailableWidth, nt.maxWidthPt * scale))
                : pageMaxAvailableWidth;
              if (isEditing) {
                const hasOpaqueBg = Boolean(
                  nt.maskBackground && nt.bgColor && nt.bgColor !== 'transparent' && nt.bgColor !== 'none'
                );
                const eraseBgColor = hasOpaqueBg
                  ? nt.bgColor!
                  : nt.detectedBgColor || '#ffffff';
                const maskBgColor = hasOpaqueBg ? nt.bgColor! : 'transparent';
                const desiredWidth = Math.max(screenWidth, (nt.currentText.length + 1) * (nt.fontSize || 12) * scale * 0.58);
                const clampedWidth = Math.min(maxAvailableWidth, desiredWidth);
                return (
                  <React.Fragment key={nt.id}>
                    {/* Tight erase patch ONLY if original PDF text operators haven't been stripped yet */}
                    {showErasePatch && (
                      <div
                        aria-hidden="true"
                        className="absolute pointer-events-none z-30"
                        style={{
                          left: `${Math.max(0, origBox.screenLeft - 1)}px`,
                          top: `${Math.max(0, origBox.screenTop - 1)}px`,
                          width: `${origBox.screenWidth + 3}px`,
                          height: `${origBox.screenHeight + 2}px`,
                          backgroundColor: eraseBgColor,
                        }}
                      />
                    )}
                  <div
                    className="absolute z-40 ring-2 ring-emerald-500 rounded p-0 flex flex-col shadow-2xl"
                    style={{
                      left: `${screenLeft}px`,
                      top: `${screenTop}px`,
                      width: `${clampedWidth}px`,
                      maxWidth: `${maxAvailableWidth}px`,
                      backgroundColor: maskBgColor,
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    {/* Floating formatting bar directly on top of the text being edited */}
                    <div
                      className="absolute -top-9 left-0 bg-[#06140c] border border-emerald-500/35 shadow-2xl rounded-md px-1.5 py-1 flex items-center gap-1.5 text-slate-200 z-50 whitespace-nowrap"
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      {/* Font Family selector */}
                      <select
                        value={nt.fontFamily || 'Helvetica'}
                        onChange={(e) => updateNativeTextProps(nt.id, { fontFamily: e.target.value as FontFamilyType })}
                        className="bg-slate-800 border border-slate-600 text-slate-200 text-[10px] rounded px-1.5 py-0.5 outline-none cursor-pointer"
                        title="Tipo de letra"
                      >
                        <option value="Helvetica">Arial / Helvetica</option>
                        <option value="TimesRoman">Times New Roman</option>
                        <option value="Courier">Courier</option>
                      </select>

                      {/* Font size stepper */}
                      <div className="flex items-center gap-0.5 bg-slate-800 border border-slate-700 rounded px-1 py-0.5">
                        <button
                          type="button"
                          onClick={() => updateNativeTextProps(nt.id, { fontSize: Math.max(6, (nt.fontSize || 12) - 1) })}
                          className="hover:text-white text-slate-300"
                          title="Reducir letra"
                        >
                          <Minus className="w-2.5 h-2.5" />
                        </button>
                        <span className="text-[10px] font-mono px-1">{Math.round(nt.fontSize || 12)}pt</span>
                        <button
                          type="button"
                          onClick={() => updateNativeTextProps(nt.id, { fontSize: Math.min(96, (nt.fontSize || 12) + 1) })}
                          className="hover:text-white text-slate-300"
                          title="Aumentar letra"
                        >
                          <Plus className="w-2.5 h-2.5" />
                        </button>
                      </div>

                      {/* Formatting: Bold, Italic, Underline */}
                      <button
                        type="button"
                        onClick={() => updateNativeTextProps(nt.id, { isBold: !nt.isBold })}
                        className={`p-1 rounded text-[10px] transition-colors ${
                          nt.isBold ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white bg-slate-800'
                        }`}
                        title="Negrita"
                      >
                        <Bold className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateNativeTextProps(nt.id, { isItalic: !nt.isItalic })}
                        className={`p-1 rounded text-[10px] transition-colors ${
                          nt.isItalic ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white bg-slate-800'
                        }`}
                        title="Cursiva"
                      >
                        <Italic className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateNativeTextProps(nt.id, { isUnderline: !nt.isUnderline })}
                        className={`p-1 rounded text-[10px] transition-colors ${
                          nt.isUnderline ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white bg-slate-800'
                        }`}
                        title="Subrayado"
                      >
                        <Underline className="w-2.5 h-2.5" />
                      </button>

                      {/* Text color selector - full swatches + custom picker */}
                      <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5">
                        <span className="text-[10px] text-slate-400 font-medium">Color:</span>
                        {[
                          { name: 'Negro', value: '#000000' },
                          { name: 'Gris', value: '#475569' },
                          { name: 'Azul', value: '#2563eb' },
                          { name: 'Azul Marino', value: '#1e3a8a' },
                          { name: 'Rojo', value: '#dc2626' },
                          { name: 'Verde', value: '#16a34a' },
                        ].map((c) => (
                          <button
                            key={c.value}
                            type="button"
                            onClick={() => {
                              updateNativeTextProps(nt.id, { color: c.value });
                              onColorChange?.(c.value);
                            }}
                            title={`Color ${c.name}`}
                            className={`w-3.5 h-3.5 rounded-full border transition-all ${
                              (nt.color || '#000000').toLowerCase() === c.value.toLowerCase()
                                ? 'scale-125 border-white ring-2 ring-indigo-400'
                                : 'border-slate-600 hover:scale-110'
                            }`}
                            style={{ backgroundColor: c.value }}
                          />
                        ))}
                        <input
                          type="color"
                          value={nt.color && nt.color.startsWith('#') && nt.color.length === 7 ? nt.color : '#000000'}
                          onChange={(e) => {
                            updateNativeTextProps(nt.id, { color: e.target.value });
                            onColorChange?.(e.target.value);
                          }}
                          className="w-4 h-4 rounded-full cursor-pointer bg-transparent border-0 ml-0.5"
                          title="Elegir otro color personalizado..."
                        />
                      </div>

                      {/* Background / Covering color selector (transparent by default) */}
                      <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-1 py-0.5" title="Fondo transparente por defecto. Elige un color solo si deseas tapar el fondo original.">
                        <span className="text-[10px] text-slate-400">Fondo:</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateNativeTextProps(nt.id, {
                              bgColor: hasOpaqueBg ? 'transparent' : '#ffffff',
                              maskBackground: !hasOpaqueBg,
                            })
                          }
                          className={`px-1 py-0.2 rounded text-[9px] font-medium transition-colors ${
                            !hasOpaqueBg
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-700 text-slate-300 hover:text-white'
                          }`}
                          title={hasOpaqueBg ? 'Cambiar a fondo transparente' : 'Fondo transparente activo (clic para poner fondo blanco)'}
                        >
                          Transp.
                        </button>
                        <input
                          type="color"
                          value={hasOpaqueBg && maskBgColor.startsWith('#') && maskBgColor.length === 7 ? maskBgColor : '#ffffff'}
                          onChange={(e) => updateNativeTextProps(nt.id, { bgColor: e.target.value, maskBackground: true })}
                          className="w-4 h-4 rounded-xs cursor-pointer bg-transparent border-0"
                          title="Elegir un color sólido opcional para el fondo"
                        />
                      </div>

                      {/* Confirm and Delete buttons */}
                      <button
                        type="button"
                        onClick={() => setEditingNativeTextId(null)}
                        className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-500 shrink-0 ml-0.5"
                        title="Confirmar cambio (Enter)"
                      >
                        <Check className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          deleteNativeText(nt.id);
                          setEditingNativeTextId(null);
                        }}
                        className="p-1 rounded bg-rose-600 text-white hover:bg-rose-500 shrink-0"
                        title="Borrar texto del documento"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>

                    {/* The text input itself - covers the original text cleanly with matching background */}
                    <div className="flex items-center px-1">
                      <input
                        type="text"
                        autoFocus
                        value={nt.currentText}
                        onChange={(e) => updateNativeText(nt.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') setEditingNativeTextId(null);
                          if (e.key === 'Escape') {
                            revertNativeText(nt.id);
                            setEditingNativeTextId(null);
                          }
                        }}
                        className="w-full bg-transparent border-none outline-none px-0.5 py-0 leading-none m-0"
                        style={{
                          fontSize: `${((nt.fontSize || 12) * scale).toFixed(2)}px`,
                          fontFamily: getFontCssFamily(nt.fontFamily),
                          fontWeight: nt.isBold ? 'bold' : 'normal',
                          fontStyle: nt.isItalic ? 'italic' : 'normal',
                          textDecoration: nt.isUnderline ? 'underline' : 'none',
                          color: nt.color || '#000000',
                        }}
                      />
                    </div>
                  </div>
                  </React.Fragment>
                );
              }

              // Modified text run OR any line on a text-stripped page: render clean transparent reflowed text
              if (renderAsReplacement) {
                const hasOpaqueBg = Boolean(
                  nt.maskBackground && nt.bgColor && nt.bgColor !== 'transparent' && nt.bgColor !== 'none'
                );
                const eraseBgColor = hasOpaqueBg
                  ? nt.bgColor!
                  : nt.detectedBgColor || '#ffffff';
                const maskBgColor = hasOpaqueBg ? nt.bgColor! : 'transparent';
                const desiredWidth = Math.max(screenWidth, nt.currentText.length * (nt.fontSize || 12) * scale * 0.58);
                const fitsSingleLine = desiredWidth <= maxAvailableWidth;
                return (
                  <React.Fragment key={nt.id}>
                    {/* Exact-footprint erase patch ONLY when original PDF text stream wasn't stripped */}
                    {showErasePatch && (
                      <div
                        aria-hidden="true"
                        className="absolute pointer-events-none z-10"
                        style={{
                          left: `${Math.max(0, origBox.screenLeft - 1)}px`,
                          top: `${Math.max(0, origBox.screenTop - 1)}px`,
                          width: `${origBox.screenWidth + 3}px`,
                          height: `${origBox.screenHeight + 2}px`,
                          backgroundColor: eraseBgColor,
                        }}
                      />
                    )}
                  <div
                    onClick={() => {
                      setEditingNativeTextId(nt.id);
                      if (nt.color) onColorChange?.(nt.color);
                    }}
                    className="absolute z-20 hover:ring-1 hover:ring-emerald-500 cursor-pointer rounded flex items-start justify-between group transition-shadow"
                    style={{
                      left: `${screenLeft}px`,
                      top: `${screenTop}px`,
                      width: fitsSingleLine ? 'auto' : `${maxAvailableWidth}px`,
                      minWidth: `${Math.min(screenWidth, maxAvailableWidth)}px`,
                      maxWidth: `${maxAvailableWidth}px`,
                      minHeight: `${screenHeight}px`,
                      backgroundColor: maskBgColor,
                    }}
                    title="Haz clic para editar este texto"
                  >
                    <span
                      className="leading-[1.15] whitespace-pre-wrap break-words min-w-0 flex-1"
                      style={{
                        fontSize: `${((nt.fontSize || 12) * scale).toFixed(2)}px`,
                        fontFamily: getFontCssFamily(nt.fontFamily),
                        fontWeight: nt.isBold ? 'bold' : 'normal',
                        fontStyle: nt.isItalic ? 'italic' : 'normal',
                        textDecoration: nt.isUnderline ? 'underline' : 'none',
                        color: nt.color || '#000000',
                      }}
                    >
                      {nt.currentText}
                    </span>
                    {isModified && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 ml-1 mt-1 opacity-0 group-hover:opacity-100 transition-opacity" title="Modificado" />
                    )}
                  </div>
                  </React.Fragment>
                );
              }

              // Normal text run in 'edit_native_text' mode: show hover box
              if (activeTool === 'edit_native_text') {
                return (
                  <div
                    key={nt.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingNativeTextId(nt.id);
                      if (nt.color) onColorChange?.(nt.color);
                    }}
                    className="absolute z-20 cursor-text rounded border border-transparent hover:border-emerald-500 hover:bg-emerald-500/10 transition-colors"
                    style={{
                      left: `${origBox.screenLeft}px`,
                      top: `${origBox.screenTop}px`,
                      width: `${origBox.screenWidth}px`,
                      height: `${origBox.screenHeight}px`,
                    }}
                    title={`Editar: "${nt.currentText}"`}
                  />
                );
              }

              return null;
            })}

            {/* Images Overlays (stored in PDF points) */}
            {annotations.images.map((img) => (
              <div
                key={img.id}
                onMouseDown={(e) => {
                  if (activeTool === 'select') {
                    e.stopPropagation();
                    const { ptX, ptY } = getPointCoordinates(e);
                    setDraggedItem({
                      type: 'image',
                      id: img.id,
                      startPtX: ptX,
                      startPtY: ptY,
                      initialItemPtX: img.x,
                      initialItemPtY: img.y,
                    });
                  }
                }}
                className="absolute group border border-dashed border-transparent hover:border-indigo-400 rounded transition-all"
                style={{
                  left: `${img.x * scale}px`,
                  top: `${img.y * scale}px`,
                  width: `${img.width * scale}px`,
                  height: `${img.height * scale}px`,
                  cursor: activeTool === 'select' ? 'move' : 'default',
                }}
              >
                <img
                  src={img.dataUrl}
                  alt="Overlay"
                  className="w-full h-full object-contain pointer-events-none"
                />
                {activeTool === 'select' && (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteImage(img.id);
                      }}
                      className="absolute -top-2.5 -right-2.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 shadow"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                    <div
                      onMouseDown={(e) => handleResizeElement(e, img.id, 'image')}
                      className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-indigo-600 rounded-xs cursor-nwse-resize opacity-0 group-hover:opacity-100"
                    />
                  </>
                )}
              </div>
            ))}

            {/* Signatures (stored in PDF points) */}
            {annotations.signatures.map((sig) => (
              <div
                key={sig.id}
                onMouseDown={(e) => {
                  if (activeTool === 'select') {
                    e.stopPropagation();
                    const { ptX, ptY } = getPointCoordinates(e);
                    setDraggedItem({
                      type: 'signature',
                      id: sig.id,
                      startPtX: ptX,
                      startPtY: ptY,
                      initialItemPtX: sig.x,
                      initialItemPtY: sig.y,
                    });
                  }
                }}
                className="absolute group border border-dashed border-transparent hover:border-indigo-400 rounded transition-all"
                style={{
                  left: `${sig.x * scale}px`,
                  top: `${sig.y * scale}px`,
                  width: `${sig.width * scale}px`,
                  height: `${sig.height * scale}px`,
                  cursor: activeTool === 'select' ? 'move' : 'default',
                }}
              >
                <img
                  src={sig.dataUrl}
                  alt="Firma"
                  className="w-full h-full object-contain pointer-events-none"
                />
                {activeTool === 'select' && (
                  <>
                    <div className="absolute top-0 left-0 bg-indigo-600 text-[9px] text-white px-1 rounded-br opacity-0 group-hover:opacity-100 flex items-center gap-0.5">
                      <Move className="w-2.5 h-2.5" />
                      <span>Firma</span>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSignature(sig.id);
                      }}
                      className="absolute -top-2.5 -right-2.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 shadow"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                    <div
                      onMouseDown={(e) => handleResizeElement(e, sig.id, 'signature')}
                      className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-indigo-600 rounded-xs cursor-nwse-resize opacity-0 group-hover:opacity-100"
                      title="Redimensionar firma"
                    />
                  </>
                )}
              </div>
            ))}

            {/* Stamps (stored in PDF points) */}
            {annotations.stamps.map((st) => (
              <div
                key={st.id}
                onMouseDown={(e) => {
                  if (activeTool === 'select') {
                    e.stopPropagation();
                    const { ptX, ptY } = getPointCoordinates(e);
                    setDraggedItem({
                      type: 'stamp',
                      id: st.id,
                      startPtX: ptX,
                      startPtY: ptY,
                      initialItemPtX: st.x,
                      initialItemPtY: st.y,
                    });
                  }
                }}
                className="absolute group bg-white/95 p-2 rounded border-2 shadow-sm select-none"
                style={{
                  left: `${st.x * scale}px`,
                  top: `${st.y * scale}px`,
                  width: `${st.width * scale}px`,
                  height: `${st.height * scale}px`,
                  borderColor: st.color,
                  cursor: activeTool === 'select' ? 'move' : 'default',
                }}
              >
                <div
                  className="font-bold text-center tracking-wider text-xs uppercase"
                  style={{ color: st.color }}
                >
                  {st.text}
                </div>
                {st.date && (
                  <div
                    className="text-[9px] font-mono text-center mt-1"
                    style={{ color: st.color }}
                  >
                    VERIFICADO: {st.date}
                  </div>
                )}

                {activeTool === 'select' && (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteStamp(st.id);
                      }}
                      className="absolute -top-2.5 -right-2.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 shadow"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                    <div
                      onMouseDown={(e) => handleResizeElement(e, st.id, 'stamp')}
                      className="absolute -bottom-1 -right-1 w-3 h-3 bg-indigo-600 rounded-xs cursor-nwse-resize opacity-0 group-hover:opacity-100"
                    />
                  </>
                )}
              </div>
            ))}

            {/* Custom Added Text Annotations (stored in PDF points) */}
            {annotations.texts.map((txt) => {
              const isSelected = selectedTextId === txt.id;
              const isBgTrans = !txt.bgColor || txt.bgColor === 'transparent';
              const txtRightMarginPx = Math.min(20, pageWidth * 0.03) * scale;
              const txtMaxWidthPx = Math.max(40, canvasDimensions.width - txt.x * scale - txtRightMarginPx);
              return (
                <div
                  key={txt.id}
                  onClick={() => setSelectedTextId(txt.id)}
                  onMouseDown={(e) => {
                    if (activeTool === 'select') {
                      e.stopPropagation();
                      const { ptX, ptY } = getPointCoordinates(e);
                      setDraggedItem({
                        type: 'text',
                        id: txt.id,
                        startPtX: ptX,
                        startPtY: ptY,
                        initialItemPtX: txt.x,
                        initialItemPtY: txt.y,
                      });
                    }
                  }}
                  className={`absolute group flex flex-col ${
                    isSelected ? 'ring-1 ring-indigo-500 rounded z-30' : 'z-20'
                  }`}
                  style={{
                    left: `${txt.x * scale}px`,
                    top: `${txt.y * scale}px`,
                    maxWidth: `${txtMaxWidthPx}px`,
                    cursor: activeTool === 'select' ? 'move' : 'text',
                  }}
                >
                  {/* Floating formatting bar directly above the added text */}
                  {isSelected && (
                    <div
                      className="absolute -top-9 left-0 bg-[#06140c] border border-emerald-500/35 shadow-2xl rounded-md px-1.5 py-1 flex items-center gap-1 text-slate-200 z-50 whitespace-nowrap"
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      {/* Font Family selector */}
                      <select
                        value={txt.fontFamily || 'Helvetica'}
                        onChange={(e) => updateTextAnnotation(txt.id, { fontFamily: e.target.value as FontFamilyType })}
                        className="bg-slate-800 border border-slate-600 text-slate-200 text-[10px] rounded px-1.5 py-0.5 outline-none cursor-pointer"
                        title="Tipo de letra"
                      >
                        <option value="Helvetica">Arial / Helvetica</option>
                        <option value="TimesRoman">Times New Roman</option>
                        <option value="Courier">Courier</option>
                      </select>

                      {/* Font size stepper */}
                      <div className="flex items-center gap-0.5 bg-slate-800 border border-slate-700 rounded px-1 py-0.5">
                        <button
                          type="button"
                          onClick={() => updateTextAnnotation(txt.id, { fontSize: Math.max(6, txt.fontSize - 1) })}
                          className="hover:text-white text-slate-300"
                          title="Reducir letra"
                        >
                          <Minus className="w-2.5 h-2.5" />
                        </button>
                        <span className="text-[10px] font-mono px-1">{txt.fontSize}pt</span>
                        <button
                          type="button"
                          onClick={() => updateTextAnnotation(txt.id, { fontSize: Math.min(96, txt.fontSize + 1) })}
                          className="hover:text-white text-slate-300"
                          title="Aumentar letra"
                        >
                          <Plus className="w-2.5 h-2.5" />
                        </button>
                      </div>

                      {/* Formatting: Bold, Italic, Underline */}
                      <button
                        type="button"
                        onClick={() => updateTextAnnotation(txt.id, { isBold: !txt.isBold })}
                        className={`p-1 rounded text-[10px] transition-colors ${
                          txt.isBold ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:text-white bg-slate-800'
                        }`}
                        title="Negrita"
                      >
                        <Bold className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTextAnnotation(txt.id, { isItalic: !txt.isItalic })}
                        className={`p-1 rounded text-[10px] transition-colors ${
                          txt.isItalic ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white bg-slate-800'
                        }`}
                        title="Cursiva"
                      >
                        <Italic className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTextAnnotation(txt.id, { isUnderline: !txt.isUnderline })}
                        className={`p-1 rounded text-[10px] transition-colors ${
                          txt.isUnderline ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white bg-slate-800'
                        }`}
                        title="Subrayado"
                      >
                        <Underline className="w-2.5 h-2.5" />
                      </button>

                      {/* Background: Transparent (default) vs Blanco */}
                      <button
                        type="button"
                        onClick={() => updateTextAnnotation(txt.id, { bgColor: isBgTrans ? '#ffffff' : 'transparent' })}
                        className={`px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 border transition-colors ${
                          isBgTrans
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-600 font-semibold'
                            : 'bg-white text-slate-900 border-slate-300 font-semibold'
                        }`}
                        title={
                          isBgTrans
                            ? 'Fondo TRANSPARENTE: Conserva intactas las líneas y estructura del PDF'
                            : 'Fondo BLANCO: Tapa el fondo con recuadro blanco'
                        }
                      >
                        <span>{isBgTrans ? 'Transparente' : 'Fondo Blanco'}</span>
                      </button>

                      {/* Text color input */}
                      <input
                        type="color"
                        value={txt.fontColor || '#000000'}
                        onChange={(e) => updateTextAnnotation(txt.id, { fontColor: e.target.value })}
                        className="w-4 h-4 rounded-full cursor-pointer bg-transparent border-0"
                        title="Color del texto"
                      />

                      {/* Close toolbar */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTextId(null);
                        }}
                        className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white shrink-0 ml-0.5"
                        title="Cerrar barra"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-start max-w-full">
                    <div
                      className="grid max-w-full"
                      style={{
                        maxWidth: `${txtMaxWidthPx}px`,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className="col-start-1 row-start-1 invisible whitespace-pre-wrap break-words border border-transparent px-1 leading-[1.2]"
                        style={{
                          fontSize: `${txt.fontSize * scale}px`,
                          fontFamily: getFontCssFamily(txt.fontFamily),
                          fontWeight: txt.isBold ? 'bold' : 'normal',
                          fontStyle: txt.isItalic ? 'italic' : 'normal',
                          minWidth: '60px',
                          maxWidth: `${txtMaxWidthPx}px`,
                        }}
                      >
                        {(txt.text || ' ') + '\u200b'}
                      </span>
                      <textarea
                        rows={1}
                        value={txt.text}
                        onFocus={() => setSelectedTextId(txt.id)}
                        onChange={(e) => {
                          const newTextVal = e.target.value;
                          updateTextAnnotation(txt.id, { text: newTextVal });
                        }}
                        className="col-start-1 row-start-1 w-full h-full resize-none overflow-hidden border border-transparent hover:border-slate-500/50 rounded px-1 outline-none transition-colors leading-[1.2] whitespace-pre-wrap break-words"
                        style={{
                          backgroundColor: isBgTrans ? 'transparent' : (txt.bgColor || '#ffffff'),
                          color: txt.fontColor,
                          fontSize: `${txt.fontSize * scale}px`,
                          fontFamily: getFontCssFamily(txt.fontFamily),
                          fontWeight: txt.isBold ? 'bold' : 'normal',
                          fontStyle: txt.isItalic ? 'italic' : 'normal',
                          textDecoration: txt.isUnderline ? 'underline' : 'none',
                        }}
                      />
                    </div>
                    {activeTool === 'select' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteText(txt.id);
                          if (selectedTextId === txt.id) setSelectedTextId(null);
                        }}
                        className="ml-1 w-4 h-4 rounded bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                        title="Eliminar texto"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Interactive Form Fields (AcroForm, visually detected, or manual) */}
            {(annotations.formFields || []).map((ff) => {
              const showBox = activeTool === 'form_fill';
              const fSizePx = Math.max(8, (ff.fontSize || Math.min(11, Math.max(8, ff.height * 0.6))) * scale);
              return (
                <div
                  key={ff.id}
                  onMouseDown={(e) => e.stopPropagation()}
                  className={`absolute group flex items-center z-25 ${
                    showBox
                      ? 'ring-1 ring-cyan-500/70 bg-cyan-400/10 hover:bg-cyan-400/15 rounded-xs'
                      : ''
                  }`}
                  style={{
                    left: `${ff.x * scale}px`,
                    top: `${ff.y * scale}px`,
                    width: `${ff.width * scale}px`,
                    height: `${ff.height * scale}px`,
                  }}
                  title={ff.label || 'Campo de formulario'}
                >
                  {ff.type === 'checkbox' ? (
                    <input
                      type="checkbox"
                      checked={!!ff.checked}
                      onChange={(e) => updateFormField(ff.id, { checked: e.target.checked })}
                      className="w-full h-full cursor-pointer accent-slate-900"
                    />
                  ) : ff.type === 'select' && ff.options && ff.options.length > 0 ? (
                    <select
                      value={ff.value}
                      onChange={(e) => updateFormField(ff.id, { value: e.target.value })}
                      className="w-full h-full bg-transparent outline-none px-1 cursor-pointer"
                      style={{
                        fontSize: `${fSizePx}px`,
                        color: ff.textColor || '#0f172a',
                      }}
                    >
                      <option value="">Seleccionar...</option>
                      {ff.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={ff.value}
                      placeholder={showBox ? ff.placeholder || 'Escribir...' : ''}
                      onChange={(e) => updateFormField(ff.id, { value: e.target.value })}
                      className="w-full h-full bg-transparent outline-none px-1 leading-none placeholder:text-cyan-700/60"
                      style={{
                        fontSize: `${fSizePx}px`,
                        color: ff.textColor || '#0f172a',
                        fontFamily: 'Arial, Helvetica, sans-serif',
                      }}
                    />
                  )}
                  {showBox && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteFormField(ff.id);
                      }}
                      className="absolute -top-2.5 -right-2.5 w-4 h-4 bg-rose-600 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 shadow transition-opacity"
                      title="Eliminar campo"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Live Page Number Preview */}
            {pageNumbers &&
              pageNumbers.enabled &&
              !(pageNumbers.skipFirstPage && pageIndex0 === 0) && (() => {
                const label = formatPageNumberText(pageIndex0, totalPageCount, pageNumbers);
                const mPx = Math.max(8, pageNumbers.margin ?? 24) * scale;
                const posStyle: React.CSSProperties = {
                  fontSize: `${Math.max(6, pageNumbers.fontSize || 10) * scale}px`,
                  color: pageNumbers.color || '#334155',
                  lineHeight: 1,
                };
                if (pageNumbers.position.startsWith('top')) {
                  posStyle.top = `${mPx}px`;
                } else {
                  posStyle.bottom = `${mPx}px`;
                }
                if (pageNumbers.position.endsWith('left')) {
                  posStyle.left = `${mPx}px`;
                } else if (pageNumbers.position.endsWith('right')) {
                  posStyle.right = `${mPx}px`;
                } else {
                  posStyle.left = '50%';
                  posStyle.transform = 'translateX(-50%)';
                }
                return (
                  <div
                    className="absolute pointer-events-none whitespace-nowrap font-sans z-15 select-none"
                    style={posStyle}
                  >
                    {label}
                  </div>
                );
              })()}
          </div>
        </div>
      </div>
    </div>
  );
};
