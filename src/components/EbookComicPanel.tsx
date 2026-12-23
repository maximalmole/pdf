import React, { useState, useRef } from 'react';
import {
  BookMarked,
  Upload,
  FolderOpen,
  FileText,
  Download,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Info,
} from 'lucide-react';
import {
  inspectEbookFile,
  convertChaptersToPdf,
  convertComicToPdf,
  convertToEpub,
  convertToCbz,
  type ParsedEbookData,
  type EbookConvertOptions,
} from '../utils/ebookComicEngine';

interface EbookComicPanelProps {
  currentPdfBytes: Uint8Array | null;
  currentDocumentName: string;
  currentPageCount: number;
  hasEditsOnCurrentDoc: boolean;
  onExportCurrentDocumentBytes: () => Promise<Uint8Array>;
  onOpenInEditor: (bytes: Uint8Array, filename: string) => Promise<void>;
  onBusy: (msg: string | null) => void;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

type TargetFormat = 'pdf' | 'epub' | 'cbz';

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

function baseName(filename: string): string {
  return filename.replace(/\.(epub|pdf|cbz|cbr|zip|azw3?|mobi)$/i, '').trim() || 'libro';
}

const FORMAT_BADGE_LABELS: Record<string, string> = {
  epub: 'EPUB',
  pdf: 'PDF',
  cbz: 'CBZ (Cómic)',
  cbr: 'CBR (Cómic)',
  azw: 'AZW (Kindle)',
  azw3: 'AZW3 (Kindle)',
  mobi: 'MOBI (Kindle)',
};

export const EbookComicPanel: React.FC<EbookComicPanelProps> = ({
  currentPdfBytes,
  currentDocumentName,
  currentPageCount,
  hasEditsOnCurrentDoc,
  onExportCurrentDocumentBytes,
  onOpenInEditor,
  onBusy,
  onError,
  onSuccess,
}) => {
  const [ebook, setEbook] = useState<ParsedEbookData | null>(null);
  const [target, setTarget] = useState<TargetFormat>('pdf');
  const [pdfPageSize, setPdfPageSize] = useState<EbookConvertOptions['pdfPageSize']>('letter');
  const [fontSize, setFontSize] = useState<number>(11);
  const [pdfToEpubMode, setPdfToEpubMode] = useState<'reflowable' | 'fixed_image'>('fixed_image');
  const [comicDirection, setComicDirection] = useState<'ltr' | 'rtl'>('ltr');
  const [imageScale, setImageScale] = useState<number>(1.8);
  const [imageQuality, setImageQuality] = useState<number>(0.88);
  const [isConverting, setIsConverting] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadFileBytes = async (bytes: Uint8Array, name: string) => {
    onError(null);
    onSuccess(null);
    onBusy(`Analizando "${name}"...`);
    try {
      const parsed = await inspectEbookFile(bytes, name);
      setEbook(parsed);
      // Pick the smartest default output format
      if (parsed.format === 'pdf') setTarget('epub');
      else if (parsed.format === 'cbz' || parsed.format === 'cbr') setTarget('pdf');
      else setTarget('pdf');

      if (parsed.warning) {
        onError(parsed.warning);
      } else {
        onSuccess(`Archivo "${name}" listo (${FORMAT_BADGE_LABELS[parsed.format] || parsed.format.toUpperCase()}).`);
      }
    } catch (err: any) {
      onError(err?.message || 'No se pudo leer el archivo.');
      setEbook(null);
    } finally {
      onBusy(null);
    }
  };

  const handleUpload = async (file: File) => {
    const buffer = await file.arrayBuffer();
    await loadFileBytes(new Uint8Array(buffer), file.name);
  };

  const handleUseOpenPdf = async () => {
    if (!currentPdfBytes) return;
    onBusy('Cargando PDF abierto...');
    try {
      const bytes = hasEditsOnCurrentDoc
        ? await onExportCurrentDocumentBytes()
        : currentPdfBytes.slice(0);
      await loadFileBytes(bytes, currentDocumentName);
    } catch (err: any) {
      onError(err?.message || 'Error al cargar el PDF abierto.');
      onBusy(null);
    }
  };

  const isBlocked = Boolean(
    ebook?.isDrmProtected || ebook?.isUnsupportedCompression || ebook?.isRarArchive
  );

  const canOutputPdf = Boolean(
    ebook && !isBlocked && ebook.format !== 'pdf' &&
      ((ebook.chapters && ebook.chapters.length > 0) || (ebook.comicImages && ebook.comicImages.length > 0))
  );
  const canOutputEpub = Boolean(
    ebook && !isBlocked && ebook.format !== 'epub'
  );
  const canOutputCbz = Boolean(
    ebook &&
      !isBlocked &&
      (ebook.format === 'pdf' || (ebook.comicImages && ebook.comicImages.length > 0)) &&
      ebook.format !== 'cbz'
  );

  const handleConvert = async (openInEditorAfter = false) => {
    if (!ebook || isBlocked || isConverting) return;
    onError(null);
    onSuccess(null);
    setIsConverting(true);
    const opts: EbookConvertOptions = {
      pdfPageSize,
      fontSize,
      pdfToEpubMode,
      comicDirection,
      imageScale,
      imageQuality,
      onProgress: (m) => onBusy(m),
    };
    try {
      const outBase = baseName(ebook.filename);
      if (target === 'pdf') {
        onBusy('Generando archivo PDF...');
        const bytes =
          ebook.format === 'cbz' || ebook.format === 'cbr'
            ? await convertComicToPdf(ebook, opts)
            : await convertChaptersToPdf(ebook, opts);
        const outName = `${outBase}.pdf`;
        if (openInEditorAfter) {
          await onOpenInEditor(bytes, outName);
        } else {
          downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), outName);
          onSuccess(`PDF "${outName}" generado y descargado.`);
        }
      } else if (target === 'epub') {
        onBusy('Generando EPUB 3.0 compatible con Kindle...');
        const bytes = await convertToEpub(ebook, opts);
        const outName = `${outBase}.epub`;
        downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/epub+zip' }), outName);
        onSuccess(`EPUB "${outName}" descargado (compatible con Send to Kindle, Kobo y apps).`);
      } else if (target === 'cbz') {
        onBusy('Empaquetando cómic CBZ...');
        const bytes = await convertToCbz(ebook, opts);
        const outName = `${outBase}.cbz`;
        downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/x-cbz' }), outName);
        onSuccess(`Archivo de cómic "${outName}" descargado.`);
      }
    } catch (err: any) {
      onError(err?.message || 'Ocurrió un error durante la conversión.');
    } finally {
      setIsConverting(false);
      onBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".epub,.pdf,.cbz,.cbr,.zip,.azw,.azw3,.mobi"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) {
            void handleUpload(e.target.files[0]);
            e.target.value = '';
          }
        }}
      />

      {/* Header bar */}
      <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <BookMarked className="w-4 h-4 text-[#00ff66]" />
            <span>Convertidor de eBooks y Cómics</span>
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Todo en un solo lugar: <strong>EPUB</strong>, <strong>PDF</strong>, <strong>CBZ/CBR</strong> y <strong>AZW/AZW3/MOBI</strong> (Kindle sin DRM). 100% en tu navegador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentPdfBytes && (
            <button
              type="button"
              disabled={isConverting}
              onClick={() => void handleUseOpenPdf()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-700/60 disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Usar PDF abierto ({currentPageCount} págs)</span>
            </button>
          )}
          <button
            type="button"
            disabled={isConverting}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{ebook ? 'Cambiar archivo' : 'Subir libro o cómic'}</span>
          </button>
        </div>
      </div>

      {/* Empty dropzone */}
      {!ebook && (
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.[0]) void handleUpload(e.dataTransfer.files[0]);
          }}
          className="border-2 border-dashed border-indigo-500/40 hover:border-[#00ff66] bg-slate-900/70 rounded-2xl p-12 flex flex-col items-center justify-center text-center cursor-pointer transition-all"
        >
          <div className="w-14 h-14 rounded-full bg-indigo-950 border border-indigo-700/60 flex items-center justify-center text-[#00ff66] mb-4">
            <Upload className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-white mb-1">
            Arrastra tu eBook, PDF o cómic aquí
          </h3>
          <p className="text-xs text-slate-400 max-w-lg mb-4">
            Acepta <strong>.epub</strong>, <strong>.pdf</strong>, <strong>.cbz</strong>, <strong>.cbr</strong> y <strong>.azw / .azw3 / .mobi</strong>. Convierte a <strong>PDF</strong>, <strong>EPUB 3.0 (compatible con Kindle)</strong> o <strong>CBZ</strong>.
          </p>
          <span className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white">
            Seleccionar archivo
          </span>
        </div>
      )}

      {/* Loaded File Workspace */}
      {ebook && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* File Info Card */}
          <div className="lg:col-span-5 bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-start gap-4">
              {ebook.coverDataUrl ? (
                <img
                  src={ebook.coverDataUrl}
                  alt="Portada"
                  className="w-24 h-32 object-cover rounded-lg border border-slate-700 shrink-0 bg-slate-950"
                />
              ) : (
                <div className="w-24 h-32 rounded-lg border border-slate-700 bg-slate-950 flex items-center justify-center text-[#00ff66] shrink-0">
                  <BookMarked className="w-8 h-8" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded bg-emerald-950 text-[#00ff66] border border-emerald-700/60 text-[10px] font-mono font-bold">
                    {FORMAT_BADGE_LABELS[ebook.format] || ebook.format.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEbook(null);
                      onError(null);
                      onSuccess(null);
                    }}
                    className="text-slate-400 hover:text-rose-400"
                    title="Quitar archivo"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <h3 className="text-sm font-bold text-white break-words leading-snug">
                  {ebook.title}
                </h3>
                <p className="text-xs text-slate-400 truncate">{ebook.author}</p>
                <div className="text-[11px] font-mono text-emerald-300 pt-1 space-y-0.5">
                  <p>
                    {ebook.format === 'epub' || ebook.format === 'azw' || ebook.format === 'azw3' || ebook.format === 'mobi'
                      ? `${ebook.pageCount} ${ebook.pageCount === 1 ? 'sección / capítulo' : 'secciones / capítulos'}`
                      : `${ebook.pageCount} ${ebook.pageCount === 1 ? 'página' : 'páginas'}`}
                  </p>
                  {ebook.imageCount > 0 && ebook.format === 'epub' && (
                    <p>{ebook.imageCount} imágenes detectadas</p>
                  )}
                </div>
              </div>
            </div>

            {ebook.warning && (
              <div className="bg-amber-950/60 border border-amber-700/60 rounded-xl p-3 flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{ebook.warning}</span>
              </div>
            )}

            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 flex items-start gap-2 text-[11px] text-slate-400 leading-relaxed">
              <Info className="w-3.5 h-3.5 text-[#00ff66] shrink-0 mt-0.5" />
              <span>
                <strong>Nota sobre Kindle (AZW/AZW3):</strong> Amazon acepta archivos <strong>EPUB</strong> directamente en <em>Send to Kindle</em> (más limpio y universal que el antiguo AZW3). Los archivos AZW/AZW3 comprados con DRM requieren quitar la protección primero.
              </span>
            </div>
          </div>

          {/* Conversion Controls */}
          <div className="lg:col-span-7 bg-slate-900/85 border border-slate-800 rounded-2xl p-5 space-y-5">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300 block">
                Convertir a:
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={!canOutputPdf}
                  onClick={() => setTarget('pdf')}
                  className={`p-3 rounded-xl border text-left transition-all disabled:opacity-30 ${
                    target === 'pdf' && canOutputPdf
                      ? 'bg-emerald-950/60 border-[#00ff66] text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <p className="text-xs font-bold flex items-center justify-between">
                    <span>PDF</span>
                    {target === 'pdf' && canOutputPdf && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff66]" />
                    )}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">Imprimir, editar o firmar</p>
                </button>

                <button
                  type="button"
                  disabled={!canOutputEpub}
                  onClick={() => setTarget('epub')}
                  className={`p-3 rounded-xl border text-left transition-all disabled:opacity-30 ${
                    target === 'epub' && canOutputEpub
                      ? 'bg-emerald-950/60 border-[#00ff66] text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <p className="text-xs font-bold flex items-center justify-between">
                    <span>EPUB (Kindle)</span>
                    {target === 'epub' && canOutputEpub && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff66]" />
                    )}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">Kindle, Kobo, Apple Books</p>
                </button>

                <button
                  type="button"
                  disabled={!canOutputCbz}
                  onClick={() => setTarget('cbz')}
                  className={`p-3 rounded-xl border text-left transition-all disabled:opacity-30 ${
                    target === 'cbz' && canOutputCbz
                      ? 'bg-emerald-950/60 border-[#00ff66] text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <p className="text-xs font-bold flex items-center justify-between">
                    <span>CBZ (Cómic)</span>
                    {target === 'cbz' && canOutputCbz && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff66]" />
                    )}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-0.5">Lectores de cómics y manga</p>
                </button>
              </div>
            </div>

            {/* Format-specific options */}
            {!isBlocked && target === 'pdf' && canOutputPdf && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Tamaño de página
                  </label>
                  <select
                    value={pdfPageSize}
                    onChange={(e) => setPdfPageSize(e.target.value as EbookConvertOptions['pdfPageSize'])}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white outline-none focus:border-[#00ff66]"
                  >
                    <option value="letter">Carta (US Letter)</option>
                    <option value="a4">A4</option>
                    <option value="ereader6">eReader 6" (compacto)</option>
                  </select>
                </div>

                {ebook.format !== 'cbz' && ebook.format !== 'cbr' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      Tamaño de letra ({fontSize} pt)
                    </label>
                    <input
                      type="range"
                      min={8}
                      max={18}
                      step={1}
                      value={fontSize}
                      onChange={(e) => setFontSize(parseInt(e.target.value, 10))}
                      className="w-full accent-[#00ff66] mt-2"
                    />
                  </div>
                )}
              </div>
            )}

            {!isBlocked && target === 'epub' && canOutputEpub && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                {ebook.format === 'pdf' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      Tipo de EPUB
                    </label>
                    <select
                      value={pdfToEpubMode}
                      onChange={(e) => setPdfToEpubMode(e.target.value as 'reflowable' | 'fixed_image')}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white outline-none focus:border-[#00ff66]"
                    >
                      <option value="fixed_image">Diseño fijo / Cómic (mantiene formato)</option>
                      <option value="reflowable">Texto refluible (Kindle / ajustar letra)</option>
                    </select>
                  </div>
                )}

                {(ebook.format === 'cbz' || ebook.format === 'cbr' || pdfToEpubMode === 'fixed_image') && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      Dirección de lectura
                    </label>
                    <select
                      value={comicDirection}
                      onChange={(e) => setComicDirection(e.target.value as 'ltr' | 'rtl')}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white outline-none focus:border-[#00ff66]"
                    >
                      <option value="ltr">Izquierda → Derecha (Libro / Cómic)</option>
                      <option value="rtl">Derecha → Izquierda (Manga)</option>
                    </select>
                  </div>
                )}
              </div>
            )}

            {!isBlocked && (target === 'cbz' || (target === 'epub' && ebook.format === 'pdf' && pdfToEpubMode === 'fixed_image')) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Resolución de imagen ({imageScale.toFixed(1)}x)
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={2.6}
                    step={0.2}
                    value={imageScale}
                    onChange={(e) => setImageScale(parseFloat(e.target.value))}
                    className="w-full accent-[#00ff66] mt-1"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">
                    Calidad JPG ({Math.round(imageQuality * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.65}
                    max={0.98}
                    step={0.01}
                    value={imageQuality}
                    onChange={(e) => setImageQuality(parseFloat(e.target.value))}
                    className="w-full accent-[#00ff66] mt-1"
                  />
                </div>
              </div>
            )}

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={
                  isBlocked ||
                  isConverting ||
                  (target === 'pdf' && !canOutputPdf) ||
                  (target === 'epub' && !canOutputEpub) ||
                  (target === 'cbz' && !canOutputCbz)
                }
                onClick={() => void handleConvert(false)}
                className="flex-1 flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
              >
                <Download className="w-4 h-4" />
                <span>
                  Convertir y descargar {target === 'epub' ? 'EPUB (Kindle)' : target.toUpperCase()}
                </span>
              </button>

              {target === 'pdf' && canOutputPdf && (
                <button
                  type="button"
                  disabled={isBlocked || isConverting}
                  onClick={() => void handleConvert(true)}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold bg-emerald-950/70 hover:bg-emerald-900/70 text-[#00ff66] border border-emerald-700/60 disabled:opacity-40"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Abrir en Editor</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
