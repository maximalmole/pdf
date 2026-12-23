import React, { useState, useRef } from 'react';
import JSZip from 'jszip';
import {
  FileCode,
  Upload,
  Download,
  Archive,
  Trash2,
  FolderOpen,
  FileText,
  Sparkles,
  ImagePlus,
  CheckCircle2,
  Receipt,
  ListTree,
} from 'lucide-react';
import {
  parseXmlString,
  generatePdfFromXml,
  formatMoney,
  SAMPLE_CFDI_XML,
  type ParsedXmlDocument,
  type GenericXmlNode,
} from '../utils/xmlInvoicePdf';

interface XmlToPdfPanelProps {
  onOpenInEditor: (bytes: Uint8Array, filename: string) => Promise<void>;
  onBusy: (msg: string | null) => void;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

interface XmlFileEntry {
  id: string;
  name: string;
  parsed: ParsedXmlDocument;
}

const ACCENT_PRESETS = [
  { label: 'Verde Lunaider', value: '#0a8f45' },
  { label: 'Azul Ejecutivo', value: '#1d4ed8' },
  { label: 'Grafito', value: '#1e293b' },
  { label: 'Rojo Vino', value: '#9f1239' },
];

const MAX_XML_BYTES = 5 * 1024 * 1024;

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

const XmlTreePreview: React.FC<{ node: GenericXmlNode; depth?: number }> = ({ node, depth = 0 }) => {
  if (depth > 5) return null;
  return (
    <div className={depth > 0 ? 'pl-4 border-l border-slate-200 ml-1 mt-1' : 'space-y-1'}>
      <div className="text-xs font-mono font-bold text-slate-800">&lt;{node.tag}&gt;</div>
      {node.attributes.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 pl-2 text-[11px] font-mono text-slate-600">
          {node.attributes.map((a, i) => (
            <span key={`${a.key}-${i}`}>
              <strong className="text-slate-700">{a.key}:</strong> {a.value}
            </span>
          ))}
        </div>
      )}
      {node.text && <div className="pl-2 text-xs text-slate-700 break-words">{node.text}</div>}
      {node.children.map((ch, i) => (
        <XmlTreePreview key={`${ch.tag}-${i}`} node={ch} depth={depth + 1} />
      ))}
    </div>
  );
};

export const XmlToPdfPanel: React.FC<XmlToPdfPanelProps> = ({
  onOpenInEditor,
  onBusy,
  onError,
  onSuccess,
}) => {
  const [items, setItems] = useState<XmlFileEntry[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [mode, setMode] = useState<'invoice' | 'structured'>('invoice');
  const [accentColor, setAccentColor] = useState<string>('#0a8f45');
  const [showDigitalSeals, setShowDigitalSeals] = useState<boolean>(true);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);

  const xmlInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const activeItem = items[activeIndex] ?? null;

  const handleAddXmlFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.name.toLowerCase().endsWith('.xml') || f.type.includes('xml')
    );
    if (files.length === 0) {
      onError('Selecciona uno o varios archivos con extensión .xml.');
      return;
    }
    onError(null);
    onSuccess(null);
    onBusy(`Leyendo ${files.length} ${files.length === 1 ? 'archivo XML' : 'archivos XML'}...`);

    const loaded: XmlFileEntry[] = [];
    const failed: string[] = [];
    for (const file of files) {
      if (file.size > MAX_XML_BYTES) {
        failed.push(`${file.name} (supera 5 MB)`);
        continue;
      }
      try {
        const text = await file.text();
        const parsed = parseXmlString(text);
        loaded.push({
          id: `xml-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          parsed,
        });
      } catch (err: any) {
        failed.push(`${file.name} (${err?.message || 'XML inválido'})`);
      }
    }

    onBusy(null);

    if (loaded.length > 0) {
      setItems((prev) => {
        const next = [...prev, ...loaded];
        if (prev.length === 0) {
          setActiveIndex(0);
          setMode(loaded[0].parsed.isInvoiceDetected ? 'invoice' : 'structured');
        }
        return next;
      });
      onSuccess(
        `Se cargaron ${loaded.length} ${loaded.length === 1 ? 'archivo XML' : 'archivos XML'}.`
      );
    }
    if (failed.length > 0) {
      onError(`No se pudieron leer: ${failed.join(', ')}`);
    }
  };

  const handleLoadSampleInvoice = () => {
    onError(null);
    try {
      const parsed = parseXmlString(SAMPLE_CFDI_XML);
      const entry: XmlFileEntry = {
        id: `xml-sample-${Date.now()}`,
        name: 'Factura_Ejemplo_CFDI40.xml',
        parsed,
      };
      setItems([entry]);
      setActiveIndex(0);
      setMode('invoice');
      onSuccess('Factura XML de ejemplo cargada. Ya puedes personalizarla o descargar el PDF.');
    } catch (err: any) {
      onError(err?.message || 'No se pudo cargar el XML de ejemplo.');
    }
  };

  const handleLogoUpload = (file: File) => {
    if (!file.type.startsWith('image/png') && !file.type.startsWith('image/jpeg')) {
      onError('Usa un logo en formato PNG o JPG.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const resolveModeForItem = (item: XmlFileEntry): 'invoice' | 'structured' =>
    mode === 'invoice' && item.parsed.isInvoiceDetected ? 'invoice' : 'structured';

  const handleDownloadActivePdf = async () => {
    if (!activeItem) return;
    onError(null);
    onBusy('Generando factura PDF...');
    try {
      const bytes = await generatePdfFromXml(activeItem.parsed, activeItem.name, {
        mode: resolveModeForItem(activeItem),
        accentColor,
        logoDataUrl,
        showDigitalSeals,
      });
      const outName = activeItem.name.replace(/\.xml$/i, '') + '.pdf';
      downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), outName);
      onSuccess(`PDF generado y descargado como "${outName}".`);
    } catch (err: any) {
      onError(err?.message || 'Error al generar el PDF desde el XML.');
    } finally {
      onBusy(null);
    }
  };

  const handleOpenActiveInEditor = async () => {
    if (!activeItem) return;
    onError(null);
    onBusy('Generando PDF para abrir en el editor...');
    try {
      const bytes = await generatePdfFromXml(activeItem.parsed, activeItem.name, {
        mode: resolveModeForItem(activeItem),
        accentColor,
        logoDataUrl,
        showDigitalSeals,
      });
      const outName = activeItem.name.replace(/\.xml$/i, '') + '.pdf';
      await onOpenInEditor(bytes, outName);
    } catch (err: any) {
      onError(err?.message || 'Error al abrir el PDF en el editor.');
    } finally {
      onBusy(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (items.length === 0) return;
    onError(null);
    onBusy(`Generando ZIP con ${items.length} facturas PDF...`);
    try {
      const zip = new JSZip();
      for (let i = 0; i < items.length; i++) {
        const entry = items[i];
        const bytes = await generatePdfFromXml(entry.parsed, entry.name, {
          mode: resolveModeForItem(entry),
          accentColor,
          logoDataUrl,
          showDigitalSeals,
        });
        const cleanName = entry.name.replace(/\.xml$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_');
        zip.file(`${cleanName}.pdf`, bytes);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, 'XML_a_PDF.zip');
      onSuccess(`ZIP con ${items.length} archivos PDF descargado.`);
    } catch (err: any) {
      onError(err?.message || 'Error al generar el archivo ZIP.');
    } finally {
      onBusy(null);
    }
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.id === id);
      const next = prev.filter((i) => i.id !== id);
      if (activeIndex >= next.length) setActiveIndex(Math.max(0, next.length - 1));
      else if (idx < activeIndex) setActiveIndex((a) => Math.max(0, a - 1));
      return next;
    });
  };

  const inv = activeItem?.parsed.invoice ?? null;
  const effectiveMode = activeItem ? resolveModeForItem(activeItem) : mode;

  return (
    <div className="space-y-5">
      <input
        ref={xmlInputRef}
        type="file"
        multiple
        accept=".xml,application/xml,text/xml"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void handleAddXmlFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={logoInputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) {
            handleLogoUpload(e.target.files[0]);
            e.target.value = '';
          }
        }}
      />

      {/* Header bar */}
      <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <FileCode className="w-4 h-4 text-[#00ff66]" />
            <span>XML a PDF (Factura CFDI y Formato Genérico)</span>
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Convierte facturas XML (CFDI 3.3 / 4.0) en PDF con diseño profesional, o transforma cualquier XML en un documento estructurado. 100% privado en tu navegador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleLoadSampleInvoice}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-700/60"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Probar factura ejemplo</span>
          </button>
          <button
            type="button"
            onClick={() => xmlInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{items.length > 0 ? 'Agregar XML' : 'Subir archivo XML'}</span>
          </button>
        </div>
      </div>

      {/* Empty dropzone */}
      {items.length === 0 && (
        <div
          onClick={() => xmlInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length > 0) void handleAddXmlFiles(e.dataTransfer.files);
          }}
          className="border-2 border-dashed border-indigo-500/40 hover:border-[#00ff66] bg-slate-900/70 rounded-2xl p-12 flex flex-col items-center justify-center text-center cursor-pointer transition-all"
        >
          <div className="w-14 h-14 rounded-full bg-indigo-950 border border-indigo-700/60 flex items-center justify-center text-[#00ff66] mb-4">
            <Upload className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-white mb-1">
            Arrastra tus archivos XML aquí
          </h3>
          <p className="text-xs text-slate-400 max-w-md mb-4">
            Detecta automáticamente facturas CFDI 3.3 / 4.0 (emisor, receptor, UUID, conceptos, impuestos y sellos) o genera un formato PDF legible para cualquier XML.
          </p>
          <span className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white">
            Seleccionar XML
          </span>
        </div>
      )}

      {/* Workspace */}
      {items.length > 0 && activeItem && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Options & File List */}
          <div className="lg:col-span-4 bg-slate-900/85 border border-slate-800 rounded-2xl p-4 space-y-4">
            {/* Uploaded XML list */}
            <div className="space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Archivos cargados ({items.length})
              </h3>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {items.map((entry, idx) => (
                  <div
                    key={entry.id}
                    onClick={() => setActiveIndex(idx)}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-xs ${
                      idx === activeIndex
                        ? 'bg-emerald-950/50 border-[#00ff66]/60 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00ff66] shrink-0" />
                      <span className="truncate font-mono text-[11px]">{entry.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeItem(entry.id);
                      }}
                      className="text-slate-500 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Format mode */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                Formato del PDF
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!activeItem.parsed.isInvoiceDetected}
                  onClick={() => setMode('invoice')}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold border transition-all disabled:opacity-35 ${
                    effectiveMode === 'invoice'
                      ? 'bg-indigo-600 text-white border-indigo-500'
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Factura</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('structured')}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold border transition-all ${
                    effectiveMode === 'structured'
                      ? 'bg-indigo-600 text-white border-indigo-500'
                      : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <ListTree className="w-3.5 h-3.5" />
                  <span>Estructurado</span>
                </button>
              </div>
              {!activeItem.parsed.isInvoiceDetected && (
                <p className="text-[10px] text-slate-400">
                  Este XML no es un CFDI; se usa el formato estructurado genérico.
                </p>
              )}
            </div>

            {/* Color theme */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                Color del encabezado
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setAccentColor(c.value)}
                    title={c.label}
                    className={`w-7 h-7 rounded-lg border-2 transition-transform ${
                      accentColor === c.value ? 'border-[#00ff66] scale-110' : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border border-slate-700"
                  title="Elegir otro color"
                />
              </div>
            </div>

            {/* Logo uploader */}
            {effectiveMode === 'invoice' && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                  Logo de empresa (opcional)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-700"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#00ff66]" />
                    <span>{logoDataUrl ? 'Cambiar logo' : 'Subir PNG / JPG'}</span>
                  </button>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl(null)}
                      className="p-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-400 hover:text-rose-400"
                      title="Quitar logo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showDigitalSeals}
                    onChange={(e) => setShowDigitalSeals(e.target.checked)}
                    className="accent-[#00ff66]"
                  />
                  <span>Incluir sellos digitales y certificados</span>
                </label>
              </div>
            )}

            {/* Actions */}
            <div className="pt-2 border-t border-slate-800 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleDownloadActivePdf}
                className="w-full flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                <Download className="w-4 h-4" />
                <span>Descargar PDF</span>
              </button>
              <button
                type="button"
                onClick={handleOpenActiveInEditor}
                className="w-full flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-950/70 hover:bg-emerald-900/70 text-[#00ff66] border border-emerald-700/60"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Abrir en el Editor (firmar / sellar)</span>
              </button>
              {items.length > 1 && (
                <button
                  type="button"
                  onClick={handleDownloadAllZip}
                  className="w-full flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                >
                  <Archive className="w-3.5 h-3.5 text-[#00ff66]" />
                  <span>Descargar todos ({items.length}) en ZIP</span>
                </button>
              )}
            </div>
          </div>

          {/* Live PDF Paper Preview */}
          <div className="lg:col-span-8 bg-[#030a06] border border-slate-800 rounded-2xl p-4 overflow-x-auto">
            <div className="bg-white text-slate-900 rounded-lg shadow-2xl max-w-[680px] mx-auto overflow-hidden">
              {effectiveMode === 'invoice' && inv ? (
                <div className="p-6 space-y-4 text-xs">
                  {/* Banner */}
                  <div
                    className="rounded-lg p-4 text-white flex flex-wrap items-center justify-between gap-3"
                    style={{ backgroundColor: accentColor }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {logoDataUrl && (
                        <img
                          src={logoDataUrl}
                          alt="Logo"
                          className="w-12 h-12 rounded bg-white object-contain p-1 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-sm leading-tight truncate">
                          {inv.emisor.nombre || 'FACTURA / COMPROBANTE'}
                        </p>
                        <p className="text-[11px] opacity-90">
                          CFDI {inv.version} · {inv.tipoDeComprobante}
                        </p>
                        {inv.emisor.rfc && (
                          <p className="text-[11px] font-mono font-semibold">RFC: {inv.emisor.rfc}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] opacity-80 uppercase font-bold">Folio</p>
                      <p className="text-base font-bold font-mono">
                        {[inv.serie, inv.folio].filter(Boolean).join('-') || 'S/F'}
                      </p>
                      <p className="text-[10px] opacity-90">{inv.fecha.replace('T', ' ')}</p>
                    </div>
                  </div>

                  {/* UUID */}
                  {inv.timbre.uuid && (
                    <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-bold" style={{ color: accentColor }}>
                        FOLIO FISCAL (UUID):
                      </span>
                      <span className="font-mono text-slate-800 break-all">{inv.timbre.uuid}</span>
                    </div>
                  )}

                  {/* Emisor & Receptor */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="border border-slate-200 rounded-md p-3 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase" style={{ color: accentColor }}>
                        Emisor
                      </p>
                      <p className="font-bold text-slate-900">{inv.emisor.nombre || '—'}</p>
                      <p className="text-[11px] text-slate-600">RFC: {inv.emisor.rfc || '—'}</p>
                      <p className="text-[11px] text-slate-600">
                        Régimen fiscal: {inv.emisor.regimenFiscal || '—'}
                      </p>
                    </div>
                    <div className="border border-slate-200 rounded-md p-3 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase" style={{ color: accentColor }}>
                        Receptor
                      </p>
                      <p className="font-bold text-slate-900">{inv.receptor.nombre || '—'}</p>
                      <p className="text-[11px] text-slate-600">
                        RFC: {inv.receptor.rfc || '—'} · C.P.: {inv.receptor.domicilioFiscal || '—'}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Uso CFDI: {inv.receptor.usoCfdi || '—'} · Régimen:{' '}
                        {inv.receptor.regimenFiscal || '—'}
                      </p>
                    </div>
                  </div>

                  {/* Conceptos Table */}
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="text-white" style={{ backgroundColor: accentColor }}>
                          <th className="text-left px-2 py-1.5 font-semibold">Clave</th>
                          <th className="text-left px-2 py-1.5 font-semibold">Cant.</th>
                          <th className="text-left px-2 py-1.5 font-semibold">Descripción</th>
                          <th className="text-right px-2 py-1.5 font-semibold">P. Unit.</th>
                          <th className="text-right px-2 py-1.5 font-semibold">Importe</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inv.conceptos.map((c, idx) => (
                          <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                            <td className="px-2 py-1.5 font-mono text-slate-600">
                              {c.claveProdServ || '—'}
                            </td>
                            <td className="px-2 py-1.5 text-slate-700">
                              {c.cantidad} {c.unidad || c.claveUnidad}
                            </td>
                            <td className="px-2 py-1.5 text-slate-900">{c.descripcion}</td>
                            <td className="px-2 py-1.5 text-right font-mono text-slate-700">
                              {formatMoney(c.valorUnitario, inv.moneda)}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-900">
                              {formatMoney(c.importe, inv.moneda)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Totals */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="text-[11px] text-slate-600 space-y-0.5">
                      {inv.metodoPago && <p><strong>Método:</strong> {inv.metodoPago}</p>}
                      {inv.formaPago && <p><strong>Forma de pago:</strong> {inv.formaPago}</p>}
                      {inv.moneda && <p><strong>Moneda:</strong> {inv.moneda}</p>}
                    </div>
                    <div className="w-56 border border-slate-200 rounded-md overflow-hidden text-[11px]">
                      <div className="flex justify-between px-3 py-1 bg-slate-50">
                        <span className="text-slate-600">Subtotal</span>
                        <span className="font-mono">{formatMoney(inv.subTotal, inv.moneda)}</span>
                      </div>
                      {inv.descuento && parseFloat(inv.descuento) > 0 && (
                        <div className="flex justify-between px-3 py-1">
                          <span className="text-slate-600">Descuento</span>
                          <span className="font-mono">- {formatMoney(inv.descuento, inv.moneda)}</span>
                        </div>
                      )}
                      {inv.totalTrasladados && parseFloat(inv.totalTrasladados) > 0 && (
                        <div className="flex justify-between px-3 py-1">
                          <span className="text-slate-600">Traslados</span>
                          <span className="font-mono">
                            {formatMoney(inv.totalTrasladados, inv.moneda)}
                          </span>
                        </div>
                      )}
                      {inv.totalRetenidos && parseFloat(inv.totalRetenidos) > 0 && (
                        <div className="flex justify-between px-3 py-1">
                          <span className="text-slate-600">Retenciones</span>
                          <span className="font-mono">
                            - {formatMoney(inv.totalRetenidos, inv.moneda)}
                          </span>
                        </div>
                      )}
                      <div
                        className="flex justify-between px-3 py-1.5 text-white font-bold text-xs"
                        style={{ backgroundColor: accentColor }}
                      >
                        <span>TOTAL</span>
                        <span className="font-mono">{formatMoney(inv.total, inv.moneda)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Digital seals preview */}
                  {showDigitalSeals && (inv.timbre.selloCfd || inv.timbre.selloSat) && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200 text-[10px]">
                      {inv.timbre.selloCfd && (
                        <div className="bg-slate-50 border border-slate-200 rounded p-2">
                          <p className="font-bold" style={{ color: accentColor }}>
                            SELLO DIGITAL DEL CFDI
                          </p>
                          <p className="font-mono text-slate-600 break-all">{inv.timbre.selloCfd}</p>
                        </div>
                      )}
                      {inv.timbre.selloSat && (
                        <div className="bg-slate-50 border border-slate-200 rounded p-2">
                          <p className="font-bold" style={{ color: accentColor }}>
                            SELLO DIGITAL DEL SAT
                          </p>
                          <p className="font-mono text-slate-600 break-all">{inv.timbre.selloSat}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 space-y-3">
                  <div
                    className="rounded-lg p-3.5 text-white"
                    style={{ backgroundColor: accentColor }}
                  >
                    <p className="font-bold text-sm">Documento XML: {activeItem.name}</p>
                    <p className="text-[11px] font-mono opacity-90">
                      Elemento raíz: &lt;{activeItem.parsed.rootTag}&gt;
                    </p>
                  </div>
                  <div className="max-h-[55vh] overflow-y-auto pr-1">
                    <XmlTreePreview node={activeItem.parsed.tree} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
