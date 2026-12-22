"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, CircleCheck, ClipboardX, FileClock } from "lucide-react";
import { RoleGuard } from "@/src/components/auth/RoleGuard";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import {
  AvisoError, BotonDescargar, Cabecera, Cargando, SelectorAnio, useAniosReporte,
} from "@/src/components/Reportes/comun";

/**
 * Panel → Reportes → Alumnos Desaprobados.
 *
 * Los datos y el Excel salen de la misma función del servidor
 * (app/modules/reportes/desaprobados.py), así que siempre coinciden.
 */
interface CursoDesaprobado { curso: string; promedio: number | null; nota: number | null; recuperado: boolean }
interface Area {
  nombre: string;
  /** Año del que la arrastra; null si es de este. */
  anio: string | null;
  promedio: number | null; promedio_final: number | null; recuperada: boolean; cursos: CursoDesaprobado[];
}
interface Alumno {
  id_alumno: number; dni: string | null; alumno: string | null; seccion: string | null;
  areas: Area[]; opcion: "EXAMEN" | "VERANO" | null;
  situacion: string | null; etiqueta: string | null; retirado: boolean;
}
interface Grado {
  id: string; grado: string; nivel: string; matriculados: number; desaprobados: number; alumnos: Alumno[];
}
interface Reporte {
  anio: string; tipo: string; nota_minima: number; evaluado: boolean; en_curso: boolean; con_notas: boolean;
  matriculados: number; desaprobados: number; repiten: number; nivelacion: number; promovidos: number;
  retirados: number; grados: Grado[];
}
type Filtro = "" | "REPITE" | "REQUIERE_NIVELACION";

const esReporte = (d: unknown): d is Reporte =>
  !!d && typeof d === "object" && Array.isArray((d as Reporte).grados);

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

const COLOR_SITUACION: Record<string, string> = {
  REPITE: "bg-red-50 text-red-700",
  EN_NIVELACION: "bg-amber-50 text-amber-800",
  NO_RECUPERADO: "bg-red-50 text-red-700",
};

function Situacion({ alumno }: { alumno: Alumno }) {
  const insignia = "inline-block rounded px-2 py-0.5 text-xs font-bold whitespace-nowrap";
  return (
    <span className="inline-flex flex-wrap gap-1">
      {alumno.etiqueta && (
        <span className={`${insignia} ${COLOR_SITUACION[alumno.situacion ?? ""] ?? "bg-green-50 text-green-800"}`}>
          {alumno.etiqueta}
        </span>
      )}
      {alumno.opcion && (
        <span className={`${insignia} bg-[#093E7A]/10 text-[#093E7A]`}>
          {alumno.opcion === "EXAMEN" ? "Dará examen" : "Irá a verano"}
        </span>
      )}
      {alumno.retirado && <span className={`${insignia} bg-gray-100 text-gray-600`}>Retirado</span>}
      {!alumno.etiqueta && !alumno.retirado && "-"}
    </span>
  );
}

const dosCifras = (n: number) => String(n).padStart(2, "0");

/** Cada área desaprobada con los cursos que se deben de ella. En verano no hay áreas: solo el curso. */
function Areas({ alumno, porCurso }: { alumno: Alumno; porCurso: boolean }) {
  return (
    <ul className="space-y-1.5">
      {alumno.areas.map((a) => (
        <li key={`${a.anio ?? ""}${a.nombre}`} className="text-xs text-gray-700">
          {!porCurso && (
            <p className="mb-1 font-bold text-gray-800">
              {a.nombre}{a.anio && ` de ${a.anio}`}{" "}
              {a.promedio !== null && <span className={a.recuperada ? "text-gray-500" : "text-red-700"}>{dosCifras(a.promedio)}</span>}
              {a.promedio_final !== null && (
                <span className={a.recuperada ? "text-green-800" : "text-red-700"}> → {dosCifras(a.promedio_final)}</span>
              )}
              {a.recuperada && <span className="text-green-800"> · recuperada</span>}
            </p>
          )}
          <ul className="flex flex-wrap gap-1.5">
            {a.cursos.map((c) => (
              <li key={c.curso} className="rounded border border-gray-200 bg-white px-2 py-0.5">
                {c.curso}{" "}
                {c.promedio !== null && <b className={c.recuperado ? "text-gray-500" : "text-red-700"}>{c.promedio.toFixed(2)}</b>}
                {c.nota !== null && <span className="text-[#093E7A]"> · examen {c.nota}</span>}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function ListaGrado({ grado, conSituacion, porCurso }: { grado: Grado; conSituacion: boolean; porCurso: boolean }) {
  const th = "px-3 py-2 font-bold text-left whitespace-nowrap";
  return (
    <>
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs">
            <tr className="bg-[#701C32] text-white">
              <th scope="col" className={th}>N°</th>
              <th scope="col" className={th}>Apellidos y nombres</th>
              <th scope="col" className={th}>DNI</th>
              <th scope="col" className={th}>Sección</th>
              <th scope="col" className={th}>{porCurso ? "Cursos desaprobados" : "Áreas desaprobadas y cursos por recuperar"}</th>
              {conSituacion && <th scope="col" className={th}>Situación</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-gray-600 align-top">
            {grado.alumnos.map((a, i) => (
              <tr key={a.id_alumno} className="hover:bg-[#FFF1E3]/40">
                <td className="px-3 py-2 text-gray-500">{i + 1}</td>
                <td className="px-3 py-2 font-semibold text-gray-800 min-w-48">{a.alumno ?? "-"}</td>
                <td className="px-3 py-2 whitespace-nowrap">{a.dni ?? "-"}</td>
                <td className="px-3 py-2 whitespace-nowrap">{a.seccion ?? "Sin sección"}</td>
                <td className="px-3 py-2 w-full"><Areas alumno={a} porCurso={porCurso} /></td>
                {conSituacion && <td className="px-3 py-2"><Situacion alumno={a} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Celular y tablet: una ficha por alumno */}
      <ul className="lg:hidden divide-y divide-gray-100">
        {grado.alumnos.map((a, i) => (
          <li key={a.id_alumno} className="px-4 py-3 text-sm text-gray-600 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <p className="font-semibold text-gray-800 min-w-0">{i + 1}. {a.alumno ?? "-"}</p>
              {conSituacion && <Situacion alumno={a} />}
            </div>
            <p>DNI {a.dni ?? "-"} · {a.seccion ? `Sección ${a.seccion}` : "Sin sección"}</p>
            <Areas alumno={a} porCurso={porCurso} />
          </li>
        ))}
      </ul>
    </>
  );
}

function SinDesaprobados({ reporte, filtro }: { reporte: Reporte; filtro: Filtro }) {
  const Icono = reporte.con_notas ? CircleCheck : FileClock;
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center text-gray-500">
      <Icono size={32} className="mx-auto mb-3 text-gray-300" />
      {!reporte.con_notas ? `Todavía no hay promedios registrados en ${reporte.anio}.`
        : filtro === "REPITE" ? `Ningún alumno repite en ${reporte.anio}.`
        : filtro ? `Ningún alumno requiere nivelación en ${reporte.anio}.`
        : `No hay alumnos desaprobados en ${reporte.anio}.`}
    </div>
  );
}

function Contenido() {
  const lista = useAniosReporte();
  const { anio } = lista;
  const [filtro, setFiltro] = useState<Filtro>("");
  const [retirados, setRetirados] = useState(false);
  const [reporte, setReporte] = useState<Reporte | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  // Si se cambia de año rápido, solo vale la última respuesta.
  const peticion = useRef(0);

  const consulta = `anio=${encodeURIComponent(anio)}&retirados=${retirados}${filtro && `&situacion=${filtro}`}`;

  const cargar = useCallback(async () => {
    if (!anio) return;
    const mia = ++peticion.current;
    const vigente = () => mia === peticion.current;
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch(`/reportes/desaprobados?${consulta}`);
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
  }, [anio, consulta]);

  useEffect(() => { cargar(); }, [cargar]);

  const cambiarAnio = (v: string) => {
    setReporte(null);
    setAbiertos(new Set());
    // Otro año puede no estar evaluado, y entonces el filtro no se podría quitar.
    setFiltro("");
    setRetirados(false);
    lista.setAnio(v);
  };

  const alternar = (id: string) => setAbiertos((previos) => {
    const nuevos = new Set(previos);
    if (!nuevos.delete(id)) nuevos.add(id);
    return nuevos;
  });

  if (lista.cargando) return <Cargando />;
  if (lista.error) return <AvisoError mensaje={lista.error} onReintentar={lista.recargar} />;

  const grados = reporte?.grados.filter((g) => g.alumnos.length) ?? [];
  const todosAbiertos = grados.length > 0 && grados.every((g) => abiertos.has(g.id));
  const filtros: [Filtro, string, number][] = reporte?.evaluado ? [
    ["", "Todos", reporte.desaprobados],
    ["REPITE", "Repiten", reporte.repiten],
    ["REQUIERE_NIVELACION", "Requieren nivelación", reporte.nivelacion],
  ] : [];

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 md:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <SelectorAnio id="anio-desaprobados" etiqueta="Año académico" anios={lista.anios}
                        valor={anio} onCambiar={cambiarAnio} />
          <BotonDescargar
            ruta={`/reportes/desaprobados.xlsx?${consulta}`}
            nombre={`Desaprobados_${anio}.xlsx`}
            deshabilitado={cargando || !!error || !grados.length}
          >
            Descargar en Excel (.xlsx)
          </BotonDescargar>
        </div>

        {reporte && !error && reporte.con_notas && (
          <div className="space-y-4 text-sm text-gray-600">
            <p>
              <b className="text-[#701C32]">{plural(reporte.desaprobados, "alumno", "alumnos")}</b> de{" "}
              {reporte.matriculados} con al menos {reporte.tipo === "VERANO" ? "un curso" : "un área"} por debajo
              de {reporte.nota_minima}.{" "}
              {reporte.tipo !== "VERANO" && "Con 1 a 3 áreas se requiere nivelación y con 4 o más se repite; un curso " +
                "desaprobado no cuenta si su área está aprobada. "}
              A los exonerados de Religión no se les cuenta ese curso.
              {reporte.promovidos > 0 && (
                ` ${reporte.promovidos === 1 ? "Uno de ellos pasa" : `${reporte.promovidos} de ellos pasan`} de grado ` +
                "igualmente: en 1.° de primaria no se repite, y quien recupera sus áreas también pasa."
              )}
            </p>
            {reporte.en_curso && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
                El año {reporte.anio} sigue en curso: son los promedios que llevan hasta hoy y pueden cambiar.
                Quién repite se sabrá al cerrar el año.
              </p>
            )}
            {(filtros.length > 0 || reporte.retirados > 0) && (
              <div className="flex flex-col md:flex-row md:items-center gap-x-6 gap-y-3">
                {filtros.length > 0 && (
                  <div role="group" aria-label="Filtrar por situación" className="flex flex-wrap gap-2">
                    {filtros.map(([valor, texto, cantidad]) => (
                      <button
                        key={valor}
                        type="button"
                        aria-pressed={filtro === valor}
                        onClick={() => setFiltro(valor)}
                        className={`rounded-lg border px-3 py-1.5 text-sm font-bold transition-colors ${filtro === valor
                          ? "border-[#093E7A] bg-[#093E7A] text-white"
                          : "border-gray-300 bg-white text-gray-600 hover:border-[#093E7A] hover:text-[#093E7A]"}`}
                      >
                        {texto} ({cantidad})
                      </button>
                    ))}
                  </div>
                )}
                {reporte.retirados > 0 && (
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={retirados} onChange={(e) => setRetirados(e.target.checked)}
                           className="w-4 h-4 rounded border-gray-300 text-[#701C32] focus:ring-[#701C32]" />
                    Incluir retirados ({reporte.retirados})
                  </label>
                )}
              </div>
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
        : !grados.length ? <SinDesaprobados reporte={reporte} filtro={filtro} />
        : (
          <div className={`space-y-3 transition-opacity ${cargando ? "opacity-60" : ""}`} aria-busy={cargando}>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setAbiertos(todosAbiertos ? new Set() : new Set(grados.map((g) => g.id)))}
                className="text-sm font-bold text-[#093E7A] hover:underline"
              >
                {todosAbiertos ? "Cerrar todos" : "Abrir todos"}
              </button>
            </div>
            {grados.map((g) => {
              const abierto = abiertos.has(g.id);
              return (
                <section key={g.id} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                  <h2>
                    <button
                      type="button"
                      onClick={() => alternar(g.id)}
                      aria-expanded={abierto}
                      aria-controls={`grado-${g.id}`}
                      className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FFF1E3]/60 ${abierto ? "bg-[#FFF1E3]" : ""}`}
                    >
                      <span className="flex-1 min-w-0 font-bold text-[#701C32]">{g.grado}</span>
                      <span className="text-sm text-gray-600 text-right">
                        {filtro || retirados
                          ? plural(g.alumnos.length, "alumno", "alumnos")
                          : `${g.desaprobados} de ${g.matriculados} alumnos`}
                      </span>
                      <ChevronDown size={18} aria-hidden="true"
                                   className={`shrink-0 text-gray-500 transition-transform ${abierto ? "rotate-180" : ""}`} />
                    </button>
                  </h2>
                  {abierto && (
                    <div id={`grado-${g.id}`} className="border-t border-gray-200">
                      <ListaGrado grado={g} conSituacion={!!reporte?.evaluado || retirados}
                                  porCurso={reporte.tipo === "VERANO"} />
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
    </div>
  );
}

export default function ReporteDesaprobadosPage() {
  return (
    <RoleGuard modulo="reportes" subModulo="desaprobados">
      <div className="min-h-full bg-[#F2F4F7]">
        <Cabecera icono={ClipboardX} titulo="Alumnos Desaprobados"
                  descripcion="Quién desaprobó áreas en el año, separado por grado, con los cursos que debe de cada una." />
        <div className="max-w-6xl mx-auto p-4 md:p-8"><Contenido /></div>
      </div>
    </RoleGuard>
  );
}
