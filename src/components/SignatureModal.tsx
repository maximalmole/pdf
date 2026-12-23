import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  X,
  PenTool,
  Type,
  Stamp as StampIcon,
  RotateCcw,
  Check,
  ImagePlus,
  Upload,
} from 'lucide-react';

interface SignatureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveSignature: (dataUrl: string, label?: string, naturalWidth?: number, naturalHeight?: number) => void;
  onSaveStamp: (stampText: string, color: string, date: string) => void;
  onSaveImageStamp?: (dataUrl: string, naturalWidth: number, naturalHeight: number) => void;
  initialTab?: 'signature' | 'stamp' | 'image_stamp';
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

type ModalTab = 'draw' | 'type' | 'stamp' | 'image_stamp';

export const SignatureModal: React.FC<SignatureModalProps> = ({
  isOpen,
  onClose,
  onSaveSignature,
  onSaveStamp,
  onSaveImageStamp,
  initialTab = 'signature',
}) => {
  const [tab, setTab] = useState<ModalTab>('draw');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stampInputRef = useRef<HTMLInputElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [penColor, setPenColor] = useState('#0f172a');

  // Type signature state
  const [typedName, setTypedName] = useState('');
  const [typedFont, setTypedFont] = useState<'cursive' | 'serif'>('cursive');

  // Official text stamp state
  const [selectedStamp, setSelectedStamp] = useState(PRESET_STAMPS[0]);
  const [customStampText, setCustomStampText] = useState('');
  const [stampDate, setStampDate] = useState(() => new Date().toISOString().slice(0, 10));

  // PNG / Image stamp state
  const [rawStampDataUrl, setRawStampDataUrl] = useState<string | null>(null);
  const [processedStampDataUrl, setProcessedStampDataUrl] = useState<string | null>(null);
  const [stampNaturalSize, setStampNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [stampOpacity, setStampOpacity] = useState<number>(100);
  const [removeWhiteBg, setRemoveWhiteBg] = useState<boolean>(false);
  const [stampError, setStampError] = useState<string | null>(null);
  const [stampFileName, setStampFileName] = useState<string>('');

  // Reset modal state on open
  useEffect(() => {
    if (!isOpen) return;
    if (initialTab === 'stamp') {
      setTab('stamp');
    } else if (initialTab === 'image_stamp') {
      setTab('image_stamp');
    } else {
      setTab('draw');
    }
    setIsDrawing(false);
    setHasDrawn(false);
    setStampError(null);
    setTimeout(() => {
      if (canvasRef.current) {
        const ctx = canvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      }
    }, 0);
  }, [initialTab, isOpen]);

  // Canvas drawing context settings
  useEffect(() => {
    if (tab === 'draw' && canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      if (ctx) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.strokeStyle = penColor;
      }
    }
  }, [tab, penColor, isOpen]);

  // Reprocess uploaded PNG/image stamp when opacity or white background removal changes
  const processStampImage = useCallback(
    async (src: string, opacityPercent: number, stripWhite: boolean) => {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('No se pudo cargar la imagen seleccionada.'));
        img.src = src;
      });

      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 300;
      canvas.height = img.naturalHeight || 300;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalAlpha = Math.max(0.1, Math.min(1, opacityPercent / 100));
      ctx.drawImage(img, 0, 0);

      if (stripWhite) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          // Luminance & near-white check with soft feathering
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const maxDiff = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
          if (lum > 240 && maxDiff < 25) {
            data[i + 3] = 0;
          } else if (lum > 218 && maxDiff < 28) {
            const factor = (240 - lum) / 22;
            data[i + 3] = Math.round(data[i + 3] * factor);
          }
        }
        ctx.putImageData(imgData, 0, 0);
      }

      setStampNaturalSize({ w: canvas.width, h: canvas.height });
      setProcessedStampDataUrl(canvas.toDataURL('image/png'));
    },
    []
  );

  useEffect(() => {
    if (!rawStampDataUrl) {
      setProcessedStampDataUrl(null);
      return;
    }
    processStampImage(rawStampDataUrl, stampOpacity, removeWhiteBg).catch(() => {
      setStampError('No se pudo procesar la imagen del sello.');
    });
  }, [rawStampDataUrl, stampOpacity, removeWhiteBg, processStampImage]);

  if (!isOpen) return null;

  // Accurate coordinate mapping accounting for CSS display size vs internal canvas pixels
  const getCanvasPoint = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if ('touches' in e) e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getCanvasPoint(e, canvas);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if ('touches' in e) e.preventDefault();
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x, y } = getCanvasPoint(e, canvas);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.beginPath();
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleStampFileChange = (file: File) => {
    setStampError(null);
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      setStampError('Selecciona una imagen PNG, JPG o WebP válida.');
      return;
    }
    setStampFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setRawStampDataUrl(ev.target.result);
      }
    };
    reader.onerror = () => setStampError('Error al leer el archivo de imagen.');
    reader.readAsDataURL(file);
  };

  const isSubmitDisabled =
    (tab === 'draw' && !hasDrawn) ||
    (tab === 'type' && !typedName.trim()) ||
    (tab === 'image_stamp' && !processedStampDataUrl);

  const handleApply = () => {
    if (isSubmitDisabled) return;

    if (tab === 'draw') {
      const canvas = canvasRef.current;
      if (!canvas || !hasDrawn) return;
      onSaveSignature(canvas.toDataURL('image/png'), 'Firma manuscrita', canvas.width, canvas.height);
      onClose();
    } else if (tab === 'type') {
      if (!typedName.trim()) return;
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = 480;
      tempCanvas.height = 160;
      const ctx = tempCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
        ctx.font =
          typedFont === 'cursive'
            ? 'italic 44px "Brush Script MT", "Segoe Script", "Apple Chancery", cursive'
            : 'italic 36px "Times New Roman", Georgia, serif';
        ctx.fillStyle = penColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(typedName.trim(), 240, 82);
        onSaveSignature(tempCanvas.toDataURL('image/png'), typedName.trim(), tempCanvas.width, tempCanvas.height);
        onClose();
      }
    } else if (tab === 'stamp') {
      const textToUse = customStampText.trim() || selectedStamp.text;
      onSaveStamp(textToUse, selectedStamp.color, stampDate);
      onClose();
    } else if (tab === 'image_stamp' && processedStampDataUrl) {
      if (onSaveImageStamp) {
        onSaveImageStamp(processedStampDataUrl, stampNaturalSize.w || 200, stampNaturalSize.h || 200);
      } else {
        onSaveSignature(processedStampDataUrl, stampFileName || 'Sello PNG', stampNaturalSize.w, stampNaturalSize.h);
      }
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl shadow-2xl max-w-xl w-full overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-indigo-600/20 text-indigo-400 flex items-center justify-center">
              {tab === 'stamp' ? (
                <StampIcon className="w-4 h-4" />
              ) : tab === 'image_stamp' ? (
                <ImagePlus className="w-4 h-4" />
              ) : (
                <PenTool className="w-4 h-4" />
              )}
            </div>
            <h3 className="font-semibold text-sm">
              {tab === 'stamp'
                ? 'Insertar Sello Oficial'
                : tab === 'image_stamp'
                ? 'Insertar Sello PNG / Imagen'
                : 'Firmar Documento'}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950/40 p-1 gap-1">
          <button
            onClick={() => setTab('draw')}
            className={`py-2 px-1 text-[11px] font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'draw' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <PenTool className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Dibujar Firma</span>
          </button>
          <button
            onClick={() => setTab('type')}
            className={`py-2 px-1 text-[11px] font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'type' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Type className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Escribir</span>
          </button>
          <button
            onClick={() => setTab('stamp')}
            className={`py-2 px-1 text-[11px] font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'stamp' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <StampIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Sellos Texto</span>
          </button>
          <button
            onClick={() => setTab('image_stamp')}
            className={`py-2 px-1 text-[11px] font-medium rounded flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'image_stamp' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Sello PNG</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5">
          {tab === 'draw' && (
            <div className="space-y-3">
              <div className="relative border border-slate-700 bg-white rounded-lg overflow-hidden cursor-crosshair">
                <canvas
                  ref={canvasRef}
                  width={520}
                  height={190}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                  className="w-full h-[180px] block touch-none"
                />
                {!hasDrawn && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-400 text-xs italic">
                    Dibuja tu firma aquí con el ratón o el dedo
                  </div>
                )}
                <div className="absolute bottom-3 left-5 right-5 border-b border-dashed border-slate-300 pointer-events-none" />
              </div>

              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Color tinta:</span>
                  {['#0f172a', '#1e3a8a', '#166534'].map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setPenColor(col)}
                      className={`w-5 h-5 rounded-full border ${
                        penColor === col ? 'ring-2 ring-indigo-400 border-white' : 'border-slate-500'
                      }`}
                      style={{ backgroundColor: col }}
                      title={col}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={clearCanvas}
                  className="flex items-center gap-1 text-slate-400 hover:text-rose-400 text-xs"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Borrar firma</span>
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
                    fontFamily:
                      typedFont === 'cursive'
                        ? '"Brush Script MT", "Segoe Script", cursive'
                        : '"Times New Roman", Georgia, serif',
                    fontSize: typedFont === 'cursive' ? '34px' : '28px',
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
                    type="button"
                    onClick={() => setTypedFont('cursive')}
                    className={`px-2.5 py-1 rounded text-xs ${
                      typedFont === 'cursive' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    Cursiva
                  </button>
                  <button
                    type="button"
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
                      type="button"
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
                        type="button"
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

          {tab === 'image_stamp' && (
            <div className="space-y-4">
              <input
                ref={stampInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.[0]) {
                    handleStampFileChange(e.target.files[0]);
                    e.target.value = '';
                  }
                }}
              />

              {!processedStampDataUrl ? (
                <div
                  onClick={() => stampInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files?.[0]) {
                      handleStampFileChange(e.dataTransfer.files[0]);
                    }
                  }}
                  className="border-2 border-dashed border-slate-700 hover:border-indigo-400 bg-slate-950/60 rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors"
                >
                  <div className="w-11 h-11 rounded-full bg-indigo-950/80 text-indigo-400 flex items-center justify-center mb-3">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-semibold text-slate-200 mb-1">
                    Sube tu sello en PNG, JPG o WebP
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Ideal para sellos de empresa, logos o firmas escaneadas con transparencia
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className="rounded-lg border border-slate-700 p-4 flex items-center justify-center min-h-[150px] max-h-[200px] overflow-hidden relative"
                    style={{
                      backgroundImage:
                        'repeating-conic-gradient(#1e293b 0% 25%, #0f172a 0% 50%)',
                      backgroundSize: '18px 18px',
                    }}
                  >
                    <img
                      src={processedStampDataUrl}
                      alt="Vista previa del sello"
                      className="max-h-[150px] max-w-full object-contain"
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate max-w-[260px]" title={stampFileName}>
                      {stampFileName} ({stampNaturalSize.w}×{stampNaturalSize.h}px)
                    </span>
                    <button
                      type="button"
                      onClick={() => stampInputRef.current?.click()}
                      className="text-indigo-400 hover:text-indigo-300 font-medium"
                    >
                      Cambiar imagen
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1">
                        <span>Opacidad del sello</span>
                        <span className="font-mono text-indigo-300">{stampOpacity}%</span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={100}
                        value={stampOpacity}
                        onChange={(e) => setStampOpacity(Number(e.target.value))}
                        className="w-full accent-indigo-500"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={removeWhiteBg}
                        onChange={(e) => setRemoveWhiteBg(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-900 accent-emerald-500"
                      />
                      <span>Quitar fondo blanco (transparente)</span>
                    </label>
                  </div>
                </div>
              )}

              {stampError && (
                <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/60 rounded px-3 py-2">
                  {stampError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-800 bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={isSubmitDisabled}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:pointer-events-none rounded-md transition-colors shadow-sm"
          >
            Insertar en la Página
          </button>
        </div>
      </div>
    </div>
  );
};
