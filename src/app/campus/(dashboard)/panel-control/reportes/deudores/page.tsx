"use client";

import { HandCoins } from "lucide-react";
import { RoleGuard } from "@/src/components/auth/RoleGuard";
import {
  AvisoError, BotonDescargar, Cabecera, Cargando, SelectorAnio, useAniosReporte,
} from "@/src/components/Reportes/comun";

/**
 * Panel → Reportes → Lista de Deudores.
 *
 * El Excel es el mismo que estaba en Conciliación BCP (paso 6); el Word lleva el
 * formato que usa secretaría. Los dos salen de la misma lista. El año solo decide
 * en qué sección sale cada alumno: la deuda es siempre toda la vencida.
 */
const EXCEL: [string, string][] = [
  ["Deudores", "un alumno por fila, con los meses y módulos que debe, la mora y el total."],
  ["Detalle", "una cuota por fila, para cuadrar importe a importe."],
  ["Resumen por periodo", "cuánto se debe en cada mes y en cada aula."],
  ["Una hoja por sección", "con su total al pie, lista para pasársela al tutor."],
];

const WORD: [string, string][] = [
  ["Cada sección en su página", "listo para imprimir, con la fecha del reporte arriba."],
  ["Columnas", "nombres y apellidos, DNI, apoderado, celular, mes que debe y monto."],
  ["Monto", "lo que debe sin contar la mora; la mora está en el Excel."],
];

function Contenidos({ titulo, puntos }: { titulo: string; puntos: [string, string][] }) {
  return (
    <div>
      <h2 className="text-sm font-bold text-gray-800 mb-3">{titulo}</h2>
      <ul className="space-y-2 text-sm text-gray-600">
        {puntos.map(([nombre, detalle]) => (
          <li key={nombre}><b className="text-[#701C32]">{nombre}:</b> {detalle}</li>
        ))}
      </ul>
    </div>
  );
}

const hoy = () => {
  const d = new Date();
  return [d.getDate(), d.getMonth() + 1, d.getFullYear()].map((n) => String(n).padStart(2, "0")).join("-");
};

function Contenido() {
  const { anios, anio, setAnio, cargando, error, recargar } = useAniosReporte();
  const archivo = `Lista Deudores - ${hoy()}${anio ? `_${anio}` : ""}`;

  return (
    <div className="min-h-full bg-[#F2F4F7]">
      <Cabecera icono={HandCoins} titulo="Lista de Deudores"
                descripcion="Quién debe, cuánto y desde cuándo, con el celular del apoderado." />
      <div className="max-w-6xl mx-auto p-4 md:p-8">
        {cargando ? <Cargando /> : error ? <AvisoError mensaje={error} onReintentar={recargar} /> : (
          <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 md:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <SelectorAnio id="anio-deudores" etiqueta="Agrupar por las secciones del año"
                            anios={anios} valor={anio} onCambiar={setAnio} />
              <BotonDescargar
                ruta={`/finance/crep/deudores.xlsx${anio ? `?anio=${encodeURIComponent(anio)}` : ""}`}
                nombre={`${archivo}.xlsx`}
              >
                Descargar en Excel
              </BotonDescargar>
              <BotonDescargar
                azul
                ruta={`/reportes/deudores.docx?anio=${encodeURIComponent(anio)}`}
                nombre={`${archivo}.docx`}
                deshabilitado={!anio}
              >
                Descargar en Word
              </BotonDescargar>
            </div>

            <p className="text-sm text-gray-600 max-w-3xl">
              Incluye todas las cuotas vencidas y sin pagar hasta hoy, de cualquier año. El año solo
              decide en qué sección aparece cada alumno; quien no tenga sección en ese año sale en «Sin aula».
            </p>

            <div className="border-t border-gray-100 pt-5 grid gap-6 md:grid-cols-2 md:gap-8">
              <Contenidos titulo="Qué trae el Excel" puntos={EXCEL} />
              <Contenidos titulo="Qué trae el Word" puntos={WORD} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default function ReporteDeudoresPage() {
  return <RoleGuard modulo="reportes" subModulo="deudores"><Contenido /></RoleGuard>;
}
