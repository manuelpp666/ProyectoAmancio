"use client";

/**
 * Visibilidad de las notas en el campus del alumno.
 *
 * Dos interruptores (Gestión de Estudiantes → Notas Finales):
 *   - «Los alumnos pueden ver sus notas»
 *   - «Solo si tienen los pagos al día» (solo cuenta con el primero encendido)
 *
 * Quien decide de verdad es el servidor (core/util/visibilidad_notas.py): esta
 * tarjeta solo cambia la configuración. Leerla exige entrar a «Notas
 * Finales»; cambiarla, la acción «Cambiar visibilidad» de esa pestaña.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, RotateCcw, Save, Wallet } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import { usePermisos } from "@/src/hooks/usePermisos";

interface Valores {
  visibles: boolean;
  solo_al_dia: boolean;
}
interface Estado extends Valores {
  actualizado_por: string | null;
  actualizado_en: string | null;
  conteo: { anio: string | null; matriculados: number; con_deuda: number } | null;
}

const RUTA = "/gestion/visibilidad-notas";

function Interruptor({ activo, onClick, disabled, etiqueta, motivo }: {
  activo: boolean;
  onClick: () => void;
  disabled?: boolean;
  etiqueta: string;
  motivo?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={etiqueta}
      onClick={onClick}
      disabled={disabled}
      title={disabled ? motivo : undefined}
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

const fechaLegible = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleString("es-PE", { dateStyle: "medium", timeStyle: "short" });
};

export function VisibilidadNotas() {
  const { acciones, loading: cargandoPermisos } = usePermisos();
  const puedeEditar = !cargandoPermisos && acciones("gestion_estudiantes", "notas").editar;

  const [estado, setEstado] = useState<Estado | null>(null);
  const [borrador, setBorrador] = useState<Valores | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const guardandoRef = useRef(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const res = await apiFetch(RUTA);
      if (!res.ok) {
        setErrorCarga(await mensajeDeError(res, "No se pudo cargar la visibilidad de las notas."));
        return;
      }
      const datos: Estado = await res.json();
      setEstado(datos);
      setBorrador({ visibles: datos.visibles, solo_al_dia: datos.solo_al_dia });
    } catch {
      setErrorCarga("No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const cambios: Partial<Valores> = {};
  if (estado && borrador) {
    if (borrador.visibles !== estado.visibles) cambios.visibles = borrador.visibles;
    if (borrador.solo_al_dia !== estado.solo_al_dia) cambios.solo_al_dia = borrador.solo_al_dia;
  }
  const hayCambios = Object.keys(cambios).length > 0;

  // Aviso del navegador si se recarga o se cierra con cambios sin guardar.
  useEffect(() => {
    if (!hayCambios) return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [hayCambios]);

  const guardar = async () => {
    if (!hayCambios || guardandoRef.current) return;
    guardandoRef.current = true;
    setGuardando(true);
    try {
      const res = await apiFetch(RUTA, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambios),
      });
      if (!res.ok) {
        toast.error(await mensajeDeError(res, "No se pudo guardar. No se cambió nada."));
        return;
      }
      const datos: Estado = await res.json();
      setEstado(datos);
      setBorrador({ visibles: datos.visibles, solo_al_dia: datos.solo_al_dia });
      toast.success(
        !datos.visibles
          ? "Listo: los alumnos ya no ven sus notas."
          : datos.solo_al_dia
            ? "Listo: solo los alumnos al día ven sus notas."
            : "Listo: todos los alumnos ven sus notas."
      );
    } catch {
      toast.error("No se pudo conectar con el servidor. No se cambió nada; inténtalo de nuevo.");
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  // ------------------------------------------------------------ estados
  if (cargando) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center gap-3 text-sm text-gray-500">
        <Loader2 size={16} className="animate-spin text-[#701C32]" /> Cargando la visibilidad de las notas…
      </div>
    );
  }

  if (errorCarga || !estado || !borrador) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-start gap-2 text-sm text-red-700 flex-1">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span>{errorCarga || "No se pudo cargar la visibilidad de las notas."}</span>
        </div>
        <button
          type="button"
          onClick={cargar}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-50"
        >
          <RotateCcw size={13} /> Reintentar
        </button>
      </div>
    );
  }

  const efectivo = !borrador.visibles ? "ocultas" : borrador.solo_al_dia ? "al_dia" : "todos";
  const ultimoCambio = fechaLegible(estado.actualizado_en);
  const sinPermiso = "Solo lectura: no tienes permiso para cambiar la visibilidad de las notas";

  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${hayCambios ? "border-[#701C32]/40" : "border-gray-200"}`}>
      {/* Cabecera */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-[#FFF1E3]/60 border-b border-gray-100">
        <div className="flex items-center gap-2">
          {efectivo === "ocultas"
            ? <EyeOff size={18} className="text-[#701C32]" />
            : <Eye size={18} className="text-[#701C32]" />}
          <h3 className="text-sm font-black text-[#701C32]">Visibilidad de notas para los alumnos</h3>
        </div>
        <span className={`self-start sm:self-auto inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
          efectivo === "ocultas" ? "bg-gray-200 text-gray-700"
            : efectivo === "al_dia" ? "bg-[#093E7A]/10 text-[#093E7A]"
              : "bg-emerald-50 text-emerald-700"
        }`}>
          {efectivo === "ocultas" ? "Ocultas para todos" : efectivo === "al_dia" ? "Solo alumnos al día" : "Visibles para todos"}
          {hayCambios && " · sin guardar"}
        </span>
      </div>

      <div className="divide-y divide-gray-100">
        {/* 1. Notas visibles */}
        <div className="flex items-start justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-gray-800">Los alumnos pueden ver sus notas</p>
            <p className="text-xs text-gray-500 mt-0.5">
              Apagado, la página «Notas» del campus del alumno muestra «Las notas no están disponibles
              por ahora» y la nota de cada tarea queda oculta. Docentes y administradores siguen viendo todo.
            </p>
          </div>
          <Interruptor
            activo={borrador.visibles}
            etiqueta="Los alumnos pueden ver sus notas"
            disabled={!puedeEditar || guardando}
            motivo={sinPermiso}
            onClick={() => setBorrador({ ...borrador, visibles: !borrador.visibles })}
          />
        </div>

        {/* 2. Solo con pagos al día */}
        <div className={`flex items-start justify-between gap-4 px-4 py-3 ${!borrador.visibles ? "opacity-60" : ""}`}>
          <div className="min-w-0">
            <p className="text-sm font-bold text-gray-800">Solo si tienen los pagos al día</p>
            <p className="text-xs text-gray-500 mt-0.5">
              El alumno con cuotas vencidas ve cuántas debe y el total, en lugar de sus notas. Las cuotas que
              todavía no vencen no cuentan. En cuanto se registra el pago, vuelve a verlas.
            </p>
            {estado.conteo ? (
              <p className="mt-2 inline-flex items-start gap-1.5 text-xs text-[#093E7A] bg-[#093E7A]/5 rounded-lg px-2.5 py-1.5">
                <Wallet size={13} className="mt-0.5 shrink-0" />
                <span>
                  Hoy, <strong>{estado.conteo.con_deuda}</strong> de {estado.conteo.matriculados} alumnos
                  matriculados{estado.conteo.anio ? ` en ${estado.conteo.anio}` : ""} tienen cuotas vencidas
                  {borrador.visibles && borrador.solo_al_dia ? " y no verían sus notas." : "."}
                </span>
              </p>
            ) : (
              <p className="mt-2 text-xs text-amber-700">
                No se pudo calcular cuántos alumnos tienen cuotas vencidas.
              </p>
            )}
          </div>
          <Interruptor
            activo={borrador.solo_al_dia}
            etiqueta="Solo si tienen los pagos al día"
            disabled={!puedeEditar || guardando || !borrador.visibles}
            motivo={!puedeEditar ? sinPermiso : "Primero activa «Los alumnos pueden ver sus notas»"}
            onClick={() => setBorrador({ ...borrador, solo_al_dia: !borrador.solo_al_dia })}
          />
        </div>
      </div>

      {/* Pie: último cambio y botones */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-gray-50/70 border-t border-gray-100">
        <p className="text-[11px] text-gray-500">
          {ultimoCambio
            ? <>Último cambio: {ultimoCambio}{estado.actualizado_por ? ` · ${estado.actualizado_por}` : ""}</>
            : "Nunca se ha cambiado: funciona como siempre (notas visibles)."}
          {!puedeEditar && <span className="block text-gray-400">Solo lectura: no tienes el permiso «Cambiar visibilidad».</span>}
        </p>
        {hayCambios && (
          <div className="flex gap-2 self-end sm:self-auto">
            <button
              type="button"
              disabled={guardando}
              onClick={() => setBorrador({ visibles: estado.visibles, solo_al_dia: estado.solo_al_dia })}
              className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-white disabled:opacity-50"
            >
              Descartar
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={guardar}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#701C32] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#5a1628] disabled:opacity-60"
            >
              {guardando ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              {guardando ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
