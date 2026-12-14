"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Bell, BellOff, Mail, Loader2, Save, RotateCcw, AlertCircle, Info, Lock,
  GraduationCap, Users, BookOpen, ClipboardCheck, HeartHandshake, ShieldCheck,
} from "lucide-react";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import { RoleGuard } from "@/src/components/auth/RoleGuard";
import { usePermisos } from "@/src/hooks/usePermisos";

/**
 * Panel → Notificaciones.
 *
 * Enciende o apaga cada aviso que manda el sistema, agrupado por quién lo
 * recibe. El catálogo lo manda el servidor (app/core/util/notificaciones.py):
 * aquí no se repite la lista, así un aviso nuevo aparece sin tocar esta
 * pantalla.
 */

type Canal = "CAMPANITA" | "CORREO";

interface Aviso {
  clave: string;
  nombre: string;
  canal: Canal;
  detalle: string;
  activa?: boolean;
}

interface Grupo {
  rol: string;
  nombre: string;
  avisos: Aviso[];
}

interface Respuesta {
  grupos: Grupo[];
  siempre_activos: Aviso[];
}

const ICONO_ROL: Record<string, typeof Bell> = {
  ALUMNO: GraduationCap,
  APODERADO: Users,
  DOCENTE: BookOpen,
  AUXILIAR: ClipboardCheck,
  PSICOLOGO: HeartHandshake,
  ADMIN: ShieldCheck,
};

const ACLARACION_ROL: Record<string, string> = {
  APODERADO: "No tienen cuenta en el campus: solo reciben correos.",
};

/** Valida lo que llega del servidor para no pintar una pantalla rota. */
const esRespuesta = (d: unknown): d is Respuesta =>
  !!d && typeof d === "object" && Array.isArray((d as Respuesta).grupos);

const aMapa = (grupos: Grupo[]): Record<string, boolean> => {
  const m: Record<string, boolean> = {};
  for (const g of grupos) for (const a of g.avisos) m[a.clave] = a.activa !== false;
  return m;
};

function Interruptor({ activo, onClick, disabled, etiqueta }: {
  activo: boolean;
  onClick: () => void;
  disabled?: boolean;
  etiqueta: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={etiqueta}
      onClick={onClick}
      disabled={disabled}
      title={disabled ? "Solo lectura: no tienes permiso para cambiar esto" : undefined}
      className={`relative shrink-0 w-12 h-7 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#093E7A] focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
        activo ? "bg-[#701C32]" : "bg-gray-300"
      }`}
    >
      <span
        className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
          activo ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function EtiquetaCanal({ canal }: { canal: Canal }) {
  return canal === "CORREO" ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#093E7A]/10 text-[#093E7A] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
      <Mail size={11} /> Correo
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF1E3] text-[#701C32] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
      <Bell size={11} /> Campana
    </span>
  );
}

export default function NotificacionesPage() {
  const { acciones } = usePermisos();
  const puede = acciones("notificaciones");

  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [siempre, setSiempre] = useState<Aviso[]>([]);
  const [valores, setValores] = useState<Record<string, boolean>>({});
  const [originales, setOriginales] = useState<Record<string, boolean>>({});
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const guardandoRef = useRef(false);

  const aplicar = (datos: Respuesta) => {
    const mapa = aMapa(datos.grupos);
    setGrupos(datos.grupos);
    setSiempre(Array.isArray(datos.siempre_activos) ? datos.siempre_activos : []);
    setValores(mapa);
    setOriginales(mapa);
  };

  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const res = await apiFetch("/config-notificaciones/");
      if (!res.ok) {
        setErrorCarga(await mensajeDeError(res, "No se pudo cargar la configuración de notificaciones."));
        return;
      }
      const datos = await res.json();
      if (!esRespuesta(datos)) {
        setErrorCarga("El servidor respondió algo inesperado. Recarga la página.");
        return;
      }
      aplicar(datos);
    } catch {
      setErrorCarga("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const cambios = useMemo(() => {
    const c: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(valores)) if (originales[k] !== v) c[k] = v;
    return c;
  }, [valores, originales]);
  const numCambios = Object.keys(cambios).length;

  // Avisar antes de salir con cambios sin guardar.
  useEffect(() => {
    if (!numCambios) return;
    const alSalir = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", alSalir);
    return () => window.removeEventListener("beforeunload", alSalir);
  }, [numCambios]);

  const alternar = (clave: string) => {
    if (!puede.editar) return;
    setValores((v) => ({ ...v, [clave]: !v[clave] }));
  };

  const ponerGrupo = (g: Grupo, activo: boolean) => {
    if (!puede.editar) return;
    setValores((v) => {
      const nuevo = { ...v };
      for (const a of g.avisos) nuevo[a.clave] = activo;
      return nuevo;
    });
  };

  const guardar = async () => {
    if (guardandoRef.current || !numCambios || !puede.editar) return;
    guardandoRef.current = true;
    setGuardando(true);
    try {
      const res = await apiFetch("/config-notificaciones/", {
        method: "PUT",
        body: JSON.stringify({ valores: cambios }),
      });
      if (!res.ok) {
        toast.error(await mensajeDeError(res, "No se pudo guardar. No se cambió nada."));
        return;
      }
      const datos = await res.json().catch(() => null);
      if (esRespuesta(datos)) {
        aplicar(datos);
      } else {
        // Se guardó, pero la respuesta no se entiende: se vuelve a leer.
        await cargar();
      }
      toast.success(numCambios === 1 ? "Cambio guardado" : `${numCambios} cambios guardados`);
    } catch {
      toast.error("No hay conexión con el servidor. No se guardó nada; inténtalo de nuevo.");
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  const totalAvisos = Object.keys(valores).length;
  const apagados = Object.values(valores).filter((v) => !v).length;

  return (
    <RoleGuard modulo="notificaciones">
      <div className="min-h-full bg-[#F2F4F7]">
        <header className="bg-white border-b border-gray-100 px-4 md:px-8 py-6">
          <div className="max-w-6xl mx-auto flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#FFF1E3] text-[#701C32]">
              <Bell size={24} />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-[#701C32]">Notificaciones</h1>
              <p className="text-gray-500 text-sm">
                Qué avisos manda el sistema y a quién. Apagar un aviso no borra nada: solo deja de enviarse.
              </p>
            </div>
          </div>
        </header>

        <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6 pb-28">
          {cargando ? (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-14 text-center">
              <Loader2 size={32} className="animate-spin mx-auto text-[#701C32]" />
            </div>
          ) : errorCarga ? (
            <div className="bg-white rounded-2xl border border-red-100 shadow-sm p-8 text-center space-y-4">
              <AlertCircle size={32} className="mx-auto text-red-500" />
              <p className="text-gray-700">{errorCarga}</p>
              <button
                onClick={cargar}
                className="inline-flex items-center gap-2 bg-[#093E7A] hover:bg-[#073365] text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-widest"
              >
                <RotateCcw size={14} /> Reintentar
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="inline-flex items-center gap-2 bg-white rounded-full border border-gray-100 px-4 py-2 text-gray-600">
                  <Bell size={15} className="text-[#701C32]" />
                  <b className="text-gray-800">{totalAvisos - apagados}</b> de {totalAvisos} avisos activos
                </span>
                {apagados > 0 && (
                  <span className="inline-flex items-center gap-2 bg-amber-50 rounded-full border border-amber-200 px-4 py-2 text-amber-800">
                    <BellOff size={15} /> {apagados} apagado{apagados === 1 ? "" : "s"}
                  </span>
                )}
                {!puede.editar && (
                  <span className="inline-flex items-center gap-2 bg-gray-100 rounded-full px-4 py-2 text-gray-600">
                    <Lock size={14} /> Solo lectura
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                {grupos.map((g) => {
                  const Icono = ICONO_ROL[g.rol] ?? Bell;
                  const activos = g.avisos.filter((a) => valores[a.clave]).length;
                  return (
                    <section key={g.rol} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                      <div className="px-5 py-4 bg-gray-50/70 border-b border-gray-100 flex flex-wrap items-center gap-3">
                        <div className="p-2 rounded-lg bg-[#FFF1E3] text-[#701C32]">
                          <Icono size={18} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm font-black text-gray-800 uppercase tracking-wide">{g.nombre}</h2>
                          <p className="text-xs text-gray-500">
                            {activos} de {g.avisos.length} activos
                            {ACLARACION_ROL[g.rol] ? ` · ${ACLARACION_ROL[g.rol]}` : ""}
                          </p>
                        </div>
                        {puede.editar && (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => ponerGrupo(g, true)}
                              disabled={activos === g.avisos.length}
                              className="px-3 py-1.5 rounded-full text-[11px] font-bold text-[#093E7A] hover:bg-[#093E7A]/10 disabled:text-gray-300 disabled:hover:bg-transparent"
                            >
                              Activar todos
                            </button>
                            <button
                              type="button"
                              onClick={() => ponerGrupo(g, false)}
                              disabled={activos === 0}
                              className="px-3 py-1.5 rounded-full text-[11px] font-bold text-[#701C32] hover:bg-[#701C32]/10 disabled:text-gray-300 disabled:hover:bg-transparent"
                            >
                              Apagar todos
                            </button>
                          </div>
                        )}
                      </div>

                      <ul className="divide-y divide-gray-100">
                        {g.avisos.map((a) => {
                          const on = !!valores[a.clave];
                          const cambiado = originales[a.clave] !== on;
                          return (
                            <li
                              key={a.clave}
                              className={`flex items-start gap-4 px-5 py-4 transition-colors ${cambiado ? "bg-[#FFF1E3]/50" : ""}`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className={`font-bold ${on ? "text-gray-800" : "text-gray-400 line-through decoration-gray-300"}`}>
                                    {a.nombre}
                                  </p>
                                  <EtiquetaCanal canal={a.canal} />
                                  {cambiado && (
                                    <span className="text-[10px] font-bold text-[#701C32] uppercase tracking-wide">Sin guardar</span>
                                  )}
                                </div>
                                <p className="text-sm text-gray-500 mt-0.5">{a.detalle}</p>
                              </div>
                              <Interruptor
                                activo={on}
                                onClick={() => alternar(a.clave)}
                                disabled={!puede.editar || guardando}
                                etiqueta={`${a.nombre} (${g.nombre})`}
                              />
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>

              {siempre.length > 0 && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Lock size={16} className="text-[#093E7A]" />
                    <h2 className="text-sm font-black text-gray-800 uppercase tracking-wide">Siempre activos</h2>
                  </div>
                  <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {siempre.map((a) => (
                      <li key={a.clave} className="rounded-xl bg-gray-50 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-gray-700 text-sm">{a.nombre}</p>
                          <EtiquetaCanal canal={a.canal} />
                        </div>
                        <p className="text-xs text-gray-500 mt-1">{a.detalle}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex items-start gap-3">
                <Info size={18} className="text-[#093E7A] shrink-0 mt-0.5" />
                <div className="text-sm text-gray-500 space-y-1">
                  <p>
                    Los cambios de la <b>campana</b> se notan en el siguiente minuto: lo que estaba
                    apagado desaparece de la lista y del contador.
                  </p>
                  <p>
                    Un <b>correo</b> apagado no se envía después aunque lo vuelvas a encender. La excepción es
                    el resultado de fin de año: si estaba apagado al cerrar el año, al volver a ejecutar la
                    evaluación los apoderados sí lo reciben.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Barra de guardado: solo aparece con cambios pendientes. */}
        {!cargando && !errorCarga && numCambios > 0 && (
          <div className="fixed bottom-0 inset-x-0 xl:left-64 z-30 px-4 pb-4 pointer-events-none">
            <div className="max-w-3xl mx-auto pointer-events-auto bg-white border border-gray-200 shadow-xl rounded-2xl px-4 py-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <p className="text-sm text-gray-600 flex-1">
                <b className="text-[#701C32]">{numCambios}</b> cambio{numCambios === 1 ? "" : "s"} sin guardar
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setValores(originales)}
                  disabled={guardando}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full text-xs font-bold uppercase tracking-widest text-gray-600 hover:bg-gray-100 disabled:opacity-50"
                >
                  <RotateCcw size={14} /> Descartar
                </button>
                <button
                  type="button"
                  onClick={guardar}
                  disabled={guardando || !puede.editar}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 bg-[#093E7A] hover:bg-[#073365] disabled:bg-slate-300 text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-widest shadow-lg shadow-[#093E7A]/20"
                >
                  {guardando ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  {guardando ? "Guardando..." : "Guardar"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </RoleGuard>
  );
}
