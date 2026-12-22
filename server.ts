import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Initialize Gemini Client server-side
const apiKey = process.env.GEMINI_API_KEY;
let ai: GoogleGenAI | null = null;
if (apiKey) {
  ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// API: Check AI status
app.get('/api/ai/status', (_req, res) => {
  res.json({
    available: !!ai,
    model: 'gemini-3.8-flash',
  });
});

// API: Smart PDF to Doc structure converter using Gemini 3.8 Flash
app.post('/api/pdf/smart-convert', async (req, res) => {
  try {
    const { rawText, documentTitle, mode = 'full' } = req.body;

    if (!rawText || typeof rawText !== 'string' || rawText.trim().length === 0) {
      return res.status(400).json({ error: 'rawText es requerido' });
    }

    if (!ai) {
      return res.status(200).json({
        fallback: true,
        message: 'Gemini no configurado, utilizando extracción directa.',
      });
    }

    const prompt = `Actúa como un experto en digitalización y maquetación de documentos (PDF a Microsoft Word / Google Docs).
Analiza el siguiente texto extraído de un archivo PDF y reestructúralo en un documento limpio, elegante y profesional.

Instrucciones:
1. Identifica el Título principal del documento, subtítulos y autores/fechas si existen.
2. Identifica secciones y encabézalos lógicos (h1, h2, h3).
3. Agrupa oraciones rotas o saltos de línea huérfanos en párrafos fluidos y bien redactados.
4. Si detectas listas numeradas o con viñetas, mantén su orden.
5. Si detectas tablas o datos tabulares (como precios, fechas, columnas), reconstrúyelas con formato estructurado (filas y columnas).
6. Elimina números de página sueltos o encabezados/pies de página repetitivos que ensucian el texto.
7. Genera un JSON estricto con la siguiente estructura:
{
  "title": "Título del Documento",
  "subtitle": "Subtítulo o descripción breve si existe",
  "documentType": "contrato | factura | informe | manual | carta | otro",
  "summary": "Resumen ejecutivo de 2 oraciones del documento",
  "elements": [
    { "type": "heading1", "text": "Título Sección" },
    { "type": "paragraph", "text": "Contenido del párrafo..." },
    { "type": "heading2", "text": "Subsección" },
    { "type": "bullet_list", "items": ["Punto 1", "Punto 2"] },
    { "type": "table", "headers": ["Columna 1", "Columna 2"], "rows": [["Dato 1", "Dato 2"], ["Dato 3", "Dato 4"]] },
    { "type": "callout", "text": "Nota o cláusula importante destacada" }
  ]
}

Texto extraído del PDF:
"""
${rawText.slice(0, 35000)}
"""`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.2,
      },
    });

    const textOutput = response.text || '{}';
    let parsedData;
    try {
      parsedData = JSON.parse(textOutput);
    } catch {
      parsedData = {
        title: documentTitle || 'Documento Convertido',
        elements: [{ type: 'paragraph', text: rawText }],
      };
    }

    return res.json({
      success: true,
      data: parsedData,
    });
  } catch (error: any) {
    console.error('Error en smart-convert:', error);
    return res.status(500).json({
      error: error.message || 'Error procesando el documento con IA',
    });
  }
});

// Setup Vite middleware in dev or static files in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DocuMorph server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
