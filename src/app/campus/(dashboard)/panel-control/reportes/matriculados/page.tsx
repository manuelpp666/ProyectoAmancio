"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, GraduationCap, Users } from "lucide-react";
import { RoleGuard } from "@/src/components/auth/RoleGuard";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import {
  AvisoError, BotonDescargar, Cabecera, Cargando, SelectorAnio, useAniosReporte,
} from "@/src/components/Reportes/comun";

/**
 * Panel → Reportes → Estudiantes Matriculados.
 *
 * Los datos y el Excel salen de la misma función del servidor
 * (app/modules/reportes/matriculados.py), así que siempre coinciden.
 */
interface Apoderado {
  nombre: string | null; parentesco: string | null; dni: string | null;
  telefono: string | null; correo: string | null;
}
interface Alumno {
  id_alumno: number; dni: string | null; alumno: string | null; grado: string;
  fecha_nacimiento: string | null; sexo: string | null; direccion: string | null;
  situacion: string; apoderado: Apoderado | null;
}
interface Seccion {
  id: string; aula: string; nivel: string; sin_seccion: boolean; varios_grados: boolean;
  total: number; pendientes: number; alumnos: Alumno[];
}
interface Reporte {
  anio: string; tipo: string; total: number; pendientes: number; retirados: number;
  sin_apoderado: number; secciones: Seccion[];
}

const esReporte = (d: unknown): d is Reporte =>
  !!d && typeof d === "object" && Array.isArray((d as Reporte).secciones);

// "2014-05-09" se parte a mano: con `new Date` saldría el día anterior en Lima.
const fecha = (v: string | null) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "-");

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function Situacion({ valor }: { valor: string }) {
  if (valor === "Matriculado") return <span className="text-gray-600">{valor}</span>;
  const color = valor === "Retirado" ? "bg-gray-100 text-gray-600" : "bg-amber-50 text-amber-800";
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-bold ${color}`}>{valor}</span>;
}

function TablaSeccion({ seccion }: { seccion: Seccion }) {
  const th = "px-3 py-2 font-bold text-left whitespace-nowrap";
  return (
    <>
      {/* Computadora: los dos bloques de datos, uno al lado del otro */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs">
            <tr className="text-white">
              <th colSpan={seccion.varios_grados ? 7 : 6} scope="colgroup" className="bg-[#701C32] px-3 py-1.5 text-left font-bold">Alumno</th>
              <th colSpan={2} scope="colgroup" className="bg-[#093E7A] px-3 py-1.5 text-left font-bold">Apoderado principal</th>
            </tr>
            <tr className="bg-gray-50 text-gray-600 border-b border-gray-200">
              <th className={th}>N°</th>
              <th className={th}>Apellidos y nombres</th>
              <th className={th}>DNI</th>
              {seccion.varios_grados && <th className={th}>Grado</th>}
              <th className={th}>Nacimiento</th>
              <th className={th}>Dirección</th>
              <th className={th}>Situación</th>
              <th className={th}>Apellidos y nombres</th>
              <th className={th}>Contacto</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-gray-600 align-top">
            {seccion.alumnos.map((a, i) => (
              <tr key={a.id_alumno} className="hover:bg-[#FFF1E3]/40">
                <td className="px-3 py-2 text-gray-500">{i + 1}</td>
                <td className="px-3 py-2 font-semibold text-gray-800 min-w-40">{a.alumno ?? "-"}</td>
                <td className="px-3 py-2 whitespace-nowrap">{a.dni ?? "-"}</td>
                {seccion.varios_grados && <td className="px-3 py-2 whitespace-nowrap">{a.grado}</td>}
                <td className="px-3 py-2 whitespace-nowrap">{fecha(a.fecha_nacimiento)}</td>
                <td className="px-3 py-2 min-w-32">{a.direccion ?? "-"}</td>
                <td className="px-3 py-2 whitespace-nowrap"><Situacion valor={a.situacion} /></td>
                {a.apoderado ? (
                  <>
                    <td className="px-3 py-2 min-w-40 border-l border-gray-100">
                      <span className="text-gray-800">{a.apoderado.nombre ?? "-"}</span>
                      <span className="block text-xs text-gray-500">
                        {a.apoderado.parentesco ?? "Apoderado"} · DNI {a.apoderado.dni ?? "-"}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="whitespace-nowrap">{a.apoderado.telefono ?? "-"}</span>
                      {a.apoderado.correo && <span className="block text-xs text-gray-500 break-all">{a.apoderado.correo}</span>}
                    </td>
                  </>
                ) : (
                  <td colSpan={2} className="px-3 py-2 border-l border-gray-100 text-amber-800">Sin apoderado registrado</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Celular y tablet: una ficha por alumno */}
      <ul className="lg:hidden divide-y divide-gray-100">
        {seccion.alumnos.map((a, i) => (
          <li key={a.id_alumno} className="px-4 py-3 text-sm text-gray-600 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold text-gray-800 min-w-0">{i + 1}. {a.alumno ?? "-"}</p>
              {a.situacion !== "Matriculado" && <span className="shrink-0"><Situacion valor={a.situacion} /></span>}
            </div>
            <p>
              DNI {a.dni ?? "-"} · Nació el {fecha(a.fecha_nacimiento)}
              {seccion.varios_grados && ` · ${a.grado}`}
              <span className="block">{a.direccion ?? "Sin dirección"}</span>
            </p>
            <div className="rounded-lg bg-gray-50 px-3 py-2">
              {a.apoderado ? (
                <>
                  <p className="text-gray-800">
                    <b className="text-[#093E7A]">{a.apoderado.parentesco ?? "Apoderado"}:</b> {a.apoderado.nombre ?? "-"}
                  </p>
                  <p>DNI {a.apoderado.dni ?? "-"} · Celular {a.apoderado.telefono ?? "-"}</p>
                  {a.apoderado.correo && <p className="break-all">{a.apoderado.correo}</p>}
                </>
              ) : <p className="text-amber-800">Sin apoderado registrado</p>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Contenido() {
  const lista = useAniosReporte();
  const { anio } = lista;
  const [retirados, setRetirados] = useState(false);
  const [reporte, setReporte] = useState<Reporte | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  // Si se cambia de año rápido, solo vale la última respuesta.
  const peticion = useRef(0);

  const cargar = useCallback(async () => {
    if (!anio) return;
    const mia = ++peticion.current;
    const vigente = () => mia === peticion.current;
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch(`/reportes/matriculados?anio=${encodeURIComponent(anio)}&retirados=${retirados}`);
      if (!res.ok) {
        const mensaje = await mensajeDeError(res, "No se pudo cargar el reporte.");
        if (vigente()) setError(mensaje);
        return;
      }
      const datos = await res.json();
      if (!vigente()) return;
      if (esReporte(datos)) setReporte(datos);
      else setError("El servidor respondió algo inesperado. Recarga la página.");
    } catch {
      if (vigente()) setError("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
    } finally {
      if (vigente()) setCargando(false);
    }
  }, [anio, retirados]);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiarAnio = (v: string) => {
    setReporte(null);
    setAbiertas(new Set());
    lista.setAnio(v);
  };

  const alternar = (id: string) => setAbiertas((previas) => {
    const nuevas = new Set(previas);
    if (!nuevas.delete(id)) nuevas.add(id);
    return nuevas;
  });

  const secciones = reporte?.secciones ?? [];
  const sinSeccion = secciones.reduce((n, s) => n + (s.sin_seccion ? s.total : 0), 0);
  const todasAbiertas = secciones.length > 0 && secciones.every((s) => abiertas.has(s.id));

  if (lista.cargando) return <Cargando />;
  if (lista.error) return <AvisoError mensaje={lista.error} onReintentar={lista.recargar} />;

  return (
    <div className="space-y-5">
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 md:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <SelectorAnio id="anio-matriculados" etiqueta="Año académico" anios={lista.anios}
                        valor={anio} onCambiar={cambiarAnio} />
          <BotonDescargar
            ruta={`/reportes/matriculados.xlsx?anio=${encodeURIComponent(anio)}&retirados=${retirados}`}
            nombre={`Matriculados_${anio}.xlsx`}
            deshabilitado={cargando || !!error || !secciones.length}
          >
            Descargar en Excel (.xlsx)
          </BotonDescargar>
        </div>
        {reporte && !error && (
          <div className="flex flex-col md:flex-row md:items-center gap-x-6 gap-y-2 text-sm text-gray-600">
            <p>
              <b className="text-[#701C32]">{plural(reporte.total, "matriculado", "matriculados")}</b> en{" "}
              {plural(secciones.filter((s) => !s.sin_seccion).length, "sección", "secciones")}
              {sinSeccion > 0 && `, ${sinSeccion} sin sección asignada`}
              {reporte.pendientes > 0 && `, ${reporte.pendientes} con la vacante o la matrícula por pagar`}
              {reporte.sin_apoderado > 0 && `, ${reporte.sin_apoderado} sin apoderado registrado`}.
            </p>
            {reporte.retirados > 0 && (
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={retirados} onChange={(e) => setRetirados(e.target.checked)}
                       className="w-4 h-4 rounded border-gray-300 text-[#701C32] focus:ring-[#701C32]" />
                Incluir retirados ({reporte.retirados})
              </label>
            )}
          </div>
        )}
      </section>

      {error ? <AvisoError mensaje={error} onReintentar={cargar} />
        : !anio ? (
          <p className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center text-gray-500">
            Todavía no hay ningún año académico. Créalo en Cursos y Materias, en Estructura Escolar.
          </p>
        ) : !reporte ? <Cargando />
        : !secciones.length ? (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center text-gray-500">
            <Users size={32} className="mx-auto mb-3 text-gray-300" />
            No hay estudiantes matriculados en {reporte.anio}.
          </div>
        ) : (
          <div className={`space-y-3 transition-opacity ${cargando ? "opacity-60" : ""}`} aria-busy={cargando}>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setAbiertas(todasAbiertas ? new Set() : new Set(secciones.map((s) => s.id)))}
                className="text-sm font-bold text-[#093E7A] hover:underline"
              >
                {todasAbiertas ? "Cerrar todas" : "Abrir todas"}
              </button>
            </div>
            {secciones.map((s) => {
              const abierta = abiertas.has(s.id);
              return (
                <section key={s.id} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                  <h2>
                    <button
                      type="button"
                      onClick={() => alternar(s.id)}
                      aria-expanded={abierta}
                      aria-controls={`seccion-${s.id}`}
                      className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FFF1E3]/60 ${abierta ? "bg-[#FFF1E3]" : ""}`}
                    >
                      <span className={`flex-1 min-w-0 font-bold ${s.sin_seccion ? "text-amber-800" : "text-[#701C32]"}`}>{s.aula}</span>
                      <span className="text-sm text-gray-600 text-right">
                        {plural(s.total, "alumno", "alumnos")}
                        {s.pendientes > 0 && (
                          <span className="block sm:inline text-amber-800"> ({s.pendientes} por pagar)</span>
                        )}
                      </span>
                      <ChevronDown size={18} aria-hidden="true"
                                   className={`shrink-0 text-gray-500 transition-transform ${abierta ? "rotate-180" : ""}`} />
                    </button>
                  </h2>
                  {abierta && <div id={`seccion-${s.id}`} className="border-t border-gray-200"><TablaSeccion seccion={s} /></div>}
                </section>
              );
            })}
          </div>
        )}
    </div>
  );
}

export default function ReporteMatriculadosPage() {
  return (
    <RoleGuard modulo="reportes" subModulo="matriculados">
      <div className="min-h-full bg-[#F2F4F7]">
        <Cabecera icono={GraduationCap} titulo="Estudiantes Matriculados"
                  descripcion="La lista de cada sección, con los datos del alumno y de su apoderado principal." />
        <div className="max-w-6xl mx-auto p-4 md:p-8"><Contenido /></div>
      </div>
    </RoleGuard>
  );
}
