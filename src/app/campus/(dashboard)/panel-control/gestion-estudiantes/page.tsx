"use client";
import { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AlumnoBase } from "@/src/interfaces/admision";
import EdadBadge from "@/src/components/utils/CalcularEdad";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import { RoleGuard } from '@/src/components/auth/RoleGuard';
import { ModalEditarEstudiante } from "@/src/components/Campus/PanelControl/ModalEditarEstudiante";
import { usePermisos } from "@/src/hooks/usePermisos";
import { NotasFinales } from "@/src/components/Campus/PanelControl/NotasFinales";
import { CatalogoFaltas } from "@/src/components/Campus/PanelControl/CatalogoFaltas";
import { ReporteAsistencia } from "@/src/components/Campus/ReporteAsistencia";
import { RenovacionManual, type AlumnoParaRenovar } from "@/src/components/Campus/PanelControl/RenovacionManual";
import { BuscadorLista, coincideAlumno } from "@/src/components/Campus/PanelControl/BuscadorLista";
import { Recuperacion } from "@/src/components/Campus/PanelControl/Recuperacion";
import { DeshacerRenovacion, type SolicitudParaDeshacer } from "@/src/components/Campus/PanelControl/DeshacerRenovacion";

// Pestañas del apartado. Los `id` coinciden con el catálogo de permisos.
const PESTANAS_ESTUDIANTES = [
    { id: "estudiantes", label: "Estudiantes", icon: "group" },
    { id: "postulantes", label: "Solicitudes de Admisión", icon: "pending_actions" },
    { id: "renovaciones", label: "Renovaciones de Matrícula", icon: "autorenew" },
    { id: "recuperacion", label: "Recuperación", icon: "history_edu" },
    { id: "verano", label: "Inscripciones de Verano", icon: "wb_sunny" },
    { id: "notas", label: "Notas Finales", icon: "grading" },
    { id: "asistencia", label: "Reporte de Asistencia", icon: "fact_check" },
    { id: "faltas", label: "Catálogo de Faltas", icon: "gavel" },
] as const;

/** Situación de fin de año que impide aprobar una renovación desde la lista. */
const ETIQUETA_SITUACION: Record<string, string> = {
    EN_NIVELACION: "En nivelación",
    NO_RECUPERADO: "Le quedaron áreas sin recuperar",
    REPITE: "Repite de grado",
};

/**
 * Alumnos que ya forman parte del colegio: se pintan en verde.
 * Espejo de ACTIVOS en app/modules/users/alumno/estados.py (backend).
 * Antes esta lista incluía "ACTIVO", un estado que el sistema nunca escribe.
 */
const ESTADOS_ACTIVOS: string[] = ["ADMITIDO", "ESTUDIANTE"];

/**
 * Documentos que pide el formulario de admisión del año regular.
 * Es la misma lista que usa la web pública (DOCS_ADMISION en (web)/admision):
 * si allí se añade uno, hay que añadirlo aquí para que el colegio lo vea.
 */
const DOCS_ADMISION_REGULAR = [
    { campo: "doc_dni_menor", label: "DNI del menor", corto: "DNI menor" },
    { campo: "doc_dni_apoderado", label: "DNI del padre / apoderado", corto: "DNI apoderado" },
    { campo: "doc_fum", label: "Ficha Única de Matrícula (FUM)", corto: "FUM" },
    { campo: "doc_certificado_estudios", label: "Certificado de estudios anteriores", corto: "Certificado" },
] as const;

/** Los cuatro documentos del postulante, para abrirlos sin entrar al expediente. */
function DocumentosAdmision({ alumno }: { alumno: AlumnoBase }) {
    const adjuntos = DOCS_ADMISION_REGULAR.map((d) => ({
        ...d,
        url: (alumno as unknown as Record<string, string | null>)[d.campo] || null,
    }));
    const cuantos = adjuntos.filter((d) => d.url).length;

    return (
        <div className="space-y-1.5">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                cuantos === DOCS_ADMISION_REGULAR.length ? "bg-green-100 text-green-700"
                    : cuantos === 0 ? "bg-red-100 text-red-600"
                    : "bg-amber-100 text-amber-700"
            }`}>
                {cuantos} / {DOCS_ADMISION_REGULAR.length} adjuntos
            </span>
            <div className="flex flex-wrap gap-1">
                {adjuntos.map((d) => d.url ? (
                    <a
                        key={d.campo}
                        href={d.url}
                        target="_blank"
                        rel="noreferrer"
                        title={`Abrir: ${d.label}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#093E7A]/5 text-[#093E7A] text-[10px] font-bold hover:bg-[#093E7A]/10 transition-colors"
                    >
                        <span className="material-symbols-outlined text-[13px]">description</span>
                        {d.corto}
                    </a>
                ) : (
                    <span
                        key={d.campo}
                        title={`Falta: ${d.label}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 text-slate-300 text-[10px] font-bold line-through"
                    >
                        {d.corto}
                    </span>
                ))}
            </div>
        </div>
    );
}

/** «1ero de Secundaria»: el número solo no dice de qué nivel es. */
const nombreGrado = (grado?: AlumnoBase["grado_ingreso"] | null) => {
    if (!grado?.nombre) return "No definido";
    const nivel = grado.nivel?.trim();
    return nivel ? `${grado.nombre} de ${nivel.charAt(0).toUpperCase()}${nivel.slice(1).toLowerCase()}` : grado.nombre;
};

/** «Exonerado 50 %» si el alumno tiene exoneración de pagos. */
function BadgeExonerado({ porcentaje }: { porcentaje?: number | null }) {
    if (!porcentaje) return null;
    return (
        <span
            title="Exoneración de matrícula, pensiones y módulos"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black whitespace-nowrap border bg-[#093E7A]/5 text-[#093E7A] border-[#093E7A]/20"
        >
            <span className="material-symbols-outlined text-[12px]">redeem</span>
            Exonerado {porcentaje} %
        </span>
    );
}

/**
 * Estado del alumno en la lista. El ADMITIDO ya es del colegio pero todavía
 * no ha pagado su vacante y su matrícula: sale en ámbar (en «Todos»).
 * Debajo, la vacante o matrícula que tenga sin pagar (en rojo si ya venció).
 * El SIN MATRICULA terminó su año y aún no paga la del siguiente: en guinda,
 * con el año en el que ya está inscrito si renovó.
 */
function EstadoAlumno({ alumno }: { alumno: AlumnoBase }) {
    const estado = alumno.estado_ingreso;
    const pendientes = Array.isArray(alumno.cobros_ingreso_pendientes) ? alumno.cobros_ingreso_pendientes : [];
    const sinMatricula = estado === "SIN MATRICULA";
    const clase = estado === "ADMITIDO"
        ? "bg-amber-100 text-amber-800"
        : sinMatricula
        ? "bg-[#701C32] text-white"
        : ESTADOS_ACTIVOS.includes(estado)
            ? "bg-green-100 text-green-700"
            : estado === "RECHAZADO"
                ? "bg-red-100 text-red-700"
                : "bg-blue-100 text-[#093E7A]";

    return (
        <div className="flex flex-col items-start gap-1">
            <span
                className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap ${clase}`}
                title={estado === "ADMITIDO"
                    ? "Admitido: pasará a ESTUDIANTE cuando tenga pagadas la vacante y la matrícula"
                    : sinMatricula ? "Terminó su año: volverá a ESTUDIANTE cuando pague la matrícula del siguiente" : undefined}
            >
                {sinMatricula ? "SIN MATRÍCULA" : estado}
            </span>
            {sinMatricula && (
                <span className="text-[10px] font-bold text-[#617489] whitespace-nowrap">
                    {alumno.anio_inscrito ? `Renovó para ${alumno.anio_inscrito}` : "Aún no renueva"}
                </span>
            )}
            <BadgeExonerado porcentaje={alumno.exoneracion_pago} />
            {pendientes.map((c, i) => (
                <span
                    key={`${c.categoria}-${i}`}
                    title={c.concepto}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black whitespace-nowrap border ${
                        c.vencido
                            ? "bg-red-50 text-red-700 border-red-200"
                            : "bg-[#FFF1E3] text-[#701C32] border-[#701C32]/20"
                    }`}
                >
                    <span className="material-symbols-outlined text-[12px]">{c.vencido ? "error" : "schedule"}</span>
                    {c.categoria === "VACANTE" ? "Vacante" : "Matrícula"} {c.vencido ? "vencida" : "pendiente"}
                </span>
            ))}
        </div>
    );
}

/** Fila de «nada coincide», con botón para volver a ver todo. */
function SinCoincidencias({ columnas, buscado, onLimpiar }: { columnas: number; buscado: string; onLimpiar: () => void }) {
    return (
        <tr>
            <td colSpan={columnas} className="text-center py-12 text-gray-400 text-sm">
                Ningún alumno coincide con «{buscado.trim()}».{" "}
                <button type="button" onClick={onLimpiar} className="font-bold text-[#093E7A] hover:underline">
                    Ver todos
                </button>
            </td>
        </tr>
    );
}

function InfoItem({ label, value }: { label: string, value: string }) {
    return (
        <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter mb-0.5">{label}</p>
            <p className="text-sm font-bold text-slate-800 leading-tight">{value || "---"}</p>
        </div>
    );
}

export default function GestionEstudiantesPage() {

    const [busqueda, setBusqueda] = useState("");
    const [filtroEstadoEstudiante, setFiltroEstadoEstudiante] = useState<"ESTUDIANTE" | "SIN MATRICULA" | "RETIRADO" | "TODOS">("ESTUDIANTE");
    const [alumnos, setAlumnos] = useState<AlumnoBase[]>([]);
    const [loading, setLoading] = useState(true);
    // Vista actual: "estudiantes" | "postulantes" | "renovaciones" | "verano" | "notas"
    // El tipo sale de PESTANAS_ESTUDIANTES: así, al añadir una pestaña arriba,
    // no hay que acordarse de repetir su id también aquí.
    const [vista, setVista] = useState<(typeof PESTANAS_ESTUDIANTES)[number]["id"]>("estudiantes");
    const { tienePermiso, acciones, loading: loadingPermisos } = usePermisos();

    // Qué puede hacer en cada pestaña. El servidor lo comprueba igual; esto
    // solo evita ofrecer botones que luego se rechazarían.
    const puedeEst = acciones("gestion_estudiantes", "estudiantes");
    const puedePost = acciones("gestion_estudiantes", "postulantes");
    const puedeRenov = acciones("gestion_estudiantes", "renovaciones");
    const puedeVerano = acciones("gestion_estudiantes", "verano");

    // Si la pestaña abierta no está permitida, se abre la primera que sí lo esté
    useEffect(() => {
        if (loadingPermisos) return;
        if (tienePermiso("gestion_estudiantes", vista)) return;
        const primera = PESTANAS_ESTUDIANTES.find((t) => tienePermiso("gestion_estudiantes", t.id));
        if (primera) setVista(primera.id);
    }, [loadingPermisos, vista, tienePermiso]);
    // --- Inscripciones de verano ---
    const [veranoSolicitudes, setVeranoSolicitudes] = useState<any[]>([]);
    // Buscadores de Renovaciones y de Verano: filtran lo ya cargado, cada uno el suyo.
    const [buscaRenov, setBuscaRenov] = useState("");
    const [buscaVerano, setBuscaVerano] = useState("");
    const [modalInfo, setModalInfo] = useState<{ abierto: boolean, datos: any | null }>({
        abierto: false,
        datos: null
    });
    const [cargandoDetalle, setCargandoDetalle] = useState(false);
    // Estados para el Modal de Rechazo
    const [modalRechazo, setModalRechazo] = useState({ abierto: false, id: 0, nombre: "" });
    const [motivoRechazo, setMotivoRechazo] = useState("");
    // Estudiante en edición (null = modal cerrado)
    const [alumnoEditando, setAlumnoEditando] = useState<AlumnoBase | null>(null);

    // --- Renovaciones de matrícula ---
    // Renovación manual: desde la pestaña Renovaciones (alumno por buscar) o
    // desde una fila de Estudiantes (alumno ya elegido).
    const [renovacionManual, setRenovacionManual] = useState<{ abierto: boolean; alumno: AlumnoParaRenovar | null; anio?: string }>({
        abierto: false, alumno: null,
    });
    const [renovaciones, setRenovaciones] = useState<any[]>([]);
    const [filtroRenovEstado, setFiltroRenovEstado] = useState<"PENDIENTE" | "APROBADA" | "RECHAZADA" | "TODAS">("PENDIENTE");
    const [modalDecision, setModalDecision] = useState<{ abierto: boolean, solicitud: any | null, aprobar: boolean }>({
        abierto: false, solicitud: null, aprobar: true
    });
    const [respuestaAdmin, setRespuestaAdmin] = useState("");
    const [procesando, setProcesando] = useState(false);
    // El administrador confirma que aprueba aunque al alumno le falten pagos.
    // Renovación aprobada que se va a deshacer (null = ventana cerrada)
    const [porDeshacer, setPorDeshacer] = useState<SolicitudParaDeshacer | null>(null);

    // --- Modal de Retiro de Estudiante ---
    const [modalRetiro, setModalRetiro] = useState<{ abierto: boolean; alumno: AlumnoBase | null }>({
        abierto: false,
        alumno: null,
    });
    const [procesandoRetiro, setProcesandoRetiro] = useState(false);

    // --- Modal de Reincorporación de Estudiante ---
    const [modalReincorporar, setModalReincorporar] = useState<{ abierto: boolean; alumno: AlumnoBase | null }>({
        abierto: false,
        alumno: null,
    });
    const [idGradoReincorporar, setIdGradoReincorporar] = useState<number | "">("");
    const [idSeccionReincorporar, setIdSeccionReincorporar] = useState<number | "">("");
    const [generarPagosReincorporar, setGenerarPagosReincorporar] = useState(true);
    const [listaGrados, setListaGrados] = useState<any[]>([]);
    const [listaSecciones, setListaSecciones] = useState<any[]>([]);
    const [procesandoReincorporar, setProcesandoReincorporar] = useState(false);

    const cargarGrados = async () => {
        try {
            const res = await apiFetch("/academic/grados/");
            if (res.ok) {
                const data = await res.json();
                setListaGrados(Array.isArray(data) ? data : []);
            }
        } catch (e) {
            console.error("Error cargando grados:", e);
        }
    };

    const cargarSecciones = async (idGrado: number) => {
        try {
            const res = await apiFetch(`/academic/secciones/?grado_id=${idGrado}`);
            if (res.ok) {
                const data = await res.json();
                setListaSecciones(Array.isArray(data) ? data : []);
            }
        } catch (e) {
            console.error("Error cargando secciones:", e);
        }
    };

    const abrirModalReincorporar = (alumno: AlumnoBase) => {
        cargarGrados();
        // Se propone el último grado que cursó, no con el que entró al colegio.
        const idGrado = alumno.grado_actual?.id_grado ?? alumno.id_grado_ingreso;
        setIdGradoReincorporar(idGrado || "");
        if (idGrado) {
            cargarSecciones(idGrado);
        } else {
            setListaSecciones([]);
        }
        setIdSeccionReincorporar("");
        setGenerarPagosReincorporar(true);
        setModalReincorporar({ abierto: true, alumno });
    };

    const ejecutarReincorporacion = async () => {
        if (!modalReincorporar.alumno || !idGradoReincorporar) {
            toast.error("Por favor selecciona el grado al que se reincorporará el estudiante");
            return;
        }
        setProcesandoReincorporar(true);
        try {
            const res = await apiFetch(`/alumnos/reincorporar/${modalReincorporar.alumno.id_alumno}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id_grado: Number(idGradoReincorporar),
                    id_seccion: idSeccionReincorporar ? Number(idSeccionReincorporar) : null,
                    generar_pagos: generarPagosReincorporar,
                }),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => null);
                throw new Error(err?.detail || "No se pudo reincorporar al estudiante");
            }
            const data = await res.json();
            toast.success(data.message || "Estudiante reincorporado con éxito");
            setModalReincorporar({ abierto: false, alumno: null });
            cargarDatos();
        } catch (error: any) {
            toast.error(error.message || "Error al reincorporar estudiante");
        } finally {
            setProcesandoReincorporar(false);
        }
    };

    const ejecutarRetiro = async () => {
        if (!modalRetiro.alumno) return;
        setProcesandoRetiro(true);
        try {
            const res = await apiFetch(`/alumnos/retirar/${modalRetiro.alumno.id_alumno}`, {
                method: "POST",
            });
            if (!res.ok) {
                const err = await res.json().catch(() => null);
                throw new Error(err?.detail || "No se pudo retirar al estudiante");
            }
            const data = await res.json();
            toast.success(data.message || "Estudiante retirado con éxito");
            setModalRetiro({ abierto: false, alumno: null });
            cargarDatos();
        } catch (error: any) {
            toast.error(error.message || "Error al retirar estudiante");
        } finally {
            setProcesandoRetiro(false);
        }
    };

    // Cada carga lleva un número. Si mientras llega se pidió otra (se siguió
    // escribiendo, se cambió el filtro), su respuesta se descarta: si no, una
    // respuesta lenta —la lista completa— podía llegar después de la búsqueda
    // y pisarla. Es el mismo fallo que tenía Caja y recaudación.
    const ultimaCarga = useRef(0);

    const cargarDatos = async () => {
        const carga = ++ultimaCarga.current;
        const vigente = () => carga === ultimaCarga.current;
        setLoading(true);
        try {
            let urlRuta = vista === "postulantes" ? "/alumnos/solicitudes-pendientes" : "/alumnos/";
            const params: string[] = [];

            // La búsqueda acepta nombre, apellidos o DNI. Va codificada porque
            // un nombre lleva espacios y tildes, que no son válidos en una URL.
            if (busqueda.trim()) {
                params.push(`busqueda=${encodeURIComponent(busqueda.trim())}`);
            }

            // Filtro de estado en la pestaña Estudiantes (ESTUDIANTE / RETIRADO / TODOS)
            if (vista === "estudiantes" && filtroEstadoEstudiante !== "TODOS") {
                params.push(`estado=${encodeURIComponent(filtroEstadoEstudiante)}`);
            }

            if (params.length > 0) {
                const separador = urlRuta.includes("?") ? "&" : "?";
                urlRuta += `${separador}${params.join("&")}`;
            }

            // Usamos tu función apiFetch pasándole el string limpio
            const response = await apiFetch(urlRuta);
            if (!vigente()) return;
            if (!response.ok) throw new Error("Error al obtener datos");

            const data = await response.json();
            if (!vigente()) return;
            const lista: AlumnoBase[] = Array.isArray(data) ? data : [];
            setAlumnos(lista);
            return lista;
        } catch (error) {
            if (!vigente()) return;
            console.error("Error cargando alumnos:", error); // Para ver el error real en la consola de tu navegador
            toast.error("No se pudo conectar con el servidor");
        } finally {
            if (vigente()) setLoading(false);
        }
    };

    // Tras guardar, la lista se recarga y el modal vuelve a apuntar al dato del
    // servidor: así la cabecera y el formulario reflejan lo realmente guardado.
    const trasGuardarEstudiante = async () => {
        const data = await cargarDatos();
        setAlumnoEditando((actual) => {
            if (!actual || !data) return actual;
            return data.find((a) => a.id_alumno === actual.id_alumno) ?? actual;
        });
    };

    // Exigir (o no) el cambio de contraseña en el próximo ingreso. Es el mismo
    // interruptor que tiene Gestión de Personal y usa el mismo endpoint; para
    // una cuenta de alumno el servidor pide «Estudiantes → Editar».
    const [cambiandoPassword, setCambiandoPassword] = useState<number | null>(null);

    const handleTogglePassword = async (alumno: AlumnoBase, forzar: boolean) => {
        if (!alumno.id_usuario || cambiandoPassword !== null) return;
        setCambiandoPassword(alumno.id_alumno);
        try {
            const res = await apiFetch(
                `/personal/usuario/${alumno.id_usuario}/forzar-cambio-password?debe_cambiar=${forzar}`,
                { method: "PATCH" }
            );
            if (!res.ok) {
                toast.error(await mensajeDeError(res, "No se pudo actualizar la configuración de contraseña"));
                return;
            }
            toast.success(
                forzar
                    ? `Se exigirá cambio de contraseña a ${alumno.nombres} en su próximo ingreso.`
                    : `Se desactivó la exigencia de cambio de contraseña para ${alumno.nombres}.`
            );
            // Solo se toca la fila cambiada: recargar la lista entera perdería el
            // punto donde estaba el administrador.
            setAlumnos((prev) =>
                prev.map((a) =>
                    a.id_alumno === alumno.id_alumno && a.usuario
                        ? { ...a, usuario: { ...a.usuario, debe_cambiar_password: forzar } }
                        : a
                )
            );
        } catch {
            toast.error("Error de conexión al actualizar");
        } finally {
            setCambiandoPassword(null);
        }
    };

    const cargarRenovaciones = async () => {
        setLoading(true);
        try {
            const estadoParam = filtroRenovEstado !== "TODAS" ? `?estado=${filtroRenovEstado}` : "";
            const response = await apiFetch(`/enrollment/renovacion-solicitudes/${estadoParam}`);
            if (!response.ok) throw new Error("Error al obtener solicitudes");
            const data = await response.json();
            setRenovaciones(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error("Error cargando renovaciones:", error);
            toast.error("No se pudieron cargar las solicitudes de renovación");
        } finally {
            setLoading(false);
        }
    };

    const cargarVerano = async () => {
        setLoading(true);
        try {
            const response = await apiFetch(`/verano/solicitudes`);
            if (!response.ok) throw new Error("Error al obtener inscripciones de verano");
            const data = await response.json();
            setVeranoSolicitudes(Array.isArray(data) ? data : []);
        } catch (error) {
            console.error("Error cargando inscripciones de verano:", error);
            toast.error("No se pudieron cargar las inscripciones de verano");
        } finally {
            setLoading(false);
        }
    };

    const admitirVerano = async (id: number) => {
        const promise = apiFetch(`/verano/solicitudes/${id}/admitir`, { method: "POST" }).then(async (res) => {
            const body = await res.json().catch(() => null);
            if (!res.ok) throw new Error(body?.detail || "No se pudo admitir");
            cargarVerano();
            return body;
        });
        toast.promise(promise, { loading: "Procesando...", success: "Alumno admitido y matrícula de verano creada", error: (e) => e.message });
    };

    useEffect(() => {
        if (vista === "renovaciones") {
            cargarRenovaciones();
            return;
        }
        if (vista === "verano") {
            cargarVerano();
            return;
        }
        // Estas se sirven solas: piden sus datos con sus propios filtros, así
        // que aquí no hay que traer el padrón entero.
        if (vista === "notas" || vista === "asistencia" || vista === "recuperacion") return;
        const delayDebounceFn = setTimeout(() => {
            cargarDatos();
        }, 300); // 300ms de debounce para no saturar la API mientras escribes

        return () => clearTimeout(delayDebounceFn);
    }, [vista, busqueda, filtroEstadoEstudiante]);

    const renovacionesVisibles = useMemo(
        () => renovaciones.filter((s) => coincideAlumno(s?.alumno_nombre, s?.alumno_dni, buscaRenov)),
        [renovaciones, buscaRenov]);
    const veranoVisibles = useMemo(
        () => veranoSolicitudes.filter((s) => coincideAlumno(s?.alumno_nombre, s?.alumno_dni, buscaVerano)),
        [veranoSolicitudes, buscaVerano]);

    // Recargar renovaciones al cambiar el filtro de estado
    useEffect(() => {
        if (vista === "renovaciones") cargarRenovaciones();
    }, [filtroRenovEstado]);

    // Aprobar / rechazar una solicitud de renovación
    const decidirRenovacion = async () => {
        if (!modalDecision.solicitud) return;
        setProcesando(true);
        try {
            const res = await apiFetch(
                `/enrollment/renovacion-solicitudes/${modalDecision.solicitud.id_solicitud_matricula}/decidir`,
                {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        aprobado: modalDecision.aprobar,
                        respuesta_admin: respuestaAdmin || null,
                    })
                }
            );
            if (res.status === 409) {
                // Le faltan pagos y no se sabía (cambiaron desde que se abrió la
                // lista): se enseñan los de ahora. Con deuda solo se renueva a mano.
                const detalle = (await res.clone().json().catch(() => null))?.detail;
                if (detalle?.codigo === "DEUDA_SOLO_MANUAL") {
                    setModalDecision((prev) => prev.solicitud
                        ? { ...prev, solicitud: { ...prev.solicitud, pagos: detalle.pagos } }
                        : prev);
                    toast.warning(detalle.mensaje || "Al alumno le faltan pagos: solo se puede renovar manualmente.");
                    return;
                }
                // Está en nivelación, no recuperó o repite, y no se sabía.
                if (detalle?.codigo === "SITUACION_SOLO_MANUAL") {
                    setModalDecision((prev) => prev.solicitud
                        ? { ...prev, solicitud: { ...prev.solicitud, situacion: detalle.situacion } }
                        : prev);
                    toast.warning(detalle.mensaje || "Por su situación académica no se puede aprobar desde aquí.");
                    return;
                }
            }
            if (!res.ok) {
                throw new Error(await mensajeDeError(res, "Error al procesar la solicitud"));
            }
            const datos = await res.json().catch(() => null);
            toast.success(datos?.mensaje || (modalDecision.aprobar ? "Renovación aprobada y matrícula registrada" : "Solicitud rechazada"));
            setModalDecision({ abierto: false, solicitud: null, aprobar: true });
            setRespuestaAdmin("");
            cargarRenovaciones();
        } catch (e: any) {
            toast.error(e.message || "No se pudo procesar la solicitud");
        } finally {
            setProcesando(false);
        }
    };

    // Espacio duro (\u00a0): que «S/» y el importe no queden en líneas distintas.
    const solesRenov = (n: number) =>
        `S/\u00a0${Number(n || 0).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    // Se está aprobando una solicitud de alguien a quien le faltan pagos del año.
    const pagosDecision = modalDecision.solicitud?.pagos;
    const faltaPagarRenov = modalDecision.aprobar && !!pagosDecision && !pagosDecision.error && !pagosDecision.completo;

    // Por su situación académica no se aprueba desde aquí: en nivelación todavía
    // no puede renovar; condicionado o repitente, solo a mano y con su permiso.
    const situacionDecision = modalDecision.aprobar ? modalDecision.solicitud?.situacion : null;
    const permisoSituacion = situacionDecision?.codigo === "REPITE" ? puedeRenov.repitentes
        : situacionDecision?.codigo === "NO_RECUPERADO" ? puedeRenov.condicionada : false;
    const noSeAprueba = faltaPagarRenov || !!situacionDecision;

    // De la solicitud con deuda a la renovación manual, con el alumno y el año ya
    // elegidos. Al renovarlo, su solicitud queda aprobada.
    const renovarAManoSolicitud = () => {
        const s = modalDecision.solicitud;
        if (!s) return;
        setModalDecision({ abierto: false, solicitud: null, aprobar: true });
        setRenovacionManual({
            abierto: true,
            anio: s.anio_destino,
            alumno: { id_alumno: s.id_alumno, nombres: s.alumno_nombres ?? "", apellidos: s.alumno_apellidos ?? "", dni: s.alumno_dni ?? "" },
        });
    };

    const badgeRenovacion = (estado: string) => {
        const map: any = {
            PENDIENTE: "bg-blue-100 text-[#093E7A]",
            APROBADA: "bg-green-100 text-green-700",
            RECHAZADA: "bg-red-100 text-red-700",
        };
        return map[estado] || "bg-gray-100 text-gray-600";
    };
    const verDetalle = async (id: number) => {
        setCargandoDetalle(true);
        try {
            const res = await apiFetch(`/alumnos/detalle-completo/${id}`);
            if (!res.ok) throw new Error();
            const data = await res.json();
            setModalInfo({ abierto: true, datos: data });
        } catch (error) {
            toast.error("No se pudo obtener la información detallada");
        } finally {
            setCargandoDetalle(false);
        }
    };
    // Año en el que quedarán inscritos los que se admitan: el que tenga las
    // inscripciones abiertas. undefined = sin saber; null = ninguno abierto.
    const [anioAdmision, setAnioAdmision] = useState<string | null | undefined>(undefined);
    const cargarAnioAdmision = async () => {
        try {
            const res = await apiFetch("/enrollment/opciones-inscripcion");
            if (!res.ok) throw new Error();
            setAnioAdmision((await res.json())?.anio_admision ?? null);
        } catch {
            // Solo es informativo: el servidor lo comprueba al admitir.
            setAnioAdmision(undefined);
        }
    };
    useEffect(() => {
        if (vista === "postulantes") cargarAnioAdmision();
    }, [vista]);

    const [decidiendo, setDecidiendo] = useState(false);
    const decidiendoRef = useRef(false);

    // 2. Función Principal de Decisión
    const ejecutarDecision = async (id: number, aprobado: boolean, motivo?: string) => {
        if (decidiendoRef.current) return; // doble clic
        decidiendoRef.current = true;
        setDecidiendo(true);
        setModalInfo({ abierto: false, datos: null });
        const url = `/alumnos/decidir-admision/${id}?aprobado=${aprobado}${motivo ? `&motivo=${encodeURIComponent(motivo)}` : ""}`;

        const promise = apiFetch(url, { method: "POST" }).then(async (res) => {
            if (!res.ok) {
                // 409: ya la decidió otro, o no hay año abierto. Se refresca.
                if (res.status === 409) { cargarDatos(); cargarAnioAdmision(); }
                throw new Error(await mensajeDeError(res, "Error al procesar la solicitud"));
            }
            cargarDatos();
            return res.json().catch(() => null);
        }).finally(() => {
            decidiendoRef.current = false;
            setDecidiendo(false);
        });

        toast.promise(promise, {
            loading: 'Procesando...',
            success: (data) => data?.message || (aprobado ? 'Alumno admitido correctamente' : 'Postulación rechazada'),
            error: (e) => e instanceof TypeError
                ? 'No se pudo conectar con el servidor. Actualiza la lista antes de reintentar.'
                : e?.message || 'Error al procesar la solicitud',
        });

        if (!aprobado) {
            setModalRechazo({ abierto: false, id: 0, nombre: "" });
            setMotivoRechazo("");
        }
    };

    return (
        
        <RoleGuard modulo="gestion_estudiantes">

    
        <>
            <style dangerouslySetInnerHTML={{
                __html: `
            body { background-color: #FDFCFB; color: #111418; font-family: 'Lato', sans-serif; }
            .material-symbols-outlined { font-variation-settings: 'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 24; }
            .custom-scrollbar::-webkit-scrollbar { width: 6px; }
            .custom-scrollbar::-webkit-scrollbar-thumb { background: #E2E8F0; border-radius: 10px; }
        `}} />

            <div className="flex h-full overflow-hidden">
                <div className="flex-1 flex flex-col overflow-hidden bg-[#F8FAFC]">

                    {/* HEADER CON TABS
                        Sin título: la pestaña marcada ya dice dónde está uno, y
                        el menú lateral dice en qué apartado. */}
                    <div className="bg-white border-b px-4 md:px-8 shrink-0">
                        {/* PESTAÑAS: solo las permitidas para este administrador */}
                        <div className="barra-pestanas gap-x-5 md:gap-x-6">
                            {PESTANAS_ESTUDIANTES.filter((t) => tienePermiso("gestion_estudiantes", t.id)).map((tab) => (
                                <button
                                    key={tab.id}
                                    onClick={() => setVista(tab.id)}
                                    className={`py-4 border-b-2 flex items-center gap-2 text-sm font-bold transition-all ${vista === tab.id
                                            ? "border-[#093E7A] text-[#093E7A]"
                                            : "border-transparent text-gray-400 hover:text-gray-600"
                                        }`}
                                >
                                    <span className="material-symbols-outlined text-[20px]">{tab.icon}</span>
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* CUERPO */}
                    <div className="flex-1 p-4 md:p-8 overflow-y-auto">
                        {/* Barra de búsqueda + registro dedicado.
                            "notas" queda fuera: esa pestaña trae sus propios
                            filtros, y el buscador de arriba no la afecta. */}
                        {vista !== "renovaciones" && vista !== "recuperacion" && vista !== "verano" && vista !== "notas" && vista !== "faltas" && vista !== "asistencia" && (
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-6">
                                <div className="relative w-full sm:max-w-md">
                                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                                        search
                                    </span>
                                    <input
                                        type="text"
                                        placeholder="Buscar por nombre o DNI del alumno..."
                                        value={busqueda}
                                        onChange={(e) => setBusqueda(e.target.value)}
                                        className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-[#093E7A] outline-none transition-all"
                                    />
                                </div>
                                {vista === "estudiantes" && puedeEst.agregar && (
                                    <Link href="/campus/panel-control/gestion-estudiantes/registrar-estudiante" className="shrink-0">
                                        <button className="w-full sm:w-auto flex items-center justify-center gap-2 bg-[#093E7A] hover:bg-[#072d5a] text-white px-6 py-2.5 rounded-lg text-sm font-bold transition-all shadow-sm">
                                            <span className="material-symbols-outlined text-[20px]">add_circle</span>
                                            <span>Registrar Nuevo Estudiante</span>
                                        </button>
                                    </Link>
                                )}
                            </div>
                        )}
                        {vista === "renovaciones" ? (
                            <div className="space-y-4">
                                <BuscadorLista valor={buscaRenov} onCambiar={setBuscaRenov}
                                               total={renovaciones.length} visibles={renovacionesVisibles.length} />
                                {/* Filtro por estado de la solicitud + renovación manual */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex flex-wrap gap-2">
                                    {(["PENDIENTE", "APROBADA", "RECHAZADA", "TODAS"] as const).map((est) => (
                                        <button
                                            key={est}
                                            onClick={() => setFiltroRenovEstado(est)}
                                            className={`px-4 py-2 rounded-lg text-xs font-bold border transition-all ${filtroRenovEstado === est
                                                    ? "bg-[#093E7A] border-[#093E7A] text-white"
                                                    : "bg-white border-gray-200 text-gray-500 hover:border-[#093E7A]/40"
                                                }`}
                                        >
                                            {est === "TODAS" ? "Todas" : est.charAt(0) + est.slice(1).toLowerCase()}
                                        </button>
                                    ))}
                                </div>
                                {puedeRenov.agregar && (
                                    <button
                                        type="button"
                                        onClick={() => setRenovacionManual({ abierto: true, alumno: null })}
                                        className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#701C32] text-white text-xs font-bold hover:bg-[#5a1628] transition-colors shadow-sm"
                                    >
                                        <span className="material-symbols-outlined text-[18px]">autorenew</span>
                                        Renovar manualmente
                                    </button>
                                )}
                                </div>

                                <div className="bg-white rounded-xl border border-[#e5e7eb] overflow-hidden shadow-sm">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left border-collapse min-w-[980px]">
                                            <thead>
                                                <tr className="bg-[#fcfafa] border-b border-[#e5e7eb]">
                                                    <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Estudiante</th>
                                                    <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">DNI</th>
                                                    <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Progresión</th>
                                                    <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Año Destino</th>
                                                    <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Solicitado</th>
                                                    <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Estado</th>
                                                    <th className="px-6 py-4 text-xs font-black uppercase text-[#617489] text-right">Acciones</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[#f3f4f6]">
                                                {loading ? (
                                                    <tr><td colSpan={7} className="text-center py-10 text-gray-400 text-sm italic">Cargando solicitudes...</td></tr>
                                                ) : renovaciones.length === 0 ? (
                                                    <tr><td colSpan={7} className="text-center py-12 text-gray-400 text-sm">No hay solicitudes de renovación {filtroRenovEstado !== "TODAS" ? `en estado "${filtroRenovEstado.toLowerCase()}"` : ""}.</td></tr>
                                                ) : renovacionesVisibles.length === 0 ? (
                                                    <SinCoincidencias columnas={7} buscado={buscaRenov} onLimpiar={() => setBuscaRenov("")} />
                                                ) : (
                                                    renovacionesVisibles.map((sol) => (
                                                        <tr key={sol.id_solicitud_matricula} className="hover:bg-[#fcfafa] transition-colors">
                                                            <td className="px-6 py-4 text-sm font-bold text-[#111418]">{sol.alumno_nombre}</td>
                                                            <td className="px-6 py-4 text-sm text-[#4b5563]">{sol.alumno_dni || "—"}</td>
                                                            <td className="px-6 py-4 text-sm text-[#4b5563]">
                                                                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                                                    <span className="text-gray-500">{sol.grado_actual || "—"}</span>
                                                                    <span className="material-symbols-outlined text-[16px] text-[#093E7A]">arrow_forward</span>
                                                                    <span className="font-bold text-[#093E7A]">{sol.grado_destino || "—"}</span>
                                                                </span>
                                                            </td>
                                                            <td className="px-6 py-4 text-sm text-[#4b5563]">{sol.anio_destino}</td>
                                                            <td className="px-6 py-4 text-sm text-[#4b5563]">
                                                                {sol.fecha_solicitud ? new Date(sol.fecha_solicitud).toLocaleDateString() : "—"}
                                                            </td>
                                                            <td className="px-6 py-4">
                                                                <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${badgeRenovacion(sol.estado)}`}>
                                                                    {sol.estado}
                                                                </span>
                                                                {!!sol.pagos?.exoneracion && (
                                                                    <div className="mt-1"><BadgeExonerado porcentaje={sol.pagos.exoneracion} /></div>
                                                                )}
                                                                {sol.pagos?.error ? (
                                                                    <p className="mt-1 text-[11px] text-gray-500">No se pudieron revisar sus pagos</p>
                                                                ) : sol.pagos && !sol.pagos.completo ? (
                                                                    <p className={`mt-1 text-[11px] font-bold ${sol.pagos.cantidad_vencida > 0 ? "text-red-600" : "text-amber-700"}`}>
                                                                        Debe {sol.pagos.cantidad} pago{sol.pagos.cantidad !== 1 ? "s" : ""} · {solesRenov(sol.pagos.total)}
                                                                    </p>
                                                                ) : null}
                                                                {sol.situacion && (
                                                                    <p className={`mt-1 text-[11px] font-bold ${sol.situacion.codigo === "REPITE" ? "text-red-600" : "text-amber-700"}`}
                                                                       title={sol.situacion.areas || undefined}>
                                                                        {ETIQUETA_SITUACION[sol.situacion.codigo] ?? "Con áreas por recuperar"}
                                                                    </p>
                                                                )}
                                                                {sol.pagos?.aviso_pension && (
                                                                    <p className="mt-1 text-[11px] font-bold text-amber-700" title={sol.pagos.aviso_pension}>Sin última pensión generada</p>
                                                                )}
                                                            </td>
                                                            <td className="px-6 py-4 text-right">
                                                                {sol.estado === "PENDIENTE" && !puedeRenov.editar ? (
                                                                    <span className="text-xs text-gray-400 italic" title="Solo lectura: no tienes permiso para decidir">Pendiente</span>
                                                                ) : sol.estado === "PENDIENTE" ? (
                                                                    <div className="flex justify-end gap-2">
                                                                        <button
                                                                            onClick={() => { setRespuestaAdmin(""); setModalDecision({ abierto: true, solicitud: sol, aprobar: true }); }}
                                                                            className="px-3 py-1 bg-green-600 text-white rounded text-xs font-bold hover:bg-green-700 transition-colors"
                                                                        >APROBAR</button>
                                                                        <button
                                                                            onClick={() => { setRespuestaAdmin(""); setModalDecision({ abierto: true, solicitud: sol, aprobar: false }); }}
                                                                            className="px-3 py-1 bg-red-100 text-red-600 rounded text-xs font-bold hover:bg-red-200 transition-colors"
                                                                        >RECHAZAR</button>
                                                                    </div>
                                                                ) : sol.estado === "APROBADA" && puedeRenov.eliminar ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setPorDeshacer(sol)}
                                                                        title="Anular esta renovación: borra su matrícula del año siguiente y su cobro sin pagar"
                                                                        className="inline-flex items-center gap-1 px-3 py-1 rounded text-xs font-bold border border-[#701C32]/30 text-[#701C32] hover:bg-[#FFF1E3] transition-colors"
                                                                    >
                                                                        <span className="material-symbols-outlined text-[16px]">undo</span>
                                                                        DESHACER
                                                                    </button>
                                                                ) : (
                                                                    <span className="text-xs text-gray-400 italic">Resuelta</span>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </div>
                        ) : vista === "notas" ? (
                            <div className="-m-4 md:-m-8">
                                <NotasFinales />
                            </div>
                        ) : vista === "asistencia" ? (
                            <ReporteAsistencia mostrarSelectorAnio />
                        ) : vista === "faltas" ? (
                            <CatalogoFaltas />
                        ) : vista === "recuperacion" ? (
                            <Recuperacion />
                        ) : vista === "verano" ? (
                            <div className="space-y-4">
                            <BuscadorLista valor={buscaVerano} onCambiar={setBuscaVerano}
                                           total={veranoSolicitudes.length} visibles={veranoVisibles.length} />
                            <div className="bg-white rounded-xl border border-[#e5e7eb] overflow-hidden shadow-sm">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left border-collapse min-w-[1180px]">
                                        <thead>
                                            <tr className="bg-[#fcfafa] border-b border-[#e5e7eb]">
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Estudiante</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">DNI</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Origen</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Aula / Grupo</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Modalidad</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Cursos / Talleres</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Pago</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Estado</th>
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489] text-right">Acciones</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#f3f4f6]">
                                            {loading ? (
                                                <tr><td colSpan={9} className="text-center py-10 text-gray-400 text-sm italic">Cargando inscripciones...</td></tr>
                                            ) : veranoSolicitudes.length === 0 ? (
                                                <tr><td colSpan={9} className="text-center py-12 text-gray-400 text-sm">No hay inscripciones de verano registradas.</td></tr>
                                            ) : veranoVisibles.length === 0 ? (
                                                <SinCoincidencias columnas={9} buscado={buscaVerano} onLimpiar={() => setBuscaVerano("")} />
                                            ) : (
                                                veranoVisibles.map((s) => (
                                                    <tr key={s.id} className="hover:bg-[#fcfafa] transition-colors">
                                                        <td className="px-6 py-4 text-sm font-bold text-[#111418]">{s.alumno_nombre || "—"}</td>
                                                        <td className="px-6 py-4 text-sm text-[#4b5563]">{s.alumno_dni || "—"}</td>
                                                        <td className="px-6 py-4 text-sm text-[#4b5563]">
                                                            <span className={`inline-flex px-2 py-1 rounded text-[10px] font-bold uppercase ${
                                                                s.origen === 'EXTERNO' ? 'bg-purple-100 text-purple-700' :
                                                                s.origen === 'NIVELACION' ? 'bg-orange-100 text-orange-700' : 'bg-blue-100 text-blue-700'
                                                            }`}>{s.origen}</span>
                                                        </td>
                                                        <td className="px-6 py-4 text-sm font-bold text-[#4b5563]">{s.grupo_label || "—"}</td>
                                                        <td className="px-6 py-4 text-sm text-[#4b5563]">{s.modalidad}</td>
                                                        <td className="px-6 py-4 text-xs text-[#4b5563] max-w-xs">
                                                            {(s.cursos || []).length ? (s.cursos || []).join(", ") : "—"}
                                                        </td>
                                                        <td className="px-6 py-4 text-sm">
                                                            <span className={`inline-flex px-2 py-1 rounded text-[10px] font-bold uppercase ${s.estado_pago === 'PAGADO' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>
                                                                {s.estado_pago || "—"}
                                                            </span>
                                                            {s.monto != null && <span className="ml-2 text-xs text-gray-500">S/ {Number(s.monto).toFixed(2)}</span>}
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${s.estado === 'ADMITIDO' ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-[#093E7A]'}`}>{s.estado}</span>
                                                        </td>
                                                        <td className="px-6 py-4 text-right">
                                                            {s.estado !== "ADMITIDO" && !puedeVerano.editar ? (
                                                                <span className="text-xs text-gray-400 italic" title="Solo lectura: no tienes permiso para decidir">Pendiente</span>
                                                            ) : s.estado !== "ADMITIDO" ? (
                                                                <button
                                                                    onClick={() => admitirVerano(s.id)}
                                                                    className="px-3 py-1 bg-green-600 text-white rounded text-xs font-bold hover:bg-green-700 transition-colors"
                                                                    title="Confirmar pago y admitir"
                                                                >ADMITIR</button>
                                                            ) : (
                                                                <span className="text-xs text-gray-400 italic">Admitido</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            </div>
                        ) : (
                        <div className="space-y-4">
                            {vista === "postulantes" && anioAdmision !== undefined && (
                                <p className="flex items-start gap-2 bg-[#FFF1E3] border border-[#701C32]/20 text-[#701C32] rounded-xl px-4 py-3 text-xs leading-relaxed">
                                    <span className="material-symbols-outlined text-[18px] shrink-0">{anioAdmision ? "event_available" : "event_busy"}</span>
                                    {anioAdmision ? (
                                        <span>Al admitir, el alumno queda <b>inscrito en el año {anioAdmision}</b> en su grado de ingreso, con sus cobros de vacante y matrícula.</span>
                                    ) : (
                                        <span><b>No hay ningún año con las inscripciones abiertas</b>, así que no se puede admitir. Revisa las fechas de inscripción en <Link href="/campus/panel-control/gestion-academica" className="font-bold underline">Estructura Escolar</Link>.</span>
                                    )}
                                </p>
                            )}
                            {vista === "estudiantes" && (
                                <div className="flex flex-wrap items-center gap-2">
                                    {(["ESTUDIANTE", "SIN MATRICULA", "RETIRADO", "TODOS"] as const).map((est) => (
                                        <button
                                            key={est}
                                            onClick={() => setFiltroEstadoEstudiante(est)}
                                            className={`px-4 py-2 rounded-lg text-xs font-bold border transition-all flex items-center gap-1.5 ${
                                                filtroEstadoEstudiante === est
                                                    ? est === "RETIRADO"
                                                        ? "bg-red-600 border-red-600 text-white"
                                                        : est === "SIN MATRICULA"
                                                        ? "bg-[#701C32] border-[#701C32] text-white"
                                                        : "bg-[#093E7A] border-[#093E7A] text-white"
                                                    : "bg-white border-gray-200 text-gray-500 hover:border-[#093E7A]/40"
                                            }`}
                                        >
                                            <span className="material-symbols-outlined text-[16px]">
                                                {est === "ESTUDIANTE" ? "person" : est === "SIN MATRICULA" ? "pending" : est === "RETIRADO" ? "person_off" : "groups"}
                                            </span>
                                            <span>
                                                {est === "ESTUDIANTE" ? "Estudiantes" : est === "SIN MATRICULA" ? "Sin matrícula" : est === "RETIRADO" ? "Retirados" : "Todos"}
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            )}

                            <div className="bg-white rounded-xl border border-[#e5e7eb] overflow-hidden shadow-sm">
                                <div className="overflow-x-auto">
                                    <table className={`w-full text-left border-collapse ${vista === "estudiantes" ? "min-w-[1120px]" : "min-w-[980px]"}`}>
                                    <thead>
                                        <tr className="bg-[#fcfafa] border-b border-[#e5e7eb]">
                                            <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Nombre Completo</th>
                                            <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">DNI / Usuario</th>
                                            <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Grado</th>
                                            {/* Los documentos solo se piden en la admisión regular, así que la
                                                columna aparece únicamente en esa pestaña. */}
                                            {vista === "postulantes" && (
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Documentos</th>
                                            )}
                                            <th className="px-6 py-4 text-xs font-black uppercase text-[#617489]">Estado</th>
                                            {vista === "estudiantes" && (
                                                <th className="px-6 py-4 text-xs font-black uppercase text-[#617489] text-center whitespace-nowrap">Cambio de Contraseña</th>
                                            )}
                                            <th className="px-6 py-4 text-xs font-black uppercase text-[#617489] text-right">Acciones</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#f3f4f6]">
                                        {loading ? (
                                            <tr><td colSpan={vista === "postulantes" || vista === "estudiantes" ? 6 : 5} className="text-center py-10 text-gray-400 text-sm italic">Cargando registros...</td></tr>
                                        ) : alumnos.length === 0 ? (
                                            <tr><td colSpan={vista === "postulantes" || vista === "estudiantes" ? 6 : 5} className="text-center py-10 text-gray-400 text-sm italic">
                                                {vista === "estudiantes" && filtroEstadoEstudiante === "ESTUDIANTE" && !busqueda.trim()
                                                    ? "Ningún estudiante tiene pagada la matrícula del año. Los que terminaron el año están en «Sin matrícula»."
                                                    : vista === "estudiantes" && filtroEstadoEstudiante === "SIN MATRICULA" && !busqueda.trim()
                                                    ? "Nadie está sin matrícula. Los alumnos pasan aquí cuando termina el año académico."
                                                    : vista === "estudiantes" && filtroEstadoEstudiante !== "TODOS"
                                                    ? "No hay resultados en este filtro. Prueba en «Todos»."
                                                    : "No hay registros."}
                                            </td></tr>
                                        ) : (
                                            alumnos.map((alumno) => (
                                                <tr key={alumno.id_alumno} className="hover:bg-[#fcfafa] transition-colors">
                                                    <td className="px-6 py-4 text-sm font-bold text-[#111418]">{alumno.nombres} {alumno.apellidos}</td>
                                                    <td className="px-6 py-4">
                                                        <div className="text-sm text-[#4b5563]">{alumno.dni}</div>
                                                        {/* Usuario con el que el alumno entra al campus */}
                                                        <div className="text-xs font-bold text-[#093E7A] tracking-wide">
                                                            {alumno.usuario?.username ?? "Sin cuenta"}
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4 text-sm text-[#4b5563]">
                                                        {/* El de su última matrícula; sin ella, el de ingreso. */}
                                                        {nombreGrado(alumno.grado_actual ?? alumno.grado_ingreso)}
                                                        {alumno.grado_actual && alumno.anio_grado_actual && (
                                                            <div className="text-[10px] text-gray-500 whitespace-nowrap">Matrícula {alumno.anio_grado_actual}</div>
                                                        )}
                                                    </td>
                                                    {vista === "postulantes" && (
                                                        <td className="px-6 py-4">
                                                            <DocumentosAdmision alumno={alumno} />
                                                        </td>
                                                    )}
                                                    <td className="px-6 py-4">
                                                        <EstadoAlumno alumno={alumno} />
                                                    </td>
                                                    {vista === "estudiantes" && (
                                                        <td className="px-6 py-4 text-center">
                                                            {!alumno.id_usuario || !alumno.usuario ? (
                                                                // Sin cuenta no hay contraseña que exigir.
                                                                <span className="text-xs text-gray-400 italic">Sin cuenta</span>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleTogglePassword(alumno, !alumno.usuario?.debe_cambiar_password)}
                                                                    disabled={!puedeEst.editar || cambiandoPassword !== null}
                                                                    aria-busy={cambiandoPassword === alumno.id_alumno}
                                                                    title={
                                                                        !puedeEst.editar
                                                                            ? "Solo lectura: no tienes permiso para editar estudiantes."
                                                                            : alumno.usuario.debe_cambiar_password
                                                                            ? "Exigencia activa: se le pedirá cambiar la contraseña al iniciar sesión. Clic para desactivar."
                                                                            : "Contraseña ya actualizada o desactivada. Clic para exigir cambio en el próximo inicio de sesión."
                                                                    }
                                                                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full transition-all border whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 ${
                                                                        alumno.usuario.debe_cambiar_password
                                                                            ? "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                                                                            : "bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200 hover:text-gray-800"
                                                                    }`}
                                                                >
                                                                    {cambiandoPassword === alumno.id_alumno ? (
                                                                        <Loader2 size={12} className="animate-spin" />
                                                                    ) : (
                                                                        <KeyRound size={12} className={alumno.usuario.debe_cambiar_password ? "text-amber-600" : "text-gray-400"} />
                                                                    )}
                                                                    <span>{alumno.usuario.debe_cambiar_password ? "Exigir cambio (Activado)" : "Desactivado"}</span>
                                                                </button>
                                                            )}
                                                        </td>
                                                    )}
                                                    <td className="px-6 py-4 text-right">
                                                        <div className="flex justify-end gap-2">
                                                            <button
                                                                onClick={() => verDetalle(alumno.id_alumno)}
                                                                title="Ver expediente"
                                                                className="p-2 text-slate-400 hover:text-[#093E7A] hover:bg-[#093E7A]/5 rounded-lg transition-all"
                                                            >
                                                                <span className="material-symbols-outlined text-[20px]">visibility</span>
                                                            </button>
                                                            {puedeEst.editar && (
                                                                <button
                                                                    onClick={() => setAlumnoEditando(alumno)}
                                                                    title="Editar estudiante y familiares"
                                                                    className="p-2 text-slate-400 hover:text-[#093E7A] hover:bg-[#093E7A]/5 rounded-lg transition-all"
                                                                >
                                                                    <span className="material-symbols-outlined text-[20px]">edit</span>
                                                                </button>
                                                            )}
                                                            {vista === "estudiantes" && (
                                                                alumno.estado_ingreso === "RETIRADO" ? (
                                                                    puedeEst.agregar && <button
                                                                        onClick={() => abrirModalReincorporar(alumno)}
                                                                        title="Reincorporar estudiante a la institución"
                                                                        className="p-2 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-all"
                                                                    >
                                                                        <span className="material-symbols-outlined text-[20px]">how_to_reg</span>
                                                                    </button>
                                                                ) : (
                                                                    <>
                                                                    {puedeRenov.agregar && (
                                                                        <button
                                                                            onClick={() => setRenovacionManual({
                                                                                abierto: true,
                                                                                alumno: { id_alumno: alumno.id_alumno, nombres: alumno.nombres, apellidos: alumno.apellidos, dni: alumno.dni },
                                                                            })}
                                                                            title="Renovar matrícula"
                                                                            className="p-2 text-slate-400 hover:text-[#701C32] hover:bg-[#701C32]/5 rounded-lg transition-all"
                                                                        >
                                                                            <span className="material-symbols-outlined text-[20px]">autorenew</span>
                                                                        </button>
                                                                    )}
                                                                    {puedeEst.eliminar && <button
                                                                        onClick={() => setModalRetiro({ abierto: true, alumno })}
                                                                        title="Retirar estudiante"
                                                                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                                                                    >
                                                                        <span className="material-symbols-outlined text-[20px]">person_remove</span>
                                                                    </button>}
                                                                    </>
                                                                )
                                                            )}
                                                            {alumno.estado_ingreso === "POSTULANTE" && puedePost.editar && (
                                                                <>
                                                                    <button
                                                                        onClick={() => ejecutarDecision(alumno.id_alumno, true)}
                                                                        disabled={decidiendo || anioAdmision === null}
                                                                        title={anioAdmision === null ? "No hay ningún año con las inscripciones abiertas" : anioAdmision ? `Admitir e inscribir en ${anioAdmision}` : undefined}
                                                                        className="px-3 py-1 bg-green-600 text-white rounded text-xs font-bold hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                                    >ADMITIR</button>
                                                                    <button
                                                                        onClick={() => setModalRechazo({ abierto: true, id: alumno.id_alumno, nombre: `${alumno.nombres} ${alumno.apellidos}` })}
                                                                        className="px-3 py-1 bg-red-100 text-red-600 rounded text-xs font-bold hover:bg-red-200 transition-colors"
                                                                    >RECHAZAR</button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                        </div>
                        )}
                    </div>
                </div>
            </div>

            {/* --- MODAL: EDITAR ESTUDIANTE Y SUS FAMILIARES (Z-60) --- */}
            <RenovacionManual
                abierto={renovacionManual.abierto}
                alumnoInicial={renovacionManual.alumno}
                anioInicial={renovacionManual.anio}
                puedeEditar={puedeRenov.agregar}
                onCerrar={() => setRenovacionManual({ abierto: false, alumno: null })}
                onRenovado={() => { if (vista === "renovaciones") cargarRenovaciones(); else cargarDatos(); }}
            />
            <DeshacerRenovacion
                solicitud={porDeshacer}
                onCerrar={() => setPorDeshacer(null)}
                onDeshecha={cargarRenovaciones}
            />
            <ModalEditarEstudiante
                alumno={alumnoEditando}
                onClose={() => setAlumnoEditando(null)}
                onSaved={trasGuardarEstudiante}
            />

            {/* --- MODAL DECISIÓN RENOVACIÓN (Z-70) --- */}
            {modalDecision.abierto && modalDecision.solicitud && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-y-auto animate-in zoom-in duration-200 max-h-[90vh]">
                        <div className={`p-5 text-white flex items-center gap-3 ${modalDecision.aprobar ? "bg-green-600" : "bg-red-600"}`}>
                            <span className="material-symbols-outlined">{modalDecision.aprobar ? "task_alt" : "cancel"}</span>
                            <h3 className="font-black text-lg">
                                {modalDecision.aprobar ? "Aprobar Renovación" : "Rechazar Renovación"}
                            </h3>
                        </div>
                        <div className="p-6">
                            <p className="text-gray-600 text-sm mb-1">
                                Estudiante: <b className="text-gray-900">{modalDecision.solicitud.alumno_nombre}</b>
                            </p>
                            <p className="text-gray-500 text-xs mb-4">
                                {modalDecision.solicitud.grado_actual || "—"} → <b>{modalDecision.solicitud.grado_destino || "—"}</b> · Año {modalDecision.solicitud.anio_destino}
                            </p>

                            {/* Si no se puede aprobar, sobran lo que pasaría, el mensaje y el botón. */}
                            {noSeAprueba ? null : modalDecision.aprobar ? (
                                <div className="bg-green-50 border border-green-100 rounded-xl p-3 mb-4 text-xs text-green-800 leading-relaxed">
                                    Al aprobar se registrará automáticamente la matrícula del alumno para el año <b>{modalDecision.solicitud.anio_destino}</b> con la sección de su año anterior si hay cupo. {modalDecision.solicitud.pagos?.exoneracion >= 100
                                        ? <>Está <b>exonerado al 100 %</b>: no se le generará ningún cobro y quedará como ESTUDIANTE.</>
                                        : <>Se le generará el <b>cobro de matrícula</b> de ese año{modalDecision.solicitud.pagos?.exoneracion > 0 && <> con <b>{modalDecision.solicitud.pagos.exoneracion} % de descuento</b></>}; al pagarlo será ESTUDIANTE y se crearán sus pensiones.</>} Si no tiene sección, asígnala en <b>Asignar Estudiante</b>.
                                </div>
                            ) : (
                                <div className="bg-red-50 border border-red-100 rounded-xl p-3 mb-4 text-xs text-red-700 leading-relaxed">
                                    La solicitud quedará marcada como rechazada y el alumno verá tu respuesta.
                                </div>
                            )}

                            {modalDecision.aprobar && modalDecision.solicitud.pagos?.error && (
                                <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 mb-4 text-xs text-gray-700 leading-relaxed">
                                    No se pudieron revisar los pagos del alumno. Se revisarán al aprobar: si le falta alguno, no se aprobará.
                                </div>
                            )}
                            {modalDecision.aprobar && modalDecision.solicitud.pagos?.aviso_pension && (
                                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 text-xs text-amber-900 leading-relaxed">
                                    {modalDecision.solicitud.pagos.aviso_pension}
                                </div>
                            )}
                            {situacionDecision && (
                                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 text-xs text-amber-900 leading-relaxed">
                                    <p className="font-bold mb-1">{ETIQUETA_SITUACION[situacionDecision.codigo] ?? "Con áreas por recuperar"}</p>
                                    {situacionDecision.areas && <p>{situacionDecision.areas}.</p>}
                                    <p className="mt-2">
                                        {situacionDecision.codigo === "EN_NIVELACION"
                                            ? <>Todavía no puede renovar: primero tiene que terminar su recuperación, en la pestaña <b>Recuperación</b>.</>
                                            : situacionDecision.codigo === "REPITE"
                                            ? <>Solo se acepta desde <b>Renovar manualmente</b>, en el mismo grado{puedeRenov.repitentes ? "." : ", con el permiso «Renovar a quien repite»."}</>
                                            : <>Solo se acepta desde <b>Renovar manualmente</b>, con matrícula condicionada{puedeRenov.condicionada ? "." : " y con el permiso «Aprobar matrícula condicionada»."}</>}
                                    </p>
                                    {permisoSituacion && puedeRenov.agregar && !faltaPagarRenov && (
                                        <button
                                            type="button"
                                            disabled={procesando}
                                            onClick={renovarAManoSolicitud}
                                            className="mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#701C32] text-white font-bold hover:bg-[#5a1628] transition-colors disabled:opacity-50"
                                        >
                                            <span className="material-symbols-outlined text-[18px]">autorenew</span>
                                            Renovar manualmente
                                        </button>
                                    )}
                                </div>
                            )}
                            {faltaPagarRenov && (
                                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 text-xs text-amber-900">
                                    <p className="font-bold mb-2">
                                        Le falta{modalDecision.solicitud.pagos.cantidad !== 1 ? "n" : ""} {modalDecision.solicitud.pagos.cantidad} pago{modalDecision.solicitud.pagos.cantidad !== 1 ? "s" : ""} por {solesRenov(modalDecision.solicitud.pagos.total)}
                                    </p>
                                    <ul className="max-h-36 overflow-y-auto divide-y divide-amber-100 bg-white/70 rounded-lg border border-amber-100">
                                        {(modalDecision.solicitud.pagos.cargos || []).map((c: any) => (
                                            <li key={c.id_pago} className="flex justify-between gap-3 px-3 py-1.5">
                                                <span className="min-w-0 break-words">
                                                    {c.concepto}{c.vencido && <b className="text-red-600"> · vencido</b>}
                                                </span>
                                                <span className="font-bold shrink-0">{solesRenov(c.monto)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                    <p className="mt-3 leading-relaxed">
                                        Con deuda no se puede aprobar la solicitud: solo se acepta desde <b>Renovar manualmente</b>
                                        {puedeRenov.con_deuda ? "." : ", con el permiso «Renovar con deuda»."}
                                    </p>
                                    {puedeRenov.con_deuda && (!situacionDecision || permisoSituacion) && (
                                        <button
                                            type="button"
                                            disabled={procesando}
                                            onClick={renovarAManoSolicitud}
                                            className="mt-3 w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#701C32] text-white font-bold hover:bg-[#5a1628] transition-colors disabled:opacity-50"
                                        >
                                            <span className="material-symbols-outlined text-[18px]">autorenew</span>
                                            Renovar manualmente
                                        </button>
                                    )}
                                </div>
                            )}

                            {!noSeAprueba && <>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">
                                {modalDecision.aprobar ? "Mensaje para el alumno (opcional)" : "Motivo del rechazo"}
                            </label>
                            <textarea
                                value={respuestaAdmin}
                                onChange={(e) => setRespuestaAdmin(e.target.value)}
                                className="w-full p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#093E7A] outline-none transition-all text-sm min-h-[90px]"
                                placeholder={modalDecision.aprobar ? "Ej: ¡Bienvenido nuevamente! Acércate a caja para el pago de matrícula." : "Ej: Tienes pensiones pendientes del año actual..."}
                            />
                            </>}

                            <div className="flex gap-3 mt-6">
                                <button
                                    onClick={() => setModalDecision({ abierto: false, solicitud: null, aprobar: true })}
                                    className="flex-1 px-4 py-2.5 text-sm font-bold text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200"
                                >
                                    {noSeAprueba ? "Cerrar" : "Cancelar"}
                                </button>
                                {!noSeAprueba && <button
                                    disabled={procesando || (!modalDecision.aprobar && !respuestaAdmin.trim())}
                                    onClick={decidirRenovacion}
                                    className={`flex-1 px-4 py-2.5 text-sm font-bold text-white rounded-lg disabled:opacity-50 flex items-center justify-center gap-2 ${modalDecision.aprobar ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"}`}
                                >
                                    {procesando ? "Procesando..." : modalDecision.aprobar ? "Confirmar Aprobación" : "Confirmar Rechazo"}
                                </button>}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- MODAL 1: INFORMACIÓN DETALLADA (Z-60) --- */}
            {modalInfo.abierto && modalInfo.datos && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/70 backdrop-blur-md p-4 animate-in fade-in duration-300">
                    <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col animate-in zoom-in duration-300">
                        {/* Header del expediente */}
                        <div className="p-6 bg-[#701C32] text-white flex justify-between items-center">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 bg-white/10 rounded-xl flex items-center justify-center backdrop-blur-md border border-white/20">
                                    <span className="material-symbols-outlined text-2xl">account_circle</span>
                                </div>
                                <div>
                                    <h3 className="text-lg font-black tracking-tight leading-none">Expediente del Postulante</h3>
                                    <p className="text-red-100 text-[10px] mt-1 font-bold uppercase tracking-widest">Admisión Colegio Amancio</p>
                                </div>
                            </div>
                            <button onClick={() => setModalInfo({ abierto: false, datos: null })} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                                <span className="material-symbols-outlined">close</span>
                            </button>
                        </div>

                        <div className="p-8 overflow-y-auto custom-scrollbar">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                                <div className="md:col-span-2 space-y-8">
                                    <div>
                                        <h4 className="text-[#093E7A] font-black text-xs uppercase tracking-widest mb-4 flex items-center gap-2">
                                            <span className="w-2 h-2 bg-[#093E7A] rounded-full"></span>
                                            Información Personal
                                        </h4>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-6 gap-x-4 bg-slate-50 p-6 rounded-2xl border border-slate-100">
                                            <InfoItem label="Nombres" value={modalInfo.datos.alumno.nombres} />
                                            <InfoItem label="Apellidos" value={modalInfo.datos.alumno.apellidos} />
                                            <InfoItem label="DNI" value={modalInfo.datos.alumno.dni} />
                                            <div>
                                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-tighter mb-0.5">Fecha de Nacimiento</p>
                                                <div className="flex items-center">
                                                    <p className="text-sm font-bold text-slate-800 leading-tight">
                                                        {modalInfo.datos.alumno.fecha_nacimiento || "---"}
                                                    </p>
                                                    <EdadBadge fecha={modalInfo.datos.alumno.fecha_nacimiento} />
                                                </div>
                                            </div>
                                            <InfoItem label="Grado al que Postula" value={modalInfo.datos.alumno.grado} />
                                            <InfoItem label="Colegio" value={modalInfo.datos.alumno.colegio_procedencia || "No especifica"} />
                                            <InfoItem label="Dirección" value={modalInfo.datos.alumno.direccion} />
                                            <InfoItem label="Enfermedades/Alergias" value={modalInfo.datos.alumno.enfermedad || "Ninguna"} />
                                        </div>
                                    </div>
                                    <div>
                                        <h4 className="text-emerald-600 font-black text-xs uppercase tracking-widest mb-4 flex items-center gap-2">
                                            <span className="w-2 h-2 bg-emerald-600 rounded-full"></span>
                                            Contactos Familiares
                                        </h4>
                                        <div className="space-y-3">
                                            {modalInfo.datos.familiares.map((fam: any, i: number) => (
                                                <div key={i} className="flex items-center justify-between p-4 border border-slate-100 rounded-xl bg-white shadow-sm hover:border-emerald-200 transition-all">
                                                    <div className="flex items-center gap-3">
                                                        {/* Ahora usamos un color neutro o azul, ya que no hay un "apoderado" marcado en esta tabla */}
                                                        <div className="p-2 rounded-lg bg-blue-50 text-[#093E7A]">
                                                            <span className="material-symbols-outlined">family_restroom</span>
                                                        </div>
                                                        <div>
                                                            <p className="text-sm font-black text-slate-700">{fam.nombre}</p>
                                                            <p className="text-[10px] text-slate-400 font-bold uppercase">
                                                                {fam.parentesco} {fam.dni ? `• DNI: ${fam.dni}` : ''} • Tel: {fam.telefono || 'Sin número'}
                                                            </p>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                    {/* Documentos de admisión */}
                                    <div>
                                        <h4 className="text-[#701C32] font-black text-xs uppercase tracking-widest mb-4 flex items-center gap-2">
                                            <span className="w-2 h-2 bg-[#701C32] rounded-full"></span>
                                            Documentos de Admisión
                                        </h4>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            {DOCS_ADMISION_REGULAR.map((d) => {
                                                const url = modalInfo.datos.alumno[d.campo];
                                                return (
                                                    <div key={d.campo} className="flex items-center justify-between p-3 border border-slate-100 rounded-xl bg-white">
                                                        <span className="text-xs font-bold text-slate-600">{d.label}</span>
                                                        {url ? (
                                                            <a href={url} target="_blank" rel="noreferrer" className="text-xs font-black text-[#093E7A] underline flex items-center gap-1">
                                                                <span className="material-symbols-outlined text-[16px]">description</span> Ver
                                                            </a>
                                                        ) : (
                                                            <span className="text-[10px] text-slate-300 font-bold uppercase">No adjunto</span>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                                <div className="flex flex-col gap-4">
                                    <div className="bg-slate-900 rounded-2xl p-6 text-white text-center">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Estado de Solicitud</p>
                                        <span className="text-lg font-black block mb-4">{modalInfo.datos.alumno.estado_ingreso}</span>
                                    </div>
                                    {modalInfo.datos.alumno.estado_ingreso === "POSTULANTE" && puedePost.editar && (
                                        <div className="space-y-3 mt-4">
                                            <button onClick={() => ejecutarDecision(modalInfo.datos.alumno.id_alumno, true)} disabled={decidiendo || anioAdmision === null} className="disabled:opacity-50 disabled:cursor-not-allowed w-full py-4 bg-emerald-600 text-white rounded-xl font-black text-sm shadow-lg hover:bg-emerald-700 transition-all flex items-center justify-center gap-2">
                                                <span className="material-symbols-outlined text-lg">check_circle</span> ADMITIR
                                            </button>
                                            <button onClick={() => setModalRechazo({ abierto: true, id: modalInfo.datos.alumno.id_alumno, nombre: modalInfo.datos.alumno.nombres })} className="w-full py-4 bg-white border-2 border-red-50 text-red-500 rounded-xl font-black text-sm hover:bg-red-50 transition-all">
                                                RECHAZAR
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- MODAL 2: RECHAZO (Z-70 - ENCIMA DE TODO) --- */}
            {modalRechazo.abierto && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-y-auto animate-in zoom-in duration-200 max-h-[90vh]">
                        <div className="p-6">
                            <h3 className="text-xl font-black text-gray-900">Rechazar Postulación</h3>
                            <p className="text-gray-500 text-sm mt-1">
                                Indica el motivo por el cual no se admite a <b>{modalRechazo.nombre}</b>.
                            </p>

                            <textarea
                                value={motivoRechazo}
                                onChange={(e) => setMotivoRechazo(e.target.value)}
                                className="w-full mt-4 p-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-red-500 outline-none transition-all text-sm min-h-[100px]"
                                placeholder="Ej: Documentación incompleta, vacantes agotadas..."
                            />

                            <div className="flex gap-3 mt-6">
                                <button onClick={() => setModalRechazo({ abierto: false, id: 0, nombre: "" })} className="flex-1 px-4 py-2.5 text-sm font-bold text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200">
                                    Cancelar
                                </button>
                                <button
                                    disabled={!motivoRechazo.trim()}
                                    onClick={() => ejecutarDecision(modalRechazo.id, false, motivoRechazo)}
                                    className="flex-1 px-4 py-2.5 text-sm font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
                                >
                                    Confirmar Rechazo
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- MODAL 3: RETIRO DE ESTUDIANTE (Z-70) --- */}
            {modalRetiro.abierto && modalRetiro.alumno && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-y-auto animate-in zoom-in duration-200 border border-gray-100 max-h-[90vh]">
                        <div className="p-5 text-white flex items-center gap-3 bg-red-600">
                            <span className="material-symbols-outlined text-2xl">person_remove</span>
                            <h3 className="font-black text-lg">
                                Confirmar Retiro de Estudiante
                            </h3>
                        </div>
                        <div className="p-6 space-y-4">
                            <p className="text-gray-600 text-sm">
                                ¿Estás seguro de que deseas retirar al estudiante <b className="text-gray-900">{modalRetiro.alumno.nombres} {modalRetiro.alumno.apellidos}</b> (DNI: {modalRetiro.alumno.dni})?
                            </p>
                            <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-xs text-red-800 space-y-1.5 leading-relaxed">
                                <p className="font-bold flex items-center gap-1.5 text-red-900">
                                    <span className="material-symbols-outlined text-base">warning</span>
                                    Consecuencias de esta acción:
                                </p>
                                <ul className="list-disc pl-4 space-y-1 text-red-700">
                                    <li>El estado del estudiante pasará a <b>RETIRADO</b>.</li>
                                    <li>La <b>cuenta de usuario</b> del estudiante será desactivada para impedir el acceso al campus virtual.</li>
                                    <li>Se <b>eliminarán los pagos pendientes no vencidos</b> (las deudas ya vencidas se conservarán en el historial).</li>
                                </ul>
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    disabled={procesandoRetiro}
                                    onClick={() => setModalRetiro({ abierto: false, alumno: null })}
                                    className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    disabled={procesandoRetiro}
                                    onClick={ejecutarRetiro}
                                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold transition-colors shadow-sm disabled:opacity-50 flex items-center gap-1.5"
                                >
                                    {procesandoRetiro ? "Procesando..." : "Sí, retirar estudiante"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

                {/* --- MODAL 4: REINCORPORACIÓN DE ESTUDIANTE RETIRADO (Z-70) --- */}
                {modalReincorporar.abierto && modalReincorporar.alumno && (
                    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
                        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in duration-200 border border-gray-100 flex flex-col max-h-[90vh]">
                            {/* Header */}
                            <div className="p-5 text-white flex items-center gap-3 bg-[#093E7A] shrink-0">
                                <span className="material-symbols-outlined text-2xl">how_to_reg</span>
                                <div>
                                    <h3 className="font-black text-lg">
                                        Reincorporar Estudiante
                                    </h3>
                                    <p className="text-xs text-white/80">
                                        {modalReincorporar.alumno.nombres} {modalReincorporar.alumno.apellidos} (DNI: {modalReincorporar.alumno.dni})
                                    </p>
                                </div>
                            </div>

                            {/* Body */}
                            <div className="p-6 space-y-4 overflow-y-auto min-h-0">
                                {/* Alert Box */}
                                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5 text-xs text-blue-900 space-y-1.5 leading-relaxed">
                                    <p className="font-bold flex items-center gap-1.5 text-blue-950">
                                        <span className="material-symbols-outlined text-base">info</span>
                                        Acciones de la Reincorporación:
                                    </p>
                                    <ul className="list-disc pl-4 space-y-1 text-blue-800">
                                        <li>El estado cambiará a <b>ESTUDIANTE</b> activo.</li>
                                        <li>Se <b>reactivará su cuenta de usuario</b> para el campus virtual.</li>
                                        <li>Se creará su matrícula en el año activo y quedará inscrito en todos los cursos del grado.</li>
                                    </ul>
                                </div>

                                {/* Selector de Grado */}
                                <div>
                                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1.5">
                                        Grado de Reincorporación <span className="text-red-500">*</span>
                                    </label>
                                    <select
                                        value={idGradoReincorporar}
                                        onChange={(e) => {
                                            const gId = e.target.value ? Number(e.target.value) : "";
                                            setIdGradoReincorporar(gId);
                                            setIdSeccionReincorporar("");
                                            if (gId) {
                                                cargarSecciones(Number(gId));
                                            } else {
                                                setListaSecciones([]);
                                            }
                                        }}
                                        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#093E7A] transition-all font-medium"
                                    >
                                        <option value="">-- Seleccionar Grado --</option>
                                        {listaGrados.map((g) => (
                                            <option key={g.id_grado} value={g.id_grado}>
                                                {g.nombre} {g.nivel?.nombre ? `(${g.nivel.nombre})` : ""}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {/* Selector de Sección (Opcional) */}
                                <div>
                                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1.5">
                                        Sección (Opcional)
                                    </label>
                                    <select
                                        value={idSeccionReincorporar}
                                        onChange={(e) => setIdSeccionReincorporar(e.target.value ? Number(e.target.value) : "")}
                                        disabled={!idGradoReincorporar || listaSecciones.length === 0}
                                        className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#093E7A] transition-all font-medium disabled:opacity-50"
                                    >
                                        <option value="">-- Asignar Sección luego --</option>
                                        {listaSecciones.map((s) => (
                                            <option key={s.id_seccion} value={s.id_seccion}>
                                                Sección {s.nombre}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {/* Generación de Pagos Checkbox */}
                                <div className="pt-2">
                                    <label className="flex items-center gap-2.5 cursor-pointer text-xs text-gray-700 font-bold select-none">
                                        <input
                                            type="checkbox"
                                            checked={generarPagosReincorporar}
                                            onChange={(e) => setGenerarPagosReincorporar(e.target.checked)}
                                            className="w-4 h-4 rounded border-gray-300 text-[#093E7A] focus:ring-[#093E7A]"
                                        />
                                        <span>Generar pensiones del año escolar activo</span>
                                    </label>
                                </div>

                                {/* Footer Buttons */}
                                <div className="flex justify-end gap-3 pt-3 border-t border-gray-100">
                                    <button
                                        type="button"
                                        disabled={procesandoReincorporar}
                                        onClick={() => setModalReincorporar({ abierto: false, alumno: null })}
                                        className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="button"
                                        disabled={procesandoReincorporar || !idGradoReincorporar}
                                        onClick={ejecutarReincorporacion}
                                        className="px-5 py-2.5 bg-[#093E7A] hover:bg-[#072d5a] text-white rounded-xl text-xs font-bold transition-all shadow-sm disabled:opacity-50 flex items-center gap-1.5"
                                    >
                                        {procesandoReincorporar ? "Procesando..." : "Confirmar Reincorporación"}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </>
        </RoleGuard>
    );
}