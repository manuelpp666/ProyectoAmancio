"use client";

/**
 * Renovar la matrícula de un alumno a mano, al año que se elija.
 *
 * Se abre desde Gestión de Estudiantes: el botón «Renovar manualmente» de la
 * pestaña Renovaciones (buscando al alumno) y el ícono de cada fila de la
 * pestaña Estudiantes (con el alumno ya elegido).
 *
 * Todo lo decide el servidor (enrollment/servicio_matricula.py): la pantalla
 * pide una vista previa cada vez que cambia algo y solo deja confirmar cuando
 * el servidor dice que se puede. Si al alumno le faltan pagos, se enseñan; solo
 * sigue quien tiene el permiso «Renovar con deuda», marcando la confirmación.
 * Igual si quedará con matrícula condicionada o si repite de grado, cada uno
 * con su permiso.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, Loader2, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/src/lib/api";

export interface AlumnoParaRenovar {
  id_alumno: number;
  nombres: string;
  apellidos: string;
  dni: string;
}

interface AnioOpcion { id: string; activo: boolean; inscripcion: string }
interface SeccionOpcion { id_seccion: number; nombre: string; libres: number; vacantes: number }
interface GradoOpcion { id_grado: number; nombre: string; nivel?: { nombre: string } }

interface VistaPrevia {
  alumno: AlumnoParaRenovar & { estado: string };
  origen: { anio: string; grado: string | null; seccion: string | null; condicion: string | null } | null;
  anio_destino: string;
  grado_calculado: { id_grado: number | null; nombre: string | null; egresa: boolean; evaluacion: string | null };
  grado: { id_grado: number; nombre: string } | null;
  condicion: string;
  seccion: { id_seccion: number; nombre: string; heredada: boolean } | null;
  deuda: {
    completo: boolean; cantidad: number; total: number; cantidad_vencida: number;
    cargos: { id_pago: number; concepto: string; monto: number; vencido: boolean }[];
  };
  puede_con_deuda: boolean;
  /** Permiso que hace falta por su condición; null si no hace falta ninguno. */
  permiso_condicion: "condicionada" | "repitentes" | null;
  puede_condicion: boolean;
  cobro: { nuevo: boolean; nombre: string; monto: number; vence: string | null; estado: string; exoneracion?: number } | null;
  avisos: string[];
  bloqueo: string | null;
  puede_renovar: boolean;
}

/** El detalle de error del servidor puede ser texto, lista (422) u objeto con `mensaje`. */
const leerError = async (res: Response, porDefecto: string): Promise<{ texto: string; codigo?: string }> => {
  if (res.status === 401) return { texto: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  try {
    const cuerpo = await res.json();
    const d = cuerpo?.detail;
    if (typeof d === "string" && d.trim()) return { texto: d };
    if (d && typeof d === "object" && !Array.isArray(d) && typeof d.mensaje === "string") {
      return { texto: d.mensaje, codigo: d.codigo };
    }
    if (Array.isArray(d) && d[0]?.msg) return { texto: d.map((e: { msg: string }) => e.msg).join(" · ") };
  } catch { /* sin JSON */ }
  return { texto: porDefecto };
};

const soles = (n: number) =>
  `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fechaCorta = (iso: string | null) => {
  if (!iso) return "—";
  const [a, m, d] = iso.split("-");
  return d && m && a ? `${d}/${m}/${a}` : iso;
};

const COLOR_CONDICION: Record<string, string> = {
  NORMAL: "bg-emerald-50 text-emerald-700",
  CONDICIONADA: "bg-amber-50 text-amber-700",
  REPITE: "bg-red-50 text-red-700",
};

export function RenovacionManual({ abierto, alumnoInicial, anioInicial, puedeEditar, onCerrar, onRenovado }: {
  abierto: boolean;
  alumnoInicial?: AlumnoParaRenovar | null;
  /** Año destino ya decidido (el de su solicitud); si no está disponible, el de siempre. */
  anioInicial?: string;
  puedeEditar: boolean;
  onCerrar: () => void;
  onRenovado: () => void;
}) {
  const [alumno, setAlumno] = useState<AlumnoParaRenovar | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<AlumnoParaRenovar[]>([]);
  const [buscando, setBuscando] = useState(false);

  const [anios, setAnios] = useState<AnioOpcion[]>([]);
  const [grados, setGrados] = useState<GradoOpcion[]>([]);
  const [secciones, setSecciones] = useState<SeccionOpcion[]>([]);
  const [errorOpciones, setErrorOpciones] = useState<string | null>(null);

  const [anio, setAnio] = useState("");
  const [idGrado, setIdGrado] = useState("");      // "" = el calculado
  const [idSeccion, setIdSeccion] = useState("");  // "" = la heredada
  const [comentario, setComentario] = useState("");
  const [confirmaDeuda, setConfirmaDeuda] = useState(false);
  const [confirmaCondicion, setConfirmaCondicion] = useState(false);

  const [vista, setVista] = useState<VistaPrevia | null>(null);
  const [cargandoVista, setCargandoVista] = useState(false);
  const [errorVista, setErrorVista] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const guardandoRef = useRef(false);
  const peticionVista = useRef(0);

  // --- Al abrir: reiniciar y cargar años y grados
  const cargarOpciones = useCallback(async () => {
    setErrorOpciones(null);
    try {
      const [rA, rG] = await Promise.all([
        apiFetch("/enrollment/opciones-inscripcion"),
        apiFetch("/academic/grados/"),
      ]);
      if (!rA.ok) throw new Error((await leerError(rA, "No se pudieron cargar los años.")).texto);
      const datos = await rA.json();
      const lista: AnioOpcion[] = datos.anios ?? [];
      setAnios(lista);
      // Por defecto, el primer año que no es el activo (el siguiente); si no hay, el sugerido.
      setAnio(lista.find((a) => a.id === anioInicial)?.id ?? (lista.find((a) => !a.activo)?.id) ?? datos.anio_sugerido ?? "");
      if (rG.ok) setGrados(await rG.json());
    } catch (e) {
      setErrorOpciones(e instanceof Error ? e.message : "No se pudieron cargar los años.");
    }
  }, [anioInicial]);

  useEffect(() => {
    if (!abierto) return;
    setAlumno(alumnoInicial ?? null);
    setBusqueda(""); setResultados([]);
    setIdGrado(""); setIdSeccion(""); setComentario(""); setConfirmaDeuda(false); setConfirmaCondicion(false);
    setVista(null); setErrorVista(null);
    cargarOpciones();
  }, [abierto, alumnoInicial, cargarOpciones]);

  // --- Búsqueda de alumno (con espera para no consultar en cada tecla)
  useEffect(() => {
    if (!abierto || alumno) return;
    const termino = busqueda.trim();
    if (termino.length < 3) { setResultados([]); return; }
    let vigente = true;
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const res = await apiFetch(`/alumnos/?busqueda=${encodeURIComponent(termino)}&estado=TODOS`);
        const datos = res.ok ? await res.json() : [];
        if (vigente) setResultados(Array.isArray(datos) ? datos.slice(0, 8) : []);
      } catch {
        if (vigente) setResultados([]);
      } finally {
        if (vigente) setBuscando(false);
      }
    }, 350);
    return () => { vigente = false; clearTimeout(t); };
  }, [busqueda, alumno, abierto]);

  // --- Vista previa: cada vez que cambia alumno, año, grado o sección
  const pedirVista = useCallback(async () => {
    if (!alumno || !anio) { setVista(null); return; }
    const numero = ++peticionVista.current;
    setCargandoVista(true);
    setErrorVista(null);
    try {
      const p = new URLSearchParams({ id_alumno: String(alumno.id_alumno), id_anio_destino: anio });
      if (idGrado) p.append("id_grado", idGrado);
      if (idSeccion) p.append("id_seccion", idSeccion);
      const res = await apiFetch(`/enrollment/renovacion-manual/vista-previa?${p.toString()}`);
      if (numero !== peticionVista.current) return; // llegó tarde: ya se pidió otra
      if (!res.ok) {
        setVista(null);
        setErrorVista((await leerError(res, "No se pudo calcular la renovación.")).texto);
        return;
      }
      setVista(await res.json());
    } catch {
      if (numero === peticionVista.current) {
        setVista(null);
        setErrorVista("No se pudo conectar con el servidor.");
      }
    } finally {
      if (numero === peticionVista.current) setCargandoVista(false);
    }
  }, [alumno, anio, idGrado, idSeccion]);

  useEffect(() => { if (abierto) pedirVista(); }, [abierto, pedirVista]);

  // Lo confirmado es de este alumno para este año: con otro, se vuelve a pedir.
  useEffect(() => { setConfirmaDeuda(false); setConfirmaCondicion(false); }, [alumno, anio]);

  // --- Secciones del grado que se va a usar (el elegido o el calculado)
  const gradoEnUso = idGrado || (vista?.grado ? String(vista.grado.id_grado) : "");
  useEffect(() => {
    if (!abierto || !anio || !gradoEnUso) { setSecciones([]); return; }
    let vigente = true;
    (async () => {
      try {
        const res = await apiFetch(`/enrollment/opciones-inscripcion?id_anio=${encodeURIComponent(anio)}&id_grado=${gradoEnUso}`);
        const datos = res.ok ? await res.json() : null;
        if (vigente) setSecciones(datos?.secciones ?? []);
      } catch {
        if (vigente) setSecciones([]);
      }
    })();
    return () => { vigente = false; };
  }, [abierto, anio, gradoEnUso]);

  // Al cambiar de grado la sección elegida deja de valer.
  const cambiarGrado = (v: string) => { setIdGrado(v); setIdSeccion(""); };

  const tieneDeuda = !!vista && !vista.deuda.completo;
  const deudaSinPermiso = tieneDeuda && !vista?.puede_con_deuda;
  const pideCondicion = !!vista?.permiso_condicion;
  const puedeConfirmar = puedeEditar && !!vista?.puede_renovar && !cargandoVista && !guardando
    && (!tieneDeuda || (!deudaSinPermiso && confirmaDeuda))
    && (!pideCondicion || (!!vista?.puede_condicion && confirmaCondicion));

  const renovar = async () => {
    if (!alumno || !vista || !puedeConfirmar || guardandoRef.current) return;
    guardandoRef.current = true;
    setGuardando(true);
    try {
      const res = await apiFetch("/enrollment/renovacion-manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id_alumno: alumno.id_alumno,
          id_anio_destino: anio,
          id_grado: idGrado ? Number(idGrado) : null,
          id_seccion: idSeccion ? Number(idSeccion) : null,
          confirmar_deuda: confirmaDeuda,
          confirmar_condicion: confirmaCondicion,
          comentario: comentario.trim() || null,
        }),
      });
      if (!res.ok) {
        const { texto, codigo } = await leerError(res, "No se pudo renovar la matrícula.");
        toast.error(texto);
        // La situación cambió desde la vista previa (otra deuda, otra matrícula,
        // otros permisos): se recalcula y se vuelve a confirmar.
        if (res.status === 409 || codigo?.startsWith("DEUDA_") || codigo?.startsWith("CONDICION_")) {
          setConfirmaDeuda(false);
          setConfirmaCondicion(false);
          pedirVista();
        }
        return;
      }
      const datos = await res.json();
      toast.success(datos.mensaje || "Matrícula renovada");
      onRenovado();
      onCerrar();
    } catch {
      toast.error("No se pudo conectar con el servidor. No se cambió nada.");
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  if (!abierto) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#701C32] text-white shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw size={18} className="shrink-0" />
            <h3 className="font-black text-base truncate">Renovar matrícula manualmente</h3>
          </div>
          <button type="button" onClick={onCerrar} disabled={guardando} aria-label="Cerrar"
                  className="p-1 rounded-lg hover:bg-white/15 disabled:opacity-50">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {errorOpciones && (
            <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span className="flex-1">{errorOpciones}</span>
              <button type="button" onClick={cargarOpciones} className="text-xs font-bold underline">Reintentar</button>
            </div>
          )}

          {/* 1. Alumno */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-black uppercase tracking-wide text-gray-600">Estudiante</label>
            {alumno ? (
              <div className="flex items-center justify-between gap-3 bg-[#FFF1E3] rounded-xl px-4 py-3">
                <div className="min-w-0">
                  <p className="font-bold text-gray-800 truncate">{alumno.apellidos}, {alumno.nombres}</p>
                  <p className="text-xs text-gray-500">DNI {alumno.dni}</p>
                </div>
                {!alumnoInicial && (
                  <button type="button" onClick={() => { setAlumno(null); setVista(null); }}
                          className="text-xs font-bold text-[#701C32] hover:underline shrink-0">Cambiar</button>
                )}
              </div>
            ) : (
              <div className="relative">
                <Search size={16} className="absolute left-3 top-[13px] text-gray-400" />
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} autoFocus
                       placeholder="Busca por apellidos, nombres o DNI (mín. 3 letras)"
                       className="w-full pl-9 pr-9 py-2.5 border border-gray-200 rounded-lg text-sm outline-none focus:border-[#093E7A] focus:ring-2 focus:ring-[#093E7A]/15" />
                {buscando && <Loader2 size={16} className="absolute right-3 top-[13px] animate-spin text-gray-400" />}
                {resultados.length > 0 && (
                  <ul className="mt-1 border border-gray-200 rounded-lg divide-y divide-gray-100 max-h-56 overflow-y-auto">
                    {resultados.map((r) => (
                      <li key={r.id_alumno}>
                        <button type="button" onClick={() => { setAlumno(r); setResultados([]); }}
                                className="w-full text-left px-3 py-2 hover:bg-[#FFF1E3]/60 text-sm">
                          <span className="font-bold text-gray-800">{r.apellidos}, {r.nombres}</span>
                          <span className="text-gray-400 text-xs ml-2">DNI {r.dni}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {!buscando && busqueda.trim().length >= 3 && resultados.length === 0 && (
                  <p className="text-xs text-gray-400 mt-1">Sin resultados.</p>
                )}
              </div>
            )}
          </div>

          {/* 2. Año, grado y sección */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label className="text-[11px] font-black uppercase tracking-wide text-gray-600" htmlFor="ren-anio">Año destino</label>
              <select id="ren-anio" value={anio} onChange={(e) => { setAnio(e.target.value); setIdSeccion(""); }}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm bg-white outline-none focus:border-[#093E7A]">
                {anios.length === 0 && <option value="">No hay años disponibles</option>}
                {anios.map((a) => (
                  <option key={a.id} value={a.id}>{a.id}{a.activo ? " (activo)" : ""}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-black uppercase tracking-wide text-gray-600" htmlFor="ren-grado">Grado</label>
              <select id="ren-grado" value={idGrado} onChange={(e) => cambiarGrado(e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm bg-white outline-none focus:border-[#093E7A]">
                <option value="">
                  Automático{vista?.grado_calculado?.nombre ? ` (${vista.grado_calculado.nombre})`
                    : vista?.grado_calculado?.egresa ? " (egresa)" : ""}
                </option>
                {grados.map((g) => (
                  <option key={g.id_grado} value={g.id_grado}>{g.nombre}{g.nivel ? ` · ${g.nivel.nombre}` : ""}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-black uppercase tracking-wide text-gray-600" htmlFor="ren-seccion">Sección</label>
              <select id="ren-seccion" value={idSeccion} onChange={(e) => setIdSeccion(e.target.value)}
                      disabled={!gradoEnUso}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm bg-white outline-none focus:border-[#093E7A] disabled:bg-gray-50">
                <option value="">Automática (misma del año anterior)</option>
                {secciones.map((s) => (
                  <option key={s.id_seccion} value={s.id_seccion} disabled={s.libres <= 0}>
                    {s.nombre} · {s.libres <= 0 ? "llena" : `${s.libres} libre${s.libres === 1 ? "" : "s"}`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Vista previa */}
          {alumno && (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 bg-gray-50 border-b border-gray-100">
                <span className="text-[11px] font-black uppercase tracking-wide text-gray-600">Cómo quedará</span>
                {cargandoVista && <Loader2 size={14} className="animate-spin text-[#701C32]" />}
              </div>
              <div className="p-4 space-y-3 text-sm">
                {errorVista && (
                  <p className="flex items-start gap-2 text-red-700"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{errorVista}</p>
                )}
                {vista && (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700 font-bold">
                        {vista.origen ? `${vista.origen.anio} · ${vista.origen.grado ?? "—"}${vista.origen.seccion ? ` «${vista.origen.seccion}»` : ""}` : "Sin matrícula anterior"}
                      </span>
                      <ArrowRight size={16} className="text-[#093E7A]" />
                      <span className="px-2.5 py-1 rounded-lg bg-[#093E7A]/10 text-[#093E7A] font-bold">
                        {vista.anio_destino} · {vista.grado?.nombre ?? "—"}
                        {vista.seccion ? ` «${vista.seccion.nombre}»` : " (sin sección)"}
                      </span>
                      {!vista.bloqueo && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${COLOR_CONDICION[vista.condicion] ?? "bg-gray-100 text-gray-600"}`}>
                          {vista.condicion}
                        </span>
                      )}
                    </div>

                    {vista.bloqueo && (
                      <p className="flex items-start gap-2 text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {vista.bloqueo}
                      </p>
                    )}

                    {vista.cobro && !vista.bloqueo && (vista.cobro.estado === "EXONERADO" ? (
                      <p className="bg-[#FFF1E3] rounded-lg px-3 py-2 text-xs font-bold text-[#701C32]">
                        Exonerado al 100 %: no se le generará ningún cobro y quedará como ESTUDIANTE.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-[#FFF1E3] rounded-lg px-3 py-2 text-xs">
                        <span className="font-bold text-[#701C32]">
                          {vista.cobro.nuevo ? "Se generará el cobro: " : "Ya tiene el cobro: "}{vista.cobro.nombre}
                        </span>
                        <span className="text-gray-600">
                          {soles(vista.cobro.monto)} · vence {fechaCorta(vista.cobro.vence)}
                          {!vista.cobro.nuevo && ` · ${vista.cobro.estado.toLowerCase()}`}
                          {!!vista.cobro.exoneracion && ` · con ${vista.cobro.exoneracion} % de exoneración`}
                        </span>
                      </div>
                    ))}

                    {vista.avisos.length > 0 && (
                      <ul className="list-disc pl-5 space-y-1 text-gray-600 text-xs">
                        {vista.avisos.map((a, i) => <li key={i}>{a}</li>)}
                      </ul>
                    )}

                    {pideCondicion && !vista.bloqueo && (
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-2">
                        <p className="font-bold">
                          {vista.permiso_condicion === "repitentes"
                            ? "Repite de grado por desaprobar 4 o más áreas"
                            : "Pasará con matrícula condicionada: no recuperó todas sus áreas"}
                        </p>
                        {vista.puede_condicion ? (
                          <label className="flex items-start gap-2 cursor-pointer">
                            <input type="checkbox" checked={confirmaCondicion} onChange={(e) => setConfirmaCondicion(e.target.checked)}
                                   disabled={!puedeEditar || guardando} className="mt-0.5 accent-[#701C32]" />
                            <span>
                              {vista.permiso_condicion === "repitentes"
                                ? "Confirmo que quiero matricularlo otra vez en el mismo grado."
                                : "Apruebo su matrícula condicionada."}
                            </span>
                          </label>
                        ) : (
                          <p className="flex items-start gap-2 font-bold text-[#701C32]">
                            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                            No tienes el permiso «{vista.permiso_condicion === "repitentes"
                              ? "Renovar a quien repite" : "Aprobar matrícula condicionada"}». Pídeselo a quien administra
                            los permisos del panel.
                          </p>
                        )}
                      </div>
                    )}

                    {tieneDeuda && !vista.bloqueo && (
                      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900 space-y-2">
                        <p className="font-bold">
                          Debe {vista.deuda.cantidad} pago{vista.deuda.cantidad === 1 ? "" : "s"} por {soles(vista.deuda.total)}
                        </p>
                        <ul className="max-h-36 overflow-y-auto divide-y divide-amber-100 bg-white/70 rounded-lg border border-amber-100">
                          {vista.deuda.cargos.map((c) => (
                            <li key={c.id_pago} className="flex justify-between gap-3 px-3 py-1.5">
                              <span className="min-w-0 break-words">
                                {c.concepto}{c.vencido && <b className="text-red-600"> · vencido</b>}
                              </span>
                              <span className="font-bold shrink-0">{soles(c.monto)}</span>
                            </li>
                          ))}
                        </ul>
                        {deudaSinPermiso ? (
                          <p className="flex items-start gap-2 font-bold text-[#701C32]">
                            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                            No tienes permiso para renovar alumnos con deuda. Pídeselo a quien administra los permisos del panel.
                          </p>
                        ) : (
                          <label className="flex items-start gap-2 cursor-pointer">
                            <input type="checkbox" checked={confirmaDeuda} onChange={(e) => setConfirmaDeuda(e.target.checked)}
                                   disabled={!puedeEditar || guardando} className="mt-0.5 accent-[#701C32]" />
                            <span>Confirmo que igual quiero renovar su matrícula con esta deuda.</span>
                          </label>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[11px] font-black uppercase tracking-wide text-gray-600" htmlFor="ren-coment">Comentario (opcional)</label>
            <textarea id="ren-coment" value={comentario} onChange={(e) => setComentario(e.target.value.slice(0, 500))} rows={2}
                      placeholder="Ej.: renovación fuera de plazo autorizada por Dirección"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#093E7A] resize-none" />
          </div>
        </div>

        {/* Pie */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 border-t border-gray-100 bg-gray-50 shrink-0">
          <p className="text-[11px] text-gray-500">
            {!puedeEditar ? "Solo lectura: no tienes permiso para renovar matrículas."
              : "No depende de las fechas de inscripción. Queda como renovación aprobada, con su cobro de matrícula; al pagarlo será ESTUDIANTE y se generan sus pensiones."}
          </p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onCerrar} disabled={guardando}
                    className="px-4 py-2 rounded-lg border border-gray-300 text-sm font-bold text-gray-700 hover:bg-white disabled:opacity-50">
              Cancelar
            </button>
            <button type="button" onClick={renovar} disabled={!puedeConfirmar}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#701C32] text-white text-sm font-bold hover:bg-[#5a1628] disabled:opacity-50 disabled:cursor-not-allowed">
              {guardando && <Loader2 size={15} className="animate-spin" />}
              {guardando ? "Renovando…" : "Renovar matrícula"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
