"use client";

/**
 * Exoneración de pagos de un alumno (pestaña de «Editar Estudiante»).
 *
 * El porcentaje se aplica a la matrícula, las pensiones y los módulos que se
 * creen desde ahora (servidor: finance/exoneracion_pago.py). Los cobros que el
 * alumno ya tiene no cambian: se avisa de cuántos son para revisarlos en Caja.
 * Se guarda aparte de los datos del alumno, con su propio botón.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, mensajeDeError } from "@/src/lib/api";

interface Ficha {
  porcentaje: number;
  motivo: string | null;
  fecha_registro: string | null;
  cobros_sin_pagar: { cantidad: number; total: number };
}

const OPCIONES = [0, 25, 50, 75, 100];

const soles = (n: number) =>
  `S/ ${n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function ExoneracionPagos({ idAlumno, onCerrar, onGuardado }: {
  idAlumno: number;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [porcentaje, setPorcentaje] = useState("0");
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const guardandoRef = useRef(false);

  const aplicar = (f: Ficha) => {
    setFicha(f);
    setPorcentaje(String(f.porcentaje));
    setMotivo(f.motivo ?? "");
  };

  const cargar = useCallback(async () => {
    setError(null);
    setFicha(null);
    try {
      const res = await apiFetch(`/alumnos/${idAlumno}/exoneracion-pagos`);
      if (!res.ok) throw new Error(await mensajeDeError(res, "No se pudo leer la exoneración."));
      aplicar(await res.json());
    } catch (e) {
      setError(e instanceof TypeError ? "No se pudo conectar con el servidor."
        : e instanceof Error ? e.message : "No se pudo leer la exoneración.");
    }
  }, [idAlumno]);

  useEffect(() => { cargar(); }, [cargar]);

  const valor = Number(porcentaje.replace(",", "."));
  const valido = porcentaje.trim() !== "" && Number.isFinite(valor) && valor >= 0 && valor <= 100
    && /^\d{1,3}([.,]\d{1,2})?$/.test(porcentaje.trim());
  const cambio = !!ficha && valido
    && (valor !== ficha.porcentaje || (valor > 0 && motivo.trim() !== (ficha.motivo ?? "")));

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cambio || guardandoRef.current) return;
    guardandoRef.current = true;
    setGuardando(true);
    try {
      const res = await apiFetch(`/alumnos/${idAlumno}/exoneracion-pagos`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ porcentaje: valor, motivo: motivo.trim() || null }),
      });
      if (!res.ok) {
        toast.error(await mensajeDeError(res, "No se pudo guardar la exoneración."));
        return;
      }
      const datos = await res.json();
      aplicar(datos);
      toast.success(datos.mensaje || "Exoneración guardada");
      onGuardado();
    } catch {
      toast.error("No se pudo conectar con el servidor. No se guardó nada.");
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  if (error) {
    return (
      <div className="p-6">
        <div className="flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-4">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={cargar} className="text-xs font-bold underline">Reintentar</button>
        </div>
      </div>
    );
  }
  if (!ficha) {
    return (
      <p className="p-10 flex items-center justify-center gap-2 text-sm text-gray-500">
        <Loader2 size={16} className="animate-spin text-[#701C32]" /> Cargando exoneración…
      </p>
    );
  }

  const pendientes = ficha.cobros_sin_pagar;
  return (
    <form onSubmit={guardar} className="flex-1 overflow-y-auto custom-scrollbar">
      <div className="p-6 space-y-5">
        <div className="space-y-2">
          <p id="exo-titulo" className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">Porcentaje exonerado</p>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby="exo-titulo">
            {OPCIONES.map((o) => {
              const activa = valido && valor === o;
              return (
                <button key={o} type="button" aria-pressed={activa} onClick={() => setPorcentaje(String(o))}
                  className={`px-4 py-2.5 rounded-lg text-xs font-bold border transition-colors ${activa
                    ? "bg-[#701C32] border-[#701C32] text-white"
                    : "bg-white border-gray-200 text-gray-600 hover:border-[#701C32]/40"}`}>
                  {o === 0 ? "Ninguno" : `${o} %`}
                </button>
              );
            })}
            <label className="flex items-center gap-2 text-xs font-bold text-gray-600">
              Otro
              <span className="relative">
                <input value={porcentaje} inputMode="decimal" maxLength={6} aria-label="Porcentaje exonerado" aria-invalid={!valido}
                  onChange={(e) => setPorcentaje(e.target.value.replace(/[^\d.,]/g, ""))}
                  className={`w-24 border rounded-lg pl-3 pr-7 py-2.5 text-sm outline-none focus:ring-2 ${valido
                    ? "border-gray-200 focus:border-[#093E7A] focus:ring-[#093E7A]/15"
                    : "border-red-400 focus:ring-red-100"}`} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">%</span>
              </span>
            </label>
          </div>
          {!valido && <p role="alert" className="text-xs text-red-600">Escribe un número de 0 a 100, con dos decimales como máximo.</p>}
        </div>

        {valido && (
          <div className="bg-[#FFF1E3] border border-[#701C32]/20 rounded-xl p-4 text-xs text-[#701C32] leading-relaxed">
            {valor === 0 ? "Se le cobrará todo completo."
              : valor === 100 ? <>No se le crearán cobros de <b>matrícula, pensiones ni módulos</b>. Al aprobar su renovación pasará directamente a <b>ESTUDIANTE</b>.</>
              : <>Su <b>matrícula, pensiones y módulos</b> se crearán con {porcentaje} % menos: de S/ 100.00 pagará <b>{soles(Math.round((100 - valor) * 100) / 100)}</b>.</>}
            {valor > 0 && <span className="block mt-1">La vacante, los trámites y el verano se cobran igual.</span>}
          </div>
        )}

        {pendientes.cantidad > 0 && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900 leading-relaxed">
            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
            <span>
              Ya tiene <b>{pendientes.cantidad} cobro{pendientes.cantidad === 1 ? "" : "s"} sin pagar</b> de matrícula, pensiones o módulos
              por <b>{soles(pendientes.total)}</b>. Cambiar el porcentaje no los modifica: si no corresponden, edítalos o elimínalos en Caja.
            </span>
          </div>
        )}

        {valido && valor > 0 && (
          <div className="space-y-1.5">
            <label htmlFor="exo-motivo" className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">Motivo (opcional)</label>
            <textarea id="exo-motivo" value={motivo} rows={2} onChange={(e) => setMotivo(e.target.value.slice(0, 300))}
              placeholder="Ej.: beca por hijo de docente"
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#093E7A] focus:ring-2 focus:ring-[#093E7A]/15 resize-none" />
          </div>
        )}
      </div>

      <div className="p-5 bg-gray-50 border-t border-gray-100 flex justify-end gap-3 sticky bottom-0">
        <button type="button" onClick={onCerrar} disabled={guardando}
          className="px-6 py-2.5 text-sm font-bold text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-100 transition-colors disabled:opacity-60">
          Cerrar
        </button>
        <button type="submit" disabled={!cambio || guardando}
          className="px-6 py-2.5 text-sm font-bold text-white bg-[#701C32] rounded-lg hover:bg-[#5a1628] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2">
          {guardando && <Loader2 size={15} className="animate-spin" />}
          {guardando ? "Guardando…" : "Guardar exoneración"}
        </button>
      </div>
    </form>
  );
}
