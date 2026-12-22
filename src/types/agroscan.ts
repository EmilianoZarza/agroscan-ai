export const DOCUMENT_TYPES = [
  "Remito de Insumos",
  "Factura de Agroquímicos",
  "Vale de Combustible",
  "Carta de Porte",
  "Otro",
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const UNIT_TYPES = [
  "Litros",
  "Kg",
  "Bolsas",
  "Toneladas",
  "Unidades",
] as const;

export type UnitType = (typeof UNIT_TYPES)[number];

export const CURRENCIES = ["ARS", "USD"] as const;

export type CurrencyCode = (typeof CURRENCIES)[number];

export const PAYMENT_CONDITIONS = [
  "Cuenta Corriente",
  "Contado",
  "Canje Cosecha",
  "Cheque / E-Cheq",
  "Tarjeta Agro",
  "No especificado",
] as const;

export type PaymentCondition = (typeof PAYMENT_CONDITIONS)[number];

export interface ExtractedLineItem {
  producto: string;
  principio_activo_categoria: string;
  cantidad: number;
  unidad: UnitType;
  precio_unitario: number;
  subtotal: number;
}

export interface EditableLineItem extends ExtractedLineItem {
  id: string;
}

export interface ExtractedAgroDocument {
  tipo_documento: DocumentType;
  proveedor: string;
  cuit: string;
  fecha: string;
  numero_comprobante: string;
  campo_lote_destino: string;
  moneda?: CurrencyCode;
  tipo_cambio?: number;
  condicion_pago?: PaymentCondition;
  items: ExtractedLineItem[];
  confianza_extraccion: number;
  alertas: string[];
}

export interface EditableAgroDocument
  extends Omit<ExtractedAgroDocument, "items"> {
  items: EditableLineItem[];
}

export interface BatchDocumentEntry {
  id: string;
  sourceName: string;
  addedAt: string;
  document: EditableAgroDocument;
}
