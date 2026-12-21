# AgroScan AI

[![License: MIT](https://img.shields.io/badge/License-MIT-14532D.svg)](LICENSE)

Lector inteligente de comprobantes operativos del agro argentino (remitos de insumos, facturas de agroquímicos, vales de combustible y cartas de porte), con validación contable humana y exportación lista para **Excel / CSV** o **ERP**.

## Funcionalidades principales (`v0.2.0`)

- **NVIDIA NIM (`nvidia/nemotron-3.5-super-vl-120b-a12b`):** visión multimodal sobre imágenes (`JPG`, `PNG`, `WEBP`) con `enable_thinking: false` por defecto para JSON limpio y sin truncar.
- **Validación CUIT AFIP/ARCA (módulo 11):** badge en vivo (`AFIP OK` / `Revisar`) al editar o extraer comprobantes.
- **Reconciliación contable automática:** verifica `cantidad × precio_unitario === subtotal` (±1 %), detecta comprobantes no valorizados y genera alertas de auditoría ajustando la confianza.
- **Lote acumulado en navegador (`localStorage`):** sumá múltiples comprobantes y exportá un único Excel consolidado (`;` + BOM UTF-8).
- **JSON ERP estandarizado:** vista previa y copia rápida del payload para integrar con Albor, Finnegans, Calipso, SAP u Odoo.

## Desarrollo local

```bash
npm ci
cp .env.example .env.local
# Configurá NVIDIA_API_KEY en .env.local (https://build.nvidia.com)

npm run dev
npm test         # Vitest (21 tests sin llamadas reales a red)
npm run build
```

## Variables de entorno

```env
NVIDIA_API_KEY=nvapi-tu-clave
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
NVIDIA_MODEL=nvidia/nemotron-3.5-super-vl-120b-a12b
# NVIDIA_FALLBACK_MODEL=opcional
```

## Licencia

MIT © 2026 Emiliano Zarza
