import { EditableAgroDocument } from "@/types/agroscan";

export const SAMPLE_AGRO_DOCUMENT: EditableAgroDocument = {
  tipo_documento: "Remito de Insumos",
  proveedor: "Agronomía del Norte S.A.",
  cuit: "30-71482910-2",
  fecha: "2026-12-09",
  numero_comprobante: "R-0004-00018492",
  campo_lote_destino: "Est. La Esperanza — Lote 14 Norte (Pergamino, Bs. As.)",
  moneda: "ARS",
  tipo_cambio: 1,
  condicion_pago: "Canje Cosecha",
  confianza_extraccion: 96,
  alertas: [
    "Remito valorizado en ARS: verificar condición de pago a cosecha (Canje Soja Mayo) en orden de compra asociada.",
    "Controlar número de lote SENASA del Glifosato al ingreso en galpón de fitosanitarios.",
  ],
  items: [
    {
      id: "demo-item-1",
      producto: "Glifosato Full II 66.2% SL (Bidón x 20 L)",
      principio_activo_categoria:
        "Herbicida / Glifosato Sal Potásica (SENASA #34.812)",
      cantidad: 240,
      unidad: "Litros",
      precio_unitario: 7850,
      subtotal: 1884000,
    },
    {
      id: "demo-item-2",
      producto: "Urea Granulada 46-0-0 Granel",
      principio_activo_categoria: "Fertilizante Nitrogenado",
      cantidad: 8500,
      unidad: "Kg",
      precio_unitario: 820,
      subtotal: 6970000,
    },
    {
      id: "demo-item-3",
      producto: "Gasoil Grado 3 Agro (Entrega Cisterna)",
      principio_activo_categoria: "Combustible / Gasoil Ultra Bajo Azufre",
      cantidad: 1500,
      unidad: "Litros",
      precio_unitario: 1290,
      subtotal: 1935000,
    },
    {
      id: "demo-item-4",
      producto: "Semilla Maíz Híbrido DK 72-10 VT3Pro",
      principio_activo_categoria: "Semillas Fiscalizadas (80.000 sem/bolsa)",
      cantidad: 18,
      unidad: "Bolsas",
      precio_unitario: 195000,
      subtotal: 3510000,
    },
  ],
};

export const EMPTY_AGRO_DOCUMENT: EditableAgroDocument = {
  tipo_documento: "Remito de Insumos",
  proveedor: "",
  cuit: "",
  fecha: "",
  numero_comprobante: "",
  campo_lote_destino: "",
  moneda: "ARS",
  tipo_cambio: 1,
  condicion_pago: "Cuenta Corriente",
  confianza_extraccion: 0,
  alertas: [],
  items: [],
};
