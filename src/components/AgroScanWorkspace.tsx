"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Layers,
  Leaf,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  BatchDocumentEntry,
  CURRENCIES,
  CurrencyCode,
  DOCUMENT_TYPES,
  DocumentType,
  EditableAgroDocument,
  EditableLineItem,
  ExtractedAgroDocument,
  PAYMENT_CONDITIONS,
  PaymentCondition,
  UNIT_TYPES,
  UnitType,
} from "@/types/agroscan";
import {
  EMPTY_AGRO_DOCUMENT,
  SAMPLE_AGRO_DOCUMENT,
} from "@/lib/sample-data";
import {
  buildErpBatchPayload,
  buildErpPayload,
  downloadExcelCsv,
  downloadExcelXlsx,
} from "@/lib/export-utils";
import { DemoDocumentPreview } from "@/components/DemoDocumentPreview";
import {
  findDuplicateEntries,
  findInternalBatchDuplicateIds,
  formatMoney,
  validateArgentineCuit,
} from "@/lib/validation";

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
const BATCH_STORAGE_KEY = "agroscan_batch_v1";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

function normalizeStoredDocument(
  raw: Partial<EditableAgroDocument>
): EditableAgroDocument {
  const moneda: CurrencyCode = raw.moneda === "USD" ? "USD" : "ARS";
  const tipo_cambio =
    moneda === "ARS"
      ? 1
      : Number(raw.tipo_cambio) > 0
        ? Number(raw.tipo_cambio)
        : 1;

  return {
    tipo_documento: raw.tipo_documento || "Remito de Insumos",
    proveedor: raw.proveedor || "",
    cuit: raw.cuit || "",
    fecha: raw.fecha || "",
    numero_comprobante: raw.numero_comprobante || "",
    campo_lote_destino: raw.campo_lote_destino || "",
    moneda,
    tipo_cambio,
    condicion_pago: raw.condicion_pago || "No especificado",
    confianza_extraccion: Number(raw.confianza_extraccion) || 0,
    alertas: Array.isArray(raw.alertas) ? [...raw.alertas] : [],
    items: Array.isArray(raw.items)
      ? raw.items.map((item) => ({ ...item }))
      : [],
  };
}

function cloneDocument(doc: EditableAgroDocument): EditableAgroDocument {
  return normalizeStoredDocument(doc);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () =>
      reject(new Error(`No se pudo leer el archivo ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export function AgroScanWorkspace() {
  const [doc, setDoc] = useState<EditableAgroDocument>(EMPTY_AGRO_DOCUMENT);
  const [hasExtractedData, setHasExtractedData] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ mode: "empty" });
  const [isDragging, setIsDragging] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [showJsonModal, setShowJsonModal] = useState(false);

  // Lote acumulado para descargar en un solo Excel cuando el usuario quiera
  const [batchDocs, setBatchDocs] = useState<BatchDocumentEntry[]>([]);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Hidratar lote desde localStorage (compatible con registros anteriores)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(BATCH_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as BatchDocumentEntry[];
        if (Array.isArray(parsed)) {
          setBatchDocs(
            parsed.map((entry) => ({
              ...entry,
              document: normalizeStoredDocument(entry.document),
            }))
          );
        }
      }
    } catch {
      // Ignorar si localStorage no está disponible o corrupto
    }
  }, []);

  // Persistir lote en localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(BATCH_STORAGE_KEY, JSON.stringify(batchDocs));
    } catch {
      // Ignorar errores de cuota de almacenamiento
    }
  }, [batchDocs]);

  const revokeCurrentPreviewUrl = useCallback((current: PreviewState) => {
    if (current.mode === "file" && current.url) {
      URL.revokeObjectURL(current.url);
    }
  }, []);

  const showTemporaryBatchFeedback = useCallback((message: string) => {
    setBatchFeedback(message);
    setTimeout(() => {
      setBatchFeedback((prev) => (prev === message ? null : prev));
    }, 4000);
  }, []);

  const callExtractApi = useCallback(
    async (
      base64Data: string,
      mimeType: string,
      fileName: string
    ): Promise<EditableAgroDocument> => {
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base64Data, mimeType, fileName }),
      });

      const payload = await response.json();

      if (!response.ok) {
        throw new Error(
          payload?.error || "Error al analizar el documento en el servidor."
        );
      }

      const extracted = payload.data as ExtractedAgroDocument;

      return normalizeStoredDocument({
        ...extracted,
        items: (extracted.items || []).map((item, idx) => ({
          ...item,
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${idx}`,
        })),
      });
    },
    []
  );

  const extractSingleWithAi = useCallback(
    async (base64Data: string, mimeType: string, fileName: string) => {
      setIsExtracting(true);
      setErrorMessage(null);
      setActiveBatchId(null);

      try {
        const editableDoc = await callExtractApi(
          base64Data,
          mimeType,
          fileName
        );
        setDoc(editableDoc);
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
    [callExtractApi]
  );

  const processFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setErrorMessage(null);

      for (const file of files) {
        if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
          setErrorMessage(
            `El archivo "${file.name}" tiene un formato inválido. Subí una imagen JPG, PNG o WEBP.`
          );
          return;
        }
        if (file.size > MAX_FILE_SIZE_BYTES) {
          setErrorMessage(
            `El archivo "${file.name}" supera el límite de 15 MB.`
          );
          return;
        }
      }

      // Flujo individual: previsualizar y cargar en el editor para validación
      if (files.length === 1) {
        const file = files[0];
        const objectUrl = URL.createObjectURL(file);
        try {
          const dataUrl = await readFileAsDataUrl(file);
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
          await extractSingleWithAi(dataUrl, file.type.toLowerCase(), file.name);
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          setErrorMessage(
            err instanceof Error
              ? err.message
              : "No se pudo leer el archivo local seleccionado."
          );
        }
        return;
      }

      // Flujo múltiple: extrae secuencialmente y agrega todos al Lote Excel
      setIsExtracting(true);
      setActiveBatchId(null);
      const newEntries: BatchDocumentEntry[] = [];
      let lastExtracted: EditableAgroDocument | null = null;

      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          setBulkProgress({
            current: i + 1,
            total: files.length,
            fileName: file.name,
          });

          const dataUrl = await readFileAsDataUrl(file);
          const mimeType = file.type.toLowerCase();

          if (i === files.length - 1) {
            const objectUrl = URL.createObjectURL(file);
            setPreview((prev) => {
              revokeCurrentPreviewUrl(prev);
              return {
                mode: "file",
                url: objectUrl,
                mimeType,
                fileName: file.name,
                fileSizeKb: Math.round(file.size / 1024),
                base64Data: dataUrl,
              };
            });
          }

          const extractedDoc = await callExtractApi(
            dataUrl,
            mimeType,
            file.name
          );
          lastExtracted = extractedDoc;

          newEntries.push({
            id: `batch-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            sourceName: file.name,
            addedAt: new Date().toISOString(),
            document: cloneDocument(extractedDoc),
          });
        }

        if (newEntries.length > 0) {
          setBatchDocs((prev) => [...prev, ...newEntries]);
          showTemporaryBatchFeedback(
            `¡Se agregaron ${newEntries.length} comprobantes al Lote Excel!`
          );
        }

        if (lastExtracted) {
          setDoc(lastExtracted);
          setHasExtractedData(true);
          if (newEntries.length > 0) {
            setActiveBatchId(newEntries[newEntries.length - 1].id);
          }
        }
      } catch (err) {
        if (newEntries.length > 0) {
          setBatchDocs((prev) => [...prev, ...newEntries]);
        }
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "Ocurrió un error al procesar alguno de los archivos."
        );
      } finally {
        setIsExtracting(false);
        setBulkProgress(null);
      }
    },
    [
      callExtractApi,
      extractSingleWithAi,
      revokeCurrentPreviewUrl,
      showTemporaryBatchFeedback,
    ]
  );

  const handleLoadSample = () => {
    setErrorMessage(null);
    setIsExtracting(false);
    setActiveBatchId(null);
    setPreview((prev) => {
      revokeCurrentPreviewUrl(prev);
      return { mode: "demo" };
    });
    setDoc(cloneDocument(SAMPLE_AGRO_DOCUMENT));
    setHasExtractedData(true);
  };

  const handleResetEditor = () => {
    setErrorMessage(null);
    setActiveBatchId(null);
    setPreview((prev) => {
      revokeCurrentPreviewUrl(prev);
      return { mode: "empty" };
    });
    setDoc(EMPTY_AGRO_DOCUMENT);
    setHasExtractedData(false);
    setShowJsonModal(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (event.dataTransfer.files?.length > 0) {
      void processFiles(event.dataTransfer.files);
    }
  };

  const updateHeaderField = <K extends keyof EditableAgroDocument>(
    field: K,
    value: EditableAgroDocument[K]
  ) => {
    setDoc((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "moneda" && value === "ARS") {
        next.tipo_cambio = 1;
      }
      return next;
    });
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

  // Guardar o actualizar el comprobante actual en el Lote Excel
  const handleSaveToBatch = () => {
    const sourceName =
      preview.mode === "file"
        ? preview.fileName
        : preview.mode === "demo"
          ? "remito_ejemplo_agronomia_norte.jpg"
          : doc.numero_comprobante || "Carga manual";

    if (activeBatchId) {
      setBatchDocs((prev) =>
        prev.map((entry) =>
          entry.id === activeBatchId
            ? { ...entry, document: cloneDocument(doc) }
            : entry
        )
      );
      showTemporaryBatchFeedback(
        "Comprobante actualizado en el Lote Excel."
      );
      return;
    }

    const newId = `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newEntry: BatchDocumentEntry = {
      id: newId,
      sourceName,
      addedAt: new Date().toISOString(),
      document: cloneDocument(doc),
    };

    setBatchDocs((prev) => [...prev, newEntry]);
    setActiveBatchId(newId);
    showTemporaryBatchFeedback(
      "¡Comprobante agregado al Lote Excel! Podés cargar otro o descargar el .xlsx cuando quieras."
    );
  };

  const handleSelectBatchEntry = (entry: BatchDocumentEntry) => {
    setErrorMessage(null);
    setDoc(cloneDocument(entry.document));
    setActiveBatchId(entry.id);
    setHasExtractedData(true);
  };

  const handleRemoveBatchEntry = (id: string) => {
    setBatchDocs((prev) => prev.filter((entry) => entry.id !== id));
    if (activeBatchId === id) {
      setActiveBatchId(null);
    }
  };

  const handleClearBatch = () => {
    setBatchDocs([]);
    setActiveBatchId(null);
  };

  const handleDownloadXlsx = () => {
    if (batchDocs.length > 0) {
      downloadExcelXlsx(batchDocs.map((entry) => entry.document));
      return;
    }
    downloadExcelXlsx(doc);
  };

  const handleDownloadCsv = () => {
    if (batchDocs.length > 0) {
      downloadExcelCsv(batchDocs.map((entry) => entry.document));
      return;
    }
    downloadExcelCsv(doc);
  };

  const handleCopyErpJson = async () => {
    const payload =
      batchDocs.length > 0
        ? buildErpBatchPayload(batchDocs.map((entry) => entry.document))
        : buildErpPayload(doc);
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2500);
  };

  // Validaciones en vivo
  const cuitCheck = useMemo(
    () => (doc.cuit.trim() ? validateArgentineCuit(doc.cuit) : null),
    [doc.cuit]
  );

  const currentDocDuplicates = useMemo(
    () => findDuplicateEntries(doc, batchDocs, activeBatchId),
    [doc, batchDocs, activeBatchId]
  );

  const internalDuplicateIds = useMemo(
    () => findInternalBatchDuplicateIds(batchDocs),
    [batchDocs]
  );

  const activeCurrency: CurrencyCode = doc.moneda === "USD" ? "USD" : "ARS";
  const activeExchangeRate =
    activeCurrency === "USD" && Number(doc.tipo_cambio) > 0
      ? Number(doc.tipo_cambio)
      : 1;

  // Totales del documento activo
  const totalGeneral = doc.items.reduce(
    (sum, item) => sum + (Number(item.subtotal) || 0),
    0
  );
  const totalEquivalenteArs =
    activeCurrency === "USD" ? totalGeneral * activeExchangeRate : totalGeneral;

  // Totales separados por moneda en el lote
  const batchStats = useMemo(() => {
    let items = 0;
    let totalArs = 0;
    let totalUsd = 0;
    let totalEquivArs = 0;

    for (const entry of batchDocs) {
      const d = entry.document;
      items += d.items.length;
      const docTotal = d.items.reduce(
        (sum, item) => sum + (Number(item.subtotal) || 0),
        0
      );
      if (d.moneda === "USD") {
        totalUsd += docTotal;
        const tc = Number(d.tipo_cambio) > 0 ? Number(d.tipo_cambio) : 1;
        totalEquivArs += docTotal * tc;
      } else {
        totalArs += docTotal;
        totalEquivArs += docTotal;
      }
    }

    return { items, totalArs, totalUsd, totalEquivArs };
  }, [batchDocs]);

  const hasCurrentDocContent = doc.items.length > 0 || Boolean(doc.proveedor);
  const canDownloadExcel = batchDocs.length > 0 || hasCurrentDocContent;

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
        <div className="mx-auto flex max-w-[1520px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-800 ring-1 ring-emerald-600/60">
              <Leaf className="h-5 w-5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-bold tracking-tight text-white sm:text-lg">
                  AgroScan AI
                </h1>
                <span className="hidden rounded-full bg-emerald-800/90 px-2.5 py-0.5 text-[10px] font-medium text-emerald-200 ring-1 ring-emerald-600/40 sm:inline-flex">
                  NVIDIA Super VL
                </span>
              </div>
              <p className="hidden truncate text-xs text-emerald-200/80 sm:block">
                Lector inteligente de remitos, facturas, vales y cartas de porte
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {batchDocs.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadXlsx}
                className="hidden cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-emerald-950 shadow-sm transition hover:bg-emerald-400 md:inline-flex"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel ({batchDocs.length})
              </button>
            )}

            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white shadow-sm ring-1 ring-emerald-500/40 transition hover:bg-emerald-600"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-200" />
              <span className="hidden sm:inline">Cargar Ejemplo</span>
              <span className="sm:hidden">Ejemplo</span>
            </button>

            {(preview.mode !== "empty" || hasExtractedData) && (
              <button
                type="button"
                onClick={handleResetEditor}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-800 bg-emerald-900/60 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-900"
              >
                <X className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Panel de Lote Acumulado para Excel */}
      {batchDocs.length > 0 && (
        <div className="border-b border-emerald-200 bg-emerald-50/90">
          <div className="mx-auto flex max-w-[1520px] flex-col gap-3 px-4 py-3.5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-900 text-emerald-200">
                  <Layers className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xs font-bold tracking-wide text-emerald-950 uppercase">
                      Lote Acumulado ({batchDocs.length}{" "}
                      {batchDocs.length === 1 ? "comprobante" : "comprobantes"}{" "}
                      • {batchStats.items}{" "}
                      {batchStats.items === 1 ? "ítem" : "ítems"})
                    </h2>
                    {internalDuplicateIds.size > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800 ring-1 ring-red-300">
                        <ShieldAlert className="h-3 w-3" />
                        Hay comprobantes duplicados en el lote
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-emerald-800">
                    {batchStats.totalArs > 0 && (
                      <>
                        ARS:{" "}
                        <span className="font-mono font-bold">
                          {formatMoney(batchStats.totalArs, "ARS")}
                        </span>
                      </>
                    )}
                    {batchStats.totalArs > 0 && batchStats.totalUsd > 0 && " • "}
                    {batchStats.totalUsd > 0 && (
                      <>
                        USD:{" "}
                        <span className="font-mono font-bold">
                          {formatMoney(batchStats.totalUsd, "USD")}
                        </span>
                      </>
                    )}
                    {batchStats.totalUsd > 0 && (
                      <>
                        {" "}
                        (Equiv. ARS:{" "}
                        <span className="font-mono font-bold">
                          {formatMoney(batchStats.totalEquivArs, "ARS")}
                        </span>
                        )
                      </>
                    )}
                    {" — "}Libro Excel de 4 hojas: Resumen, Detalle, Campo/Lote
                    y Categoría.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearBatch}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Vaciar Lote
                </button>
                <button
                  type="button"
                  onClick={handleDownloadXlsx}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-800"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-300" />
                  Descargar Excel (.xlsx)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {batchDocs.map((entry, idx) => {
                const isSelected = activeBatchId === entry.id;
                const isDuplicate = internalDuplicateIds.has(entry.id);
                const docTotal = entry.document.items.reduce(
                  (acc, item) => acc + (Number(item.subtotal) || 0),
                  0
                );

                return (
                  <div
                    key={entry.id}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                      isDuplicate
                        ? "border-red-400 bg-red-50 ring-1 ring-red-300"
                        : isSelected
                          ? "border-emerald-700 bg-white ring-2 ring-emerald-600/25"
                          : "border-emerald-200 bg-white/90 hover:border-emerald-400"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectBatchEntry(entry)}
                      className="flex cursor-pointer items-center gap-2 text-left"
                      title="Hacé clic para revisar o editar este comprobante"
                    >
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                          isDuplicate
                            ? "bg-red-200 text-red-900"
                            : "bg-emerald-100 text-emerald-900"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div>
                        <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <span>
                            {entry.document.numero_comprobante ||
                              entry.sourceName}
                          </span>
                          {isDuplicate && (
                            <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-bold text-white uppercase">
                              Duplicado
                            </span>
                          )}
                          <span className="font-normal text-slate-500">
                            • {entry.document.proveedor || "Sin proveedor"}
                          </span>
                        </p>
                        <p className="text-[10px] text-slate-500">
                          {entry.document.tipo_documento} •{" "}
                          {entry.document.condicion_pago || "No especificado"} •{" "}
                          {entry.document.items.length} ítems •{" "}
                          <span className="font-mono font-semibold text-emerald-900">
                            {formatMoney(
                              docTotal,
                              entry.document.moneda === "USD" ? "USD" : "ARS"
                            )}
                          </span>
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemoveBatchEntry(entry.id)}
                      title="Quitar del lote"
                      className="ml-1 cursor-pointer rounded p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Contenido Principal — ancho completo hasta 2xl para que la tabla contable no se recorte */}
      <main className="mx-auto grid w-full max-w-[1520px] flex-1 grid-cols-1 gap-6 p-4 sm:p-6 2xl:grid-cols-12">
        {/* PANEL IZQUIERDO: Drag & Drop + Vista Previa */}
        <section className="flex flex-col gap-4 2xl:col-span-4">
          <div className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  1. Documento Origen
                </h2>
                <p className="text-xs text-slate-500">
                  Subí uno o varios comprobantes (JPG, PNG o WEBP)
                </p>
              </div>

              {preview.mode === "file" && (
                <button
                  type="button"
                  disabled={isExtracting}
                  onClick={() =>
                    extractSingleWithAi(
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
              {/* Zona Drag & Drop (Soporta múltiples archivos) */}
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
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      void processFiles(e.target.files);
                      e.target.value = "";
                    }
                  }}
                  className="hidden"
                />

                <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-900/10 text-emerald-900 transition group-hover:bg-emerald-900 group-hover:text-white">
                  <UploadCloud className="h-5 w-5" />
                </div>

                <p className="text-sm font-semibold text-slate-800">
                  Arrastrá uno o varios comprobantes acá o{" "}
                  <span className="text-emerald-800 underline">
                    explorá tus archivos
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Si subís varios archivos juntos se agregan automáticamente al
                  mismo Lote Excel (máx. 15 MB c/u)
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
                      {bulkProgress
                        ? `Procesando comprobante ${bulkProgress.current} de ${bulkProgress.total}...`
                        : "Analizando comprobante con NVIDIA Nemotron Super VL..."}
                    </p>
                    <p className="mt-1 max-w-xs text-xs text-slate-200">
                      {bulkProgress
                        ? bulkProgress.fileName
                        : "Extrayendo CUIT, moneda, condición de pago, lote destino y verificando consistencia contable."}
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
                      Subí uno o varios comprobantes reales, o probá la demo en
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
                        remito_agronomia_norte.jpg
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

                    <div className="flex flex-1 items-center justify-center overflow-auto p-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={preview.url}
                        alt={`Vista previa de ${preview.fileName}`}
                        className="max-h-[520px] w-auto rounded-lg object-contain shadow-sm"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* PANEL DERECHO: Validación Human-in-the-loop y Exportación */}
        <section className="flex flex-col gap-4 2xl:col-span-8">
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
                    Control AFIP de CUIT, detección de duplicados, moneda/canje
                    y exportación a Excel `.xlsx` multi-hoja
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
              {/* Confirmación al agregar/actualizar en el lote */}
              {batchFeedback && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span>{batchFeedback}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetEditor}
                    className="cursor-pointer rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-900 ring-1 ring-emerald-300 transition hover:bg-emerald-100"
                  >
                    Cargar Siguiente
                  </button>
                </div>
              )}

              {/* Alerta de comprobante DUPLICADO */}
              {currentDocDuplicates.length > 0 && (
                <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950">
                  <div className="flex items-center gap-2 font-bold text-red-800">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" />
                    <span>
                      ¡Posible comprobante duplicado detectado en el lote!
                    </span>
                  </div>
                  <p className="mt-1 text-red-800/90">
                    Ya existe en el lote un comprobante con el mismo CUIT, tipo
                    y número (
                    <span className="font-mono font-semibold">
                      {doc.numero_comprobante}
                    </span>
                    ). Revisá antes de volver a agregarlo para evitar duplicar
                    gastos.
                  </p>
                </div>
              )}

              {/* Alertas Contables detectadas por IA / auditoría */}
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
                  <label className="mb-1 flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                    <span>CUIT Emisor</span>
                    {cuitCheck && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          cuitCheck.valid
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-700"
                        }`}
                        title={cuitCheck.reason ?? "Dígito verificador válido"}
                      >
                        {cuitCheck.valid ? "AFIP OK" : "Inválido"}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={doc.cuit}
                    placeholder="30-00000000-0"
                    onChange={(e) => updateHeaderField("cuit", e.target.value)}
                    className={`w-full rounded-lg border bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs focus:ring-2 focus:outline-none ${
                      cuitCheck && !cuitCheck.valid
                        ? "border-rose-400 focus:border-rose-600 focus:ring-rose-200"
                        : cuitCheck?.valid
                          ? "border-emerald-500 focus:border-emerald-700 focus:ring-emerald-700/20"
                          : "border-slate-300 focus:border-emerald-700 focus:ring-emerald-700/20"
                    }`}
                  />
                  {cuitCheck && !cuitCheck.valid && cuitCheck.reason && (
                    <p className="mt-1 text-[10px] font-medium text-rose-600">
                      {cuitCheck.reason}
                    </p>
                  )}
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

                {/* Moneda, Tipo de Cambio y Condición de Pago */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Moneda
                  </label>
                  <select
                    value={activeCurrency}
                    onChange={(e) =>
                      updateHeaderField(
                        "moneda",
                        e.target.value as CurrencyCode
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  >
                    {CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code === "ARS" ? "ARS ($ Pesos)" : "USD (US$ Dólares)"}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Tipo de Cambio (ARS/USD)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    disabled={activeCurrency === "ARS"}
                    value={activeCurrency === "ARS" ? 1 : doc.tipo_cambio ?? 1}
                    onChange={(e) =>
                      updateHeaderField(
                        "tipo_cambio",
                        Number(e.target.value) || 0
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Condición de Pago / Canje
                  </label>
                  <select
                    value={doc.condicion_pago || "No especificado"}
                    onChange={(e) =>
                      updateHeaderField(
                        "condicion_pago",
                        e.target.value as PaymentCondition
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20 focus:outline-none"
                  >
                    {PAYMENT_CONDITIONS.map((cond) => (
                      <option key={cond} value={cond}>
                        {cond}
                      </option>
                    ))}
                  </select>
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
                          Precio Unit. ({activeCurrency})
                        </th>
                        <th className="w-32 px-2.5 py-2.5 text-right">
                          Subtotal ({activeCurrency})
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
                          Total Calculado ({activeCurrency})
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-sm font-bold text-emerald-950">
                          {formatMoney(totalGeneral, activeCurrency)}
                        </td>
                        <td />
                      </tr>
                      {activeCurrency === "USD" && (
                        <tr className="border-t border-slate-200/70">
                          <td
                            colSpan={5}
                            className="px-3 py-1.5 text-right text-[11px] font-medium text-slate-500"
                          >
                            Equivalente en ARS (TC {activeExchangeRate})
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-xs font-semibold text-slate-700">
                            {formatMoney(totalEquivalenteArs, "ARS")}
                          </td>
                          <td />
                        </tr>
                      )}
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Barra Inferior de Acciones y Exportación */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowJsonModal((prev) => !prev)}
                    className="cursor-pointer text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-emerald-900"
                  >
                    {showJsonModal
                      ? "Ocultar JSON ERP"
                      : "Ver estructura JSON ERP"}
                  </button>
                  <button
                    type="button"
                    disabled={!canDownloadExcel}
                    onClick={handleDownloadCsv}
                    className="cursor-pointer text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-emerald-900 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Descargar CSV plano
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!hasCurrentDocContent}
                    onClick={handleSaveToBatch}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-700 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 shadow-xs transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FolderPlus className="h-4 w-4 text-emerald-700" />
                    {activeBatchId
                      ? "Actualizar en Lote"
                      : "Agregar al Lote Excel"}
                  </button>

                  <button
                    type="button"
                    disabled={!canDownloadExcel}
                    onClick={handleCopyErpJson}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {copiedJson ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-700" />
                        <span className="text-emerald-800">
                          ¡JSON Copiado!
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-slate-600" />
                        {batchDocs.length > 0
                          ? `Copiar JSON Lote (${batchDocs.length})`
                          : "Copiar JSON ERP"}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!canDownloadExcel}
                    onClick={handleDownloadXlsx}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-900 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-300" />
                    {batchDocs.length > 0
                      ? `Descargar Excel .xlsx (${batchDocs.length})`
                      : "Descargar Excel .xlsx"}
                  </button>
                </div>
              </div>

              {/* Inspector JSON ERP desplegable */}
              {showJsonModal && (
                <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-emerald-300">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {batchDocs.length > 0
                        ? `Payload consolidado de lote (${batchDocs.length} ${batchDocs.length === 1 ? "comprobante" : "comprobantes"}) para ERP`
                        : "Payload estandarizado para sistemas ERP (Albor / Finnegans / Calipso / SAP / Odoo)"}
                    </span>
                    <span className="font-mono">application/json</span>
                  </div>
                  <pre className="max-h-60 overflow-auto font-mono text-[11px] leading-relaxed">
                    {JSON.stringify(
                      batchDocs.length > 0
                        ? buildErpBatchPayload(
                            batchDocs.map((entry) => entry.document)
                          )
                        : buildErpPayload(doc),
                      null,
                      2
                    )}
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
