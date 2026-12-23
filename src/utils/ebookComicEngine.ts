import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib';
import {
  loadPdfDocument,
  renderPageToImageDataUrl,
  extractPdfText,
  imagesToPdf,
  type ImageToPdfItem,
} from './pdfEngine';

export type EbookFormat = 'epub' | 'pdf' | 'cbz' | 'cbr' | 'azw' | 'azw3' | 'mobi';

export interface EpubBlock {
  type: 'heading' | 'paragraph' | 'image';
  text?: string;
  level?: number;
  imageDataUrl?: string;
  mimeType?: 'image/jpeg' | 'image/png';
}

export interface EpubChapter {
  title: string;
  blocks: EpubBlock[];
}

export interface ParsedEbookData {
  format: EbookFormat;
  filename: string;
  title: string;
  author: string;
  language: string;
  coverDataUrl?: string;
  pageCount: number; // pages, chapters, or comic images
  imageCount: number;
  warning?: string;
  isDrmProtected?: boolean;
  isUnsupportedCompression?: boolean;
  isRarArchive?: boolean;
  // Internal payloads
  chapters?: EpubChapter[];
  comicImages?: { name: string; data: Uint8Array; mime: 'image/jpeg' | 'image/png' | 'image/webp' }[];
  rawBytes: Uint8Array;
}

export interface EbookConvertOptions {
  pdfPageSize: 'letter' | 'a4' | 'ereader6';
  fontSize: number;
  pdfToEpubMode: 'reflowable' | 'fixed_image';
  comicDirection: 'ltr' | 'rtl';
  imageScale: number;
  imageQuality: number;
  onProgress?: (msg: string) => void;
}

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp)$/i;
const naturalSort = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function safePdfText(input: string): string {
  return String(input || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveRelativePath(baseFile: string, relativeRef: string): string {
  const cleanRef = decodeURIComponent(relativeRef.split('#')[0].split('?')[0]);
  if (cleanRef.startsWith('/')) return cleanRef.slice(1);
  const baseParts = baseFile.split('/').slice(0, -1);
  for (const part of cleanRef.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join('/');
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function dataUrlToUint8(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function mimeFromExt(filename: string): 'image/jpeg' | 'image/png' | 'image/webp' {
  const low = filename.toLowerCase();
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function isZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function isRarMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21;
}

function detectFormat(filename: string, bytes: Uint8Array): EbookFormat {
  const low = filename.toLowerCase();
  if (low.endsWith('.epub')) return 'epub';
  if (low.endsWith('.pdf')) return 'pdf';
  if (low.endsWith('.cbz') || low.endsWith('.zip')) return 'cbz';
  if (low.endsWith('.cbr')) return 'cbr';
  if (low.endsWith('.azw3')) return 'azw3';
  if (low.endsWith('.azw')) return 'azw';
  if (low.endsWith('.mobi')) return 'mobi';
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (isZipMagic(bytes)) return 'cbz';
  if (isRarMagic(bytes)) return 'cbr';
  return 'epub';
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = safePdfText(text);
  if (!clean) return [];
  const words = clean.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  const breakWord = (word: string) => {
    let chunk = '';
    for (let i = 0; i < word.length; i++) {
      const next = chunk + word[i];
      if (chunk && font.widthOfTextAtSize(next, size) > maxWidth) {
        lines.push(chunk);
        chunk = word[i];
      } else {
        chunk = next;
      }
    }
    current = chunk;
  };

  for (const word of words) {
    if (!current) {
      if (font.widthOfTextAtSize(word, size) <= maxWidth) current = word;
      else breakWord(word);
    } else {
      const cand = `${current} ${word}`;
      if (font.widthOfTextAtSize(cand, size) <= maxWidth) current = cand;
      else {
        lines.push(current);
        if (font.widthOfTextAtSize(word, size) <= maxWidth) current = word;
        else breakWord(word);
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Normalizes any image (including WebP) to PNG/JPG data URL for pdf-lib embedding.
 */
async function ensureEmbeddableImage(
  bytes: Uint8Array,
  mime: 'image/jpeg' | 'image/png' | 'image/webp'
): Promise<{ dataUrl: string; mimeType: 'image/jpeg' | 'image/png' }> {
  const b64 = uint8ToBase64(bytes);
  const rawUrl = `data:${mime};base64,${b64}`;
  if (mime === 'image/jpeg' || mime === 'image/png') {
    return { dataUrl: rawUrl, mimeType: mime };
  }
  // Convert WebP to JPEG via canvas
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('No se pudo convertir imagen WebP.'));
    img.src = rawUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.92), mimeType: 'image/jpeg' };
}

/**
 * PalmDOC LZ77 decompression for unencrypted MOBI / AZW / AZW3 text records.
 */
function decompressPalmDoc(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < data.length) {
    const c = data[i++];
    if (c === 0x00) {
      out.push(0);
    } else if (c >= 0x01 && c <= 0x08) {
      for (let j = 0; j < c && i < data.length; j++) out.push(data[i++]);
    } else if (c <= 0x7f) {
      out.push(c);
    } else if (c >= 0xc0) {
      out.push(0x20, c ^ 0x80);
    } else if (i < data.length) {
      const next = data[i++];
      const distLen = (c << 8) | next;
      const dist = (distLen >> 3) & 0x07ff;
      const len = (distLen & 0x07) + 3;
      if (dist === 0 || dist > out.length) continue;
      for (let j = 0; j < len; j++) {
        out.push(out[out.length - dist]);
      }
    }
  }
  return new Uint8Array(out);
}

function htmlStringToBlocks(html: string): EpubBlock[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const blocks: EpubBlock[] = [];
  const walk = (el: Element) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'head') return;
    if (/^h[1-6]$/.test(tag)) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'heading', level: parseInt(tag[1], 10), text });
      return;
    }
    if (tag === 'p' || tag === 'li' || tag === 'blockquote') {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'paragraph', text: tag === 'li' ? `• ${text}` : text });
      return;
    }
    if (el.children.length === 0) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'paragraph', text });
      return;
    }
    for (let i = 0; i < el.children.length; i++) walk(el.children[i]);
  };
  if (doc.body) walk(doc.body);
  return blocks;
}

async function parseZipComicBytes(
  bytes: Uint8Array,
  filename: string,
  format: EbookFormat
): Promise<ParsedEbookData> {
  const zip = await JSZip.loadAsync(bytes);
  const imgPaths: string[] = [];
  zip.forEach((relPath, file) => {
    if (file.dir) return;
    if (relPath.startsWith('__MACOSX/') || relPath.includes('/.')) return;
    if (IMAGE_EXT_REGEX.test(relPath)) imgPaths.push(relPath);
  });
  imgPaths.sort(naturalSort);

  if (imgPaths.length === 0) {
    throw new Error('No se encontraron imágenes (JPG, PNG o WebP) dentro del archivo de cómic.');
  }

  const comicImages: { name: string; data: Uint8Array; mime: 'image/jpeg' | 'image/png' | 'image/webp' }[] = [];
  for (const p of imgPaths) {
    const data = await zip.file(p)!.async('uint8array');
    comicImages.push({
      name: p.split('/').pop() || p,
      data,
      mime: mimeFromExt(p),
    });
  }

  const coverDataUrl = `data:${comicImages[0].mime};base64,${uint8ToBase64(comicImages[0].data)}`;

  return {
    format,
    filename,
    title: filename.replace(/\.(cbz|cbr|zip)$/i, ''),
    author: 'Desconocido',
    language: 'es',
    coverDataUrl,
    pageCount: comicImages.length,
    imageCount: comicImages.length,
    comicImages,
    rawBytes: bytes,
  };
}

async function parseEpubBytes(bytes: Uint8Array, filename: string): Promise<ParsedEbookData> {
  const zip = await JSZip.loadAsync(bytes);
  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) {
    throw new Error('El archivo EPUB no contiene META-INF/container.xml.');
  }
  const containerXml = await containerFile.async('string');
  const xmlParser = new DOMParser();
  const containerDoc = xmlParser.parseFromString(containerXml, 'application/xml');
  const rootfile = containerDoc.getElementsByTagName('rootfile')[0];
  const opfPath = rootfile?.getAttribute('full-path');
  if (!opfPath || !zip.file(opfPath)) {
    throw new Error('No se encontró el índice principal (OPF) dentro del EPUB.');
  }

  const opfXml = await zip.file(opfPath)!.async('string');
  const opfDoc = xmlParser.parseFromString(opfXml, 'application/xml');

  const getMeta = (localName: string) => {
    const els = opfDoc.getElementsByTagName('*');
    for (let i = 0; i < els.length; i++) {
      if (els[i].localName.toLowerCase() === localName.toLowerCase()) {
        const v = els[i].textContent?.trim();
        if (v) return v;
      }
    }
    return '';
  };

  const title = getMeta('title') || filename.replace(/\.epub$/i, '');
  const author = getMeta('creator') || 'Desconocido';
  const language = getMeta('language') || 'es';

  // Manifest map
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  const itemEls = opfDoc.getElementsByTagName('*');
  let coverHref = '';
  for (let i = 0; i < itemEls.length; i++) {
    const el = itemEls[i];
    if (el.localName === 'meta' && el.getAttribute('name') === 'cover') {
      coverHref = el.getAttribute('content') || '';
    }
    if (el.localName === 'item') {
      const id = el.getAttribute('id') || '';
      const href = el.getAttribute('href') || '';
      const mediaType = el.getAttribute('media-type') || '';
      const properties = el.getAttribute('properties') || '';
      if (id && href) {
        manifest.set(id, { href, mediaType, properties });
        if (properties.includes('cover-image')) coverHref = id;
      }
    }
  }

  let coverDataUrl: string | undefined;
  if (coverHref && manifest.has(coverHref)) {
    const covItem = manifest.get(coverHref)!;
    const covPath = resolveRelativePath(opfPath, covItem.href);
    const covFile = zip.file(covPath);
    if (covFile) {
      const covBytes = await covFile.async('uint8array');
      const mime = covItem.mediaType.startsWith('image/') ? covItem.mediaType : mimeFromExt(covPath);
      coverDataUrl = `data:${mime};base64,${uint8ToBase64(covBytes)}`;
    }
  }

  // Spine order
  const spineIds: string[] = [];
  for (let i = 0; i < itemEls.length; i++) {
    if (itemEls[i].localName === 'itemref') {
      const idref = itemEls[i].getAttribute('idref');
      if (idref) spineIds.push(idref);
    }
  }

  const chapters: EpubChapter[] = [];
  const extractedImages: { name: string; data: Uint8Array; mime: 'image/jpeg' | 'image/png' | 'image/webp' }[] = [];

  for (let s = 0; s < spineIds.length; s++) {
    const entry = manifest.get(spineIds[s]);
    if (!entry) continue;
    const chPath = resolveRelativePath(opfPath, entry.href);
    const chFile = zip.file(chPath);
    if (!chFile) continue;

    const html = await chFile.async('string');
    const htmlDoc = xmlParser.parseFromString(html, 'text/html');
    const chTitle =
      htmlDoc.querySelector('h1, h2, title')?.textContent?.replace(/\s+/g, ' ').trim() ||
      `Capítulo ${s + 1}`;
    const blocks: EpubBlock[] = [];

    const walkDom = async (node: Element) => {
      const tag = node.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'head') return;
      if (/^h[1-6]$/.test(tag)) {
        const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) blocks.push({ type: 'heading', level: parseInt(tag[1], 10), text: txt });
        return;
      }
      if (tag === 'img' || tag === 'image') {
        const src =
          node.getAttribute('src') ||
          node.getAttribute('xlink:href') ||
          node.getAttribute('href') ||
          '';
        if (src && !src.startsWith('http')) {
          const imgPath = resolveRelativePath(chPath, src);
          const imgFile = zip.file(imgPath);
          if (imgFile) {
            const rawImg = await imgFile.async('uint8array');
            const mime = mimeFromExt(imgPath);
            extractedImages.push({
              name: `${String(extractedImages.length + 1).padStart(4, '0')}_${imgPath.split('/').pop() || 'img.jpg'}`,
              data: rawImg,
              mime,
            });
            try {
              const ready = await ensureEmbeddableImage(rawImg, mime);
              blocks.push({
                type: 'image',
                imageDataUrl: ready.dataUrl,
                mimeType: ready.mimeType,
              });
            } catch {
              // Skip unreadable image
            }
          }
        }
        return;
      }
      if (tag === 'p' || tag === 'li' || tag === 'blockquote') {
        // Check if paragraph contains images
        const imgs = node.querySelectorAll('img, image');
        if (imgs.length > 0) {
          for (let k = 0; k < node.children.length; k++) {
            await walkDom(node.children[k]);
          }
        }
        const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) blocks.push({ type: 'paragraph', text: tag === 'li' ? `• ${txt}` : txt });
        return;
      }
      if (node.children.length === 0) {
        const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) blocks.push({ type: 'paragraph', text: txt });
        return;
      }
      for (let i = 0; i < node.children.length; i++) {
        await walkDom(node.children[i]);
      }
    };

    if (htmlDoc.body) {
      await walkDom(htmlDoc.body);
    }

    if (blocks.length > 0) {
      chapters.push({ title: chTitle, blocks });
    }
  }

  return {
    format: 'epub',
    filename,
    title,
    author,
    language,
    coverDataUrl:
      coverDataUrl ||
      (extractedImages[0]
        ? `data:${extractedImages[0].mime};base64,${uint8ToBase64(extractedImages[0].data)}`
        : undefined),
    pageCount: chapters.length,
    imageCount: extractedImages.length,
    chapters,
    comicImages: extractedImages,
    rawBytes: bytes,
  };
}

function parseAzwBytes(bytes: Uint8Array, filename: string, format: EbookFormat): ParsedEbookData {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoderUtf8 = new TextDecoder('utf-8', { fatal: false });
  const decoderLatin = new TextDecoder('iso-8859-1', { fatal: false });

  if (bytes.length < 100) {
    throw new Error('Archivo AZW/AZW3/MOBI demasiado pequeño o corrupto.');
  }

  // PalmDB header: name (32 bytes), numRecords at offset 76
  const palmName = decoderLatin.decode(bytes.subarray(0, 32)).replace(/\0+$/, '').trim();
  const numRecords = view.getUint16(76, false);
  if (numRecords === 0 || 78 + numRecords * 8 > bytes.length) {
    throw new Error('Encabezado PalmDB no válido en el archivo Kindle.');
  }

  const recordOffsets: number[] = [];
  for (let i = 0; i < numRecords; i++) {
    recordOffsets.push(view.getUint32(78 + i * 8, false));
  }

  const getRecord = (idx: number) => {
    const start = recordOffsets[idx];
    const end = idx + 1 < recordOffsets.length ? recordOffsets[idx + 1] : bytes.length;
    if (start >= bytes.length || end <= start) return new Uint8Array(0);
    return bytes.subarray(start, Math.min(end, bytes.length));
  };

  const rec0 = getRecord(0);
  if (rec0.length < 16) {
    throw new Error('No se encontró el registro principal del libro Kindle.');
  }
  const rec0View = new DataView(rec0.buffer, rec0.byteOffset, rec0.byteLength);
  const compression = rec0View.getUint16(0, false); // 1 = none, 2 = PalmDOC LZ77, 17480 = HUFF/CDIC
  const textRecordCount = rec0View.getUint16(8, false);
  const encryption = rec0View.getUint16(12, false);

  let title = palmName || filename.replace(/\.(azw3?|mobi)$/i, '');
  let encoding = 65001; // UTF-8 default

  if (rec0.length >= 96) {
    const magic = decoderLatin.decode(rec0.subarray(16, 20));
    if (magic === 'MOBI') {
      encoding = rec0View.getUint32(28, false);
      const fullNameOffset = rec0View.getUint32(84, false);
      const fullNameLength = rec0View.getUint32(88, false);
      if (fullNameOffset > 0 && fullNameLength > 0 && fullNameOffset + fullNameLength <= rec0.length) {
        const dec = encoding === 65001 ? decoderUtf8 : decoderLatin;
        const parsedTitle = dec.decode(rec0.subarray(fullNameOffset, fullNameOffset + fullNameLength)).trim();
        if (parsedTitle) title = parsedTitle;
      }
    }
  }

  if (encryption !== 0) {
    return {
      format,
      filename,
      title,
      author: 'Protegido con DRM',
      language: 'es',
      pageCount: textRecordCount,
      imageCount: 0,
      isDrmProtected: true,
      warning:
        'Este archivo Kindle (AZW/AZW3) tiene protección DRM de Amazon y no puede leerse directamente en el navegador. Solo se pueden convertir archivos sin DRM.',
      rawBytes: bytes,
    };
  }

  if (compression !== 1 && compression !== 2) {
    return {
      format,
      filename,
      title,
      author: 'Desconocido',
      language: 'es',
      pageCount: textRecordCount,
      imageCount: 0,
      isUnsupportedCompression: true,
      warning:
        'Este archivo usa compresión avanzada HUFF/CDIC de Kindle. Conviértelo primero a EPUB en Calibre (gratis) y luego súbelo aquí para pasarlo a PDF o CBZ.',
      rawBytes: bytes,
    };
  }

  // Decompress text records
  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  const maxRec = Math.min(textRecordCount, numRecords - 1);
  for (let i = 1; i <= maxRec; i++) {
    const raw = getRecord(i);
    if (raw.length === 0) continue;
    const dec = compression === 2 ? decompressPalmDoc(raw) : raw;
    chunks.push(dec);
    totalLen += dec.length;
  }

  const combined = new Uint8Array(totalLen);
  let pos = 0;
  for (const ch of chunks) {
    combined.set(ch, pos);
    pos += ch.length;
  }

  const html = (encoding === 65001 ? decoderUtf8 : decoderLatin).decode(combined);
  const blocks = htmlStringToBlocks(html);
  if (blocks.length === 0) {
    const plain = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (plain) blocks.push({ type: 'paragraph', text: plain });
  }

  // Split into readable chapters (~30 blocks each if no h1/h2)
  const chapters: EpubChapter[] = [];
  let currentBlocks: EpubBlock[] = [];
  let currentTitle = title;
  for (const blk of blocks) {
    if (blk.type === 'heading' && (blk.level || 2) <= 2 && currentBlocks.length > 0) {
      chapters.push({ title: currentTitle, blocks: currentBlocks });
      currentTitle = blk.text || `Sección ${chapters.length + 1}`;
      currentBlocks = [blk];
    } else {
      currentBlocks.push(blk);
      if (currentBlocks.length >= 60) {
        chapters.push({ title: currentTitle, blocks: currentBlocks });
        currentTitle = `Sección ${chapters.length + 1}`;
        currentBlocks = [];
      }
    }
  }
  if (currentBlocks.length > 0) {
    chapters.push({ title: currentTitle, blocks: currentBlocks });
  }

  return {
    format,
    filename,
    title,
    author: 'Libro Kindle (sin DRM)',
    language: 'es',
    pageCount: Math.max(1, chapters.length),
    imageCount: 0,
    chapters,
    rawBytes: bytes,
  };
}

export async function inspectEbookFile(bytes: Uint8Array, filename: string): Promise<ParsedEbookData> {
  const format = detectFormat(filename, bytes);

  if (format === 'epub') {
    return await parseEpubBytes(bytes, filename);
  }

  if (format === 'cbz') {
    return await parseZipComicBytes(bytes, filename, 'cbz');
  }

  if (format === 'cbr') {
    if (isZipMagic(bytes)) {
      return await parseZipComicBytes(bytes, filename, 'cbr');
    }
    return {
      format: 'cbr',
      filename,
      title: filename.replace(/\.cbr$/i, ''),
      author: 'Cómic RAR',
      language: 'es',
      pageCount: 0,
      imageCount: 0,
      isRarArchive: true,
      warning:
        'Este archivo CBR usa compresión RAR propietaria, que el navegador no puede descomprimir directamente. Descomprímelo (con WinRAR/7-Zip) y comprímelo como .ZIP/.CBZ para convertirlo aquí al instante.',
      rawBytes: bytes,
    };
  }

  if (format === 'azw' || format === 'azw3' || format === 'mobi') {
    return parseAzwBytes(bytes, filename, format);
  }

  // PDF
  const loaded = await loadPdfDocument(bytes.slice(0), filename);
  let coverDataUrl: string | undefined;
  if (loaded.pages.length > 0) {
    const thumb = await renderPageToImageDataUrl(bytes.slice(0), loaded.pages[0].pageNumber, 'jpeg', 0.8, 0.82);
    coverDataUrl = thumb.dataUrl;
  }
  return {
    format: 'pdf',
    filename,
    title: filename.replace(/\.pdf$/i, ''),
    author: 'Documento PDF',
    language: 'es',
    coverDataUrl,
    pageCount: loaded.pageCount,
    imageCount: loaded.pageCount,
    rawBytes: bytes,
  };
}

export async function convertChaptersToPdf(
  ebook: ParsedEbookData,
  options: EbookConvertOptions
): Promise<Uint8Array> {
  const chapters = ebook.chapters || [];
  if (chapters.length === 0) {
    throw new Error('No se encontró contenido de texto o imágenes para convertir a PDF.');
  }

  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const dims: Record<EbookConvertOptions['pdfPageSize'], [number, number]> = {
    letter: [612, 792],
    a4: [595.28, 841.89],
    ereader6: [360, 480],
  };
  const [pageW, pageH] = dims[options.pdfPageSize];
  const margin = options.pdfPageSize === 'ereader6' ? 24 : 44;
  const maxW = pageW - margin * 2;
  const baseFont = options.fontSize;
  const lineH = baseFont * 1.38;

  // Title / Cover page
  const coverPage = doc.addPage([pageW, pageH]);
  let cy = pageH - margin - 20;
  if (ebook.coverDataUrl) {
    try {
      const img = ebook.coverDataUrl.startsWith('data:image/png')
        ? await doc.embedPng(ebook.coverDataUrl)
        : await doc.embedJpg(ebook.coverDataUrl);
      const scaled = img.scaleToFit(maxW * 0.72, pageH * 0.56);
      coverPage.drawImage(img, {
        x: (pageW - scaled.width) / 2,
        y: cy - scaled.height,
        width: scaled.width,
        height: scaled.height,
      });
      cy -= scaled.height + 26;
    } catch {
      cy -= 60;
    }
  } else {
    cy -= 80;
  }

  const titleLines = wrapText(ebook.title, fontBold, baseFont + 8, maxW);
  for (const ln of titleLines) {
    const tw = fontBold.widthOfTextAtSize(ln, baseFont + 8);
    coverPage.drawText(ln, {
      x: (pageW - tw) / 2,
      y: cy,
      size: baseFont + 8,
      font: fontBold,
      color: rgb(0.06, 0.14, 0.1),
    });
    cy -= baseFont + 13;
  }
  if (ebook.author) {
    const authStr = safePdfText(ebook.author);
    const aw = fontRegular.widthOfTextAtSize(authStr, baseFont + 1);
    coverPage.drawText(authStr, {
      x: (pageW - aw) / 2,
      y: cy - 6,
      size: baseFont + 1,
      font: fontRegular,
      color: rgb(0.32, 0.4, 0.36),
    });
  }

  // Chapters
  let page: PDFPage = doc.addPage([pageW, pageH]);
  let y = pageH - margin;
  const newPage = () => {
    page = doc.addPage([pageW, pageH]);
    y = pageH - margin;
  };

  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    options.onProgress?.(`Renderizando capítulo ${cIdx + 1} de ${chapters.length}...`);
    const ch = chapters[cIdx];
    if (cIdx > 0 && y < pageH * 0.8) {
      newPage();
    }

    for (const blk of ch.blocks) {
      if (blk.type === 'heading' && blk.text) {
        const hSize = Math.max(baseFont + 2, baseFont + 8 - (blk.level || 2) * 1.5);
        const hLines = wrapText(blk.text, fontBold, hSize, maxW);
        if (y - hLines.length * (hSize * 1.3) < margin + 16) newPage();
        y -= 6;
        for (const ln of hLines) {
          page.drawText(ln, {
            x: margin,
            y,
            size: hSize,
            font: fontBold,
            color: rgb(0.04, 0.25, 0.14),
          });
          y -= hSize * 1.3;
        }
        y -= 5;
      } else if (blk.type === 'paragraph' && blk.text) {
        const pLines = wrapText(blk.text, fontRegular, baseFont, maxW);
        for (const ln of pLines) {
          if (y - lineH < margin + 16) newPage();
          page.drawText(ln, {
            x: margin,
            y,
            size: baseFont,
            font: fontRegular,
            color: rgb(0.1, 0.12, 0.15),
          });
          y -= lineH;
        }
        y -= baseFont * 0.55;
      } else if (blk.type === 'image' && blk.imageDataUrl) {
        try {
          const emb =
            blk.mimeType === 'image/png'
              ? await doc.embedPng(blk.imageDataUrl)
              : await doc.embedJpg(blk.imageDataUrl);
          const availH = Math.max(120, y - margin - 20);
          let scaled = emb.scaleToFit(maxW, availH);
          if (scaled.height < 110 && y < pageH * 0.6) {
            newPage();
            scaled = emb.scaleToFit(maxW, pageH - margin * 2 - 20);
          }
          page.drawImage(emb, {
            x: margin + (maxW - scaled.width) / 2,
            y: y - scaled.height,
            width: scaled.width,
            height: scaled.height,
          });
          y -= scaled.height + 12;
        } catch {
          // Ignore invalid image
        }
      }
    }
  }

  // Page numbers
  const pages = doc.getPages();
  pages.forEach((p, idx) => {
    if (idx === 0) return;
    const label = `${idx} / ${pages.length - 1}`;
    const lw = fontRegular.widthOfTextAtSize(label, 8);
    p.drawText(label, {
      x: (pageW - lw) / 2,
      y: 18,
      size: 8,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.48),
    });
  });

  doc.setTitle(ebook.title);
  doc.setAuthor(ebook.author);
  return await doc.save();
}

export async function convertComicToPdf(
  ebook: ParsedEbookData,
  options: EbookConvertOptions
): Promise<Uint8Array> {
  const imgs = ebook.comicImages || [];
  if (imgs.length === 0) {
    throw new Error('No hay imágenes en este archivo para convertir a PDF.');
  }
  const items: ImageToPdfItem[] = [];
  for (let i = 0; i < imgs.length; i++) {
    options.onProgress?.(`Procesando página ${i + 1} de ${imgs.length}...`);
    const ready = await ensureEmbeddableImage(imgs[i].data, imgs[i].mime);
    items.push({ name: imgs[i].name, dataUrl: ready.dataUrl });
  }
  return await imagesToPdf(items, {
    pageSize: options.pdfPageSize === 'ereader6' ? 'fit' : options.pdfPageSize,
    orientation: 'auto',
    margin: 'none',
  });
}

async function buildEpub3Archive(meta: {
  title: string;
  author: string;
  language: string;
  fixedLayout: boolean;
  rtl: boolean;
  pages: {
    id: string;
    title: string;
    xhtmlBody: string;
    image?: { fileName: string; mediaType: string; bytes: Uint8Array };
  }[];
}): Promise<Uint8Array> {
  const zip = new JSZip();
  // EPUB spec: mimetype must be first and uncompressed (STORE)
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );

  const uuid = `urn:uuid:${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
  const manifestItems: string[] = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
  ];
  const spineItems: string[] = [];
  const navLinks: string[] = [];

  for (const p of meta.pages) {
    const xhtmlName = `${p.id}.xhtml`;
    zip.file(
      `OEBPS/${xhtmlName}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(meta.language)}">
<head>
  <meta charset="utf-8"/>
  <title>${escapeXml(p.title)}</title>
  <style>
    body { font-family: sans-serif; margin: ${meta.fixedLayout ? '0' : '1em'}; line-height: 1.5; }
    img { max-width: 100%; max-height: 100vh; height: auto; display: block; margin: 0 auto; }
    p { margin: 0 0 0.8em 0; }
  </style>
</head>
<body>
${p.xhtmlBody}
</body>
</html>`
    );
    manifestItems.push(`<item id="${p.id}" href="${xhtmlName}" media-type="application/xhtml+xml"/>`);
    spineItems.push(`<itemref idref="${p.id}"/>`);
    navLinks.push(`<li><a href="${xhtmlName}">${escapeXml(p.title)}</a></li>`);

    if (p.image) {
      zip.file(`OEBPS/images/${p.image.fileName}`, p.image.bytes);
      const isCover = p.id === meta.pages[0].id;
      manifestItems.push(
        `<item id="img_${p.id}" href="images/${p.image.fileName}" media-type="${p.image.mediaType}"${isCover ? ' properties="cover-image"' : ''}/>`
      );
    }
  }

  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><meta charset="utf-8"/><title>Índice</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Índice</h1>
    <ol>${navLinks.join('\n')}</ol>
  </nav>
</body>
</html>`
  );

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${uuid}</dc:identifier>
    <dc:title>${escapeXml(meta.title)}</dc:title>
    <dc:creator>${escapeXml(meta.author)}</dc:creator>
    <dc:language>${escapeXml(meta.language)}</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
    ${meta.fixedLayout ? '<meta property="rendition:layout">pre-paginated</meta>' : ''}
  </metadata>
  <manifest>
    ${manifestItems.join('\n    ')}
  </manifest>
  <spine${meta.rtl ? ' page-progression-direction="rtl"' : ''}>
    ${spineItems.join('\n    ')}
  </spine>
</package>`
  );

  return await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function convertToEpub(
  ebook: ParsedEbookData,
  options: EbookConvertOptions
): Promise<Uint8Array> {
  if (ebook.format === 'pdf') {
    const loaded = await loadPdfDocument(ebook.rawBytes.slice(0), ebook.filename);
    if (options.pdfToEpubMode === 'reflowable') {
      const pages = [];
      for (let i = 0; i < loaded.pages.length; i++) {
        const pn = loaded.pages[i].pageNumber;
        options.onProgress?.(`Extrayendo texto de página ${i + 1} de ${loaded.pages.length}...`);
        const txt = await extractPdfText(ebook.rawBytes.slice(0), [pn]);
        const paras = txt
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => `<p>${escapeXml(l)}</p>`)
          .join('\n');
        pages.push({
          id: `page_${pn}`,
          title: `Página ${pn}`,
          xhtmlBody: paras || `<p>(Sin texto extraíble en página ${pn})</p>`,
        });
      }
      return await buildEpub3Archive({
        title: ebook.title,
        author: ebook.author,
        language: ebook.language,
        fixedLayout: false,
        rtl: false,
        pages,
      });
    } else {
      const pages = [];
      for (let i = 0; i < loaded.pages.length; i++) {
        const pn = loaded.pages[i].pageNumber;
        options.onProgress?.(`Renderizando página ${i + 1} de ${loaded.pages.length} para EPUB...`);
        const r = await renderPageToImageDataUrl(
          ebook.rawBytes.slice(0),
          pn,
          'jpeg',
          options.imageScale,
          options.imageQuality
        );
        const fileName = `page_${String(pn).padStart(4, '0')}.jpg`;
        pages.push({
          id: `page_${pn}`,
          title: `Página ${pn}`,
          xhtmlBody: `<img src="images/${fileName}" alt="Página ${pn}"/>`,
          image: {
            fileName,
            mediaType: 'image/jpeg',
            bytes: dataUrlToUint8(r.dataUrl),
          },
        });
      }
      return await buildEpub3Archive({
        title: ebook.title,
        author: ebook.author,
        language: ebook.language,
        fixedLayout: true,
        rtl: options.comicDirection === 'rtl',
        pages,
      });
    }
  }

  if ((ebook.format === 'cbz' || ebook.format === 'cbr') && ebook.comicImages?.length) {
    const pages = ebook.comicImages.map((img, i) => {
      const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg';
      const fileName = `p_${String(i + 1).padStart(4, '0')}.${ext}`;
      return {
        id: `p_${i + 1}`,
        title: `Página ${i + 1}`,
        xhtmlBody: `<img src="images/${fileName}" alt="Página ${i + 1}"/>`,
        image: {
          fileName,
          mediaType: img.mime,
          bytes: img.data,
        },
      };
    });
    return await buildEpub3Archive({
      title: ebook.title,
      author: ebook.author,
      language: ebook.language,
      fixedLayout: true,
      rtl: options.comicDirection === 'rtl',
      pages,
    });
  }

  if (ebook.chapters && ebook.chapters.length > 0) {
    const pages = ebook.chapters.map((ch, i) => {
      const body = ch.blocks
        .map((blk) => {
          if (blk.type === 'heading') return `<h${blk.level || 2}>${escapeXml(blk.text || '')}</h${blk.level || 2}>`;
          if (blk.type === 'paragraph') return `<p>${escapeXml(blk.text || '')}</p>`;
          return '';
        })
        .join('\n');
      return {
        id: `ch_${i + 1}`,
        title: ch.title,
        xhtmlBody: body || '<p></p>',
      };
    });
    return await buildEpub3Archive({
      title: ebook.title,
      author: ebook.author,
      language: ebook.language,
      fixedLayout: false,
      rtl: false,
      pages,
    });
  }

  throw new Error('No hay contenido convertible a EPUB en este archivo.');
}

export async function convertToCbz(
  ebook: ParsedEbookData,
  options: EbookConvertOptions
): Promise<Uint8Array> {
  const zip = new JSZip();

  if (ebook.format === 'pdf') {
    const loaded = await loadPdfDocument(ebook.rawBytes.slice(0), ebook.filename);
    for (let i = 0; i < loaded.pages.length; i++) {
      const pn = loaded.pages[i].pageNumber;
      options.onProgress?.(`Convirtiendo página ${i + 1} de ${loaded.pages.length} a imagen CBZ...`);
      const r = await renderPageToImageDataUrl(
        ebook.rawBytes.slice(0),
        pn,
        'jpeg',
        options.imageScale,
        options.imageQuality
      );
      zip.file(`page_${String(pn).padStart(4, '0')}.jpg`, dataUrlToUint8(r.dataUrl));
    }
    return await zip.generateAsync({ type: 'uint8array' });
  }

  const imgs = ebook.comicImages || [];
  if (imgs.length === 0) {
    throw new Error('Este libro no contiene imágenes para empaquetar como CBZ.');
  }
  imgs.forEach((img, i) => {
    const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg';
    zip.file(`page_${String(i + 1).padStart(4, '0')}.${ext}`, img.data);
  });
  return await zip.generateAsync({ type: 'uint8array' });
}
