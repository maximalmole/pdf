import React from 'react';
import {
  RotateCw,
  Copy,
  Trash2,
  ChevronUp,
  ChevronDown,
  Layers,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { DocumentPage } from '../types/pdf';

interface ThumbnailsSidebarProps {
  pages: DocumentPage[];
  activePageIndex: number;
  onSelectPage: (index: number) => void;
  onRotatePage: (index: number) => void;
  onDuplicatePage: (index: number) => void;
  onDeletePage: (index: number) => void;
  onMovePage: (fromIndex: number, direction: 'up' | 'down') => void;
  thumbnails: Record<number, string>;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

export const ThumbnailsSidebar: React.FC<ThumbnailsSidebarProps> = ({
  pages,
  activePageIndex,
  onSelectPage,
  onRotatePage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  thumbnails,
  isCollapsed,
  onToggleCollapse,
}) => {
  if (isCollapsed) {
    return (
      <div className="w-10 bg-[#040e07] border-r border-emerald-500/20 flex flex-col items-center py-3 shrink-0">
        <button
          onClick={onToggleCollapse}
          title="Expandir panel de páginas"
          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <span className="text-[10px] text-slate-500 font-mono rotate-90 mt-8 whitespace-nowrap">
          {pages.length} PÁG
        </span>
      </div>
    );
  }

  return (
    <aside className="w-64 bg-[#040e07] border-r border-emerald-500/20 flex flex-col h-full shrink-0 select-none">
      {/* Header */}
      <div className="p-3 border-b border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-semibold text-slate-200">
            Páginas del PDF
          </span>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            ({pages.length})
          </span>
        </div>
        <button
          onClick={onToggleCollapse}
          title="Colapsar panel"
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Pages List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {pages.map((page, index) => {
          const isActive = index === activePageIndex;
          const thumbUrl = thumbnails[page.pageNumber];

          return (
            <div
              key={`${page.pageNumber}-${index}`}
              onClick={() => onSelectPage(index)}
              className={`group relative rounded-lg border p-2 cursor-pointer transition-all ${
                isActive
                  ? 'border-indigo-500 bg-indigo-950/20 ring-1 ring-indigo-500/40'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700 hover:bg-slate-900'
              }`}
            >
              {/* Top bar with page index and actions */}
              <div className="flex items-center justify-between mb-1.5 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`font-mono font-medium px-1.5 py-0.5 rounded text-[10px] ${
                      isActive ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    #{index + 1}
                  </span>
                  {page.rotation !== 0 && (
                    <span className="text-[9px] text-amber-400 font-mono">
                      {page.rotation}°
                    </span>
                  )}
                </div>

                {/* Quick page actions */}
                <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onMovePage(index, 'up');
                    }}
                    disabled={index === 0}
                    title="Mover arriba"
                    className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white disabled:opacity-30 disabled:pointer-events-none"
                  >
                    <ChevronUp className="w-3 h-3" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onMovePage(index, 'down');
                    }}
                    disabled={index === pages.length - 1}
                    title="Mover abajo"
                    className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white disabled:opacity-30 disabled:pointer-events-none"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onRotatePage(index);
                    }}
                    title="Girar 90°"
                    className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                  >
                    <RotateCw className="w-3 h-3" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicatePage(index);
                    }}
                    title="Duplicar página"
                    className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                  >
                    <Copy className="w-3 h-3" />
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeletePage(index);
                    }}
                    disabled={pages.length <= 1}
                    title="Eliminar página"
                    className="p-0.5 rounded hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 disabled:opacity-30 disabled:pointer-events-none"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Thumbnail representation */}
              <div className="w-full aspect-[1/1.3] bg-white rounded flex items-center justify-center overflow-hidden shadow-inner border border-slate-700/50">
                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt={`Página ${index + 1}`}
                    className="w-full h-full object-contain pointer-events-none"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center p-2 text-center text-slate-400">
                    <span className="text-slate-600 text-xs">Pág {index + 1}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
