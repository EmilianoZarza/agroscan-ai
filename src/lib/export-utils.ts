import * as XLSX from "xlsx";
import {
  CurrencyCode,
  EditableAgroDocument,
  ExtractedAgroDocument,
} from "@/types/agroscan";
import {
  extractPrimaryCategory,
  validateArgentineCuit,
} from "@/lib/validation";

function getDocumentTotal(doc: EditableAgroDocument): number {
  return Number(
    doc.items
      .reduce((acc, item) => acc + (Number(item.subtotal) || 0), 0)
      .toFixed(2)
  );
}

function getArsEquivalent(
  amount: number,
  currency: CurrencyCode,
  exchangeRate: number
): number {
  if (currency === "USD") {
    const tc = Number(exchangeRate) > 0 ? Number(exchangeRate) : 1;
    return Number((amount * tc).toFixed(2));
  }
  return Number((Number(amount) || 0).toFixed(2));
}

/**
 * Convierte el documento editable en un payload JSON limpio listo para integración ERP
 * (Albor, Finnegans, Calipso, SAP Business One, Odoo Agro).
 */
export function buildErpPayload(
  doc: EditableAgroDocument
): ExtractedAgroDocument & {
  cuit_valido_afip: boolean;
  total_calculado: number;
  total_equivalente_ars: number;
  exportado_en: string;
} {
  const cleanItems = doc.items.map(({ id: _id, ...rest }) => ({
    ...rest,
    cantidad: Number(rest.cantidad) || 0,
    precio_unitario: Number(rest.precio_unitario) || 0,
    subtotal: Number(rest.subtotal) || 0,
  }));

  const moneda: CurrencyCode = doc.moneda === "USD" ? "USD" : "ARS";
  const tipoCambio =
    moneda === "ARS"
      ? 1
      : Number(doc.tipo_cambio) > 0
        ? Number(doc.tipo_cambio)
        : 1;

  const totalCalculado = cleanItems.reduce(
    (acc, item) => acc + (Number(item.subtotal) || 0),
    0
  );

  const cuitCheck = validateArgentineCuit(doc.cuit);

  return {
    tipo_documento: doc.tipo_documento,
    proveedor: doc.proveedor.trim(),
    cuit: doc.cuit.trim(),
    cuit_valido_afip: cuitCheck.valid,
    fecha: doc.fecha,
    numero_comprobante: doc.numero_comprobante.trim(),
    campo_lote_destino: doc.campo_lote_destino.trim(),
    moneda,
    tipo_cambio: tipoCambio,
    condicion_pago: doc.condicion_pago || "No especificado",
    items: cleanItems,
    confianza_extraccion: doc.confianza_extraccion,
    alertas: doc.alertas,
    total_calculado: Number(totalCalculado.toFixed(2)),
    total_equivalente_ars: getArsEquivalent(totalCalculado, moneda, tipoCambio),
    exportado_en: new Date().toISOString(),
  };
}

/**
 * Genera el payload JSON consolidado para un lote de múltiples comprobantes.
 */
export function buildErpBatchPayload(docs: EditableAgroDocument[]) {
  const comprobantes = docs.map((doc) => buildErpPayload(doc));
  const totalLote = comprobantes.reduce(
    (acc, comp) => acc + comp.total_calculado,
    0
  );
  const totalArs = comprobantes
    .filter((c) => c.moneda === "ARS")
    .reduce((acc, c) => acc + c.total_calculado, 0);
  const totalUsd = comprobantes
    .filter((c) => c.moneda === "USD")
    .reduce((acc, c) => acc + c.total_calculado, 0);
  const totalEquivalenteArs = comprobantes.reduce(
    (acc, c) => acc + c.total_equivalente_ars,
    0
  );

  return {
    cantidad_comprobantes: comprobantes.length,
    total_lote: Number(totalLote.toFixed(2)),
    total_ars: Number(totalArs.toFixed(2)),
    total_usd: Number(totalUsd.toFixed(2)),
    total_equivalente_ars: Number(totalEquivalenteArs.toFixed(2)),
    exportado_en: new Date().toISOString(),
    comprobantes,
  };
}

function autoFitColumns(rows: Record<string, string | number>[]) {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    const maxLen = rows.reduce((max, row) => {
      const valueLen = String(row[key] ?? "").length;
      return Math.max(max, valueLen);
    }, key.length);
    return { wch: Math.min(Math.max(maxLen + 2, 12), 48) };
  });
}

/**
 * Genera y descarga un archivo Excel real (.xlsx) multi-hoja:
 *  1. "Resumen Comprobantes"
 *  2. "Detalle Insumos"
 *  3. "Por Campo y Lote"
 *  4. "Por Categoría"
 */
export function downloadExcelXlsx(
  input: EditableAgroDocument | EditableAgroDocument[]
): void {
  const docs = Array.isArray(input) ? input : [input];
  if (docs.length === 0) return;

  const workbook = XLSX.utils.book_new();

  // Hoja 1: Resumen Comprobantes
  const resumenRows = docs.map((doc) => {
    const moneda: CurrencyCode = doc.moneda === "USD" ? "USD" : "ARS";
    const tipoCambio =
      moneda === "ARS"
        ? 1
        : Number(doc.tipo_cambio) > 0
          ? Number(doc.tipo_cambio)
          : 1;
    const total = getDocumentTotal(doc);
    const cuitCheck = doc.cuit.trim()
      ? validateArgentineCuit(doc.cuit)
      : null;

    return {
      "Tipo Documento": doc.tipo_documento,
      Proveedor: doc.proveedor,
      CUIT: doc.cuit,
      "Estado CUIT AFIP":
        cuitCheck === null
          ? "Sin informar"
          : cuitCheck.valid
            ? "Válido"
            : "Inválido",
      Fecha: doc.fecha,
      "Nro Comprobante": doc.numero_comprobante,
      "Campo / Lote Destino": doc.campo_lote_destino || "Sin asignar",
      Moneda: moneda,
      "Tipo de Cambio": tipoCambio,
      "Condición de Pago": doc.condicion_pago || "No especificado",
      "Cant. Ítems": doc.items.length,
      "Total Original": total,
      "Total Equiv. ARS": getArsEquivalent(total, moneda, tipoCambio),
      "Confianza IA (%)": doc.confianza_extraccion,
      Alertas: doc.alertas.join(" | "),
    };
  });

  const wsResumen = XLSX.utils.json_to_sheet(resumenRows);
  wsResumen["!cols"] = autoFitColumns(resumenRows);
  XLSX.utils.book_append_sheet(workbook, wsResumen, "Resumen Comprobantes");

  // Hoja 2: Detalle Insumos
  const detalleRows = docs.flatMap((doc) => {
    const moneda: CurrencyCode = doc.moneda === "USD" ? "USD" : "ARS";
    const tipoCambio =
      moneda === "ARS"
        ? 1
        : Number(doc.tipo_cambio) > 0
          ? Number(doc.tipo_cambio)
          : 1;

    if (doc.items.length === 0) {
      return [
        {
          "Tipo Documento": doc.tipo_documento,
          Proveedor: doc.proveedor,
          CUIT: doc.cuit,
          Fecha: doc.fecha,
          "Nro Comprobante": doc.numero_comprobante,
          "Campo / Lote Destino": doc.campo_lote_destino || "Sin asignar",
          Moneda: moneda,
          "Tipo de Cambio": tipoCambio,
          "Condición de Pago": doc.condicion_pago || "No especificado",
          Categoría: "Sin ítems",
          Producto: "",
          "Principio Activo / Detalle": "",
          Cantidad: 0,
          Unidad: "Unidades",
          "Precio Unitario": 0,
          "Subtotal Original": 0,
          "Subtotal Equiv. ARS": 0,
        },
      ];
    }

    return doc.items.map((item) => {
      const subtotal = Number(item.subtotal) || 0;
      return {
        "Tipo Documento": doc.tipo_documento,
        Proveedor: doc.proveedor,
        CUIT: doc.cuit,
        Fecha: doc.fecha,
        "Nro Comprobante": doc.numero_comprobante,
        "Campo / Lote Destino": doc.campo_lote_destino || "Sin asignar",
        Moneda: moneda,
        "Tipo de Cambio": tipoCambio,
        "Condición de Pago": doc.condicion_pago || "No especificado",
        Categoría: extractPrimaryCategory(item.principio_activo_categoria),
        Producto: item.producto,
        "Principio Activo / Detalle": item.principio_activo_categoria,
        Cantidad: Number(item.cantidad) || 0,
        Unidad: item.unidad,
        "Precio Unitario": Number(item.precio_unitario) || 0,
        "Subtotal Original": subtotal,
        "Subtotal Equiv. ARS": getArsEquivalent(subtotal, moneda, tipoCambio),
      };
    });
  });

  const wsDetalle = XLSX.utils.json_to_sheet(detalleRows);
  wsDetalle["!cols"] = autoFitColumns(detalleRows);
  XLSX.utils.book_append_sheet(workbook, wsDetalle, "Detalle Insumos");

  // Hoja 3: Por Campo y Lote
  const byCampo = new Map<
    string,
    {
      comprobantes: number;
      items: number;
      totalArs: number;
      totalUsd: number;
      totalEquivArs: number;
    }
  >();

  for (const doc of docs) {
    const key = (doc.campo_lote_destino || "Sin asignar").trim();
    const moneda: CurrencyCode = doc.moneda === "USD" ? "USD" : "ARS";
    const tipoCambio =
      moneda === "ARS"
        ? 1
        : Number(doc.tipo_cambio) > 0
          ? Number(doc.tipo_cambio)
          : 1;
    const total = getDocumentTotal(doc);
    const current = byCampo.get(key) || {
      comprobantes: 0,
      items: 0,
      totalArs: 0,
      totalUsd: 0,
      totalEquivArs: 0,
    };

    current.comprobantes += 1;
    current.items += doc.items.length;
    if (moneda === "USD") current.totalUsd += total;
    else current.totalArs += total;
    current.totalEquivArs += getArsEquivalent(total, moneda, tipoCambio);
    byCampo.set(key, current);
  }

  const campoRows = Array.from(byCampo.entries()).map(([campo, stats]) => ({
    "Campo / Lote Destino": campo,
    Comprobantes: stats.comprobantes,
    "Cant. Ítems": stats.items,
    "Total ARS": Number(stats.totalArs.toFixed(2)),
    "Total USD": Number(stats.totalUsd.toFixed(2)),
    "Total Equiv. ARS": Number(stats.totalEquivArs.toFixed(2)),
  }));

  const wsCampo = XLSX.utils.json_to_sheet(campoRows);
  wsCampo["!cols"] = autoFitColumns(campoRows);
  XLSX.utils.book_append_sheet(workbook, wsCampo, "Por Campo y Lote");

  // Hoja 4: Por Categoría
  const byCategory = new Map<
    string,
    {
      items: number;
      totalArs: number;
      totalUsd: number;
      totalEquivArs: number;
    }
  >();

  for (const doc of docs) {
    const moneda: CurrencyCode = doc.moneda === "USD" ? "USD" : "ARS";
    const tipoCambio =
      moneda === "ARS"
        ? 1
        : Number(doc.tipo_cambio) > 0
          ? Number(doc.tipo_cambio)
          : 1;

    for (const item of doc.items) {
      const cat = extractPrimaryCategory(item.principio_activo_categoria);
      const sub = Number(item.subtotal) || 0;
      const current = byCategory.get(cat) || {
        items: 0,
        totalArs: 0,
        totalUsd: 0,
        totalEquivArs: 0,
      };
      current.items += 1;
      if (moneda === "USD") current.totalUsd += sub;
      else current.totalArs += sub;
      current.totalEquivArs += getArsEquivalent(sub, moneda, tipoCambio);
      byCategory.set(cat, current);
    }
  }

  const categoryRows =
    byCategory.size > 0
      ? Array.from(byCategory.entries()).map(([categoria, stats]) => ({
          Categoría: categoria,
          "Cant. Ítems": stats.items,
          "Total ARS": Number(stats.totalArs.toFixed(2)),
          "Total USD": Number(stats.totalUsd.toFixed(2)),
          "Total Equiv. ARS": Number(stats.totalEquivArs.toFixed(2)),
        }))
      : [
          {
            Categoría: "Sin ítems cargados",
            "Cant. Ítems": 0,
            "Total ARS": 0,
            "Total USD": 0,
            "Total Equiv. ARS": 0,
          },
        ];

  const wsCategoria = XLSX.utils.json_to_sheet(categoryRows);
  wsCategoria["!cols"] = autoFitColumns(categoryRows);
  XLSX.utils.book_append_sheet(workbook, wsCategoria, "Por Categoría");

  const today = new Date().toISOString().slice(0, 10);
  const fileName =
    docs.length === 1
      ? `agroscan_${(docs[0].numero_comprobante || "documento").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40)}.xlsx`
      : `agroscan_lote_${docs.length}_comprobantes_${today}.xlsx`;

  XLSX.writeFile(workbook, fileName);
}

export function escapeCsvCell(value: string | number): string {
  const text = String(value ?? "");
  if (/[;"\n\r,]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function documentToCsvRows(
  doc: EditableAgroDocument
): (string | number)[][] {
  if (doc.items.length === 0) {
    return [
      [
        doc.tipo_documento,
        doc.proveedor,
        doc.cuit,
        doc.fecha,
        doc.numero_comprobante,
        doc.campo_lote_destino,
        "",
        "",
        0,
        "Unidades",
        0,
        0,
        doc.confianza_extraccion,
      ],
    ];
  }

  return doc.items.map((item) => [
    doc.tipo_documento,
    doc.proveedor,
    doc.cuit,
    doc.fecha,
    doc.numero_comprobante,
    doc.campo_lote_destino,
    item.producto,
    item.principio_activo_categoria,
    item.cantidad,
    item.unidad,
    item.precio_unitario,
    item.subtotal,
    doc.confianza_extraccion,
  ]);
}

export const CSV_HEADERS = [
  "Tipo Documento",
  "Proveedor",
  "CUIT",
  "Fecha",
  "Nro Comprobante",
  "Campo / Lote Destino",
  "Producto",
  "Principio Activo / Categoria",
  "Cantidad",
  "Unidad",
  "Precio Unitario",
  "Subtotal",
  "Confianza IA (%)",
];

/**
 * Construye el contenido CSV con BOM UTF-8 y separador ';'
 * compatible con Microsoft Excel en configuración regional Argentina.
 */
export function buildCsvContent(
  input: EditableAgroDocument | EditableAgroDocument[]
): string {
  const docs = Array.isArray(input) ? input : [input];
  if (docs.length === 0) return "";

  const rows = docs.flatMap((doc) => documentToCsvRows(doc));

  return (
    "\uFEFF" +
    [CSV_HEADERS, ...rows]
      .map((row) => row.map((cell) => escapeCsvCell(cell)).join(";"))
      .join("\r\n")
  );
}

/**
 * Genera y descarga un archivo CSV con BOM UTF-8 y separador ';'
 * para apertura directa en Microsoft Excel en configuración regional Argentina.
 * Soporta tanto un comprobante individual como un lote de múltiples comprobantes.
 */
export function downloadExcelCsv(
  input: EditableAgroDocument | EditableAgroDocument[]
): void {
  const docs = Array.isArray(input) ? input : [input];
  if (docs.length === 0) return;

  const csvContent = buildCsvContent(docs);

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  let fileName: string;
  if (docs.length === 1) {
    const safeComprobante = (docs[0].numero_comprobante || "documento")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40);
    fileName = `agroscan_${safeComprobante}.csv`;
  } else {
    const today = new Date().toISOString().slice(0, 10);
    fileName = `agroscan_lote_${docs.length}_comprobantes_${today}.csv`;
  }

  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
