/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useCallback, useRef, useEffect } from 'react';
import confetti from 'canvas-confetti';
import {
  FileText,
  AlertCircle,
  Upload,
  Stamp,
  FileCheck,
  CheckCircle2,
  FolderOpen,
  ArrowRight,
  ShieldCheck,
  FileSignature,
  Edit3,
} from 'lucide-react';
import type {
  AppView,
  ToolMode,
  ToolsTab,
  LoadedPdfDocument,
  PageAnnotations,
  DocumentPage,
  FontFamilyType,
  PageNumberConfig,
  FormFieldAnnotation,
} from './types/pdf';
import {
  loadPdfDocument,
  generatePageThumbnail,
  exportEditedPdf,
  extractPageNativeTexts,
  extractPageFormFields,
  reflowPageNativeTexts,
} from './utils/pdfEngine';
import {
  createSampleContractPdf,
  createSampleInvoicePdf,
} from './utils/samplePdfs';
import { Navbar } from './components/Navbar';
import { Toolbar } from './components/Toolbar';
import { ThumbnailsSidebar } from './components/ThumbnailsSidebar';
import { PdfCanvasViewer } from './components/PdfCanvasViewer';
import { SignatureModal } from './components/SignatureModal';
import { MergePdfsView } from './components/MergePdfsView';
import { ToolsHubView } from './components/ToolsHubView';
import { PageNumbersModal } from './components/PageNumbersModal';
import { GlobalFontSizeModal } from './components/GlobalFontSizeModal';
import { useAuth } from './components/AuthGate';
import { AccessControlModal } from './components/AccessControlModal';

const DEFAULT_PAGE_NUMBERS: PageNumberConfig = {
  enabled: false,
  position: 'bottom-center',
  format: 'x_of_y',
  startNumber: 1,
  skipFirstPage: false,
  fontSize: 10,
  color: '#334155',
  margin: 24,
};

interface EditorSnapshot {
  allAnnotations: Record<number, PageAnnotations>;
  pages: DocumentPage[];
  pageNumbers: PageNumberConfig;
}

const MAX_HISTORY_STEPS = 40;
const HISTORY_COALESCE_MS = 450;

function clonePageAnnotations(ann: PageAnnotations): PageAnnotations {
  return {
    texts: ann.texts.map((t) => ({ ...t })),
    drawings: ann.drawings.map((d) => ({
      ...d,
      points: d.points.map((p) => ({ ...p })),
    })),
    signatures: ann.signatures.map((s) => ({ ...s })),
    stamps: ann.stamps.map((s) => ({ ...s })),
    redactions: ann.redactions.map((r) => ({ ...r })),
    images: ann.images.map((img) => ({ ...img })),
    nativeTexts: ann.nativeTexts ? ann.nativeTexts.map((nt) => ({ ...nt })) : [],
    formFields: ann.formFields ? ann.formFields.map((ff) => ({ ...ff })) : undefined,
  };
}

function cloneSnapshot(snapshot: EditorSnapshot): EditorSnapshot {
  const clonedAnn: Record<number, PageAnnotations> = {};
  for (const key of Object.keys(snapshot.allAnnotations)) {
    const pNum = Number(key);
    if (snapshot.allAnnotations[pNum]) {
      clonedAnn[pNum] = clonePageAnnotations(snapshot.allAnnotations[pNum]);
    }
  }
  return {
    allAnnotations: clonedAnn,
    pages: snapshot.pages.map((p) => ({ ...p })),
    pageNumbers: { ...snapshot.pageNumbers },
  };
}

export default function App() {
  const { user, isAdmin, signOutUser } = useAuth();
  const [isAccessModalOpen, setIsAccessModalOpen] = useState(false);
  const [currentView, setCurrentView] = useState<AppView>('editor');
  const [documentId, setDocumentId] = useState<string>('');
  const [documentName, setDocumentName] = useState<string>('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pages, setPages] = useState<DocumentPage[]>([]);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);

  // Annotations per original page number
  const [allAnnotations, setAllAnnotations] = useState<Record<number, PageAnnotations>>({});
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  // Tool states - default to direct in-place PDF text editing
  const [activeTool, setActiveTool] = useState<ToolMode>('edit_native_text');
  const [selectedColor, setSelectedColor] = useState<string>('#000000');
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [fontSize, setFontSize] = useState<number>(14);
  const [fontFamily, setFontFamily] = useState<FontFamilyType>('Helvetica');
  const [isBold, setIsBold] = useState<boolean>(false);
  const [isItalic, setIsItalic] = useState<boolean>(false);
  const [isUnderline, setIsUnderline] = useState<boolean>(false);
  const [textBgColor, setTextBgColor] = useState<string>('transparent');

  // Modals & Panels
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);
  const [signatureModalInitialTab, setSignatureModalInitialTab] = useState<'signature' | 'stamp' | 'image_stamp'>('signature');
  const [isThumbnailsCollapsed, setIsThumbnailsCollapsed] = useState(false);
  const [activeToolsTab, setActiveToolsTab] = useState<ToolsTab>('split');
  const [pageNumbers, setPageNumbers] = useState<PageNumberConfig>(DEFAULT_PAGE_NUMBERS);
  const [isPageNumbersModalOpen, setIsPageNumbersModalOpen] = useState(false);
  const [isGlobalFontModalOpen, setIsGlobalFontModalOpen] = useState(false);

  // Drag over state for whole page
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Processing state & notifications
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Main file input ref for welcome screen
  const welcomeFileInputRef = useRef<HTMLInputElement>(null);

  // Global Undo / Redo history (allAnnotations, pages, pageNumbers)
  const latestStateRef = useRef<EditorSnapshot>({
    allAnnotations,
    pages,
    pageNumbers,
  });
  latestStateRef.current = { allAnnotations, pages, pageNumbers };

  const historyPastRef = useRef<EditorSnapshot[]>([]);
  const historyFutureRef = useRef<EditorSnapshot[]>([]);
  const lastHistoryPushRef = useRef<number>(0);
  const [historyMeta, setHistoryMeta] = useState<{ undoCount: number; redoCount: number }>({
    undoCount: 0,
    redoCount: 0,
  });

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      undoCount: historyPastRef.current.length,
      redoCount: historyFutureRef.current.length,
    });
  }, []);

  const resetHistory = useCallback(() => {
    historyPastRef.current = [];
    historyFutureRef.current = [];
    lastHistoryPushRef.current = 0;
    setHistoryMeta({ undoCount: 0, redoCount: 0 });
  }, []);

  const pushHistory = useCallback(
    (force = false) => {
      const now = Date.now();
      if (
        !force &&
        historyPastRef.current.length > 0 &&
        now - lastHistoryPushRef.current < HISTORY_COALESCE_MS
      ) {
        lastHistoryPushRef.current = now;
        if (historyFutureRef.current.length > 0) {
          historyFutureRef.current = [];
          syncHistoryMeta();
        }
        return;
      }

      historyPastRef.current = [
        ...historyPastRef.current.slice(-(MAX_HISTORY_STEPS - 1)),
        cloneSnapshot(latestStateRef.current),
      ];
      historyFutureRef.current = [];
      lastHistoryPushRef.current = force ? 0 : now;
      syncHistoryMeta();
    },
    [syncHistoryMeta]
  );

  // Helper to get or init page annotations
  const getPageAnnotations = useCallback(
    (pageNumber: number): PageAnnotations => {
      return (
        allAnnotations[pageNumber] || {
          texts: [],
          drawings: [],
          signatures: [],
          stamps: [],
          redactions: [],
          images: [],
          nativeTexts: [],
        }
      );
    },
    [allAnnotations]
  );

  // Generate thumbnail for a specific page
  const updateThumbnailForPage = useCallback(
    async (bytes: Uint8Array, pageNumber: number, rotation: number) => {
      try {
        const thumb = await generatePageThumbnail(bytes, pageNumber, rotation);
        if (thumb) {
          setThumbnails((prev) => ({ ...prev, [pageNumber]: thumb }));
        }
      } catch (e) {
        console.warn('Thumbnail generation error:', e);
      }
    },
    []
  );

  // Load a PDF buffer into application state - FULL RESET to ensure user's uploaded file is loaded
  const loadPdfData = useCallback(
    async (bytes: Uint8Array, name: string) => {
      setIsProcessing(true);
      setErrorNotice(null);
      setSuccessNotice(null);
      const newDocId = `doc-${Date.now()}-${name.replace(/[^a-zA-Z0-9]/g, '_')}`;

      try {
        const loaded: LoadedPdfDocument = await loadPdfDocument(bytes, name);

        // 1. Completely reset old document annotations, thumbnails and undo/redo history!
        resetHistory();
        setAllAnnotations({});
        setThumbnails({});
        setPageNumbers(DEFAULT_PAGE_NUMBERS);
        setDocumentId(newDocId);
        setPdfBytes(bytes);
        setDocumentName(name);
        setPages(loaded.pages);
        setActivePageIndex(0);

        // 2. Pre-extract native texts for page 1 of THIS newly uploaded document
        const p1NativeTexts = await extractPageNativeTexts(bytes, 1);
        setAllAnnotations({
          1: {
            texts: [],
            drawings: [],
            signatures: [],
            stamps: [],
            redactions: [],
            images: [],
            nativeTexts: p1NativeTexts,
          },
        });

        // 3. Generate thumbnails for all pages of THIS document
        const newThumbs: Record<number, string> = {};
        for (const page of loaded.pages) {
          try {
            const thumb = await generatePageThumbnail(bytes, page.pageNumber, page.rotation);
            if (thumb) newThumbs[page.pageNumber] = thumb;
          } catch (e) {
            console.warn(e);
          }
        }
        setThumbnails(newThumbs);
        setCurrentView('editor');
        setSuccessNotice(`Archivo "${name}" cargado con éxito (${loaded.pages.length} ${loaded.pages.length === 1 ? 'página' : 'páginas'}). Puedes hacer clic en cualquier texto para editarlo.`);
        setTimeout(() => setSuccessNotice(null), 5000);
      } catch (err: any) {
        console.error('Error loading PDF document:', err);
        setErrorNotice(err.message || 'No se pudo cargar el archivo PDF. Asegúrate de que sea un archivo PDF válido.');
      } finally {
        setIsProcessing(false);
      }
    },
    []
  );

  // Close active document to return to welcome screen
  const handleCloseDocument = () => {
    resetHistory();
    setPdfBytes(null);
    setDocumentName('');
    setPages([]);
    setAllAnnotations({});
    setThumbnails({});
    setDocumentId('');
    setPageNumbers(DEFAULT_PAGE_NUMBERS);
    setErrorNotice(null);
    setSuccessNotice(null);
  };

  // Load sample PDFs when explicitly requested
  const handleLoadSample = async (type: 'contract' | 'invoice') => {
    setIsProcessing(true);
    try {
      if (type === 'contract') {
        const bytes = await createSampleContractPdf();
        await loadPdfData(bytes, 'Contrato_Servicios_Profesionales.pdf');
      } else {
        const bytes = await createSampleInvoicePdf();
        await loadPdfData(bytes, 'Factura_Comercial_2026.pdf');
      }
    } catch (e: any) {
      setErrorNotice(e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  // Upload user PDF: directly loads the user's PDF buffer!
  const handleUploadPdf = async (file: File) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorNotice('Por favor selecciona un archivo en formato PDF.');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      await loadPdfData(bytes, file.name);
    } catch (e: any) {
      setErrorNotice(e.message || 'Error abriendo el archivo PDF');
    }
  };

  // Page manipulations
  const handleRotatePage = (index: number) => {
    if (!pdfBytes || !pages[index]) return;
    pushHistory(true);
    setPages((prev) => {
      const updated = [...prev];
      const page = updated[index];
      const newRot = (page.rotation + 90) % 360;
      updated[index] = { ...page, rotation: newRot };
      updateThumbnailForPage(pdfBytes, page.pageNumber, newRot);
      return updated;
    });
  };

  const handleDuplicatePage = (index: number) => {
    if (!pages[index]) return;
    pushHistory(true);
    setPages((prev) => {
      const updated = [...prev];
      const toDuplicate = updated[index];
      const newPage: DocumentPage = {
        ...toDuplicate,
        displayIndex: index + 1,
      };
      updated.splice(index + 1, 0, newPage);
      return updated;
    });
  };

  const handleDeletePage = (index: number) => {
    if (pages.length <= 1 || !pages[index]) return;
    pushHistory(true);
    setPages((prev) => prev.filter((_, i) => i !== index));
    if (activePageIndex >= pages.length - 1) {
      setActivePageIndex(Math.max(0, pages.length - 2));
    }
  };

  const handleMovePage = (fromIndex: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1;
    if (targetIndex < 0 || targetIndex >= pages.length) return;
    pushHistory(true);

    setPages((prev) => {
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(targetIndex, 0, moved);
      return updated;
    });
    setActivePageIndex(targetIndex);
  };

  // Annotations update for active page
  const handleUpdateActivePageAnnotations = (
    newAnnotations: PageAnnotations,
    options?: { recordHistory?: boolean; forceHistory?: boolean }
  ) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    if (options?.recordHistory !== false) {
      pushHistory(Boolean(options?.forceHistory));
    }
    setAllAnnotations((prev) => {
      const next = {
        ...prev,
        [currentPage.pageNumber]: newAnnotations,
      };
      latestStateRef.current = {
        ...latestStateRef.current,
        allAnnotations: next,
      };
      return next;
    });
  };

  // Add signature (stored in PDF points, preserving exact natural aspect ratio)
  const handleSaveSignature = (
    dataUrl: string,
    label?: string,
    naturalWidth?: number,
    naturalHeight?: number
  ) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const currentAnn = getPageAnnotations(currentPage.pageNumber);

    let width = 150;
    let height = 60;
    if (naturalWidth && naturalHeight && naturalWidth > 0 && naturalHeight > 0) {
      const ratio = naturalHeight / naturalWidth;
      width = 160;
      height = Math.max(24, Math.min(140, Math.round(width * ratio)));
    }

    const newSig = {
      id: `sig-${Date.now()}`,
      x: 100, // points
      y: 200, // points
      width,
      height,
      dataUrl,
      label,
    };

    handleUpdateActivePageAnnotations(
      {
        ...currentAnn,
        signatures: [...currentAnn.signatures, newSig],
      },
      { forceHistory: true }
    );
    setActiveTool('select');
    setSuccessNotice('Firma insertada. Arrástrala o redimensiónala desde la esquina inferior derecha.');
    setTimeout(() => setSuccessNotice(null), 4000);
  };

  // Add official stamp (stored in PDF points)
  const handleSaveStamp = (stampText: string, color: string, date: string) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const currentAnn = getPageAnnotations(currentPage.pageNumber);

    const newStamp = {
      id: `stamp-${Date.now()}`,
      x: 120, // points
      y: 160, // points
      width: 160,
      height: 55,
      text: stampText,
      color,
      date,
    };

    handleUpdateActivePageAnnotations(
      {
        ...currentAnn,
        stamps: [...currentAnn.stamps, newStamp],
      },
      { forceHistory: true }
    );
    setActiveTool('select');
  };

  // Add PNG / Image stamp preserving natural aspect ratio
  const handleSaveImageStamp = (dataUrl: string, naturalWidth: number, naturalHeight: number) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const currentAnn = getPageAnnotations(currentPage.pageNumber);

    const maxW = 140;
    const ratio = naturalWidth > 0 && naturalHeight > 0 ? naturalHeight / naturalWidth : 1;
    const width = maxW;
    const height = Math.max(24, Math.min(220, Math.round(maxW * ratio)));

    const newImg = {
      id: `img-stamp-${Date.now()}`,
      x: 120,
      y: 140,
      width,
      height,
      dataUrl,
    };

    handleUpdateActivePageAnnotations(
      {
        ...currentAnn,
        images: [...currentAnn.images, newImg],
      },
      { forceHistory: true }
    );
    setActiveTool('select');
    setSuccessNotice('Sello PNG insertado. Puedes moverlo o cambiar su tamaño libremente.');
    setTimeout(() => setSuccessNotice(null), 4000);
  };

  // Select tool with automatic form-field detection when entering 'form_fill'
  const handleSelectTool = async (tool: ToolMode) => {
    setActiveTool(tool);
    if (tool === 'form_fill' && pdfBytes && pages[activePageIndex]) {
      const pNum = pages[activePageIndex].pageNumber;
      const existing = getPageAnnotations(pNum);
      if (!existing.formFields || existing.formFields.length === 0) {
        try {
          const detected = await extractPageFormFields(pdfBytes, pNum);
          setAllAnnotations((prev) => {
            const cur = prev[pNum] || {
              texts: [],
              drawings: [],
              signatures: [],
              stamps: [],
              redactions: [],
              images: [],
              nativeTexts: [],
            };
            return {
              ...prev,
              [pNum]: { ...cur, formFields: detected },
            };
          });
          if (detected.length > 0) {
            setSuccessNotice(`Se detectaron ${detected.length} ${detected.length === 1 ? 'campo' : 'campos'} de formulario en la página ${pNum}.`);
          } else {
            setSuccessNotice('No se detectaron campos automáticos. Haz clic en cualquier parte de la hoja para crear un campo editable.');
          }
          setTimeout(() => setSuccessNotice(null), 5000);
        } catch (err: any) {
          setErrorNotice(err?.message || 'Error detectando campos de formulario.');
        }
      }
    }
  };

  // Add manual fillable field when user clicks empty canvas in form_fill mode
  const handleAddManualFormField = (ptX: number, ptY: number) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const currentAnn = getPageAnnotations(currentPage.pageNumber);
    const newField: FormFieldAnnotation = {
      id: `manual-ff-${Date.now()}`,
      source: 'manual',
      type: 'text',
      x: Math.max(4, ptX - 4),
      y: Math.max(4, ptY - 9),
      width: 140,
      height: 18,
      value: '',
      fontSize: 10,
      textColor: '#0f172a',
      placeholder: 'Escribe aquí...',
      label: 'Campo de texto manual',
    };
    handleUpdateActivePageAnnotations(
      {
        ...currentAnn,
        formFields: [...(currentAnn.formFields || []), newField],
      },
      { forceHistory: true }
    );
  };

  // Batch resize font size across active page or entire document
  const handleApplyGlobalFontSize = async (options: {
    mode: 'delta' | 'fixed';
    value: number;
    scope: 'all' | 'current';
    includeAddedTexts: boolean;
  }) => {
    if (!pdfBytes || pages.length === 0) return;
    setIsProcessing(true);
    setErrorNotice(null);
    try {
      const targetPageNums =
        options.scope === 'current' && pages[activePageIndex]
          ? [pages[activePageIndex].pageNumber]
          : Array.from(new Set(pages.map((p) => p.pageNumber)));

      const nextAnnotations: Record<number, PageAnnotations> = { ...allAnnotations };
      let updatedCount = 0;
      let anyAutoFitted = false;

      for (const pNum of targetPageNums) {
        const cur: PageAnnotations = nextAnnotations[pNum] || {
          texts: [],
          drawings: [],
          signatures: [],
          stamps: [],
          redactions: [],
          images: [],
          nativeTexts: [],
        };

        let nativeTexts = cur.nativeTexts && cur.nativeTexts.length > 0
          ? cur.nativeTexts
          : await extractPageNativeTexts(pdfBytes, pNum);

        const resized = nativeTexts.map((nt) => {
          const orig = nt.originalFontSize ?? nt.fontSize;
          const origY = nt.originalPdfY ?? nt.pdfY;
          const nextSize =
            options.mode === 'fixed'
              ? options.value
              : Math.min(48, Math.max(6, Number((nt.fontSize + options.value).toFixed(1))));
          if (nextSize !== nt.fontSize) updatedCount++;
          return {
            ...nt,
            originalFontSize: orig,
            originalPdfY: origY,
            fontSize: nextSize,
            isModified: nextSize !== orig || nt.currentText !== nt.originalText || Boolean(nt.isDeleted),
          };
        });

        const pageMeta = pages.find((p) => p.pageNumber === pNum);
        const reflowed = reflowPageNativeTexts(
          resized,
          pageMeta?.width || 595.28,
          pageMeta?.height || 841.89
        );
        if (reflowed.autoFitted) anyAutoFitted = true;

        let texts = cur.texts;
        if (options.includeAddedTexts && texts.length > 0) {
          texts = texts.map((t) => {
            const nextSize =
              options.mode === 'fixed'
                ? options.value
                : Math.min(72, Math.max(6, Math.round(t.fontSize + options.value)));
            return { ...t, fontSize: nextSize };
          });
        }

        nextAnnotations[pNum] = {
          ...cur,
          nativeTexts: reflowed.items,
          texts,
          textStripped: true,
        };
      }

      pushHistory(true);
      setAllAnnotations(nextAnnotations);
      latestStateRef.current = {
        ...latestStateRef.current,
        allAnnotations: nextAnnotations,
      };
      const baseMsg =
        options.mode === 'fixed'
          ? `Texto original reemplazado y unificado a ${options.value} pt (${updatedCount} líneas ajustadas).`
          : `Texto original reemplazado y ajustado en ${options.value > 0 ? `+${options.value}` : options.value} pt (${updatedCount} líneas ajustadas).`;
      setSuccessNotice(
        anyAutoFitted
          ? `${baseMsg} Se auto-ajustó la escala para que todo quepa en la hoja sin encimarse.`
          : `${baseMsg} Las líneas se reacomodaron automáticamente sin encimarse.`
      );
      setTimeout(() => setSuccessNotice(null), 6000);
    } catch (err: any) {
      setErrorNotice(err?.message || 'Error ajustando tamaños de letra.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleResetGlobalFontSize = (scope: 'all' | 'current') => {
    const targetPageNums =
      scope === 'current' && pages[activePageIndex]
        ? new Set([pages[activePageIndex].pageNumber])
        : new Set(pages.map((p) => p.pageNumber));

    pushHistory(true);
    setAllAnnotations((prev) => {
      const next = { ...prev };
      for (const pNum of targetPageNums) {
        const cur = next[pNum];
        if (!cur?.nativeTexts) continue;
        next[pNum] = {
          ...cur,
          textStripped: false,
          nativeTexts: cur.nativeTexts.map((nt) => {
            const orig = nt.originalFontSize ?? nt.fontSize;
            const origY = nt.originalPdfY ?? nt.pdfY;
            return {
              ...nt,
              fontSize: orig,
              pdfY: origY,
              maxWidthPt: undefined,
              isModified: nt.currentText !== nt.originalText || Boolean(nt.isDeleted),
            };
          }),
        };
      }
      latestStateRef.current = {
        ...latestStateRef.current,
        allAnnotations: next,
      };
      return next;
    });
    setSuccessNotice('Texto original y tamaños de letra restaurados.');
    setTimeout(() => setSuccessNotice(null), 4000);
  };

  // Add image overlay (stored in PDF points)
  const handleUploadImageOverlay = (file: File) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      if (typeof e.target?.result === 'string') {
        const currentAnn = getPageAnnotations(currentPage.pageNumber);
        const newImg = {
          id: `img-${Date.now()}`,
          x: 80,
          y: 120,
          width: 130,
          height: 80,
          dataUrl: e.target.result,
        };
        handleUpdateActivePageAnnotations(
          {
            ...currentAnn,
            images: [...currentAnn.images, newImg],
          },
          { forceHistory: true }
        );
        setActiveTool('select');
      }
    };
    reader.readAsDataURL(file);
  };

  // Clear drawings for active page
  const handleClearPageDrawings = () => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const currentAnn = getPageAnnotations(currentPage.pageNumber);
    if (currentAnn.drawings.length === 0) return;
    handleUpdateActivePageAnnotations(
      {
        ...currentAnn,
        drawings: [],
      },
      { forceHistory: true }
    );
  };

  // Refresh thumbnails for any page whose rotation changed on Undo/Redo
  const refreshChangedThumbnails = useCallback(
    (prevPages: DocumentPage[], nextPages: DocumentPage[]) => {
      if (!pdfBytes) return;
      const prevRotationByPage = new Map<number, number>();
      for (const p of prevPages) {
        prevRotationByPage.set(p.pageNumber, p.rotation);
      }
      const updated = new Set<number>();
      for (const p of nextPages) {
        if (updated.has(p.pageNumber)) continue;
        const prevRot = prevRotationByPage.get(p.pageNumber);
        if (prevRot !== undefined && prevRot !== p.rotation) {
          updated.add(p.pageNumber);
          void updateThumbnailForPage(pdfBytes, p.pageNumber, p.rotation);
        }
      }
    },
    [pdfBytes, updateThumbnailForPage]
  );

  // Global Undo (Ctrl+Z)
  const handleUndo = useCallback(() => {
    if (historyPastRef.current.length === 0) return;
    const current = cloneSnapshot(latestStateRef.current);
    const previous = historyPastRef.current[historyPastRef.current.length - 1];
    historyPastRef.current = historyPastRef.current.slice(0, -1);
    historyFutureRef.current = [
      ...historyFutureRef.current.slice(-(MAX_HISTORY_STEPS - 1)),
      current,
    ];
    lastHistoryPushRef.current = 0;

    const restored = cloneSnapshot(previous);
    refreshChangedThumbnails(current.pages, restored.pages);
    latestStateRef.current = restored;
    setAllAnnotations(restored.allAnnotations);
    setPages(restored.pages);
    setPageNumbers(restored.pageNumbers);
    setActivePageIndex((prevIdx) =>
      Math.min(prevIdx, Math.max(0, restored.pages.length - 1))
    );
    syncHistoryMeta();
  }, [refreshChangedThumbnails, syncHistoryMeta]);

  // Global Redo (Ctrl+Y / Ctrl+Shift+Z)
  const handleRedo = useCallback(() => {
    if (historyFutureRef.current.length === 0) return;
    const current = cloneSnapshot(latestStateRef.current);
    const nextSnap = historyFutureRef.current[historyFutureRef.current.length - 1];
    historyFutureRef.current = historyFutureRef.current.slice(0, -1);
    historyPastRef.current = [
      ...historyPastRef.current.slice(-(MAX_HISTORY_STEPS - 1)),
      current,
    ];
    lastHistoryPushRef.current = 0;

    const restored = cloneSnapshot(nextSnap);
    refreshChangedThumbnails(current.pages, restored.pages);
    latestStateRef.current = restored;
    setAllAnnotations(restored.allAnnotations);
    setPages(restored.pages);
    setPageNumbers(restored.pageNumbers);
    setActivePageIndex((prevIdx) =>
      Math.min(prevIdx, Math.max(0, restored.pages.length - 1))
    );
    syncHistoryMeta();
  }, [refreshChangedThumbnails, syncHistoryMeta]);

  // Keyboard shortcuts: Ctrl/Cmd+Z = Deshacer, Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z = Rehacer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (currentView !== 'editor' || !pdfBytes) return;
      if (
        isSignatureModalOpen ||
        isPageNumbersModalOpen ||
        isGlobalFontModalOpen ||
        isAccessModalOpen
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const isMod = e.ctrlKey || e.metaKey;
      if (!isMod || e.altKey) return;
      const key = e.key.toLowerCase();

      if (key === 'z' && !e.shiftKey) {
        if (historyPastRef.current.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      } else if ((key === 'y' && !e.shiftKey) || (key === 'z' && e.shiftKey)) {
        if (historyFutureRef.current.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentView,
    pdfBytes,
    isSignatureModalOpen,
    isPageNumbersModalOpen,
    isGlobalFontModalOpen,
    isAccessModalOpen,
    handleUndo,
    handleRedo,
  ]);

  // Export edited PDF with exact coordinates
  const handleExportPdf = async () => {
    if (!pdfBytes || pages.length === 0) return;
    setIsProcessing(true);
    try {
      const outBytes = await exportEditedPdf(pdfBytes, pages, allAnnotations, pageNumbers);
      const filename = `Editado_${documentName.replace(/\.pdf$/i, '')}.pdf`;
      const blob = new Blob([new Uint8Array(outBytes).buffer as ArrayBuffer], { type: 'application/pdf' });
      
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.6 },
      });
    } catch (err: any) {
      console.error('Error exportando PDF:', err);
      setErrorNotice(err.message || 'Error guardando el PDF editado');
    } finally {
      setIsProcessing(false);
    }
  };

  // Global drag-and-drop handler for PDF files (editor view only; merge view manages its own multi-file dropzone)
  const handleDragOver = (e: React.DragEvent) => {
    if (currentView !== 'editor') return;
    e.preventDefault();
    setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (currentView !== 'editor') return;
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (currentView !== 'editor') return;
    e.preventDefault();
    setIsDraggingFile(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        await handleUploadPdf(file);
      } else {
        setErrorNotice('Por favor arrastra un archivo en formato PDF.');
      }
    }
  };

  const activePage = pages[activePageIndex];
  const activeAnn = activePage ? getPageAnnotations(activePage.pageNumber) : null;

  // Calculate total modified native text count across all pages
  const totalModifiedTextCount = Object.values(allAnnotations).reduce((acc, ann) => {
    return acc + (ann.nativeTexts?.filter((nt) => nt.isModified).length || 0);
  }, 0);

  // Detect if the currently open document has any unsaved edits or page modifications
  const hasEditsOnCurrentDoc =
    pageNumbers.enabled ||
    pages.some((p, idx) => p.rotation !== 0 || p.pageNumber !== idx + 1) ||
    Object.values(allAnnotations).some(
      (ann) =>
        (ann.nativeTexts?.some((nt) => nt.isModified || nt.isDeleted) ?? false) ||
        (ann.formFields?.some((ff) => (ff.value && ff.value.trim().length > 0) || ff.checked) ?? false) ||
        ann.texts.length > 0 ||
        ann.drawings.length > 0 ||
        ann.signatures.length > 0 ||
        ann.stamps.length > 0 ||
        ann.redactions.length > 0 ||
        ann.images.length > 0
    );

  const handleExportCurrentDocumentBytes = async (): Promise<Uint8Array> => {
    if (!pdfBytes || pages.length === 0) {
      throw new Error('No hay documento abierto para exportar.');
    }
    return await exportEditedPdf(pdfBytes, pages, allAnnotations, pageNumbers);
  };

  const handleOpenMergedInEditor = async (bytes: Uint8Array, filename: string) => {
    await loadPdfData(bytes, filename);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex flex-col h-screen w-screen overflow-hidden bg-[#030804] text-emerald-50 font-sans relative"
    >
      {/* Drag & drop visual overlay */}
      {isDraggingFile && currentView === 'editor' && (
        <div className="absolute inset-0 z-50 bg-indigo-950/90 backdrop-blur-xs border-4 border-dashed border-indigo-400 flex flex-col items-center justify-center p-6 text-center">
          <Upload className="w-16 h-16 text-indigo-300 animate-bounce mb-4" />
          <h2 className="text-2xl font-bold text-white mb-2">Suelta tu archivo PDF aquí</h2>
          <p className="text-sm text-indigo-200">Se abrirá inmediatamente en el editor para que puedas modificarlo</p>
        </div>
      )}

      {/* Top Navbar */}
      <Navbar
        currentView={currentView}
        onViewChange={setCurrentView}
        documentName={documentName || null}
        pageCount={pages.length}
        hasDocument={!!pdfBytes}
        onUploadPdf={handleUploadPdf}
        onLoadSample={handleLoadSample}
        onExportPdf={handleExportPdf}
        onCloseDocument={handleCloseDocument}
        isProcessing={isProcessing}
        editedItemsCount={totalModifiedTextCount}
        userEmail={user.email}
        isAdmin={isAdmin}
        onOpenAccessModal={() => setIsAccessModalOpen(true)}
        onSignOut={() => void signOutUser()}
      />

      {/* Success notice toast if present */}
      {successNotice && (
        <div className="bg-emerald-950/90 border-b border-emerald-800 px-6 py-2.5 flex items-center justify-between text-xs text-emerald-200 shadow-md animate-fadeIn z-20">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-medium">{successNotice}</span>
          </div>
          <button
            onClick={() => setSuccessNotice(null)}
            className="text-emerald-400 hover:text-white font-medium ml-4"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Error alert toast if present */}
      {errorNotice && (
        <div className="bg-rose-950/90 border-b border-rose-800 px-6 py-2.5 flex items-center justify-between text-xs text-rose-200 shadow-md z-20">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorNotice}</span>
          </div>
          <button
            onClick={() => setErrorNotice(null)}
            className="text-rose-400 hover:text-white font-medium ml-4"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Main Workspace */}
      {currentView === 'editor' && (
        <>
          {pdfBytes && pages.length > 0 ? (
            <div className="flex-1 flex flex-col h-[calc(100vh-64px)] overflow-hidden">
              {/* Tool Palette */}
              <Toolbar
                activeTool={activeTool}
                onSelectTool={handleSelectTool}
                selectedColor={selectedColor}
                onColorChange={setSelectedColor}
                strokeWidth={strokeWidth}
                onStrokeWidthChange={setStrokeWidth}
                fontSize={fontSize}
                onFontSizeChange={setFontSize}
                fontFamily={fontFamily}
                onFontFamilyChange={setFontFamily}
                isBold={isBold}
                onToggleBold={() => setIsBold(!isBold)}
                isItalic={isItalic}
                onToggleItalic={() => setIsItalic(!isItalic)}
                isUnderline={isUnderline}
                onToggleUnderline={() => setIsUnderline(!isUnderline)}
                textBgColor={textBgColor}
                onTextBgColorChange={setTextBgColor}
                onOpenSignatureModal={() => {
                  setSignatureModalInitialTab('signature');
                  setIsSignatureModalOpen(true);
                }}
                onOpenStampModal={() => {
                  setSignatureModalInitialTab('stamp');
                  setIsSignatureModalOpen(true);
                }}
                onUploadImageOverlay={handleUploadImageOverlay}
                onClearPageDrawings={handleClearPageDrawings}
                onUndo={handleUndo}
                onRedo={handleRedo}
                canUndo={historyMeta.undoCount > 0}
                canRedo={historyMeta.redoCount > 0}
                undoCount={historyMeta.undoCount}
                redoCount={historyMeta.redoCount}
                modifiedCount={activeAnn?.nativeTexts?.filter((t) => t.isModified).length || 0}
                formFieldsCount={activeAnn?.formFields?.length || 0}
                pageNumbersEnabled={pageNumbers.enabled}
                onOpenPageNumbersModal={() => setIsPageNumbersModalOpen(true)}
                onOpenGlobalFontModal={() => setIsGlobalFontModalOpen(true)}
                onOpenTranslateTool={() => {
                  setActiveToolsTab('translate');
                  setCurrentView('tools');
                }}
              />

              {/* Editor Body: Left Thumbnails + Center Canvas */}
              <div className="flex-1 flex overflow-hidden">
                <ThumbnailsSidebar
                  pages={pages}
                  activePageIndex={activePageIndex}
                  onSelectPage={setActivePageIndex}
                  onRotatePage={handleRotatePage}
                  onDuplicatePage={handleDuplicatePage}
                  onDeletePage={handleDeletePage}
                  onMovePage={handleMovePage}
                  thumbnails={thumbnails}
                  isCollapsed={isThumbnailsCollapsed}
                  onToggleCollapse={() => setIsThumbnailsCollapsed(!isThumbnailsCollapsed)}
                />

                {activePage && activeAnn ? (
                  <PdfCanvasViewer
                    key={`${documentId}-p${activePage.pageNumber}`}
                    pdfBytes={pdfBytes}
                    activePageNumber={activePage.pageNumber}
                    totalPageCount={pages.length}
                    pageRotation={activePage.rotation}
                    pageWidth={activePage.width}
                    pageHeight={activePage.height}
                    onPageChange={(p) => setActivePageIndex(p - 1)}
                    activeTool={activeTool}
                    selectedColor={selectedColor}
                    onColorChange={setSelectedColor}
                    strokeWidth={strokeWidth}
                    fontSize={fontSize}
                    fontFamily={fontFamily}
                    isBold={isBold}
                    isItalic={isItalic}
                    isUnderline={isUnderline}
                    textBgColor={textBgColor}
                    annotations={activeAnn}
                    onUpdateAnnotations={handleUpdateActivePageAnnotations}
                    pageNumbers={pageNumbers}
                    pageIndex0={activePageIndex}
                    onAddManualFormField={handleAddManualFormField}
                  />
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-500">
                    <FileText className="w-12 h-12 mb-3 text-slate-600 animate-pulse" />
                    <p className="text-sm font-medium">Cargando página...</p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Welcome / Upload Screen - Lunaider PDF Editor Matrix Theme */
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center w-full relative matrix-grid-bg overflow-y-auto">
              <div className="max-w-4xl mx-auto flex flex-col items-center justify-center w-full">
                <input
                  type="file"
                  ref={welcomeFileInputRef}
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleUploadPdf(e.target.files[0]);
                      e.target.value = '';
                    }
                  }}
                  accept="application/pdf"
                  className="hidden"
                />

                <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-[#0a8f45] to-[#00ff66] flex items-center justify-center text-[#021409] shadow-[0_0_28px_rgba(0,255,102,0.38)] mb-6">
                  <FileText className="w-8 h-8 stroke-[2.2]" />
                </div>

                <h1 className="text-3xl md:text-5xl font-extrabold text-white tracking-tight mb-3 font-mono">
                  <span className="text-[#00ff66] matrix-text-glow">Lunaider</span>{' '}
                  <span>PDF Editor</span>
                </h1>
              <p className="text-slate-400 text-sm md:text-base max-w-xl mb-8 leading-relaxed">
                Edita textos existentes directamente en el documento con posición exacta, agrega firmas digitales, notas, sellos y reorganiza tus páginas.
              </p>

              {/* Upload Dropzone Box */}
              <div
                onClick={() => welcomeFileInputRef.current?.click()}
                className="w-full max-w-2xl bg-slate-900/80 border-2 border-dashed border-indigo-500/40 hover:border-indigo-400 hover:bg-slate-800/60 rounded-2xl p-8 md:p-12 cursor-pointer transition-all duration-200 group shadow-2xl relative mb-6"
              >
                <div className="flex flex-col items-center justify-center pointer-events-none">
                  <div className="w-14 h-14 rounded-full bg-indigo-950/80 border border-indigo-700/50 flex items-center justify-center text-indigo-400 group-hover:scale-110 group-hover:bg-indigo-900 transition-all mb-4">
                    <FolderOpen className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-bold text-white mb-1 group-hover:text-indigo-200 transition-colors">
                    Haz clic para abrir tu archivo PDF
                  </h3>
                  <p className="text-xs text-slate-400 mb-4">
                    o arrastra y suelta tu archivo PDF en cualquier lugar de esta pantalla
                  </p>
                  <span className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs rounded-lg shadow-md shadow-indigo-600/30 transition-all flex items-center gap-2">
                    <Upload className="w-4 h-4" />
                    <span>Seleccionar PDF de mi equipo</span>
                  </span>
                </div>
              </div>

              {/* Feature Pills */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 w-full max-w-2xl mb-8 text-left">
                <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl flex items-start gap-2.5">
                  <Edit3 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-slate-200">Editar Texto In-situ</p>
                    <p className="text-[11px] text-slate-400 leading-tight">Haz clic y edita directamente</p>
                  </div>
                </div>

                <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl flex items-start gap-2.5">
                  <FileSignature className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-slate-200">Firmas Digitales</p>
                    <p className="text-[11px] text-slate-400 leading-tight">Dibuja o escribe tu firma</p>
                  </div>
                </div>

                <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl flex items-start gap-2.5">
                  <Stamp className="w-4 h-4 text-[#00ff66] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-slate-200">Resaltar y Sellos</p>
                    <p className="text-[11px] text-slate-400 leading-tight">Sellos oficiales y pluma</p>
                  </div>
                </div>

                <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-xl flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-slate-200">100% Seguro</p>
                    <p className="text-[11px] text-slate-400 leading-tight">Privado en tu navegador</p>
                  </div>
                </div>
              </div>

              {/* Sample Document option for users without a file ready */}
              <div className="text-xs text-slate-400 flex items-center justify-center gap-2">
                <span>¿No tienes un archivo a mano?</span>
                <button
                  onClick={() => handleLoadSample('contract')}
                  className="text-indigo-400 hover:text-indigo-300 underline font-medium"
                >
                  Probar con Contrato de ejemplo
                </button>
                <span>o</span>
                <button
                  onClick={() => handleLoadSample('invoice')}
                  className="text-indigo-400 hover:text-indigo-300 underline font-medium"
                >
                  Factura de ejemplo
                </button>
              </div>
              </div>
            </div>
          )}
        </>
      )}

      {currentView === 'merge' && (
        <MergePdfsView
          currentPdfBytes={pdfBytes}
          currentDocumentName={documentName || 'Documento.pdf'}
          currentPageCount={pages.length}
          hasEditsOnCurrentDoc={hasEditsOnCurrentDoc}
          onExportCurrentDocumentBytes={handleExportCurrentDocumentBytes}
          onOpenMergedInEditor={handleOpenMergedInEditor}
        />
      )}

      {currentView === 'tools' && (
        <ToolsHubView
          activeTab={activeToolsTab}
          onTabChange={setActiveToolsTab}
          currentPdfBytes={pdfBytes}
          currentDocumentName={documentName || 'Documento.pdf'}
          currentPageCount={pages.length}
          currentActivePageNumber={activePage?.pageNumber || 1}
          hasEditsOnCurrentDoc={hasEditsOnCurrentDoc}
          onExportCurrentDocumentBytes={handleExportCurrentDocumentBytes}
          onOpenInEditor={handleOpenMergedInEditor}
        />
      )}

      {/* Signature, Official Stamp & PNG Stamp Modal */}
      <SignatureModal
        isOpen={isSignatureModalOpen}
        onClose={() => setIsSignatureModalOpen(false)}
        onSaveSignature={handleSaveSignature}
        onSaveStamp={handleSaveStamp}
        onSaveImageStamp={handleSaveImageStamp}
        initialTab={signatureModalInitialTab}
      />

      {/* Page Numbers Modal */}
      <PageNumbersModal
        isOpen={isPageNumbersModalOpen}
        onClose={() => setIsPageNumbersModalOpen(false)}
        config={pageNumbers}
        totalPages={Math.max(1, pages.length)}
        onApply={(next) => {
          pushHistory(true);
          setPageNumbers(next);
          latestStateRef.current = { ...latestStateRef.current, pageNumbers: next };
          setSuccessNotice('Números de página aplicados. Se incluirán automáticamente al guardar el PDF.');
          setTimeout(() => setSuccessNotice(null), 4000);
        }}
        onRemove={() => {
          if (!pageNumbers.enabled) return;
          pushHistory(true);
          setPageNumbers((prev) => {
            const next = { ...prev, enabled: false };
            latestStateRef.current = { ...latestStateRef.current, pageNumbers: next };
            return next;
          });
          setSuccessNotice('Números de página quitados.');
          setTimeout(() => setSuccessNotice(null), 3000);
        }}
      />

      {/* Global Font Size Modal */}
      <GlobalFontSizeModal
        isOpen={isGlobalFontModalOpen}
        onClose={() => setIsGlobalFontModalOpen(false)}
        totalPages={Math.max(1, pages.length)}
        activePageNumber={activePage?.pageNumber || 1}
        onApply={handleApplyGlobalFontSize}
        onResetOriginal={handleResetGlobalFontSize}
      />

      {/* Admin Access Control Modal */}
      {isAdmin && (
        <AccessControlModal
          isOpen={isAccessModalOpen}
          onClose={() => setIsAccessModalOpen(false)}
        />
      )}
    </div>
  );
}
