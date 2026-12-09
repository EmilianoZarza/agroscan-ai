import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgroScan AI | Lector Inteligente de Documentos Agropecuarios",
  description:
    "Extracción inteligente de Remitos de Insumos, Facturas de Agroquímicos, Vales de Combustible y Cartas de Porte con IA para empresas agropecuarias en Argentina.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-AR">
      <body className="min-h-screen bg-slate-100 text-slate-900">
        {children}
      </body>
    </html>
  );
}
