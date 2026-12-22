"use client";
import { useState, useEffect, useRef } from "react";
import { ConfirmModal } from "@/src/components/utils/ConfirmModal";
import { toast } from "sonner";
import { Pago, Solicitud } from "@/src/interfaces/finance";
import { Grado } from "@/src/interfaces/academic";
import { Tramite } from "@/src/interfaces/tramite";
import { apiFetch, mensajeDeError } from "@/src/lib/api";
import { RoleGuard } from '@/src/components/auth/RoleGuard';
import { usePermisos } from "@/src/hooks/usePermisos";
import { CampoNumero, leerNumero, aNumero } from "@/src/components/utils/numero";
import { ConciliacionBCP } from "@/src/components/Finanzas/ConciliacionBCP";
import { NuevoCobro } from "@/src/components/Finanzas/NuevoCobro";
const API_URL = process.env.NEXT_PUBLIC_API_URL;

// --- NUEVA INTERFAZ PARA TIPOS DE PAGO ---
interface TipoPago {
  id_tipo_pago: number;
  categoria: string;
  nombre: string;
  costo: number;
  fecha_inicio: string;
  fecha_vencimiento: string;
  mora: number;
  accion_vencimiento: string;
  activo: boolean;
  periodo_academico: string; // REGULAR / VERANO / AMBOS
}

// Las fechas sin hora ("2026-12-15") se leen en hora local. Con `new Date`
// a secas se toman como medianoche de Greenwich, y en Lima (UTC-5) la tabla
// enseñaba el vencimiento un día antes del que se había guardado.
const fechaSinHora = (valor?: string | null): Date | null => {
  if (!valor) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
};

const MESES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

// Pestañas del apartado. `permiso` es su clave en el catálogo de permisos
// (src/config/permisos.ts); el id lleva guion por compatibilidad con el estado.
const PESTANAS_FINANZAS = [
  { id: 'config', permiso: 'config', label: 'Tarifario/Trámites', icon: 'settings' },
  { id: 'solicitudes', permiso: 'solicitudes', label: 'Atención de Solicitudes', icon: 'mark_as_unread' },
  { id: 'tipos-pagos', permiso: 'tipos_pagos', label: 'Tipos de Pagos', icon: 'receipt_long' },
  { id: 'recaudacion', permiso: 'recaudacion', label: 'Caja y Recaudación', icon: 'account_balance_wallet' },
  { id: 'conciliacion', permiso: 'conciliacion', label: 'Conciliación BCP', icon: 'account_balance' },
] as const;

export default function GestionFinancieraPage() {
  // --- ESTADOS ---
  // Se agregó "tipos-pagos" a los tipos de tabActiva
  const { tienePermiso, acciones, loading: loadingPermisos } = usePermisos();

  // Qué puede hacer en cada pestaña. El servidor lo comprueba igual; esto
  // solo evita ofrecer botones que luego se rechazarían.
  const puedeConfig = acciones("tramites_finanzas", "config");
  const puedeSolic = acciones("tramites_finanzas", "solicitudes");
  const puedeTipos = acciones("tramites_finanzas", "tipos_pagos");
  const puedeCaja = acciones("tramites_finanzas", "recaudacion");
  const [tabActiva, setTabActiva] = useState<"config" | "solicitudes" | "tipos-pagos" | "recaudacion" | "conciliacion">("config");

  // Si la pestaña abierta está cerrada para este administrador, se abre la
  // primera que sí tenga permitida.
  useEffect(() => {
    if (loadingPermisos) return;
    const actual = PESTANAS_FINANZAS.find(t => t.id === tabActiva);
    if (actual && tienePermiso("tramites_finanzas", actual.permiso)) return;
    const primera = PESTANAS_FINANZAS.find(t => tienePermiso("tramites_finanzas", t.permiso));
    if (primera) setTabActiva(primera.id as any);
  }, [loadingPermisos, tabActiva, tienePermiso]);
  const [isLoading, setIsLoading] = useState(false);
  const [busqueda, setBusqueda] = useState("");

  // Datos
  const [tramites, setTramites] = useState<Tramite[]>([]);
  const [grados, setGrados] = useState<Grado[]>([]);
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  
  // Nuevo estado para los Tipos de Pago
  const [tiposPago, setTiposPago] = useState<TipoPago[]>([]);

  // Modales Trámites y Solicitudes
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [isDictamenModalOpen, setIsDictamenModalOpen] = useState(false);
  const [selectedSolicitud, setSelectedSolicitud] = useState<Solicitud | null>(null);

  // Nuevos estados para el Modal de Tipos de Pago
  const [isModalTipoPagoOpen, setIsModalTipoPagoOpen] = useState(false);
  const [isEditingTipoPago, setIsEditingTipoPago] = useState(false);
  const [currentIdTipoPago, setCurrentIdTipoPago] = useState<number | null>(null);

  // Estados para el Modal de Confirmación
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  // Formulario «Nuevo cobro» (deuda nueva o pago recibido en caja)
  const [isNuevoCobroOpen, setIsNuevoCobroOpen] = useState(false);
  const [pagoAConfirmar, setPagoAConfirmar] = useState<number | null>(null);

  // Estados para editar/eliminar pago
  const [isEditPagoOpen, setIsEditPagoOpen] = useState(false);
  const [currentPagoId, setCurrentPagoId] = useState<number | null>(null);
  const [guardandoEditPago, setGuardandoEditPago] = useState(false);
  const guardandoEditPagoRef = useRef(false);
  // Cómo estaba el pago al abrirlo: para avisar de que ponerlo en PAGADO es cobrarlo.
  const [editPagoCobrado, setEditPagoCobrado] = useState(false);
  // monto y mora admiten la cadena vacía: así se puede borrar el importe entero
  // para reescribirlo, en vez de pelearse con un 0 que vuelve solo.
  const [editPagoData, setEditPagoData] = useState({ concepto: "", monto: 0 as CampoNumero, mora: 0 as CampoNumero, fecha_vencimiento: "", estado: "PENDIENTE" });
  
  const abrirModalDictamen = (solicitud: Solicitud) => {
    setRespuestaAdmin("");
    setSelectedSolicitud(solicitud);
    setIsDictamenModalOpen(true);
  };
  const prepararConfirmacionManual = (idPago: number) => {
    setPagoAConfirmar(idPago);
    setIsConfirmOpen(true);
  };

  //Estados para los filtros
  const [filtroTipoPago, setFiltroTipoPago] = useState("TODOS");
  // Estado del pago: TODOS / PENDIENTE / VENCIDO / PAGADO
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  // Mes del periodo: "TODOS" o "1".."12"
  const [filtroMes, setFiltroMes] = useState("TODOS");
  const [anioFiltro, setAnioFiltro] = useState<CampoNumero>(new Date().getFullYear());

  /**
   * Resultado de cobrar una cuota, con lo que dice el servidor. Antes salía
   * siempre «procesos ejecutados», aunque la matrícula no hubiera podido crear
   * sus pensiones. Si las creó, son de otro año: se ofrece ir a verlas.
   */
  const avisarCobro = (titulo: string, datos: { texto?: string | null; aviso?: boolean; anio?: string | null }) => {
    const anioCargos = Number(String(datos.anio ?? "").slice(0, 4));
    const verAnio = anioCargos && anioCargos !== anioFiltro
      ? { action: { label: `Ver ${anioCargos}`, onClick: () => { setAnioFiltro(anioCargos); setFiltroMes("TODOS"); setFiltroEstado("TODOS"); setFiltroTipoPago("TODOS"); } } }
      : {};
    const description = (datos.texto ?? "").replace(/^Pago confirmado\.\s*/, "") || undefined;
    if (datos.aviso) toast.warning(titulo, { description, duration: 20000 });
    else toast.success(titulo, { description, ...verAnio, ...("action" in verAnio ? { duration: 10000 } : {}) });
  };

  // 2. Esta función es la que realmente llama a la API (se pasa al onConfirm del modal)
  const ejecutarConfirmacionManual = async () => {
    if (!pagoAConfirmar) return;

    try {
      const res = await apiFetch(`/finance/pagos/${pagoAConfirmar}/confirmar-manual`, {
        method: "PATCH",
      });

      if (res.ok) {
        const datos = await res.json().catch(() => null);
        avisarCobro("Pago confirmado", { texto: datos?.message, aviso: datos?.aviso, anio: datos?.anio_cargos });
        fetchPagos(); // Recargar la tabla
      } else {
        // El servidor dice por qué (ya cobrado, anulado, base caída…).
        toast.error("No se pudo confirmar el pago", {
          description: await mensajeDeError(res, `El servidor respondió ${res.status}`),
        });
      }
    } catch (error) {
      toast.error("Error de conexión con el servidor");
    } finally {
      setPagoAConfirmar(null);
      setIsConfirmOpen(false); // Cierra el modal después de ejecutar
    }
  };

  // Formulario Trámite
  const [formData, setFormData] = useState({
    nombre: "",
    // costo y dias_vencimiento admiten la cadena vacía mientras se escriben
    costo: 0 as CampoNumero,
    requisitos: "",
    alcance: "TODOS" as "TODOS" | "GRADOS",
    grados_seleccionados: [] as number[],
    periodo_academico: "REGULAR" as "REGULAR" | "VERANO" | "AMBOS",
    dias_vencimiento: 15 as CampoNumero,
    // Los trámites nuevos no exigen nada mientras no se marque la casilla.
    requiere_pagos_al_dia: false
  });
  const [respuestaAdmin, setRespuestaAdmin] = useState("");

  // Formulario Tipo Pago
  const [formDataTipoPago, setFormDataTipoPago] = useState({
    // costo y mora admiten la cadena vacía mientras se escriben
    categoria: "OTRO", nombre: "", costo: 0 as CampoNumero, fecha_inicio: "", fecha_vencimiento: "", mora: 0 as CampoNumero, accion_vencimiento: "APLICAR_MORA", activo: true, periodo_academico: "REGULAR"
  });

  // --- NUEVOS ESTADOS PARA FECHAS MM-DD ---
  const [mesInicio, setMesInicio] = useState("01");
  const [diaInicio, setDiaInicio] = useState("01");
  const [mesFin, setMesFin] = useState("12");
  const [diaFin, setDiaFin] = useState("31");

  const meses = [
    { num: "01", nom: "Enero" }, { num: "02", nom: "Febrero" }, { num: "03", nom: "Marzo" },
    { num: "04", nom: "Abril" }, { num: "05", nom: "Mayo" }, { num: "06", nom: "Junio" },
    { num: "07", nom: "Julio" }, { num: "08", nom: "Agosto" }, { num: "09", nom: "Septiembre" },
    { num: "10", nom: "Octubre" }, { num: "11", nom: "Noviembre" }, { num: "12", nom: "Diciembre" }
  ];
  const dias = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));
  const nombreMes = (mm: string) => meses.find(m => m.num === mm)?.nom || mm;

  // --- CARGA DE DATOS ---
  useEffect(() => {
    if (tabActiva === "config") { fetchTramites(); fetchGrados(); }
    if (tabActiva === "solicitudes") fetchSolicitudes();
    // Los pagos los carga el efecto con espera de más abajo, que también se
    // dispara al abrir la pestaña. Antes se pedían aquí además, así que al
    // entrar salían dos peticiones de la lista completa del año.
    if (tabActiva === "recaudacion") fetchTiposPago(); // Cargamos tiposPago para el filtro
    if (tabActiva === "tipos-pagos") fetchTiposPago();
  }, [tabActiva]);

  const fetchTramites = async () => {
    try {
      setIsLoading(true);
      const res = await apiFetch(`/finance/tramites-tipos/`);
      if (res.ok) setTramites(await res.json());
    } catch (e) { toast.error("Error cargando trámites"); } finally { setIsLoading(false); }
  };

  const fetchGrados = async () => {
    const res = await apiFetch(`/academic/grados/`);
    if (res.ok) setGrados(await res.json());
  };

  const fetchSolicitudes = async () => {
    const res = await apiFetch(`/finance/solicitudes/pendientes-revision`);
    if (res.ok) setSolicitudes(await res.json());
  };

  // Nueva función para cargar tipos de pago
  const fetchTiposPago = async () => {
    try {
      const res = await apiFetch(`/finance/tipos-pago`);
      if (res.ok) {
        setTiposPago(await res.json());
      } else {
        let detalle = `El servidor respondió ${res.status}`;
        try {
          const err = await res.json();
          if (typeof err?.detail === "string") detalle = err.detail;
        } catch { /* respuesta sin cuerpo JSON */ }
        setTiposPago([]);
        toast.error("No se pudieron cargar los tipos de pago", { description: detalle });
      }
    } catch { toast.error("Error cargando los tipos de pago"); }
  };

  // Petición de pagos en curso. Cada búsqueda cancela la anterior y, por si
  // la respuesta ya venía de camino, solo se pinta la de la última petición.
  // Sin esto, la lista completa del año (que tarda varios segundos) llegaba
  // DESPUÉS de la búsqueda por DNI y la tabla volvía sola a la lista general.
  const peticionPagos = useRef<AbortController | null>(null);

  const fetchPagos = async () => {
    peticionPagos.current?.abort();
    const peticion = new AbortController();
    peticionPagos.current = peticion;
    const vigente = () => peticionPagos.current === peticion;
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (busqueda) params.append("busqueda", busqueda);
      if (filtroTipoPago !== "TODOS") params.append("tipo", filtroTipoPago);
      if (filtroEstado !== "TODOS") params.append("estado", filtroEstado);
      if (filtroMes !== "TODOS") params.append("mes", filtroMes);
      // Mientras el campo del año está en blanco no se filtra por año, igual que
      // el resto de filtros. Antes se mandaba "NaN" y el servidor devolvía 422.
      if (anioFiltro !== "") params.append("anio", anioFiltro.toString());
      // criterio_fecha ya no se envía: el backend elige la fecha adecuada
      // según el estado (pagados por fecha de pago, deudas por vencimiento).

      const res = await apiFetch(`/finance/pagos/?${params.toString()}`, { signal: peticion.signal });
      if (!vigente()) return;
      if (res.ok) {
        const datos = await res.json();
        if (!vigente()) return;
        setPagos(Array.isArray(datos) ? datos : []);
      } else {
        // Antes un 4xx/5xx se ignoraba en silencio y la tabla quedaba vacía
        // sin explicación. Ahora se muestra el detalle que manda el servidor.
        let detalle = `El servidor respondió ${res.status}`;
        try {
          const err = await res.json();
          if (typeof err?.detail === "string") detalle = err.detail;
        } catch { /* respuesta sin cuerpo JSON */ }
        if (!vigente()) return;
        setPagos([]);
        toast.error("No se pudieron cargar los pagos", { description: detalle });
      }
    } catch (e) {
      // Cancelada a propósito por una búsqueda más nueva: no es un error.
      if (!vigente() || (e instanceof DOMException && e.name === "AbortError")) return;
      toast.error("Error al filtrar pagos", {
        description: "No se pudo contactar con el servidor.",
      });
    } finally {
      if (vigente()) {
        setIsLoading(false);
        peticionPagos.current = null;
      }
    }
  };

  useEffect(() => {
    if (tabActiva === "recaudacion") {
      const timer = setTimeout(() => {
        fetchPagos();
      }, 400); // Debounce para no saturar el servidor al escribir
      return () => clearTimeout(timer);
    }
  }, [busqueda, filtroTipoPago, filtroEstado, filtroMes, anioFiltro, tabActiva]);

  // --- HANDLERS MODAL TRÁMITE ---
  const openNew = () => {
    setFormData({
      nombre: "", costo: 0, requisitos: "", alcance: "TODOS", grados_seleccionados: [],
      periodo_academico: "REGULAR", dias_vencimiento: 15,
      requiere_pagos_al_dia: false
    });
    setIsEditing(false);
    setIsModalOpen(true);
  };

  const openEdit = (t: Tramite) => {
    setFormData({
      nombre: t.nombre,
      costo: t.costo,
      requisitos: t.requisitos || "",
      alcance: t.alcance,
      grados_seleccionados: t.grados_permitidos ? t.grados_permitidos.split(",").map(Number) : [],
      periodo_academico: t.periodo_academico,
      dias_vencimiento: t.dias_vencimiento ?? 15,
      // Un trámite guardado antes de existir esta casilla no la trae: sin el
      // ?? false llegaría undefined y React lo trataría como no controlado.
      requiere_pagos_al_dia: t.requiere_pagos_al_dia ?? false
    });
    setCurrentId(t.id_tipo_tramite);
    setIsEditing(true);
    setIsModalOpen(true);
  };

  const toggleGrado = (id: number) => {
    setFormData(prev => ({
      ...prev,
      grados_seleccionados: prev.grados_seleccionados.includes(id)
        ? prev.grados_seleccionados.filter(g => g !== id)
        : [...prev.grados_seleccionados, id]
    }));
  };

  const handleSubmitTramite = async (e: React.FormEvent) => {
    e.preventDefault();
    // Los importes y plazos pueden estar en blanco mientras se escriben, pero no
    // al enviar: un trámite sin días de plazo se vencería el mismo día.
    const dias = aNumero(formData.dias_vencimiento);
    if (dias < 1 || dias > 365) {
      toast.error("Los días para pagar deben estar entre 1 y 365");
      return;
    }
    const payload = {
      ...formData,
      costo: aNumero(formData.costo),
      dias_vencimiento: dias,
      grados_permitidos: formData.alcance === "GRADOS" ? formData.grados_seleccionados.join(",") : null,
      activo: true
    };

    const url = isEditing ? `/finance/tramites-tipos/${currentId}` : `/finance/tramites-tipos/`;
    const res = await apiFetch(url, {
      method: isEditing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok) {
      toast.success(isEditing ? "Actualizado" : "Creado");
      setIsModalOpen(false);
      fetchTramites();
    } else {
      const mensajeError = data.detail || "Error al procesar la solicitud";
      toast.error(mensajeError, {
        duration: 5000, 
        style: { background: '#FEF2F2', color: '#B91C1C', border: '1px solid #F87171' }
      });
    }
  };

  const handleDictamen = async (nuevoEstado: "APROBADO" | "RECHAZADO") => {
    if (!selectedSolicitud) return;
    try {
      const res = await apiFetch(`/finance/solicitudes/${selectedSolicitud.id_solicitud_tramite}/dictamen`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: nuevoEstado, respuesta_administrativa: respuestaAdmin })
      });
      if (res.ok) {
        toast.success(`Solicitud ${nuevoEstado}`);
        setIsDictamenModalOpen(false);
        setSelectedSolicitud(null);
        setRespuestaAdmin("");
        fetchSolicitudes();
      }
    } catch (e) { toast.error("Error al procesar"); }
  };

  // --- HANDLERS MODAL TIPOS DE PAGO ---
  const openNewTipoPago = () => { 
    setFormDataTipoPago({ categoria: "OTRO", nombre: "", costo: 0, fecha_inicio: "", fecha_vencimiento: "", mora: 0, accion_vencimiento: "APLICAR_MORA", activo: true, periodo_academico: "REGULAR" });
    setMesInicio("01"); setDiaInicio("01"); setMesFin("12"); setDiaFin("31");
    setIsEditingTipoPago(false); 
    setIsModalTipoPagoOpen(true); 
  };
  const openEditTipoPago = (p: TipoPago) => { 
    setFormDataTipoPago({ ...p }); 
    const [mI, dI] = p.fecha_inicio.split("-");
    const [mF, dF] = p.fecha_vencimiento.split("-");
    setMesInicio(mI || "01"); setDiaInicio(dI || "01");
    setMesFin(mF || "12"); setDiaFin(dF || "31");
    setCurrentIdTipoPago(p.id_tipo_pago); 
    setIsEditingTipoPago(true); 
    setIsModalTipoPagoOpen(true); 
  };
  const handleEliminarTipoPago = async (id: number) => {
    if (!confirm("¿Estás seguro de eliminar este tipo de pago?")) return;
    try { 
      const res = await apiFetch(`/finance/tipos-pago/${id}`, { method: "DELETE" });
      if (!res.ok) { toast.error(await mensajeDeError(res, "Error al eliminar")); return; }
      toast.success("Eliminado correctamente"); 
      fetchTiposPago(); 
    } catch (e) { toast.error("Error al eliminar"); }
  };
  const handleSubmitTipoPago = async (e: React.FormEvent) => {
    e.preventDefault();
    // Reemplazamos las fechas por la concatenación de los nuevos selectores MM-DD
    const fInicio = `${mesInicio}-${diaInicio}`;
    const fFin = `${mesFin}-${diaFin}`;
    // Un costo o una mora en blanco valen cero, no NaN: sin esto el JSON salía
    // con null y el servidor rechazaba el guardado.
    const payload = {
      ...formDataTipoPago,
      costo: aNumero(formDataTipoPago.costo),
      mora: aNumero(formDataTipoPago.mora),
      fecha_inicio: fInicio,
      fecha_vencimiento: fFin,
    };
    
    const url = isEditingTipoPago ? `/finance/tipos-pago/${currentIdTipoPago}` : `/finance/tipos-pago`;
    try {
      const res = await apiFetch(url, { 
        method: isEditingTipoPago ? "PUT" : "POST", 
        headers: { "Content-Type": "application/json" }, 
        body: JSON.stringify(payload) 
      });
      if (res.ok) { 
        toast.success(isEditingTipoPago ? "Actualizado correctamente" : "Creado correctamente"); 
        setIsModalTipoPagoOpen(false); 
        fetchTiposPago(); 
      } else { 
        const errorData = await res.json(); toast.error(errorData.detail || "Error al guardar"); 
      }
    } catch (e) { toast.error("Error de conexión"); }
  };

  const openEditPago = (p: any) => {
    setEditPagoData({
      concepto: p.concepto,
      monto: Number(p.monto),
      mora: Number(p.mora),
      fecha_vencimiento: p.fecha_vencimiento ? p.fecha_vencimiento.split("T")[0] : "",
      estado: p.estado
    });
    setCurrentPagoId(p.id_pago);
    setEditPagoCobrado(p.estado === "PAGADO" && Boolean(p.fecha_pago));
    setIsEditPagoOpen(true);
  };

  const handleEditPago = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardandoEditPagoRef.current) return; // doble clic
    guardandoEditPagoRef.current = true;
    setGuardandoEditPago(true);
    try {
      const res = await apiFetch(`/finance/pagos/${currentPagoId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editPagoData,
          monto: aNumero(editPagoData.monto),
          mora: aNumero(editPagoData.mora),
          monto_total: aNumero(editPagoData.monto) + aNumero(editPagoData.mora),
        })
      });
      if (res.ok) {
        const datos = await res.json().catch(() => null);
        avisarCobro(datos?.mensaje ? "Pago actualizado y cobrado" : "Pago actualizado",
          { texto: datos?.mensaje, aviso: datos?.aviso, anio: datos?.anio_cargos });
        setIsEditPagoOpen(false);
        fetchPagos();
      } else {
        toast.error("No se pudo actualizar el pago", {
          description: await mensajeDeError(res, `El servidor respondió ${res.status}`),
        });
      }
    } catch {
      toast.error("No se pudo conectar con el servidor. No se guardó nada.");
    } finally {
      guardandoEditPagoRef.current = false;
      setGuardandoEditPago(false);
    }
  };

  const handleDeletePago = async (id: number) => {
    if (!confirm("¿Estás seguro de eliminar este pago? Esta acción no se puede deshacer.")) return;
    try {
      const res = await apiFetch(`/finance/pagos/${id}`, { method: "DELETE" });
      if (res.ok) { toast.success("Pago eliminado"); fetchPagos(); }
      else toast.error("Error al eliminar el pago");
    } catch { toast.error("Error de conexión"); }
  };

  // Extracción dinámica de categorías para el filtro de Recaudación
  const categoriasUnicas = Array.from(new Set(tiposPago.map(tp => tp.categoria)));

  return (
    
    <RoleGuard modulo="tramites_finanzas">
    
    <div className="flex h-full overflow-hidden bg-[#F8FAFC]">
      {/* min-w-0: sin esto la columna se estira hasta el ancho de su contenido
          (regla min-width:auto de flexbox) y en móvil la barra de pestañas
          quedaba cortada por el overflow-hidden del padre en vez de poder
          desplazarse. */}
      <div className="flex-1 flex flex-col min-w-0">

        {/* HEADER CON TABS
            Sin título: la pestaña marcada ya dice dónde está uno, y el menú
            lateral dice en qué apartado. */}
        <div className="bg-white border-b px-4 md:px-8 shrink-0">
          <div className="barra-pestanas gap-x-5 md:gap-x-6">
            {PESTANAS_FINANZAS.filter(t => tienePermiso("tramites_finanzas", t.permiso)).map(t => (
              <button
                key={t.id}
                onClick={() => setTabActiva(t.id as any)}
                className={`py-4 border-b-2 flex items-center gap-2 text-sm font-bold transition-all ${tabActiva === t.id ? 'border-[#093E7A] text-[#093E7A]' : 'border-transparent text-gray-400 hover:text-gray-600'
                  }`}
              >
                <span className="material-symbols-outlined text-lg">{t.icon}</span>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 p-4 md:p-8 overflow-y-auto">
          {/* La conciliación con el BCP vive en su propio componente: es un
              circuito completo (subir cobros, mora, generar el archivo) y
              metido aquí dentro haría esta pantalla inmanejable. */}
          {tabActiva === "conciliacion" && <ConciliacionBCP />}

          {tabActiva === "config" && (
            <div className="space-y-6">
              <div className="flex justify-between items-center">
                <input
                  type="text" placeholder="Buscar trámite..."
                  className="w-96 px-4 py-2 rounded-lg border outline-none focus:ring-2 focus:ring-[#093E7A]/20"
                  onChange={e => setBusqueda(e.target.value)}
                />
                {puedeConfig.agregar && (
                  <button onClick={openNew}
                    className="bg-[#093E7A] text-white px-6 py-2 rounded-lg font-bold flex items-center gap-2">
                    <span className="material-symbols-outlined">add</span> Nuevo Trámite
                  </button>
                )}
              </div>

              <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead className="bg-gray-50 border-b">
                    <tr>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Nombre del Trámite</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Periodo</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Alcance</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase text-center">Costo</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {isLoading ? (
                      <tr><td colSpan={5} className="p-10 text-center text-gray-400 italic">Cargando trámites...</td></tr>
                    ) : tramites.filter(t => t.nombre.toLowerCase().includes(busqueda.toLowerCase())).sort((a, b) => a.periodo_academico.localeCompare(b.periodo_academico)).length === 0 ? (
                      <tr><td colSpan={5} className="p-10 text-center text-gray-400 italic">No hay trámites registrados</td></tr>
                    ) : tramites.filter(t => t.nombre.toLowerCase().includes(busqueda.toLowerCase())).sort((a, b) => a.periodo_academico.localeCompare(b.periodo_academico)).map(t => (
                      <tr key={t.id_tipo_tramite} className="hover:bg-gray-50 transition-colors">
                        <td className="p-4">
                          <p className="font-bold text-gray-800">{t.nombre}</p>
                          {t.requisitos && <p className="text-xs text-gray-400 mt-0.5 truncate max-w-xs">{t.requisitos}</p>}
                        </td>
                        <td className="p-4">
                          <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${
                            t.periodo_academico === 'VERANO' ? 'bg-orange-100 text-orange-600' :
                            t.periodo_academico === 'REGULAR' ? 'bg-blue-100 text-blue-600' :
                            'bg-gray-100 text-gray-600'
                          }`}>
                            {t.periodo_academico}
                          </span>
                        </td>
                        <td className="p-4 text-sm text-gray-600">
                          {t.alcance === 'TODOS' ? 'Todos los grados' : 'Grados específicos'}
                        </td>
                        <td className="p-4 text-center">
                          {t.costo === 0
                            ? <span className="text-[10px] bg-green-100 text-green-700 px-2 py-1 rounded font-bold uppercase">Gratuito</span>
                            : <span className="font-black text-[#093E7A]">S/ {Number(t.costo).toFixed(2)}</span>
                          }
                        </td>
                        <td className="p-4 text-right">
                          {puedeConfig.editar && (
                            <button onClick={() => openEdit(t)} className="text-gray-400 hover:text-blue-600 p-1 rounded transition-colors">
                              <span className="material-symbols-outlined text-sm">edit</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* --- TAB: ATENCIÓN DE SOLICITUDES ---
              El recuadro lleva overflow-x-auto y no overflow-hidden: la tabla
              tiene cinco columnas y en móvil quedaba recortada sin poder
              desplazarla, al revés que las otras tablas del apartado. */}
          {tabActiva === "solicitudes" && (
            <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[720px]">
                <thead className="bg-gray-50 border-b">
                  <tr>
                    <th className="p-4 text-xs font-bold text-gray-500 uppercase">Fecha</th>
                    <th className="p-4 text-xs font-bold text-gray-500 uppercase">Alumno / DNI</th>
                    <th className="p-4 text-xs font-bold text-gray-500 uppercase">Trámite</th>
                    <th className="p-4 text-xs font-bold text-gray-500 uppercase">Motivo</th>
                    <th className="p-4 text-xs font-bold text-gray-500 uppercase text-center">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {solicitudes.length === 0 ? (
                    <tr><td colSpan={5} className="p-10 text-center text-gray-400 italic">No hay solicitudes pendientes de revisión</td></tr>
                  ) : solicitudes.map((s: any) => (
                    <tr key={s.id_solicitud_tramite} className="hover:bg-gray-50 transition-colors">
                      <td className="p-4 text-sm">{new Date(s.fecha_solicitud).toLocaleDateString()}</td>
                      <td className="p-4">
                        <p className="text-sm font-bold text-gray-800">
                          {s.alumno ? `${s.alumno.nombres} ${s.alumno.apellidos || ''}`.trim() : '---'}
                        </p>
                        <p className="text-xs text-gray-400">DNI: {s.alumno?.dni || '---'}</p>
                      </td>
                      <td className="p-4">
                        <span className="px-2 py-1 bg-blue-50 text-[#093E7A] rounded text-xs font-bold">{s.tipo?.nombre}</span>
                      </td>

                      <td className="p-4">
                        {s.archivo_adjunto ? (
                          <a
                            href={`${API_URL}${s.archivo_adjunto}`}
                            target="_blank"
                            className="text-[#093E7A] hover:underline flex items-center gap-1 text-xs font-bold"
                          >
                            <span className="material-symbols-outlined text-sm">visibility</span>
                            Ver Adjunto
                          </a>
                        ) : (
                          <span className="text-gray-300 text-xs">Sin archivo</span>
                        )}
                      </td>
                      <td className="p-4 text-center">
                        {puedeSolic.editar ? (
                          <button
                            onClick={() => abrirModalDictamen(s)}
                            className="bg-[#093E7A] text-white px-4 py-2 rounded-lg text-xs font-bold hover:bg-[#072d5a]"
                          >
                            Atender
                          </button>
                        ) : (
                          <span className="text-xs text-gray-400 italic" title="No tienes permiso para atender solicitudes">
                            Solo lectura
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* --- TAB: TIPOS DE PAGOS --- */}
          {tabActiva === "tipos-pagos" && (
            <div className="space-y-6">
              <div className="flex justify-between items-center">
                <div>
                  <h1 className="text-xl font-bold text-gray-800">Tipos de Pago Globales (Plantillas)</h1>
                  <p className="text-xs text-gray-500">Reglas fijas para generación de deudas por rango de fecha y categoría.</p>
                </div>
                {puedeTipos.agregar && (
                  <button onClick={openNewTipoPago} className="bg-[#093E7A] text-white px-6 py-2 rounded-lg font-bold flex items-center gap-2">
                    <span className="material-symbols-outlined">add</span> Nuevo Pago
                  </button>
                )}
              </div>

              <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead className="bg-gray-50 border-b">
                    <tr>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Categoría</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Nombre del Pago</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Periodo</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Rango de Fechas</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase text-center">Costo</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {tiposPago.length === 0 ? (
                      <tr><td colSpan={6} className="p-10 text-center text-gray-400 italic">No hay plantillas de pago registradas</td></tr>
                    ) : tiposPago.map(p => {
                      const [mI, dI] = p.fecha_inicio.split("-");
                      const [mF, dF] = p.fecha_vencimiento.split("-");
                      return (
                      <tr key={p.id_tipo_pago} className="hover:bg-gray-50">
                        <td className="p-4">
                          <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${
                            p.categoria === 'PENSION' ? 'bg-blue-100 text-blue-700' : 
                            p.categoria === 'MATRICULA' ? 'bg-purple-100 text-purple-700' : 
                            p.categoria === 'VACANTE' ? 'bg-green-100 text-green-700' : 
                            p.categoria === 'MODULO' ? 'bg-orange-100 text-orange-700' : 
                            p.categoria === 'RECUPERACION' ? 'bg-[#FFF1E3] text-[#701C32]' : 
                            'bg-gray-100 text-gray-700'
                          }`}>
                            {p.categoria === 'MODULO' ? 'MÓDULO' : p.categoria === 'RECUPERACION' ? 'EXAMEN' : p.categoria}
                          </span>
                        </td>
                        <td className="p-4 font-bold text-gray-800">{p.nombre}</td>
                        <td className="p-4">
                          <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase ${
                            p.periodo_academico === 'VERANO' ? 'bg-orange-100 text-orange-600' :
                            p.periodo_academico === 'REGULAR' ? 'bg-blue-100 text-blue-600' :
                            'bg-gray-100 text-gray-600'
                          }`}>
                            {p.periodo_academico === 'VERANO' ? 'Vacacional' : p.periodo_academico || 'REGULAR'}
                          </span>
                        </td>
                        <td className="p-4 text-xs font-medium text-gray-600">
                          {p.categoria === 'PENSION'
                            ? <span>Vence el <span className="font-black text-[#093E7A]">día {dF}</span> de cada mes</span>
                            : `${dI} de ${nombreMes(mI)} a ${dF} de ${nombreMes(mF)}`
                          }
                        </td>
                        <td className="p-4 text-center font-black text-[#093E7A]">S/ {Number(p.costo).toFixed(2)}</td>
                        <td className="p-4 flex justify-end gap-2">
                          {puedeTipos.editar && (
                            <button onClick={() => openEditTipoPago(p)} className="text-gray-400 hover:text-blue-600"><span className="material-symbols-outlined text-sm">edit</span></button>
                          )}
                          {puedeTipos.eliminar && (
                            <button onClick={() => handleEliminarTipoPago(p.id_tipo_pago)} className="text-gray-400 hover:text-red-600"><span className="material-symbols-outlined text-sm">delete</span></button>
                          )}
                        </td>
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* --- TAB: CAJA Y RECAUDACIÓN --- */}
          {tabActiva === "recaudacion" && (
            <div className="space-y-4">
              {/* Filtros y, al lado, «Nuevo cobro». En pantallas anchas el botón
                  va a la derecha con la misma altura que el bloque de filtros;
                  en el celular va arriba y a lo ancho, para no tener que bajar
                  hasta pasar todos los filtros. Solo lo ve quien tiene
                  «Caja y Recaudación → Agregar pagos». */}
              <div className="flex flex-col lg:flex-row gap-4 lg:items-stretch">
              {puedeCaja.agregar && (
                <button
                  type="button"
                  onClick={() => setIsNuevoCobroOpen(true)}
                  disabled={isNuevoCobroOpen}
                  className="order-first lg:order-last shrink-0 lg:w-44 flex lg:flex-col items-center justify-center gap-2 lg:gap-1 bg-[#701C32] hover:bg-[#5a1628] text-white rounded-xl shadow-sm px-4 py-3 transition-colors disabled:opacity-70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#701C32]/40 focus-visible:ring-offset-2"
                >
                  <span className="material-symbols-outlined text-[22px] lg:text-[26px]">add_card</span>
                  <span className="flex flex-col items-start lg:items-center leading-tight">
                    <span className="font-bold text-sm">Nuevo cobro</span>
                    <span className="text-[10px] text-white/75 font-medium">Deuda o pago en caja</span>
                  </span>
                </button>
              )}
              {/* --- BARRA DE FILTROS AVANZADOS --- */}
              <div className="flex-1 min-w-0 bg-white p-4 rounded-xl border shadow-sm flex flex-wrap gap-4 items-end">
                {/* Búsqueda por nombre del alumno, DNI o concepto */}
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Búsqueda rápida</label>
                  <div className="relative">
                    <span className="material-symbols-outlined absolute left-3 top-2 text-gray-400 text-sm">search</span>
                    <input
                      type="text"
                      placeholder="Nombre, DNI o concepto..."
                      className="w-full pl-9 pr-4 py-2 bg-gray-50 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#093E7A]/20"
                      value={busqueda}
                      onChange={(e) => setBusqueda(e.target.value)}
                    />
                  </div>
                </div>

                {/* Selector de Categoría (Dinámico) */}
                <div className="w-44">
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Categoría</label>
                  <select
                    className="w-full px-3 py-2 bg-gray-50 border rounded-lg text-sm outline-none"
                    value={filtroTipoPago}
                    onChange={(e) => setFiltroTipoPago(e.target.value)}
                  >
                    <option value="TODOS">Todas las categorías</option>
                    {categoriasUnicas.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat === 'PENSION' ? 'Pensiones' : 
                         cat === 'MATRICULA' ? 'Matrículas' : 
                         cat === 'VACANTE' ? 'Vacantes' : 
                         cat === 'MODULO' ? 'Módulos (Libros)' : 
                         cat === 'RECUPERACION' ? 'Exámenes de recuperación' : cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selector de Estado del pago (sustituye al antiguo criterio de tiempo) */}
                <div className="w-48">
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Estado</label>
                  <select
                    className="w-full px-3 py-2 bg-gray-50 border rounded-lg text-sm outline-none"
                    value={filtroEstado}
                    onChange={(e) => setFiltroEstado(e.target.value)}
                  >
                    <option value="TODOS">Todos</option>
                    <option value="PAGADO">Pagados</option>
                    <option value="VENCIDO">Vencidos</option>
                    <option value="PENDIENTE">Por pagar</option>
                    <option value="ANULADO">Anulados</option>
                  </select>
                </div>

                {/* Selector de Mes */}
                <div className="w-40">
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Mes</label>
                  <select
                    className="w-full px-3 py-2 bg-gray-50 border rounded-lg text-sm outline-none"
                    value={filtroMes}
                    onChange={(e) => setFiltroMes(e.target.value)}
                  >
                    <option value="TODOS">Todo el año</option>
                    {MESES.map((m, i) => (
                      <option key={m} value={String(i + 1)}>{m}</option>
                    ))}
                  </select>
                </div>

                {/* Selector de Año */}
                <div className="w-28">
                  <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Año</label>
                  <input
                    type="number"
                    className="w-full px-3 py-2 bg-gray-50 border rounded-lg text-sm"
                    value={anioFiltro}
                    onChange={(e) => setAnioFiltro(leerNumero(e.target.value))}
                  />
                </div>
              </div>
              </div>

              <div className="bg-white rounded-xl border shadow-sm overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead className="bg-gray-50 border-b">
                    <tr>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">F. Venc.</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Alumno</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Concepto</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Monto</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Estado</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase">Ref. BCP</th>
                      <th className="p-4 text-xs font-bold text-gray-500 uppercase text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-sm">
                    {isLoading ? (
                      <tr><td colSpan={7} className="p-10 text-center text-gray-400">Cargando pagos...</td></tr>
                    ) : pagos.length === 0 ? (
                      <tr><td colSpan={7} className="p-10 text-center text-gray-400 italic">No hay pagos para los filtros seleccionados.</td></tr>
                    ) : pagos.map((p: any) => {
                      const hoy = new Date();
                      hoy.setHours(0, 0, 0, 0);
                      const fechaVenc = fechaSinHora(p.fecha_vencimiento);

                      // Una cuota vencida puede llegar de dos formas: con el
                      // estado VENCIDO ya guardado —así entraron las 580 de la
                      // carga inicial, que marcó como VENCIDO todo lo que ya
                      // había pasado de fecha— o todavía en PENDIENTE con la
                      // fecha pasada. Antes aquí solo se miraba la segunda, así
                      // que las guardadas como VENCIDO salían en amarillo, sin
                      // aviso y, sobre todo, sin botón para cobrarlas.
                      const estaVencido = p.estado === "VENCIDO" ||
                        Boolean(p.estado === "PENDIENTE" && fechaVenc && fechaVenc < hoy);

                      // Que la cuota esté vencida no impide cobrarla: es
                      // justamente la que viene a pagar el que llega tarde a
                      // caja. Solo se deja de cobrar lo ya pagado o anulado.
                      const sePuedeCobrar = p.estado === "PENDIENTE" || p.estado === "VENCIDO";

                      return (
                        <tr key={p.id_pago} className={`transition-colors ${estaVencido ? "bg-red-50/30 hover:bg-red-50/50" : "hover:bg-gray-50"}`}>
                          <td className="p-4">
                            <div className="flex flex-col">
                              <span className={`font-medium ${estaVencido ? 'text-red-600' : 'text-gray-600'}`}>
                                {fechaVenc ? fechaVenc.toLocaleDateString() : '---'}
                              </span>
                              {p.fecha_pago && <span className="text-[10px] text-green-600">Pagado: {new Date(p.fecha_pago).toLocaleDateString()}</span>}
                              {estaVencido && <span className="text-[9px] font-black text-red-500 uppercase leading-none">Vencido</span>}
                            </div>
                          </td>

                          <td className="p-4">
                            <div className="flex flex-col leading-tight">
                              <span className="font-bold text-gray-800">
                                {p.alumno_nombre || "Alumno no encontrado"}
                              </span>
                              <span className="text-[11px] font-medium text-gray-400">
                                DNI {p.dni_alumno || "---"}
                              </span>
                            </div>
                          </td>

                          <td className="p-4 font-medium text-gray-800">{p.concepto}</td>
                          <td className="p-4 font-bold text-gray-800">
                            S/ {Number(p.monto_total).toFixed(2)}
                            {Number(p.mora) > 0 && <span className="block text-[10px] text-orange-500">Mora: S/ {Number(p.mora).toFixed(2)}</span>}
                          </td>

                          <td className="p-4">
                            <span className={`px-2 py-1 rounded-full text-[10px] font-black ${
                              p.estado === 'PAGADO' ? 'bg-green-100 text-green-700' :
                              estaVencido ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'
                            }`}>
                              {estaVencido ? 'VENCIDO' : p.estado}
                            </span>
                          </td>

                          <td className="p-4 text-xs text-gray-400 font-mono">{p.codigo_operacion_bcp || '---'}</td>

                          <td className="p-4">
                            <div className="flex items-center justify-end gap-1">
                              {sePuedeCobrar && puedeCaja.editar && (
                                <button
                                  onClick={() => prepararConfirmacionManual(p.id_pago)}
                                  title={estaVencido ? "Cobrar cuota vencida" : "Confirmar pago"}
                                  className={`p-1.5 rounded-lg transition-colors ${estaVencido ? 'text-red-500 hover:text-red-700 hover:bg-red-50' : 'text-green-500 hover:text-green-700 hover:bg-green-50'}`}
                                >
                                  <span className="material-symbols-outlined text-sm">{estaVencido ? 'priority_high' : 'check_circle'}</span>
                                </button>
                              )}
                              {puedeCaja.editar && (
                                <button onClick={() => openEditPago(p)} title="Editar" className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors">
                                  <span className="material-symbols-outlined text-sm">edit</span>
                                </button>
                              )}
                              {puedeCaja.eliminar && (
                                <button onClick={() => handleDeletePago(p.id_pago)} title="Eliminar" className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                                  <span className="material-symbols-outlined text-sm">delete</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* --- MODAL DE TRÁMITE --- */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#093E7A] px-6 py-5 flex justify-between items-start text-white shrink-0">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0"><span className="material-symbols-outlined">description</span></div>
                <div>
                  <h3 className="font-black text-lg leading-tight">{isEditing ? 'Editar Trámite' : 'Nuevo Trámite'}</h3>
                  <p className="text-[11px] text-white/70 mt-0.5">Define el costo, alcance y requisitos del trámite.</p>
                </div>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="hover:text-gray-300 mt-0.5"><span className="material-symbols-outlined">close</span></button>
            </div>

            <form onSubmit={handleSubmitTramite} className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Nombre del Trámite</label>
                <input required type="text" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                  value={formData.nombre} onChange={e => setFormData({ ...formData, nombre: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Costo (S/)</label>
                  <input required type="number" step="0.01" min="0" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={formData.costo} onChange={e => setFormData({ ...formData, costo: leerNumero(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Alcance</label>
                  <select className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={formData.alcance} onChange={e => setFormData({ ...formData, alcance: e.target.value as "TODOS" | "GRADOS" })}
                  >
                    <option value="TODOS">Todos los grados</option>
                    <option value="GRADOS">Grados específicos</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Periodo Académico</label>
                  <select
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={formData.periodo_academico}
                    onChange={e => setFormData({ ...formData, periodo_academico: e.target.value as any })}
                  >
                    <option value="REGULAR">Año Regular</option>
                    <option value="VERANO">Vacacional / Verano</option>
                    <option value="AMBOS">Ambos Periodos</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Días para pagar</label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={365}
                    className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={formData.dias_vencimiento}
                    onChange={e => setFormData({ ...formData, dias_vencimiento: leerNumero(e.target.value) })}
                  />
                  <p className="text-[10px] text-gray-400 mt-1 italic">Plazo de pago (solo aplica a trámites con costo).</p>
                </div>
              </div>

              {formData.alcance === "GRADOS" && (
                <div className="bg-gray-50 p-4 rounded-lg border border-gray-200">
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-2">Seleccionar Grados Permitidos</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-32 overflow-y-auto pr-2">
                    {grados.map(g => (
                      <label key={g.id_grado} className="flex items-center gap-2 text-xs cursor-pointer hover:bg-gray-100 p-1 rounded select-none">
                        <input type="checkbox" checked={formData.grados_seleccionados.includes(g.id_grado)}
                          onChange={() => toggleGrado(g.id_grado)} className="accent-[#093E7A] size-4"
                        />
                        <span className="text-gray-700">{g.nombre}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Requisitos</label>
                <textarea rows={4} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                  placeholder="Ej: - DNI Copia..." value={formData.requisitos} onChange={e => setFormData({ ...formData, requisitos: e.target.value })}
                />
              </div>

              {/* CONDICIÓN DE PENSIONES AL DÍA */}
              <label className="flex items-start gap-3 bg-amber-50/60 border border-amber-100 p-4 rounded-lg cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.requiere_pagos_al_dia}
                  onChange={e => setFormData({ ...formData, requiere_pagos_al_dia: e.target.checked })}
                  className="accent-[#093E7A] size-4 mt-0.5 shrink-0"
                />
                <span>
                  <span className="block text-xs font-bold text-gray-700 uppercase">
                    Exige tener las pensiones al día
                  </span>
                  <span className="block text-[11px] text-gray-500 mt-1 leading-snug">
                    El alumno con cuotas vencidas verá el aviso y <strong>no podrá
                    solicitarlo</strong> hasta regularizar. Cuentan solo las cuotas que ya
                    pasaron de fecha, no las que aún no vencen.
                  </span>
                </span>
              </label>

              <div className="pt-4 flex gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 py-2.5 bg-gray-100 text-gray-500 font-bold rounded-lg text-sm hover:bg-gray-200 transition-colors">Cancelar</button>
                <button type="submit" className="flex-1 py-2.5 bg-[#093E7A] text-white font-bold rounded-lg text-sm hover:bg-[#072d5a] transition-colors">Guardar Trámite</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL DICTAMEN SOLICITUD --- */}
      {isDictamenModalOpen && selectedSolicitud && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in fade-in zoom-in duration-200 flex flex-col max-h-[90vh]">
            <div className="bg-[#093E7A] px-6 py-5 flex justify-between items-start text-white shrink-0">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0"><span className="material-symbols-outlined">mark_as_unread</span></div>
                <div>
                  <h3 className="font-black text-lg leading-tight">Atender Solicitud</h3>
                  <p className="text-[11px] text-white/70 mt-0.5 uppercase tracking-wide">Ref: #{selectedSolicitud.id_solicitud_tramite}</p>
                </div>
              </div>
              <button
                onClick={() => setIsDictamenModalOpen(false)}
                className="hover:text-gray-300 transition-colors mt-0.5"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-6 overflow-y-auto min-h-0">
              <div className="mb-4 bg-blue-50/50 p-3 rounded-xl border border-blue-100">
                <p className="text-[10px] font-black text-blue-800 uppercase mb-1">Comentario del Usuario:</p>
                <p className="text-sm text-gray-700 italic">
                  "{selectedSolicitud.comentario_usuario || 'Sin comentario adjunto'}"
                </p>
              </div>

              <label className="block text-xs font-bold text-gray-500 uppercase mb-2">Respuesta Administrativa</label>
              <textarea
                className="w-full border border-gray-200 p-3 rounded-xl mb-4 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]/20 transition-all"
                rows={4}
                placeholder="Ej: Su solicitud ha sido aprobada, puede recoger su certificado en 48 horas..."
                value={respuestaAdmin}
                onChange={e => setRespuestaAdmin(e.target.value)}
              />

              <div className="flex gap-3">
                <button
                  onClick={() => handleDictamen("RECHAZADO")}
                  className="flex-1 bg-red-50 text-red-600 py-3 rounded-xl font-bold hover:bg-red-100 transition-colors"
                >
                  Rechazar
                </button>
                <button
                  onClick={() => handleDictamen("APROBADO")}
                  className="flex-1 bg-[#093E7A] text-white py-3 rounded-xl font-bold hover:bg-[#072d5a] transition-colors shadow-lg shadow-blue-900/20"
                >
                  Aprobar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- NUEVO MODAL PARA TIPOS DE PAGO --- */}
      {isModalTipoPagoOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#093E7A] px-6 py-5 flex justify-between items-start text-white shrink-0">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0"><span className="material-symbols-outlined">receipt_long</span></div>
                <div>
                  <h3 className="font-black text-lg leading-tight">{isEditingTipoPago ? 'Editar Plantilla' : 'Nueva Plantilla de Pago'}</h3>
                  <p className="text-[11px] text-white/70 mt-0.5">Regla automática para generar deudas por categoría y fecha.</p>
                </div>
              </div>
              <button onClick={() => setIsModalTipoPagoOpen(false)} className="hover:text-gray-300 mt-0.5"><span className="material-symbols-outlined">close</span></button>
            </div>
            <form onSubmit={handleSubmitTipoPago} className="p-6 space-y-4 overflow-y-auto">
              
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Categoría del Pago</label>
                <select required className="w-full bg-blue-50 border border-blue-200 text-[#093E7A] font-bold rounded-lg px-4 py-2 text-sm outline-none" value={formDataTipoPago.categoria} onChange={e => setFormDataTipoPago({...formDataTipoPago, categoria: e.target.value})}>
                  <option value="VACANTE">Derecho de Vacante</option>
                  <option value="MATRICULA">Matrícula</option>
                  <option value="PENSION">Pensión Mensual</option>
                  <option value="MODULO">Módulos (Libros)</option>
                  <option value="RECUPERACION">Examen de recuperación</option>
                  <option value="OTRO">Otro (Genérico)</option>
                </select>
                {formDataTipoPago.categoria === 'RECUPERACION' && (
                  <p className="text-xs text-gray-500 mt-1.5">
                    Precio por curso. El cobro se crea al marcar «Examen» en Gestión de Estudiantes → Recuperación, y vence en
                    la fecha «Válido Hasta». Con varios cursos, los demás vencen los días anteriores: el BCP no acepta dos
                    cobros del mismo alumno con la misma fecha.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Nombre (Ej: Matrícula Anticipada o Pensión Abril)</label>
                <input required type="text" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none" value={formDataTipoPago.nombre} onChange={e => setFormDataTipoPago({...formDataTipoPago, nombre: e.target.value})} />
              </div>
              
              {formDataTipoPago.categoria === 'PENSION' ? (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 space-y-2">
                  <label className="block text-xs font-bold text-blue-700 uppercase">Día de vencimiento mensual</label>
                  <p className="text-xs text-blue-500">El sistema genera un pago por cada mes del año escolar activo. Este es el día límite de cada mes.</p>
                  <select
                    className="w-full bg-white border border-blue-200 rounded-lg px-4 py-2 text-sm outline-none font-bold text-[#093E7A]"
                    value={diaFin}
                    onChange={e => { setDiaFin(e.target.value); setMesInicio("01"); setDiaInicio("01"); setMesFin("01"); }}
                  >
                    {dias.map(d => <option key={d} value={d}>Día {d} de cada mes</option>)}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Válido Desde / Inicio</label>
                    <div className="flex gap-2">
                      <select className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-sm outline-none" value={mesInicio} onChange={e => setMesInicio(e.target.value)}>
                        {meses.map(m => <option key={m.num} value={m.num}>{m.nom}</option>)}
                      </select>
                      <select className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-sm outline-none" value={diaInicio} onChange={e => setDiaInicio(e.target.value)}>
                        {dias.map(d => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Válido Hasta / Vence</label>
                    <div className="flex gap-2">
                      <select className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-sm outline-none" value={mesFin} onChange={e => setMesFin(e.target.value)}>
                        {meses.map(m => <option key={m.num} value={m.num}>{m.nom}</option>)}
                      </select>
                      <select className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-2 py-2 text-sm outline-none" value={diaFin} onChange={e => setDiaFin(e.target.value)}>
                        {dias.map(d => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>
                  </div>
                </div>
              )}
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Costo Base (S/)</label>
                  <input required type="number" min="0" step="0.01" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none" value={formDataTipoPago.costo} onChange={e => setFormDataTipoPago({...formDataTipoPago, costo: leerNumero(e.target.value)})} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Acción al Vencer</label>
                  <select className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none" value={formDataTipoPago.accion_vencimiento} onChange={e => setFormDataTipoPago({...formDataTipoPago, accion_vencimiento: e.target.value})}>
                    <option value="APLICAR_MORA">Aplicar Mora (+10 días)</option>
                    <option value="DESHABILITAR">Se Deshabilita</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Periodo Académico</label>
                <select className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none" value={formDataTipoPago.periodo_academico} onChange={e => setFormDataTipoPago({...formDataTipoPago, periodo_academico: e.target.value})}>
                  <option value="REGULAR">Año Regular</option>
                  <option value="VERANO">Vacacional / Verano</option>
                  <option value="AMBOS">Ambos Periodos</option>
                </select>
                <p className="text-[10px] text-gray-400 mt-1">El pago fijo de la inscripción a verano usa un tipo marcado como Vacacional / Verano.</p>
              </div>

              {formDataTipoPago.accion_vencimiento === "APLICAR_MORA" && (formDataTipoPago.categoria === "PENSION" || formDataTipoPago.categoria === "MODULO") && (
                <div>
                  <label className="block text-xs font-bold text-orange-500 uppercase mb-1">Monto de Mora (S/)</label>
                  <input required type="number" min="0" step="0.01" className="w-full bg-orange-50 border border-orange-200 rounded-lg px-4 py-2 text-sm outline-none" value={formDataTipoPago.mora} onChange={e => setFormDataTipoPago({...formDataTipoPago, mora: leerNumero(e.target.value)})} />
                </div>
              )}
              {formDataTipoPago.categoria !== "PENSION" && formDataTipoPago.categoria !== "MODULO" && (
                 <p className="text-xs text-gray-400 italic">* Nota: La mora automática del sistema está configurada para aplicar únicamente a Pensiones y Módulos.</p>
              )}
              
              <div className="pt-4 flex gap-3">
                <button type="button" onClick={() => setIsModalTipoPagoOpen(false)} className="flex-1 py-2.5 bg-gray-100 text-gray-500 font-bold rounded-lg text-sm hover:bg-gray-200 transition-colors">Cancelar</button>
                <button type="submit" className="flex-1 py-2.5 bg-[#093E7A] text-white font-bold rounded-lg text-sm hover:bg-[#072d5a] transition-colors">Guardar Plantilla</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL EDITAR PAGO --- */}
      {isEditPagoOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="bg-[#093E7A] px-6 py-5 flex justify-between items-start text-white shrink-0">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0"><span className="material-symbols-outlined">payments</span></div>
                <div>
                  <h3 className="font-black text-lg leading-tight">Editar Pago</h3>
                  <p className="text-[11px] text-white/70 mt-0.5">Ajusta el concepto, monto, mora y estado del pago.</p>
                </div>
              </div>
              <button onClick={() => setIsEditPagoOpen(false)} className="hover:text-gray-300 mt-0.5"><span className="material-symbols-outlined">close</span></button>
            </div>
            <form onSubmit={handleEditPago} className="p-6 space-y-4 overflow-y-auto min-h-0">
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Concepto</label>
                <input required type="text" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                  value={editPagoData.concepto} onChange={e => setEditPagoData({ ...editPagoData, concepto: e.target.value })} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Monto (S/)</label>
                  <input required type="number" min="0" step="0.01" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={editPagoData.monto} onChange={e => setEditPagoData({ ...editPagoData, monto: leerNumero(e.target.value) })} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Mora (S/)</label>
                  <input type="number" min="0" step="0.01" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={editPagoData.mora} onChange={e => setEditPagoData({ ...editPagoData, mora: leerNumero(e.target.value) })} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Fecha Vencimiento</label>
                  <input type="date" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={editPagoData.fecha_vencimiento} onChange={e => setEditPagoData({ ...editPagoData, fecha_vencimiento: e.target.value })} />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Estado</label>
                  <select className="w-full bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#093E7A]"
                    value={editPagoData.estado} onChange={e => setEditPagoData({ ...editPagoData, estado: e.target.value })}>
                    <option value="PENDIENTE">PENDIENTE</option>
                    <option value="VENCIDO">VENCIDO</option>
                    <option value="PAGADO">PAGADO</option>
                    <option value="ANULADO">ANULADO</option>
                  </select>
                </div>
              </div>
              <div className="bg-gray-50 rounded-lg px-4 py-2 text-sm text-gray-600 border">
                Total: <span className="font-black text-[#093E7A]">S/ {(aNumero(editPagoData.monto) + aNumero(editPagoData.mora)).toFixed(2)}</span>
              </div>
              {editPagoData.estado === "PAGADO" && !editPagoCobrado && (
                <p className="flex items-start gap-2 bg-[#FFF1E3] border border-[#701C32]/20 text-[#701C32] rounded-lg px-3 py-2.5 text-xs leading-relaxed">
                  <span className="material-symbols-outlined text-base shrink-0">info</span>
                  <span>Al guardar quedará <b>cobrado en caja con fecha de hoy</b>. Si es una matrícula, se crearán las pensiones y módulos de su año.</span>
                </p>
              )}
              <div className="flex gap-3 pt-2">
                <button type="button" disabled={guardandoEditPago} onClick={() => setIsEditPagoOpen(false)} className="flex-1 py-2.5 bg-gray-100 text-gray-600 font-bold rounded-xl hover:bg-gray-200">Cancelar</button>
                <button type="submit" disabled={guardandoEditPago} className="flex-1 py-2.5 bg-[#093E7A] text-white font-bold rounded-xl hover:bg-[#072d5a] disabled:opacity-60">{guardandoEditPago ? "Guardando…" : "Guardar Cambios"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- MODAL NUEVO COBRO --- */}
      <NuevoCobro
        // Si mientras tanto le quitan el permiso, el formulario se cierra.
        abierto={isNuevoCobroOpen && puedeCaja.agregar}
        onCerrar={() => setIsNuevoCobroOpen(false)}
        tiposPago={tiposPago}
        puedeMarcarPagado={puedeCaja.editar}
        onCreado={(dni, anio) => {
          // Se deja la tabla apuntando al cobro recién creado: con los filtros
          // de antes (otro mes, «Pagados»…) podía no aparecer y parecer perdido.
          const sinCambios =
            busqueda === (dni || busqueda) && filtroEstado === "TODOS" &&
            filtroMes === "TODOS" && filtroTipoPago === "TODOS" && anioFiltro === anio;
          if (dni) setBusqueda(dni);
          setFiltroEstado("TODOS");
          setFiltroMes("TODOS");
          setFiltroTipoPago("TODOS");
          setAnioFiltro(anio);
          if (sinCambios) fetchPagos();
        }}
      />

      {/* --- MODAL CONFIRMACIÓN --- */}
      <ConfirmModal
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        onConfirm={ejecutarConfirmacionManual}
        title="Confirmar Pago Manual"
        message="¿Estás seguro de registrar este pago manualmente? Si es un derecho de vacante o matrícula, se ejecutarán los procesos en cascada para generar las deudas correspondientes (Pensiones y Módulos)."
        confirmText="Sí, Confirmar Pago"
        type="warning" 
      />
    </div>
    </RoleGuard>
  );
}