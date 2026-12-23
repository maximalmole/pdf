import React, { useState } from 'react';
import { X, ALargeSmall, RotateCcw, Minus, Plus, Check } from 'lucide-react';

interface GlobalFontSizeModalProps {
  isOpen: boolean;
  onClose: () => void;
  totalPages: number;
  activePageNumber: number;
  onApply: (options: {
    mode: 'delta' | 'fixed';
    value: number;
    scope: 'all' | 'current';
    includeAddedTexts: boolean;
  }) => Promise<void> | void;
  onResetOriginal: (scope: 'all' | 'current') => void;
}

export const GlobalFontSizeModal: React.FC<GlobalFontSizeModalProps> = ({
  isOpen,
  onClose,
  totalPages,
  activePageNumber,
  onApply,
  onResetOriginal,
}) => {
  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [fixedSize, setFixedSize] = useState<number>(11);
  const [includeAddedTexts, setIncludeAddedTexts] = useState<boolean>(true);
  const [isApplying, setIsApplying] = useState(false);

  if (!isOpen) return null;

  const triggerApply = async (mode: 'delta' | 'fixed', value: number) => {
    setIsApplying(true);
    try {
      await onApply({ mode, value, scope, includeAddedTexts });
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl max-w-md w-full overflow-hidden text-slate-100">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
              <ALargeSmall className="w-4 h-4" />
            </div>
            <h3 className="font-semibold text-sm">Tamaño de Letra Global</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <p className="text-xs text-slate-400 leading-relaxed">
            Ajusta automáticamente el tamaño de todos los textos detectados del documento o unifica el documento a un tamaño exacto.
          </p>

          {/* Scope */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-2">Aplicar a:</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  scope === 'all'
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                }`}
              >
                Todo el documento ({totalPages})
              </button>
              <button
                type="button"
                onClick={() => setScope('current')}
                className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  scope === 'current'
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                }`}
              >
                Solo página {activePageNumber}
              </button>
            </div>
          </div>

          {/* Relative step buttons */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-2">
              Ajuste proporcional (mantiene jerarquía de títulos):
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[-2, -1, 1, 2].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  disabled={isApplying}
                  onClick={() => triggerApply('delta', delta)}
                  className="py-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-indigo-600 hover:border-indigo-400 text-xs font-semibold text-white transition-colors flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  {delta < 0 ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  <span>{Math.abs(delta)} pt</span>
                </button>
              ))}
            </div>
          </div>

          {/* Exact fixed size */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">O fijar tamaño exacto para todo:</span>
              <span className="font-mono font-semibold text-indigo-300">{fixedSize} pt</span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={6}
                max={36}
                value={fixedSize}
                onChange={(e) => setFixedSize(Number(e.target.value))}
                className="flex-1 accent-indigo-500"
              />
              <button
                type="button"
                disabled={isApplying}
                onClick={() => triggerApply('fixed', fixedSize)}
                className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-50 shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Aplicar</span>
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeAddedTexts}
              onChange={(e) => setIncludeAddedTexts(e.target.checked)}
              className="rounded border-slate-600 bg-slate-950 accent-indigo-500"
            />
            <span>Incluir textos añadidos libremente</span>
          </label>
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-slate-950/60">
          <button
            type="button"
            disabled={isApplying}
            onClick={() => {
              onResetOriginal(scope);
              onClose();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-amber-400 hover:text-amber-300 hover:bg-amber-950/40 rounded-md transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar originales</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
