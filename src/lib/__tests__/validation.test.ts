import { describe, expect, it, vi } from 'vitest';
import {
  callNvidiaChat,
  DEFAULT_NVIDIA_MODEL,
  extractJsonFromText,
} from '@/lib/nvidia-client';
import {
  extractedDocumentSchema,
  reconcileExtractedDocument,
  validateArgentineCuit,
} from '@/lib/validation';

describe('validateArgentineCuit', () => {
  it('validates a legitimate Argentine CUIT (módulo 11)', () => {
    const result = validateArgentineCuit('33-69345023-9');
    expect(result.valid).toBe(true);
    expect(result.formatted).toBe('33-69345023-9');
  });

  it('normalizes unformatted valid CUIT digits', () => {
    const result = validateArgentineCuit('20123456786');
    expect(result.valid).toBe(true);
    expect(result.formatted).toBe('20-12345678-6');
  });

  it('rejects CUIT with wrong check digit', () => {
    const result = validateArgentineCuit('30-71040576-9');
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('Dígito verificador inválido');
  });

  it('rejects CUIT with wrong length', () => {
    const result = validateArgentineCuit('30-1234');
    expect(result.valid).toBe(false);
    expect(result.reason).toContain('11 dígitos');
  });
});

describe('reconcileExtractedDocument', () => {
  it('flags arithmetic mismatch and invalid CUIT while reducing confidence', () => {
    const parsed = extractedDocumentSchema.parse({
      tipo_documento: 'Factura de Agroquímicos',
      proveedor: 'Agronomía Test',
      cuit: '30-71040576-9',
      fecha: '2026-12-20',
      numero_comprobante: 'A-0001-00001234',
      campo_lote_destino: 'La Loma',
      items: [
        {
          producto: 'Glifosato 66%',
          principio_activo_categoria: 'Herbicida',
          cantidad: 100,
          unidad: 'Litros',
          precio_unitario: 4.5,
          subtotal: 500, // should be 450
        },
      ],
      confianza_extraccion: 95,
      alertas: [],
    });

    const reconciled = reconcileExtractedDocument(parsed);
    expect(reconciled.confianza_extraccion).toBeLessThan(95);
    expect(reconciled.alertas.some((a) => a.includes('CUIT'))).toBe(true);
    expect(reconciled.alertas.some((a) => a.includes('Diferencia aritmética'))).toBe(true);
  });

  it('flags unvalued remito cleanly', () => {
    const parsed = extractedDocumentSchema.parse({
      tipo_documento: 'Remito de Insumos',
      proveedor: 'Coop',
      cuit: '20-12345678-6',
      fecha: '2026-12-20',
      numero_comprobante: 'R-0001-00009999',
      campo_lote_destino: 'Lote 4',
      items: [
        {
          producto: 'Atrazina',
          principio_activo_categoria: 'Herbicida',
          cantidad: 20,
          unidad: 'Litros',
          precio_unitario: 0,
          subtotal: 0,
        },
      ],
      confianza_extraccion: 92,
      alertas: [],
    });

    const reconciled = reconcileExtractedDocument(parsed);
    expect(reconciled.alertas.some((a) => a.includes('no valorizado'))).toBe(true);
  });
});

describe('agroscan NVIDIA NIM client (mocked)', () => {
  it('strips think tags and extracts JSON cleanly', () => {
    expect(
      extractJsonFromText('<think>reading</think>```json\n{"ok":true}\n```')
    ).toBe('{"ok":true}');
  });

  it('calls Nemotron 3.5 Super VL by default', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
        { status: 200 }
      )
    );
    const res = await callNvidiaChat({
      apiKey: 'nvapi-test',
      messages: [{ role: 'user', content: 'extract' }],
      fetchFn: mockFetch,
    });
    expect(res.modelUsed).toBe(DEFAULT_NVIDIA_MODEL);
    expect(res.content).toBe('{"ok":true}');
  });
});
