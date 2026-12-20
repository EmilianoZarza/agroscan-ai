# AgroScan AI — Lector Inteligente de Documentos Agropecuarios

[![CI](https://github.com/EmilianoZarza/agroscan-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/EmilianoZarza/agroscan-ai/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-violet.svg)](LICENSE)

**AgroScan AI** es una aplicación web AgTech diseñada para empresas agropecuarias, administraciones rurales, acopios y agronomías en Argentina. Automatiza la carga contable y el control de gestión mediante Inteligencia Artificial multimodal (**Google Gemini**), transformando fotografías o PDFs de comprobantes del campo en datos estructurados listos para auditar y exportar a **Excel / CSV** o sistemas **ERP**.

---

## El Problema Operativo en el Agro Argentino

Durante las campañas de siembra, pulverización y cosecha, las administraciones agropecuarias procesan cientos de comprobantes físicos y digitales heterogéneos:

- **Remitos de insumos** (semillas, fertilizantes y fitosanitarios retirados de agronomías o entregados tranquera adentro, muchas veces manuscritos o sin valorizar).
- **Facturas de agroquímicos** con múltiples principios activos, formulaciones y registros de marbetes SENASA.
- **Vales de combustible (Gasoil Grado 2 / Grado 3)** emitidos en surtidor o cisterna para contratistas y maquinaria propia.
- **Cartas de Porte Electrónicas (CPE)** con datos de traslado y tonelaje de granos.

La carga manual de estos documentos en planillas o ERPs agropecuarios (*Albor, Finnegans, Calipso, SAP Business One, Odoo*) genera cuellos de botella administrativos, errores de tipeo en unidades (`Litros`, `Kg`, `Bolsas`, `Toneladas`), imputaciones equivocadas de **Campo / Lote destino** y demoras en el cierre de costos por cultivo.

**AgroScan AI** elimina la carga manual combinando extracción multimodal estricta con un flujo **Human-in-the-loop** para validación contable inmediata.

---

## Funcionalidades Principales

- **Carga Drag & Drop Multimodal**: Soporte para imágenes (`JPG`, `PNG`, `WEBP`) y documentos `PDF` con visor integrado en pantalla dividida.
- **Modo Demo en Vivo ("Cargar Documento de Ejemplo")**: Precarga instantánea de un remito realista (*Agronomía del Norte S.A.* con Glifosato, Urea Granulada, Gasoil Grado 3 y Semilla de Maíz) junto con su vista previa simulada para demostraciones comerciales sin archivos a mano.
- **Extracción Estructurada Estricta (Structured Outputs)**: Garantiza respuestas JSON tipadas con nivel de `confianza_extraccion` (`0` a `100%`) y un motor de `alertas` contables automáticas (detección de datos faltantes, comprobantes no valorizados o diferencias aritméticas entre `cantidad × precio_unitario` y `subtotal`).
- **Especialización Agro Argentina**: Normalización automática de CUIT (`XX-XXXXXXXX-X`), fechas a ISO (`YYYY-MM-DD`), numeración de comprobantes AFIP/ARCA, unidades agronómicas y principios activos/marbetes SENASA.
- **Validación Humana (*Human-in-the-loop*)**: Formulario y grilla de ítems 100% editables con recálculo automático de subtotales y total general del comprobante.
- **Exportación Directa**:
  - **CSV / Excel**: Descarga con codificación `UTF-8 BOM` y separador `;` compatible nativamente con Microsoft Excel en configuración regional Argentina.
  - **JSON para ERP**: Copia en un clic del payload estructurado listo para ingesta vía API o webhook en sistemas de gestión agropecuaria.

---

## Stack Tecnológico

- **Framework**: [Next.js](https://nextjs.org/) (App Router)
- **Lenguaje**: [TypeScript](https://www.typescriptlang.org/) (Tipado estricto end-to-end)
- **Estilos**: [Tailwind CSS v4](https://tailwindcss.com/) + Iconografía [Lucide React](https://lucide.dev/)
- **Inteligencia Artificial**: SDK Oficial [`@google/genai`](https://www.npmjs.com/package/@google/genai) (Interactions API con Structured Outputs y modelo multimodal `gemini-4-hydrogen`, reemplazo actual recomendado por Google para la familia deprecada `gemini-2.5-*`)
- **Despliegue & Observabilidad**: [Vercel](https://vercel.com/) + `@vercel/functions` (Custom Metrics de latencia y resultados en `/api/extract`)

---

## Instalación y Ejecución Local

### 1. Clonar el repositorio

```bash
git clone https://github.com/EmilianoZarza/agroscan-ai.git
cd agroscan-ai
```

### 2. Instalar dependencias

```bash
npm install
```

### 3. Configurar variables de entorno

Copiá el archivo de ejemplo `.env.example` a `.env.local` y agregá tu API Key de [Google AI Studio](https://aistudio.google.com/):

```bash
cp .env.example .env.local
```

Editá `.env.local`:

```env
GEMINI_API_KEY=tu_clave_de_google_ai_studio
```

### 4. Iniciar el servidor de desarrollo

```bash
npm run dev
```

Abrí [http://localhost:3000](http://localhost:3000) en tu navegador.

---

## Despliegue en Vercel

1. Importá el repositorio `agroscan-ai` en [Vercel](https://vercel.com/new).
2. En **Environment Variables**, configurá `GEMINI_API_KEY` con tu clave de Google Gemini.
3. Hacé clic en **Deploy**. La ruta serverless `/api/extract` quedará lista sobre Node.js Fluid Compute.

---

## Estructura del Proyecto

```text
├── src/
│   ├── app/
│   │   ├── api/extract/route.ts       # Endpoint POST con @google/genai y Structured Outputs
│   │   ├── globals.css                # Estilos globales Tailwind CSS
│   │   ├── layout.tsx                 # Layout raíz y metadatos SEO
│   │   └── page.tsx                   # Página principal
│   ├── components/
│   │   ├── AgroScanWorkspace.tsx      # UI principal (Drag & Drop + Human-in-the-loop)
│   │   └── DemoDocumentPreview.tsx    # Vista previa simulada para demos en vivo
│   ├── lib/
│   │   ├── export-utils.ts            # Generador CSV (Excel AR) y payload JSON ERP
│   │   └── sample-data.ts             # Datos simulados de Agronomía del Norte S.A.
│   └── types/
│       └── agroscan.ts                # Interfaces y tipos del dominio agropecuario
├── .env.example                       # Plantilla de variables de entorno
├── next.config.ts                     # Configuración de Next.js
├── package.json                       # Dependencias y scripts
└── tsconfig.json                      # Configuración estricta de TypeScript
```


---

## Tests

```bash
npm test
```

Incluye tests unitarios con **Vitest** sobre la lógica pura de exportación ERP JSON y CSV para Excel (Argentina): redondeo de totales, limpieza de identificadores internos, coerción numérica, escape de celdas y consolidación de lotes.
