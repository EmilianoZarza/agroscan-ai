import { NextRequest, NextResponse } from 'next/server';
import { metric } from '@vercel/functions';
import {
  callNvidiaChat,
  DEFAULT_NVIDIA_MODEL,
  extractJsonFromText,
} from '@/lib/nvidia-client';
import {
  extractedDocumentSchema,
  reconcileExtractedDocument,
} from '@/lib/validation';
import {
  CURRENCIES,
  DOCUMENT_TYPES,
  PAYMENT_CONDITIONS,
  UNIT_TYPES,
} from '@/types/agroscan';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const SYSTEM_INSTRUCTION = `Eres un Contador Público y Auditor Senior especializado en empresas agropecuarias, agronomías y acopios de la República Argentina.

Analizás imágenes de documentos operativos del agro argentino (Remitos de Insumos, Facturas A/B/C de Agroquímicos y Semillas, Vales de Combustible/Gasoil y Cartas de Porte Electrónicas) y extraés datos estructurados exactos.

REGLAS:
1. Unidades permitidas: ${UNIT_TYPES.join(', ')}.
2. Tipos de documento permitidos: ${DOCUMENT_TYPES.join(', ')}.
3. Monedas permitidas: ${CURRENCIES.join(', ')} (por defecto "ARS"). Si los precios figuran en dólares (USD/U$S/US$), usá "USD" y extraé el tipo_cambio ARS/USD si figura en el comprobante (si no figura, usá 1).
4. Condiciones de pago permitidas: ${PAYMENT_CONDITIONS.join(', ')}.
5. Normalizá CUIT del emisor en formato XX-XXXXXXXX-X y fecha en ISO YYYY-MM-DD.
6. Nunca inventes datos: usá "" o 0 si no es legible y agregá una alerta en "alertas".
7. Devolvé ÚNICAMENTE un objeto JSON válido con esta estructura exacta (sin markdown ni texto extra):
{
  "tipo_documento": "${DOCUMENT_TYPES[0]}",
  "proveedor": "string",
  "cuit": "XX-XXXXXXXX-X",
  "fecha": "YYYY-MM-DD",
  "numero_comprobante": "string",
  "campo_lote_destino": "string",
  "moneda": "ARS",
  "tipo_cambio": 1,
  "condicion_pago": "${PAYMENT_CONDITIONS[0]}",
  "items": [
    {
      "producto": "string",
      "principio_activo_categoria": "string",
      "cantidad": number,
      "unidad": "${UNIT_TYPES[0]}",
      "precio_unitario": number,
      "subtotal": number
    }
  ],
  "confianza_extraccion": 0-100,
  "alertas": ["string"]
}`;

export async function POST(request: NextRequest) {
  const startedAt = performance.now();

  try {
    const apiKey = process.env.NVIDIA_API_KEY;
    if (!apiKey) {
      metric('agroscan.extraction', 1, { outcome: 'missing_api_key' });
      return NextResponse.json(
        {
          error:
            'Falta configurar NVIDIA_API_KEY en el servidor (.env.local o Vercel). Podés probar el documento demo mientras tanto.',
        },
        { status: 500 }
      );
    }

    const body = (await request.json()) as {
      base64Data?: unknown;
      mimeType?: unknown;
    };
    const rawBase64 = body?.base64Data;
    const rawMimeType = body?.mimeType;

    if (
      typeof rawBase64 !== 'string' ||
      !rawBase64.trim() ||
      typeof rawMimeType !== 'string'
    ) {
      metric('agroscan.extraction', 1, { outcome: 'invalid_payload' });
      return NextResponse.json(
        {
          error:
            'Solicitud inválida: se requiere el archivo codificado en base64 y su mimeType.',
        },
        { status: 400 }
      );
    }

    const mimeType =
      rawMimeType.toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : rawMimeType.toLowerCase();

    if (mimeType === 'application/pdf') {
      metric('agroscan.extraction', 1, { outcome: 'pdf_not_supported_vlm' });
      return NextResponse.json(
        {
          error:
            'El modelo NVIDIA Nemotron 3.5 Super VL lee imágenes directamente (JPG, PNG o WEBP). Sacale una captura o exportá la página del PDF como imagen para procesarlo con máxima precisión.',
        },
        { status: 415 }
      );
    }

    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      metric('agroscan.extraction', 1, { outcome: 'unsupported_mime' });
      return NextResponse.json(
        {
          error: 'Formato no soportado. Subí una imagen JPG, PNG o WEBP.',
        },
        { status: 415 }
      );
    }

    const dataUrl = rawBase64.startsWith('data:')
      ? rawBase64
      : `data:${mimeType};base64,${rawBase64}`;

    const model = process.env.NVIDIA_MODEL?.trim() || DEFAULT_NVIDIA_MODEL;
    const fallbackModel = process.env.NVIDIA_FALLBACK_MODEL?.trim();

    const { content, modelUsed } = await callNvidiaChat({
      apiKey,
      baseUrl: process.env.NVIDIA_BASE_URL,
      model,
      fallbackModel,
      temperature: 0.1,
      maxTokens: 4096,
      messages: [
        { role: 'system', content: SYSTEM_INSTRUCTION },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Extraé todos los datos contables y agronómicos de este comprobante siguiendo estrictamente el JSON requerido. Verificá cantidades, precios y alertas.',
            },
            {
              type: 'image_url',
              image_url: { url: dataUrl },
            },
          ],
        },
      ],
    });

    const jsonString = extractJsonFromText(content);
    const parsedRaw: unknown = JSON.parse(jsonString);
    const validated = extractedDocumentSchema.safeParse(parsedRaw);

    if (!validated.success) {
      metric('agroscan.extraction', 1, { outcome: 'schema_invalid' });
      return NextResponse.json(
        {
          error:
            'El modelo no devolvió un formato válido para este documento. Intentá con una imagen más nítida.',
        },
        { status: 502 }
      );
    }

    const reconciled = reconcileExtractedDocument(validated.data);

    metric('agroscan.extraction', 1, {
      outcome: 'success',
      media_type: 'image',
    });

    return NextResponse.json({
      data: reconciled,
      model: modelUsed,
      provider: 'nvidia-nim',
    });
  } catch (error) {
    console.error('[AgroScan /api/extract Error]:', error);
    metric('agroscan.extraction', 1, { outcome: 'error' });

    const message =
      error instanceof Error
        ? error.message
        : 'Error inesperado al procesar el documento con NVIDIA NIM.';

    return NextResponse.json(
      { error: `No se pudo procesar el comprobante: ${message}` },
      { status: 500 }
    );
  } finally {
    metric('agroscan.extraction.duration_ms', performance.now() - startedAt);
  }
}
