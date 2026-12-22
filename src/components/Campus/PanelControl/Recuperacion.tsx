"use client";

/**
 * Gestión de Estudiantes → Recuperación.
 *
 * Los alumnos que cerraron el año con 1 a 3 áreas desaprobadas. El padre va al
 * colegio y aquí se marca lo que decidió: «Examen» (se crea un cobro por cada
 * curso que debe de esas áreas) o «Verano». Pagado el examen se registra su
 * nota, y el servidor recalcula el promedio del área.
 *
 * Las reglas están en el servidor (app/modules/nivelacion/service.py); esta
 * pantalla solo enseña lo que él responde.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import { usePermisos } from "@/src/hooks/usePermisos";
import { AvisoError, Cargando } from "@/src/components/Reportes/comun";
import { BuscadorLista, coincideAlumno } from "@/src/components/Campus/PanelControl/BuscadorLista";

type Opcion = "EXAMEN" | "VERANO";
interface Cobro { id_pago: number; estado: string; monto: number; vence: string | null; vencido: boolean }
interface Curso {
  id_curso_desaprobado: number; nombre: string; promedio: number | null;
  recuperado: boolean; nota: number | null; pago: Cobro | null;
}
interface Area {
  id_area: number | null; anio: string; anterior: boolean; nombre: string;
  promedio: number | null; promedio_final: number | null; recuperada: boolean; cursos: Curso[];
}
interface Alumno {
  id_alumno: number; dni: string | null; alumno: string; grado: string | null; seccion: string | null;
  situacion: string; opcion: Opcion | null; areas: Area[];
}
interface Lista {
  anios: string[]; anio: string | null; nota_minima: number; falta_sql: boolean;
  plantilla: { nombre: string | null; costo: number | null; vence: string | null; error: string | null } | null;
  alumnos: Alumno[];
}

const esLista = (d: unknown): d is Lista =>
  !!d && typeof d === "object" && Array.isArray((d as Lista).alumnos) && Array.isArray((d as Lista).anios);

const soles = (n: number) =>
  `S/\u00a0${Number(n || 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const fecha = (iso: string | null) => {
  const [a, m, d] = (iso ?? "").split("-");
  return a && m && d ? `${d}/${m}/${a}` : "—";
};
const dosCifras = (n: number) => String(n).padStart(2, "0");

const SIN_CONEXION = "No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.";

type Filtro = "TODOS" | "SIN_ELEGIR" | "EXAMEN" | "VERANO" | "RECUPERADO" | "NO_RECUPERADO";
const grupoDe = (a: Alumno): Exclude<Filtro, "TODOS"> =>
  a.situacion === "RECUPERADO" || a.situacion === "NO_RECUPERADO" ? a.situacion : a.opcion ?? "SIN_ELEGIR";

const GRUPOS: Record<Exclude<Filtro, "TODOS">, { filtro: string; insignia: string; color: string }> = {
  SIN_ELEGIR: { filtro: "Sin elegir", insignia: "Falta elegir", color: "bg-amber-50 text-amber-800" },
  EXAMEN: { filtro: "Examen", insignia: "Dará examen", color: "bg-[#093E7A]/10 text-[#093E7A]" },
  VERANO: { filtro: "Verano", insignia: "Irá a verano", color: "bg-[#FFF1E3] text-[#701C32]" },
  RECUPERADO: { filtro: "Recuperaron", insignia: "Recuperó", color: "bg-green-50 text-green-800" },
  NO_RECUPERADO: { filtro: "No recuperaron", insignia: "No recuperó", color: "bg-red-50 text-red-700" },
};

const cursosDe = (a: Alumno) => a.areas.flatMap((x) => x.cursos);
/** Los que faltan recuperar y todavía no tienen su cobro. */
const cursosPorCobrar = (a: Alumno) => cursosDe(a).filter((c) => !c.recuperado && !c.pago && c.nota === null);

function EstadoCobro({ curso }: { curso: Curso }) {
  const base = "inline-block rounded px-2 py-0.5 text-[11px] font-bold";
  const { pago } = curso;
  if (!pago) return <span className={`${base} bg-gray-100 text-gray-600`}>Sin cobro</span>;
  if (pago.estado === "PAGADO") return <span className={`${base} bg-green-50 text-green-800`}>Pagado</span>;
  return (
    <span className={`${base} ${pago.vencido ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
      {soles(pago.monto)} · {pago.vencido ? "venció" : "vence"} {fecha(pago.vence)}
    </span>
  );
}

function Areas({ alumno, notas, onNota, puedeCalificar }: {
  alumno: Alumno; notas: Record<number, string>; puedeCalificar: boolean;
  onNota: (id: number, valor: string) => void;
}) {
  const conExamen = alumno.opcion === "EXAMEN";
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {alumno.areas.map((a) => (
        <section key={`${a.anio}-${a.id_area}`} className="rounded-xl border border-gray-200 bg-white overflow-hidden">
          <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-gray-50 px-3 py-2">
            <h4 className="text-xs font-black text-gray-800">
              {a.nombre}{a.anterior && <span className="font-bold text-gray-500"> · {a.anio}</span>}
            </h4>
            <p className="text-xs text-gray-600">
              Promedio{" "}
              <b className="text-red-700">{a.promedio === null ? "—" : dosCifras(a.promedio)}</b>
              {a.promedio_final !== null && (
                <> → <b className={a.recuperada ? "text-green-800" : "text-red-700"}>{dosCifras(a.promedio_final)}</b></>
              )}
              {a.recuperada && <b className="text-green-800"> · recuperada</b>}
            </p>
          </header>
          <ul className="divide-y divide-gray-100">
            {a.cursos.map((c) => {
              const id = c.id_curso_desaprobado;
              const pagado = c.pago?.estado === "PAGADO";
              return (
                <li key={id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2 text-sm text-gray-700">
                  <span className="min-w-0">
                    {c.nombre} <b className="text-red-700">{c.promedio === null ? "" : c.promedio.toFixed(2)}</b>
                  </span>
                  {conExamen && (
                    <span className="flex items-center gap-2">
                      <EstadoCobro curso={c} />
                      {pagado && (puedeCalificar ? (
                        <label className="flex items-center gap-1.5 text-xs text-gray-600">
                          Nota
                          <input
                            type="number" min={0} max={20} step="0.01" inputMode="decimal"
                            value={notas[id] ?? (c.nota === null ? "" : String(c.nota))}
                            onChange={(e) => onNota(id, e.target.value)}
                            aria-label={`Nota del examen de ${c.nombre}`}
                            className="w-20 rounded-lg border border-gray-300 px-2 py-1 text-sm text-gray-800 outline-none focus:border-[#093E7A] focus:ring-2 focus:ring-[#093E7A]/20"
                          />
                        </label>
                      ) : c.nota !== null && <b className="text-xs">Nota {c.nota}</b>)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Confirmar({ alumno, opcion, plantilla, guardando, onCerrar, onConfirmar }: {
  alumno: Alumno; opcion: Opcion | null; plantilla: Lista["plantilla"]; guardando: boolean;
  onCerrar: () => void; onConfirmar: () => void;
}) {
  const porCobrar = opcion === "EXAMEN" ? cursosPorCobrar(alumno) : [];
  const seAnulan = opcion !== "EXAMEN"
    ? cursosDe(alumno).filter((c) => c.pago && c.pago.estado !== "PAGADO").length : 0;
  const costo = plantilla?.costo ?? 0;
  const sinPlantilla = porCobrar.length > 0 && !!plantilla?.error;

  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => { if (e.key === "Escape" && !guardando) onCerrar(); };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [guardando, onCerrar]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-recuperacion"
           className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 bg-[#701C32] text-white shrink-0">
          <h3 id="titulo-recuperacion" className="font-black text-base">
            {opcion === "EXAMEN" ? "Examen de recuperación" : opcion === "VERANO" ? "Recuperar en verano" : "Quitar la elección"}
          </h3>
          <button type="button" onClick={onCerrar} disabled={guardando} aria-label="Cerrar"
                  className="p-1 rounded-lg hover:bg-white/15 disabled:opacity-50"><X size={20} /></button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-sm text-gray-700">
          <div className="bg-[#FFF1E3] rounded-xl px-4 py-3">
            <p className="font-bold text-gray-800">{alumno.alumno}</p>
            <p className="text-xs text-gray-600">
              DNI {alumno.dni ?? "—"} · {alumno.grado ?? "Sin grado"}{alumno.seccion && ` «${alumno.seccion}»`}
            </p>
          </div>

          {opcion === "EXAMEN" && (porCobrar.length > 0 && !sinPlantilla ? (
            <>
              <p>Se {porCobrar.length === 1 ? "creará este cobro" : `crearán estos ${porCobrar.length} cobros, uno por curso`}:</p>
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {alumno.areas.flatMap((a) => a.cursos.filter((c) => porCobrar.includes(c)).map((c) => (
                  <li key={c.id_curso_desaprobado} className="flex justify-between gap-3 px-3 py-2">
                    <span className="min-w-0">{c.nombre} <span className="text-xs text-gray-500">· {a.nombre}</span></span>
                    <b className="shrink-0">{soles(costo)}</b>
                  </li>
                )))}
                <li className="flex justify-between gap-3 px-3 py-2 bg-gray-50 font-black text-[#701C32]">
                  <span>Total</span><span>{soles(costo * porCobrar.length)}</span>
                </li>
              </ul>
              <p className="text-xs text-gray-600">
                {porCobrar.length === 1 ? `Vence el ${fecha(plantilla?.vence ?? null)}.`
                  : `El primero vence el ${fecha(plantilla?.vence ?? null)} y los demás los días anteriores: el BCP no acepta dos cobros del mismo alumno con la misma fecha.`}
              </p>
            </>
          ) : !sinPlantilla && <p>Ya tiene creados todos sus cobros.</p>)}

          {sinPlantilla && (
            <p role="alert" className="flex items-start gap-2 text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {plantilla?.error}
            </p>
          )}

          {opcion === "VERANO" && (
            <p>Quedará anotado que recuperará sus cursos en verano. No se crea ningún cobro ni matrícula de verano.</p>
          )}
          {opcion === null && <p>Volverá a quedar sin elegir, como si el padre todavía no hubiera venido.</p>}
          {seAnulan > 0 && (
            <p className="text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
              Se {seAnulan === 1 ? "anulará su cobro" : `anularán sus ${seAnulan} cobros`} de examen sin pagar.
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100 bg-gray-50 shrink-0">
          <button type="button" onClick={onCerrar} disabled={guardando}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-bold text-gray-700 hover:bg-white disabled:opacity-50">
            Cancelar
          </button>
          <button type="button" onClick={onConfirmar} disabled={guardando || sinPlantilla}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#701C32] text-white text-sm font-bold hover:bg-[#5a1628] disabled:opacity-50 disabled:cursor-not-allowed">
            {guardando && <Loader2 size={15} className="animate-spin" />}
            {guardando ? "Guardando…" : "Confirmar"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Recuperacion() {
  const { acciones } = usePermisos();
  const puede = acciones("gestion_estudiantes", "recuperacion");

  const [lista, setLista] = useState<Lista | null>(null);
  const [anio, setAnio] = useState("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("TODOS");
  const [abierto, setAbierto] = useState<number | null>(null);
  const [notas, setNotas] = useState<Record<number, string>>({});
  const [porConfirmar, setPorConfirmar] = useState<{ alumno: Alumno; opcion: Opcion | null } | null>(null);
  const [guardando, setGuardando] = useState(false);
  // El estado tarda un render en apagar los botones: sin esto, un doble clic envía dos veces.
  const ocupado = useRef(false);
  // Si se cambia de año rápido, solo vale la última respuesta.
  const peticion = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++peticion.current;
    const vigente = () => mia === peticion.current;
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch(`/nivelacion/${anio && `?anio=${encodeURIComponent(anio)}`}`);
      if (!res.ok) {
        const mensaje = await mensajeDeError(res, "No se pudo cargar la lista de alumnos en nivelación.");
        if (vigente()) setError(mensaje);
        return;
      }
      const datos = await res.json();
      if (!vigente()) return;
      if (esLista(datos)) setLista(datos);
      else setError("El servidor respondió algo inesperado. Recarga la página.");
    } catch {
      if (vigente()) setError(SIN_CONEXION);
    } finally {
      if (vigente()) setCargando(false);
    }
  }, [anio]);

  useEffect(() => { cargar(); }, [cargar]);

  const alumnos = useMemo(() => lista?.alumnos ?? [], [lista]);
  const conteo = useMemo(() => {
    const n: Record<Filtro, number> = { TODOS: alumnos.length, SIN_ELEGIR: 0, EXAMEN: 0, VERANO: 0, RECUPERADO: 0, NO_RECUPERADO: 0 };
    for (const a of alumnos) n[grupoDe(a)]++;
    return n;
  }, [alumnos]);
  const visibles = useMemo(
    () => alumnos.filter((a) => (filtro === "TODOS" || grupoDe(a) === filtro) && coincideAlumno(a.alumno, a.dni, busqueda)),
    [alumnos, filtro, busqueda]);

  const abrir = (id: number | null) => { setAbierto(id); setNotas({}); };

  /** Envía un cambio de un alumno y pone en la lista cómo quedó. */
  const guardar = async (ruta: string, metodo: "POST" | "PUT", cuerpo: object, porDefecto: string): Promise<boolean> => {
    if (ocupado.current) return false;
    ocupado.current = true;
    setGuardando(true);
    try {
      const res = await apiFetch(ruta, { method: metodo, body: JSON.stringify(cuerpo) });
      if (!res.ok) {
        toast.error(await mensajeDeError(res, porDefecto), { duration: 9000 });
        // Lo que se ve ya no es lo que hay (otra persona lo cambió, o pagó).
        if (res.status === 404 || res.status === 409) { setPorConfirmar(null); cargar(); }
        return false;
      }
      const datos = await res.json().catch(() => null);
      toast.success(datos?.mensaje || "Guardado", { duration: 7000 });
      const nuevo: Alumno | undefined = datos?.alumno;
      if (Array.isArray(nuevo?.areas)) {
        setLista((previa) => previa && ({
          ...previa, alumnos: previa.alumnos.map((a) => (a.id_alumno === nuevo.id_alumno ? nuevo : a)),
        }));
      } else cargar();
      return true;
    } catch {
      toast.error("No hay conexión con el servidor. Recarga la lista para ver si se guardó.", { duration: 9000 });
      return false;
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  };

  const confirmarOpcion = async () => {
    if (!porConfirmar || !lista?.anio) return;
    const { alumno, opcion } = porConfirmar;
    const bien = await guardar(`/nivelacion/${alumno.id_alumno}/opcion`, "POST",
      { anio: lista.anio, opcion }, "No se pudo guardar la elección. No se cambió nada.");
    if (bien) {
      setPorConfirmar(null);
      abrir(alumno.id_alumno);
    }
  };

  const guardarNotas = async (alumno: Alumno) => {
    if (!lista?.anio) return;
    const cambios: { id_curso_desaprobado: number; nota: number | null }[] = [];
    for (const c of cursosDe(alumno)) {
      const escrito = notas[c.id_curso_desaprobado];
      if (escrito === undefined) continue;
      const nota = escrito.trim() === "" ? null : Number(escrito.replace(",", "."));
      if (nota !== null && (!Number.isFinite(nota) || nota < 0 || nota > 20)) {
        toast.error(`La nota de ${c.nombre} tiene que ser un número de 0 a 20.`);
        return;
      }
      if (nota !== c.nota) cambios.push({ id_curso_desaprobado: c.id_curso_desaprobado, nota });
    }
    if (!cambios.length) { toast.info("No hay notas nuevas que guardar."); return; }
    const bien = await guardar(`/nivelacion/${alumno.id_alumno}/notas`, "PUT",
      { anio: lista.anio, notas: cambios }, "No se pudieron guardar las notas. No se cambió nada.");
    if (bien) setNotas({});
  };

  if (!lista) return error ? <AvisoError mensaje={error} onReintentar={cargar} /> : <Cargando />;

  const boton = "px-3 py-1.5 rounded-lg text-xs font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-lg font-black text-[#701C32]">Recuperación{lista.anio && ` ${lista.anio}`}</h2>
          <p className="text-sm text-gray-600">
            Alumnos que cerraron el año con 1 a 3 áreas desaprobadas. Marca lo que decidió su apoderado. Un área se recupera
            cuando su promedio, con las notas de los exámenes, llega a {lista.nota_minima}.
          </p>
        </div>
        {lista.anios.length > 1 && (
          <label className="text-xs font-bold text-gray-600">
            Año académico
            <select value={lista.anio ?? ""} disabled={cargando || guardando}
                    onChange={(e) => { setAnio(e.target.value); setFiltro("TODOS"); abrir(null); }}
                    className="mt-1 block w-full lg:w-44 bg-white border border-gray-300 rounded-lg text-sm font-bold text-[#093E7A] py-2 px-3 outline-none focus:border-[#093E7A]">
              {lista.anios.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        )}
      </div>

      {(lista.falta_sql || lista.plantilla?.error) && (
        <p role="alert" className="flex items-start gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          {lista.falta_sql
            ? "Falta ejecutar el SQL 45 en la base de datos: se ve la lista, pero todavía no se puede guardar nada."
            : lista.plantilla?.error}
        </p>
      )}

      {error ? <AvisoError mensaje={error} onReintentar={cargar} /> : !alumnos.length ? (
        <p className="bg-white rounded-2xl border border-gray-100 shadow-sm p-10 text-center text-gray-500">
          {lista.anio ? `Ningún alumno requiere nivelación en ${lista.anio}.`
            : "Todavía no hay alumnos en nivelación: salen aquí al cerrar el año académico."}
        </p>
      ) : (
        <>
          <div className="flex flex-col 2xl:flex-row 2xl:items-start justify-between gap-3">
            <div className="flex-1"><BuscadorLista valor={busqueda} onCambiar={setBusqueda} total={alumnos.length} visibles={visibles.length} /></div>
            <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-2">
              {(["TODOS", ...Object.keys(GRUPOS)] as Filtro[]).map((f) => (
                <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${filtro === f
                          ? "border-[#093E7A] bg-[#093E7A] text-white"
                          : "border-gray-300 bg-white text-gray-600 hover:border-[#093E7A] hover:text-[#093E7A]"}`}>
                  {f === "TODOS" ? "Todos" : GRUPOS[f].filtro} ({conteo[f]})
                </button>
              ))}
            </div>
          </div>

          {!visibles.length ? (
            <p className="bg-white rounded-xl border border-gray-200 p-8 text-center text-sm text-gray-500">
              Ningún alumno coincide con lo que buscas.
            </p>
          ) : (
            <ul className={`space-y-2 transition-opacity ${cargando ? "opacity-60" : ""}`} aria-busy={cargando}>
              {visibles.map((a) => {
                const grupo = grupoDe(a);
                const desplegado = abierto === a.id_alumno;
                const cursos = cursosDe(a);
                const cambiable = !cursos.some((c) => c.nota !== null || c.pago?.estado === "PAGADO")
                  && grupo !== "RECUPERADO" && grupo !== "NO_RECUPERADO";
                const faltanCobros = a.opcion === "EXAMEN" && cursosPorCobrar(a).length > 0;
                const sinNota = cursos.some((c) => c.pago?.estado === "PAGADO");
                return (
                  <li key={a.id_alumno} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                    <button type="button" onClick={() => abrir(desplegado ? null : a.id_alumno)}
                            aria-expanded={desplegado} aria-controls={`recuperacion-${a.id_alumno}`}
                            className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FFF1E3]/60 ${desplegado ? "bg-[#FFF1E3]/60" : ""}`}>
                      <span className="flex-1 min-w-0">
                        <span className="block font-bold text-sm text-gray-800">{a.alumno}</span>
                        <span className="block text-xs text-gray-500">
                          DNI {a.dni ?? "—"} · {a.grado ?? "Sin grado"}{a.seccion && ` «${a.seccion}»`} ·{" "}
                          {plural(a.areas.length, "área", "áreas")}, {plural(cursos.length, "curso", "cursos")}
                        </span>
                      </span>
                      <span className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-bold ${GRUPOS[grupo].color}`}>{GRUPOS[grupo].insignia}</span>
                      <ChevronDown size={18} aria-hidden="true"
                                   className={`shrink-0 text-gray-500 transition-transform ${desplegado ? "rotate-180" : ""}`} />
                    </button>

                    {desplegado && (
                      <div id={`recuperacion-${a.id_alumno}`} className="border-t border-gray-200 bg-gray-50/60 p-4 space-y-4">
                        <Areas alumno={a} notas={notas} puedeCalificar={puede.agregar && !guardando}
                               onNota={(id, valor) => setNotas((previas) => ({ ...previas, [id]: valor }))} />
                        <div className="flex flex-wrap items-center gap-2">
                          {puede.editar && cambiable && (["EXAMEN", "VERANO"] as Opcion[]).map((o) => (
                            <button key={o} type="button" aria-pressed={a.opcion === o} disabled={guardando || lista.falta_sql || a.opcion === o}
                                    onClick={() => setPorConfirmar({ alumno: a, opcion: o })}
                                    className={`${boton} ${a.opcion === o ? "bg-[#701C32] text-white disabled:opacity-100" : "bg-white border border-[#701C32]/40 text-[#701C32] hover:bg-[#FFF1E3]"}`}>
                              {o === "EXAMEN" ? "Examen" : "Verano"}
                            </button>
                          ))}
                          {puede.editar && faltanCobros && (
                            <button type="button" disabled={guardando} onClick={() => setPorConfirmar({ alumno: a, opcion: "EXAMEN" })}
                                    className={`${boton} bg-[#093E7A] text-white hover:bg-[#073365]`}>
                              Crear los cobros que faltan
                            </button>
                          )}
                          {puede.editar && cambiable && a.opcion && (
                            <button type="button" disabled={guardando} onClick={() => setPorConfirmar({ alumno: a, opcion: null })}
                                    className="px-2 py-1.5 text-xs font-bold text-gray-500 hover:text-[#701C32] hover:underline disabled:opacity-50">
                              Quitar elección
                            </button>
                          )}
                          {!puede.editar && !a.opcion && (
                            <p className="text-xs text-gray-500">No tienes permiso para elegir examen o verano.</p>
                          )}
                          {puede.agregar && a.opcion === "EXAMEN" && sinNota && (
                            <button type="button" disabled={guardando || !Object.keys(notas).length} onClick={() => guardarNotas(a)}
                                    className={`${boton} ml-auto inline-flex items-center gap-2 bg-[#093E7A] text-white hover:bg-[#073365]`}>
                              {guardando && <Loader2 size={14} className="animate-spin" />}
                              Guardar notas
                            </button>
                          )}
                        </div>
                        {a.opcion === "EXAMEN" && grupo === "EXAMEN" && (
                          <p className="text-xs text-gray-500">
                            La nota de cada examen se registra cuando está pagado. Reemplaza al promedio del curso, salvo que sea más baja.
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {porConfirmar && (
        <Confirmar alumno={porConfirmar.alumno} opcion={porConfirmar.opcion} plantilla={lista.plantilla}
                   guardando={guardando} onCerrar={() => setPorConfirmar(null)} onConfirmar={confirmarOpcion} />
      )}
    </div>
  );
}
