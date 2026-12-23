import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

/**
 * Creates a sample professional Contract PDF
 */
export async function createSampleContractPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const timesRomanFont = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const timesRomanBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Page 1: Terms and Clauses
  const page1 = pdfDoc.addPage([595.28, 841.89]); // A4
  const { width, height } = page1.getSize();

  // Header banner
  page1.drawRectangle({
    x: 40,
    y: height - 80,
    width: width - 80,
    height: 40,
    color: rgb(0.08, 0.15, 0.28),
  });

  page1.drawText('CONTRATO DE PRESTACIÓN DE SERVICIOS PROFESIONALES', {
    x: 55,
    y: height - 62,
    size: 14,
    font: helveticaBold,
    color: rgb(1, 1, 1),
  });

  let currentY = height - 120;

  page1.drawText('En la ciudad de Madrid, a 26 de septiembre de 2026.', {
    x: 45,
    y: currentY,
    size: 11,
    font: timesRomanFont,
    color: rgb(0.2, 0.2, 0.2),
  });

  currentY -= 30;
  page1.drawText('REUNIDOS', {
    x: 45,
    y: currentY,
    size: 12,
    font: timesRomanBold,
    color: rgb(0.08, 0.15, 0.28),
  });

  currentY -= 20;
  const reunitext =
    'De una parte, GLOBAL TECH SOLUTIONS S.L. (en adelante, el "CLIENTE"), con NIF B-89234120, representada por D. Carlos Méndez Ruiz.\n\nDe otra parte, ESTUDIO DE DISEÑO & SOFTWARE DIGITAL (en adelante, el "PRESTADOR"), representado por Dña. Elena Navarro Vega.';
  
  const lines = reunitext.split('\n');
  for (const line of lines) {
    if (line.trim().length > 0) {
      page1.drawText(line, {
        x: 45,
        y: currentY,
        size: 10,
        font: timesRomanFont,
        color: rgb(0.25, 0.25, 0.25),
        maxWidth: width - 90,
        lineHeight: 14,
      });
      currentY -= 28;
    } else {
      currentY -= 10;
    }
  }

  currentY -= 15;
  page1.drawText('CLÁUSULAS DEL ACUERDO', {
    x: 45,
    y: currentY,
    size: 12,
    font: timesRomanBold,
    color: rgb(0.08, 0.15, 0.28),
  });

  const clauses = [
    {
      num: 'PRIMERA. OBJETO DEL CONTRATO',
      body: 'El PRESTADOR se compromete a realizar la consultoría, arquitectura de software y desarrollo de la plataforma web integral según las especificaciones técnicas acordadas.',
    },
    {
      num: 'SEGUNDA. PRECIO Y FORMA DE PAGO',
      body: 'El importe total pactado asciende a 14.500,00 EUR (catorce mil quinientos euros), pagaderos mediante transferencia bancaria en 3 hitos: 40% al inicio, 30% a la entrega del prototipo funcional, y 30% restante a la aprobación final.',
    },
    {
      num: 'TERCERA. CONFIDENCIALIDAD',
      body: 'Ambas partes se obligan a mantener en estricta reserva y secreto profesional cualquier información técnica, comercial o financiera compartida durante la ejecución de los servicios.',
    },
  ];

  for (const c of clauses) {
    currentY -= 25;
    page1.drawText(c.num, {
      x: 45,
      y: currentY,
      size: 10,
      font: timesRomanBold,
      color: rgb(0.1, 0.1, 0.1),
    });
    currentY -= 16;
    page1.drawText(c.body, {
      x: 45,
      y: currentY,
      size: 9.5,
      font: timesRomanFont,
      color: rgb(0.3, 0.3, 0.3),
      maxWidth: width - 90,
      lineHeight: 14,
    });
    currentY -= 28;
  }

  // Page 2: Signatures and Annex
  const page2 = pdfDoc.addPage([595.28, 841.89]);
  let p2Y = height - 70;

  page2.drawText('CUARTA. DURACIÓN Y FINALIZACIÓN', {
    x: 45,
    y: p2Y,
    size: 11,
    font: timesRomanBold,
    color: rgb(0.08, 0.15, 0.28),
  });

  p2Y -= 20;
  page2.drawText(
    'El plazo de entrega estimado del proyecto es de cuatro (4) meses naturales a partir de la firma del presente documento.',
    {
      x: 45,
      y: p2Y,
      size: 10,
      font: timesRomanFont,
      color: rgb(0.3, 0.3, 0.3),
      maxWidth: width - 90,
    }
  );

  p2Y -= 50;
  page2.drawText('FIRMAS Y CONFORMIDAD', {
    x: 45,
    y: p2Y,
    size: 12,
    font: timesRomanBold,
    color: rgb(0.08, 0.15, 0.28),
  });

  p2Y -= 20;
  page2.drawText('Leído y conforme, firman el presente contrato por duplicado ejemplar:', {
    x: 45,
    y: p2Y,
    size: 10,
    font: timesRomanFont,
    color: rgb(0.4, 0.4, 0.4),
  });

  // Signature boxes
  p2Y -= 140;
  // Box 1
  page2.drawRectangle({
    x: 55,
    y: p2Y,
    width: 200,
    height: 90,
    borderColor: rgb(0.7, 0.75, 0.8),
    borderWidth: 1,
    color: rgb(0.97, 0.98, 0.99),
  });
  page2.drawText('POR EL CLIENTE:', {
    x: 65,
    y: p2Y + 70,
    size: 9,
    font: helveticaBold,
    color: rgb(0.3, 0.3, 0.3),
  });
  page2.drawText('Firma y Sello autorizado', {
    x: 65,
    y: p2Y + 15,
    size: 8,
    font: helvetica,
    color: rgb(0.55, 0.55, 0.55),
  });

  // Box 2
  page2.drawRectangle({
    x: 340,
    y: p2Y,
    width: 200,
    height: 90,
    borderColor: rgb(0.7, 0.75, 0.8),
    borderWidth: 1,
    color: rgb(0.97, 0.98, 0.99),
  });
  page2.drawText('POR EL PRESTADOR:', {
    x: 350,
    y: p2Y + 70,
    size: 9,
    font: helveticaBold,
    color: rgb(0.3, 0.3, 0.3),
  });
  page2.drawText('Firma y Sello profesional', {
    x: 350,
    y: p2Y + 15,
    size: 8,
    font: helvetica,
    color: rgb(0.55, 0.55, 0.55),
  });

  return await pdfDoc.save();
}

/**
 * Creates a sample professional Invoice PDF
 */
export async function createSampleInvoicePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page = pdfDoc.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();

  // Top bar brand
  page.drawRectangle({
    x: 0,
    y: height - 12,
    width: width,
    height: 12,
    color: rgb(0.18, 0.35, 0.85),
  });

  page.drawText('FACTURA COMERCIAL', {
    x: 45,
    y: height - 60,
    size: 20,
    font: fontBold,
    color: rgb(0.1, 0.15, 0.25),
  });

  page.drawText('Nº FAC-2026-0849 · Fecha: 26/09/2026 · Vencimiento: 26/10/2026', {
    x: 45,
    y: height - 80,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.4, 0.45, 0.5),
  });

  // Issuer & Client boxes
  let y = height - 125;
  page.drawText('EMISOR:', { x: 45, y, size: 9, font: fontBold, color: rgb(0.2, 0.2, 0.2) });
  page.drawText('Lunaider PDF Studio S.L.', { x: 45, y: y - 14, size: 10, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });
  page.drawText('Paseo de la Castellana 120, Madrid', { x: 45, y: y - 28, size: 9, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });
  page.drawText('NIF: B-77889900 · contacto@lunaiderpdf.com', { x: 45, y: y - 42, size: 9, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });

  page.drawText('CLIENTE:', { x: 340, y, size: 9, font: fontBold, color: rgb(0.2, 0.2, 0.2) });
  page.drawText('ACME Corporation Europe', { x: 340, y: y - 14, size: 10, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });
  page.drawText('Avenida Diagonal 450, Barcelona', { x: 340, y: y - 28, size: 9, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });
  page.drawText('NIF: A-11223344 · billing@acmecorp.com', { x: 340, y: y - 42, size: 9, font: fontRegular, color: rgb(0.4, 0.4, 0.4) });

  // Table header
  y = height - 210;
  page.drawRectangle({
    x: 45,
    y: y - 8,
    width: width - 90,
    height: 24,
    color: rgb(0.93, 0.95, 0.98),
  });

  page.drawText('DESCRIPCIÓN DEL SERVICIO', { x: 55, y: y, size: 8.5, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
  page.drawText('CANT.', { x: 340, y: y, size: 8.5, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
  page.drawText('PRECIO U.', { x: 410, y: y, size: 8.5, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
  page.drawText('TOTAL', { x: 495, y: y, size: 8.5, font: fontBold, color: rgb(0.15, 0.2, 0.3) });

  const items = [
    { desc: 'Desarrollo de módulos de exportación PDF y DOCX', qty: '1', price: '3.200,00 €', total: '3.200,00 €' },
    { desc: 'Diseño de interfaz de usuario UX/UI responsive', qty: '1', price: '1.850,00 €', total: '1.850,00 €' },
    { desc: 'Integración de motor OCR y procesamiento con IA', qty: '1', price: '2.400,00 €', total: '2.400,00 €' },
    { desc: 'Mantenimiento y soporte en la nube (Trimestral)', qty: '3', price: '450,00 €', total: '1.350,00 €' },
  ];

  for (const item of items) {
    y -= 30;
    page.drawLine({
      start: { x: 45, y: y + 22 },
      end: { x: width - 45, y: y + 22 },
      thickness: 0.5,
      color: rgb(0.88, 0.9, 0.92),
    });
    page.drawText(item.desc, { x: 55, y, size: 9, font: fontRegular, color: rgb(0.25, 0.25, 0.25) });
    page.drawText(item.qty, { x: 350, y, size: 9, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });
    page.drawText(item.price, { x: 410, y, size: 9, font: fontRegular, color: rgb(0.3, 0.3, 0.3) });
    page.drawText(item.total, { x: 495, y, size: 9, font: fontBold, color: rgb(0.15, 0.2, 0.3) });
  }

  // Totals box
  y -= 60;
  page.drawRectangle({
    x: 340,
    y: y - 45,
    width: 210,
    height: 75,
    color: rgb(0.97, 0.98, 1),
    borderColor: rgb(0.8, 0.85, 0.95),
    borderWidth: 1,
  });

  page.drawText('Base Imponible:', { x: 355, y: y + 15, size: 9, font: fontRegular, color: rgb(0.35, 0.35, 0.35) });
  page.drawText('8.800,00 €', { x: 475, y: y + 15, size: 9, font: fontRegular, color: rgb(0.2, 0.2, 0.2) });

  page.drawText('IVA (21%):', { x: 355, y: y - 2, size: 9, font: fontRegular, color: rgb(0.35, 0.35, 0.35) });
  page.drawText('1.848,00 €', { x: 475, y: y - 2, size: 9, font: fontRegular, color: rgb(0.2, 0.2, 0.2) });

  page.drawText('TOTAL A PAGAR:', { x: 355, y: y - 25, size: 10, font: fontBold, color: rgb(0.1, 0.15, 0.3) });
  page.drawText('10.648,00 €', { x: 465, y: y - 25, size: 11, font: fontBold, color: rgb(0.12, 0.4, 0.8) });

  return await pdfDoc.save();
}
