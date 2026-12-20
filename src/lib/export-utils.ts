import { EditableAgroDocument, ExtractedAgroDocument } from "@/types/agroscan";

/**
 * Convierte el documento editable en un payload JSON limpio listo para integración ERP
 * (Albor, Finnegans, Calipso, SAP Business One, Odoo Agro).
 */
export function buildErpPayload(doc: EditableAgroDocument): ExtractedAgroDocument & {
  total_calculado: number;
  exportado_en: string;
} {
  const cleanItems = doc.items.map(({ id: _id, ...rest }) => ({
    ...rest,
    cantidad: Number(rest.cantidad) || 0,
    precio_unitario: Number(rest.precio_unitario) || 0,
    subtotal: Number(rest.subtotal) || 0,
  }));

  const totalCalculado = cleanItems.reduce(
    (acc, item) => acc + (Number(item.subtotal) || 0),
    0
  );

  return {
    tipo_documento: doc.tipo_documento,
    proveedor: doc.proveedor.trim(),
    cuit: doc.cuit.trim(),
    fecha: doc.fecha,
    numero_comprobante: doc.numero_comprobante.trim(),
    campo_lote_destino: doc.campo_lote_destino.trim(),
    items: cleanItems,
    confianza_extraccion: doc.confianza_extraccion,
    alertas: doc.alertas,
    total_calculado: Number(totalCalculado.toFixed(2)),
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

  return {
    cantidad_comprobantes: comprobantes.length,
    total_lote: Number(totalLote.toFixed(2)),
    exportado_en: new Date().toISOString(),
    comprobantes,
  };
}

export function escapeCsvCell(value: string | number): string {
  const text = String(value ?? "");
  if (/[;"\n\r,]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function documentToCsvRows(doc: EditableAgroDocument): (string | number)[][] {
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
