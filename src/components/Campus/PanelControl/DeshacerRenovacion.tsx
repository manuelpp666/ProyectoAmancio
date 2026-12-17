"use client";

/**
 * Deshacer una renovación de matrícula ya aprobada (p. ej. aprobada por error
 * a quien debía pensiones).
 *
 * Se abre desde Gestión de Estudiantes → Renovaciones, en las solicitudes
 * APROBADAS, si se tiene la casilla «Deshacer renovaciones». Al abrir se pide
 * al servidor qué se borraría (enrollment/servicio_matricula.py,
 * analizar_deshacer): si algo lo impide (un pago ya cobrado, notas o
 * asistencia en ese año) se explica y no se deja confirmar.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, RotateCcw, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, mensajeDeError } from "@/src/lib/api";

export interface SolicitudParaDeshacer {
  id_solicitud_matricula: number;
  alumno_nombre: string;
  anio_destino: string;
  grado_destino?: string | null;
}

interface VistaPrevia {
  alumno: string;
  dni: string | null;
  anio_destino: string;
  matricula: { anio: string; grado: string | null; seccion: string | null }[];
  cobros: { id_pago: number; concepto: string; monto: number; estado: string; vence: string | null }[];
  estado_actual: string;
  estado_final: string;
  bloqueo: string | null;
  puede_deshacer: boolean;
}

const MOTIVO_SUGERIDO =
  "Tu renovación de matrícula fue anulada porque tienes pagos pendientes del año. Ponte al día y vuelve a solicitarla.";

// Espacio duro: que «S/» y el importe no queden en líneas distintas.
const soles = (n: number) =>
  `S/ ${Number(n || 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fecha = (iso: string | null) => {
  if (!iso) return null;
  const [a, m, d] = iso.split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
};

export function DeshacerRenovacion({ solicitud, onCerrar, onDeshecha }: {
  solicitud: SolicitudParaDeshacer | null;
  onCerrar: () => void;
  onDeshecha: () => void;
}) {
  const [vista, setVista] = useState<VistaPrevia | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rechazar, setRechazar] = useState(true);
  const [motivo, setMotivo] = useState(MOTIVO_SUGERIDO);
  const [confirmado, setConfirmado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  // El estado tarda un render en apagar el botón: sin esto, un doble clic manda dos veces.
  const ocupado = useRef(false);

  const id = solicitud?.id_solicitud_matricula;

  const cargar = useCallback(async () => {
    if (!id) return;
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch(`/enrollment/renovacion-solicitudes/${id}/deshacer`);
      if (!res.ok) {
        setError(await mensajeDeError(res, "No se pudo revisar la renovación."));
        return;
      }
      const datos = await res.json();
      if (!datos || typeof datos.puede_deshacer !== "boolean") {
        setError("El servidor respondió algo inesperado. Cierra y vuelve a intentarlo.");
        return;
      }
      setVista(datos);
    } catch {
      setError("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    setVista(null);
    setRechazar(true);
    setMotivo(MOTIVO_SUGERIDO);
    setConfirmado(false);
    cargar();
  }, [id, cargar]);

  // Escape cierra, salvo mientras se guarda.
  useEffect(() => {
    if (!id) return;
    const alPulsar = (e: KeyboardEvent) => { if (e.key === "Escape" && !ocupado.current) onCerrar(); };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [id, onCerrar]);

  if (!solicitud) return null;

  const faltaMotivo = rechazar && !motivo.trim();
  const puedeConfirmar = !!vista?.puede_deshacer && confirmado && !faltaMotivo && !guardando;

  const deshacer = async () => {
    if (ocupado.current || !puedeConfirmar) return;
    ocupado.current = true;
    setGuardando(true);
    try {
      const res = await apiFetch(`/enrollment/renovacion-solicitudes/${solicitud.id_solicitud_matricula}/deshacer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rechazar, motivo: rechazar ? motivo.trim() : null }),
      });
      if (!res.ok) {
        const texto = await mensajeDeError(res, "No se pudo deshacer la renovación.");
        toast.error(texto, { duration: 9000 });
        // Algo cambió desde que se abrió (p. ej. ya pagó): se enseña lo de ahora.
        if (res.status === 409) cargar();
        return;
      }
      const datos = await res.json().catch(() => null);
      toast.success(datos?.mensaje || "Renovación deshecha", { duration: 7000 });
      onDeshecha();
      onCerrar();
    } catch {
      toast.error("No hay conexión con el servidor. No se cambió nada; inténtalo de nuevo.");
    } finally {
      ocupado.current = false;
      setGuardando(false);
    }
  };

  const mat = vista?.matricula?.[0];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget && !guardando) onCerrar(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-deshacer"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="p-5 bg-[#701C32] text-white flex items-center gap-3 shrink-0">
          <Undo2 size={22} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 id="titulo-deshacer" className="font-black text-base">Deshacer renovación</h3>
            <p className="text-xs text-[#FFF1E3]/90 truncate">{solicitud.alumno_nombre} · Año {solicitud.anio_destino}</p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            disabled={guardando}
            aria-label="Cerrar"
            className="p-1.5 rounded-full hover:bg-white/10 disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-sm">
          {cargando && !vista ? (
            <div className="py-10 text-center text-gray-500">
              <Loader2 size={28} className="animate-spin mx-auto text-[#701C32] mb-2" />
              Revisando la renovación…
            </div>
          ) : error ? (
            <div role="alert" className="bg-red-50 border border-red-100 rounded-xl p-4 text-red-700 space-y-3">
              <p>{error}</p>
              <button
                type="button"
                onClick={cargar}
                className="inline-flex items-center gap-2 bg-[#093E7A] hover:bg-[#073365] text-white px-4 py-2 rounded-lg font-bold text-xs"
              >
                <RotateCcw size={14} /> Reintentar
              </button>
            </div>
          ) : vista && !vista.puede_deshacer ? (
            <div role="alert" className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-amber-900 flex gap-3">
              <AlertTriangle size={20} className="shrink-0 mt-0.5" />
              <p className="leading-relaxed">{vista.bloqueo}</p>
            </div>
          ) : vista ? (
            <>
              <div className="bg-[#FFF1E3] border border-[#701C32]/10 rounded-xl p-4 space-y-2">
                <p className="font-bold text-[#701C32]">Esto es lo que se va a deshacer:</p>
                <ul className="space-y-1.5 text-gray-700 list-disc pl-5">
                  <li>
                    {mat ? (
                      <>Se borra su matrícula de <b>{mat.anio}</b>{mat.grado && <> en <b>{mat.grado}</b></>}{mat.seccion && <>, sección <b>{mat.seccion}</b></>}; su vacante queda libre.</>
                    ) : (
                      <>Ya no tiene matrícula en {vista.anio_destino}: solo cambia la solicitud.</>
                    )}
                  </li>
                  {vista.cobros.length > 0 ? (
                    <li>
                      Se elimina{vista.cobros.length > 1 ? "n" : ""} {vista.cobros.length > 1 ? "estos cobros sin pagar" : "este cobro sin pagar"} (también sale{vista.cobros.length > 1 ? "n" : ""} del archivo del BCP):
                      <ul className="mt-1.5 divide-y divide-[#701C32]/10 bg-white rounded-lg border border-[#701C32]/10">
                        {vista.cobros.map((c) => (
                          <li key={c.id_pago} className="flex justify-between gap-3 px-3 py-1.5 text-xs">
                            <span className="min-w-0 break-words">
                              {c.concepto}{c.vence && <span className="text-gray-500"> · vence {fecha(c.vence)}</span>}
                            </span>
                            <b className="shrink-0">{soles(c.monto)}</b>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ) : mat ? (
                    <li>No tiene cobros de ese año por eliminar.</li>
                  ) : null}
                  {vista.estado_final !== vista.estado_actual && (
                    <li>El alumno pasa de <b>{vista.estado_actual}</b> a <b>{vista.estado_final}</b>, como estaba antes de aprobarla.</li>
                  )}
                </ul>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-bold text-gray-500 uppercase mb-1">¿Qué pasa con la solicitud?</legend>
                <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${rechazar ? "border-[#093E7A] bg-[#093E7A]/5" : "border-gray-200 hover:border-gray-300"}`}>
                  <input
                    type="radio"
                    name="destino-solicitud"
                    checked={rechazar}
                    onChange={() => setRechazar(true)}
                    className="mt-1 accent-[#093E7A]"
                  />
                  <span>
                    <b className="text-gray-900">Rechazarla</b>
                    <span className="block text-xs text-gray-500">El alumno ve el motivo en su campus y puede volver a pedirla cuando tenga los pagos al día.</span>
                  </span>
                </label>
                <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${!rechazar ? "border-[#093E7A] bg-[#093E7A]/5" : "border-gray-200 hover:border-gray-300"}`}>
                  <input
                    type="radio"
                    name="destino-solicitud"
                    checked={!rechazar}
                    onChange={() => setRechazar(false)}
                    className="mt-1 accent-[#093E7A]"
                  />
                  <span>
                    <b className="text-gray-900">Dejarla pendiente</b>
                    <span className="block text-xs text-gray-500">Vuelve a la lista de pendientes para aprobarla o rechazarla más adelante.</span>
                  </span>
                </label>
              </fieldset>

              {rechazar && (
                <div>
                  <label htmlFor="motivo-deshacer" className="block text-xs font-bold text-gray-500 uppercase mb-1">
                    Motivo para el alumno
                  </label>
                  <textarea
                    id="motivo-deshacer"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    maxLength={500}
                    className={`w-full p-3 border rounded-xl outline-none transition-all text-sm min-h-[90px] focus:ring-2 focus:ring-[#093E7A] ${faltaMotivo ? "border-red-300" : "border-gray-200"}`}
                  />
                  <div className="flex justify-between text-[11px] mt-1">
                    <span className="text-red-600">{faltaMotivo ? "Escribe el motivo que verá el alumno." : ""}</span>
                    <span className="text-gray-400">{motivo.length}/500</span>
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2 cursor-pointer text-gray-700">
                <input
                  type="checkbox"
                  checked={confirmado}
                  onChange={(e) => setConfirmado(e.target.checked)}
                  className="mt-0.5 accent-[#701C32]"
                />
                <span>Entiendo que se borra su matrícula de {vista.anio_destino} y que esto no se puede revertir con un botón: habría que volver a renovarlo.</span>
              </label>
            </>
          ) : null}
        </div>

        <div className="p-4 sm:px-6 border-t border-gray-100 flex flex-col-reverse sm:flex-row gap-3 shrink-0">
          <button
            type="button"
            onClick={onCerrar}
            disabled={guardando}
            className="flex-1 px-4 py-2.5 text-sm font-bold text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200 disabled:opacity-50"
          >
            {vista && !vista.puede_deshacer ? "Cerrar" : "Cancelar"}
          </button>
          {vista?.puede_deshacer && (
            <button
              type="button"
              onClick={deshacer}
              disabled={!puedeConfirmar}
              className="flex-1 px-4 py-2.5 text-sm font-bold text-white rounded-lg bg-[#701C32] hover:bg-[#5a1628] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
            >
              {guardando ? <Loader2 size={16} className="animate-spin" /> : <Undo2 size={16} />}
              {guardando ? "Deshaciendo…" : "Deshacer renovación"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
