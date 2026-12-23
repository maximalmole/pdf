import React, { useState, useRef, useEffect, useCallback } from 'react';
import JSZip from 'jszip';
import {
  Scissors,
  Presentation,
  FileImage,
  ImagePlus,
  Languages,
  Upload,
  Download,
  FolderOpen,
  Trash2,
  RotateCw,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  Archive,
  FileText,
  Sparkles,
  Droplets,
  Minimize2,
  LayoutGrid,
  FileCode2,
  Info,
  RotateCcw,
  ShieldAlert,
  BookOpen,
  FileCode,
  BookMarked,
} from 'lucide-react';
import { MangaTranslatorPanel } from './MangaTranslatorPanel';
import { XmlToPdfPanel } from './XmlToPdfPanel';
import { EbookComicPanel } from './EbookComicPanel';
import type {
  ToolsTab,
  DocumentPage,
  PageAnnotations,
  EditablePdfText,
  WatermarkConfig,
  WatermarkPosition,
  PdfMetadataInfo,
} from '../types/pdf';
import {
  loadPdfDocument,
  generatePageThumbnail,
  parsePageRanges,
  splitPdfByPages,
  renderPageToImageDataUrl,
  imagesToPdf,
  pdfToPowerPoint,
  extractPageNativeTexts,
  extractPdfText,
  exportEditedPdf,
  applyWatermarkToPdf,
  compressPdf,
  organizePdfPages,
  readPdfMetadata,
  updatePdfMetadata,
  type ImageToPdfItem,
  type ImageToPdfOptions,
} from '../utils/pdfEngine';

interface ToolsHubViewProps {
  activeTab: ToolsTab;
  onTabChange: (tab: ToolsTab) => void;
  currentPdfBytes: Uint8Array | null;
  currentDocumentName: string;
  currentPageCount: number;
  currentActivePageNumber: number;
  hasEditsOnCurrentDoc: boolean;
  onExportCurrentDocumentBytes: () => Promise<Uint8Array>;
  onOpenInEditor: (bytes: Uint8Array, filename: string) => Promise<void>;
}

const TARGET_LANGUAGES = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'Inglés (English)' },
  { code: 'fr', label: 'Francés (Français)' },
  { code: 'de', label: 'Alemán (Deutsch)' },
  { code: 'pt', label: 'Portugués (Português)' },
  { code: 'it', label: 'Italiano' },
  { code: 'zh', label: 'Chino (中文)' },
  { code: 'ja', label: 'Japonés (日本語)' },
  { code: 'ko', label: 'Coreano (한국어)' },
  { code: 'ar', label: 'Árabe (العربية)' },
  { code: 'ru', label: 'Ruso (Русский)' },
];

interface RenderedJpgItem {
  pageNumber: number;
  dataUrl: string;
  pixelWidth: number;
  pixelHeight: number;
}

interface TranslateRow {
  id: string;
  pageNumber: number;
  original: string;
  translated: string;
  meta: EditablePdfText;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function baseNameWithoutPdf(name: string): string {
  return (name || 'documento').replace(/\.pdf$/i, '').trim() || 'documento';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface OrganizePlanItem {
  id: string;
  pageNumber: number;
  rotation: number;
}

export const ToolsHubView: React.FC<ToolsHubViewProps> = ({
  activeTab,
  onTabChange,
  currentPdfBytes,
  currentDocumentName,
  currentPageCount,
  currentActivePageNumber,
  hasEditsOnCurrentDoc,
  onExportCurrentDocumentBytes,
  onOpenInEditor,
}) => {
  // Shared source PDF state for PDF-based tabs (split, pdf_to_ppt, pdf_to_jpg, translate)
  const [sourceBytes, setSourceBytes] = useState<Uint8Array | null>(null);
  const [sourceName, setSourceName] = useState<string>('');
  const [sourcePages, setSourcePages] = useState<DocumentPage[]>([]);
  const [sourceThumbs, setSourceThumbs] = useState<Record<number, string>>({});
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [rangeInput, setRangeInput] = useState<string>('');
  const [loadingPdf, setLoadingPdf] = useState<boolean>(false);

  // Shared feedback
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Split tab state
  const [splitFilename, setSplitFilename] = useState<string>('PDF_Dividido.pdf');

  // PDF to PPT state
  const [pptScale, setPptScale] = useState<number>(1.8);
  const [pptIncludeNotes, setPptIncludeNotes] = useState<boolean>(true);
  const [pptFilename, setPptFilename] = useState<string>('Presentacion.pptx');

  // PDF to JPG state
  const [jpgScale, setJpgScale] = useState<number>(2);
  const [jpgQuality, setJpgQuality] = useState<number>(0.92);
  const [renderedJpgs, setRenderedJpgs] = useState<RenderedJpgItem[]>([]);

  // JPG to PDF state
  const [imgItems, setImgItems] = useState<(ImageToPdfItem & { id: string })[]>([]);
  const [imgOptions, setImgOptions] = useState<ImageToPdfOptions>({
    pageSize: 'a4',
    orientation: 'auto',
    margin: 'small',
  });
  const [imgPdfName, setImgPdfName] = useState<string>('Imagenes_Unidas.pdf');

  // Translate state
  const [targetLang, setTargetLang] = useState<string>('en');
  const [translateScope, setTranslateScope] = useState<'current' | 'all'>('all');
  const [translateRows, setTranslateRows] = useState<TranslateRow[]>([]);
  const [copiedTranslation, setCopiedTranslation] = useState<boolean>(false);

  // Watermark state
  const [watermarkConfig, setWatermarkConfig] = useState<WatermarkConfig>({
    text: 'CONFIDENCIAL',
    opacity: 0.25,
    fontSize: 48,
    color: '#0a8f45',
    angle: 40,
    position: 'diagonal',
  });

  // Compress state
  const [compressPreset, setCompressPreset] = useState<'extreme' | 'balanced' | 'high'>('balanced');
  const [compressResult, setCompressResult] = useState<{
    bytes: Uint8Array;
    originalSize: number;
    compressedSize: number;
  } | null>(null);

  // Organize / Rotate state
  const [organizePlan, setOrganizePlan] = useState<OrganizePlanItem[]>([]);

  // Extract Text state
  const [extractedText, setExtractedText] = useState<string>('');
  const [copiedExtracted, setCopiedExtracted] = useState<boolean>(false);

  // Metadata state
  const [metaInfo, setMetaInfo] = useState<PdfMetadataInfo | null>(null);
  const [metaDraft, setMetaDraft] = useState({
    title: '',
    author: '',
    subject: '',
    keywords: '',
    creator: '',
    producer: '',
  });

  const pdfInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const clearNotices = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const loadSourcePdf = useCallback(async (bytes: Uint8Array, name: string) => {
    setLoadingPdf(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setRenderedJpgs([]);
    setTranslateRows([]);
    try {
      const loaded = await loadPdfDocument(bytes.slice(0), name);
      setSourceBytes(bytes.slice(0));
      setSourceName(name);
      setSourcePages(loaded.pages);
      const allNums = loaded.pages.map((p) => p.pageNumber);
      setSelectedPages(allNums);
      setRangeInput(allNums.length === 1 ? '1' : `1-${allNums.length}`);
      const base = baseNameWithoutPdf(name);
      setSplitFilename(`${base}_dividido.pdf`);
      setPptFilename(`${base}.pptx`);
      setCompressResult(null);
      setExtractedText('');
      setOrganizePlan(
        loaded.pages.map((p, idx) => ({
          id: `org-${p.pageNumber}-${idx}`,
          pageNumber: p.pageNumber,
          rotation: 0,
        }))
      );

      try {
        const meta = await readPdfMetadata(bytes.slice(0));
        setMetaInfo(meta);
        setMetaDraft({
          title: meta.title,
          author: meta.author,
          subject: meta.subject,
          keywords: meta.keywords,
          creator: meta.creator,
          producer: meta.producer,
        });
      } catch {
        setMetaInfo(null);
      }

      const thumbs: Record<number, string> = {};
      for (const p of loaded.pages) {
        try {
          const t = await generatePageThumbnail(bytes.slice(0), p.pageNumber, p.rotation);
          if (t) thumbs[p.pageNumber] = t;
        } catch {
          // Skip thumbnail failure on individual pages
        }
      }
      setSourceThumbs(thumbs);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo cargar el archivo PDF.');
    } finally {
      setLoadingPdf(false);
    }
  }, []);

  const handleUseCurrentEditorDoc = async () => {
    if (!currentPdfBytes) return;
    clearNotices();
    try {
      const bytes = hasEditsOnCurrentDoc
        ? await onExportCurrentDocumentBytes()
        : currentPdfBytes;
      await loadSourcePdf(bytes, currentDocumentName || 'Documento.pdf');
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo importar el documento abierto.');
    }
  };

  // Auto-load open editor document once if user enters ToolsHub without a source PDF yet
  useEffect(() => {
    if (!sourceBytes && currentPdfBytes && activeTab !== 'jpg_to_pdf') {
      handleUseCurrentEditorDoc();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handlePdfUpload = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMsg('Por favor selecciona un archivo PDF válido.');
      return;
    }
    const buf = await file.arrayBuffer();
    await loadSourcePdf(new Uint8Array(buf), file.name);
  };

  // Page selection helpers
  const togglePage = (pageNum: number) => {
    setSelectedPages((prev) => {
      const next = prev.includes(pageNum)
        ? prev.filter((p) => p !== pageNum)
        : [...prev, pageNum].sort((a, b) => a - b);
      setRangeInput(next.join(', '));
      return next;
    });
  };

  const applyRangeText = (text: string) => {
    setRangeInput(text);
    if (sourcePages.length === 0) return;
    const parsed = parsePageRanges(text, sourcePages.length);
    setSelectedPages(parsed);
  };

  const selectPreset = (preset: 'all' | 'none' | 'invert' | 'even' | 'odd') => {
    const all = sourcePages.map((p) => p.pageNumber);
    let next: number[] = [];
    if (preset === 'all') next = all;
    if (preset === 'none') next = [];
    if (preset === 'invert') next = all.filter((p) => !selectedPages.includes(p));
    if (preset === 'even') next = all.filter((p) => p % 2 === 0);
    if (preset === 'odd') next = all.filter((p) => p % 2 === 1);
    setSelectedPages(next);
    setRangeInput(preset === 'all' && all.length > 1 ? `1-${all.length}` : next.join(', '));
  };

  // --- ACTION: Split PDF ---
  const handleSplitDownload = async (openInEditorAfter = false) => {
    if (!sourceBytes) return;
    clearNotices();
    if (selectedPages.length === 0) {
      setErrorMsg('Selecciona al menos una hoja para crear el nuevo PDF.');
      return;
    }
    setBusyMessage('Creando PDF con las hojas seleccionadas...');
    try {
      const outBytes = await splitPdfByPages(sourceBytes, selectedPages);
      const finalName = splitFilename.trim().toLowerCase().endsWith('.pdf')
        ? splitFilename.trim()
        : `${splitFilename.trim() || 'PDF_Dividido'}.pdf`;

      if (openInEditorAfter) {
        await onOpenInEditor(outBytes, finalName);
      } else {
        downloadBlob(new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' }), finalName);
        setSuccessMsg(`Listo: "${finalName}" descargado con ${selectedPages.length} ${selectedPages.length === 1 ? 'hoja' : 'hojas'}.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al dividir el PDF.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleSplitEachToZip = async () => {
    if (!sourceBytes) return;
    clearNotices();
    if (selectedPages.length === 0) {
      setErrorMsg('Selecciona al menos una hoja para extraer.');
      return;
    }
    setBusyMessage('Extrayendo cada página por separado en un ZIP...');
    try {
      const zip = new JSZip();
      const base = baseNameWithoutPdf(sourceName);
      for (let i = 0; i < selectedPages.length; i++) {
        const pNum = selectedPages[i];
        setBusyMessage(`Extrayendo página ${pNum} (${i + 1}/${selectedPages.length})...`);
        const singleBytes = await splitPdfByPages(sourceBytes, [pNum]);
        const padded = String(pNum).padStart(String(sourcePages.length).length, '0');
        zip.file(`${base}_pagina_${padded}.pdf`, singleBytes);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `${base}_paginas_separadas.zip`);
      setSuccessMsg(`Se descargó el archivo ZIP con ${selectedPages.length} PDFs individuales.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error generando el archivo ZIP.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: PDF to PowerPoint ---
  const handleConvertToPpt = async () => {
    if (!sourceBytes) return;
    clearNotices();
    if (selectedPages.length === 0) {
      setErrorMsg('Selecciona al menos una página para exportar a PowerPoint.');
      return;
    }
    setBusyMessage('Preparando presentación de PowerPoint...');
    try {
      const blob = await pdfToPowerPoint(
        sourceBytes,
        selectedPages,
        {
          scale: pptScale,
          includeSpeakerNotes: pptIncludeNotes,
          title: baseNameWithoutPdf(sourceName),
        },
        (cur, total) => setBusyMessage(`Convirtiendo diapositiva ${cur} de ${total}...`)
      );
      const finalName = pptFilename.trim().toLowerCase().endsWith('.pptx')
        ? pptFilename.trim()
        : `${pptFilename.trim() || 'Presentacion'}.pptx`;
      downloadBlob(blob, finalName);
      setSuccessMsg(`Presentación "${finalName}" descargada con ${selectedPages.length} diapositivas.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo convertir el PDF a PowerPoint.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: PDF to JPG ---
  const handleConvertToJpg = async () => {
    if (!sourceBytes) return;
    clearNotices();
    if (selectedPages.length === 0) {
      setErrorMsg('Selecciona al menos una página para convertir a JPG.');
      return;
    }
    setBusyMessage('Renderizando páginas a JPG...');
    const results: RenderedJpgItem[] = [];
    try {
      for (let i = 0; i < selectedPages.length; i++) {
        const pNum = selectedPages[i];
        setBusyMessage(`Convirtiendo página ${pNum} a JPG (${i + 1}/${selectedPages.length})...`);
        const img = await renderPageToImageDataUrl(sourceBytes, pNum, 'jpeg', jpgScale, jpgQuality);
        results.push({
          pageNumber: pNum,
          dataUrl: img.dataUrl,
          pixelWidth: img.pixelWidth,
          pixelHeight: img.pixelHeight,
        });
      }
      setRenderedJpgs(results);
      setSuccessMsg(`${results.length} ${results.length === 1 ? 'imagen JPG generada' : 'imágenes JPG generadas'} correctamente.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error convirtiendo páginas a JPG.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDownloadAllJpgs = async () => {
    if (renderedJpgs.length === 0) return;
    const base = baseNameWithoutPdf(sourceName);
    if (renderedJpgs.length === 1) {
      const item = renderedJpgs[0];
      const blob = await fetch(item.dataUrl).then((r) => r.blob());
      downloadBlob(blob, `${base}_pagina_${item.pageNumber}.jpg`);
      return;
    }
    setBusyMessage('Empaquetando imágenes en ZIP...');
    try {
      const zip = new JSZip();
      for (const item of renderedJpgs) {
        const b64 = item.dataUrl.split(',')[1];
        const padded = String(item.pageNumber).padStart(String(sourcePages.length).length, '0');
        zip.file(`${base}_pagina_${padded}.jpg`, b64, { base64: true });
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, `${base}_imagenes_jpg.zip`);
      setSuccessMsg(`ZIP descargado con ${renderedJpgs.length} imágenes JPG.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error creando el ZIP de imágenes.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: JPG to PDF ---
  const handleAddImages = async (files: FileList | File[]) => {
    clearNotices();
    const list = Array.from(files);
    const valid = list.filter(
      (f) => ['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name)
    );
    if (valid.length === 0) {
      setErrorMsg('Selecciona imágenes en formato JPG, PNG o WebP.');
      return;
    }

    const newItems: (ImageToPdfItem & { id: string })[] = [];
    for (const file of valid) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(`Error leyendo ${file.name}`));
        reader.readAsDataURL(file);
      });
      newItems.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        dataUrl,
        rotation: 0,
      });
    }
    setImgItems((prev) => [...prev, ...newItems]);
  };

  const moveImageItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= imgItems.length) return;
    setImgItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const rotateImageItem = (id: string) => {
    setImgItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, rotation: ((item.rotation || 0) + 90) % 360 } : item))
    );
  };

  const removeImageItem = (id: string) => {
    setImgItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleBuildPdfFromImages = async (openInEditorAfter = false) => {
    clearNotices();
    if (imgItems.length === 0) {
      setErrorMsg('Agrega al menos una imagen JPG, PNG o WebP.');
      return;
    }
    setBusyMessage('Generando documento PDF desde las imágenes...');
    try {
      const bytes = await imagesToPdf(imgItems, imgOptions);
      const finalName = imgPdfName.trim().toLowerCase().endsWith('.pdf')
        ? imgPdfName.trim()
        : `${imgPdfName.trim() || 'Imagenes_Unidas'}.pdf`;

      if (openInEditorAfter) {
        await onOpenInEditor(bytes, finalName);
      } else {
        downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), finalName);
        setSuccessMsg(`PDF "${finalName}" descargado con ${imgItems.length} ${imgItems.length === 1 ? 'imagen' : 'imágenes'}.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error convirtiendo las imágenes a PDF.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: Translate PDF ---
  const handleRunTranslation = async () => {
    if (!sourceBytes) return;
    clearNotices();
    setTranslateRows([]);
    setBusyMessage('Extrayendo texto del PDF...');

    try {
      const pagesToTranslate =
        translateScope === 'current'
          ? [Math.min(sourcePages.length, Math.max(1, currentActivePageNumber || 1))]
          : sourcePages.map((p) => p.pageNumber);

      const collected: { pageNumber: number; nt: EditablePdfText }[] = [];
      for (const pNum of pagesToTranslate) {
        const lines = await extractPageNativeTexts(sourceBytes, pNum);
        for (const nt of lines) {
          if (nt.originalText.trim().length > 0) {
            collected.push({ pageNumber: pNum, nt });
          }
        }
      }

      if (collected.length === 0) {
        setErrorMsg('No se encontró texto editable en las páginas seleccionadas (puede ser un PDF escaneado solo con imágenes).');
        return;
      }

      const targetLabel = TARGET_LANGUAGES.find((l) => l.code === targetLang)?.label || targetLang;
      const BATCH_SIZE = 80;
      const translatedMap = new Map<string, string>();

      for (let start = 0; start < collected.length; start += BATCH_SIZE) {
        const chunk = collected.slice(start, start + BATCH_SIZE);
        setBusyMessage(
          `Traduciendo a ${targetLabel} (${Math.min(collected.length, start + chunk.length)}/${collected.length} bloques)...`
        );

        const response = await fetch('/api/pdf/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetLanguage: targetLang,
            items: chunk.map((c) => ({ id: c.nt.id, text: c.nt.originalText })),
          }),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data?.error || `Error del servidor (${response.status}) al traducir el PDF.`);
        }

        if (Array.isArray(data?.translations)) {
          for (const tr of data.translations) {
            if (tr?.id && typeof tr.translated === 'string') {
              translatedMap.set(tr.id, tr.translated);
            }
          }
        }
      }

      const rows: TranslateRow[] = collected.map((c) => ({
        id: c.nt.id,
        pageNumber: c.pageNumber,
        original: c.nt.originalText,
        translated: translatedMap.get(c.nt.id) ?? c.nt.originalText,
        meta: c.nt,
      }));

      setTranslateRows(rows);
      setSuccessMsg(`Traducción completada (${rows.length} bloques). Puedes revisar o ajustar el texto antes de generar el PDF.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo completar la traducción.');
    } finally {
      setBusyMessage(null);
    }
  };

  const buildTranslatedPdfBytes = async (): Promise<Uint8Array> => {
    if (!sourceBytes) throw new Error('No hay PDF cargado.');
    const annotationsByPage: Record<number, PageAnnotations> = {};

    for (const row of translateRows) {
      if (!annotationsByPage[row.pageNumber]) {
        annotationsByPage[row.pageNumber] = {
          texts: [],
          drawings: [],
          signatures: [],
          stamps: [],
          redactions: [],
          images: [],
          nativeTexts: [],
        };
      }

      // Gently auto-shrink font size if translated text is noticeably longer than original
      const origLen = Math.max(1, row.original.trim().length);
      const transLen = Math.max(1, row.translated.trim().length);
      let adjustedSize = row.meta.fontSize || 11;
      if (transLen > origLen * 1.18) {
        const ratio = origLen / transLen;
        adjustedSize = Math.max(6, Number((adjustedSize * Math.max(0.68, ratio * 1.08)).toFixed(1)));
      }

      annotationsByPage[row.pageNumber].nativeTexts!.push({
        ...row.meta,
        currentText: row.translated,
        fontSize: adjustedSize,
        isModified: row.translated !== row.original,
        bgColor: row.meta.bgColor && row.meta.bgColor !== 'transparent' ? row.meta.bgColor : '#ffffff',
      });
    }

    return await exportEditedPdf(sourceBytes, sourcePages, annotationsByPage);
  };

  const handleExportTranslatedPdf = async (openInEditorAfter = false) => {
    if (translateRows.length === 0 || !sourceBytes) return;
    clearNotices();
    setBusyMessage('Generando PDF traducido...');
    try {
      const bytes = await buildTranslatedPdfBytes();
      const finalName = `${baseNameWithoutPdf(sourceName)}_${targetLang.toUpperCase()}.pdf`;
      if (openInEditorAfter) {
        await onOpenInEditor(bytes, finalName);
      } else {
        downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), finalName);
        setSuccessMsg(`PDF traducido "${finalName}" descargado con éxito.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error generando el PDF traducido.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleCopyTranslatedText = async () => {
    const fullText = translateRows.map((r) => r.translated).join('\n');
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedTranslation(true);
      setTimeout(() => setCopiedTranslation(false), 2000);
    } catch {
      setErrorMsg('No se pudo copiar al portapapeles.');
    }
  };

  // --- ACTION: Watermark ---
  const handleApplyWatermark = async (openInEditorAfter = false) => {
    if (!sourceBytes) return;
    clearNotices();
    if (!watermarkConfig.text.trim()) {
      setErrorMsg('Escribe el texto que quieres usar como marca de agua.');
      return;
    }
    setBusyMessage('Aplicando marca de agua al PDF...');
    try {
      const target = selectedPages.length > 0 ? selectedPages : sourcePages.map((p) => p.pageNumber);
      const outBytes = await applyWatermarkToPdf(sourceBytes, target, watermarkConfig);
      const finalName = `${baseNameWithoutPdf(sourceName)}_marca_agua.pdf`;
      if (openInEditorAfter) {
        await onOpenInEditor(outBytes, finalName);
      } else {
        downloadBlob(new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' }), finalName);
        setSuccessMsg(`Marca de agua aplicada y descargada como "${finalName}".`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error aplicando la marca de agua.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: Compress PDF ---
  const handleCompressPdf = async () => {
    if (!sourceBytes) return;
    clearNotices();
    setCompressResult(null);
    const presetMap = {
      extreme: { scale: 1.0, quality: 0.48 },
      balanced: { scale: 1.35, quality: 0.68 },
      high: { scale: 1.7, quality: 0.84 },
    };
    setBusyMessage('Comprimiendo páginas del PDF...');
    try {
      const res = await compressPdf(sourceBytes, presetMap[compressPreset], (cur, total) => {
        setBusyMessage(`Optimizando página ${cur} de ${total}...`);
      });
      setCompressResult(res);
      const savedPct = Math.round((1 - res.compressedSize / Math.max(1, res.originalSize)) * 100);
      if (savedPct > 0) {
        setSuccessMsg(`PDF comprimido: se redujo un ${savedPct}% (${formatBytes(res.originalSize)} → ${formatBytes(res.compressedSize)}).`);
      } else {
        setSuccessMsg('Compresión completada. Este PDF ya era muy ligero, así que el tamaño final quedó similar o mayor.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error comprimiendo el PDF.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: Organize / Rotate ---
  const rotatePlanItem = (id: string, delta: number) => {
    setOrganizePlan((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, rotation: ((item.rotation + delta) % 360 + 360) % 360 } : item
      )
    );
  };

  const rotateAllPlan = (delta: number) => {
    setOrganizePlan((prev) =>
      prev.map((item) => ({
        ...item,
        rotation: ((item.rotation + delta) % 360 + 360) % 360,
      }))
    );
  };

  const movePlanItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= organizePlan.length) return;
    setOrganizePlan((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const duplicatePlanItem = (idx: number) => {
    setOrganizePlan((prev) => {
      const item = prev[idx];
      const copy = [...prev];
      copy.splice(idx + 1, 0, {
        id: `org-dup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        pageNumber: item.pageNumber,
        rotation: item.rotation,
      });
      return copy;
    });
  };

  const removePlanItem = (id: string) => {
    if (organizePlan.length <= 1) return;
    setOrganizePlan((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSaveOrganizedPdf = async (openInEditorAfter = false) => {
    if (!sourceBytes || organizePlan.length === 0) return;
    clearNotices();
    setBusyMessage('Aplicando nuevo orden y rotación...');
    try {
      const outBytes = await organizePdfPages(
        sourceBytes,
        organizePlan.map((i) => ({ pageNumber: i.pageNumber, rotation: i.rotation }))
      );
      const finalName = `${baseNameWithoutPdf(sourceName)}_organizado.pdf`;
      if (openInEditorAfter) {
        await onOpenInEditor(outBytes, finalName);
      } else {
        downloadBlob(new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' }), finalName);
        setSuccessMsg(`PDF reorganizado descargado as "${finalName}".`.replace(' as ', ' como '));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error reorganizando las páginas.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: Extract Text ---
  const handleExtractText = async () => {
    if (!sourceBytes) return;
    clearNotices();
    setBusyMessage('Extrayendo texto del PDF...');
    try {
      const target = selectedPages.length > 0 ? selectedPages : sourcePages.map((p) => p.pageNumber);
      const text = await extractPdfText(sourceBytes, target);
      if (!text.trim()) {
        setErrorMsg('No se encontró texto seleccionable en las hojas elegidas.');
        setExtractedText('');
      } else {
        setExtractedText(text);
        setSuccessMsg(`Texto extraído de ${target.length} ${target.length === 1 ? 'página' : 'páginas'}.`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error extrayendo texto.');
    } finally {
      setBusyMessage(null);
    }
  };

  // --- ACTION: Metadata ---
  const handleSaveMetadata = async (scrubAll = false) => {
    if (!sourceBytes) return;
    clearNotices();
    setBusyMessage(scrubAll ? 'Limpiando metadatos privados...' : 'Guardando metadatos en el PDF...');
    try {
      const payload = scrubAll
        ? { title: '', author: '', subject: '', keywords: '', creator: '', producer: '' }
        : metaDraft;
      const outBytes = await updatePdfMetadata(sourceBytes, payload);
      const finalName = `${baseNameWithoutPdf(sourceName)}_${scrubAll ? 'sin_metadatos' : 'propiedades'}.pdf`;
      downloadBlob(new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' }), finalName);
      if (scrubAll) {
        setMetaDraft(payload);
      }
      setSuccessMsg(
        scrubAll
          ? `Se eliminaron los metadatos y se descargó "${finalName}".`
          : `Metadatos actualizados y descargados en "${finalName}".`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error actualizando metadatos.');
    } finally {
      setBusyMessage(null);
    }
  };

  const tabs: { id: ToolsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'split', label: 'Dividir PDF', icon: <Scissors className="w-3.5 h-3.5" /> },
    { id: 'organize', label: 'Rotar y Ordenar', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
    { id: 'watermark', label: 'Marca de agua', icon: <Droplets className="w-3.5 h-3.5" /> },
    { id: 'compress', label: 'Comprimir', icon: <Minimize2 className="w-3.5 h-3.5" /> },
    { id: 'pdf_to_ppt', label: 'PDF a PowerPoint', icon: <Presentation className="w-3.5 h-3.5" /> },
    { id: 'pdf_to_jpg', label: 'PDF a JPG', icon: <FileImage className="w-3.5 h-3.5" /> },
    { id: 'jpg_to_pdf', label: 'JPG a PDF', icon: <ImagePlus className="w-3.5 h-3.5" /> },
    { id: 'extract_text', label: 'Extraer texto', icon: <FileCode2 className="w-3.5 h-3.5" /> },
    { id: 'metadata', label: 'Metadatos', icon: <Info className="w-3.5 h-3.5" /> },
    { id: 'translate', label: 'Traducir PDF', icon: <Languages className="w-3.5 h-3.5" /> },
    { id: 'manga_translate', label: 'Traducir Manga', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'xml_to_pdf', label: 'XML a PDF', icon: <FileCode className="w-3.5 h-3.5" /> },
    { id: 'ebook_comic', label: 'eBooks y Cómics', icon: <BookMarked className="w-3.5 h-3.5" /> },
  ];

  const needsSourcePdf =
    activeTab !== 'jpg_to_pdf' &&
    activeTab !== 'manga_translate' &&
    activeTab !== 'xml_to_pdf' &&
    activeTab !== 'ebook_comic';
  const showSharedPageSelector =
    needsSourcePdf &&
    !!sourceBytes &&
    (activeTab === 'split' ||
      activeTab === 'pdf_to_ppt' ||
      activeTab === 'pdf_to_jpg' ||
      activeTab === 'watermark' ||
      activeTab === 'extract_text');

  return (
    <div className="flex-1 flex flex-col matrix-grid-bg text-slate-100 overflow-hidden">
      {/* Hidden pickers */}
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) {
            handlePdfUpload(e.target.files[0]);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={imgInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleAddImages(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Sub-navigation bar */}
      <div className="bg-[#051008] border-b border-emerald-500/20 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                onTabChange(t.id);
                clearNotices();
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                activeTab === t.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-100 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {needsSourcePdf && (
          <div className="flex items-center gap-2">
            {currentPdfBytes && (
              <button
                type="button"
                onClick={handleUseCurrentEditorDoc}
                disabled={loadingPdf}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-700/60 transition-colors"
                title="Usar el PDF actualmente abierto en el editor (incluye tus cambios)"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Usar PDF abierto ({currentPageCount} págs)</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              disabled={loadingPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
              <span>{sourceBytes ? 'Cambiar PDF' : 'Subir PDF'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Banners */}
      {busyMessage && (
        <div className="bg-indigo-950/90 border-b border-indigo-800 px-6 py-2 flex items-center gap-2.5 text-xs text-indigo-200 shrink-0">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-400 shrink-0" />
          <span>{busyMessage}</span>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-950/90 border-b border-emerald-800 px-6 py-2 flex items-center justify-between text-xs text-emerald-200 shrink-0">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-400 hover:text-white">
            Cerrar
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="bg-rose-950/90 border-b border-rose-800 px-6 py-2 flex items-center justify-between text-xs text-rose-200 shrink-0">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-400 hover:text-white">
            Cerrar
          </button>
        </div>
      )}

      {/* Main content area */}
      <div className="flex-1 overflow-auto p-6">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Upload prompt if PDF-based tab has no PDF loaded yet */}
          {needsSourcePdf && !sourceBytes && (
            <div
              onClick={() => pdfInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.[0]) handlePdfUpload(e.dataTransfer.files[0]);
              }}
              className="border-2 border-dashed border-indigo-500/40 hover:border-indigo-400 bg-slate-900/70 rounded-2xl p-12 flex flex-col items-center justify-center text-center cursor-pointer transition-all"
            >
              {loadingPdf ? (
                <>
                  <Loader2 className="w-10 h-10 text-indigo-400 animate-spin mb-3" />
                  <p className="text-sm font-semibold text-white">Cargando páginas del PDF...</p>
                </>
              ) : (
                <>
                  <div className="w-14 h-14 rounded-full bg-indigo-950 border border-indigo-700/60 flex items-center justify-center text-indigo-400 mb-4">
                    <Upload className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg font-bold text-white mb-1">Sube un PDF para continuar</h2>
                  <p className="text-xs text-slate-400 max-w-md mb-4">
                    Haz clic o arrastra tu archivo aquí. También puedes usar el documento que tengas abierto en el Editor.
                  </p>
                  <span className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white">
                    Seleccionar PDF
                  </span>
                </>
              )}
            </div>
          )}

          {/* Shared Page Selector Grid for split / pdf_to_ppt / pdf_to_jpg / watermark / extract_text */}
          {showSharedPageSelector && (
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <span className="truncate max-w-md" title={sourceName}>{sourceName}</span>
                    <span className="text-xs font-mono text-indigo-300 bg-indigo-950/60 border border-indigo-800/60 px-2 py-0.5 rounded">
                      {selectedPages.length} / {sourcePages.length} elegidas
                    </span>
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Haz clic en cada hoja o escribe un rango (ej. <span className="font-mono text-slate-300">1-3, 5, 7-9</span>).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={rangeInput}
                    onChange={(e) => applyRangeText(e.target.value)}
                    placeholder="1-3, 5"
                    className="w-32 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-mono text-white outline-none focus:border-indigo-500"
                  />
                  {[
                    { id: 'all', label: 'Todas' },
                    { id: 'none', label: 'Ninguna' },
                    { id: 'invert', label: 'Invertir' },
                    { id: 'odd', label: 'Impares' },
                    { id: 'even', label: 'Pares' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectPreset(p.id as any)}
                      className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Thumbnails Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3 max-h-[340px] overflow-y-auto p-1">
                {sourcePages.map((pg) => {
                  const isSelected = selectedPages.includes(pg.pageNumber);
                  return (
                    <button
                      key={pg.pageNumber}
                      type="button"
                      onClick={() => togglePage(pg.pageNumber)}
                      className={`group relative rounded-xl border-2 p-2 transition-all flex flex-col items-center gap-1.5 ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-950/40 shadow-md shadow-indigo-950/50'
                          : 'border-slate-800 bg-slate-950/60 opacity-60 hover:opacity-95 hover:border-slate-600'
                      }`}
                    >
                      <div className="w-full aspect-[3/4] bg-white rounded overflow-hidden flex items-center justify-center">
                        {sourceThumbs[pg.pageNumber] ? (
                          <img
                            src={sourceThumbs[pg.pageNumber]}
                            alt={`Página ${pg.pageNumber}`}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400">Pág. {pg.pageNumber}</span>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-200">
                        Hoja {pg.pageNumber}
                      </span>
                      <div
                        className={`absolute top-2 right-2 w-5 h-5 rounded-full flex items-center justify-center border ${
                          isSelected
                            ? 'bg-indigo-600 border-indigo-300 text-white'
                            : 'bg-slate-900/80 border-slate-600 text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 1: SPLIT PDF */}
          {activeTab === 'split' && sourceBytes && (
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-end justify-between gap-4">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nombre del archivo resultante:
                </label>
                <input
                  type="text"
                  value={splitFilename}
                  onChange={(e) => setSplitFilename(e.target.value)}
                  className="w-full max-w-sm bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-indigo-500 outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={selectedPages.length === 0 || !!busyMessage}
                  onClick={handleSplitEachToZip}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white disabled:opacity-40"
                >
                  <Archive className="w-3.5 h-3.5 text-amber-400" />
                  <span>Extraer cada hoja (.ZIP)</span>
                </button>
                <button
                  type="button"
                  disabled={selectedPages.length === 0 || !!busyMessage}
                  onClick={() => handleSplitDownload(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Abrir en el Editor</span>
                </button>
                <button
                  type="button"
                  disabled={selectedPages.length === 0 || !!busyMessage}
                  onClick={() => handleSplitDownload(false)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar PDF con hojas elegidas</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: PDF TO POWERPOINT */}
          {activeTab === 'pdf_to_ppt' && sourceBytes && (
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nombre del archivo .pptx:
                  </label>
                  <input
                    type="text"
                    value={pptFilename}
                    onChange={(e) => setPptFilename(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Calidad de las diapositivas:
                  </label>
                  <select
                    value={pptScale}
                    onChange={(e) => setPptScale(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-indigo-500 outline-none"
                  >
                    <option value={1.4}>Estándar (archivo más ligero)</option>
                    <option value={1.8}>Alta calidad (recomendada)</option>
                    <option value={2.2}>Ultra nítida (más pesada)</option>
                  </select>
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={pptIncludeNotes}
                      onChange={(e) => setPptIncludeNotes(e.target.checked)}
                      className="rounded border-slate-600 bg-slate-950 accent-indigo-500"
                    />
                    <span>Incluir texto en notas del orador</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={selectedPages.length === 0 || !!busyMessage}
                  onClick={handleConvertToPpt}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 shadow-sm"
                >
                  <Presentation className="w-4 h-4" />
                  <span>Descargar PowerPoint (.PPTX)</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: PDF TO JPG */}
          {activeTab === 'pdf_to_jpg' && sourceBytes && (
            <div className="space-y-4">
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Resolución:</label>
                    <select
                      value={jpgScale}
                      onChange={(e) => setJpgScale(Number(e.target.value))}
                      className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                    >
                      <option value={1.5}>Estándar (1.5×)</option>
                      <option value={2}>Alta (2×)</option>
                      <option value={2.6}>Muy alta (2.6×)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Calidad JPG:</label>
                    <select
                      value={jpgQuality}
                      onChange={(e) => setJpgQuality(Number(e.target.value))}
                      className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                    >
                      <option value={0.82}>Media (82%)</option>
                      <option value={0.92}>Alta (92%)</option>
                      <option value={0.98}>Máxima (98%)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={selectedPages.length === 0 || !!busyMessage}
                    onClick={handleConvertToJpg}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                  >
                    <FileImage className="w-3.5 h-3.5" />
                    <span>Convertir {selectedPages.length} {selectedPages.length === 1 ? 'hoja' : 'hojas'} a JPG</span>
                  </button>
                  {renderedJpgs.length > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadAllJpgs}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {renderedJpgs.length === 1 ? 'Descargar JPG' : `Descargar todas (.ZIP)`}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {renderedJpgs.length > 0 && (
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5">
                  <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-3">
                    Imágenes generadas
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                    {renderedJpgs.map((item) => (
                      <div
                        key={item.pageNumber}
                        className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex flex-col gap-2"
                      >
                        <div className="aspect-[3/4] bg-white rounded overflow-hidden">
                          <img
                            src={item.dataUrl}
                            alt={`Página ${item.pageNumber}`}
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-300 font-medium">
                            Pág. {item.pageNumber}
                          </span>
                          <span className="text-slate-500 font-mono text-[10px]">
                            {item.pixelWidth}×{item.pixelHeight}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const blob = await fetch(item.dataUrl).then((r) => r.blob());
                            downloadBlob(
                              blob,
                              `${baseNameWithoutPdf(sourceName)}_pagina_${item.pageNumber}.jpg`
                            );
                          }}
                          className="w-full py-1.5 rounded-md bg-slate-800 hover:bg-indigo-600 text-xs font-medium text-white flex items-center justify-center gap-1 transition-colors"
                        >
                          <Download className="w-3 h-3" />
                          <span>Descargar JPG</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: JPG TO PDF */}
          {activeTab === 'jpg_to_pdf' && (
            <div className="space-y-5">
              <div
                onClick={() => imgInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    handleAddImages(e.dataTransfer.files);
                  }
                }}
                className="border-2 border-dashed border-indigo-500/40 hover:border-indigo-400 bg-slate-900/70 rounded-2xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors"
              >
                <ImagePlus className="w-8 h-8 text-indigo-400 mb-2" />
                <p className="text-sm font-bold text-white">Agrega imágenes JPG, PNG o WebP</p>
                <p className="text-xs text-slate-400 mt-1">
                  Arrastra varias imágenes aquí o haz clic para seleccionarlas. Luego podrás ordenarlas y girarlas.
                </p>
              </div>

              {imgItems.length > 0 && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                    {imgItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="bg-slate-900 border border-slate-800 rounded-xl p-2 flex flex-col gap-2"
                      >
                        <div className="aspect-[3/4] bg-slate-950 rounded overflow-hidden flex items-center justify-center">
                          <img
                            src={item.dataUrl}
                            alt={item.name}
                            className="w-full h-full object-contain transition-transform"
                            style={{ transform: `rotate(${item.rotation || 0}deg)` }}
                          />
                        </div>
                        <p className="text-[10px] text-slate-300 truncate" title={item.name}>
                          {idx + 1}. {item.name}
                        </p>
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveImageItem(idx, -1)}
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30"
                            title="Mover antes"
                          >
                            <ArrowLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === imgItems.length - 1}
                            onClick={() => moveImageItem(idx, 1)}
                            className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30"
                            title="Mover después"
                          >
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => rotateImageItem(item.id)}
                            className="p-1 rounded bg-slate-800 hover:bg-indigo-600"
                            title="Rotar 90°"
                          >
                            <RotateCw className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeImageItem(item.id)}
                            className="p-1 rounded bg-slate-800 hover:bg-rose-600"
                            title="Quitar"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Tamaño de hoja:</label>
                        <select
                          value={imgOptions.pageSize}
                          onChange={(e) =>
                            setImgOptions((prev) => ({
                              ...prev,
                              pageSize: e.target.value as ImageToPdfOptions['pageSize'],
                            }))
                          }
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                        >
                          <option value="a4">A4</option>
                          <option value="letter">Carta (Letter)</option>
                          <option value="fit">Ajustar a cada imagen</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Orientación:</label>
                        <select
                          value={imgOptions.orientation}
                          disabled={imgOptions.pageSize === 'fit'}
                          onChange={(e) =>
                            setImgOptions((prev) => ({
                              ...prev,
                              orientation: e.target.value as ImageToPdfOptions['orientation'],
                            }))
                          }
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white disabled:opacity-40"
                        >
                          <option value="auto">Automática</option>
                          <option value="portrait">Vertical</option>
                          <option value="landscape">Horizontal</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Márgenes:</label>
                        <select
                          value={imgOptions.margin}
                          onChange={(e) =>
                            setImgOptions((prev) => ({
                              ...prev,
                              margin: e.target.value as ImageToPdfOptions['margin'],
                            }))
                          }
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                        >
                          <option value="none">Sin márgenes</option>
                          <option value="small">Pequeño</option>
                          <option value="normal">Normal</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Nombre del PDF:</label>
                        <input
                          type="text"
                          value={imgPdfName}
                          onChange={(e) => setImgPdfName(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setImgItems([])}
                        className="px-3 py-2 text-xs text-slate-400 hover:text-rose-400"
                      >
                        Limpiar lista
                      </button>
                      <button
                        type="button"
                        disabled={!!busyMessage}
                        onClick={() => handleBuildPdfFromImages(true)}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Abrir en el Editor</span>
                      </button>
                      <button
                        type="button"
                        disabled={!!busyMessage}
                        onClick={() => handleBuildPdfFromImages(false)}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Descargar PDF</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 5: TRANSLATE PDF */}
          {activeTab === 'translate' && sourceBytes && (
            <div className="space-y-4">
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Idioma de destino:
                    </label>
                    <select
                      value={targetLang}
                      onChange={(e) => setTargetLang(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white min-w-[180px]"
                    >
                      {TARGET_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Alcance:</label>
                    <select
                      value={translateScope}
                      onChange={(e) => setTranslateScope(e.target.value as 'current' | 'all')}
                      className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                    >
                      <option value="all">Todo el documento ({sourcePages.length} págs.)</option>
                      <option value="current">
                        Solo página actual ({Math.min(sourcePages.length, Math.max(1, currentActivePageNumber || 1))})
                      </option>
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!!busyMessage}
                  onClick={handleRunTranslation}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 shadow-sm"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Traducir PDF</span>
                </button>
              </div>

              {translateRows.length > 0 && (
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-white">Revisión de traducción</h3>
                      <p className="text-[11px] text-slate-400">
                        Puedes ajustar cualquier línea antes de aplicarla directamente sobre el PDF.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyTranslatedText}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                      >
                        {copiedTranslation ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedTranslation ? 'Copiado' : 'Copiar texto'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!!busyMessage}
                        onClick={() => handleExportTranslatedPdf(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>Abrir traducido en Editor</span>
                      </button>
                      <button
                        type="button"
                        disabled={!!busyMessage}
                        onClick={() => handleExportTranslatedPdf(false)}
                        className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Descargar PDF Traducido</span>
                      </button>
                    </div>
                  </div>

                  <div className="max-h-[420px] overflow-y-auto border border-slate-800 rounded-xl divide-y divide-slate-800">
                    {translateRows.map((row, idx) => (
                      <div key={row.id} className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3 bg-slate-950/60 items-center">
                        <div className="md:col-span-1 text-[10px] font-mono text-slate-500">
                          Pág. {row.pageNumber}
                        </div>
                        <div className="md:col-span-5 text-xs text-slate-300 leading-snug">
                          {row.original}
                        </div>
                        <div className="md:col-span-6">
                          <input
                            type="text"
                            value={row.translated}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTranslateRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, translated: val } : r))
                              );
                            }}
                            className="w-full bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: WATERMARK */}
          {activeTab === 'watermark' && sourceBytes && (
            <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Texto de la marca de agua:</label>
                    <input
                      type="text"
                      value={watermarkConfig.text}
                      onChange={(e) => setWatermarkConfig((prev) => ({ ...prev, text: e.target.value }))}
                      placeholder="CONFIDENCIAL / COPIA"
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-indigo-400 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">Ubicación:</label>
                    <select
                      value={watermarkConfig.position}
                      onChange={(e) =>
                        setWatermarkConfig((prev) => ({
                          ...prev,
                          position: e.target.value as WatermarkPosition,
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                    >
                      <option value="diagonal">Diagonal centrada</option>
                      <option value="tile">Mosaico (toda la hoja)</option>
                      <option value="center">Centro horizontal</option>
                      <option value="top">Encabezado superior</option>
                      <option value="bottom">Pie inferior</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                      <span>Opacidad</span>
                      <span className="font-mono text-indigo-400">{Math.round(watermarkConfig.opacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={0.95}
                      step={0.05}
                      value={watermarkConfig.opacity}
                      onChange={(e) => setWatermarkConfig((prev) => ({ ...prev, opacity: Number(e.target.value) }))}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                      <span>Tamaño</span>
                      <span className="font-mono text-indigo-400">{watermarkConfig.fontSize} pt</span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={96}
                      value={watermarkConfig.fontSize}
                      onChange={(e) => setWatermarkConfig((prev) => ({ ...prev, fontSize: Number(e.target.value) }))}
                      className="w-full accent-indigo-500"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                      <span>Ángulo</span>
                      <span className="font-mono text-indigo-400">{watermarkConfig.angle}°</span>
                    </div>
                    <input
                      type="range"
                      min={-60}
                      max={60}
                      value={watermarkConfig.angle}
                      disabled={watermarkConfig.position === 'center' || watermarkConfig.position === 'top' || watermarkConfig.position === 'bottom'}
                      onChange={(e) => setWatermarkConfig((prev) => ({ ...prev, angle: Number(e.target.value) }))}
                      className="w-full accent-indigo-500 disabled:opacity-40"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Color:</span>
                    {['#0a8f45', '#dc2626', '#2563eb', '#334155', '#000000'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setWatermarkConfig((prev) => ({ ...prev, color: c }))}
                        className={`w-5 h-5 rounded-full border ${
                          watermarkConfig.color.toLowerCase() === c ? 'ring-2 ring-indigo-400 border-white' : 'border-slate-600'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={watermarkConfig.color}
                      onChange={(e) => setWatermarkConfig((prev) => ({ ...prev, color: e.target.value }))}
                      className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!!busyMessage || !watermarkConfig.text.trim()}
                      onClick={() => handleApplyWatermark(true)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white disabled:opacity-40"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Abrir en el Editor</span>
                    </button>
                    <button
                      type="button"
                      disabled={!!busyMessage || !watermarkConfig.text.trim()}
                      onClick={() => handleApplyWatermark(false)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Aplicar y Descargar</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Mini Preview */}
              <div className="lg:col-span-4 flex flex-col items-center justify-center">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-2">Vista previa</span>
                <div className="w-40 h-52 bg-white rounded-md border border-slate-600 shadow-lg relative overflow-hidden p-4 flex flex-col justify-center gap-2.5">
                  <div className="h-2 w-2/3 bg-neutral-200 rounded" />
                  <div className="h-1.5 w-full bg-neutral-200 rounded" />
                  <div className="h-1.5 w-5/6 bg-neutral-200 rounded" />
                  <div className="h-1.5 w-full bg-neutral-200 rounded" />
                  <div className="h-1.5 w-3/4 bg-neutral-200 rounded" />
                  <div
                    className={`absolute inset-0 flex pointer-events-none px-2 ${
                      watermarkConfig.position === 'top'
                        ? 'items-start justify-center pt-4'
                        : watermarkConfig.position === 'bottom'
                        ? 'items-end justify-center pb-4'
                        : 'items-center justify-center'
                    }`}
                  >
                    <span
                      className="font-bold uppercase text-center leading-tight select-none"
                      style={{
                        color: watermarkConfig.color,
                        opacity: watermarkConfig.opacity,
                        fontSize: `${Math.max(10, Math.min(26, Math.round(watermarkConfig.fontSize * 0.36)))}px`,
                        transform:
                          watermarkConfig.position === 'diagonal' || watermarkConfig.position === 'tile'
                            ? `rotate(${-watermarkConfig.angle}deg)`
                            : 'none',
                      }}
                    >
                      {watermarkConfig.text || 'MARCA'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: COMPRESS PDF */}
          {activeTab === 'compress' && sourceBytes && (
            <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-6 space-y-5">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Minimize2 className="w-4 h-4 text-indigo-400" />
                  <span>Comprimir PDF — {sourceName}</span>
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Tamaño actual: <span className="font-mono text-indigo-300">{formatBytes(sourceBytes.byteLength)}</span> · {sourcePages.length} páginas. Ideal para reducir PDFs pesados o escaneados antes de enviarlos por correo.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  {
                    id: 'extreme' as const,
                    title: 'Ligero / Correo',
                    desc: 'Máxima reducción para adjuntar por email o WhatsApp.',
                    badge: '1.0× · 48%',
                  },
                  {
                    id: 'balanced' as const,
                    title: 'Equilibrado',
                    desc: 'Buen balance entre peso reducido y nitidez de lectura.',
                    badge: '1.35× · 68%',
                  },
                  {
                    id: 'high' as const,
                    title: 'Alta calidad',
                    desc: 'Mantiene gran detalle visual reduciendo exceso de peso.',
                    badge: '1.7× · 84%',
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCompressPreset(opt.id)}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      compressPreset === opt.id
                        ? 'border-indigo-400 bg-indigo-950/40 matrix-glow'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-white">{opt.title}</span>
                      <span className="text-[10px] font-mono text-indigo-300 bg-indigo-950 px-1.5 py-0.5 rounded border border-indigo-800">
                        {opt.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">{opt.desc}</p>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                <p className="text-[11px] text-slate-500">
                  Nota: la compresión optimiza cada hoja como imagen, por lo que no se recomienda si necesitas seguir editando texto vectorial después.
                </p>
                <button
                  type="button"
                  disabled={!!busyMessage}
                  onClick={handleCompressPdf}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                >
                  <Minimize2 className="w-4 h-4" />
                  <span>Comprimir PDF ahora</span>
                </button>
              </div>

              {compressResult && (
                <div className="bg-slate-950 border border-indigo-700/60 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-6 text-xs">
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Original</span>
                      <span className="font-mono font-bold text-slate-200">{formatBytes(compressResult.originalSize)}</span>
                    </div>
                    <ArrowRight className="w-4 h-4 text-indigo-400" />
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Comprimido</span>
                      <span className="font-mono font-bold text-indigo-300">{formatBytes(compressResult.compressedSize)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 block">Resultado</span>
                      <span className="font-mono font-bold text-white">
                        {compressResult.compressedSize < compressResult.originalSize
                          ? `-${Math.round((1 - compressResult.compressedSize / Math.max(1, compressResult.originalSize)) * 100)}% menos`
                          : 'Sin reducción'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const finalName = `${baseNameWithoutPdf(sourceName)}_comprimido.pdf`;
                      downloadBlob(
                        new Blob([new Uint8Array(compressResult.bytes)], { type: 'application/pdf' }),
                        finalName
                      );
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar PDF comprimido</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 8: ORGANIZE / ROTATE */}
          {activeTab === 'organize' && sourceBytes && (
            <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">Rotar, reordenar y duplicar páginas</h2>
                  <p className="text-[11px] text-slate-400">
                    Ajusta la orientación o el orden de cada hoja antes de guardar el nuevo documento.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => rotateAllPlan(-90)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Todas -90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => rotateAllPlan(90)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>Todas +90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrganizePlan((prev) => [...prev].reverse())}
                    className="px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200"
                  >
                    Invertir orden
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setOrganizePlan(
                        sourcePages.map((p, idx) => ({ id: `org-reset-${p.pageNumber}-${idx}`, pageNumber: p.pageNumber, rotation: 0 }))
                      )
                    }
                    className="px-2.5 py-1.5 rounded-md bg-slate-950 border border-slate-700 hover:border-indigo-500 text-[11px] text-slate-300"
                  >
                    Restablecer
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3 max-h-[400px] overflow-y-auto p-1">
                {organizePlan.map((item, idx) => (
                  <div
                    key={item.id}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-2 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span>#{idx + 1} (orig. {item.pageNumber})</span>
                      {item.rotation !== 0 && <span className="text-indigo-400">{item.rotation}°</span>}
                    </div>
                    <div className="w-full aspect-[3/4] bg-white rounded overflow-hidden flex items-center justify-center">
                      {sourceThumbs[item.pageNumber] ? (
                        <img
                          src={sourceThumbs[item.pageNumber]}
                          alt={`Página ${item.pageNumber}`}
                          className="w-full h-full object-contain transition-transform"
                          style={{ transform: `rotate(${item.rotation}deg)` }}
                        />
                      ) : (
                        <span className="text-[10px] text-neutral-500">Pág. {item.pageNumber}</span>
                      )}
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePlanItem(idx, -1)}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 flex items-center justify-center disabled:opacity-30"
                        title="Mover antes"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === organizePlan.length - 1}
                        onClick={() => movePlanItem(idx, 1)}
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 flex items-center justify-center disabled:opacity-30"
                        title="Mover después"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => rotatePlanItem(item.id, 90)}
                        className="p-1 rounded bg-slate-800 hover:bg-indigo-600 flex items-center justify-center"
                        title="Girar +90°"
                      >
                        <RotateCw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicatePlanItem(idx)}
                        className="p-1 rounded bg-slate-800 hover:bg-indigo-600 flex items-center justify-center"
                        title="Duplicar"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={organizePlan.length <= 1}
                        onClick={() => removePlanItem(item.id)}
                        className="p-1 rounded bg-slate-800 hover:bg-rose-600 flex items-center justify-center disabled:opacity-30"
                        title="Eliminar"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  disabled={!!busyMessage}
                  onClick={() => handleSaveOrganizedPdf(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white disabled:opacity-40"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Abrir en el Editor</span>
                </button>
                <button
                  type="button"
                  disabled={!!busyMessage}
                  onClick={() => handleSaveOrganizedPdf(false)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar PDF organizado</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 9: EXTRACT TEXT */}
          {activeTab === 'extract_text' && sourceBytes && (
            <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">Extraer texto plano del PDF</h2>
                  <p className="text-[11px] text-slate-400">
                    Obtén el contenido textual de las páginas seleccionadas para copiarlo o guardarlo como .TXT o .MD.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!!busyMessage || selectedPages.length === 0}
                    onClick={handleExtractText}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    <span>Extraer texto</span>
                  </button>
                  {extractedText && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(extractedText);
                          setCopiedExtracted(true);
                          setTimeout(() => setCopiedExtracted(false), 2000);
                        }}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                      >
                        {copiedExtracted ? <Check className="w-3.5 h-3.5 text-indigo-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedExtracted ? 'Copiado' : 'Copiar'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(
                            new Blob([extractedText], { type: 'text/plain;charset=utf-8' }),
                            `${baseNameWithoutPdf(sourceName)}.txt`
                          )
                        }
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.TXT</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(
                            new Blob([extractedText], { type: 'text/markdown;charset=utf-8' }),
                            `${baseNameWithoutPdf(sourceName)}.md`
                          )
                        }
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.MD</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {extractedText && (
                <div className="space-y-2">
                  <div className="flex items-center gap-4 text-[11px] font-mono text-indigo-300">
                    <span>{extractedText.trim().split(/\s+/).filter(Boolean).length} palabras</span>
                    <span>{extractedText.length} caracteres</span>
                  </div>
                  <textarea
                    readOnly
                    value={extractedText}
                    className="w-full h-72 bg-slate-950 border border-slate-800 rounded-xl p-4 text-xs font-mono text-emerald-100 leading-relaxed outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 10: METADATA */}
          {activeTab === 'metadata' && sourceBytes && (
            <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    <Info className="w-4 h-4 text-indigo-400" />
                    <span>Propiedades y Metadatos del PDF</span>
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Edita la información interna del archivo o límpiala por completo antes de compartirlo.
                  </p>
                </div>
                {metaInfo && (
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-indigo-300 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
                    <span>{metaInfo.pageCount} págs</span>
                    <span>·</span>
                    <span>{formatBytes(metaInfo.sizeBytes)}</span>
                    <span>·</span>
                    <span>{metaInfo.firstPageSize}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  { key: 'title', label: 'Título del documento', placeholder: 'Ej: Contrato de Servicios 2026' },
                  { key: 'author', label: 'Autor', placeholder: 'Ej: Lunaider Studio' },
                  { key: 'subject', label: 'Asunto', placeholder: 'Ej: Acuerdo comercial' },
                  { key: 'keywords', label: 'Palabras clave (separadas por comas)', placeholder: 'contrato, firma, 2026' },
                  { key: 'creator', label: 'Aplicación creadora', placeholder: 'Lunaider PDF Editor' },
                  { key: 'producer', label: 'Productor PDF', placeholder: 'Lunaider Engine' },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="block text-xs font-medium text-slate-300 mb-1">{field.label}</label>
                    <input
                      type="text"
                      placeholder={field.placeholder}
                      value={(metaDraft as any)[field.key]}
                      onChange={(e) =>
                        setMetaDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-indigo-400 outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  disabled={!!busyMessage}
                  onClick={() => handleSaveMetadata(true)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-rose-300 bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/70 disabled:opacity-40"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Limpiar todos los metadatos</span>
                </button>
                <button
                  type="button"
                  disabled={!!busyMessage}
                  onClick={() => handleSaveMetadata(false)}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Guardar metadatos y descargar</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 11: MANGA TRANSLATE */}
          {activeTab === 'manga_translate' && (
            <MangaTranslatorPanel
              currentPdfBytes={currentPdfBytes}
              currentDocumentName={currentDocumentName}
              currentPageCount={currentPageCount}
              hasEditsOnCurrentDoc={hasEditsOnCurrentDoc}
              onExportCurrentDocumentBytes={onExportCurrentDocumentBytes}
              targetLanguages={TARGET_LANGUAGES}
              onBusy={setBusyMessage}
              onError={setErrorMsg}
              onSuccess={setSuccessMsg}
            />
          )}

          {/* TAB 12: XML TO PDF */}
          {activeTab === 'xml_to_pdf' && (
            <XmlToPdfPanel
              onOpenInEditor={onOpenInEditor}
              onBusy={setBusyMessage}
              onError={setErrorMsg}
              onSuccess={setSuccessMsg}
            />
          )}

          {/* TAB 13: EBOOKS & COMICS */}
          {activeTab === 'ebook_comic' && (
            <EbookComicPanel
              currentPdfBytes={currentPdfBytes}
              currentDocumentName={currentDocumentName}
              currentPageCount={currentPageCount}
              hasEditsOnCurrentDoc={hasEditsOnCurrentDoc}
              onExportCurrentDocumentBytes={onExportCurrentDocumentBytes}
              onOpenInEditor={onOpenInEditor}
              onBusy={setBusyMessage}
              onError={setErrorMsg}
              onSuccess={setSuccessMsg}
            />
          )}
        </div>
      </div>
    </div>
  );
};
