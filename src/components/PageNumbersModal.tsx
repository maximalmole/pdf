import React, { useState, useEffect } from 'react';
import { X, Hash, Trash2, Check } from 'lucide-react';
import type {
  PageNumberConfig,
  PageNumberFormat,
  PageNumberPosition,
} from '../types/pdf';
import { formatPageNumberText } from '../utils/pdfEngine';

interface PageNumbersModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: PageNumberConfig;
  totalPages: number;
  onApply: (nextConfig: PageNumberConfig) => void;
  onRemove: () => void;
}

const POSITIONS: { id: PageNumberPosition; label: string }[] = [
  { id: 'top-left', label: 'Sup. Izq.' },
  { id: 'top-center', label: 'Sup. Centro' },
  { id: 'top-right', label: 'Sup. Der.' },
  { id: 'bottom-left', label: 'Inf. Izq.' },
  { id: 'bottom-center', label: 'Inf. Centro' },
  { id: 'bottom-right', label: 'Inf. Der.' },
];

const FORMATS: { id: PageNumberFormat; label: string }[] = [
  { id: 'number', label: 'Solo número (1)' },
  { id: 'x_of_y', label: 'Compacto (1 / 10)' },
  { id: 'page_x', label: 'Página 1' },
  { id: 'page_x_of_y', label: 'Página 1 de 10' },
  { id: 'dash_x', label: '- 1 -' },
];

export const PageNumbersModal: React.FC<PageNumbersModalProps> = ({
  isOpen,
  onClose,
  config,
  totalPages,
  onApply,
  onRemove,
}) => {
  const [draft, setDraft] = useState<PageNumberConfig>(config);

  useEffect(() => {
    if (isOpen) setDraft(config);
  }, [isOpen, config]);

  if (!isOpen) return null;

  const samplePageIdx = draft.skipFirstPage && totalPages > 1 ? 1 : 0;
  const previewText = formatPageNumberText(samplePageIdx, Math.max(1, totalPages), draft);

  const previewAlignClass = (() => {
    const v = draft.position.startsWith('top') ? 'top-3' : 'bottom-3';
    const h = draft.position.endsWith('left')
      ? 'left-3'
      : draft.position.endsWith('right')
      ? 'right-3'
      : 'left-1/2 -translate-x-1/2';
    return `${v} ${h}`;
  })();

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden text-slate-100">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
              <Hash className="w-4 h-4" />
            </div>
            <h3 className="font-semibold text-sm">Agregar Números de Página</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Position + Mini preview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-2">
                Posición en la hoja:
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {POSITIONS.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, position: pos.id }))}
                    className={`px-2 py-2 rounded-lg border text-[10px] font-medium transition-colors ${
                      draft.position === pos.id
                        ? 'bg-indigo-600 border-indigo-400 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col items-center">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
                Vista previa ({draft.skipFirstPage && totalPages > 1 ? 'Pág. 2' : 'Pág. 1'})
              </span>
              <div className="w-32 h-40 bg-white rounded border border-slate-600 shadow-lg relative p-3 flex flex-col justify-center gap-2">
                <div className="h-1.5 w-3/4 bg-slate-200 rounded" />
                <div className="h-1.5 w-full bg-slate-200 rounded" />
                <div className="h-1.5 w-5/6 bg-slate-200 rounded" />
                <div className="h-1.5 w-2/3 bg-slate-200 rounded" />
                <div
                  className={`absolute whitespace-nowrap font-sans font-medium ${previewAlignClass}`}
                  style={{
                    fontSize: `${Math.max(8, Math.min(13, Math.round(draft.fontSize * 0.9)))}px`,
                    color: draft.color,
                  }}
                >
                  {previewText}
                </div>
              </div>
            </div>
          </div>

          {/* Format */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Formato:</label>
            <select
              value={draft.format}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, format: e.target.value as PageNumberFormat }))
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
            >
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          {/* Numeric settings */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Empezar en:</label>
              <input
                type="number"
                min={1}
                max={9999}
                value={draft.startNumber}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    startNumber: Math.max(1, parseInt(e.target.value, 10) || 1),
                  }))
                }
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Tamaño (pt):</label>
              <input
                type="number"
                min={6}
                max={32}
                value={draft.fontSize}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    fontSize: Math.min(32, Math.max(6, parseInt(e.target.value, 10) || 10)),
                  }))
                }
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Margen (pt):</label>
              <input
                type="number"
                min={8}
                max={80}
                value={draft.margin}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    margin: Math.min(80, Math.max(8, parseInt(e.target.value, 10) || 24)),
                  }))
                }
                className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={draft.skipFirstPage}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, skipFirstPage: e.target.checked }))
                }
                className="rounded border-slate-600 bg-slate-950 accent-indigo-500"
              />
              <span>Omitir en la primera página (portada)</span>
            </label>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400">Color:</span>
              {['#334155', '#000000', '#1e3a8a', '#dc2626'].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, color: c }))}
                  className={`w-4 h-4 rounded-full border ${
                    draft.color.toLowerCase() === c ? 'ring-2 ring-indigo-400 border-white' : 'border-slate-500'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                type="color"
                value={draft.color}
                onChange={(e) => setDraft((prev) => ({ ...prev, color: e.target.value }))}
                className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                title="Color personalizado"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-slate-950/60">
          {config.enabled ? (
            <button
              type="button"
              onClick={() => {
                onRemove();
                onClose();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded-md transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Quitar números</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                onApply({ ...draft, enabled: true });
                onClose();
              }}
              className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-md transition-colors shadow-sm"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Aplicar números</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
