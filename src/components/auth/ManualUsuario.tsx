"use client";

/**
 * «¿Primera vez en el campus?»: lleva al video del manual de usuario.
 *
 * Los enlaces los pone el administrador en Editor Web -> Inicio de Sesión y
 * llegan con la misma petición que la imagen de fondo del login (no hay una
 * petición más por esto). Se vuelven a comprobar aquí con `enlaceYoutube`: si
 * alguno no es de YouTube no se enseña, y si no queda ninguno, no aparece nada.
 */

import { useId, useState } from "react";
import { BookOpen, ChevronDown, ExternalLink, GraduationCap, Presentation } from "lucide-react";
import { enlaceYoutube } from "@/src/lib/youtube";

interface Props {
  docente?: string | null;
  alumno?: string | null;
}

export default function ManualUsuario({ docente, alumno }: Props) {
  const [abierto, setAbierto] = useState(false);
  const idPanel = useId();

  const manuales = [
    { clave: "docente", titulo: "Soy docente", detalle: "Manual para docentes", url: enlaceYoutube(docente), Icono: Presentation },
    { clave: "alumno", titulo: "Soy alumno o apoderado", detalle: "Manual para alumnos y familias", url: enlaceYoutube(alumno), Icono: GraduationCap },
  ].filter((m): m is typeof m & { url: string } => !!m.url);

  if (manuales.length === 0) return null;

  const claseBoton =
    "w-full flex items-center justify-center gap-2 bg-[#FFF1E3] hover:bg-[#ffe6cc] text-[#701C32] font-bold text-sm py-3 rounded-xl border border-[#701C32]/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#701C32]/40";

  return (
    <div className="mt-6 pt-5 border-t border-gray-100">
      <p className="text-center text-xs text-slate-500 mb-2.5">
        ¿Es tu primera vez en el campus? Mira cómo usarlo paso a paso.
      </p>

      {manuales.length === 1 ? (
        // Con un solo manual no hace falta elegir: el botón lleva directo.
        <a href={manuales[0].url} target="_blank" rel="noopener noreferrer" className={claseBoton}>
          <BookOpen size={18} className="shrink-0" />
          <span className="truncate">Ver {manuales[0].detalle.toLowerCase()}</span>
          <ExternalLink size={14} className="shrink-0 opacity-70" />
        </a>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            aria-expanded={abierto}
            aria-controls={idPanel}
            className={claseBoton}
          >
            <BookOpen size={18} className="shrink-0" />
            Ver manual de usuario
            <ChevronDown size={16} className={`shrink-0 transition-transform duration-200 ${abierto ? "rotate-180" : ""}`} />
          </button>

          {abierto && (
            <div id={idPanel} className="mt-2 grid grid-cols-1 gap-2">
              {manuales.map(({ clave, titulo, url, Icono }) => (
                <a
                  key={clave}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-3 p-3 rounded-xl border border-gray-200 bg-white hover:border-[#093E7A] hover:bg-[#093E7A]/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#093E7A]/40"
                >
                  <span className="p-2 rounded-lg bg-[#093E7A]/10 text-[#093E7A] shrink-0">
                    <Icono size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-slate-800 leading-tight">{titulo}</span>
                    <span className="block text-[11px] text-slate-500 truncate">Ver el video en YouTube</span>
                  </span>
                  <ExternalLink size={14} className="shrink-0 text-slate-400 group-hover:text-[#093E7A]" />
                </a>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
