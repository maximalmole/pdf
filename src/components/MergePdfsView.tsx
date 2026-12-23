import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Layers,
  Upload,
  Trash2,
  ChevronUp,
  ChevronDown,
  Download,
  FileCheck,
  Plus,
  GripVertical,
  AlertCircle,
  CheckCircle2,
  FileEdit,
  Loader2,
  FileText,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  mergePdfDocuments,
  loadPdfDocument,
  generatePageThumbnail,
} from '../utils/pdfEngine';

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeOutputFilename(raw: string): string {
  const cleaned = raw.trim().replace(/[<>:"/\\|?*]/g, '_') || 'Documentos_Unidos';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

interface PdfFileEntry {
  id: string;
  name: string;
  sizeBytes: number;
  pageCount: number;
  bytes: Uint8Array;
  thumbnailUrl?: string;
  isFromEditor?: boolean;
}

interface MergePdfsViewProps {
  currentPdfBytes: Uint8Array | null;
  currentDocumentName: string;
  currentPageCount: number;
  hasEditsOnCurrentDoc: boolean;
  onExportCurrentDocumentBytes?: () => Promise<Uint8Array>;
  onOpenMergedInEditor?: (bytes: Uint8Array, filename: string) => Promise<void>;
}

export const MergePdfsView: React.FC<MergePdfsViewProps> = ({
  currentPdfBytes,
  currentDocumentName,
  currentPageCount,
  hasEditsOnCurrentDoc,
  onExportCurrentDocumentBytes,
  onOpenMergedInEditor,
}) => {
  const [files, setFiles] = useState<PdfFileEntry[]>(() => {
    if (currentPdfBytes) {
      return [
        {
          id: `file-editor-${Date.now()}`,
          name: currentDocumentName || 'Documento Actual.pdf',
          sizeBytes: currentPdfBytes.byteLength,
          pageCount: currentPageCount || 1,
          bytes: currentPdfBytes,
          isFromEditor: true,
        },
      ];
    }
    return [];
  });

  const [outputName, setOutputName] = useState(
    `Documentos_Unidos_${new Date().toISOString().slice(0, 10)}`
  );
  const [isMerging, setIsMerging] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load page count and thumbnail for the initial document from editor
  useEffect(() => {
    let cancelled = false;
    const editorEntry = files.find((f) => f.isFromEditor && !f.thumbnailUrl);
    if (!editorEntry || !currentPdfBytes) return;

    const loadMeta = async () => {
      try {
        const doc = await loadPdfDocument(currentPdfBytes, currentDocumentName);
        const thumb = await generatePageThumbnail(currentPdfBytes, 1, 0);
        if (cancelled) return;
        setFiles((prev) =>
          prev.map((item) =>
            item.id === editorEntry.id
              ? {
                  ...item,
                  pageCount: doc.pageCount,
                  thumbnailUrl: thumb || undefined,
                }
              : item
          )
        );
      } catch (err) {
        console.warn('No se pudo generar la vista previa del documento actual:', err);
      }
    };

    loadMeta();
    return () => {
      cancelled = true;
    };
  }, [currentPdfBytes, currentDocumentName, files.length]);

  const addPdfFiles = useCallback(async (fileList: FileList | File[]) => {
    const candidates = Array.from(fileList);
    if (candidates.length === 0) return;

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsLoadingFiles(true);

    const newEntries: PdfFileEntry[] = [];
    const errors: string[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const file = candidates[i];
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        errors.push(`"${file.name}" no es un archivo PDF.`);
        continue;
      }

      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const loaded = await loadPdfDocument(bytes, file.name);
        let thumbnailUrl: string | undefined;
        try {
          thumbnailUrl = (await generatePageThumbnail(bytes, 1, 0)) || undefined;
        } catch {
          thumbnailUrl = undefined;
        }

        newEntries.push({
          id: `file-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          sizeBytes: file.size,
          pageCount: loaded.pageCount,
          bytes,
          thumbnailUrl,
        });
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (msg.includes('password') || msg.includes('encrypted')) {
          errors.push(`"${file.name}" está protegido con contraseña.`);
        } else {
          errors.push(`No se pudo abrir "${file.name}". Verifica que sea un PDF válido.`);
        }
      }
    }

    if (newEntries.length > 0) {
      setFiles((prev) => [...prev, ...newEntries]);
    }
    if (errors.length > 0) {
      setErrorMessage(errors.join(' '));
    }

    setIsLoadingFiles(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addPdfFiles(e.target.files);
    }
  };

  // File dropzone handlers (external files from OS)
  const handleDropZoneDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      setIsFileDragOver(true);
    }
  };

  const handleDropZoneDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsFileDragOver(false);
    }
  };

  const handleDropZoneDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsFileDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addPdfFiles(e.dataTransfer.files);
    }
  };

  // Reorder handlers
  const moveFile = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= files.length) return;
    setFiles((prev) => {
      const reordered = [...prev];
      const [moved] = reordered.splice(index, 1);
      reordered.splice(targetIdx, 0, moved);
      return reordered;
    });
  };

  const handleItemDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleItemDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    setDragOverIndex(index);
  };

  const handleItemDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    e.stopPropagation();

    // If dropping external files onto a list item, append them
    if (draggedIndex === null && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setIsFileDragOver(false);
      addPdfFiles(e.dataTransfer.files);
      return;
    }

    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    setFiles((prev) => {
      const reordered = [...prev];
      const [moved] = reordered.splice(draggedIndex, 1);
      reordered.splice(dropIndex, 0, moved);
      return reordered;
    });
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleItemDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const removeFile = (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const clearAllFiles = () => {
    setFiles([]);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const buildMergedPdf = async (): Promise<{ bytes: Uint8Array; filename: string }> => {
    const docsToMerge = await Promise.all(
      files.map(async (f) => {
        if (f.isFromEditor && hasEditsOnCurrentDoc && onExportCurrentDocumentBytes) {
          const bakedBytes = await onExportCurrentDocumentBytes();
          return { name: f.name, bytes: bakedBytes };
        }
        return { name: f.name, bytes: f.bytes };
      })
    );

    const mergedBytes = await mergePdfDocuments(docsToMerge);
    const filename = normalizeOutputFilename(outputName);
    return { bytes: mergedBytes, filename };
  };

  const handleMergeAndDownload = async () => {
    if (files.length < 2) return;
    setIsMerging(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const { bytes, filename } = await buildMergedPdf();
      const blob = new Blob([new Uint8Array(bytes).buffer as ArrayBuffer], {
        type: 'application/pdf',
      });
      triggerFileDownload(blob, filename);

      setSuccessMessage(
        `Se unieron ${files.length} archivos (${totalPages} páginas) y se descargó "${filename}".`
      );
      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.6 },
      });
    } catch (err: any) {
      console.error('Error uniendo PDFs:', err);
      setErrorMessage(err?.message || 'Ocurrió un error al unir los archivos PDF.');
    } finally {
      setIsMerging(false);
    }
  };

  const handleMergeAndEdit = async () => {
    if (files.length < 2 || !onOpenMergedInEditor) return;
    setIsMerging(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const { bytes, filename } = await buildMergedPdf();
      await onOpenMergedInEditor(bytes, filename);
    } catch (err: any) {
      console.error('Error abriendo PDF unido en el editor:', err);
      setErrorMessage(err?.message || 'Ocurrió un error al abrir el PDF unificado.');
    } finally {
      setIsMerging(false);
    }
  };

  const totalPages = files.reduce((acc, f) => acc + f.pageCount, 0);
  const totalSize = files.reduce((acc, f) => acc + f.sizeBytes, 0);

  return (
    <div
      onDragOver={handleDropZoneDragOver}
      onDragLeave={handleDropZoneDragLeave}
      onDrop={handleDropZoneDrop}
      className="flex-1 flex flex-col h-full matrix-grid-bg overflow-y-auto p-6 md:p-10 relative"
    >
      {/* Visual overlay when dragging OS files over the merge view */}
      {isFileDragOver && (
        <div className="fixed inset-0 z-50 bg-indigo-950/85 backdrop-blur-xs border-4 border-dashed border-indigo-400 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
          <Upload className="w-14 h-14 text-indigo-300 animate-bounce mb-3" />
          <h2 className="text-xl font-bold text-white mb-1">
            Suelta tus archivos PDF aquí
          </h2>
          <p className="text-xs text-indigo-200">
            Se agregarán a la lista para unirlos en un solo documento
          </p>
        </div>
      )}

      <div className="max-w-3xl mx-auto w-full space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Unir Varios Archivos PDF
              </h2>
              <p className="text-xs text-slate-400">
                Agrega 2 o más PDFs, ordénalos arrastrándolos y descarga el documento completo.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {files.length > 0 && (
              <button
                type="button"
                onClick={clearAllFiles}
                className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-950/40 border border-slate-800 rounded-lg transition-colors"
              >
                Vaciar lista
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoadingFiles}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors disabled:opacity-60"
            >
              {isLoadingFiles ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>Añadir PDFs</span>
            </button>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileInputChange}
            multiple
            accept="application/pdf,.pdf"
            className="hidden"
          />
        </div>

        {/* Inline error feedback */}
        {errorMessage && (
          <div className="bg-rose-950/70 border border-rose-800/80 rounded-lg px-4 py-3 flex items-start justify-between gap-3 text-xs text-rose-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="text-rose-300 hover:text-white font-medium shrink-0"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* Inline success feedback */}
        {successMessage && (
          <div className="bg-emerald-950/70 border border-emerald-800/80 rounded-lg px-4 py-3 flex items-start justify-between gap-3 text-xs text-emerald-200">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{successMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-emerald-300 hover:text-white font-medium shrink-0"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* Empty Dropzone or File Queue */}
        {files.length === 0 ? (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-700/80 hover:border-indigo-500/70 rounded-xl p-12 text-center bg-slate-900/40 hover:bg-slate-900/70 cursor-pointer transition-all"
          >
            <Upload className="w-10 h-10 text-indigo-400 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-100">
              Haz clic para seleccionar varios archivos PDF
            </p>
            <p className="text-xs text-slate-400 mt-1.5">
              O arrastra y suelta aquí los documentos que deseas unir
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {files.length === 1 && (
              <div className="bg-slate-900/60 border border-slate-800 rounded-lg px-4 py-2.5 text-xs text-slate-300 flex items-center justify-between gap-3">
                <span>Añade al menos un PDF más para poder generar el documento unido.</span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-indigo-400 hover:text-indigo-300 font-semibold shrink-0"
                >
                  + Seleccionar archivo
                </button>
              </div>
            )}

            {files.map((file, index) => {
              const isDraggingThis = draggedIndex === index;
              const isDropTarget = dragOverIndex === index && draggedIndex !== index;

              return (
                <div
                  key={file.id}
                  draggable
                  onDragStart={(e) => handleItemDragStart(e, index)}
                  onDragOver={(e) => handleItemDragOver(e, index)}
                  onDrop={(e) => handleItemDrop(e, index)}
                  onDragEnd={handleItemDragEnd}
                  className={`bg-slate-900/85 border rounded-lg p-3 flex items-center justify-between gap-3 transition-all cursor-grab active:cursor-grabbing ${
                    isDraggingThis
                      ? 'opacity-40 border-indigo-500 scale-[0.99]'
                      : isDropTarget
                      ? 'border-indigo-400 bg-indigo-950/30 ring-1 ring-indigo-500/40'
                      : 'border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <GripVertical className="w-4 h-4 text-slate-600 shrink-0" />

                    <div className="w-6 h-6 rounded bg-slate-800 text-slate-300 font-mono text-[11px] flex items-center justify-center shrink-0">
                      {index + 1}
                    </div>

                    {/* First page thumbnail */}
                    <div className="w-9 h-12 rounded border border-slate-700 bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
                      {file.thumbnailUrl ? (
                        <img
                          src={file.thumbnailUrl}
                          alt={`Vista previa de ${file.name}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <FileText className="w-4 h-4 text-slate-400" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p
                          className="text-xs font-medium text-white truncate max-w-[200px] sm:max-w-sm"
                          title={file.name}
                        >
                          {file.name}
                        </p>
                        {file.isFromEditor && hasEditsOnCurrentDoc && (
                          <span className="text-[10px] font-medium text-emerald-300 bg-emerald-950/70 border border-emerald-700/60 px-1.5 py-0.5 rounded shrink-0">
                            Con cambios
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {file.pageCount} {file.pageCount === 1 ? 'página' : 'páginas'} ·{' '}
                        {formatFileSize(file.sizeBytes)}
                      </p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveFile(index, 'up')}
                      disabled={index === 0}
                      className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
                      title="Mover arriba"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveFile(index, 'down')}
                      disabled={index === files.length - 1}
                      className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none"
                      title="Mover abajo"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFile(file.id)}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                      title="Quitar archivo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Add more compact drop zone */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full border border-dashed border-slate-800 hover:border-indigo-500/60 rounded-lg py-2.5 px-4 text-xs text-slate-400 hover:text-indigo-300 bg-slate-900/20 hover:bg-slate-900/50 transition-colors flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Añadir más archivos PDF (o arrástralos aquí)</span>
            </button>

            {/* Output configuration & merge controls */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-4 mt-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-200">
                  <FileCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span>
                    Total: <strong>{files.length}</strong>{' '}
                    {files.length === 1 ? 'archivo' : 'archivos'} ·{' '}
                    <strong>{totalPages}</strong>{' '}
                    {totalPages === 1 ? 'página' : 'páginas'} ·{' '}
                    <span className="font-mono text-slate-400">
                      {formatFileSize(totalSize)}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <label htmlFor="merged-filename" className="text-slate-400 shrink-0">
                    Nombre:
                  </label>
                  <div className="flex items-center bg-slate-950 border border-slate-700 rounded-md overflow-hidden focus-within:ring-1 focus-within:ring-indigo-500">
                    <input
                      id="merged-filename"
                      type="text"
                      value={outputName}
                      onChange={(e) => setOutputName(e.target.value)}
                      placeholder="Documentos_Unidos"
                      className="bg-transparent text-slate-100 px-2.5 py-1 text-xs outline-none w-44 sm:w-52"
                    />
                    <span className="text-[11px] text-slate-500 font-mono pr-2">.pdf</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-800/80">
                {onOpenMergedInEditor && (
                  <button
                    type="button"
                    onClick={handleMergeAndEdit}
                    disabled={files.length < 2 || isMerging}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-45 disabled:pointer-events-none rounded-lg transition-colors"
                  >
                    <FileEdit className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Abrir unido en el Editor</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleMergeAndDownload}
                  disabled={files.length < 2 || isMerging}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 disabled:pointer-events-none rounded-lg shadow-sm transition-colors"
                >
                  {isMerging ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>
                    {isMerging ? 'Uniendo PDFs...' : 'Descargar PDF Unificado'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
