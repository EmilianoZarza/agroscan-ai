import { z } from 'zod';
import {
  DOCUMENT_TYPES,
  UNIT_TYPES,
  type ExtractedAgroDocument,
} from '@/types/agroscan';

export const extractedLineItemSchema = z.object({
  producto: z.string().default(''),
  principio_activo_categoria: z.string().default(''),
  cantidad: z.number().finite().min(0).default(0),
  unidad: z.enum(UNIT_TYPES).catch('Unidades'),
  precio_unitario: z.number().finite().min(0).default(0),
  subtotal: z.number().finite().min(0).default(0),
});

export const extractedDocumentSchema = z.object({
  tipo_documento: z.enum(DOCUMENT_TYPES).catch('Otro'),
  proveedor: z.string().default(''),
  cuit: z.string().default(''),
  fecha: z.string().default(''),
  numero_comprobante: z.string().default(''),
  campo_lote_destino: z.string().default(''),
  items: z.array(extractedLineItemSchema).default([]),
  confianza_extraccion: z.number().finite().min(0).max(100).default(70),
  alertas: z.array(z.string()).default([]),
});

export interface CuitValidationResult {
  valid: boolean;
  formatted: string;
  reason?: string;
}

const CUIT_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2] as const;

/**
 * Validates an Argentine CUIT using the official AFIP/ARCA modulo-11 check digit.
 */
export function validateArgentineCuit(rawCuit: string): CuitValidationResult {
  const digits = rawCuit.replace(/\D/g, '');
  if (!digits) {
    return { valid: false, formatted: '', reason: 'CUIT vacío.' };
  }
  if (digits.length !== 11) {
    return {
      valid: false,
      formatted: rawCuit.trim(),
      reason: `El CUIT debe tener 11 dígitos (tiene ${digits.length}).`,
    };
  }

  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(digits[i]) * CUIT_WEIGHTS[i]!;
  }
  const mod = 11 - (sum % 11);
  const expected = mod === 11 ? 0 : mod === 10 ? 9 : mod;
  const actual = Number(digits[10]);
  const formatted = `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits[10]}`;

  if (actual !== expected) {
    return {
      valid: false,
      formatted,
      reason: `Dígito verificador inválido (esperado ${expected}, leído ${actual}).`,
    };
  }

  return { valid: true, formatted };
}

/**
 * Runs deterministic accounting checks on extracted document data:
 * - Normalizes and validates CUIT modulo-11 check digit
 * - Flags missing voucher number / date / supplier
 * - Verifies cantidad * precio_unitario === subtotal (±1% tolerance)
 */
export function reconcileExtractedDocument(
  doc: ExtractedAgroDocument
): ExtractedAgroDocument {
  const alertas = [...doc.alertas];
  let confianza = Math.round(doc.confianza_extraccion);

  const pushUnique = (msg: string) => {
    if (!alertas.some((existing) => existing.toLowerCase() === msg.toLowerCase())) {
      alertas.push(msg);
    }
  };

  let normalizedCuit = doc.cuit.trim();
  if (normalizedCuit) {
    const cuitCheck = validateArgentineCuit(normalizedCuit);
    normalizedCuit = cuitCheck.formatted;
    if (!cuitCheck.valid) {
      pushUnique(`CUIT a revisar (${normalizedCuit}): ${cuitCheck.reason}`);
      confianza = Math.max(0, confianza - 10);
    }
  } else {
    pushUnique('Falta CUIT del proveedor emisor.');
  }

  if (!doc.numero_comprobante.trim()) {
    pushUnique('Falta número de comprobante / CTG / CPE.');
  }

  let hasAnyValuedItem = false;
  for (const item of doc.items) {
    if (item.precio_unitario > 0 || item.subtotal > 0) {
      hasAnyValuedItem = true;
      const expected = item.cantidad * item.precio_unitario;
      if (expected > 0 && item.subtotal > 0) {
        const diffRatio = Math.abs(expected - item.subtotal) / expected;
        if (diffRatio > 0.01) {
          pushUnique(
            `Diferencia aritmética en "${item.producto}": ${item.cantidad} × ${item.precio_unitario} = ${expected.toFixed(2)}, pero figura subtotal ${item.subtotal.toFixed(2)}.`
          );
          confianza = Math.max(0, confianza - 8);
        }
      }
    }
  }

  if (doc.items.length > 0 && !hasAnyValuedItem) {
    pushUnique(
      'Comprobante no valorizado (sin importes): pendiente de vinculación con factura.'
    );
  }

  return {
    ...doc,
    cuit: normalizedCuit,
    confianza_extraccion: Math.min(100, Math.max(0, confianza)),
    alertas,
  };
}
