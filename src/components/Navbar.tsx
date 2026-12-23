import React, { useRef } from 'react';
import {
  FileText,
  Layers,
  Upload,
  Download,
  FileCheck,
  ChevronDown,
  Sparkles,
  X,
  FolderOpen,
  Wrench,
  LogOut,
  ShieldCheck,
  Menu,
} from 'lucide-react';
import type { AppView } from '../types/pdf';

interface NavbarProps {
  currentView: AppView;
  onViewChange: (view: AppView) => void;
  documentName: string | null;
  pageCount: number;
  hasDocument: boolean;
  onUploadPdf: (file: File) => void;
  onLoadSample: (type: 'contract' | 'invoice') => void;
  onExportPdf: () => void;
  onCloseDocument?: () => void;
  isProcessing: boolean;
  editedItemsCount?: number;
  userEmail?: string | null;
  isAdmin?: boolean;
  onOpenAccessModal?: () => void;
  onSignOut?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentView,
  onViewChange,
  documentName,
  pageCount,
  hasDocument,
  onUploadPdf,
  onLoadSample,
  onExportPdf,
  onCloseDocument,
  isProcessing,
  editedItemsCount = 0,
  userEmail,
  isAdmin = false,
  onOpenAccessModal,
  onSignOut,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [samplesOpen, setSamplesOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const samplesRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (samplesRef.current && !samplesRef.current.contains(e.target as Node)) {
        setSamplesOpen(false);
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      onUploadPdf(file);
      e.target.value = ''; // Reset so the same file can be reopened if desired
      setMobileMenuOpen(false);
    }
  };

  return (
    <header className="bg-[#040d07] border-b border-emerald-500/25 z-30 shrink-0 shadow-[0_1px_20px_rgba(0,255,102,0.06)] relative">
      {/* Shared hidden file input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileInput}
        accept="application/pdf"
        className="hidden"
      />

      {/* DESKTOP HEADER (lg+) — full single row */}
      <div className="hidden lg:flex h-16 px-6 items-center justify-between">
      {/* Zone 1: Wordmark & Active Document Badge */}
      <div className="flex items-center gap-3">
        <a href="/" className="flex items-center gap-2.5 group">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#00ff66] to-[#0a8f45] flex items-center justify-center text-[#021409] shadow-[0_0_16px_rgba(0,255,102,0.35)] group-hover:scale-105 transition-transform">
            <FileText className="w-4 h-4 stroke-[2.4]" />
          </div>
          <span className="text-base md:text-lg font-bold tracking-tight text-white hidden sm:inline font-mono">
            <span className="text-[#00ff66] matrix-text-glow">Lunaider</span>{' '}
            <span className="text-emerald-100 font-semibold">PDF Editor</span>
          </span>
        </a>

        {hasDocument && documentName && (
          <div className="flex items-center gap-2 pl-3 border-l border-slate-700/60 text-xs">
            <div className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700/80 px-2.5 py-1 rounded-md text-slate-200">
              <span className="max-w-[180px] md:max-w-[280px] truncate font-medium text-slate-100" title={documentName}>
                {documentName}
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                ({pageCount} {pageCount === 1 ? 'pág' : 'págs'})
              </span>
              {editedItemsCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-[10px] rounded-full font-medium" title="Elementos editados">
                  {editedItemsCount} editados
                </span>
              )}
            </div>
            {onCloseDocument && (
              <button
                onClick={onCloseDocument}
                title="Cerrar este documento"
                className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Zone 2: Navigation Modes */}
      <nav className="flex items-center p-1 bg-slate-900/90 rounded-lg border border-slate-800">
        <button
          onClick={() => onViewChange('editor')}
          className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
            currentView === 'editor'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Editor de PDF</span>
        </button>

        <button
          onClick={() => onViewChange('merge')}
          className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
            currentView === 'merge'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Combinar PDFs</span>
        </button>

        <button
          onClick={() => onViewChange('tools')}
          className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
            currentView === 'tools'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>Herramientas</span>
        </button>
      </nav>

      {/* Zone 3: Primary Actions */}
      <div className="flex items-center gap-2">
        {/* Sample Docs dropdown */}
        <div className="relative" ref={samplesRef}>
          <button
            onClick={() => setSamplesOpen(!samplesOpen)}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/60 rounded-md transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Ejemplos</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {samplesOpen && (
            <div className="absolute right-0 mt-1.5 w-56 bg-slate-900 border border-slate-700 rounded-lg shadow-xl shadow-black/50 py-1.5 z-50">
              <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Documentos de prueba
              </div>
              <button
                onClick={() => {
                  onLoadSample('contract');
                  setSamplesOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/20 hover:text-indigo-300 flex items-center gap-2"
              >
                <FileCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                <div>
                  <p className="font-medium">Contrato Legal</p>
                  <p className="text-[10px] text-slate-400">2 páginas con cláusulas y firmas</p>
                </div>
              </button>
              <button
                onClick={() => {
                  onLoadSample('invoice');
                  setSamplesOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-indigo-600/20 hover:text-indigo-300 flex items-center gap-2"
              >
                <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <p className="font-medium">Factura Comercial</p>
                  <p className="text-[10px] text-slate-400">Tabla de precios y desgloses</p>
                </div>
              </button>
            </div>
          )}
        </div>

        {/* Upload Button */}
        <button
          onClick={() => {
            if (fileInputRef.current) {
              fileInputRef.current.value = '';
              fileInputRef.current.click();
            }
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-md transition-colors shadow-xs"
        >
          <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
          <span>{hasDocument ? 'Abrir otro PDF' : 'Abrir PDF'}</span>
        </button>

        {/* Primary Export Button */}
        <button
          onClick={onExportPdf}
          disabled={!hasDocument || isProcessing}
          className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:pointer-events-none rounded-md shadow-sm transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Guardar PDF</span>
        </button>

        {isAdmin && onOpenAccessModal && (
          <button
            type="button"
            onClick={onOpenAccessModal}
            title="Gestionar correos autorizados"
            className="p-1.5 rounded-md text-[#00ff66] bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-700/60 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
          </button>
        )}

        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            title={userEmail ? `Cerrar sesión (${userEmail})` : 'Cerrar sesión'}
            className="p-1.5 rounded-md text-slate-300 hover:text-rose-300 bg-slate-900 hover:bg-rose-950/50 border border-slate-700 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
      </div>

      {/* MOBILE / TABLET HEADER (< lg) — compact bar + swipeable tabs + expandable menu */}
      <div className="lg:hidden flex flex-col" ref={mobileMenuRef}>
        <div className="h-14 px-3 flex items-center justify-between gap-2">
          <a href="/" className="flex items-center gap-2 min-w-0 shrink">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#00ff66] to-[#0a8f45] flex items-center justify-center text-[#021409] shadow-[0_0_14px_rgba(0,255,102,0.3)] shrink-0">
              <FileText className="w-4 h-4 stroke-[2.4]" />
            </div>
            <div className="min-w-0">
              <span className="text-sm font-bold tracking-tight text-white font-mono block leading-tight truncate">
                <span className="text-[#00ff66] matrix-text-glow">Lunaider</span>{' '}
                <span className="text-emerald-100 font-semibold hidden sm:inline">PDF Editor</span>
              </span>
              {hasDocument && documentName && (
                <span className="text-[10px] text-slate-400 truncate block max-w-[140px] sm:max-w-[240px]">
                  {documentName} ({pageCount}p)
                </span>
              )}
            </div>
          </a>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.value = '';
                  fileInputRef.current.click();
                }
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-md transition-colors whitespace-nowrap"
              aria-label={hasDocument ? 'Abrir otro PDF' : 'Abrir PDF'}
            >
              <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
              <span>Abrir</span>
            </button>

            <button
              type="button"
              onClick={onExportPdf}
              disabled={!hasDocument || isProcessing}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 disabled:pointer-events-none rounded-md shadow-sm transition-colors whitespace-nowrap"
              aria-label="Guardar PDF"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Guardar</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú de opciones'}
              aria-expanded={mobileMenuOpen}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-xs font-semibold transition-colors ${
                mobileMenuOpen
                  ? 'bg-emerald-950 text-[#00ff66] border-emerald-500/60'
                  : 'bg-slate-900 text-slate-200 border-slate-700 hover:border-emerald-500/40'
              }`}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              <span className="hidden sm:inline">Menú</span>
            </button>
          </div>
        </div>

        {/* Swipeable navigation tabs row */}
        <nav className="flex items-center gap-1.5 px-3 pb-2 overflow-x-auto no-scrollbar border-t border-emerald-500/15 pt-1.5">
          <button
            type="button"
            onClick={() => {
              onViewChange('editor');
              setMobileMenuOpen(false);
            }}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
              currentView === 'editor'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-900/90 text-slate-400 border border-slate-800 hover:text-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Editor de PDF</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onViewChange('merge');
              setMobileMenuOpen(false);
            }}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
              currentView === 'merge'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-900/90 text-slate-400 border border-slate-800 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Combinar PDFs</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onViewChange('tools');
              setMobileMenuOpen(false);
            }}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all whitespace-nowrap ${
              currentView === 'tools'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-900/90 text-slate-400 border border-slate-800 hover:text-slate-200'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Herramientas</span>
          </button>

          {hasDocument && editedItemsCount > 0 && (
            <span className="shrink-0 px-2 py-1 bg-emerald-600/25 text-emerald-300 border border-emerald-500/40 text-[10px] rounded-full font-medium whitespace-nowrap">
              {editedItemsCount} editados
            </span>
          )}
        </nav>

        {/* Expandable mobile menu panel with all secondary options */}
        {mobileMenuOpen && (
          <div className="border-t border-emerald-500/20 bg-[#040e08] px-3 py-3 space-y-2 shadow-2xl max-h-[70vh] overflow-y-auto">
            {hasDocument && documentName && (
              <div className="flex items-center justify-between gap-2 bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="text-slate-100 font-semibold truncate">{documentName}</p>
                  <p className="text-[10px] text-slate-400 font-mono">
                    {pageCount} {pageCount === 1 ? 'página' : 'páginas'}
                    {editedItemsCount > 0 ? ` · ${editedItemsCount} editados` : ''}
                  </p>
                </div>
                {onCloseDocument && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseDocument();
                      setMobileMenuOpen(false);
                    }}
                    className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-md text-rose-300 bg-rose-950/50 border border-rose-800/60 hover:bg-rose-900/60 text-xs font-medium"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cerrar</span>
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (fileInputRef.current) {
                    fileInputRef.current.value = '';
                    fileInputRef.current.click();
                  }
                }}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg"
              >
                <FolderOpen className="w-4 h-4 text-indigo-400" />
                <span>{hasDocument ? 'Abrir otro PDF' : 'Abrir PDF'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onExportPdf();
                  setMobileMenuOpen(false);
                }}
                disabled={!hasDocument || isProcessing}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 rounded-lg"
              >
                <Download className="w-4 h-4" />
                <span>Guardar PDF</span>
              </button>
            </div>

            <div className="pt-1 border-t border-slate-800/80 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-1 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span>Documentos de ejemplo</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onLoadSample('contract');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-200 bg-slate-900/90 hover:bg-indigo-600/20 border border-slate-800 rounded-lg flex items-center gap-2"
                >
                  <FileCheck className="w-4 h-4 text-indigo-400 shrink-0" />
                  <div>
                    <p className="font-medium">Contrato Legal</p>
                    <p className="text-[10px] text-slate-400">2 páginas con cláusulas</p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLoadSample('invoice');
                    setMobileMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs text-slate-200 bg-slate-900/90 hover:bg-indigo-600/20 border border-slate-800 rounded-lg flex items-center gap-2"
                >
                  <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                  <div>
                    <p className="font-medium">Factura Comercial</p>
                    <p className="text-[10px] text-slate-400">Tabla de precios y desgloses</p>
                  </div>
                </button>
              </div>
            </div>

            {(isAdmin || onSignOut) && (
              <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                {isAdmin && onOpenAccessModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenAccessModal();
                      setMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#00ff66] bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-700/60"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Gestionar correos autorizados</span>
                  </button>
                )}

                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-rose-300 bg-slate-900 hover:bg-rose-950/50 border border-slate-700"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        Cerrar sesión{userEmail ? ` (${userEmail})` : ''}
                      </span>
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
