import React, { useRef, useState, useEffect } from 'react';
import {
  X,
  PenTool,
  Type,
  Stamp as StampIcon,
  RotateCcw,
  Check,
} from 'lucide-react';

interface SignatureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveSignature: (dataUrl: string, label?: string) => void;
  onSaveStamp: (stampText: string, color: string, date: string) => void;
  initialTab?: 'signature' | 'stamp';
}

const PRESET_STAMPS = [
  { text: 'APROBADO', color: '#16a34a' },
  { text: 'FIRMADO DIGITALMENTE', color: '#2563eb' },
  { text: 'CONFIDENCIAL', color: '#dc2626' },
  { text: 'BORRADOR', color: '#6b7280' },
  { text: 'PAGADO', color: '#059669' },
  { text: 'COPIA ORIGINAL', color: '#9333ea' },
  { text: 'REVISADO Y VALIDADO', color: '#0284c7' },
];

export const SignatureModal: React.FC<SignatureModalProps> = ({
  isOpen,
  onClose,
  onSaveSignature,
  onSaveStamp,
  initialTab = 'signature',
}) => {
  const [tab, setTab] = useState<'draw' | 'type' | 'stamp'>('draw');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [penColor, setPenColor] = useState('#0f172a');

  // Type signature state
  const [typedName, setTypedName] = useState('');
  const [typedFont, setTypedFont] = useState<'cursive' | 'serif'>('cursive');

  // Stamp state
  const [selectedStamp, setSelectedStamp] = useState(PRESET_STAMPS[0]);
  const [customStampText, setCustomStampText] = useState('');
  const [stampDate, setStampDate] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    if (initialTab === 'stamp') {
      setTab('stamp');
    } else {
      setTab('draw');
    }
  }, [initialTab, isOpen]);

  // Canvas drawing setup
  useEffect(() => {
    if (tab === 'draw' && canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = penColor;
      }
    }
  }, [tab, penColor]);

  if (!isOpen) return null;

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleApplySignature = () => {
    if (tab === 'draw') {
      const canvas = canvasRef.current;
      if (!canvas || !hasDrawn) return;
      onSaveSignature(canvas.toDataURL('image/png'), 'Firma manuscrita');
      onClose();
    } else if (tab === 'type') {
      if (!typedName.trim()) return;
      // Render typed text to temporary canvas to get clean PNG
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = 450;
      tempCanvas.height = 160;
      const ctx = tempCanvas.getContext('2d');
      if (ctx) {
        ctx.font = typedFont === 'cursive' ? 'italic 38px "Brush Script MT", "Caveat", cursive' : '32px "Times New Roman", serif';
        ctx.fillStyle = penColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(typedName, 225, 80);

        onSaveSignature(tempCanvas.toDataURL('image/png'), typedName);
        onClose();
      }
    } else if (tab === 'stamp') {
      const textToUse = customStampText.trim() || selectedStamp.text;
      onSaveStamp(textToUse, selectedStamp.color, stampDate);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden text-slate-100 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
              {tab === 'stamp' ? <StampIcon className="w-4 h-4" /> : <PenTool className="w-4 h-4" />}
            </div>
            <h3 className="font-semibold text-sm">
              {tab === 'stamp' ? 'Insertar Sello Oficial' : 'Firmar Documento'}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex border-b border-slate-800 bg-slate-950/40 p-1">
          <button
            onClick={() => setTab('draw')}
            className={`flex-1 py-2 text-xs font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'draw' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Dibujar Firma</span>
          </button>
          <button
            onClick={() => setTab('type')}
            className={`flex-1 py-2 text-xs font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'type' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Escribir Nombre</span>
          </button>
          <button
            onClick={() => setTab('stamp')}
            className={`flex-1 py-2 text-xs font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'stamp' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <StampIcon className="w-3.5 h-3.5" />
            <span>Sellos Oficiales</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5">
          {tab === 'draw' && (
            <div className="space-y-3">
              <div className="relative border border-slate-700 bg-white rounded-lg overflow-hidden cursor-crosshair">
                <canvas
                  ref={canvasRef}
                  width={440}
                  height={170}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                  className="w-full h-[170px] block"
                />
                {!hasDrawn && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-400 text-xs italic">
                    Dibuja tu firma aquí con el ratón o dedo
                  </div>
                )}
                <div className="absolute bottom-2 left-4 right-4 border-b border-dashed border-slate-300 pointer-events-none" />
              </div>

              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Color tinta:</span>
                  {['#0f172a', '#1e3a8a', '#166534'].map((col) => (
                    <button
                      key={col}
                      onClick={() => setPenColor(col)}
                      className={`w-5 h-5 rounded-full border ${
                        penColor === col ? 'ring-2 ring-indigo-400 border-white' : 'border-slate-500'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>

                <button
                  onClick={clearCanvas}
                  className="flex items-center gap-1 text-slate-400 hover:text-rose-400 text-xs"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Borrar</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'type' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Tu nombre completo:
                </label>
                <input
                  type="text"
                  placeholder="Ej: Carlos Méndez Ruiz"
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Preview */}
              <div className="border border-slate-700 bg-white rounded-lg p-6 flex items-center justify-center min-h-[120px]">
                <span
                  style={{
                    color: penColor,
                    fontFamily: typedFont === 'cursive' ? '"Brush Script MT", cursive' : 'serif',
                    fontSize: typedFont === 'cursive' ? '32px' : '28px',
                    fontStyle: 'italic',
                  }}
                >
                  {typedName.trim() || 'Previsualización de firma'}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Estilo:</span>
                  <button
                    onClick={() => setTypedFont('cursive')}
                    className={`px-2.5 py-1 rounded text-xs ${
                      typedFont === 'cursive' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Cursiva
                  </button>
                  <button
                    onClick={() => setTypedFont('serif')}
                    className={`px-2.5 py-1 rounded text-xs ${
                      typedFont === 'serif' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Formal Serif
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Color:</span>
                  {['#0f172a', '#1e3a8a', '#166534'].map((col) => (
                    <button
                      key={col}
                      onClick={() => setPenColor(col)}
                      className={`w-5 h-5 rounded-full border ${
                        penColor === col ? 'ring-2 ring-indigo-400 border-white' : 'border-slate-500'
                      }`}
                      style={{ backgroundColor: col }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'stamp' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-2">
                  Selecciona un sello predefinido:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {PRESET_STAMPS.map((st) => {
                    const isSelected = selectedStamp.text === st.text;
                    return (
                      <button
                        key={st.text}
                        onClick={() => {
                          setSelectedStamp(st);
                          setCustomStampText('');
                        }}
                        className={`p-2.5 rounded-lg border text-left transition-all flex items-center justify-between ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-950/30'
                            : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                        }`}
                      >
                        <div
                          className="font-bold text-[11px] tracking-wider uppercase"
                          style={{ color: st.color }}
                        >
                          {st.text}
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    O texto personalizado:
                  </label>
                  <input
                    type="text"
                    placeholder="Ej: PAGADO 100%"
                    value={customStampText}
                    onChange={(e) => setCustomStampText(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Fecha de verificación:
                  </label>
                  <input
                    type="date"
                    value={stampDate}
                    onChange={(e) => setStampDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-800 bg-slate-950/60">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={handleApplySignature}
            disabled={tab === 'draw' && !hasDrawn && !typedName}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:pointer-events-none rounded-md transition-colors shadow-sm"
          >
            Insertar en la Página
          </button>
        </div>
      </div>
    </div>
  );
};
