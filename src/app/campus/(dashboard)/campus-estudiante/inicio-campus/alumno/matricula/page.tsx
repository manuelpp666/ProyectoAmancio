"use client";
/**
 * Matrícula del alumno: su matrícula actual y las dos inscripciones para el
 * año siguiente, cada una con su botón:
 *
 *   - Año REGULAR: envía una solicitud de renovación que aprueba el colegio
 *     (al aprobarla se crean la matrícula y su cobro). Exige tener pagado
 *     todo el año que cursa, hasta diciembre, aunque la cuota no haya vencido.
 *   - VERANO: inscripción directa con su pago fijo. No exige estar al día.
 *
 * Con áreas desaprobadas no se puede inscribir en ninguna: su apoderado tiene
 * que ir al colegio. Aquí ve qué áreas y cursos son y cómo van sus exámenes.
 *
 * Son independientes: si las dos inscripciones están abiertas, puede hacer
 * las dos. Cada tarjeta carga por separado, así que si una falla la otra
 * sigue funcionando. El servidor revisa todo de nuevo al enviar.
 */
import { useEffect, useState, useCallback, useRef } from "react";
import { useUser } from "@/src/context/userContext";
import { toast } from "sonner";
import {
  Loader2, GraduationCap, CalendarCheck, ArrowRight, Send, X,
  CheckCircle, Clock, XCircle, AlertCircle, FileText, School, BadgeCheck, Lock, CalendarClock,
  AlertTriangle, Wallet, RefreshCw, Sun
} from "lucide-react";
import Link from "next/link";
import { apiFetch, mensajeDeError } from "@/src/lib/api";

interface SolicitudMatricula {
  id_solicitud_matricula: number;
  anio_destino: string;
  grado_destino?: string;
  comentario?: string;
  estado: string;
  respuesta_admin?: string;
  fecha_solicitud: string;
}

interface PagoPendiente {
  id_pago: number;
  concepto: string;
  monto: number;
  fecha_vencimiento?: string | null;
  vencido: boolean;
}

interface CursoPorRecuperar {
  nombre: string;
  promedio: number | null;
  nota: number | null;
  recuperado: boolean;
  pago: { estado: string; monto: number; vence: string | null; vencido: boolean } | null;
}

/** Áreas que desaprobó y cómo va su recuperación. */
interface EstadoRecuperacion {
  situacion: "EN_NIVELACION" | "NO_RECUPERADO" | "REPITE" | "RECUPERADO";
  opcion: "EXAMEN" | "VERANO" | null;
  anio: string;
  mensaje: string | null;
  /** No puede inscribirse por internet: se ve en el colegio. */
  bloquea: boolean;
  areas: { nombre: string; anio: string | null; recuperada: boolean; cursos: CursoPorRecuperar[] }[];
}

interface InfoRenovacion {
  /** Ya inscrito en el año siguiente y con esa matrícula sin pagar. */
  matricula_por_pagar?: { concepto: string; monto: number; fecha_vencimiento?: string | null; vencido: boolean } | null;
  alumno: { id_alumno: number; nombres: string; apellidos: string; dni?: string };
  matricula_actual: {
    anio: string;
    grado?: string;
    seccion?: string;
    estado: string;
    tipo: string;
  } | null;
  anio_destino: string | null;
  grado_destino?: string | null;
  egresa: boolean;
  repite?: boolean;
  condicion_academica?: string | null;
  recuperacion?: EstadoRecuperacion | null;
  ya_matriculado_destino: boolean;
  puede_solicitar: boolean;
  requiere_reincorporacion?: boolean;
  motivo_reincorporacion?: string | null;
  inscripcion_estado: "NO_CONFIGURADO" | "PROXIMAMENTE" | "ABIERTA" | "CERRADA";
  inscripciones_abiertas: boolean;
  inscripcion_inicio?: string | null;
  inscripcion_fin?: string | null;
  /** Año cuyos pagos se exigen (el que cursa). */
  anio_pagos?: string | null;
  /** Tiene pagado todo ese año y nada vencido de antes. Lo decide el servidor. */
  pagos_completos: boolean;
  pagos_pendientes: PagoPendiente[];
  total_pendiente: number;
  solicitudes: SolicitudMatricula[];
}

interface CursoVerano { id_curso: number; nombre: string }

interface EstadoVerano {
  disponible: boolean;
  abierto: boolean;
  id_anio_escolar: string | null;
  inicio_inscripcion: string | null;
  fin_inscripcion: string | null;
  ya_inscrito: boolean;
  estado_solicitud: string | null;
  condicion?: "NORMAL" | "REQUIERE_NIVELACION" | "REPITE";
  elegible?: boolean;
  mensaje?: string;
  id_grado: number | null;
  grado_nombre: string | null;
  grupo_label?: string | null;
}

type Modalidad = "CURSOS" | "TALLER" | "CURSOS_Y_TALLER";

const soles = (n: number) =>
  `S/ ${Number(n || 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatearFecha = (fecha?: string | null) =>
  fecha
    ? new Date(fecha + "T00:00:00").toLocaleDateString("es-PE", { day: "numeric", month: "long", year: "numeric" })
    : "";

/** Aviso de color de las tarjetas (ventana de inscripción, deuda…). */
function Aviso({ tono, icono, children }: {
  tono: "verde" | "ambar" | "rojo" | "gris" | "azul";
  icono: React.ReactNode;
  children: React.ReactNode;
}) {
  const colores = {
    verde: "bg-green-50 border-green-100 text-green-800",
    ambar: "bg-amber-50 border-amber-100 text-amber-800",
    rojo: "bg-red-50 border-red-100 text-red-700",
    gris: "bg-gray-50 border-gray-100 text-gray-600",
    azul: "bg-blue-50 border-blue-100 text-blue-900",
  }[tono];
  return (
    <div className={`border rounded-xl p-3 flex items-start gap-2 text-xs leading-relaxed ${colores}`}>
      <span className="shrink-0 mt-0.5">{icono}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Las áreas que desaprobó, sus cursos y cómo van los exámenes de recuperación. */
function PanelRecuperacion({ r }: { r: EstadoRecuperacion }) {
  const titulo = r.situacion === "RECUPERADO" ? "Recuperaste todas tus áreas"
    : r.situacion === "REPITE" ? "Repetirás el año académico"
      : r.situacion === "NO_RECUPERADO" ? "Te quedaron áreas sin recuperar"
        : "Tienes áreas por recuperar";
  const bien = r.situacion === "RECUPERADO";
  return (
    <section className={`rounded-2xl border p-5 ${bien ? "bg-green-50 border-green-100" : "bg-[#FFF1E3] border-[#F8EBDD]"}`}>
      <h2 className={`font-bold flex items-center gap-2 ${bien ? "text-green-800" : "text-[#701C32]"}`}>
        {bien ? <CheckCircle size={18} className="shrink-0" /> : <AlertCircle size={18} className="shrink-0" />} {titulo}
      </h2>
      <p className="mt-1 text-sm text-gray-700">{r.mensaje ?? `Ya aprobaste las áreas que debías del ${r.anio}.`}</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {r.areas.map((a) => (
          <div key={`${a.anio ?? ""}${a.nombre}`} className="bg-white rounded-xl border border-black/5 overflow-hidden">
            <p className="px-3 py-2 text-xs font-black text-gray-800 bg-gray-50 flex flex-wrap justify-between gap-x-2">
              <span>{a.nombre}{a.anio && ` · ${a.anio}`}</span>
              {a.recuperada && <span className="text-green-700">Recuperada</span>}
            </p>
            <ul className="divide-y divide-gray-100">
              {a.cursos.map((c) => (
                <li key={c.nombre} className="px-3 py-2 text-xs text-gray-700 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0">
                    {c.nombre}{c.promedio !== null && <> · promedio <b className="text-red-700">{c.promedio.toFixed(2)}</b></>}
                  </span>
                  {c.nota !== null ? <b>Examen: {c.nota}</b>
                    : c.pago?.estado === "PAGADO" ? <b className="text-green-700">Examen pagado</b>
                      : c.pago ? (
                        <b className={c.pago.vencido ? "text-red-600" : "text-amber-700"}>
                          {soles(c.pago.monto)} · {c.pago.vencido ? "venció" : "vence"} el {formatearFecha(c.pago.vence)}
                        </b>
                      ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Texto de la ventana de inscripción de un año. */
function VentanaInscripcion({ estado, inicio, fin }: {
  estado: "NO_CONFIGURADO" | "PROXIMAMENTE" | "ABIERTA" | "CERRADA";
  inicio?: string | null;
  fin?: string | null;
}) {
  if (estado === "ABIERTA") {
    return (
      <Aviso tono="verde" icono={<CalendarCheck size={16} className="text-green-600" />}>
        <span className="font-bold">Inscripciones abiertas</span>{fin ? ` hasta el ${formatearFecha(fin)}.` : "."}
      </Aviso>
    );
  }
  if (estado === "PROXIMAMENTE") {
    return (
      <Aviso tono="ambar" icono={<CalendarClock size={16} className="text-amber-600" />}>
        <span className="font-bold">Inscripciones próximamente.</span>
        {inicio ? ` Abren el ${formatearFecha(inicio)}.` : " Aún no tienen fecha."}
      </Aviso>
    );
  }
  if (estado === "CERRADA") {
    return (
      <Aviso tono="rojo" icono={<Lock size={16} className="text-red-500" />}>
        <span className="font-bold">Inscripciones cerradas</span>
        {fin ? ` desde el ${formatearFecha(fin)}.` : "."} Acércate a secretaría.
      </Aviso>
    );
  }
  return (
    <Aviso tono="gris" icono={<Clock size={16} className="text-gray-400" />}>
      El colegio aún no ha habilitado las fechas de inscripción.
    </Aviso>
  );
}

/** Tarjeta vacía/centrada para los estados que no tienen botón. */
function Centrado({ icono, titulo, children }: { icono: React.ReactNode; titulo: string; children?: React.ReactNode }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
      {icono}
      <h3 className="font-black text-gray-800 mb-1 mt-3">{titulo}</h3>
      {children && <div className="text-sm text-gray-500 max-w-md">{children}</div>}
    </div>
  );
}

function ErrorConReintento({ mensaje, onReintentar }: { mensaje: string; onReintentar: () => void }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center py-6 gap-3">
      <AlertCircle size={36} className="text-red-500" />
      <p className="text-sm text-gray-600 max-w-sm">{mensaje}</p>
      <button
        type="button"
        onClick={onReintentar}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-200 text-sm font-bold text-gray-700 hover:bg-gray-50"
      >
        <RefreshCw size={14} /> Reintentar
      </button>
    </div>
  );
}

export default function MatriculaPage() {
  const { id_usuario, loading: userLoading } = useUser();

  // --- Año regular (renovación) ---
  const [info, setInfo] = useState<InfoRenovacion | null>(null);
  const [cargandoInfo, setCargandoInfo] = useState(true);
  const [errorInfo, setErrorInfo] = useState<string | null>(null);
  const [modalRegular, setModalRegular] = useState(false);
  const [comentario, setComentario] = useState("");
  const [enviandoRegular, setEnviandoRegular] = useState(false);
  const enviandoRegularRef = useRef(false);

  // --- Verano ---
  const [verano, setVerano] = useState<EstadoVerano | null>(null);
  const [cargandoVerano, setCargandoVerano] = useState(true);
  const [errorVerano, setErrorVerano] = useState<string | null>(null);
  const [modalVerano, setModalVerano] = useState(false);
  const [veranoCursos, setVeranoCursos] = useState<{ fijos: CursoVerano[]; talleres: CursoVerano[] } | null>(null);
  const [cargandoCursos, setCargandoCursos] = useState(false);
  const [errorCursos, setErrorCursos] = useState<string | null>(null);
  const [modalidadVerano, setModalidadVerano] = useState<Modalidad>("CURSOS");
  const [cursosSelV, setCursosSelV] = useState<number[]>([]);
  const [talleresSelV, setTalleresSelV] = useState<number[]>([]);
  const [enviandoVerano, setEnviandoVerano] = useState(false);
  const enviandoVeranoRef = useRef(false);
  const toggle = (arr: number[], id: number) => arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id];

  const fetchInfo = useCallback(async () => {
    if (!id_usuario) return;
    setCargandoInfo(true);
    setErrorInfo(null);
    try {
      const res = await apiFetch(`/enrollment/renovacion/${id_usuario}`);
      if (!res.ok) {
        setErrorInfo(await mensajeDeError(res, "No se pudo cargar tu información de matrícula."));
        return;
      }
      setInfo(await res.json());
    } catch {
      setErrorInfo("No se pudo conectar con el servidor.");
    } finally {
      setCargandoInfo(false);
    }
  }, [id_usuario]);

  const fetchVerano = useCallback(async () => {
    if (!id_usuario) return;
    setCargandoVerano(true);
    setErrorVerano(null);
    try {
      const res = await apiFetch(`/verano/estado-inscripcion/${id_usuario}`);
      if (!res.ok) {
        setErrorVerano(await mensajeDeError(res, "No se pudo cargar la inscripción de verano."));
        return;
      }
      setVerano(await res.json());
      setVeranoCursos(null); // se vuelven a pedir al abrir el formulario
    } catch {
      setErrorVerano("No se pudo conectar con el servidor.");
    } finally {
      setCargandoVerano(false);
    }
  }, [id_usuario]);

  useEffect(() => {
    if (!userLoading && id_usuario) { fetchInfo(); fetchVerano(); }
  }, [userLoading, id_usuario, fetchInfo, fetchVerano]);

  // Cursos y talleres de verano: se piden al abrir el formulario.
  const cargarCursosVerano = useCallback(async () => {
    if (!verano?.id_grado) {
      setVeranoCursos({ fijos: [], talleres: [] });
      return;
    }
    setCargandoCursos(true);
    setErrorCursos(null);
    try {
      const res = await apiFetch(`/verano/cursos/${verano.id_grado}`);
      if (!res.ok) {
        setErrorCursos(await mensajeDeError(res, "No se pudieron cargar los cursos de verano."));
        return;
      }
      const datos = await res.json();
      const fijosV: CursoVerano[] = datos.fijos ?? [];
      const talleresV: CursoVerano[] = datos.talleres ?? [];
      setVeranoCursos({ fijos: fijosV, talleres: talleresV });
      // Si su aula no tiene cursos, se empieza en «solo talleres».
      setModalidadVerano(fijosV.length > 0 || talleresV.length === 0 ? "CURSOS" : "TALLER");
    } catch {
      setErrorCursos("No se pudo conectar con el servidor.");
    } finally {
      setCargandoCursos(false);
    }
  }, [verano?.id_grado]);

  const abrirModalVerano = () => {
    setCursosSelV([]);
    setTalleresSelV([]);
    setModalidadVerano(veranoCursos && veranoCursos.fijos.length === 0 && veranoCursos.talleres.length > 0 ? "TALLER" : "CURSOS");
    setModalVerano(true);
    if (!veranoCursos) cargarCursosVerano();
  };

  const handleSolicitar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id_usuario || enviandoRegularRef.current) return;
    enviandoRegularRef.current = true;
    setEnviandoRegular(true);
    try {
      const res = await apiFetch(`/enrollment/renovacion/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_usuario: Number(id_usuario), comentario: comentario.trim() || null })
      });
      if (res.ok) {
        toast.success(`Solicitud de inscripción al año ${info?.anio_destino ?? ""} enviada. El colegio la revisará.`);
        setModalRegular(false);
        setComentario("");
      } else {
        toast.error(await mensajeDeError(res, "No se pudo enviar la solicitud."));
        // Rechazada por una regla (le falta un pago, cerró la inscripción…):
        // se cierra para que vea el motivo en la tarjeta. Si falló el servidor
        // se deja abierta para reintentar sin volver a escribir.
        if (res.status === 400 || res.status === 409) setModalRegular(false);
      }
      // En los dos casos se recarga: si falló porque algo cambió (otra
      // solicitud, cerró la inscripción) la tarjeta lo muestra.
      fetchInfo();
    } catch {
      toast.error("No se pudo conectar con el servidor. No se envió nada.");
    } finally {
      enviandoRegularRef.current = false;
      setEnviandoRegular(false);
    }
  };

  const fijos = veranoCursos?.fijos ?? [];
  const talleres = veranoCursos?.talleres ?? [];
  const usaCursos = modalidadVerano !== "TALLER";
  const usaTalleres = modalidadVerano !== "CURSOS";
  const faltaEleccion = (usaCursos && cursosSelV.length === 0) || (usaTalleres && talleresSelV.length === 0);

  const handleInscribirVerano = async () => {
    if (!id_usuario || !verano?.id_anio_escolar || enviandoVeranoRef.current) return;
    if (faltaEleccion) {
      toast.error(usaCursos && cursosSelV.length === 0 ? "Elige al menos un curso." : "Elige al menos un taller.");
      return;
    }
    enviandoVeranoRef.current = true;
    setEnviandoVerano(true);
    try {
      const res = await apiFetch(`/verano/inscribir-interno`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id_usuario: Number(id_usuario),
          id_anio_escolar: verano.id_anio_escolar,
          modalidad: modalidadVerano,
          cursos_ids: usaCursos ? cursosSelV : [],
          talleres_ids: usaTalleres ? talleresSelV : [],
        })
      });
      if (res.ok) {
        toast.success("Inscripción a verano registrada. Realiza el pago fijo de verano para ser admitido.");
        setModalVerano(false);
      } else {
        toast.error(await mensajeDeError(res, "No se pudo registrar la inscripción de verano."));
      }
      fetchVerano();
    } catch {
      toast.error("No se pudo conectar con el servidor. No se envió nada.");
    } finally {
      enviandoVeranoRef.current = false;
      setEnviandoVerano(false);
    }
  };

  const getStatusBadge = (estado: string) => {
    const badges: Record<string, { color: string; icon: React.ReactNode; text: string }> = {
      "PENDIENTE": { color: "bg-yellow-100 text-yellow-700", icon: <Clock size={12} />, text: "Pendiente" },
      "APROBADA": { color: "bg-green-100 text-green-700", icon: <CheckCircle size={12} />, text: "Aprobada" },
      "RECHAZADA": { color: "bg-red-100 text-red-700", icon: <XCircle size={12} />, text: "Rechazada" },
    };
    const b = badges[estado] || { color: "bg-gray-100 text-gray-600", icon: null, text: estado };
    return (
      <span className={`${b.color} px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 w-fit`}>
        {b.icon} {b.text}
      </span>
    );
  };

  if (userLoading) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center gap-4">
        <Loader2 className="animate-spin text-[#701C32]" size={48} />
        <p className="text-gray-500">Cargando información de matrícula...</p>
      </div>
    );
  }

  const solicitudEnCurso = info?.anio_destino
    ? info.solicitudes.find(s => s.anio_destino === info.anio_destino && ["PENDIENTE", "APROBADA"].includes(s.estado))
    : undefined;

  // ---------------------------------------------------------------------
  // Tarjeta: año regular
  // ---------------------------------------------------------------------
  const tarjetaRegular = () => {
    if (cargandoInfo && !info) {
      return <div className="flex-1 flex items-center justify-center py-10"><Loader2 className="animate-spin text-[#701C32]" size={32} /></div>;
    }
    if (errorInfo || !info) {
      return <ErrorConReintento mensaje={errorInfo || "No se encontró tu información de matrícula."} onReintentar={fetchInfo} />;
    }
    if (info.requiere_reincorporacion) {
      return (
        <Centrado icono={<School size={40} className="text-[#093E7A]" />} titulo="Reincorporación requerida">
          <p className="text-xs text-gray-600 leading-relaxed mb-4">
            {info.motivo_reincorporacion || "Tu situación requiere validación presencial por la Administración."}
          </p>
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-900 font-medium text-left">
            <p className="font-bold mb-1 flex items-center gap-1.5">
              <AlertCircle size={14} className="text-blue-700" /> Pasos para reincorporarte:
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-blue-800 text-[11px]">
              <li>Presenta tu Certificado Oficial de Estudios o Libreta del último año cursado.</li>
              <li>La Dirección / Secretaría validará tu grado y formalizará tu matrícula en el sistema.</li>
            </ul>
          </div>
        </Centrado>
      );
    }
    if (info.egresa) {
      return (
        <Centrado icono={<GraduationCap size={40} className="text-[#701C32]" />} titulo="¡Estás por culminar el colegio!">
          Te encuentras en el último grado, por lo que no aplica la renovación de matrícula. ¡Éxitos en tu siguiente etapa!
        </Centrado>
      );
    }
    if (!info.anio_destino) {
      return (
        <Centrado icono={<CalendarClock size={40} className="text-gray-300" />} titulo="Aún no hay próximo año">
          El colegio todavía no ha creado el próximo año académico regular. Vuelve a revisar más adelante.
        </Centrado>
      );
    }
    if (info.ya_matriculado_destino && info.matricula_por_pagar) {
      const cobro = info.matricula_por_pagar;
      return (
        <Centrado icono={<Wallet size={40} className="text-[#701C32]" />} titulo="Falta pagar tu matrícula">
          Tu inscripción para el año {info.anio_destino} fue aprobada. Serás estudiante de ese año cuando pagues la matrícula.
          <div className={`mt-4 rounded-xl border p-3 text-left ${cobro.vencido ? "bg-red-50 border-red-200 text-red-700" : "bg-[#FFF1E3] border-[#F8EBDD] text-[#701C32]"}`}>
            <p className="text-xs font-bold break-words">{cobro.concepto}</p>
            <p className="text-lg font-black">{soles(cobro.monto)}</p>
            {cobro.fecha_vencimiento && (
              <p className="text-xs">{cobro.vencido ? "Venció el" : "Vence el"} {formatearFecha(cobro.fecha_vencimiento)}</p>
            )}
          </div>
        </Centrado>
      );
    }
    if (info.ya_matriculado_destino) {
      return (
        <Centrado icono={<CheckCircle size={40} className="text-green-500" />} titulo="Ya estás matriculado">
          Tu matrícula para el año {info.anio_destino} ya se encuentra registrada.
        </Centrado>
      );
    }
    if (solicitudEnCurso) {
      return (
        <Centrado icono={<Clock size={40} className="text-amber-500" />} titulo="Solicitud enviada">
          Tu solicitud para el año {info.anio_destino}
          {solicitudEnCurso.grado_destino ? ` (${solicitudEnCurso.grado_destino})` : ""} está{" "}
          {solicitudEnCurso.estado === "APROBADA" ? "aprobada" : "en revisión por el colegio"}.
          <div className="mt-3 flex justify-center">{getStatusBadge(solicitudEnCurso.estado)}</div>
        </Centrado>
      );
    }

    const porPagar = info.pagos_pendientes ?? [];
    const hayVencidos = porPagar.some((p) => p.vencido);

    const motivoBloqueo = info.puede_solicitar ? null
      : info.recuperacion?.bloquea ? "Tu apoderado debe acercarse al colegio"
      : !info.pagos_completos ? `Completa tus pagos${info.anio_pagos ? ` del ${info.anio_pagos}` : ""} para inscribirte`
        : info.inscripcion_estado === "PROXIMAMENTE" ? "Inscripciones aún no abiertas"
          : info.inscripcion_estado === "CERRADA" ? "Inscripciones cerradas"
            : info.inscripcion_estado === "NO_CONFIGURADO" ? "Inscripciones no habilitadas"
              : "Inscripción no disponible";

    return (
      <>
        <div className="flex items-center justify-center gap-4 bg-[#FFF1E3] border border-[#F8EBDD] rounded-2xl p-4 mb-4">
          <div className="text-center min-w-0">
            <p className="text-[9px] uppercase font-bold text-gray-400">Actual</p>
            <p className="font-black text-[#701C32] text-sm sm:text-base leading-tight break-words">{info.matricula_actual?.grado || "—"}</p>
            <p className="text-[10px] text-gray-400">{info.matricula_actual?.anio}</p>
          </div>
          <ArrowRight className="text-[#701C32] shrink-0" size={22} />
          <div className="text-center min-w-0">
            <p className="text-[9px] uppercase font-bold text-gray-400">Siguiente</p>
            <p className="font-black text-[#701C32] text-sm sm:text-base leading-tight break-words">{info.grado_destino || "—"}</p>
            <p className="text-[10px] text-gray-400">{info.anio_destino}</p>
          </div>
        </div>

        <div className="space-y-3 mb-4">
          <VentanaInscripcion estado={info.inscripcion_estado} inicio={info.inscripcion_inicio} fin={info.inscripcion_fin} />

          {!info.pagos_completos && (
            <div className={`border rounded-xl p-4 ${hayVencidos ? "bg-red-50 border-red-200" : "bg-amber-50 border-amber-200"}`}>
              <div className="flex items-start gap-2">
                <AlertTriangle size={16} className={`shrink-0 mt-0.5 ${hayVencidos ? "text-red-600" : "text-amber-600"}`} />
                <div className="min-w-0 flex-1">
                  <p className={`text-xs leading-relaxed ${hayVencidos ? "text-red-800" : "text-amber-900"}`}>
                    <span className="font-bold">
                      Te {porPagar.length === 1 ? "falta 1 pago" : `faltan ${porPagar.length} pagos`}.
                    </span>{" "}
                    Para inscribirte al año regular necesitas tener pagado todo el año
                    {info.anio_pagos ? ` ${info.anio_pagos}` : ""}, hasta diciembre, aunque la cuota todavía no haya vencido.
                    Solo cuentan los pagos que tienes en tu cuenta.
                  </p>
                  <ul className="mt-3 bg-white/80 rounded-lg border border-black/5 divide-y divide-black/5 max-h-56 overflow-y-auto">
                    {porPagar.map((p) => (
                      <li key={p.id_pago} className="flex items-center justify-between gap-3 px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-gray-700 break-words">{p.concepto}</p>
                          <p className={`text-[10px] ${p.vencido ? "text-red-600 font-bold" : "text-gray-500"}`}>
                            {p.vencido ? "Vencido" : "Por vencer"}
                            {p.fecha_vencimiento ? ` · ${formatearFecha(p.fecha_vencimiento)}` : ""}
                          </p>
                        </div>
                        <span className={`text-[11px] font-black shrink-0 ${p.vencido ? "text-red-600" : "text-gray-700"}`}>
                          {soles(p.monto)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className={`flex items-center justify-between gap-3 mt-3 pt-3 border-t ${hayVencidos ? "border-red-200" : "border-amber-200"}`}>
                    <span className="text-[10px] font-black text-gray-700 uppercase tracking-widest">Total por pagar</span>
                    <span className="text-lg font-black text-[#701C32] shrink-0">{soles(info.total_pendiente)}</span>
                  </div>
                  <p className="mt-2 text-[11px] text-gray-600 leading-relaxed">
                    Si pagas por el BCP, el pago aparecerá aquí cuando el colegio procese el reporte del banco; no es inmediato.
                  </p>
                  <Link
                    href="/campus/campus-estudiante/inicio-campus/tramites"
                    className="mt-3 w-full inline-flex items-center justify-center gap-2 bg-[#093E7A] hover:bg-[#073365] text-white py-2.5 rounded-lg font-bold text-xs uppercase tracking-wider transition-colors"
                  >
                    <Wallet size={14} /> Ir a mi estado de cuenta
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setModalRegular(true)}
          disabled={!info.puede_solicitar}
          className="mt-auto w-full bg-[#701C32] hover:bg-[#5a1628] disabled:opacity-40 disabled:cursor-not-allowed text-white px-4 py-3.5 rounded-xl font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-red-900/10"
        >
          {info.puede_solicitar ? <Send size={16} className="shrink-0" /> : <Lock size={16} className="shrink-0" />}
          {info.puede_solicitar ? `Inscribirme al año regular ${info.anio_destino}` : motivoBloqueo}
        </button>
      </>
    );
  };

  // ---------------------------------------------------------------------
  // Tarjeta: verano
  // ---------------------------------------------------------------------
  const tarjetaVerano = () => {
    if (cargandoVerano && !verano) {
      return <div className="flex-1 flex items-center justify-center py-10"><Loader2 className="animate-spin text-[#093E7A]" size={32} /></div>;
    }
    if (errorVerano || !verano) {
      return <ErrorConReintento mensaje={errorVerano || "No se pudo cargar la inscripción de verano."} onReintentar={fetchVerano} />;
    }
    if (!verano.disponible) {
      return (
        <Centrado icono={<Sun size={40} className="text-gray-300" />} titulo="Sin verano programado">
          El colegio aún no ha programado el próximo año de verano.
        </Centrado>
      );
    }
    if (verano.ya_inscrito) {
      const admitido = verano.estado_solicitud === "ADMITIDO";
      return (
        <Centrado icono={<CheckCircle size={40} className="text-green-500" />} titulo={`Ya estás inscrito al verano ${verano.id_anio_escolar}`}>
          {admitido ? "Tu admisión está confirmada." : "Realiza el pago fijo de verano para completar tu admisión."}
          <div className="mt-3 flex justify-center">
            <span className={`px-3 py-1 rounded-full text-xs font-bold ${admitido ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"}`}>
              {admitido ? "Admitido" : "Pendiente de pago"}
            </span>
          </div>
          {!admitido && (
            <Link href="/campus/campus-estudiante/inicio-campus/tramites"
                  className="mt-3 inline-flex items-center gap-2 text-xs font-bold text-[#093E7A] hover:underline">
              <Wallet size={14} /> Ir a mi estado de cuenta
            </Link>
          )}
        </Centrado>
      );
    }
    if (verano.condicion === "REPITE") {
      return (
        <Centrado icono={<AlertCircle size={40} className="text-red-400" />} titulo="No aplica verano">
          {verano.mensaje || "Repetirás el año académico, no aplica inscripción a verano."}
        </Centrado>
      );
    }
    if (verano.condicion === "REQUIERE_NIVELACION") {
      return (
        <Centrado icono={<School size={40} className="text-[#701C32]" />} titulo="Se coordina en el colegio">
          {verano.mensaje || "Tu apoderado debe acercarse al colegio para elegir entre examen de recuperación y verano."}
        </Centrado>
      );
    }

    return (
      <>
        <div className="space-y-3 mb-4">
          {verano.grupo_label && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#093E7A]/10 text-[#093E7A] text-xs font-bold">
              <School size={14} /> Aula de verano: {verano.grupo_label}
            </div>
          )}
          <VentanaInscripcion
            estado={verano.abierto ? "ABIERTA" : verano.inicio_inscripcion ? "PROXIMAMENTE" : "NO_CONFIGURADO"}
            inicio={verano.inicio_inscripcion}
            fin={verano.fin_inscripcion}
          />
          <Aviso tono="azul" icono={<Wallet size={16} className="text-[#093E7A]" />}>
            Al inscribirte se genera un <strong>pago fijo de verano</strong>; al pagarlo quedas admitido.
            No necesitas estar al día para inscribirte.
          </Aviso>
        </div>

        <button
          type="button"
          onClick={abrirModalVerano}
          disabled={!verano.abierto}
          className="mt-auto w-full bg-[#093E7A] hover:bg-[#073365] disabled:opacity-40 disabled:cursor-not-allowed text-white py-3.5 rounded-xl font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-900/10"
        >
          {verano.abierto ? <Sun size={16} /> : <Lock size={16} />}
          {verano.abierto ? `Inscribirme al verano ${verano.id_anio_escolar}` : "Inscripciones aún no abiertas"}
        </button>
      </>
    );
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* HEADER */}
      <div className="border-b pb-6">
        <h1 className="text-3xl font-bold text-[#701C32] mb-2 flex items-center gap-3">
          <School size={30} /> Matrícula
        </h1>
        <p className="text-gray-500 text-sm">
          Consulta tu matrícula actual e inscríbete al próximo año regular, al verano, o a los dos.
        </p>
      </div>

      {/* MATRÍCULA ACTUAL */}
      {info && (
        <div className="bg-[#701C32] rounded-3xl p-6 sm:p-7 text-white shadow-lg relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-white/5 pointer-events-none"></div>
          <div className="flex flex-col md:flex-row md:items-center gap-5">
            <div className="md:w-1/3 min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-white/70 mb-2 flex items-center gap-2">
                <BadgeCheck size={14} /> Matrícula actual
              </p>
              <h2 className="text-xl sm:text-2xl font-black leading-tight">{info.alumno.nombres} {info.alumno.apellidos}</h2>
              <p className="text-white/70 text-xs mt-1">DNI: {info.alumno.dni || "—"}</p>
            </div>
            {info.matricula_actual ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
                {[
                  ["Año escolar", info.matricula_actual.anio],
                  ["Estado", info.matricula_actual.estado.toLowerCase()],
                  ["Grado", info.matricula_actual.grado || "—"],
                  ["Sección", info.matricula_actual.seccion || "Por asignar"],
                ].map(([etiqueta, valor]) => (
                  <div key={etiqueta} className="bg-white/10 rounded-xl p-3 backdrop-blur-sm min-w-0">
                    <p className="text-[9px] uppercase font-bold text-white/60">{etiqueta}</p>
                    <p className="font-black text-base sm:text-lg leading-tight first-letter:uppercase break-words">{valor}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="flex-1 text-sm text-white/80 flex items-center gap-2">
                <AlertCircle size={18} className="text-white/60 shrink-0" /> No tienes una matrícula regular registrada.
              </p>
            )}
          </div>
        </div>
      )}

      {/* ÁREAS POR RECUPERAR (ya recuperado y matriculado, no hace falta) */}
      {info?.recuperacion && !(info.recuperacion.situacion === "RECUPERADO" && info.ya_matriculado_destino) && (
        <PanelRecuperacion r={info.recuperacion} />
      )}

      {/* INSCRIPCIONES PARA EL PRÓXIMO AÑO */}
      <div className="space-y-3">
        <h2 className="text-lg font-black text-gray-800 flex items-center gap-2">
          <CalendarCheck className="text-[#701C32]" size={20} /> Inscripción para el próximo año
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-3xl border border-gray-100 shadow-sm flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 bg-[#FFF1E3]/60">
              <p className="text-[10px] font-black uppercase tracking-widest text-[#701C32] flex items-center gap-2">
                <GraduationCap size={14} /> Año regular {info?.anio_destino ?? ""}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">Envías una solicitud y el colegio la aprueba.</p>
            </div>
            <div className="p-6 flex-1 flex flex-col">{tarjetaRegular()}</div>
          </section>

          <section className="bg-white rounded-3xl border border-gray-100 shadow-sm flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 bg-[#093E7A]/5">
              <p className="text-[10px] font-black uppercase tracking-widest text-[#093E7A] flex items-center gap-2">
                <Sun size={14} /> Verano {verano?.id_anio_escolar ?? ""}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">Inscripción directa; quedas admitido al pagar.</p>
            </div>
            <div className="p-6 flex-1 flex flex-col">{tarjetaVerano()}</div>
          </section>
        </div>
      </div>

      {/* HISTORIAL DE SOLICITUDES */}
      {info && (
        <div className="space-y-4">
          <h2 className="text-lg font-black text-gray-800 flex items-center gap-2">
            <FileText className="text-[#701C32]" size={20} /> Mis solicitudes de renovación
          </h2>

          {info.solicitudes.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 text-center border-2 border-dashed border-gray-200">
              <FileText size={36} className="mx-auto text-gray-300 mb-3" />
              <p className="text-sm font-medium text-gray-500">Aún no has realizado ninguna solicitud de renovación.</p>
            </div>
          ) : (
            <div className="grid gap-4">
              {info.solicitudes.map((sol) => (
                <div key={sol.id_solicitud_matricula} className="bg-white p-5 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow">
                  <div className="flex items-center justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="size-12 rounded-xl bg-[#FFF1E3] border border-[#F8EBDD] flex items-center justify-center text-[#701C32] shrink-0">
                        <CalendarCheck size={22} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-gray-800">
                          Renovación {sol.anio_destino} {sol.grado_destino ? `· ${sol.grado_destino}` : ""}
                        </h4>
                        <p className="text-gray-400 text-xs">
                          Solicitada el {new Date(sol.fecha_solicitud).toLocaleDateString("es-PE", { day: "numeric", month: "long", year: "numeric" })}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-bold text-gray-400 uppercase mb-1">Estado</p>
                      {getStatusBadge(sol.estado)}
                    </div>
                  </div>

                  {sol.comentario && (
                    <p className="mt-3 text-xs text-gray-500 italic">Tu comentario: &quot;{sol.comentario}&quot;</p>
                  )}
                  {sol.respuesta_admin && (
                    <div className="mt-3 p-3 bg-gray-50 border-l-4 border-[#701C32] rounded-r-lg">
                      <p className="text-[10px] font-black text-[#701C32] uppercase mb-1">Respuesta del Colegio:</p>
                      <p className="text-sm text-gray-700 leading-relaxed italic">&quot;{sol.respuesta_admin}&quot;</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: AÑO REGULAR */}
      {modalRegular && info && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="bg-[#701C32] p-4 flex justify-between items-center text-white">
              <h3 className="font-bold flex items-center gap-2">
                <GraduationCap size={18} /> Inscripción al año regular {info.anio_destino}
              </h3>
              <button type="button" onClick={() => setModalRegular(false)} disabled={enviandoRegular}
                      aria-label="Cerrar" className="hover:rotate-90 transition-transform disabled:opacity-50">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSolicitar} className="p-6 space-y-5">
              <Aviso tono="azul" icono={<AlertCircle size={18} className="text-blue-600" />}>
                <p className="font-bold uppercase mb-1">Resumen de la solicitud</p>
                <p className="text-sm">
                  Solicitarás tu vacante para <span className="font-bold">{info.grado_destino}</span> en el
                  año <span className="font-bold">{info.anio_destino}</span>. Cuando el colegio la apruebe se
                  registrará tu matrícula y su cobro de matrícula.
                </p>
              </Aviso>

              <div>
                <label htmlFor="comentario-renovacion" className="block text-xs font-bold text-gray-500 uppercase mb-1">Comentario (opcional)</label>
                <textarea
                  id="comentario-renovacion"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#701C32]/20 min-h-[100px]"
                  placeholder="Escribe alguna observación para la administración (opcional)..."
                  value={comentario}
                  maxLength={500}
                  onChange={(e) => setComentario(e.target.value)}
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button type="button" onClick={() => setModalRegular(false)} disabled={enviandoRegular}
                        className="flex-1 py-3 text-gray-500 font-bold text-sm hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50">
                  Cancelar
                </button>
                <button type="submit" disabled={enviandoRegular}
                        className="flex-1 py-3 bg-[#701C32] text-white font-bold text-sm rounded-xl hover:bg-[#5a1628] transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  {enviandoRegular ? <Loader2 className="animate-spin" size={18} /> : "Enviar solicitud"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VERANO */}
      {modalVerano && verano && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl animate-in fade-in zoom-in duration-200 overflow-hidden">
            <div className="bg-[#093E7A] p-4 flex justify-between items-center text-white shrink-0">
              <h3 className="font-bold flex items-center gap-2">
                <Sun size={18} /> Inscripción al verano {verano.id_anio_escolar}
              </h3>
              <button type="button" onClick={() => setModalVerano(false)} disabled={enviandoVerano}
                      aria-label="Cerrar" className="hover:rotate-90 transition-transform disabled:opacity-50">
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">
              {cargandoCursos ? (
                <div className="flex items-center justify-center py-8"><Loader2 className="animate-spin text-[#093E7A]" size={28} /></div>
              ) : errorCursos ? (
                <ErrorConReintento mensaje={errorCursos} onReintentar={cargarCursosVerano} />
              ) : (
                <>
                  <div>
                    <p className="block text-xs font-bold text-gray-500 uppercase mb-2">Modalidad</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {([
                        { v: "CURSOS", t: "Solo cursos", ok: fijos.length > 0 },
                        { v: "TALLER", t: "Solo taller(es)", ok: talleres.length > 0 },
                        { v: "CURSOS_Y_TALLER", t: "Cursos + taller(es)", ok: fijos.length > 0 && talleres.length > 0 },
                      ] as { v: Modalidad; t: string; ok: boolean }[]).map(opt => (
                        <button
                          type="button"
                          key={opt.v}
                          disabled={!opt.ok}
                          onClick={() => setModalidadVerano(opt.v)}
                          className={`px-3 py-2 rounded-lg border font-bold text-xs transition-all disabled:opacity-40 disabled:cursor-not-allowed ${modalidadVerano === opt.v ? "bg-[#093E7A] text-white border-[#093E7A]" : "bg-white text-slate-600 border-slate-200"}`}
                        >{opt.t}</button>
                      ))}
                    </div>
                    {fijos.length === 0 && talleres.length === 0 && (
                      <p className="text-xs text-red-600 mt-2">El colegio aún no ha cargado cursos ni talleres de verano para tu aula.</p>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {usaCursos && (
                      <div>
                        <p className="text-xs font-bold text-gray-500 uppercase mb-2">Cursos</p>
                        {fijos.length === 0 ? <p className="text-xs text-gray-400 italic">Sin cursos para tu aula.</p> :
                          fijos.map((c) => (
                            <label key={c.id_curso} className="flex items-center gap-2 cursor-pointer mb-1.5">
                              <input type="checkbox" className="w-4 h-4 accent-[#093E7A]" checked={cursosSelV.includes(c.id_curso)} onChange={() => setCursosSelV(prev => toggle(prev, c.id_curso))} />
                              <span className="text-sm text-gray-600">{c.nombre}</span>
                            </label>
                          ))}
                      </div>
                    )}
                    {usaTalleres && (
                      <div>
                        <p className="text-xs font-bold text-gray-500 uppercase mb-2">Talleres</p>
                        {talleres.length === 0 ? <p className="text-xs text-gray-400 italic">Sin talleres.</p> :
                          talleres.map((c) => (
                            <label key={c.id_curso} className="flex items-center gap-2 cursor-pointer mb-1.5">
                              <input type="checkbox" className="w-4 h-4 accent-[#093E7A]" checked={talleresSelV.includes(c.id_curso)} onChange={() => setTalleresSelV(prev => toggle(prev, c.id_curso))} />
                              <span className="text-sm text-gray-600">{c.nombre}</span>
                            </label>
                          ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              <p className="text-xs text-gray-500 bg-[#093E7A]/5 border border-[#093E7A]/10 rounded-lg p-3">
                Se generará un <strong>pago fijo de verano</strong> que deberás cancelar por completo para ser admitido.
              </p>
            </div>

            <div className="flex gap-3 p-4 border-t border-gray-100 shrink-0">
              <button type="button" onClick={() => setModalVerano(false)} disabled={enviandoVerano}
                      className="flex-1 py-3 text-gray-500 font-bold text-sm hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50">
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleInscribirVerano}
                disabled={enviandoVerano || cargandoCursos || !!errorCursos || faltaEleccion}
                className="flex-1 py-3 bg-[#093E7A] text-white font-bold text-sm rounded-xl hover:bg-[#073365] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {enviandoVerano ? <Loader2 className="animate-spin" size={18} /> : <><Send size={15} /> Confirmar inscripción</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
