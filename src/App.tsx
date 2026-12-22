/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useCallback, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  FileText,
  AlertCircle,
  Upload,
  Sparkles,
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
  LoadedPdfDocument,
  PageAnnotations,
  DocumentPage,
  FontFamilyType,
} from './types/pdf';
import {
  loadPdfDocument,
  generatePageThumbnail,
  exportEditedPdf,
  extractPageNativeTexts,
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

export default function App() {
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
  const [signatureModalInitialTab, setSignatureModalInitialTab] = useState<'signature' | 'stamp'>('signature');
  const [isThumbnailsCollapsed, setIsThumbnailsCollapsed] = useState(false);

  // Drag over state for whole page
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Processing state & notifications
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Main file input ref for welcome screen
  const welcomeFileInputRef = useRef<HTMLInputElement>(null);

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

        // 1. Completely reset old document annotations and thumbnails!
        setAllAnnotations({});
        setThumbnails({});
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
    setPdfBytes(null);
    setDocumentName('');
    setPages([]);
    setAllAnnotations({});
    setThumbnails({});
    setDocumentId('');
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
    if (!pdfBytes) return;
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
    if (pages.length <= 1) return;
    setPages((prev) => prev.filter((_, i) => i !== index));
    if (activePageIndex >= pages.length - 1) {
      setActivePageIndex(Math.max(0, pages.length - 2));
    }
  };

  const handleMovePage = (fromIndex: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? fromIndex - 1 : fromIndex + 1;
    if (targetIndex < 0 || targetIndex >= pages.length) return;

    setPages((prev) => {
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(targetIndex, 0, moved);
      return updated;
    });
    setActivePageIndex(targetIndex);
  };

  // Annotations update for active page
  const handleUpdateActivePageAnnotations = (newAnnotations: PageAnnotations) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    setAllAnnotations((prev) => ({
      ...prev,
      [currentPage.pageNumber]: newAnnotations,
    }));
  };

  // Add signature (stored in PDF points)
  const handleSaveSignature = (dataUrl: string, label?: string) => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const currentAnn = getPageAnnotations(currentPage.pageNumber);

    const newSig = {
      id: `sig-${Date.now()}`,
      x: 100, // points
      y: 200, // points
      width: 150,
      height: 60,
      dataUrl,
      label,
    };

    handleUpdateActivePageAnnotations({
      ...currentAnn,
      signatures: [...currentAnn.signatures, newSig],
    });
    setActiveTool('select');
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

    handleUpdateActivePageAnnotations({
      ...currentAnn,
      stamps: [...currentAnn.stamps, newStamp],
    });
    setActiveTool('select');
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
        handleUpdateActivePageAnnotations({
          ...currentAnn,
          images: [...currentAnn.images, newImg],
        });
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
    handleUpdateActivePageAnnotations({
      ...currentAnn,
      drawings: [],
    });
  };

  // Undo last drawing for active page
  const handleUndoLastDrawing = () => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const currentAnn = getPageAnnotations(currentPage.pageNumber);
    if (currentAnn.drawings.length === 0) return;
    handleUpdateActivePageAnnotations({
      ...currentAnn,
      drawings: currentAnn.drawings.slice(0, -1),
    });
  };

  // Export edited PDF with exact coordinates
  const handleExportPdf = async () => {
    if (!pdfBytes || pages.length === 0) return;
    setIsProcessing(true);
    try {
      const outBytes = await exportEditedPdf(pdfBytes, pages, allAnnotations);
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
    pages.some((p, idx) => p.rotation !== 0 || p.pageNumber !== idx + 1) ||
    Object.values(allAnnotations).some(
      (ann) =>
        (ann.nativeTexts?.some((nt) => nt.isModified || nt.isDeleted) ?? false) ||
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
    return await exportEditedPdf(pdfBytes, pages, allAnnotations);
  };

  const handleOpenMergedInEditor = async (bytes: Uint8Array, filename: string) => {
    await loadPdfData(bytes, filename);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex flex-col h-screen w-screen overflow-hidden bg-[#0b0f17] text-slate-100 font-sans relative"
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
                onSelectTool={setActiveTool}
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
                onUndoLastDrawing={handleUndoLastDrawing}
                canUndo={!!activeAnn && activeAnn.drawings.length > 0}
                modifiedCount={activeAnn?.nativeTexts?.filter((t) => t.isModified).length || 0}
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
            /* Welcome / Upload Screen - Direct focus on user's own PDF */
            <div className="flex-1 flex flex-col items-center justify-center p-6 max-w-4xl mx-auto text-center w-full">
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

              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-indigo-600 to-blue-500 flex items-center justify-center text-white shadow-xl shadow-indigo-600/30 mb-6">
                <FileText className="w-8 h-8" />
              </div>

              <h1 className="text-3xl md:text-4xl font-extrabold text-white tracking-tight mb-3">
                Editor de PDF Profesional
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
                  <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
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

      {/* Signature & Stamp Modal */}
      <SignatureModal
        isOpen={isSignatureModalOpen}
        onClose={() => setIsSignatureModalOpen(false)}
        onSaveSignature={handleSaveSignature}
        onSaveStamp={handleSaveStamp}
        initialTab={signatureModalInitialTab}
      />
    </div>
  );
}
