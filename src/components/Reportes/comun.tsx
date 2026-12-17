"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, Download, Loader2, RotateCcw, type LucideIcon } from "lucide-react";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import { descargarArchivo } from "@/src/lib/descargas";

export interface AnioReporte {
  id: string;
  tipo: string;
  matriculados: number;
}

/** Los años del desplegable y el elegido (al entrar, el que sugiere el servidor). */
export function useAniosReporte() {
  const [anios, setAnios] = useState<AnioReporte[]>([]);
  const [anio, setAnio] = useState("");
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await apiFetch("/reportes/anios");
      if (!res.ok) {
        setError(await mensajeDeError(res, "No se pudieron cargar los años académicos."));
        return;
      }
      const datos = await res.json();
      if (!Array.isArray(datos?.anios)) {
        setError("El servidor respondió algo inesperado. Recarga la página.");
        return;
      }
      setAnios(datos.anios);
      setAnio((previo) => previo || datos.sugerido || "");
    } catch {
      setError("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  return { anios, anio, setAnio, cargando, error, recargar: cargar };
}

export function Cabecera({ icono: Icono, titulo, descripcion }: {
  icono: LucideIcon; titulo: string; descripcion: string;
}) {
  return (
    <header className="bg-white border-b border-gray-100 px-4 md:px-8 py-6">
      <div className="max-w-6xl mx-auto flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-[#FFF1E3] text-[#701C32] shrink-0"><Icono size={24} /></div>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-[#701C32]">{titulo}</h1>
          <p className="text-gray-500 text-sm">{descripcion}</p>
        </div>
      </div>
    </header>
  );
}

export function SelectorAnio({ id, etiqueta, anios, valor, onCambiar, deshabilitado }: {
  id: string; etiqueta: string; anios: AnioReporte[]; valor: string;
  onCambiar: (v: string) => void; deshabilitado?: boolean;
}) {
  return (
    <div className="min-w-0 w-full sm:w-72">
      <label htmlFor={id} className="block text-xs font-bold text-gray-600 mb-1.5">{etiqueta}</label>
      <select
        id={id}
        value={valor}
        onChange={(e) => onCambiar(e.target.value)}
        disabled={deshabilitado || !anios.length}
        className="w-full bg-white border border-gray-300 rounded-lg text-sm font-bold text-[#093E7A] py-2.5 px-3 outline-none cursor-pointer focus:border-[#093E7A] focus:ring-2 focus:ring-[#093E7A]/20 disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {!anios.length && <option value="">Sin años académicos</option>}
        {anios.map((a) => (
          <option key={a.id} value={a.id}>
            {a.id} · {a.tipo === "VERANO" ? "Verano" : "Regular"} ({a.matriculados} {a.matriculados === 1 ? "alumno" : "alumnos"})
          </option>
        ))}
      </select>
    </div>
  );
}

export function BotonDescargar({ ruta, nombre, deshabilitado, azul, children }: {
  ruta: string; nombre: string; deshabilitado?: boolean; azul?: boolean; children: React.ReactNode;
}) {
  const [generando, setGenerando] = useState(false);
  // El estado tarda un render en apagar el botón: sin esto, un doble clic baja dos archivos.
  const ocupado = useRef(false);

  const descargar = async () => {
    if (ocupado.current) return;
    ocupado.current = true;
    setGenerando(true);
    try {
      await descargarArchivo(ruta, nombre);
      toast.success("Reporte descargado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo descargar el reporte.", { duration: 9000 });
    } finally {
      ocupado.current = false;
      setGenerando(false);
    }
  };

  return (
    <button
      type="button"
      onClick={descargar}
      disabled={deshabilitado || generando}
      className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 text-white px-5 py-2.5 rounded-lg font-bold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
        azul ? "bg-[#093E7A] hover:bg-[#073365]" : "bg-[#701C32] hover:bg-[#5a1628]"}`}
    >
      {generando ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
      {generando ? "Generando…" : children}
    </button>
  );
}

export function AvisoError({ mensaje, onReintentar }: { mensaje: string; onReintentar: () => void }) {
  return (
    <div role="alert" className="bg-white rounded-2xl border border-red-100 shadow-sm p-8 text-center space-y-4">
      <AlertCircle size={32} className="mx-auto text-red-500" />
      <p className="text-gray-700">{mensaje}</p>
      <button
        type="button"
        onClick={onReintentar}
        className="inline-flex items-center gap-2 bg-[#093E7A] hover:bg-[#073365] text-white px-5 py-2.5 rounded-lg font-bold text-sm"
      >
        <RotateCcw size={16} /> Reintentar
      </button>
    </div>
  );
}

export function Cargando() {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-14 text-center">
      <Loader2 size={32} className="animate-spin mx-auto text-[#701C32]" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}
