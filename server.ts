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
