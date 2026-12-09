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

function escapeCsvCell(value: string | number): string {
  const text = String(value ?? "");
  if (/[;"\n\r,]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Genera y descarga un archivo CSV con BOM UTF-8 y separador ';'
 * para apertura directa en Microsoft Excel en configuración regional Argentina.
 */
export function downloadExcelCsv(doc: EditableAgroDocument): void {
  const headers = [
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

  const rows =
    doc.items.length > 0
      ? doc.items.map((item) => [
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
        ])
      : [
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

  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map((cell) => escapeCsvCell(cell)).join(";"))
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const safeComprobante = (doc.numero_comprobante || "documento")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 40);

  const link = document.createElement("a");
  link.href = url;
  link.download = `agroscan_${safeComprobante}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
