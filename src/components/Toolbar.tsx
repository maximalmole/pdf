import React, { useRef } from 'react';
import {
  FileEdit,
  MousePointer,
  Type,
  PenTool,
  Highlighter,
  FileSignature,
  Stamp,
  EyeOff,
  Image as ImageIcon,
  Undo2,
  Redo2,
  Trash2,
  Bold,
  Italic,
  Underline,
  Minus,
  Plus,
  Palette,
  Pipette,
  Check,
  ClipboardEdit,
  Hash,
  ALargeSmall,
  Languages,
} from 'lucide-react';
import type { ToolMode, FontFamilyType } from '../types/pdf';

interface ToolbarProps {
  activeTool: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
  // Drawing & text properties
  selectedColor: string;
  onColorChange: (color: string) => void;
  strokeWidth: number;
  onStrokeWidthChange: (width: number) => void;
  fontSize: number;
  onFontSizeChange: (size: number) => void;
  fontFamily: FontFamilyType;
  onFontFamilyChange: (font: FontFamilyType) => void;
  isBold: boolean;
  onToggleBold: () => void;
  isItalic: boolean;
  onToggleItalic: () => void;
  isUnderline: boolean;
  onToggleUnderline: () => void;
  textBgColor: string;
  onTextBgColorChange: (bg: string) => void;
  onOpenSignatureModal: () => void;
  onOpenStampModal: () => void;
  onUploadImageOverlay: (file: File) => void;
  onClearPageDrawings: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undoCount?: number;
  redoCount?: number;
  modifiedCount?: number;
  formFieldsCount?: number;
  pageNumbersEnabled?: boolean;
  onOpenPageNumbersModal?: () => void;
  onOpenGlobalFontModal?: () => void;
  onOpenTranslateTool?: () => void;
}

const COLOR_PALETTE = [
  { name: 'Negro', value: '#000000' },
  { name: 'Gris Grafito', value: '#334155' },
  { name: 'Azul', value: '#2563eb' },
  { name: 'Azul Marino', value: '#1e3a8a' },
  { name: 'Rojo', value: '#dc2626' },
  { name: 'Verde', value: '#16a34a' },
  { name: 'Ámbar / Naranja', value: '#d97706' },
  { name: 'Púrpura', value: '#9333ea' },
  { name: 'Blanco', value: '#ffffff' },
];

const FONT_PRESETS = [
  { label: '8 pt (Muy pequeña)', value: 8 },
  { label: '9 pt', value: 9 },
  { label: '10 pt (Formularios/Tablas)', value: 10 },
  { label: '11 pt', value: 11 },
  { label: '12 pt (Estándar documento)', value: 12 },
  { label: '14 pt (Normal grande)', value: 14 },
  { label: '16 pt (Subtítulo)', value: 16 },
  { label: '18 pt (Destacado)', value: 18 },
  { label: '20 pt (Título)', value: 20 },
  { label: '24 pt', value: 24 },
  { label: '28 pt', value: 28 },
  { label: '32 pt (Encabezado)', value: 32 },
  { label: '36 pt', value: 36 },
  { label: '48 pt (Gigante)', value: 48 },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  activeTool,
  onSelectTool,
  selectedColor,
  onColorChange,
  strokeWidth,
  onStrokeWidthChange,
  fontSize,
  onFontSizeChange,
  fontFamily,
  onFontFamilyChange,
  isBold,
  onToggleBold,
  isItalic,
  onToggleItalic,
  isUnderline,
  onToggleUnderline,
  textBgColor,
  onTextBgColorChange,
  onOpenSignatureModal,
  onOpenStampModal,
  onUploadImageOverlay,
  onClearPageDrawings,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  undoCount = 0,
  redoCount = 0,
  modifiedCount = 0,
  formFieldsCount = 0,
  pageNumbersEnabled = false,
  onOpenPageNumbersModal,
  onOpenGlobalFontModal,
  onOpenTranslateTool,
}) => {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const colorPickerRef = useRef<HTMLInputElement>(null);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      onUploadImageOverlay(e.target.files[0]);
    }
  };

  const isTextMode = activeTool === 'text' || activeTool === 'edit_native_text';

  return (
    <div className="bg-[#051008] border-b border-emerald-500/20 px-2.5 md:px-3 py-2 flex flex-col md:flex-row md:flex-wrap items-stretch md:items-center justify-between gap-2 text-xs z-20 shadow-sm">
      {/* Primary Tool buttons (horizontally scrollable on mobile, wrapped on desktop) */}
      <div className="flex flex-nowrap md:flex-wrap items-center gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-800 overflow-x-auto md:overflow-visible no-scrollbar">
        {/* Native Text Direct Editor Mode */}
        <button
          onClick={() => onSelectTool('edit_native_text')}
          title="Modo Edición Directa: Haz clic en cualquier texto del PDF para editarlo in-situ sin tapar la estructura"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-all ${
            activeTool === 'edit_native_text'
              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-950/40 ring-1 ring-emerald-400'
              : 'text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/30'
          }`}
        >
          <FileEdit className="w-3.5 h-3.5 text-emerald-300" />
          <span>Editar Texto del PDF</span>
          {modifiedCount > 0 && (
            <span className="ml-1 px-1.5 py-0.2 bg-emerald-500 text-[10px] text-white rounded-full font-mono">
              {modifiedCount}
            </span>
          )}
        </button>

        <div className="h-4 w-px bg-slate-800 mx-1" />

        <button
          onClick={() => onSelectTool('select')}
          title="Seleccionar / Mover elementos creados"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'select'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <MousePointer className="w-3.5 h-3.5" />
          <span>Mover</span>
        </button>

        <button
          onClick={() => onSelectTool('text')}
          title="Añadir nuevo texto libre con fondo transparente y opciones de formato"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'text'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>Añadir Texto</span>
        </button>

        <button
          onClick={() => onSelectTool('draw')}
          title="Pluma para dibujar o escribir a mano alzada"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'draw'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <PenTool className="w-3.5 h-3.5" />
          <span>Dibujo</span>
        </button>

        <button
          onClick={() => onSelectTool('highlight')}
          title="Resaltador transparente"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'highlight'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Highlighter className="w-3.5 h-3.5" />
          <span>Resaltar</span>
        </button>

        <button
          onClick={onOpenSignatureModal}
          title="Firma digital (Dibujar o escribir)"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'signature'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <FileSignature className="w-3.5 h-3.5" />
          <span>Firma</span>
        </button>

        <button
          onClick={onOpenStampModal}
          title="Sellos oficiales (Aprobado, Confidencial...)"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'stamp'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <Stamp className="w-3.5 h-3.5" />
          <span>Sello</span>
        </button>

        <button
          onClick={() => onSelectTool('redaction')}
          title="Censurar datos sensibles (Caja negra)"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'redaction'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
          }`}
        >
          <EyeOff className="w-3.5 h-3.5" />
          <span>Censurar</span>
        </button>

        <input
          type="file"
          ref={imageInputRef}
          onChange={handleImageChange}
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
        />
        <button
          onClick={() => imageInputRef.current?.click()}
          title="Insertar imagen o logotipo sobre el PDF"
          className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>Imagen</span>
        </button>

        <div className="h-4 w-px bg-slate-800 mx-0.5 shrink-0" />

        <button
          onClick={() => onSelectTool('form_fill')}
          title="Detectar y llenar campos de formulario (o haz clic en un espacio en blanco para crear un campo)"
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors ${
            activeTool === 'form_fill'
              ? 'bg-cyan-600 text-white shadow-sm'
              : 'text-cyan-400 hover:text-cyan-300 hover:bg-cyan-950/30'
          }`}
        >
          <ClipboardEdit className="w-3.5 h-3.5" />
          <span>Formularios</span>
          {formFieldsCount > 0 && (
            <span className="px-1.5 py-0.2 bg-cyan-500/30 border border-cyan-400/50 text-[10px] text-white rounded-full font-mono">
              {formFieldsCount}
            </span>
          )}
        </button>

        {onOpenPageNumbersModal && (
          <button
            onClick={onOpenPageNumbersModal}
            title="Agregar o editar números de página"
            className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors relative"
          >
            <Hash className="w-3.5 h-3.5 text-indigo-400" />
            <span>Núm. Página</span>
            {pageNumbersEnabled && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Numeración activa" />
            )}
          </button>
        )}

        {onOpenGlobalFontModal && (
          <button
            onClick={onOpenGlobalFontModal}
            title="Modificar en automático el tamaño de letra de todo el documento"
            className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <ALargeSmall className="w-3.5 h-3.5 text-[#00ff66]" />
            <span>Tamaño Global</span>
          </button>
        )}

        {onOpenTranslateTool && (
          <button
            onClick={onOpenTranslateTool}
            title="Traducir el PDF a otro idioma"
            className="shrink-0 whitespace-nowrap flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium text-indigo-300 hover:text-white hover:bg-indigo-950/50 transition-colors"
          >
            <Languages className="w-3.5 h-3.5" />
            <span>Traducir</span>
          </button>
        )}
      </div>

      {/* Secondary Context Controls (horizontally scrollable on mobile, wrapped on desktop) */}
      <div className="flex flex-nowrap md:flex-wrap items-center gap-2 overflow-x-auto md:overflow-visible no-scrollbar">
        {/* TEXT SPECIFIC CONTROLS (Font, Size Stepper, Formatting, Transparent BG, Color) */}
        {isTextMode && (
          <div className="shrink-0 flex flex-nowrap md:flex-wrap items-center gap-1.5 bg-slate-900/90 p-1 rounded-lg border border-slate-800">
            {/* 1. FONT FAMILY / ESTILO DE LETRA */}
            <div className="flex items-center gap-1" title="Estilo / Familia de letra">
              <span className="text-[10px] text-slate-400 font-medium pl-1 hidden xl:inline">Fuente:</span>
              <select
                value={fontFamily}
                onChange={(e) => onFontFamilyChange(e.target.value as FontFamilyType)}
                className="bg-slate-800 border border-slate-700 text-slate-200 rounded px-2 py-1 text-xs focus:ring-1 focus:ring-indigo-500 outline-none cursor-pointer"
                title="Seleccionar tipo de letra"
              >
                <option value="Helvetica">Arial / Helvetica (Limpia)</option>
                <option value="TimesRoman">Times New Roman (Serif)</option>
                <option value="Courier">Courier (Monospace / Código)</option>
              </select>
            </div>

            <div className="h-4 w-px bg-slate-800 mx-0.5" />

            {/* 2. FONT SIZE CONTROLS (Stepper - / Input / Stepper + / Presets) */}
            <div className="flex items-center gap-1" title="Tamaño de letra">
              <span className="text-[10px] text-slate-400 font-medium pl-1 hidden xl:inline">Tamaño:</span>
              
              {/* Decrease button */}
              <button
                type="button"
                onClick={() => onFontSizeChange(Math.max(6, fontSize - 1))}
                className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors"
                title="Reducir tamaño (1pt)"
              >
                <Minus className="w-3 h-3" />
              </button>

              {/* Direct numeric input */}
              <input
                type="number"
                min={6}
                max={96}
                value={fontSize}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!isNaN(val) && val >= 6 && val <= 96) {
                    onFontSizeChange(val);
                  }
                }}
                className="w-10 bg-slate-800 border border-slate-700 text-slate-100 text-center rounded py-0.5 text-xs font-mono focus:ring-1 focus:ring-indigo-500 outline-none"
                title="Escribe un tamaño exacto (6 a 96 pt)"
              />

              {/* Increase button */}
              <button
                type="button"
                onClick={() => onFontSizeChange(Math.min(96, fontSize + 1))}
                className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-colors"
                title="Aumentar tamaño (1pt)"
              >
                <Plus className="w-3 h-3" />
              </button>

              {/* Presets dropdown */}
              <select
                value={fontSize}
                onChange={(e) => onFontSizeChange(Number(e.target.value))}
                className="bg-slate-800 border border-slate-700 text-slate-300 rounded px-1.5 py-1 text-xs cursor-pointer focus:ring-1 focus:ring-indigo-500 outline-none w-16"
                title="Lista rápida de tamaños"
              >
                {FONT_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.value} pt
                  </option>
                ))}
              </select>
            </div>

            <div className="h-4 w-px bg-slate-800 mx-0.5" />

            {/* 3. FORMATTING (Bold, Italic, Underline) */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onToggleBold}
                className={`p-1.5 rounded transition-colors ${
                  isBold ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200 bg-slate-800'
                }`}
                title="Negrita (Bold)"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onToggleItalic}
                className={`p-1.5 rounded transition-colors ${
                  isItalic ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200 bg-slate-800'
                }`}
                title="Cursiva (Italic)"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onToggleUnderline}
                className={`p-1.5 rounded transition-colors ${
                  isUnderline ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200 bg-slate-800'
                }`}
                title="Subrayado (Underline)"
              >
                <Underline className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="h-4 w-px bg-slate-800 mx-0.5" />

            {/* 4. BACKGROUND OPACITY / TRANSPARENT OPTION */}
            {/* The user explicitly requested: "trata que sea transparente para que no borre con el color del recuadro la estructura del pdf" */}
            <div className="flex items-center gap-1" title="Fondo del texto">
              <span className="text-[10px] text-slate-400 font-medium pl-1 hidden xl:inline">Fondo:</span>
              <button
                type="button"
                onClick={() => {
                  if (textBgColor === 'transparent') {
                    onTextBgColorChange('#ffffff');
                  } else {
                    onTextBgColorChange('transparent');
                  }
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors border ${
                  textBgColor === 'transparent'
                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/80 font-medium'
                    : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
                title={
                  textBgColor === 'transparent'
                    ? 'Fondo transparente activo (Recomendado: no borra líneas ni tablas)'
                    : 'Fondo blanco activo (Tapa el texto original con blanco). Haz clic para hacerlo transparente.'
                }
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs border border-slate-500"
                  style={{
                    backgroundColor: textBgColor === 'transparent' ? 'transparent' : textBgColor,
                    backgroundImage: textBgColor === 'transparent' ? 'repeating-linear-gradient(45deg, #000 0, #000 2px, #fff 0, #fff 4px)' : 'none',
                  }}
                />
                <span className="text-[11px]">
                  {textBgColor === 'transparent' ? 'Transparente' : 'Fondo Blanco'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* 5. COLOR PALETTE + CUSTOM COLOR PICKER */}
        {(activeTool === 'draw' || activeTool === 'highlight' || isTextMode) && (
          <div className="shrink-0 flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-lg border border-slate-800">
            <span className="text-[10px] text-slate-400 font-medium pl-1 hidden xl:inline">Color:</span>
            <div className="flex items-center gap-1">
              {COLOR_PALETTE.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => onColorChange(c.value)}
                  title={`${c.name} (${c.value})`}
                  className={`w-4 h-4 rounded-full border transition-transform ${
                    selectedColor.toLowerCase() === c.value.toLowerCase()
                      ? 'scale-125 border-white ring-2 ring-indigo-400'
                      : 'border-slate-600 hover:scale-110'
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}

              {/* Native Color Picker for unlimited custom hex colors */}
              <input
                type="color"
                ref={colorPickerRef}
                value={selectedColor.startsWith('#') && selectedColor.length === 7 ? selectedColor : '#000000'}
                onChange={(e) => onColorChange(e.target.value)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => colorPickerRef.current?.click()}
                title="Elegir cualquier otro color personalizado..."
                className="w-5 h-5 rounded-full border border-slate-600 hover:border-slate-300 flex items-center justify-center bg-gradient-to-tr from-pink-500 via-amber-400 to-cyan-400 transition-transform hover:scale-110 ml-0.5"
              >
                <Palette className="w-2.5 h-2.5 text-white drop-shadow" />
              </button>
            </div>
          </div>
        )}

        {/* Drawing stroke width */}
        {(activeTool === 'draw' || activeTool === 'highlight') && (
          <div className="shrink-0 flex items-center gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-800">
            <span className="text-slate-400 text-[10px] hidden sm:inline pl-1">Grosor:</span>
            {[2, 4, 8].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onStrokeWidthChange(w)}
                className={`w-5 h-5 rounded flex items-center justify-center font-mono text-[10px] ${
                  strokeWidth === w
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-400 bg-slate-800 hover:text-slate-200'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        )}

        {/* Global Undo / Redo & Clear for drawings */}
        <div className="shrink-0 flex items-center gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-800">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={
              undoCount > 0
                ? `Deshacer última acción (Ctrl+Z) · ${undoCount} en historial`
                : 'Deshacer (Ctrl+Z)'
            }
            aria-label="Deshacer"
            className="flex items-center gap-1 px-1.5 py-1 rounded text-slate-300 hover:text-[#00ff66] bg-slate-800/80 hover:bg-emerald-950/50 transition-colors disabled:opacity-35 disabled:pointer-events-none"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline text-[11px] font-medium">Deshacer</span>
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={
              redoCount > 0
                ? `Rehacer acción (Ctrl+Y) · ${redoCount} disponibles`
                : 'Rehacer (Ctrl+Y)'
            }
            aria-label="Rehacer"
            className="flex items-center gap-1 px-1.5 py-1 rounded text-slate-300 hover:text-[#00ff66] bg-slate-800/80 hover:bg-emerald-950/50 transition-colors disabled:opacity-35 disabled:pointer-events-none"
          >
            <Redo2 className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline text-[11px] font-medium">Rehacer</span>
          </button>
          <div className="h-4 w-px bg-slate-800 mx-0.5" />
          <button
            type="button"
            onClick={onClearPageDrawings}
            title="Borrar todos los trazos de esta página"
            aria-label="Borrar todos los trazos"
            className="p-1 rounded text-slate-400 hover:text-rose-400 bg-slate-800/80 hover:bg-slate-700 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
