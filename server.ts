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

const ALLOWED_TARGET_LANGUAGES: Record<string, string> = {
  es: 'Español',
  en: 'Inglés',
  fr: 'Francés',
  de: 'Alemán',
  pt: 'Portugués',
  it: 'Italiano',
  zh: 'Chino Simplificado',
  ja: 'Japonés',
  ko: 'Coreano',
  ar: 'Árabe',
  ru: 'Ruso',
};

// API: Check AI status
app.get('/api/ai/status', (_req, res) => {
  res.json({
    available: !!ai,
    model: 'gemini-helium',
  });
});

// API: Translate PDF text blocks using Gemini Interactions API (gemini-helium)
app.post('/api/pdf/translate', async (req, res) => {
  try {
    if (!ai) {
      return res.status(503).json({
        error:
          'El servicio de traducción no está disponible en este momento porque no hay una clave de API configurada en Settings > Secrets.',
      });
    }

    const { items, targetLanguage, sourceLanguage = 'auto' } = req.body ?? {};

    if (typeof targetLanguage !== 'string' || !ALLOWED_TARGET_LANGUAGES[targetLanguage]) {
      return res.status(400).json({ error: 'Idioma de destino no válido.' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Se requiere al menos un bloque de texto para traducir.' });
    }

    if (items.length > 250) {
      return res.status(400).json({ error: 'Demasiados bloques en una sola solicitud (máximo 250).' });
    }

    const sanitizedItems: { id: string; text: string }[] = [];
    for (const raw of items) {
      if (!raw || typeof raw.id !== 'string' || typeof raw.text !== 'string') continue;
      const trimmed = raw.text.trim();
      if (!trimmed) continue;
      sanitizedItems.push({
        id: raw.id.slice(0, 120),
        text: trimmed.slice(0, 4000),
      });
    }

    if (sanitizedItems.length === 0) {
      return res.status(400).json({ error: 'No se encontró texto válido para traducir.' });
    }

    const targetLabel = ALLOWED_TARGET_LANGUAGES[targetLanguage];
    const sourceLabel =
      typeof sourceLanguage === 'string' && ALLOWED_TARGET_LANGUAGES[sourceLanguage]
        ? ALLOWED_TARGET_LANGUAGES[sourceLanguage]
        : 'detección automática';

    const translateWithRetry = async () => {
      const maxAttempts = 2;
      let lastError: any;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          return await ai!.interactions.create({
            model: 'gemini-helium',
            system_instruction: `Eres un traductor profesional de documentos PDF. Traduce cada bloque de texto del idioma origen (${sourceLabel}) al idioma destino (${targetLabel}). Conserva nombres propios, números, fechas, códigos, monedas, URLs y abreviaturas técnicas. Mantén una longitud similar a la original cuando sea posible para respetar el diseño del PDF. Devuelve exclusivamente un JSON válido que siga el esquema solicitado, manteniendo exactamente el mismo "id" de cada bloque.`,
            input: JSON.stringify(sanitizedItems),
            generation_config: {
              thinking_level: 'low',
            },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  translations: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'string' },
                        translatedText: { type: 'string' },
                      },
                      required: ['id', 'translatedText'],
                    },
                  },
                },
                required: ['translations'],
              },
            },
          });
        } catch (err: any) {
          lastError = err;
          const status = err?.status || err?.code;
          if (attempt < maxAttempts && (status === 429 || (typeof status === 'number' && status >= 500))) {
            await new Promise((r) => setTimeout(r, 800 * attempt));
            continue;
          }
          throw err;
        }
      }
      throw lastError;
    };

    const interaction = await translateWithRetry();
    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      return res.status(502).json({ error: 'El servicio de traducción no devolvió resultados.' });
    }

    let parsed: { translations?: { id: string; translatedText: string }[] };
    try {
      parsed = JSON.parse(rawOutput);
    } catch {
      return res.status(502).json({ error: 'No se pudo interpretar la respuesta de traducción.' });
    }

    const translations = Array.isArray(parsed.translations) ? parsed.translations : [];
    return res.json({
      success: true,
      targetLanguage,
      translations,
    });
  } catch (error: any) {
    console.error('Error en /api/pdf/translate:', error);
    const status = error?.status || error?.response?.status;
    if (status === 403 || status === 400) {
      return res.status(status).json({
        error:
          'No se pudo autenticar con el servicio de traducción. Verifica tu clave de API en el panel Settings > Secrets.',
      });
    }
    if (status === 429) {
      return res.status(429).json({
        error:
          'Se alcanzó el límite de solicitudes de traducción. Espera unos segundos o revisa tu cuota en Settings > Secrets.',
      });
    }
    return res.status(500).json({
      error: error?.message || 'Error al traducir el documento.',
    });
  }
});

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_MANGA_BASE64_LENGTH = 16 * 1024 * 1024; // ~12MB decoded image cap

// API: Detect and translate manga/comic speech bubbles using Gemini multimodal (gemini-helium)
app.post('/api/manga/translate', async (req, res) => {
  try {
    if (!ai) {
      return res.status(503).json({
        error:
          'El servicio de traducción de manga no está disponible porque no hay una clave de API configurada en Settings > Secrets.',
      });
    }

    const {
      imageBase64,
      mimeType,
      targetLanguage = 'es',
      readingOrder = 'rtl',
    } = req.body ?? {};

    if (typeof mimeType !== 'string' || !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({
        error: 'Formato de imagen no permitido. Usa PNG, JPG o WebP.',
      });
    }

    if (typeof targetLanguage !== 'string' || !ALLOWED_TARGET_LANGUAGES[targetLanguage]) {
      return res.status(400).json({ error: 'Idioma de destino no válido.' });
    }

    if (readingOrder !== 'rtl' && readingOrder !== 'ltr') {
      return res.status(400).json({ error: 'Orden de lectura no válido.' });
    }

    if (typeof imageBase64 !== 'string' || !imageBase64.trim()) {
      return res.status(400).json({ error: 'No se recibió la imagen de la página.' });
    }

    const cleanedBase64 = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
    if (!cleanedBase64 || cleanedBase64.length > MAX_MANGA_BASE64_LENGTH) {
      return res.status(413).json({
        error: 'La imagen es demasiado grande (máximo 12 MB por página).',
      });
    }

    if (!/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
      return res.status(400).json({ error: 'Los datos base64 de la imagen no son válidos.' });
    }

    const targetLabel = ALLOWED_TARGET_LANGUAGES[targetLanguage];
    const orderInstruction =
      readingOrder === 'rtl'
        ? 'Ordena los globos en orden de lectura de manga japonés (de derecha a izquierda, de arriba hacia abajo).'
        : 'Ordena los globos en orden de lectura occidental (de izquierda a derecha, de arriba hacia abajo).';

    const translateMangaWithRetry = async () => {
      const maxAttempts = 2;
      let lastError: any;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          return await ai!.interactions.create({
            model: 'gemini-helium',
            system_instruction: `Eres un traductor experto y letrista profesional de manga y cómics. Analiza la imagen de la página y detecta TODOS los globos de diálogo, cuadros de narración y bloques de texto legibles (omite marcas de agua pequeñas o ruido). Ignora los efectos de sonido muy estilizados si no tienen sentido traducirlos, o tradúcelos de forma breve si aportan contexto.
Para cada región de texto detectada devuelve:
- "id": identificador corto único ("b1", "b2", ...)
- "box2d": coordenadas normalizadas [ymin, xmin, ymax, xmax] como enteros entre 0 y 1000 que cubran únicamente el área de texto interior del globo/cuadro (sin tapar el borde del globo ni el dibujo fuera de él).
- "originalText": el texto original exacto detectado (en japonés/inglés/coreano/etc.).
- "translatedText": traducción natural, fiel y expresiva al idioma destino (${targetLabel}), concisa para que quepa cómodamente dentro del globo.
- "bgColor": color hexadecimal dominante del fondo del globo ("#ffffff" para globos blancos, "#000000" para globos negros, o el color correspondiente).
- "textColor": color hexadecimal legible para el texto ("#0f172a" si el fondo es claro, "#ffffff" si el fondo es oscuro).
${orderInstruction}
Si la página no tiene texto legible, devuelve {"bubbles": []}. Responde exclusivamente con JSON válido según el esquema.`,
            input: [
              {
                type: 'image',
                mime_type: mimeType,
                data: cleanedBase64,
              },
              {
                type: 'text',
                text: `Detecta y traduce todos los globos de texto y narración de esta página al idioma: ${targetLabel}.`,
              },
            ],
            generation_config: {
              thinking_level: 'low',
            },
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: {
                type: 'object',
                properties: {
                  bubbles: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        id: { type: 'string' },
                        box2d: {
                          type: 'array',
                          items: { type: 'integer' },
                        },
                        originalText: { type: 'string' },
                        translatedText: { type: 'string' },
                        bgColor: { type: 'string' },
                        textColor: { type: 'string' },
                      },
                      required: ['id', 'box2d', 'originalText', 'translatedText'],
                    },
                  },
                },
                required: ['bubbles'],
              },
            },
          });
        } catch (err: any) {
          lastError = err;
          const status = err?.status || err?.code;
          if (attempt < maxAttempts && (status === 429 || (typeof status === 'number' && status >= 500))) {
            await new Promise((r) => setTimeout(r, 900 * attempt));
            continue;
          }
          throw err;
        }
      }
      throw lastError;
    };

    const interaction = await translateMangaWithRetry();
    const rawOutput = interaction.output_text?.trim();
    if (!rawOutput) {
      return res.status(502).json({ error: 'El servicio no devolvió texto detectado.' });
    }

    let parsed: { bubbles?: any[] };
    try {
      parsed = JSON.parse(rawOutput);
    } catch {
      return res.status(502).json({ error: 'No se pudo interpretar la respuesta de detección.' });
    }

    const rawBubbles = Array.isArray(parsed.bubbles) ? parsed.bubbles : [];
    const safeHex = (val: unknown, fallback: string) =>
      typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fallback;

    const bubbles = rawBubbles
      .map((b, idx) => {
        if (!b || !Array.isArray(b.box2d) || b.box2d.length !== 4) return null;
        const coords = b.box2d.map((n: unknown) => {
          const num = Number(n);
          if (!Number.isFinite(num)) return 0;
          return Math.max(0, Math.min(1000, Math.round(num)));
        });
        const [ymin, xmin, ymax, xmax] = coords;
        if (ymax <= ymin + 4 || xmax <= xmin + 4) return null;
        const translatedText = typeof b.translatedText === 'string' ? b.translatedText.trim() : '';
        if (!translatedText) return null;
        return {
          id: typeof b.id === 'string' && b.id.trim() ? b.id.trim().slice(0, 40) : `b${idx + 1}`,
          box2d: [ymin, xmin, ymax, xmax] as [number, number, number, number],
          originalText: typeof b.originalText === 'string' ? b.originalText.trim().slice(0, 1500) : '',
          translatedText: translatedText.slice(0, 1500),
          bgColor: safeHex(b.bgColor, '#ffffff'),
          textColor: safeHex(b.textColor, '#0f172a'),
          fontSizeScale: 1,
          enabled: true,
          shape: 'ellipse' as const,
        };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);

    return res.json({
      success: true,
      targetLanguage,
      bubbles,
    });
  } catch (error: any) {
    console.error('Error en /api/manga/translate:', error);
    const status = error?.status || error?.response?.status;
    if (status === 403 || status === 400) {
      return res.status(status).json({
        error:
          'No se pudo autenticar con el servicio de traducción. Verifica tu clave de API en el panel Settings > Secrets.',
      });
    }
    if (status === 429) {
      return res.status(429).json({
        error:
          'Se alcanzó el límite de solicitudes de traducción. Espera unos segundos e inténtalo de nuevo.',
      });
    }
    return res.status(500).json({
      error: error?.message || 'Error al analizar y traducir la página de manga.',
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
    console.log(`Lunaider PDF Editor server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
