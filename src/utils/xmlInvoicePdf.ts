import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib';

export interface ParsedTax {
  kind: 'Traslado' | 'Retención';
  impuesto: string;
  tipoFactor: string;
  tasaOCuota: string;
  base: string;
  importe: string;
}

export interface ParsedConcept {
  claveProdServ: string;
  noIdentificacion: string;
  cantidad: string;
  claveUnidad: string;
  unidad: string;
  descripcion: string;
  valorUnitario: string;
  descuento: string;
  importe: string;
}

export interface ParsedInvoice {
  isCfdi: boolean;
  version: string;
  tipoDeComprobante: string;
  serie: string;
  folio: string;
  fecha: string;
  formaPago: string;
  metodoPago: string;
  condicionesDePago: string;
  lugarExpedicion: string;
  moneda: string;
  tipoCambio: string;
  subTotal: string;
  descuento: string;
  total: string;
  totalTrasladados: string;
  totalRetenidos: string;
  noCertificado: string;
  emisor: {
    rfc: string;
    nombre: string;
    regimenFiscal: string;
  };
  receptor: {
    rfc: string;
    nombre: string;
    usoCfdi: string;
    domicilioFiscal: string;
    regimenFiscal: string;
  };
  timbre: {
    uuid: string;
    fechaTimbrado: string;
    rfcProvCertif: string;
    noCertificadoSat: string;
    selloCfd: string;
    selloSat: string;
  };
  conceptos: ParsedConcept[];
  impuestos: ParsedTax[];
}

export interface GenericXmlNode {
  tag: string;
  attributes: { key: string; value: string }[];
  text: string;
  children: GenericXmlNode[];
}

export interface ParsedXmlDocument {
  rootTag: string;
  isInvoiceDetected: boolean;
  invoice: ParsedInvoice | null;
  tree: GenericXmlNode;
}

export interface XmlPdfOptions {
  mode: 'invoice' | 'structured';
  accentColor: string;
  logoDataUrl?: string | null;
  showDigitalSeals: boolean;
}

const TAX_NAMES: Record<string, string> = {
  '001': 'ISR (001)',
  '002': 'IVA (002)',
  '003': 'IEPS (003)',
};

const COMP_TYPE_NAMES: Record<string, string> = {
  I: 'Ingreso',
  E: 'Egreso (Nota de crédito)',
  T: 'Traslado',
  N: 'Nómina',
  P: 'Pago',
};

const PAYMENT_METHOD_NAMES: Record<string, string> = {
  PUE: 'PUE - Pago en una sola exhibición',
  PPD: 'PPD - Pago en parcialidades o diferido',
};

export const SAMPLE_CFDI_XML = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="4.0" Serie="LUNA" Folio="2026-0148" Fecha="2026-12-22T14:30:00" FormaPago="03" NoCertificado="00001000000512345678" SubTotal="12500.00" Descuento="500.00" Moneda="MXN" Total="13920.00" TipoDeComprobante="I" Exportacion="01" MetodoPago="PUE" LugarExpedicion="06600">
  <cfdi:Emisor Rfc="LPE240101AB1" Nombre="LUNAIDER TECNOLOGIA Y SERVICIOS S.A. DE C.V." RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="XAXX010101000" Nombre="PUBLICO EN GENERAL" DomicilioFiscalReceptor="06600" RegimenFiscalReceptor="616" UsoCFDI="S01"/>
  <cfdi:Conceptos>
    <cfdi:Concepto ClaveProdServ="81112100" NoIdentificacion="SRV-001" Cantidad="1" ClaveUnidad="E48" Unidad="Servicio" Descripcion="Implementación y configuración de plataforma digital de gestión documental PDF" ValorUnitario="8500.00" Importe="8500.00" Descuento="500.00"/>
    <cfdi:Concepto ClaveProdServ="43232200" NoIdentificacion="LIC-012" Cantidad="2" ClaveUnidad="H87" Unidad="Pieza" Descripcion="Licencia anual de edición y automatización de archivos digitales" ValorUnitario="2000.00" Importe="4000.00"/>
  </cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="1920.00">
    <cfdi:Traslados>
      <cfdi:Traslado Base="12000.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="1920.00"/>
    </cfdi:Traslados>
  </cfdi:Impuestos>
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="550E8400-E29B-41D4-A716-446655440000" FechaTimbrado="2026-12-22T14:31:02" RfcProvCertif="SAT970701NN3" SelloCFD="DEMO-SELLO-CFD-0000-EJEMPLO-NO-VALIDO-FISCALMENTE-9876543210ABCDEF" NoCertificadoSAT="00001000000598765432" SelloSAT="DEMO-SELLO-SAT-0000-EJEMPLO-NO-VALIDO-FISCALMENTE-1234567890FEDCBA"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;

function getAttr(el: Element | null | undefined, ...names: string[]): string {
  if (!el) return '';
  for (const name of names) {
    const direct = el.getAttribute(name);
    if (direct !== null && direct !== undefined && direct !== '') return direct;
    // Case-insensitive fallback
    for (let i = 0; i < el.attributes.length; i++) {
      const attr = el.attributes[i];
      if (attr.localName.toLowerCase() === name.toLowerCase()) {
        return attr.value;
      }
    }
  }
  return '';
}

function findFirstByLocalName(parent: Element | Document, localName: string): Element | null {
  const target = localName.toLowerCase();
  const els = parent.getElementsByTagName('*');
  for (let i = 0; i < els.length; i++) {
    if (els[i].localName.toLowerCase() === target) return els[i];
  }
  return null;
}

function findChildrenByLocalName(parent: Element | null, localName: string): Element[] {
  if (!parent) return [];
  const target = localName.toLowerCase();
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].localName.toLowerCase() === target) {
      out.push(parent.children[i]);
    }
  }
  return out;
}

function findAllByLocalName(parent: Element | null, localName: string): Element[] {
  if (!parent) return [];
  const target = localName.toLowerCase();
  const out: Element[] = [];
  const els = parent.getElementsByTagName('*');
  for (let i = 0; i < els.length; i++) {
    if (els[i].localName.toLowerCase() === target) out.push(els[i]);
  }
  return out;
}

function childText(parent: Element | null, localName: string): string {
  if (!parent) return '';
  const el = findFirstByLocalName(parent, localName);
  return el?.textContent?.trim() || '';
}

function buildGenericTree(el: Element, depth = 0): GenericXmlNode {
  const attributes: { key: string; value: string }[] = [];
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (a.name.startsWith('xmlns')) continue;
    attributes.push({ key: a.localName || a.name, value: a.value });
  }
  const children: GenericXmlNode[] = [];
  let directText = '';
  if (depth < 8) {
    for (let i = 0; i < el.childNodes.length; i++) {
      const node = el.childNodes[i];
      if (node.nodeType === Node.ELEMENT_NODE) {
        children.push(buildGenericTree(node as Element, depth + 1));
      } else if (node.nodeType === Node.TEXT_NODE) {
        const t = node.textContent?.trim();
        if (t) directText += (directText ? ' ' : '') + t;
      }
    }
  }
  return {
    tag: el.localName || el.tagName,
    attributes,
    text: directText,
    children,
  };
}

export function formatMoney(val: string | number, moneda = 'MXN'): string {
  const num = typeof val === 'number' ? val : parseFloat(String(val || '').replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(num)) return val ? String(val) : '—';
  const formatted = num.toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `$${formatted}${moneda && moneda !== 'MXN' ? ` ${moneda}` : ''}`;
}

export function parseXmlString(xmlText: string): ParsedXmlDocument {
  const trimmed = xmlText.trim();
  if (!trimmed) {
    throw new Error('El archivo XML está vacío.');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, 'application/xml');
  const parseErr = doc.getElementsByTagName('parsererror')[0];
  if (parseErr) {
    throw new Error('El archivo XML tiene errores de sintaxis y no se pudo leer.');
  }
  const root = doc.documentElement;
  if (!root) {
    throw new Error('No se encontró el elemento raíz en el XML.');
  }

  const rootLocal = (root.localName || '').toLowerCase();
  const emisorEl = findFirstByLocalName(root, 'Emisor');
  const receptorEl = findFirstByLocalName(root, 'Receptor');
  const conceptosEl = findFirstByLocalName(root, 'Conceptos');
  const isCfdi =
    rootLocal === 'comprobante' || (Boolean(emisorEl) && Boolean(receptorEl) && Boolean(conceptosEl));

  let invoice: ParsedInvoice | null = null;
  if (isCfdi) {
    const conceptoEls = findChildrenByLocalName(conceptosEl, 'Concepto');
    const conceptos: ParsedConcept[] = conceptoEls.map((c) => ({
      claveProdServ: getAttr(c, 'ClaveProdServ'),
      noIdentificacion: getAttr(c, 'NoIdentificacion'),
      cantidad: getAttr(c, 'Cantidad') || '1',
      claveUnidad: getAttr(c, 'ClaveUnidad'),
      unidad: getAttr(c, 'Unidad'),
      descripcion: getAttr(c, 'Descripcion') || c.textContent?.trim() || 'Sin descripción',
      valorUnitario: getAttr(c, 'ValorUnitario') || '0',
      descuento: getAttr(c, 'Descuento'),
      importe: getAttr(c, 'Importe') || '0',
    }));

    // Direct child Impuestos of Comprobante (avoid duplicating concept-level Impuestos)
    const rootImpuestos = findChildrenByLocalName(root, 'Impuestos')[0] || null;
    const impuestos: ParsedTax[] = [];
    if (rootImpuestos) {
      const traslados = findAllByLocalName(rootImpuestos, 'Traslado');
      for (const t of traslados) {
        const imp = getAttr(t, 'Impuesto');
        impuestos.push({
          kind: 'Traslado',
          impuesto: TAX_NAMES[imp] || imp || 'Impuesto',
          tipoFactor: getAttr(t, 'TipoFactor'),
          tasaOCuota: getAttr(t, 'TasaOCuota'),
          base: getAttr(t, 'Base'),
          importe: getAttr(t, 'Importe') || '0',
        });
      }
      const retenciones = findAllByLocalName(rootImpuestos, 'Retencion');
      for (const r of retenciones) {
        const imp = getAttr(r, 'Impuesto');
        impuestos.push({
          kind: 'Retención',
          impuesto: TAX_NAMES[imp] || imp || 'Retención',
          tipoFactor: getAttr(r, 'TipoFactor'),
          tasaOCuota: getAttr(r, 'TasaOCuota'),
          base: getAttr(r, 'Base'),
          importe: getAttr(r, 'Importe') || '0',
        });
      }
    }

    const tfdEl = findFirstByLocalName(root, 'TimbreFiscalDigital');
    const tipoComp = getAttr(root, 'TipoDeComprobante');
    const metodoPago = getAttr(root, 'MetodoPago');

    invoice = {
      isCfdi: true,
      version: getAttr(root, 'Version') || '4.0',
      tipoDeComprobante: COMP_TYPE_NAMES[tipoComp] || tipoComp || 'Factura',
      serie: getAttr(root, 'Serie'),
      folio: getAttr(root, 'Folio'),
      fecha: getAttr(root, 'Fecha'),
      formaPago: getAttr(root, 'FormaPago'),
      metodoPago: PAYMENT_METHOD_NAMES[metodoPago] || metodoPago,
      condicionesDePago: getAttr(root, 'CondicionesDePago'),
      lugarExpedicion: getAttr(root, 'LugarExpedicion'),
      moneda: getAttr(root, 'Moneda') || 'MXN',
      tipoCambio: getAttr(root, 'TipoCambio'),
      subTotal: getAttr(root, 'SubTotal') || '0',
      descuento: getAttr(root, 'Descuento'),
      total: getAttr(root, 'Total') || '0',
      totalTrasladados: getAttr(rootImpuestos, 'TotalImpuestosTrasladados'),
      totalRetenidos: getAttr(rootImpuestos, 'TotalImpuestosRetenidos'),
      noCertificado: getAttr(root, 'NoCertificado'),
      emisor: {
        rfc: getAttr(emisorEl, 'Rfc') || childText(emisorEl, 'Rfc'),
        nombre: getAttr(emisorEl, 'Nombre') || childText(emisorEl, 'Nombre'),
        regimenFiscal: getAttr(emisorEl, 'RegimenFiscal'),
      },
      receptor: {
        rfc: getAttr(receptorEl, 'Rfc') || childText(receptorEl, 'Rfc'),
        nombre: getAttr(receptorEl, 'Nombre') || childText(receptorEl, 'Nombre'),
        usoCfdi: getAttr(receptorEl, 'UsoCFDI'),
        domicilioFiscal: getAttr(receptorEl, 'DomicilioFiscalReceptor'),
        regimenFiscal: getAttr(receptorEl, 'RegimenFiscalReceptor'),
      },
      timbre: {
        uuid: getAttr(tfdEl, 'UUID'),
        fechaTimbrado: getAttr(tfdEl, 'FechaTimbrado'),
        rfcProvCertif: getAttr(tfdEl, 'RfcProvCertif'),
        noCertificadoSat: getAttr(tfdEl, 'NoCertificadoSAT'),
        selloCfd: getAttr(tfdEl, 'SelloCFD') || getAttr(root, 'Sello'),
        selloSat: getAttr(tfdEl, 'SelloSAT'),
      },
      conceptos,
      impuestos,
    };
  }

  return {
    rootTag: root.localName || root.tagName,
    isInvoiceDetected: Boolean(invoice),
    invoice,
    tree: buildGenericTree(root),
  };
}

function safePdfText(input: string): string {
  // Strip control characters and replace characters outside WinAnsi safely
  return String(input || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
    .trim();
}

function hexToRgb(hex: string) {
  const clean = (hex || '#0a8f45').replace('#', '');
  if (clean.length !== 6) return rgb(0.04, 0.56, 0.27);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(
    Number.isFinite(r) ? r : 0.04,
    Number.isFinite(g) ? g : 0.56,
    Number.isFinite(b) ? b : 0.27
  );
}

function wrapLine(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = safePdfText(text);
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  const breakToken = (tok: string) => {
    let chunk = '';
    for (let i = 0; i < tok.length; i++) {
      const next = chunk + tok[i];
      if (chunk && font.widthOfTextAtSize(next, size) > maxWidth) {
        lines.push(chunk);
        chunk = tok[i];
      } else {
        chunk = next;
      }
    }
    current = chunk;
  };

  for (const word of words) {
    if (!current) {
      if (font.widthOfTextAtSize(word, size) <= maxWidth) current = word;
      else breakToken(word);
    } else {
      const cand = `${current} ${word}`;
      if (font.widthOfTextAtSize(cand, size) <= maxWidth) current = cand;
      else {
        lines.push(current);
        if (font.widthOfTextAtSize(word, size) <= maxWidth) current = word;
        else breakToken(word);
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export async function generatePdfFromXml(
  parsed: ParsedXmlDocument,
  sourceFilename: string,
  options: XmlPdfOptions
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  const pageWidth = 612; // US Letter
  const pageHeight = 792;
  const margin = 36;
  const contentW = pageWidth - margin * 2;
  const accent = hexToRgb(options.accentColor);
  const darkText = rgb(0.08, 0.1, 0.14);
  const mutedText = rgb(0.36, 0.4, 0.46);
  const lightBorder = rgb(0.84, 0.87, 0.9);
  const lightBg = rgb(0.96, 0.97, 0.98);

  let embeddedLogo: any = null;
  if (options.logoDataUrl) {
    try {
      if (options.logoDataUrl.startsWith('data:image/png')) {
        embeddedLogo = await doc.embedPng(options.logoDataUrl);
      } else if (options.logoDataUrl.startsWith('data:image/jpeg') || options.logoDataUrl.startsWith('data:image/jpg')) {
        embeddedLogo = await doc.embedJpg(options.logoDataUrl);
      }
    } catch {
      embeddedLogo = null;
    }
  }

  let page: PDFPage = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin + 28) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  if (options.mode === 'invoice' && parsed.invoice) {
    const inv = parsed.invoice;

    // Header Banner
    const headerH = 74;
    page.drawRectangle({
      x: margin,
      y: y - headerH,
      width: contentW,
      height: headerH,
      color: accent,
    });

    let titleX = margin + 16;
    if (embeddedLogo) {
      const dims = embeddedLogo.scaleToFit(54, 54);
      page.drawRectangle({
        x: margin + 12,
        y: y - headerH + (headerH - 58) / 2,
        width: 58,
        height: 58,
        color: rgb(1, 1, 1),
      });
      page.drawImage(embeddedLogo, {
        x: margin + 12 + (58 - dims.width) / 2,
        y: y - headerH + (headerH - dims.height) / 2,
        width: dims.width,
        height: dims.height,
      });
      titleX = margin + 82;
    }

    const folioLabel = [inv.serie, inv.folio].filter(Boolean).join('-') || 'S/F';
    page.drawText(safePdfText(inv.emisor.nombre || 'FACTURA / COMPROBANTE'), {
      x: titleX,
      y: y - 26,
      size: 12.5,
      font: fontBold,
      color: rgb(1, 1, 1),
      maxWidth: contentW - (titleX - margin) - 165,
    });
    page.drawText(
      safePdfText(`CFDI ${inv.version}  |  ${inv.tipoDeComprobante}`),
      {
        x: titleX,
        y: y - 43,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.92, 0.96, 0.94),
      }
    );
    if (inv.emisor.rfc) {
      page.drawText(safePdfText(`RFC Emisor: ${inv.emisor.rfc}`), {
        x: titleX,
        y: y - 57,
        size: 8.5,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
    }

    // Right folio box
    const rightX = margin + contentW - 155;
    page.drawText('FOLIO', {
      x: rightX,
      y: y - 22,
      size: 7.5,
      font: fontBold,
      color: rgb(0.9, 0.96, 0.92),
    });
    page.drawText(safePdfText(folioLabel), {
      x: rightX,
      y: y - 36,
      size: 12,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    if (inv.fecha) {
      page.drawText(safePdfText(inv.fecha.replace('T', ' ')), {
        x: rightX,
        y: y - 50,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.95, 0.98, 0.96),
      });
    }
    if (inv.lugarExpedicion) {
      page.drawText(safePdfText(`C.P. Expedición: ${inv.lugarExpedicion}`), {
        x: rightX,
        y: y - 62,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.95, 0.98, 0.96),
      });
    }

    y -= headerH + 14;

    // UUID Bar if present
    if (inv.timbre.uuid) {
      page.drawRectangle({
        x: margin,
        y: y - 24,
        width: contentW,
        height: 24,
        color: lightBg,
        borderColor: lightBorder,
        borderWidth: 0.75,
      });
      page.drawText('FOLIO FISCAL (UUID):', {
        x: margin + 10,
        y: y - 15,
        size: 7.5,
        font: fontBold,
        color: accent,
      });
      page.drawText(safePdfText(inv.timbre.uuid), {
        x: margin + 106,
        y: y - 15,
        size: 8.5,
        font: fontMono,
        color: darkText,
      });
      y -= 34;
    }

    // Two-column info cards: Emisor / Receptor
    const cardGap = 12;
    const cardW = (contentW - cardGap) / 2;
    const cardH = 74;

    // Emisor card
    page.drawRectangle({
      x: margin,
      y: y - cardH,
      width: cardW,
      height: cardH,
      color: rgb(1, 1, 1),
      borderColor: lightBorder,
      borderWidth: 0.75,
    });
    page.drawText('EMISOR', { x: margin + 10, y: y - 14, size: 7.5, font: fontBold, color: accent });
    const emNameLines = wrapLine(inv.emisor.nombre || '—', fontBold, 8.5, cardW - 20).slice(0, 2);
    emNameLines.forEach((ln, i) => {
      page.drawText(ln, { x: margin + 10, y: y - 27 - i * 10, size: 8.5, font: fontBold, color: darkText });
    });
    page.drawText(safePdfText(`RFC: ${inv.emisor.rfc || '—'}`), { x: margin + 10, y: y - 49, size: 8, font: fontRegular, color: mutedText });
    page.drawText(safePdfText(`Régimen fiscal: ${inv.emisor.regimenFiscal || '—'}`), { x: margin + 10, y: y - 61, size: 8, font: fontRegular, color: mutedText });

    // Receptor card
    const rx = margin + cardW + cardGap;
    page.drawRectangle({
      x: rx,
      y: y - cardH,
      width: cardW,
      height: cardH,
      color: rgb(1, 1, 1),
      borderColor: lightBorder,
      borderWidth: 0.75,
    });
    page.drawText('RECEPTOR', { x: rx + 10, y: y - 14, size: 7.5, font: fontBold, color: accent });
    const recNameLines = wrapLine(inv.receptor.nombre || '—', fontBold, 8.5, cardW - 20).slice(0, 2);
    recNameLines.forEach((ln, i) => {
      page.drawText(ln, { x: rx + 10, y: y - 27 - i * 10, size: 8.5, font: fontBold, color: darkText });
    });
    page.drawText(
      safePdfText(`RFC: ${inv.receptor.rfc || '—'}   C.P.: ${inv.receptor.domicilioFiscal || '—'}`),
      { x: rx + 10, y: y - 49, size: 8, font: fontRegular, color: mutedText }
    );
    page.drawText(
      safePdfText(`Uso CFDI: ${inv.receptor.usoCfdi || '—'}   Régimen: ${inv.receptor.regimenFiscal || '—'}`),
      { x: rx + 10, y: y - 61, size: 8, font: fontRegular, color: mutedText }
    );

    y -= cardH + 10;

    // Payment meta row
    const metaLine = [
      inv.metodoPago ? `Método: ${inv.metodoPago}` : '',
      inv.formaPago ? `Forma de pago: ${inv.formaPago}` : '',
      inv.moneda ? `Moneda: ${inv.moneda}` : '',
      inv.tipoCambio ? `T.C.: ${inv.tipoCambio}` : '',
    ]
      .filter(Boolean)
      .join('   |   ');
    if (metaLine) {
      page.drawText(safePdfText(metaLine), {
        x: margin,
        y: y - 10,
        size: 7.5,
        font: fontRegular,
        color: mutedText,
      });
      y -= 20;
    }

    // Conceptos Table
    const colWidths = [56, 46, 52, 232, 76, 78]; // sums to 540 = contentW
    const headers = ['Clave SAT', 'Cant.', 'Unidad', 'Descripción', 'P. Unitario', 'Importe'];

    const drawTableHeader = () => {
      ensureSpace(32);
      page.drawRectangle({
        x: margin,
        y: y - 20,
        width: contentW,
        height: 20,
        color: accent,
      });
      let cx = margin;
      headers.forEach((h, idx) => {
        const isNum = idx >= 4;
        const tw = fontBold.widthOfTextAtSize(h, 7.5);
        page.drawText(h, {
          x: isNum ? cx + colWidths[idx] - tw - 6 : cx + 6,
          y: y - 13,
          size: 7.5,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
        cx += colWidths[idx];
      });
      y -= 20;
    };

    drawTableHeader();

    inv.conceptos.forEach((c, idx) => {
      const descLines = wrapLine(c.descripcion, fontRegular, 7.8, colWidths[3] - 12);
      const rowH = Math.max(20, descLines.length * 10 + 10);
      if (y - rowH < margin + 28) {
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
        drawTableHeader();
      }
      if (idx % 2 === 1) {
        page.drawRectangle({
          x: margin,
          y: y - rowH,
          width: contentW,
          height: rowH,
          color: lightBg,
        });
      }
      page.drawLine({
        start: { x: margin, y: y - rowH },
        end: { x: margin + contentW, y: y - rowH },
        thickness: 0.4,
        color: lightBorder,
      });

      let cx = margin;
      page.drawText(safePdfText(c.claveProdServ || '—'), { x: cx + 6, y: y - 13, size: 7.5, font: fontMono, color: darkText });
      cx += colWidths[0];
      page.drawText(safePdfText(c.cantidad), { x: cx + 6, y: y - 13, size: 7.5, font: fontRegular, color: darkText });
      cx += colWidths[1];
      page.drawText(safePdfText(c.unidad || c.claveUnidad || '—'), { x: cx + 6, y: y - 13, size: 7.2, font: fontRegular, color: mutedText, maxWidth: colWidths[2] - 8 });
      cx += colWidths[2];
      descLines.forEach((dl, li) => {
        page.drawText(dl, { x: cx + 6, y: y - 12 - li * 10, size: 7.8, font: fontRegular, color: darkText });
      });
      cx += colWidths[3];
      const vu = safePdfText(formatMoney(c.valorUnitario, inv.moneda));
      page.drawText(vu, {
        x: cx + colWidths[4] - fontRegular.widthOfTextAtSize(vu, 7.6) - 6,
        y: y - 13,
        size: 7.6,
        font: fontRegular,
        color: darkText,
      });
      cx += colWidths[4];
      const imp = safePdfText(formatMoney(c.importe, inv.moneda));
      page.drawText(imp, {
        x: cx + colWidths[5] - fontBold.widthOfTextAtSize(imp, 7.6) - 6,
        y: y - 13,
        size: 7.6,
        font: fontBold,
        color: darkText,
      });
      y -= rowH;
    });

    y -= 14;

    // Totals box
    const summaryLines: { label: string; value: string; bold?: boolean }[] = [
      { label: 'Subtotal', value: formatMoney(inv.subTotal, inv.moneda) },
    ];
    if (inv.descuento && parseFloat(inv.descuento) > 0) {
      summaryLines.push({ label: 'Descuento', value: `- ${formatMoney(inv.descuento, inv.moneda)}` });
    }
    if (inv.totalTrasladados && parseFloat(inv.totalTrasladados) > 0) {
      summaryLines.push({ label: 'Impuestos trasladados', value: formatMoney(inv.totalTrasladados, inv.moneda) });
    }
    if (inv.totalRetenidos && parseFloat(inv.totalRetenidos) > 0) {
      summaryLines.push({ label: 'Impuestos retenidos', value: `- ${formatMoney(inv.totalRetenidos, inv.moneda)}` });
    }
    summaryLines.push({ label: 'TOTAL', value: formatMoney(inv.total, inv.moneda), bold: true });

    const boxW = 220;
    const boxH = summaryLines.length * 16 + 14;
    ensureSpace(boxH + 10);

    // Optional tax breakdown on left
    if (inv.impuestos.length > 0) {
      const leftYStart = y;
      page.drawText('DESGLOSE DE IMPUESTOS', { x: margin, y: leftYStart - 10, size: 7.5, font: fontBold, color: accent });
      inv.impuestos.slice(0, 6).forEach((t, i) => {
        const line = `${t.kind} ${t.impuesto} ${t.tasaOCuota ? `(${(parseFloat(t.tasaOCuota) * 100).toFixed(2)}%)` : ''}: ${formatMoney(t.importe, inv.moneda)}`;
        page.drawText(safePdfText(line), {
          x: margin,
          y: leftYStart - 23 - i * 11,
          size: 7.3,
          font: fontRegular,
          color: mutedText,
        });
      });
    }

    const bx = margin + contentW - boxW;
    page.drawRectangle({
      x: bx,
      y: y - boxH,
      width: boxW,
      height: boxH,
      color: lightBg,
      borderColor: lightBorder,
      borderWidth: 0.75,
    });

    summaryLines.forEach((sl, i) => {
      const rowY = y - 16 - i * 16;
      if (sl.bold) {
        page.drawRectangle({
          x: bx,
          y: rowY - 5,
          width: boxW,
          height: 18,
          color: accent,
        });
        page.drawText(sl.label, { x: bx + 10, y: rowY, size: 9, font: fontBold, color: rgb(1, 1, 1) });
        const val = safePdfText(sl.value);
        page.drawText(val, {
          x: bx + boxW - fontBold.widthOfTextAtSize(val, 9.5) - 10,
          y: rowY,
          size: 9.5,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
      } else {
        page.drawText(sl.label, { x: bx + 10, y: rowY, size: 8, font: fontRegular, color: mutedText });
        const val = safePdfText(sl.value);
        page.drawText(val, {
          x: bx + boxW - fontRegular.widthOfTextAtSize(val, 8) - 10,
          y: rowY,
          size: 8,
          font: fontRegular,
          color: darkText,
        });
      }
    });

    y -= boxH + 18;

    // Digital seals section
    if (options.showDigitalSeals && (inv.timbre.selloCfd || inv.timbre.selloSat || inv.noCertificado)) {
      const drawSealBlock = (label: string, text: string) => {
        if (!text) return;
        const lines = wrapLine(text, fontMono, 6.2, contentW - 16).slice(0, 6);
        const h = lines.length * 8 + 18;
        ensureSpace(h + 6);
        page.drawRectangle({
          x: margin,
          y: y - h,
          width: contentW,
          height: h,
          color: rgb(0.98, 0.99, 0.99),
          borderColor: lightBorder,
          borderWidth: 0.6,
        });
        page.drawText(label, { x: margin + 8, y: y - 10, size: 6.8, font: fontBold, color: accent });
        lines.forEach((ln, idx) => {
          page.drawText(ln, { x: margin + 8, y: y - 20 - idx * 8, size: 6.2, font: fontMono, color: mutedText });
        });
        y -= h + 6;
      };

      const certInfo = [
        inv.noCertificado ? `No. Certificado Emisor: ${inv.noCertificado}` : '',
        inv.timbre.noCertificadoSat ? `No. Certificado SAT: ${inv.timbre.noCertificadoSat}` : '',
        inv.timbre.fechaTimbrado ? `Fecha Timbrado: ${inv.timbre.fechaTimbrado}` : '',
        inv.timbre.rfcProvCertif ? `PAC: ${inv.timbre.rfcProvCertif}` : '',
      ]
        .filter(Boolean)
        .join('   |   ');
      if (certInfo) {
        ensureSpace(16);
        page.drawText(safePdfText(certInfo), { x: margin, y: y - 8, size: 6.8, font: fontRegular, color: mutedText });
        y -= 16;
      }
      drawSealBlock('SELLO DIGITAL DEL CFDI', inv.timbre.selloCfd);
      drawSealBlock('SELLO DIGITAL DEL SAT', inv.timbre.selloSat);
    }
  } else {
    // Generic structured XML view
    page.drawRectangle({
      x: margin,
      y: y - 50,
      width: contentW,
      height: 50,
      color: accent,
    });
    page.drawText(safePdfText(`Documento XML: ${sourceFilename}`), {
      x: margin + 14,
      y: y - 23,
      size: 12,
      font: fontBold,
      color: rgb(1, 1, 1),
      maxWidth: contentW - 28,
    });
    page.drawText(safePdfText(`Elemento raíz: <${parsed.rootTag}>`), {
      x: margin + 14,
      y: y - 39,
      size: 8.5,
      font: fontMono,
      color: rgb(0.92, 0.96, 0.94),
    });
    y -= 64;

    const renderNode = (node: GenericXmlNode, depth: number) => {
      const indent = Math.min(depth * 14, 140);
      const availW = contentW - indent - 12;

      ensureSpace(18);
      page.drawText(safePdfText(`<${node.tag}>`), {
        x: margin + indent,
        y: y - 10,
        size: depth === 0 ? 10 : 8.5,
        font: fontBold,
        color: depth === 0 ? accent : darkText,
      });
      y -= 14;

      if (node.attributes.length > 0) {
        for (const attr of node.attributes) {
          const lineText = `${attr.key}: ${attr.value}`;
          const lines = wrapLine(lineText, fontMono, 7.2, availW);
          lines.forEach((ln) => {
            ensureSpace(11);
            page.drawText(ln, {
              x: margin + indent + 10,
              y: y - 8,
              size: 7.2,
              font: fontMono,
              color: mutedText,
            });
            y -= 10;
          });
        }
      }

      if (node.text) {
        const lines = wrapLine(node.text, fontRegular, 8, availW);
        lines.forEach((ln) => {
          ensureSpace(12);
          page.drawText(ln, {
            x: margin + indent + 10,
            y: y - 8,
            size: 8,
            font: fontRegular,
            color: darkText,
          });
          y -= 11;
        });
      }

      for (const child of node.children) {
        renderNode(child, depth + 1);
      }
      y -= 3;
    };

    renderNode(parsed.tree, 0);
  }

  // Footer with page numbers on every page
  const allPages = doc.getPages();
  allPages.forEach((p, idx) => {
    const footerText = `Generado con Lunaider PDF Editor   |   Página ${idx + 1} de ${allPages.length}`;
    p.drawText(safePdfText(footerText), {
      x: margin,
      y: 18,
      size: 6.8,
      font: fontRegular,
      color: mutedText,
    });
  });

  return await doc.save();
}
