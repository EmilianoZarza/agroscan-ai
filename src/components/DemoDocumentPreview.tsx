import React from "react";
import { SAMPLE_AGRO_DOCUMENT } from "@/lib/sample-data";

export function DemoDocumentPreview() {
  const doc = SAMPLE_AGRO_DOCUMENT;
  const total = doc.items.reduce((acc, i) => acc + i.subtotal, 0);

  return (
    <div className="mx-auto w-full max-w-xl rounded-lg border border-slate-300 bg-white p-5 text-xs text-slate-800 shadow-md">
      {/* Encabezado estilo comprobante AFIP/ARCA */}
      <div className="flex flex-col gap-3 border-b-2 border-slate-800 pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-bold tracking-tight text-emerald-950 uppercase">
            {doc.proveedor}
          </p>
          <p className="text-[11px] text-slate-600">
            Ruta Nac. 8 Km 224 — Pergamino, Buenos Aires
          </p>
          <p className="text-[11px] text-slate-600">
            IVA Responsable Inscripto | Ing. Brutos: 902-481920-1
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 sm:contents">
          <div className="flex shrink-0 flex-col items-center rounded border-2 border-slate-800 px-2.5 py-1">
            <span className="text-base leading-none font-black text-slate-900">
              R
            </span>
            <span className="text-[9px] font-semibold text-slate-500">
              COD. 91
            </span>
          </div>

          <div className="text-right">
            <p className="text-xs font-bold text-slate-900 uppercase">
              REMITO DE INSUMOS
            </p>
            <p className="font-mono text-xs font-semibold text-emerald-900">
              N° {doc.numero_comprobante}
            </p>
            <p className="text-[11px] text-slate-600">Fecha: 09/12/2026</p>
            <p className="font-mono text-[11px] whitespace-nowrap text-slate-700">
              CUIT: {doc.cuit}
            </p>
          </div>
        </div>
      </div>

      {/* Destinatario / Campo */}
      <div className="mt-3 grid grid-cols-1 gap-2 rounded border border-slate-200 bg-slate-50 p-2.5 text-[11px] sm:grid-cols-2">
        <div>
          <span className="font-semibold text-slate-500">Destinatario: </span>
          <span className="font-medium text-slate-800">
            Agropecuaria Los Alamos S.R.L.
          </span>
        </div>
        <div>
          <span className="font-semibold text-slate-500">Condición: </span>
          <span className="font-medium text-slate-800">
            Cta. Cte. / Canje Cosecha
          </span>
        </div>
        <div className="sm:col-span-2">
          <span className="font-semibold text-slate-500">
            Destino / Lote:{" "}
          </span>
          <span className="font-semibold text-emerald-900">
            {doc.campo_lote_destino}
          </span>
        </div>
      </div>

      {/* Tabla del remito */}
      <div className="mt-3 overflow-x-auto rounded border border-slate-200">
        <table className="w-full min-w-[460px] border-collapse text-left text-[11px]">
          <thead className="bg-slate-800 text-white">
            <tr>
              <th className="px-2 py-1.5">Descripción / Marbete</th>
              <th className="px-2 py-1.5 text-right">Cant.</th>
              <th className="px-2 py-1.5">Unid.</th>
              <th className="px-2 py-1.5 text-right">P. Unit.</th>
              <th className="px-2 py-1.5 text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {doc.items.map((item) => (
              <tr key={item.id} className="odd:bg-white even:bg-slate-50/70">
                <td className="px-2 py-1.5">
                  <div className="font-semibold text-slate-900">
                    {item.producto}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {item.principio_activo_categoria}
                  </div>
                </td>
                <td className="px-2 py-1.5 text-right font-mono">
                  {item.cantidad.toLocaleString("es-AR")}
                </td>
                <td className="px-2 py-1.5 text-slate-600">{item.unidad}</td>
                <td className="px-2 py-1.5 text-right font-mono">
                  ${item.precio_unitario.toLocaleString("es-AR")}
                </td>
                <td className="px-2 py-1.5 text-right font-mono font-semibold">
                  ${item.subtotal.toLocaleString("es-AR")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pie del comprobante */}
      <div className="mt-3 flex items-center justify-between border-t border-dashed border-slate-300 pt-2.5 text-[11px]">
        <div className="text-slate-500">
          CAI N°: 74281920384712 — Vto: 31/12/2026
        </div>
        <div className="text-right font-mono text-xs font-bold text-emerald-950">
          TOTAL REF.: ${total.toLocaleString("es-AR")}
        </div>
      </div>
    </div>
  );
}
