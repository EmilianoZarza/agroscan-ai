"use client";

import React, { useCallback, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  FileText,
  Leaf,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  DOCUMENT_TYPES,
  DocumentType,
  EditableAgroDocument,
  EditableLineItem,
  ExtractedAgroDocument,
  UNIT_TYPES,
  UnitType,
} from "@/types/agroscan";
import {
  EMPTY_AGRO_DOCUMENT,
  SAMPLE_AGRO_DOCUMENT,
} from "@/lib/sample-data";
import { buildErpPayload, downloadExcelCsv } from "@/lib/export-utils";
import { DemoDocumentPreview } from "@/components/DemoDocumentPreview";

type PreviewState =
  | { mode: "empty" }
  | { mode: "demo" }
  | {
      mode: "file";
      url: string;
      mimeType: string;
      fileName: string;
      fileSizeKb: number;
      base64Data: string;
    };

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export function AgroScanWorkspace() {
  const [doc, setDoc] = useState<EditableAgroDocument>(EMPTY_AGRO_DOCUMENT);
  const [hasExtractedData, setHasExtractedData] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ mode: "empty" });
  const [isDragging, setIsDragging] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [showJsonModal, setShowJsonModal] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const revokeCurrentPreviewUrl = useCallback((current: PreviewState) => {
    if (current.mode === "file" && current.url) {
      URL.revokeObjectURL(current.url);
    }
  }, []);

  const extractWithGemini = useCallback(
    async (base64Data: string, mimeType: string, fileName: string) => {
      setIsExtracting(true);
      setErrorMessage(null);

      try {
        const response = await fetch("/api/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ base64Data, mimeType, fileName }),
        });

        const payload = await response.json();

        if (!response.ok) {
          throw new Error(
            payload?.error ||
              "Error al analizar el documento en el servidor."
          );
        }

        const extracted = payload.data as ExtractedAgroDocument;

        setDoc({
          ...extracted,
          items: (extracted.items || []).map((item, idx) => ({
            ...item,
            id: `item-${Date.now()}-${idx}`,
          })),
        });
        setHasExtractedData(true);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Ocurrió un error inesperado al extraer los datos.";
        setErrorMessage(msg);
      } finally {
        setIsExtracting(false);
      }
    },
    []
  );

  const processSelectedFile = useCallback(
    (file: File) => {
      setErrorMessage(null);

      const allowedTypes = [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "application/pdf",
      ];

      if (!allowedTypes.includes(file.type.toLowerCase())) {
        setErrorMessage(
          "Formato de archivo inválido. Subí una imagen (JPG, PNG, WEBP) o un documento PDF."
        );
        return;
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        setErrorMessage(
          "El archivo supera el límite de 15 MB. Comprimí la imagen o el PDF antes de subirlo."
        );
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const reader = new FileReader();

      reader.onload = () => {
        const dataUrl = reader.result as string;
        setPreview((prev) => {
          revokeCurrentPreviewUrl(prev);
          return {
            mode: "file",
            url: objectUrl,
            mimeType: file.type.toLowerCase(),
            fileName: file.name,
            fileSizeKb: Math.round(file.size / 1024),
            base64Data: dataUrl,
          };
        });

        void extractWithGemini(dataUrl, file.type.toLowerCase(), file.name);
      };

      reader.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        setErrorMessage("No se pudo leer el archivo local seleccionado.");
      };

      reader.readAsDataURL(file);
    },
    [extractWithGemini, revokeCurrentPreviewUrl]
  );

  const handleLoadSample = () => {
    setErrorMessage(null);
    setIsExtracting(false);
    setPreview((prev) => {
      revokeCurrentPreviewUrl(prev);
      return { mode: "demo" };
    });
    // Clonación profunda para permitir edición libre en la demo
    setDoc({
      ...SAMPLE_AGRO_DOCUMENT,
      alertas: [...SAMPLE_AGRO_DOCUMENT.alertas],
      items: SAMPLE_AGRO_DOCUMENT.items.map((item) => ({ ...item })),
    });
    setHasExtractedData(true);
  };

  const handleReset = () => {
    setErrorMessage(null);
    setPreview((prev) => {
      revokeCurrentPreviewUrl(prev);
      return { mode: "empty" };
    });
    setDoc(EMPTY_AGRO_DOCUMENT);
    setHasExtractedData(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      processSelectedFile(droppedFile);
    }
  };

  const updateHeaderField = <K extends keyof EditableAgroDocument>(
    field: K,
    value: EditableAgroDocument[K]
  ) => {
    setDoc((prev) => ({ ...prev, [field]: value }));
    setHasExtractedData(true);
  };

  const updateLineItem = (
    id: string,
    field: keyof EditableLineItem,
    rawValue: string | number
  ) => {
    setDoc((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== id) return item;

        const updated = { ...item };

        if (field === "cantidad") {
          const cantidad = Number(rawValue) || 0;
          updated.cantidad = cantidad;
          updated.subtotal = Number(
            (cantidad * (Number(updated.precio_unitario) || 0)).toFixed(2)
          );
        } else if (field === "precio_unitario") {
          const precio = Number(rawValue) || 0;
          updated.precio_unitario = precio;
          updated.subtotal = Number(
            ((Number(updated.cantidad) || 0) * precio).toFixed(2)
          );
        } else if (field === "subtotal") {
          updated.subtotal = Number(rawValue) || 0;
        } else if (field === "unidad") {
          updated.unidad = rawValue as UnitType;
        } else if (field === "producto") {
          updated.producto = String(rawValue);
        } else if (field === "principio_activo_categoria") {
          updated.principio_activo_categoria = String(rawValue);
        }

        return updated;
      }),
    }));
    setHasExtractedData(true);
  };

  const handleAddItem = () => {
    const newItem: EditableLineItem = {
      id: `manual-${Date.now()}`,
      producto: "",
      principio_activo_categoria: "",
      cantidad: 1,
      unidad: "Litros",
      precio_unitario: 0,
      subtotal: 0,
    };
    setDoc((prev) => ({ ...prev, items: [...prev.items, newItem] }));
    setHasExtractedData(true);
  };

  const handleRemoveItem = (id: string) => {
    setDoc((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== id),
    }));
  };

  const handleCopyErpJson = async () => {
    const payload = buildErpPayload(doc);
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2500);
  };

  const totalGeneral = doc.items.reduce(
    (sum, item) => sum + (Number(item.subtotal) || 0),
    0
  );

  const confidenceBadgeStyle =
    doc.confianza_extraccion >= 85
      ? "bg-emerald-100 text-emerald-900 border-emerald-300"
      : doc.confianza_extraccion >= 60
        ? "bg-amber-100 text-amber-900 border-amber-300"
        : "bg-red-100 text-red-900 border-red-300";

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      {/* Barra Superior Corporativa AgTech */}
      <header className="sticky top-0 z-30 border-b border-emerald-900/40 bg-emerald-950 text-white shadow-sm">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-800 ring-1 ring-emerald-600/60">
              <Leaf className="h-5 w-5 text-emerald-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">
                  AgroScan AI
                </h1>
                <span className="rounded-full bg-emerald-800/90 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200 ring-1 ring-emerald-600/40">
                  AgTech Argentina
                </span>
              </div>
              <p className="text-xs text-emerald-200/80">
                Lector Inteligente de Remitos, Facturas de Agroquímicos, Vales
                de Gasoil y Cartas de Porte
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm ring-1 ring-emerald-500/40 transition hover:bg-emerald-600"
            >
              <Sparkles className="h-4 w-4 text-emerald-200" />
              Cargar Documento de Ejemplo
            </button>

            {(preview.mode !== "empty" || hasExtractedData) && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-800 bg-emerald-900/60 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-900"
              >
                <X className="h-3.5 w-3.5" />
                Limpiar
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Contenido Principal en 2 Paneles */}
      <main className="mx-auto grid w-full max-w-[1520px] flex-1 grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-12">
        {/* PANEL IZQUIERDO: Drag & Drop + Vista Previa */}
        <section className="flex flex-col gap-4 lg:col-span-5">
          <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  1. Documento Origen
                </h2>
                <p className="text-xs text-slate-500">
                  Subí una foto o escaneo (JPG, PNG, WEBP o PDF)
                </p>
              </div>

              {preview.mode === "file" && (
                <button
                  type="button"
                  disabled={isExtracting}
                  onClick={() =>
                    extractWithGemini(
                      preview.base64Data,
                      preview.mimeType,
                      preview.fileName
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isExtracting ? "animate-spin" : ""}`}
                  />
                  Reprocesar IA
                </button>
              )}
            </div>

            <div className="flex flex-1 flex-col gap-4 p-5">
              {/* Zona Drag & Drop */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`group relative flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition ${
                  isDragging
                    ? "border-emerald-700 bg-emerald-50/70"
                    : "border-slate-300 bg-slate-50/60 hover:border-emerald-700 hover:bg-emerald-50/30"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (selected) processSelectedFile(selected);
                  }}
                  className="hidden"
                />

                <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-900/10 text-emerald-900 transition group-hover:bg-emerald-900 group-hover:text-white">
                  <UploadCloud className="h-5 w-5" />
                </div>

                <p className="text-sm font-semibold text-slate-800">
                  Arrastrá y soltá el comprobante acá o{" "}
                  <span className="text-emerald-800 underline">
                    explorá tus archivos
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Soporta Remitos, Facturas AFIP/ARCA, Vales de Combustible y
                  Cartas de Porte (máx. 15 MB)
                </p>
              </div>

              {/* Mensaje de error si ocurre */}
              {errorMessage && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <div className="flex-1">
                    <p className="font-semibold">Error en la extracción</p>
                    <p className="mt-0.5">{errorMessage}</p>
                  </div>
                </div>
              )}

              {/* Contenedor de Vista Previa */}
              <div className="relative flex min-h-[380px] flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-100/80">
                {isExtracting && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-900/65 p-6 text-center text-white backdrop-blur-[2px]">
                    <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
                    <p className="mt-3 text-sm font-semibold">
                      Analizando comprobante agropecuario con Gemini AI...
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-slate-200">
                      Extrayendo CUIT, lote destino, unidades de campo y
                      verificando consistencia contable.
                    </p>
                  </div>
                )}

                {preview.mode === "empty" && (
                  <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                    <FileText className="h-12 w-12 text-slate-300" />
                    <p className="mt-3 text-sm font-medium text-slate-600">
                      Sin documento cargado
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-slate-500">
                      Subí un archivo real o probá una demostración inmediata en
                      vivo con datos simulados del agro argentino.
                    </p>
                    <button
                      type="button"
                      onClick={handleLoadSample}
                      className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                      Cargar Documento de Ejemplo
                    </button>
                  </div>
                )}

                {preview.mode === "demo" && (
                  <div className="flex flex-1 flex-col overflow-auto p-4">
                    <div className="mb-3 flex items-center justify-between rounded-lg bg-emerald-950/90 px-3 py-1.5 text-[11px] text-emerald-100">
                      <span className="font-medium">
                        Modo Demo Activo — Comprobante Simulado
                      </span>
                      <span className="font-mono text-emerald-300">
                        remito_agronomia_norte.pdf
                      </span>
                    </div>
                    <DemoDocumentPreview />
                  </div>
                )}

                {preview.mode === "file" && (
                  <div className="flex flex-1 flex-col">
                    <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-600">
                      <span className="truncate font-medium text-slate-800">
                        {preview.fileName}
                      </span>
                      <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500">
                        {preview.fileSizeKb} KB
                      </span>
                    </div>

                    {preview.mimeType === "application/pdf" ? (
                      <iframe
                        src={preview.url}
                        title="Vista previa PDF"
                        className="h-[480px] w-full flex-1 bg-white"
                      />
                    ) : (
                      <div className="flex flex-1 items-center justify-center overflow-auto p-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={preview.url}
                          alt={`Vista previa de ${preview.fileName}`}
                          className="max-h-[520px] w-auto rounded-lg object-contain shadow-sm"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* PANEL DERECHO: Validación Human-in-the-loop y Exportación */}
        <section className="flex flex-col gap-4 lg:col-span-7">
          <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
            {/* Encabezado Panel Derecho */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-emerald-800" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    2. Validación Contable (Human-in-the-loop)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Revisá y corregí cualquier campo antes de exportar a Excel o
                    a tu ERP
                  </p>
                </div>
              </div>

              {hasExtractedData && (
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${confidenceBadgeStyle}`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Confianza IA: {doc.confianza_extraccion}%
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-1 flex-col gap-5 p-5">
              {/* Alertas Contables detectadas por Gemini */}
              {doc.alertas.length > 0 && (
                <div className="rounded-xl border border-amber-300/90 bg-amber-50/90 p-3.5 text-xs text-amber-950">
                  <div className="flex items-center gap-2 font-semibold text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      Observaciones y Alertas de Auditoría ({doc.alertas.length}
                      )
                    </span>
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-6 text-amber-900/90">
                    {doc.alertas.map((alerta, index) => (
                      <li key={index}>{alerta}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Formulario de Cabecera del Comprobante */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tipo de Documento
                  </label>
                  <select
                    value={doc.tipo_documento}
                    onChange={(e) =>
                      updateHeaderField(
                        "tipo_documento",
                        e.target.value as DocumentType
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  >
                    {DOCUMENT_TYPES.map((tipo) => (
                      <option key={tipo} value={tipo}>
                        {tipo}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-1 lg:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Proveedor / Razón Social Emisor
                  </label>
                  <input
                    type="text"
                    value={doc.proveedor}
                    placeholder="Ej: Agronomía del Norte S.A."
                    onChange={(e) =>
                      updateHeaderField("proveedor", e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    CUIT Emisor
                  </label>
                  <input
                    type="text"
                    value={doc.cuit}
                    placeholder="30-00000000-0"
                    onChange={(e) => updateHeaderField("cuit", e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Fecha de Emisión
                  </label>
                  <input
                    type="date"
                    value={doc.fecha}
                    onChange={(e) => updateHeaderField("fecha", e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    N° de Comprobante / CPE
                  </label>
                  <input
                    type="text"
                    value={doc.numero_comprobante}
                    placeholder="R-0004-00018492"
                    onChange={(e) =>
                      updateHeaderField("numero_comprobante", e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Campo / Establecimiento / Lote Destino
                  </label>
                  <input
                    type="text"
                    value={doc.campo_lote_destino}
                    placeholder="Ej: Establecimiento La Esperanza — Lote 14 Norte (Pergamino)"
                    onChange={(e) =>
                      updateHeaderField("campo_lote_destino", e.target.value)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  />
                </div>
              </div>

              {/* Tabla Editable de Ítems */}
              <div className="flex flex-1 flex-col">
                <div className="mb-2.5 flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold tracking-wide text-slate-700 uppercase">
                      Detalle de Insumos / Mercadería ({doc.items.length})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-800/30 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Agregar Ítem
                  </button>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-800 text-[11px] font-semibold tracking-wide text-slate-100 uppercase">
                      <tr>
                        <th className="px-3 py-2.5">Producto</th>
                        <th className="px-3 py-2.5">
                          Principio Activo / Categoría
                        </th>
                        <th className="w-24 px-2.5 py-2.5 text-right">
                          Cantidad
                        </th>
                        <th className="w-32 px-2.5 py-2.5">Unidad</th>
                        <th className="w-32 px-2.5 py-2.5 text-right">
                          Precio Unit.
                        </th>
                        <th className="w-32 px-2.5 py-2.5 text-right">
                          Subtotal
                        </th>
                        <th className="w-10 px-2 py-2.5 text-center" />
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-200 bg-white">
                      {doc.items.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-8 text-center text-xs text-slate-500"
                          >
                            No hay ítems cargados todavía. Subí un documento,
                            cargá el ejemplo o hacé clic en{" "}
                            <span className="font-semibold text-emerald-900">
                              Agregar Ítem
                            </span>
                            .
                          </td>
                        </tr>
                      ) : (
                        doc.items.map((item) => (
                          <tr
                            key={item.id}
                            className="transition hover:bg-slate-50/90"
                          >
                            <td className="p-2">
                              <input
                                type="text"
                                value={item.producto}
                                placeholder="Nombre del insumo"
                                onChange={(e) =>
                                  updateLineItem(
                                    item.id,
                                    "producto",
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-emerald-700 focus:outline-none"
                              />
                            </td>

                            <td className="p-2">
                              <input
                                type="text"
                                value={item.principio_activo_categoria}
                                placeholder="Herbicida / Fertilizante / SENASA"
                                onChange={(e) =>
                                  updateLineItem(
                                    item.id,
                                    "principio_activo_categoria",
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-emerald-700 focus:outline-none"
                              />
                            </td>

                            <td className="p-2">
                              <input
                                type="number"
                                step="any"
                                value={item.cantidad}
                                onChange={(e) =>
                                  updateLineItem(
                                    item.id,
                                    "cantidad",
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                              />
                            </td>

                            <td className="p-2">
                              <select
                                value={item.unidad}
                                onChange={(e) =>
                                  updateLineItem(
                                    item.id,
                                    "unidad",
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-emerald-700 focus:outline-none"
                              >
                                {UNIT_TYPES.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="p-2">
                              <input
                                type="number"
                                step="any"
                                value={item.precio_unitario}
                                onChange={(e) =>
                                  updateLineItem(
                                    item.id,
                                    "precio_unitario",
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-right font-mono text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                              />
                            </td>

                            <td className="p-2">
                              <input
                                type="number"
                                step="any"
                                value={item.subtotal}
                                onChange={(e) =>
                                  updateLineItem(
                                    item.id,
                                    "subtotal",
                                    e.target.value
                                  )
                                }
                                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-right font-mono text-xs font-semibold text-emerald-950 focus:border-emerald-700 focus:bg-white focus:outline-none"
                              />
                            </td>

                            <td className="p-2 text-center">
                              <button
                                type="button"
                                title="Eliminar renglón"
                                onClick={() => handleRemoveItem(item.id)}
                                className="inline-flex cursor-pointer items-center justify-center rounded-md p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>

                    <tfoot className="border-t border-slate-200 bg-slate-50">
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-2.5 text-right text-xs font-semibold text-slate-600 uppercase"
                        >
                          Total Calculado del Comprobante
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-sm font-bold text-emerald-950">
                          $
                          {totalGeneral.toLocaleString("es-AR", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Barra Inferior de Acciones y Exportación */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setShowJsonModal((prev) => !prev)}
                  className="cursor-pointer text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-emerald-900"
                >
                  {showJsonModal
                    ? "Ocultar vista previa JSON ERP"
                    : "Ver estructura JSON ERP"}
                </button>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={doc.items.length === 0 && !doc.proveedor}
                    onClick={handleCopyErpJson}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {copiedJson ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-700" />
                        <span className="text-emerald-800">
                          ¡JSON Copiado al Portapapeles!
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-slate-600" />
                        Copiar JSON para ERP
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={doc.items.length === 0 && !doc.proveedor}
                    onClick={() => downloadExcelCsv(doc)}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-900 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-300" />
                    Exportar a CSV / Excel
                  </button>
                </div>
              </div>

              {/* Inspector JSON ERP desplegable */}
              {showJsonModal && (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-emerald-300">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      Payload estandarizado para sistemas ERP (Albor / Finnegans
                      / Calipso / SAP / Odoo)
                    </span>
                    <span className="font-mono">application/json</span>
                  </div>
                  <pre className="max-h-60 overflow-auto font-mono text-[11px] leading-relaxed">
                    {JSON.stringify(buildErpPayload(doc), null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
