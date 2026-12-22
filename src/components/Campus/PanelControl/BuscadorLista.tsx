"use client";

/** Texto comparable: minúsculas, sin tildes ni espacios de más. */
const normalizarBusqueda = (texto: unknown) =>
    String(texto ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();

/**
 * ¿La fila coincide con lo buscado? Por DNI (basta un trozo) o por nombre:
 * cada palabra escrita tiene que aparecer, en cualquier orden, así
 * «perez juan» encuentra a «JUAN CARLOS PEREZ».
 */
export function coincideAlumno(nombre: unknown, dni: unknown, buscado: string): boolean {
    const q = normalizarBusqueda(buscado);
    if (!q) return true;
    const soloDigitos = q.replace(/\D/g, "");
    if (soloDigitos && soloDigitos.length === q.replace(/\s/g, "").length) {
        return String(dni ?? "").replace(/\D/g, "").includes(soloDigitos);
    }
    const texto = `${normalizarBusqueda(nombre)} ${normalizarBusqueda(dni)}`;
    return q.split(" ").every((palabra) => texto.includes(palabra));
}

/** Buscador de las listas que ya están cargadas (filtra en la pantalla). */
export function BuscadorLista({ valor, onCambiar, total, visibles }: {
    valor: string; onCambiar: (v: string) => void; total: number; visibles: number;
}) {
    return (
        <div className="w-full sm:max-w-md">
            <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">search</span>
                <input
                    type="search"
                    placeholder="Buscar por nombre o DNI del alumno..."
                    aria-label="Buscar por nombre o DNI del alumno"
                    value={valor}
                    maxLength={80}
                    onChange={(e) => onCambiar(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Escape") onCambiar(""); }}
                    className="w-full pl-10 pr-10 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-[#093E7A] outline-none transition-all [&::-webkit-search-cancel-button]:hidden"
                />
                {valor && (
                    <button
                        type="button"
                        onClick={() => onCambiar("")}
                        aria-label="Limpiar búsqueda"
                        title="Limpiar búsqueda"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-gray-400 hover:text-[#701C32] hover:bg-[#FFF1E3] transition-colors"
                    >
                        <span className="material-symbols-outlined text-[18px] block">close</span>
                    </button>
                )}
            </div>
            {valor.trim() && (
                <p className="mt-1 ml-1 text-[11px] font-bold text-[#617489]" aria-live="polite">
                    {visibles} de {total} {total === 1 ? "alumno" : "alumnos"}
                </p>
            )}
        </div>
    );
}
