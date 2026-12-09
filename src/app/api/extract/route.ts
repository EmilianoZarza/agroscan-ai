import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { metric } from "@vercel/functions";
import {
  DOCUMENT_TYPES,
  ExtractedAgroDocument,
  UNIT_TYPES,
} from "@/types/agroscan";

// Nota de arquitectura SDK @google/genai (>=3.5.0):
// Los modelos `gemini-2.5-*` están deprecados en la API actual; se utiliza `gemini-4-hydrogen`
// sobre la Interactions API GA (`client.interactions.create`) para extracción multimodal rápida y precisa.
const GEMINI_MODEL = "gemini-4-hydrogen";

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const ALLOWED_DOCUMENT_MIME_TYPES = new Set(["application/pdf"]);

const AGRO_EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    tipo_documento: {
      type: "string",
      enum: [...DOCUMENT_TYPES],
      description:
        "Clasificación del comprobante agropecuario argentino analizado.",
    },
    proveedor: {
      type: "string",
      description:
        "Razón social o nombre comercial del emisor/proveedor (ej: agronomía, acopio, petrolera, transporte).",
    },
    cuit: {
      type: "string",
      description:
        "CUIT del emisor en formato argentino XX-XXXXXXXX-X. Cadena vacía si no figura.",
    },
    fecha: {
      type: "string",
      description:
        "Fecha de emisión del comprobante normalizada en formato ISO YYYY-MM-DD. Cadena vacía si no es legible.",
    },
    numero_comprobante: {
      type: "string",
      description:
        "Número completo de remito, factura, vale o Carta de Porte Electrónica (ej: R-0004-00018492 o CTG/CPE).",
    },
    campo_lote_destino: {
      type: "string",
      description:
        "Establecimiento rural, campo, lote, localidad o destino de la mercadería/combustible.",
    },
    items: {
      type: "array",
      description:
        "Detalle renglón por renglón de los insumos, granos o combustibles incluidos en el documento.",
      items: {
        type: "object",
        properties: {
          producto: {
            type: "string",
            description:
              "Nombre comercial o descripción del producto, grano o combustible.",
          },
          principio_activo_categoria: {
            type: "string",
            description:
              "Categoría agronómica y/o principio activo (ej: Herbicida / Glifosato 66.2%, Fertilizante Nitrogenado, Semillas, Combustible, Grano Soja, Marbete SENASA si figura).",
          },
          cantidad: {
            type: "number",
            description: "Cantidad numérica del ítem.",
          },
          unidad: {
            type: "string",
            enum: [...UNIT_TYPES],
            description:
              "Unidad normalizada: Litros (lts/l), Kg (kilos/kg), Bolsas (bolsas/bls), Toneladas (tn/t) o Unidades.",
          },
          precio_unitario: {
            type: "number",
            description:
              "Precio unitario numérico (0 si es un remito o Carta de Porte no valorizada).",
          },
          subtotal: {
            type: "number",
            description:
              "Subtotal numérico del renglón (0 si el comprobante no está valorizado).",
          },
        },
        required: [
          "producto",
          "principio_activo_categoria",
          "cantidad",
          "unidad",
          "precio_unitario",
          "subtotal",
        ],
      },
    },
    confianza_extraccion: {
      type: "integer",
      minimum: 0,
      maximum: 100,
      description:
        "Nivel de confianza global en la lectura y consistencia del documento (0 a 100).",
    },
    alertas: {
      type: "array",
      items: {
        type: "string",
      },
      description:
        "Lista de observaciones contables o alertas de validación (ej: falta N° de comprobante, falta CUIT, diferencia entre cantidad * precio_unitario y subtotal, remito sin valorizar, tachaduras o baja legibilidad).",
    },
  },
  required: [
    "tipo_documento",
    "proveedor",
    "cuit",
    "fecha",
    "numero_comprobante",
    "campo_lote_destino",
    "items",
    "confianza_extraccion",
    "alertas",
  ],
};

const SYSTEM_INSTRUCTION = `Eres un Contador Público y Auditor Senior especializado en administración de empresas agropecuarias, agronomías y acopios de la República Argentina.

Tu tarea es analizar imágenes o PDFs de documentos operativos del agro argentino (Remitos de Insumos, Facturas A/B/C de Agroquímicos y Semillas, Vales de Combustible/Gasoil, y Cartas de Porte Electrónicas de granos) y extraer datos estructurados exactos listos para validación contable e importación a sistemas ERP agropecuarios.

Reglas de dominio y normalización:
1. Unidades del campo argentino:
   - Mapea 'lts', 'lt', 'l', 'litros', 'bidón x 20l' (convirtiendo o respetando la columna cantidad según exprese litros totales o unidades; si la columna cantidad expresa litros usa "Litros", si expresa bidones sin litros totales usa "Unidades" y acláralo en alertas) a "Litros".
   - Mapea 'kg', 'kgs', 'kilos', 'kilogramos' a "Kg".
   - Mapea 'tn', 'ton', 't', 'toneladas', 'qq' (si está en quintales convierte 1 qq = 0.1 Toneladas o 100 Kg e indícalo en alertas) a "Toneladas" o "Kg".
   - Mapea 'bolsas', 'bls', 'bolsa x 80.000 sem', 'big bag' a "Bolsas".
   - Cualquier otra unidad discreta mapéala a "Unidades".
2. Identificación fiscal y fechas:
   - Normaliza el CUIT del proveedor emisor al formato XX-XXXXXXXX-X (no confundir con el CUIT del cliente/destinatario).
   - Convierte fechas en formato argentino DD/MM/AAAA o DD-MM-AA al estándar ISO YYYY-MM-DD.
   - Reconoce numeración AFIP/ARCA con punto de venta (ej: 0004-00018492), CTG o CPE en Cartas de Porte.
3. Fitosanitarios, fertilizantes y semillas:
   - Identifica principios activos y formulaciones habituales (Glifosato, 2,4-D, Atrazina, Cletodim, Haloxifop, Urea 46-0-0, MAP, DAP, SolMIX, Inoculantes, Curasemillas) y registros/marbetes SENASA cuando aparezcan en la descripción.
4. Auditoría contable y alertas ('alertas'):
   - Si falta el número de comprobante, el CUIT del emisor, la fecha o el establecimiento/lote destino, agrega una alerta explícita.
   - Si el documento es un Remito o Carta de Porte sin precios (precio_unitario = 0 y subtotal = 0), aclara en alertas: "Comprobante no valorizado (sin importes): pendiente de vinculación con factura."
   - Verifica para cada ítem valorizado si (cantidad * precio_unitario) coincide con subtotal (tolerancia +/- 1%). Si hay discrepancia matemática, repórtala detallando el producto afectado.
   - Si hay texto manuscrito dudoso, sellos superpuestos o baja resolución, reduce 'confianza_extraccion' proporcionalmente y adviértelo en 'alertas'.
   - Nunca inventes datos que no estén en el documento; usa cadena vacía "" o 0 cuando un dato no exista y regístralo en 'alertas'.`;

export async function POST(request: NextRequest) {
  const startedAt = performance.now();

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      metric("agroscan.extraction", 1, { outcome: "missing_api_key" });
      return NextResponse.json(
        {
          error:
            "Falta configurar la variable de entorno GEMINI_API_KEY en el servidor.",
        },
        { status: 500 }
      );
    }

    const body = await request.json();
    const rawBase64: unknown = body?.base64Data;
    const rawMimeType: unknown = body?.mimeType;

    if (
      typeof rawBase64 !== "string" ||
      !rawBase64.trim() ||
      typeof rawMimeType !== "string"
    ) {
      metric("agroscan.extraction", 1, { outcome: "invalid_payload" });
      return NextResponse.json(
        {
          error:
            "Solicitud inválida: se requiere el archivo codificado en base64 y su mimeType.",
        },
        { status: 400 }
      );
    }

    const mimeType =
      rawMimeType.toLowerCase() === "image/jpg"
        ? "image/jpeg"
        : rawMimeType.toLowerCase();

    const isImage = ALLOWED_IMAGE_MIME_TYPES.has(mimeType);
    const isPdf = ALLOWED_DOCUMENT_MIME_TYPES.has(mimeType);

    if (!isImage && !isPdf) {
      metric("agroscan.extraction", 1, { outcome: "unsupported_mime" });
      return NextResponse.json(
        {
          error:
            "Formato no soportado. Subí un archivo JPG, PNG, WEBP o PDF.",
        },
        { status: 415 }
      );
    }

    // Limpiar posible prefijo Data URL (data:image/png;base64,...)
    const cleanBase64 = rawBase64.includes(",")
      ? rawBase64.split(",")[1]
      : rawBase64;

    const client = new GoogleGenAI({ apiKey });

    const mediaPart = isPdf
      ? {
          type: "document" as const,
          data: cleanBase64,
          mime_type: "application/pdf" as const,
        }
      : {
          type: "image" as const,
          data: cleanBase64,
          mime_type: mimeType as "image/jpeg" | "image/png" | "image/webp",
        };

    const interaction = await client.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: SYSTEM_INSTRUCTION,
      input: [
        mediaPart,
        {
          type: "text",
          text: "Extraé todos los datos contables y agronómicos de este comprobante siguiendo estrictamente el esquema JSON requerido. Verificá cálculos y generá alertas si detectás inconsistencias o datos faltantes.",
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: AGRO_EXTRACTION_SCHEMA,
      },
    });

    const outputText = interaction.output_text;
    if (!outputText) {
      metric("agroscan.extraction", 1, { outcome: "empty_model_output" });
      return NextResponse.json(
        {
          error:
            "El modelo no devolvió contenido estructurado para este documento. Intentá con una imagen más nítida.",
        },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(outputText) as ExtractedAgroDocument;

    metric("agroscan.extraction", 1, {
      outcome: "success",
      media_type: isPdf ? "pdf" : "image",
    });

    return NextResponse.json({
      data: parsed,
      model: GEMINI_MODEL,
    });
  } catch (error) {
    console.error("[AgroScan /api/extract Error]:", error);
    metric("agroscan.extraction", 1, { outcome: "error" });

    const message =
      error instanceof Error
        ? error.message
        : "Error inesperado al procesar el documento con Gemini.";

    return NextResponse.json(
      {
        error: `No se pudo procesar el comprobante: ${message}`,
      },
      { status: 500 }
    );
  } finally {
    metric("agroscan.extraction.duration_ms", performance.now() - startedAt);
  }
}
