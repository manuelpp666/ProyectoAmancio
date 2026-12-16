"use client";

/**
 * «Nuevo cobro» de Caja y Recaudación.
 *
 * Dos usos con el mismo formulario:
 *   · Deuda para pagar en el banco: nace PENDIENTE y entra en el próximo
 *     archivo del BCP, así que el apoderado la verá al pagar en ventanilla.
 *   · Pago recibido en caja: nace PAGADO (MANUAL-CAJA) y nunca viaja al banco.
 *     Si es una matrícula, genera sus pensiones igual que «Confirmar pago».
 *
 * El servidor vuelve a comprobarlo todo (alumno, duplicados, permisos,
 * fechas); lo de aquí es para avisar antes y no hacer perder el tiempo.
 */
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/src/lib/api";
import { CampoNumero, leerNumero, aNumero } from "@/src/components/utils/numero";

export interface TipoPagoCobro {
  id_tipo_pago: number;
  categoria: string;
  nombre: string;
  costo: number | string;
  activo: boolean;
}

interface AlumnoCobro {
  id_alumno: number;
  dni: string | null;
  nombre: string;
  estado_ingreso: string | null;
  cuotas_pendientes: number;
  monto_pendiente: number;
}

type Modo = "DEUDA" | "PAGADO";

interface Props {
  abierto: boolean;
  onCerrar: () => void;
  /** Cuando el cobro quedó guardado: DNI del alumno y año de su fecha, para
   *  que la tabla pueda enseñarlo aunque los filtros apuntaran a otro lado. */
  onCreado: (dni: string | null, anio: number) => void;
  tiposPago: TipoPagoCobro[];
  /** Registrar algo como ya pagado exige el permiso de editar en Caja. */
  puedeMarcarPagado: boolean;
}

// Los mismos topes que el servidor (finance/schemas.py, PagoManualCreate).
const MONTO_MAX = 100000;
const CONCEPTO_MAX = 150;
const DIAS_ATRAS = 366;
const DIAS_ADELANTE = 731;

/** AAAA-MM-DD en la hora de aquí; toISOString daría el día de Greenwich. */
const fechaLocal = (d: Date) => {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${dia}`;
};
const sumarDias = (dias: number) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return fechaLocal(d);
};
const aFechaLegible = (iso: string) => {
  const [a, m, d] = iso.split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
};
const dosDecimalesComoMucho = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

const ETIQUETA_CATEGORIA: Record<string, string> = {
  PENSION: "Pensión",
  MATRICULA: "Matrícula",
  VACANTE: "Vacante",
  MODULO: "Módulo (libros)",
  OTRO: "Otro",
};

/** El detalle de FastAPI, sin la jerga de pydantic («body: Value error, …»). */
const leerError = async (res: Response, porDefecto: string): Promise<string> => {
  if (res.status === 401) return "Tu sesión ha caducado. Vuelve a iniciar sesión.";
  // En un 403 se prefiere el detalle del servidor: dice qué casilla de
  // permisos falta («Agregar pagos», «Cobrar y editar»…).
  if (res.status === 403) porDefecto = "No tienes permiso para registrar este cobro. Pídeselo a quien administra los permisos.";
  try {
    const cuerpo = await res.json();
    const detalle = cuerpo?.detail;
    if (typeof detalle === "string" && detalle.trim()) return detalle;
    if (Array.isArray(detalle)) {
      const textos = detalle
        .map((e: { msg?: string }) => (e?.msg || "").replace(/^Value error,\s*/i, "").trim())
        .filter(Boolean);
      if (textos.length) return textos.join(" · ");
    }
  } catch {
    /* respuesta sin JSON */
  }
  return porDefecto;
};

const FORM_VACIO = {
  id_tipo_pago: "" as string,
  concepto: "",
  monto: "" as CampoNumero,
  mora: 0 as CampoNumero,
  fecha_vencimiento: "",
  fecha_pago: "",
};

export function NuevoCobro({ abierto, onCerrar, onCreado, tiposPago, puedeMarcarPagado }: Props) {
  const [modo, setModo] = useState<Modo>("DEUDA");
  const [alumno, setAlumno] = useState<AlumnoCobro | null>(null);
  const [termino, setTermino] = useState("");
  const [resultados, setResultados] = useState<AlumnoCobro[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
  const [form, setForm] = useState(FORM_VACIO);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Concepto que puso el tipo de pago: si el usuario no lo tocó, cambiar de
  // tipo lo reemplaza; si lo escribió él, se respeta.
  const conceptoAutomatico = useRef("");
  const enviandoRef = useRef(false);
  const inputBusqueda = useRef<HTMLInputElement>(null);

  const hoy = fechaLocal(new Date());
  const minFecha = sumarDias(-DIAS_ATRAS);
  const maxFecha = sumarDias(DIAS_ADELANTE);

  // Al abrir, todo limpio. Así un cobro a medias de hace un rato no se cuela
  // en el siguiente.
  useEffect(() => {
    if (!abierto) return;
    setModo("DEUDA");
    setAlumno(null);
    setTermino("");
    setResultados([]);
    setErrorBusqueda(null);
    setForm({ ...FORM_VACIO, fecha_pago: fechaLocal(new Date()) });
    setError(null);
    conceptoAutomatico.current = "";
    setTimeout(() => inputBusqueda.current?.focus(), 50);
  }, [abierto]);

  // Escape cierra, salvo mientras se guarda.
  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !enviandoRef.current) onCerrar();
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [abierto, onCerrar]);

  // Búsqueda con espera de 300 ms y cancelando la anterior: si no, al escribir
  // rápido una respuesta vieja podía llegar después y pisar a la buena.
  useEffect(() => {
    if (!abierto || alumno) return;
    const texto = termino.trim();
    if (texto.length < 2) {
      setResultados([]);
      setErrorBusqueda(null);
      setBuscando(false);
      return;
    }
    const control = new AbortController();
    setBuscando(true);
    const espera = setTimeout(async () => {
      try {
        const res = await apiFetch(`/finance/caja/alumnos?q=${encodeURIComponent(texto)}`, {
          signal: control.signal,
        });
        if (!res.ok) {
          setResultados([]);
          setErrorBusqueda(await leerError(res, "No se pudo buscar al alumno."));
          return;
        }
        const datos = await res.json();
        setResultados(Array.isArray(datos) ? datos : []);
        setErrorBusqueda(null);
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
        setResultados([]);
        setErrorBusqueda("No se pudo contactar con el servidor.");
      } finally {
        if (!control.signal.aborted) setBuscando(false);
      }
    }, 300);
    return () => {
      clearTimeout(espera);
      control.abort();
    };
  }, [termino, abierto, alumno]);

  if (!abierto) return null;

  const tiposActivos = tiposPago.filter((t) => t.activo);
  const tipoElegido = tiposActivos.find((t) => String(t.id_tipo_pago) === form.id_tipo_pago) || null;
  const total = aNumero(form.monto) + aNumero(form.mora);
  const esPagado = modo === "PAGADO";

  // Lo que impide guardar, dicho en el orden en que aparece en pantalla.
  const problemaAlumno = (() => {
    if (!alumno) return null;
    if (!esPagado && alumno.estado_ingreso === "RETIRADO")
      return "Este alumno está retirado: no se le pueden crear deudas. Si te pagó algo, elige «Pago recibido en caja».";
    if (!esPagado && !String(alumno.dni || "").replace(/^0+/, "").trim())
      return "Este alumno no tiene DNI registrado: el banco no podría cobrarle. Corrige su ficha o regístralo como pago recibido en caja.";
    return null;
  })();

  const validar = (): string | null => {
    if (!alumno) return "Busca y elige al alumno.";
    if (problemaAlumno) return problemaAlumno;
    const concepto = form.concepto.trim();
    if (concepto.length < 3) return "Escribe el concepto (al menos 3 caracteres).";
    if (concepto.length > CONCEPTO_MAX) return `El concepto no puede pasar de ${CONCEPTO_MAX} caracteres.`;
    const monto = aNumero(form.monto);
    if (form.monto === "" || monto <= 0) return "El monto debe ser mayor que cero.";
    if (monto > MONTO_MAX) return `El monto no puede pasar de S/ ${MONTO_MAX.toLocaleString("es-PE")}.`;
    if (!dosDecimalesComoMucho(monto)) return "El monto admite como mucho dos decimales.";
    const mora = aNumero(form.mora);
    if (mora < 0) return "La mora no puede ser negativa.";
    if (mora > MONTO_MAX) return "La mora es demasiado alta; revísala.";
    if (!dosDecimalesComoMucho(mora)) return "La mora admite como mucho dos decimales.";
    if (!esPagado) {
      if (!form.fecha_vencimiento) return "Indica la fecha de vencimiento: sin ella el banco no puede cobrarla.";
      if (form.fecha_vencimiento < minFecha || form.fecha_vencimiento > maxFecha)
        return "La fecha de vencimiento está fuera de rango (más de un año atrás o más de dos adelante).";
    } else if (form.fecha_pago) {
      if (form.fecha_pago > hoy) return "La fecha de pago no puede ser posterior a hoy.";
      if (form.fecha_pago < minFecha) return "La fecha de pago es de hace más de un año; revísala.";
    }
    return null;
  };

  const elegirTipo = (id: string) => {
    const tipo = tiposActivos.find((t) => String(t.id_tipo_pago) === id);
    setForm((f) => {
      const siguiente = { ...f, id_tipo_pago: id };
      if (tipo) {
        // Solo se rellena lo que está vacío o lo que puso el tipo anterior.
        if (!f.concepto.trim() || f.concepto === conceptoAutomatico.current) {
          siguiente.concepto = tipo.nombre.slice(0, CONCEPTO_MAX);
          conceptoAutomatico.current = siguiente.concepto;
        }
        const costo = Number(tipo.costo);
        if ((f.monto === "" || f.monto === 0) && Number.isFinite(costo) && costo > 0) siguiente.monto = costo;
      }
      return siguiente;
    });
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enviandoRef.current) return; // doble clic
    const problema = validar();
    if (problema) {
      setError(problema);
      return;
    }
    enviandoRef.current = true;
    setEnviando(true);
    setError(null);
    try {
      const res = await apiFetch(`/finance/pagos/`, {
        method: "POST",
        body: JSON.stringify({
          id_alumno: alumno!.id_alumno,
          id_tipo_pago: form.id_tipo_pago ? Number(form.id_tipo_pago) : null,
          concepto: form.concepto.trim(),
          monto: aNumero(form.monto).toFixed(2),
          mora: aNumero(form.mora).toFixed(2),
          fecha_vencimiento: esPagado ? null : form.fecha_vencimiento,
          ya_pagado: esPagado,
          fecha_pago: esPagado ? form.fecha_pago || null : null,
        }),
      });
      if (!res.ok) {
        setError(await leerError(res, "No se pudo registrar el cobro. Inténtalo de nuevo."));
        return;
      }
      // El servidor dice qué arrastró el cobro (las pensiones de una matrícula,
      // o por qué no se pudieron crear).
      const guardado = await res.json().catch(() => null);
      const avisar = guardado?.aviso ? toast.warning : toast.success;
      avisar(esPagado ? "Pago registrado en caja" : "Deuda creada", {
        ...(guardado?.aviso ? { duration: 20000 } : {}),
        description: esPagado
          ? `${alumno!.nombre}: S/ ${total.toFixed(2)}. ${String(guardado?.mensaje ?? "").replace(/^Pago confirmado\.\s*/, "")}`.trim()
          : `${alumno!.nombre}: S/ ${total.toFixed(2)}, vence el ${aFechaLegible(form.fecha_vencimiento)}. Saldrá en el próximo archivo del BCP.`,
      });
      const fechaDelCobro = esPagado ? form.fecha_pago || hoy : form.fecha_vencimiento;
      onCreado(alumno!.dni, Number(fechaDelCobro.slice(0, 4)) || new Date().getFullYear());
      onCerrar();
    } catch {
      setError("No se pudo contactar con el servidor. Revisa tu conexión: el cobro no se registró.");
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  const campo =
    "w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A] disabled:opacity-60";
  const etiqueta = "block text-xs font-bold text-gray-500 uppercase mb-1";

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[70] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !enviando) onCerrar();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="nuevo-cobro-titulo"
        className="bg-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[92vh]"
      >
        <div className="bg-[#093E7A] px-6 py-5 flex justify-between items-start text-white shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined">add_card</span>
            </div>
            <div className="min-w-0">
              <h3 id="nuevo-cobro-titulo" className="font-black text-lg leading-tight">Nuevo cobro</h3>
              <p className="text-[11px] text-white/70 mt-0.5">Crea una deuda o registra un pago que ya recibiste.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            disabled={enviando}
            aria-label="Cerrar"
            className="hover:text-gray-300 mt-0.5 disabled:opacity-50"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <form onSubmit={guardar} className="p-6 space-y-5 overflow-y-auto min-h-0" noValidate>
          {/* 1. Qué se registra */}
          <fieldset>
            <legend className={etiqueta}>¿Qué quieres registrar?</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {([
                { id: "DEUDA", icono: "account_balance", titulo: "Deuda para pagar en el banco", sub: "El apoderado la paga en el BCP" },
                { id: "PAGADO", icono: "payments", titulo: "Pago recibido en caja", sub: "Ya te pagó en efectivo" },
              ] as const).map((op) => {
                const bloqueado = op.id === "PAGADO" && !puedeMarcarPagado;
                const activo = modo === op.id;
                return (
                  <button
                    key={op.id}
                    type="button"
                    disabled={bloqueado || enviando}
                    aria-pressed={activo}
                    onClick={() => {
                      setModo(op.id);
                      setError(null);
                    }}
                    title={bloqueado ? "Necesitas el permiso de editar en Caja y Recaudación" : undefined}
                    className={`text-left rounded-xl border-2 px-3 py-2.5 flex items-start gap-2.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      activo ? "border-[#093E7A] bg-[#093E7A]/5" : "border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <span className={`material-symbols-outlined text-[20px] mt-0.5 ${activo ? "text-[#093E7A]" : "text-gray-400"}`}>
                      {op.icono}
                    </span>
                    <span className="min-w-0">
                      <span className={`block text-sm font-bold leading-tight ${activo ? "text-[#093E7A]" : "text-gray-700"}`}>
                        {op.titulo}
                      </span>
                      <span className="block text-[11px] text-gray-500 mt-0.5">
                        {bloqueado ? "Requiere permiso de editar" : op.sub}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* 2. Alumno */}
          <div>
            <label htmlFor="cobro-alumno" className={etiqueta}>Alumno</label>
            {alumno ? (
              <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-gray-800 text-sm leading-tight break-words">{alumno.nombre}</p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    DNI {alumno.dni || "sin registrar"}
                    {alumno.estado_ingreso && alumno.estado_ingreso !== "ESTUDIANTE" && (
                      <span className="ml-2 font-bold text-[#701C32]">{alumno.estado_ingreso}</span>
                    )}
                  </p>
                  <p className="text-[11px] mt-1 text-gray-600">
                    {alumno.cuotas_pendientes > 0
                      ? `Debe S/ ${alumno.monto_pendiente.toFixed(2)} en ${alumno.cuotas_pendientes} cuota${alumno.cuotas_pendientes === 1 ? "" : "s"}.`
                      : "No tiene deudas pendientes."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={enviando}
                  onClick={() => {
                    setAlumno(null);
                    setError(null);
                    setTimeout(() => inputBusqueda.current?.focus(), 30);
                  }}
                  className="text-xs font-bold text-[#093E7A] hover:text-[#701C32] shrink-0 disabled:opacity-50"
                >
                  Cambiar
                </button>
              </div>
            ) : (
              <div>
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-3 top-2 text-gray-400 text-sm">search</span>
                  <input
                    id="cobro-alumno"
                    ref={inputBusqueda}
                    type="text"
                    autoComplete="off"
                    maxLength={80}
                    placeholder="DNI, nombres o apellidos"
                    className={`${campo} pl-9`}
                    value={termino}
                    onChange={(e) => setTermino(e.target.value)}
                  />
                </div>
                {termino.trim().length >= 2 && (
                  <div className="mt-2 rounded-xl border border-gray-200 max-h-52 overflow-y-auto divide-y" aria-live="polite">
                    {buscando ? (
                      <p className="px-4 py-3 text-xs text-gray-400">Buscando…</p>
                    ) : errorBusqueda ? (
                      <p className="px-4 py-3 text-xs text-red-600">{errorBusqueda}</p>
                    ) : resultados.length === 0 ? (
                      <p className="px-4 py-3 text-xs text-gray-400">Ningún alumno coincide con «{termino.trim()}».</p>
                    ) : (
                      resultados.map((a) => (
                        <button
                          key={a.id_alumno}
                          type="button"
                          onClick={() => {
                            setAlumno(a);
                            setError(null);
                          }}
                          className="w-full text-left px-4 py-2.5 hover:bg-[#FFF1E3] transition-colors"
                        >
                          <span className="block text-sm font-bold text-gray-800 leading-tight">{a.nombre}</span>
                          <span className="block text-[11px] text-gray-500">
                            DNI {a.dni || "sin registrar"}
                            {a.estado_ingreso && a.estado_ingreso !== "ESTUDIANTE" ? ` · ${a.estado_ingreso}` : ""}
                            {a.cuotas_pendientes > 0 ? ` · debe S/ ${a.monto_pendiente.toFixed(2)}` : ""}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
            {problemaAlumno && (
              <p className="mt-2 text-xs text-red-600 font-medium">{problemaAlumno}</p>
            )}
          </div>

          {/* 3. Tipo y concepto */}
          <div>
            <label htmlFor="cobro-tipo" className={etiqueta}>Tipo de pago <span className="normal-case font-medium text-gray-400">(opcional)</span></label>
            <select
              id="cobro-tipo"
              className={campo}
              disabled={enviando}
              value={form.id_tipo_pago}
              onChange={(e) => elegirTipo(e.target.value)}
            >
              <option value="">Sin tipo (otro cobro)</option>
              {tiposActivos.map((t) => (
                <option key={t.id_tipo_pago} value={String(t.id_tipo_pago)}>
                  {(ETIQUETA_CATEGORIA[t.categoria] || t.categoria)} · {t.nombre} · S/ {Number(t.costo).toFixed(2)}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-gray-400 mt-1">Rellena el concepto y el monto; luego puedes cambiarlos.</p>
            {esPagado && tipoElegido?.categoria === "MATRICULA" && (
              <p className="mt-2 text-[11px] text-[#701C32] bg-[#FFF1E3] rounded-lg px-3 py-2">
                Al registrar una matrícula como pagada se generan sus pensiones y módulos del año, igual que con «Confirmar pago».
              </p>
            )}
          </div>

          <div>
            <label htmlFor="cobro-concepto" className={etiqueta}>Concepto</label>
            <input
              id="cobro-concepto"
              type="text"
              required
              maxLength={CONCEPTO_MAX}
              disabled={enviando}
              placeholder="Ej: COPIA DE LIBRETA, UNIFORME, PENSION DICIEMBRE 2026"
              className={`${campo} uppercase placeholder:normal-case`}
              value={form.concepto}
              onChange={(e) => setForm({ ...form, concepto: e.target.value })}
            />
          </div>

          {/* 4. Importes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cobro-monto" className={etiqueta}>Monto (S/)</label>
              <input
                id="cobro-monto"
                type="number"
                inputMode="decimal"
                required
                min="0.01"
                max={MONTO_MAX}
                step="0.01"
                disabled={enviando}
                className={campo}
                value={form.monto}
                onChange={(e) => setForm({ ...form, monto: leerNumero(e.target.value) })}
              />
            </div>
            <div>
              <label htmlFor="cobro-mora" className={etiqueta}>Mora (S/)</label>
              <input
                id="cobro-mora"
                type="number"
                inputMode="decimal"
                min="0"
                max={MONTO_MAX}
                step="0.01"
                disabled={enviando}
                className={campo}
                value={form.mora}
                onChange={(e) => setForm({ ...form, mora: leerNumero(e.target.value) })}
              />
            </div>
          </div>

          {/* 5. Fechas */}
          {esPagado ? (
            <div>
              <label htmlFor="cobro-fecha-pago" className={etiqueta}>Fecha en que pagó</label>
              <input
                id="cobro-fecha-pago"
                type="date"
                min={minFecha}
                max={hoy}
                disabled={enviando}
                className={campo}
                value={form.fecha_pago}
                onChange={(e) => setForm({ ...form, fecha_pago: e.target.value })}
              />
              <p className="text-[10px] text-gray-400 mt-1">Queda como cobrado en caja (MANUAL-CAJA) y no se envía al banco.</p>
            </div>
          ) : (
            <div>
              <label htmlFor="cobro-vencimiento" className={etiqueta}>Fecha de vencimiento</label>
              <input
                id="cobro-vencimiento"
                type="date"
                required
                min={minFecha}
                max={maxFecha}
                disabled={enviando}
                className={campo}
                value={form.fecha_vencimiento}
                onChange={(e) => setForm({ ...form, fecha_vencimiento: e.target.value })}
              />
              {form.fecha_vencimiento && form.fecha_vencimiento < hoy ? (
                <p className="text-[11px] text-amber-700 mt-1">
                  Esa fecha ya pasó: la deuda aparecerá como vencida desde el primer día.
                </p>
              ) : (
                <p className="text-[10px] text-gray-400 mt-1">Entra en el próximo archivo que se envíe al BCP.</p>
              )}
            </div>
          )}

          <div className="bg-gray-50 rounded-lg px-4 py-2 text-sm text-gray-600 border flex justify-between gap-3">
            <span>Total</span>
            <span className="font-black text-[#093E7A]">S/ {total.toFixed(2)}</span>
          </div>

          {error && (
            <div role="alert" className="p-3 bg-red-50 border-l-4 border-red-500 text-red-700 text-sm rounded-md">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={onCerrar}
              disabled={enviando}
              className="flex-1 py-2.5 bg-gray-100 text-gray-600 font-bold rounded-xl hover:bg-gray-200 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={enviando || !alumno || Boolean(problemaAlumno)}
              className="flex-1 py-2.5 bg-[#093E7A] text-white font-bold rounded-xl hover:bg-[#072d5a] disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {enviando && <span className="material-symbols-outlined text-sm animate-spin">progress_activity</span>}
              {enviando ? "Guardando…" : esPagado ? "Registrar pago" : "Crear deuda"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
