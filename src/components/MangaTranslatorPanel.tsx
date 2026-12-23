import React, { useState, useRef, useEffect, useCallback } from 'react';
import JSZip from 'jszip';
import {
  Upload,
  Languages,
  Download,
  Archive,
  FileText,
  Trash2,
  Eye,
  EyeOff,
  Plus,
  Loader2,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Square,
  Circle,
  CheckCircle2,
  FolderOpen,
} from 'lucide-react';
import type { MangaBubble, MangaPageItem } from '../types/pdf';
import { loadPdfDocument, renderPageToImageDataUrl, imagesToPdf } from '../utils/pdfEngine';

interface MangaTranslatorPanelProps {
  currentPdfBytes: Uint8Array | null;
  currentDocumentName: string;
  currentPageCount: number;
  hasEditsOnCurrentDoc: boolean;
  onExportCurrentDocumentBytes: () => Promise<Uint8Array>;
  targetLanguages: { code: string; label: string }[];
  onBusy: (msg: string | null) => void;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split(/\n+/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

function rgbToHexManga(r: number, g: number, b: number): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return '#' + [c(r), c(g), c(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function medianManga(arr: number[]): number {
  if (arr.length === 0) return 255;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Samples the real bubble background color from its outer edge ring and the real
 * original lettering ink color from contrasting interior pixels on the manga page.
 */
function sampleBubbleColorsFromCanvas(
  ctx: CanvasRenderingContext2D,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  imgW: number,
  imgH: number
): { bgColor: string; textColor: string } {
  const x0 = Math.max(0, Math.floor(bx));
  const y0 = Math.max(0, Math.floor(by));
  const w = Math.max(4, Math.min(imgW - x0, Math.ceil(bw)));
  const h = Math.max(4, Math.min(imgH - y0, Math.ceil(bh)));

  const region = ctx.getImageData(x0, y0, w, h).data;
  const read = (lx: number, ly: number): [number, number, number] => {
    const cx = Math.max(0, Math.min(w - 1, lx));
    const cy = Math.max(0, Math.min(h - 1, ly));
    const i = (cy * w + cx) * 4;
    return [region[i], region[i + 1], region[i + 2]];
  };

  const bgR: number[] = [];
  const bgG: number[] = [];
  const bgB: number[] = [];
  const sx = Math.max(1, Math.floor(w / 16));
  const sy = Math.max(1, Math.floor(h / 16));
  for (let x = 0; x < w; x += sx) {
    const t = read(x, 1);
    const b = read(x, h - 2);
    bgR.push(t[0], b[0]);
    bgG.push(t[1], b[1]);
    bgB.push(t[2], b[2]);
  }
  for (let y = 0; y < h; y += sy) {
    const l = read(1, y);
    const r = read(w - 2, y);
    bgR.push(l[0], r[0]);
    bgG.push(l[1], r[1]);
    bgB.push(l[2], r[2]);
  }

  const mR = medianManga(bgR);
  const mG = medianManga(bgG);
  const mB = medianManga(bgB);

  // Sample core contrasting ink inside the inner 70% of the bubble
  const ink: { dist: number; r: number; g: number; b: number }[] = [];
  const ix0 = Math.floor(w * 0.15);
  const ix1 = Math.ceil(w * 0.85);
  const iy0 = Math.floor(h * 0.15);
  const iy1 = Math.ceil(h * 0.85);
  const stepX = Math.max(1, Math.floor((ix1 - ix0) / 24));
  const stepY = Math.max(1, Math.floor((iy1 - iy0) / 24));
  for (let y = iy0; y < iy1; y += stepY) {
    for (let x = ix0; x < ix1; x += stepX) {
      const [r, g, b] = read(x, y);
      const dist = Math.hypot(r - mR, g - mG, b - mB);
      if (dist > 40) ink.push({ dist, r, g, b });
    }
  }

  let textColor = 0.299 * mR + 0.587 * mG + 0.114 * mB < 128 ? '#ffffff' : '#0f172a';
  if (ink.length > 0) {
    ink.sort((a, b) => b.dist - a.dist);
    const top = ink.slice(0, Math.max(1, Math.floor(ink.length * 0.35)));
    textColor = rgbToHexManga(
      medianManga(top.map((p) => p.r)),
      medianManga(top.map((p) => p.g)),
      medianManga(top.map((p) => p.b))
    );
  }

  return {
    bgColor: rgbToHexManga(mR, mG, mB),
    textColor,
  };
}

function drawBubbleOnCanvas(
  ctx: CanvasRenderingContext2D,
  bubble: MangaBubble,
  imgW: number,
  imgH: number
) {
  if (!bubble.enabled) return;
  const [ymin, xmin, ymax, xmax] = bubble.box2d;
  const x = (xmin / 1000) * imgW;
  const y = (ymin / 1000) * imgH;
  const w = ((xmax - xmin) / 1000) * imgW;
  const h = ((ymax - ymin) / 1000) * imgH;
  if (w < 6 || h < 6) return;

  // Slightly expand the mask to cleanly erase original lettering
  const padX = w * 0.08;
  const padY = h * 0.08;
  const bx = Math.max(0, x - padX);
  const by = Math.max(0, y - padY);
  const bw = Math.min(imgW - bx, w + padX * 2);
  const bh = Math.min(imgH - by, h + padY * 2);

  // Sample real bubble background and original ink color automatically unless overridden
  let effectiveBg = bubble.bgColor || '#ffffff';
  let effectiveText = bubble.textColor || '#0f172a';
  if (bubble.autoColor !== false) {
    try {
      const sampled = sampleBubbleColorsFromCanvas(ctx, bx, by, bw, bh, imgW, imgH);
      effectiveBg = sampled.bgColor;
      effectiveText = sampled.textColor;
    } catch {
      // Fall back to stored colors
    }
  }

  // Fill mask seamlessly with the matched bubble background color
  ctx.save();
  ctx.fillStyle = effectiveBg;
  ctx.beginPath();
  if (bubble.shape === 'ellipse') {
    ctx.ellipse(bx + bw / 2, by + bh / 2, bw / 2, bh / 2, 0, 0, Math.PI * 2);
  } else {
    const r = Math.min(12, bw * 0.14, bh * 0.14);
    ctx.roundRect(bx, by, bw, bh, r);
  }
  ctx.fill();
  ctx.restore();

  const text = (bubble.translatedText || '').trim();
  if (!text) return;

  // Fit translated text nicely inside the bubble
  const innerW = Math.max(12, (bubble.shape === 'ellipse' ? bw * 0.78 : bw * 0.9));
  const innerH = Math.max(12, (bubble.shape === 'ellipse' ? bh * 0.78 : bh * 0.9));
  const scale = bubble.fontSizeScale || 1;
  const maxFont = Math.max(10, Math.min(Math.round(imgH * 0.045), Math.round(innerH * 0.75)));
  const minFont = Math.max(8, Math.round(imgH * 0.009));

  let chosenSize = minFont;
  let chosenLines: string[] = [text];
  const fontStack = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

  for (let size = maxFont; size >= minFont; size -= 1) {
    ctx.font = `700 ${size}px ${fontStack}`;
    const lines = wrapTextLines(ctx, text, innerW);
    const lineHeight = size * 1.18;
    const totalHeight = lines.length * lineHeight;
    const widest = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
    if (totalHeight <= innerH && widest <= innerW * 1.03) {
      chosenSize = size;
      chosenLines = lines;
      break;
    }
    chosenLines = lines;
  }

  const finalSize = Math.max(7, Math.round(chosenSize * scale));
  ctx.save();
  ctx.font = `700 ${finalSize}px ${fontStack}`;
  ctx.fillStyle = effectiveText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const finalLines = wrapTextLines(ctx, text, innerW * 1.04);
  const lineHeight = finalSize * 1.18;
  const cx = bx + bw / 2;
  const startY = by + bh / 2 - ((finalLines.length - 1) * lineHeight) / 2;

  for (let i = 0; i < finalLines.length; i++) {
    ctx.fillText(finalLines[i], cx, startY + i * lineHeight);
  }
  ctx.restore();
}

async function renderMangaPageToDataUrl(
  page: MangaPageItem,
  mime: 'image/png' | 'image/jpeg' = 'image/png'
): Promise<string> {
  const img = new Image();
  img.src = page.dataUrl;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`No se pudo cargar la imagen ${page.name}`));
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || page.width;
  canvas.height = img.naturalHeight || page.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo inicializar el lienzo.');

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  for (const bubble of page.bubbles) {
    drawBubbleOnCanvas(ctx, bubble, canvas.width, canvas.height);
  }

  return canvas.toDataURL(mime, mime === 'image/jpeg' ? 0.94 : undefined);
}

function readFileAsImageItem(file: File): Promise<MangaPageItem> {
  return new Promise((resolve, reject) => {
    const allowed: MangaPageItem['mimeType'][] = ['image/png', 'image/jpeg', 'image/webp'];
    const mimeType = allowed.includes(file.type as MangaPageItem['mimeType'])
      ? (file.type as MangaPageItem['mimeType'])
      : 'image/png';
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        resolve({
          id: `mp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          dataUrl,
          mimeType,
          width: img.naturalWidth,
          height: img.naturalHeight,
          bubbles: [],
          translated: false,
        });
      };
      img.onerror = () => reject(new Error(`Imagen inválida: ${file.name}`));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const MangaTranslatorPanel: React.FC<MangaTranslatorPanelProps> = ({
  currentPdfBytes,
  currentDocumentName,
  currentPageCount,
  hasEditsOnCurrentDoc,
  onExportCurrentDocumentBytes,
  targetLanguages,
  onBusy,
  onError,
  onSuccess,
}) => {
  const [pages, setPages] = useState<MangaPageItem[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [targetLang, setTargetLang] = useState<string>('es');
  const [readingOrder, setReadingOrder] = useState<'rtl' | 'ltr'>('rtl');
  const [showOriginal, setShowOriginal] = useState<boolean>(false);
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [addBubbleMode, setAddBubbleMode] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawCurrent, setDrawCurrent] = useState<{ x: number; y: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const activePage = pages[activeIndex] ?? null;

  // Render preview canvas whenever active page, bubbles, or showOriginal change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activePage) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const w = img.naturalWidth || activePage.width;
      const h = img.naturalHeight || activePage.height;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);

      if (!showOriginal) {
        for (const bubble of activePage.bubbles) {
          drawBubbleOnCanvas(ctx, bubble, w, h);
          if (bubble.id === selectedBubbleId) {
            const [ymin, xmin, ymax, xmax] = bubble.box2d;
            ctx.save();
            ctx.strokeStyle = '#00ff66';
            ctx.lineWidth = Math.max(2, Math.round(w * 0.003));
            ctx.setLineDash([8, 5]);
            ctx.strokeRect(
              (xmin / 1000) * w,
              (ymin / 1000) * h,
              ((xmax - xmin) / 1000) * w,
              ((ymax - ymin) / 1000) * h
            );
            ctx.restore();
          }
        }
      }

      if (addBubbleMode && drawStart && drawCurrent) {
        const x = Math.min(drawStart.x, drawCurrent.x) * (w / 1000);
        const y = Math.min(drawStart.y, drawCurrent.y) * (h / 1000);
        const rw = Math.abs(drawCurrent.x - drawStart.x) * (w / 1000);
        const rh = Math.abs(drawCurrent.y - drawStart.y) * (h / 1000);
        ctx.save();
        ctx.fillStyle = 'rgba(0, 255, 102, 0.16)';
        ctx.strokeStyle = '#00ff66';
        ctx.lineWidth = Math.max(2, Math.round(w * 0.003));
        ctx.fillRect(x, y, rw, rh);
        ctx.strokeRect(x, y, rw, rh);
        ctx.restore();
      }
    };
    img.src = activePage.dataUrl;
    return () => {
      cancelled = true;
    };
  }, [activePage, showOriginal, selectedBubbleId, addBubbleMode, drawStart, drawCurrent]);

  const handleAddFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      onError('Selecciona imágenes PNG, JPG o WebP.');
      return;
    }
    onError(null);
    onBusy(`Cargando ${files.length} ${files.length === 1 ? 'página' : 'páginas'}...`);
    try {
      const loaded = await Promise.all(files.map(readFileAsImageItem));
      setPages((prev) => {
        const next = [...prev, ...loaded];
        if (prev.length === 0) setActiveIndex(0);
        return next;
      });
      onSuccess(`Se agregaron ${loaded.length} ${loaded.length === 1 ? 'imagen' : 'imágenes'}.`);
    } catch (err: any) {
      onError(err?.message || 'Error al cargar las imágenes.');
    } finally {
      onBusy(null);
    }
  };

  const handleImportFromOpenPdf = async () => {
    if (!currentPdfBytes) return;
    onError(null);
    onBusy('Convirtiendo páginas del PDF abierto a imágenes de manga...');
    try {
      const bytes = hasEditsOnCurrentDoc
        ? await onExportCurrentDocumentBytes()
        : currentPdfBytes.slice(0);
      const doc = await loadPdfDocument(bytes.slice(0), currentDocumentName);
      const newPages: MangaPageItem[] = [];
      for (let i = 0; i < doc.pages.length; i++) {
        const p = doc.pages[i];
        onBusy(`Renderizando página ${i + 1} de ${doc.pages.length}...`);
        const rendered = await renderPageToImageDataUrl(bytes.slice(0), p.pageNumber, 'png', 1.8, 0.94);
        newPages.push({
          id: `mp-pdf-${Date.now()}-${p.pageNumber}`,
          name: `${currentDocumentName.replace(/\.pdf$/i, '')}_p${p.pageNumber}.png`,
          dataUrl: rendered.dataUrl,
          mimeType: 'image/png',
          width: rendered.pixelWidth,
          height: rendered.pixelHeight,
          bubbles: [],
          translated: false,
        });
      }
      setPages(newPages);
      setActiveIndex(0);
      setSelectedBubbleId(null);
      onSuccess(`Se importaron ${newPages.length} páginas del PDF abierto.`);
    } catch (err: any) {
      onError(err?.message || 'No se pudieron importar las páginas del PDF.');
    } finally {
      onBusy(null);
    }
  };

  const translateSinglePage = useCallback(
    async (page: MangaPageItem): Promise<MangaBubble[]> => {
      const response = await fetch('/api/manga/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: page.dataUrl,
          mimeType: page.mimeType,
          targetLanguage: targetLang,
          readingOrder,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || `Error al traducir "${page.name}".`);
      }
      return Array.isArray(data.bubbles) ? data.bubbles : [];
    },
    [targetLang, readingOrder]
  );

  const handleTranslateActivePage = async () => {
    if (!activePage || isTranslating) return;
    onError(null);
    onSuccess(null);
    setIsTranslating(true);
    onBusy(`Detectando y traduciendo globos en "${activePage.name}"...`);
    try {
      const bubbles = await translateSinglePage(activePage);
      setPages((prev) =>
        prev.map((p) =>
          p.id === activePage.id ? { ...p, bubbles, translated: true, error: undefined } : p
        )
      );
      setShowOriginal(false);
      setSelectedBubbleId(bubbles[0]?.id ?? null);
      onSuccess(
        bubbles.length > 0
          ? `Se detectaron y tradujeron ${bubbles.length} ${bubbles.length === 1 ? 'globo' : 'globos'}.`
          : 'No se detectaron globos de diálogo legibles en esta página.'
      );
    } catch (err: any) {
      onError(err?.message || 'Error al traducir la página de manga.');
    } finally {
      setIsTranslating(false);
      onBusy(null);
    }
  };

  const handleTranslateAllPages = async () => {
    if (pages.length === 0 || isTranslating) return;
    onError(null);
    onSuccess(null);
    setIsTranslating(true);
    let totalBubbles = 0;
    let failedCount = 0;
    try {
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        onBusy(`Traduciendo página ${i + 1} de ${pages.length} ("${page.name}")...`);
        try {
          const bubbles = await translateSinglePage(page);
          totalBubbles += bubbles.length;
          setPages((prev) =>
            prev.map((p) =>
              p.id === page.id ? { ...p, bubbles, translated: true, error: undefined } : p
            )
          );
        } catch (err: any) {
          failedCount += 1;
          setPages((prev) =>
            prev.map((p) =>
              p.id === page.id
                ? { ...p, error: err?.message || 'Error de traducción' }
                : p
            )
          );
        }
      }
      setShowOriginal(false);
      if (failedCount > 0 && failedCount === pages.length) {
        onError('No se pudo traducir ninguna página. Verifica la clave de API en Settings > Secrets.');
      } else if (failedCount > 0) {
        onSuccess(
          `Se tradujeron ${pages.length - failedCount} de ${pages.length} páginas (${totalBubbles} globos).`
        );
      } else {
        onSuccess(
          `Todas las páginas (${pages.length}) traducidas con ${totalBubbles} globos en total.`
        );
      }
    } finally {
      setIsTranslating(false);
      onBusy(null);
    }
  };

  const updateBubble = (bubbleId: string, patch: Partial<MangaBubble>) => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id
          ? {
              ...p,
              bubbles: p.bubbles.map((b) => (b.id === bubbleId ? { ...b, ...patch } : b)),
            }
          : p
      )
    );
  };

  const deleteBubble = (bubbleId: string) => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePage.id
          ? { ...p, bubbles: p.bubbles.filter((b) => b.id !== bubbleId) }
          : p
      )
    );
    if (selectedBubbleId === bubbleId) setSelectedBubbleId(null);
  };

  const removePage = (pageId: string) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      const next = prev.filter((p) => p.id !== pageId);
      if (activeIndex >= next.length) {
        setActiveIndex(Math.max(0, next.length - 1));
      } else if (idx < activeIndex) {
        setActiveIndex((a) => Math.max(0, a - 1));
      }
      return next;
    });
  };

  const getNormalizedPoint = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1000, ((e.clientX - rect.left) / rect.width) * 1000));
    const y = Math.max(0, Math.min(1000, ((e.clientY - rect.top) / rect.height) * 1000));
    return { x, y };
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activePage) return;
    const pt = getNormalizedPoint(e);
    if (addBubbleMode) {
      setDrawStart(pt);
      setDrawCurrent(pt);
      return;
    }
    // Hit test bubbles in reverse order (topmost first)
    const hit = [...activePage.bubbles].reverse().find((b) => {
      const [ymin, xmin, ymax, xmax] = b.box2d;
      return pt.x >= xmin && pt.x <= xmax && pt.y >= ymin && pt.y <= ymax;
    });
    setSelectedBubbleId(hit?.id ?? null);
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!addBubbleMode || !drawStart) return;
    setDrawCurrent(getNormalizedPoint(e));
  };

  const handleCanvasMouseUp = () => {
    if (!addBubbleMode || !drawStart || !drawCurrent || !activePage) return;
    const ymin = Math.round(Math.min(drawStart.y, drawCurrent.y));
    const xmin = Math.round(Math.min(drawStart.x, drawCurrent.x));
    const ymax = Math.round(Math.max(drawStart.y, drawCurrent.y));
    const xmax = Math.round(Math.max(drawStart.x, drawCurrent.x));
    setDrawStart(null);
    setDrawCurrent(null);

    if (ymax - ymin > 15 && xmax - xmin > 15) {
      const newBubble: MangaBubble = {
        id: `manual-${Date.now()}`,
        box2d: [ymin, xmin, ymax, xmax],
        originalText: 'Manual',
        translatedText: 'Texto aquí',
        bgColor: '#ffffff',
        textColor: '#0f172a',
        fontSizeScale: 1,
        enabled: true,
        shape: 'ellipse',
      };
      setPages((prev) =>
        prev.map((p) =>
          p.id === activePage.id ? { ...p, bubbles: [...p.bubbles, newBubble] } : p
        )
      );
      setSelectedBubbleId(newBubble.id);
      setAddBubbleMode(false);
    }
  };

  const handleDownloadActivePng = async () => {
    if (!activePage) return;
    onBusy('Exportando página traducida...');
    onError(null);
    try {
      const dataUrl = await renderMangaPageToDataUrl(activePage, 'image/png');
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const base = activePage.name.replace(/\.[^.]+$/, '');
      downloadBlob(blob, `${base}_${targetLang}.png`);
      onSuccess(`Página "${base}_${targetLang}.png" descargada.`);
    } catch (err: any) {
      onError(err?.message || 'Error al exportar la página.');
    } finally {
      onBusy(null);
    }
  };

  const handleDownloadAllZip = async () => {
    if (pages.length === 0) return;
    onBusy('Generando archivo ZIP con todas las páginas traducidas...');
    onError(null);
    try {
      const zip = new JSZip();
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const dataUrl = await renderMangaPageToDataUrl(p, 'image/png');
        const base64 = dataUrl.split(',')[1];
        const pad = String(i + 1).padStart(3, '0');
        const cleanBase = p.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
        zip.file(`${pad}_${cleanBase}_${targetLang}.png`, base64, { base64: true });
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, `manga_traducido_${targetLang}.zip`);
      onSuccess(`ZIP con ${pages.length} páginas descargado.`);
    } catch (err: any) {
      onError(err?.message || 'Error al crear el ZIP.');
    } finally {
      onBusy(null);
    }
  };

  const handleExportPdf = async () => {
    if (pages.length === 0) return;
    onBusy('Generando PDF del manga traducido...');
    onError(null);
    try {
      const items = [];
      for (const p of pages) {
        const dataUrl = await renderMangaPageToDataUrl(p, 'image/jpeg');
        items.push({
          name: p.name,
          dataUrl,
        });
      }
      const pdfBytes = await imagesToPdf(items, {
        pageSize: 'fit',
        orientation: 'auto',
        margin: 'none',
      });
      downloadBlob(
        new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
        `manga_traducido_${targetLang}.pdf`
      );
      onSuccess(`PDF traducido descargado (${pages.length} páginas).`);
    } catch (err: any) {
      onError(err?.message || 'Error al exportar el PDF.');
    } finally {
      onBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Top Controls Bar */}
      <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#00ff66]" />
            <span>Traductor de Manga y Cómics</span>
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Sube páginas (PNG, JPG, WebP) o importa desde tu PDF abierto. Detecta globos, traduce y edita cada texto antes de exportar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentPdfBytes && (
            <button
              type="button"
              disabled={isTranslating}
              onClick={handleImportFromOpenPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-950/60 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-700/60 disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Importar PDF abierto ({currentPageCount} págs)</span>
            </button>
          )}
          <button
            type="button"
            disabled={isTranslating}
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{pages.length > 0 ? 'Agregar páginas' : 'Subir páginas de manga'}</span>
          </button>
        </div>
      </div>

      {/* Empty Dropzone */}
      {pages.length === 0 && (
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length > 0) handleAddFiles(e.dataTransfer.files);
          }}
          className="border-2 border-dashed border-indigo-500/40 hover:border-[#00ff66] bg-slate-900/70 rounded-2xl p-12 flex flex-col items-center justify-center text-center cursor-pointer transition-all"
        >
          <div className="w-14 h-14 rounded-full bg-indigo-950 border border-indigo-700/60 flex items-center justify-center text-[#00ff66] mb-4">
            <Upload className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-white mb-1">
            Arrastra tus páginas de manga aquí
          </h3>
          <p className="text-xs text-slate-400 max-w-md mb-4">
            Compatible con PNG, JPG y WebP (japonés, inglés, coreano, chino). Detecta globos de diálogo automáticamente, cubre el texto original y coloca la traducción lista para editar.
          </p>
          <span className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white">
            Seleccionar imágenes
          </span>
        </div>
      )}

      {/* Main Workspace */}
      {pages.length > 0 && activePage && (
        <div className="space-y-4">
          {/* Action Toolbar */}
          <div className="bg-slate-900/85 border border-slate-800 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <label className="text-[11px] font-medium text-slate-400">Traducir a:</label>
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#00ff66] outline-none"
                >
                  {targetLanguages.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="text-[11px] font-medium text-slate-400">Lectura:</label>
                <select
                  value={readingOrder}
                  onChange={(e) => setReadingOrder(e.target.value as 'rtl' | 'ltr')}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#00ff66] outline-none"
                >
                  <option value="rtl">Derecha → Izquierda (Manga)</option>
                  <option value="ltr">Izquierda → Derecha (Cómic)</option>
                </select>
              </div>

              <button
                type="button"
                disabled={isTranslating}
                onClick={handleTranslateActivePage}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
              >
                {isTranslating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Languages className="w-3.5 h-3.5" />
                )}
                <span>Traducir esta página</span>
              </button>

              {pages.length > 1 && (
                <button
                  type="button"
                  disabled={isTranslating}
                  onClick={handleTranslateAllPages}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-950/70 hover:bg-emerald-900/70 text-[#00ff66] border border-emerald-700/60 disabled:opacity-40"
                >
                  <Languages className="w-3.5 h-3.5" />
                  <span>Traducir todas ({pages.length})</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAddBubbleMode((v) => !v)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  addBubbleMode
                    ? 'bg-[#00ff66]/20 text-[#00ff66] border-[#00ff66]'
                    : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
                title="Arrastra sobre la imagen para añadir un globo manual"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{addBubbleMode ? 'Dibuja el área...' : 'Añadir globo'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-950 text-slate-300 border border-slate-700 hover:border-slate-500"
              >
                {showOriginal ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{showOriginal ? 'Viendo original' : 'Ver original'}</span>
              </button>
            </div>
          </div>

          {/* Thumbnail Strip */}
          {pages.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {pages.map((p, idx) => (
                <div
                  key={p.id}
                  onClick={() => {
                    setActiveIndex(idx);
                    setSelectedBubbleId(null);
                  }}
                  className={`relative shrink-0 w-20 rounded-xl overflow-hidden border-2 cursor-pointer transition-all ${
                    idx === activeIndex
                      ? 'border-[#00ff66] shadow-[0_0_12px_rgba(0,255,102,0.3)]'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <img src={p.dataUrl} alt={p.name} className="w-full h-24 object-cover" />
                  <div className="absolute bottom-0 inset-x-0 bg-black/80 px-1.5 py-0.5 flex items-center justify-between text-[10px]">
                    <span className="text-white font-mono">#{idx + 1}</span>
                    {p.translated && <CheckCircle2 className="w-3 h-3 text-[#00ff66]" />}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removePage(p.id);
                    }}
                    className="absolute top-1 right-1 p-0.5 rounded bg-black/75 text-slate-300 hover:text-rose-400"
                    title="Quitar página"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Split Preview + Bubble Editor */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Canvas Preview */}
            <div
              ref={previewContainerRef}
              className="lg:col-span-7 bg-[#030a06] border border-slate-800 rounded-2xl p-3 flex flex-col items-center"
            >
              <div className="w-full flex items-center justify-between mb-2 px-1 text-[11px] text-slate-400">
                <span className="truncate font-mono text-emerald-300">
                  Página {activeIndex + 1}/{pages.length} · {activePage.name}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={activeIndex === 0}
                    onClick={() => {
                      setActiveIndex((i) => Math.max(0, i - 1));
                      setSelectedBubbleId(null);
                    }}
                    className="p-1 rounded bg-slate-900 border border-slate-800 hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={activeIndex >= pages.length - 1}
                    onClick={() => {
                      setActiveIndex((i) => Math.min(pages.length - 1, i + 1));
                      setSelectedBubbleId(null);
                    }}
                    className="p-1 rounded bg-slate-900 border border-slate-800 hover:bg-slate-800 disabled:opacity-30"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <canvas
                ref={canvasRef}
                onMouseDown={handleCanvasMouseDown}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onMouseLeave={handleCanvasMouseUp}
                className={`max-w-full max-h-[72vh] w-auto h-auto rounded-lg border border-slate-800 select-none ${
                  addBubbleMode ? 'cursor-crosshair' : 'cursor-pointer'
                }`}
              />
            </div>

            {/* Bubbles List Editor */}
            <div className="lg:col-span-5 bg-slate-900/85 border border-slate-800 rounded-2xl p-4 space-y-3 max-h-[78vh] flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Globos detectados ({activePage.bubbles.length})
                </h3>
                {activePage.bubbles.length > 0 && (
                  <span className="text-[11px] font-mono text-emerald-400">
                    {readingOrder === 'rtl' ? 'Orden Manga (D→I)' : 'Orden Cómic (I→D)'}
                  </span>
                )}
              </div>

              {activePage.error && (
                <p className="text-[11px] text-rose-300 bg-rose-950/60 border border-rose-800 rounded-lg px-2.5 py-2">
                  {activePage.error}
                </p>
              )}

              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {activePage.bubbles.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl px-4">
                    Presiona <strong className="text-emerald-300">Traducir esta página</strong> para detectar y traducir los globos automáticamente, o usa <strong className="text-emerald-300">Añadir globo</strong> para marcar uno manualmente.
                  </div>
                ) : (
                  activePage.bubbles.map((b, idx) => (
                    <div
                      key={b.id}
                      onClick={() => setSelectedBubbleId(b.id)}
                      className={`p-3 rounded-xl border transition-all space-y-2 ${
                        selectedBubbleId === b.id
                          ? 'bg-emerald-950/40 border-[#00ff66]/70'
                          : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[#00ff66] font-mono text-[10px] font-bold">
                            #{idx + 1}
                          </span>
                          <span className="text-[11px] text-slate-400 truncate" title={b.originalText}>
                            {b.originalText || 'Globo manual'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateBubble(b.id, { shape: b.shape === 'ellipse' ? 'rect' : 'ellipse' });
                            }}
                            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                            title={b.shape === 'ellipse' ? 'Cambiar a rectángulo' : 'Cambiar a óvalo'}
                          >
                            {b.shape === 'ellipse' ? (
                              <Circle className="w-3.5 h-3.5" />
                            ) : (
                              <Square className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateBubble(b.id, { enabled: !b.enabled });
                            }}
                            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                            title={b.enabled ? 'Ocultar globo' : 'Mostrar globo'}
                          >
                            {b.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteBubble(b.id);
                            }}
                            className="p-1 rounded hover:bg-rose-950 text-slate-400 hover:text-rose-400"
                            title="Eliminar globo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={b.translatedText}
                        onChange={(e) => updateBubble(b.id, { translatedText: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-[#00ff66] outline-none resize-y"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateBubble(b.id, { autoColor: b.autoColor === false })}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                              b.autoColor !== false
                                ? 'bg-emerald-600/80 text-white border-[#00ff66]/60'
                                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                            }`}
                            title="Detecta automáticamente el color real del globo y del texto original"
                          >
                            Auto
                          </button>
                          <label className="flex items-center gap-1 text-slate-400">
                            <span>Fondo</span>
                            <input
                              type="color"
                              value={b.bgColor}
                              onChange={(e) =>
                                updateBubble(b.id, { bgColor: e.target.value, autoColor: false })
                              }
                              className="w-5 h-5 rounded cursor-pointer bg-transparent border border-slate-700"
                            />
                          </label>
                          <label className="flex items-center gap-1 text-slate-400">
                            <span>Texto</span>
                            <input
                              type="color"
                              value={b.textColor}
                              onChange={(e) =>
                                updateBubble(b.id, { textColor: e.target.value, autoColor: false })
                              }
                              className="w-5 h-5 rounded cursor-pointer bg-transparent border border-slate-700"
                            />
                          </label>
                        </div>

                        <label className="flex items-center gap-1.5 text-slate-400">
                          <span>Tamaño</span>
                          <input
                            type="range"
                            min={0.6}
                            max={1.8}
                            step={0.05}
                            value={b.fontSizeScale}
                            onChange={(e) =>
                              updateBubble(b.id, { fontSizeScale: parseFloat(e.target.value) })
                            }
                            className="w-20 accent-[#00ff66]"
                          />
                        </label>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Export Footer */}
              <div className="pt-3 border-t border-slate-800 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleDownloadActivePng}
                  className="w-full flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar página actual (PNG)</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadAllZip}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                  >
                    <Archive className="w-3.5 h-3.5 text-[#00ff66]" />
                    <span>Todas (.ZIP)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#00ff66]" />
                    <span>Exportar PDF</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
