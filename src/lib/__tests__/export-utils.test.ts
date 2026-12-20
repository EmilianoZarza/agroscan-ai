import { describe, expect, it } from "vitest";
import {
  CSV_HEADERS,
  buildCsvContent,
  buildErpBatchPayload,
  buildErpPayload,
  documentToCsvRows,
  escapeCsvCell,
} from "@/lib/export-utils";
import type { EditableAgroDocument } from "@/types/agroscan";

function makeDoc(
  overrides: Partial<EditableAgroDocument> = {}
): EditableAgroDocument {
  return {
    tipo_documento: "Remito de Insumos",
    proveedor: "  Agronomía del Norte S.A.  ",
    cuit: " 30-71234567-8 ",
    fecha: "2026-11-15",
    numero_comprobante: " 0001-00004521 ",
    campo_lote_destino: " Estancia La Esperanza - Lote 4 ",
    items: [
      {
        id: "item-1",
        producto: "Glifosato Full II",
        principio_activo_categoria: "Herbicida",
        cantidad: 20,
        unidad: "Litros",
        precio_unitario: 6.5,
        subtotal: 130.126,
      },
      {
        id: "item-2",
        producto: "Urea Granulada",
        principio_activo_categoria: "Fertilizante",
        cantidad: 10,
        unidad: "Bolsas",
        precio_unitario: 25.1,
        subtotal: 251,
      },
    ],
    confianza_extraccion: 96,
    alertas: ["Verificar imputación de lote"],
    ...overrides,
  };
}

describe("buildErpPayload", () => {
  it("strips internal item ids and trims header fields", () => {
    const payload = buildErpPayload(makeDoc());

    expect(payload.proveedor).toBe("Agronomía del Norte S.A.");
    expect(payload.cuit).toBe("30-71234567-8");
    expect(payload.numero_comprobante).toBe("0001-00004521");
    expect(payload.campo_lote_destino).toBe("Estancia La Esperanza - Lote 4");
    expect(payload.items).toHaveLength(2);
    expect("id" in payload.items[0]).toBe(false);
    expect(payload.exportado_en).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("calculates and rounds total_calculado to 2 decimals", () => {
    const payload = buildErpPayload(makeDoc());
    expect(payload.total_calculado).toBe(381.13);
  });

  it("coerces invalid numeric values to 0", () => {
    const payload = buildErpPayload(
      makeDoc({
        items: [
          {
            id: "bad-1",
            producto: "Test",
            principio_activo_categoria: "Otro",
            cantidad: Number.NaN,
            unidad: "Unidades",
            precio_unitario: "abc" as unknown as number,
            subtotal: undefined as unknown as number,
          },
        ],
      })
    );

    expect(payload.items[0].cantidad).toBe(0);
    expect(payload.items[0].precio_unitario).toBe(0);
    expect(payload.items[0].subtotal).toBe(0);
    expect(payload.total_calculado).toBe(0);
  });

  it("handles empty items array", () => {
    const payload = buildErpPayload(makeDoc({ items: [] }));
    expect(payload.items).toEqual([]);
    expect(payload.total_calculado).toBe(0);
  });
});

describe("buildErpBatchPayload", () => {
  it("consolidates multiple documents and sums total_lote", () => {
    const batch = buildErpBatchPayload([
      makeDoc(),
      makeDoc({
        items: [
          {
            id: "item-3",
            producto: "Gasoil Grado 3",
            principio_activo_categoria: "Combustible",
            cantidad: 100,
            unidad: "Litros",
            precio_unitario: 1.2,
            subtotal: 120.334,
          },
        ],
      }),
    ]);

    expect(batch.cantidad_comprobantes).toBe(2);
    expect(batch.comprobantes).toHaveLength(2);
    expect(batch.total_lote).toBe(501.46);
  });

  it("returns zeroed summary for an empty batch", () => {
    const batch = buildErpBatchPayload([]);
    expect(batch.cantidad_comprobantes).toBe(0);
    expect(batch.total_lote).toBe(0);
    expect(batch.comprobantes).toEqual([]);
  });
});

describe("escapeCsvCell", () => {
  it("leaves plain text and numbers untouched", () => {
    expect(escapeCsvCell("Remito")).toBe("Remito");
    expect(escapeCsvCell(123.45)).toBe("123.45");
  });

  it("quotes cells containing semicolons, commas, or newlines", () => {
    expect(escapeCsvCell("A;B")).toBe('"A;B"');
    expect(escapeCsvCell("Lote 1, Norte")).toBe('"Lote 1, Norte"');
    expect(escapeCsvCell("Linea 1\nLinea 2")).toBe('"Linea 1\nLinea 2"');
  });

  it("doubles internal double quotes", () => {
    expect(escapeCsvCell('Insumo "Premium"')).toBe('"Insumo ""Premium"""');
  });
});

describe("documentToCsvRows & buildCsvContent", () => {
  it("creates one fallback row when document has no items", () => {
    const rows = documentToCsvRows(makeDoc({ items: [] }));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveLength(CSV_HEADERS.length);
    expect(rows[0][6]).toBe("");
    expect(rows[0][8]).toBe(0);
    expect(rows[0][9]).toBe("Unidades");
  });

  it("creates one row per item matching header length", () => {
    const rows = documentToCsvRows(makeDoc());
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toHaveLength(CSV_HEADERS.length);
    }
    expect(rows[0][6]).toBe("Glifosato Full II");
    expect(rows[1][6]).toBe("Urea Granulada");
  });

  it("adds UTF-8 BOM, semicolon delimiter, and CRLF endings for Excel AR", () => {
    const csv = buildCsvContent(makeDoc());
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(CSV_HEADERS.join(";"));
  });

  it("returns empty string for empty array input", () => {
    expect(buildCsvContent([])).toBe("");
  });
});
