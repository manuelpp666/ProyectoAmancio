/**
 * Catálogo de permisos del panel de administración.
 *
 * Es la única lista de qué puede tocar un administrador. Está desglosada por
 * apartado → pestaña → subpestaña, igual que la navegación real, y de aquí
 * salen tanto los checkboxes de Gestión de Personal como los candados que
 * esconden cada pestaña y cada botón.
 *
 * Tiene un espejo en el servidor: ProyectoAmancio-Backend/app/core/util/
 * permisos.py. Al añadir una pestaña o una acción hay que añadirla en los dos
 * sitios; si solo se hace aquí, al guardar el servidor la descarta.
 *
 * ACCIONES
 *   Una pestaña puede llevar `acciones`: agregar, editar y/o eliminar, solo las
 *   que esa pantalla tiene de verdad. Entonces se guarda como
 *   { ver, agregar, editar, eliminar } en vez de como un booleano. `ver` es la
 *   casilla de siempre (entrar a la pestaña) y sin ella no vale ninguna acción.
 *   El servidor comprueba las acciones: esconder un botón aquí es solo para
 *   que no se ofrezca lo que luego se va a rechazar.
 */

export type Accion = "agregar" | "editar" | "eliminar" | "con_deuda" | "condicionada" | "repitentes";

// Las tres últimas son propias de «Renovaciones de Matrícula»: renovar a mano a
// quien debe, a quien no recuperó todas sus áreas y a quien repite de grado.
export const ACCIONES: Accion[] = ["agregar", "editar", "eliminar", "con_deuda", "condicionada", "repitentes"];

export const NOMBRE_ACCION: Record<Accion, string> = {
  agregar: "Agregar",
  editar: "Editar",
  eliminar: "Eliminar",
  con_deuda: "Con deuda",
  condicionada: "Condicionada",
  repitentes: "Repitentes",
};

export interface NodoPermiso {
  /** Clave con la que se guarda en la base (no cambiarla a la ligera) */
  id: string;
  label: string;
  hijos?: NodoPermiso[];
  /** Acciones que se pueden permitir por separado en esta pestaña */
  acciones?: Accion[];
  /**
   * Nombre propio de cada acción en esta pestaña, cuando «Agregar» a secas no
   * dice qué se agrega. Solo cambia el texto de la casilla; la clave que se
   * guarda sigue siendo la de la acción.
   */
  nombresAcciones?: Partial<Record<Accion, string>>;
  /** Qué permite exactamente cada acción (se enseña al pasar el ratón). */
  ayudaAcciones?: Partial<Record<Accion, string>>;
  /** Aclaración corta bajo las casillas; a diferencia de la ayuda, se ve también en el celular. */
  notaAcciones?: string;
}

/** Texto de la casilla de una acción, con el nombre propio de la pestaña si lo tiene. */
export const nombreAccion = (nodo: NodoPermiso, accion: Accion): string =>
  nodo.nombresAcciones?.[accion] || NOMBRE_ACCION[accion];

const TODAS: Accion[] = ["agregar", "editar", "eliminar"];

export const CATALOGO_PERMISOS: NodoPermiso[] = [
  { id: "panel_control", label: "Dashboard" },

  {
    id: "gestion_estudiantes",
    label: "Gestión de Estudiantes",
    hijos: [
      // Agregar = registrar o reincorporar; eliminar = retirar del colegio.
      { id: "estudiantes", label: "Estudiantes", acciones: TODAS },
      { id: "postulantes", label: "Solicitudes de Admisión", acciones: ["editar"] },
      {
        id: "renovaciones",
        label: "Renovaciones de Matrícula",
        acciones: ["editar", "agregar", "con_deuda", "condicionada", "repitentes", "eliminar"],
        nombresAcciones: {
          editar: "Confirmar renovaciones",
          agregar: "Renovar manualmente",
          con_deuda: "Renovar con deuda",
          condicionada: "Aprobar matrícula condicionada",
          repitentes: "Renovar a quien repite",
          eliminar: "Deshacer renovaciones",
        },
        ayudaAcciones: {
          editar: "Aprobar o rechazar las solicitudes de renovación que envían los alumnos.",
          agregar: "Renovar la matrícula de un alumno sin que la solicite, con el botón «Renovar manualmente».",
          con_deuda: "Confirmar una renovación manual aunque al alumno le falten pagos.",
          condicionada: "Pasar de año, con matrícula condicionada, a quien dio su recuperación y le quedó algún área sin aprobar.",
          repitentes: "Matricular otra vez en el mismo grado a quien desaprobó 4 o más áreas.",
          eliminar: "Anular una renovación ya aprobada: borra la matrícula del año siguiente y su cobro sin pagar.",
        },
        notaAcciones: "«Renovar con deuda», «Aprobar matrícula condicionada» y «Renovar a quien repite» necesitan también «Renovar manualmente»: es la única vía para esos alumnos.",
      },
      {
        // Alumnos en nivelación: qué eligió el padre (examen o verano) y las
        // notas de los exámenes.
        id: "recuperacion",
        label: "Recuperación",
        acciones: ["editar", "agregar"],
        nombresAcciones: { editar: "Elegir examen o verano", agregar: "Registrar notas" },
        ayudaAcciones: {
          editar: "Marcar lo que decidió el padre. Con «Examen» se crea un cobro por cada curso que debe.",
          agregar: "Registrar la nota de los exámenes de recuperación que ya están pagados.",
        },
      },
      { id: "verano", label: "Inscripciones de Verano", acciones: ["editar"] },
      {
        id: "notas",
        label: "Notas Finales",
        // Las notas solo se leen aquí; «editar» es decidir si los alumnos las
        // ven en su campus (y si solo con los pagos al día).
        acciones: ["editar"],
        nombresAcciones: { editar: "Cambiar visibilidad" },
        ayudaAcciones: {
          editar: "Activar o desactivar que los alumnos vean sus notas en el campus, y si solo las ven con los pagos al día.",
        },
      },
      { id: "asistencia", label: "Reporte de Asistencia" },
      { id: "faltas", label: "Catálogo de Faltas", acciones: TODAS },
    ],
  },

  {
    id: "gestion_personal",
    label: "Gestión de Personal",
    hijos: [
      // Eliminar = dar de baja (y volver a habilitar).
      { id: "admin", label: "Administradores", acciones: TODAS },
      { id: "docente", label: "Docentes", acciones: TODAS },
      { id: "auxiliar", label: "Auxiliares", acciones: TODAS },
      { id: "psicologo", label: "Psicólogos", acciones: TODAS },
    ],
  },

  {
    id: "tramites_finanzas",
    label: "Trámites y Finanzas",
    hijos: [
      { id: "config", label: "Tarifario / Trámites", acciones: ["agregar", "editar"] },
      { id: "solicitudes", label: "Atención de Solicitudes", acciones: ["editar"] },
      { id: "tipos_pagos", label: "Tipos de Pagos", acciones: TODAS },
      // Agregar pagos = botón «Nuevo cobro» (crear deudas). Registrar un pago
      // ya recibido en caja pide además «Cobrar y editar», igual que
      // «Confirmar pago». El servidor lo comprueba en finance/router.py.
      {
        id: "recaudacion",
        label: "Caja y Recaudación",
        acciones: TODAS,
        nombresAcciones: { agregar: "Agregar pagos", editar: "Cobrar y editar", eliminar: "Eliminar pagos" },
        ayudaAcciones: {
          agregar: "Botón «Nuevo cobro»: crear deudas que el apoderado paga en el banco.",
          editar: "Confirmar pagos en caja, editar cuotas y, junto con «Agregar pagos», registrar pagos ya recibidos.",
          eliminar: "Borrar cuotas de la tabla de recaudación.",
        },
        notaAcciones: "«Agregar pagos» muestra el botón Nuevo cobro. Para registrar un pago ya recibido en caja hace falta también «Cobrar y editar».",
      },
      { id: "conciliacion", label: "Conciliación BCP", acciones: ["agregar", "editar"] },
    ],
  },

  {
    id: "reportes",
    label: "Reportes",
    hijos: [
      { id: "deudores", label: "Lista de Deudores" },
      { id: "matriculados", label: "Estudiantes Matriculados" },
      { id: "desaprobados", label: "Alumnos Desaprobados" },
    ],
  },

  {
    id: "academico",
    label: "Cursos y Materias",
    hijos: [
      { id: "estructura", label: "Estructura Escolar", acciones: TODAS },
      { id: "horarios", label: "Gestión de Horarios", acciones: TODAS },
      { id: "docentes", label: "Asignación de Docentes", acciones: TODAS },
      { id: "estudiantes", label: "Asignación de Estudiantes", acciones: ["editar"] },
      { id: "cursos", label: "Gestión de Cursos", acciones: TODAS },
    ],
  },

  {
    id: "contenido_web",
    label: "Contenido Web",
    hijos: [
      {
        id: "info_general",
        // La clave se queda como está: es la que está guardada en la base de
        // cada administrador. Solo cambia el nombre que se lee.
        label: "Editor Web",
        // Cada sección es, en sí misma, el permiso de editarla.
        hijos: [
          { id: "inicio", label: "Inicio" },
          { id: "login", label: "Inicio de Sesión" },
          { id: "nosotros", label: "Sobre Nosotros" },
          { id: "docentes", label: "Docentes" },
          { id: "calendario", label: "Calendario" },
          { id: "noticias", label: "Noticias" },
          { id: "admision", label: "Admisión" },
          { id: "footer", label: "Footer" },
        ],
      },
      { id: "noticias", label: "Noticias", acciones: TODAS },
      { id: "calendario", label: "Calendario Anual", acciones: TODAS },
    ],
  },

  { id: "chatbot", label: "Gestionar Chatbot", acciones: ["agregar", "eliminar"] },
  { id: "mensajeria", label: "Mensajería" },
  { id: "seguridad", label: "Seguridad de las cuentas", acciones: ["editar"] },
  // Encender o apagar los avisos (campana y correos) que manda el sistema.
  {
    id: "notificaciones",
    label: "Notificaciones",
    acciones: ["editar"],
    nombresAcciones: { editar: "Activar y desactivar" },
    ayudaAcciones: { editar: "Encender o apagar cada aviso de la campana y de los correos, por rol." },
  },
];

export type Permisos = Record<string, unknown>;

/**
 * Pestañas nuevas que enseñan lo que antes estaba en otra. A quien nunca se le
 * configuraron se le da lo que tenía en la de origen, y no «permitido» sin más:
 * si no, quien no podía ver las deudas las vería al estrenar Reportes.
 * Espejo de HEREDADOS en app/core/util/permisos.py.
 */
const HEREDADOS: Record<string, Record<string, [string, string]>> = {
  reportes: {
    deudores: ["tramites_finanzas", "conciliacion"],
    matriculados: ["gestion_estudiantes", "estudiantes"],
    desaprobados: ["gestion_estudiantes", "notas"],
  },
  // Con acciones: cada una empieza como la del mismo nombre en la de origen.
  gestion_estudiantes: {
    recuperacion: ["gestion_estudiantes", "renovaciones"],
  },
};

/**
 * Acciones nuevas en una pestaña que ya existía: a quien ya la tenía
 * configurada se le da lo mismo que en otra acción suya que se le parece, y no
 * «permitido» sin más. Espejo de ACCIONES_HEREDADAS en app/core/util/permisos.py.
 */
const ACCIONES_HEREDADAS: [string, string, Accion, Accion][] = [
  // «Deshacer renovaciones» empieza como «Confirmar renovaciones».
  ["gestion_estudiantes", "renovaciones", "eliminar", "editar"],
  // «Renovar manualmente» iba incluido en «Confirmar renovaciones».
  ["gestion_estudiantes", "renovaciones", "agregar", "editar"],
];

/**
 * Acciones delicadas que nadie recibe sin que se las marquen: al revés que el
 * resto, lo no configurado es un NO. Espejo de SOLO_SI_SE_MARCA en
 * app/core/util/permisos.py.
 */
const SOLO_SI_SE_MARCA: [string, string, Accion][] = [
  ["gestion_estudiantes", "renovaciones", "con_deuda"],
  ["gestion_estudiantes", "renovaciones", "condicionada"],
  ["gestion_estudiantes", "renovaciones", "repitentes"],
];

/** Acciones que no valen sin otra de su misma pestaña. Espejo de ACCION_REQUIERE en el servidor. */
const ACCION_REQUIERE: Partial<Record<Accion, Accion>> = {
  con_deuda: "agregar",
  condicionada: "agregar",
  repitentes: "agregar",
};

/** ¿Está marcada a propósito? Ni la pestaña entera en `true` ni su ausencia valen. */
const marcadaAProposito = (obj: Permisos, modulo: string, pestana: string, accion: Accion): boolean => {
  const guardada = comoObjeto(comoObjeto(obj[modulo])?.[pestana]);
  return guardada?.[accion] === true;
};

/** Los permisos guardados, con las acciones heredadas que falten ya decididas. */
const conAccionesHeredadas = (obj: Permisos): Permisos => {
  if (obj.all === true) return obj;
  let salida = obj;
  for (const [modulo, pestana, accion, origen] of ACCIONES_HEREDADAS) {
    const rama = salida[modulo];
    if (!rama || typeof rama !== "object") continue;
    const guardada = (rama as Permisos)[pestana];
    if (!guardada || typeof guardada !== "object" || (guardada as Permisos)[accion] !== undefined) continue;
    const valor = (guardada as Permisos)[origen];
    salida = {
      ...salida,
      [modulo]: {
        ...(rama as Permisos),
        [pestana]: { ...(guardada as Permisos), [accion]: valor === undefined ? true : valor === true },
      },
    };
  }
  return salida;
};

/** Con qué empieza una pestaña heredada: el `ver` de la de origen y, si tiene acciones, las de allí. */
const valorHeredado = (obj: Permisos, modulo: string, pestana: string, origen: [string, string]): unknown => {
  const acciones = CATALOGO_PERMISOS.find((m) => m.id === modulo)?.hijos?.find((p) => p.id === pestana)?.acciones;
  const ver = accesoEn(obj, origen);
  if (!acciones?.length) return ver;
  return { ver, ...Object.fromEntries(acciones.map((a) => [a, accesoEn(obj, [...origen, a])])) };
};

/** Los permisos guardados, con las pestañas y acciones heredadas que falten ya decididas. */
const conHeredados = (obj: Permisos): Permisos => {
  if (obj.all === true) return obj;
  let salida = conAccionesHeredadas(obj);
  const base = salida;
  for (const [modulo, pestanas] of Object.entries(HEREDADOS)) {
    const rama = base[modulo];
    if (typeof rama === "boolean") continue;
    const guardada = (rama && typeof rama === "object" ? rama : {}) as Permisos;
    const faltan = Object.entries(pestanas).filter(([p]) => guardada[p] === undefined);
    if (!faltan.length) continue;
    salida = {
      ...salida,
      [modulo]: {
        ...guardada,
        ...Object.fromEntries(faltan.map(([p, origen]) => [p, valorHeredado(base, modulo, p, origen)])),
      },
    };
  }
  return salida;
};

const esAccion = (clave: string | undefined): clave is Accion =>
  clave !== undefined && (ACCIONES as string[]).includes(clave);

/**
 * Hijos de un nodo a efectos de guardar y contar. Una pestaña con acciones se
 * guarda como si tuviera las hojas { ver, agregar, editar, eliminar }.
 */
export const hijosDe = (nodo: NodoPermiso): NodoPermiso[] | undefined => {
  if (nodo.hijos?.length) return nodo.hijos;
  if (nodo.acciones?.length) {
    return [
      { id: "ver", label: "Ver" },
      ...nodo.acciones.map((a) => ({ id: a, label: NOMBRE_ACCION[a] })),
    ];
  }
  return undefined;
};

/** Convierte el JSON guardado a objeto, tolerando que llegue como texto. */
export const comoObjeto = (permisos: unknown): Permisos | null => {
  if (!permisos) return null;
  if (typeof permisos === "string") {
    try {
      return JSON.parse(permisos) as Permisos;
    } catch {
      return null;
    }
  }
  return typeof permisos === "object" ? (permisos as Permisos) : null;
};

/** ¿Hay algún true en cualquier rama de este valor? */
const algunoActivo = (valor: unknown): boolean => {
  if (typeof valor === "boolean") return valor;
  if (valor && typeof valor === "object") {
    return Object.values(valor as Permisos).some(algunoActivo);
  }
  return false;
};

/** Recorre unos permisos que ya tienen decidido lo heredado. */
const accesoEn = (arbol: Permisos, ruta: string[]): boolean => {
  let actual: unknown = arbol;
  for (const clave of ruta) {
    if (typeof actual === "boolean") return actual; // rama cortada más arriba
    if (!actual || typeof actual !== "object") return false;
    const nodo = actual as Permisos;
    // Una acción exige también poder entrar a la pestaña
    if (esAccion(clave) && nodo.ver === false) return false;
    const siguiente = nodo[clave];
    if (siguiente === undefined) return true; // sin configurar = permitido
    actual = siguiente;
  }
  // La pestaña con acciones se "ve" según su casilla `ver`
  if (actual && typeof actual === "object" && "ver" in (actual as Permisos)) {
    return (actual as Permisos).ver !== false;
  }
  return algunoActivo(actual);
};

/**
 * ¿Tiene acceso a esta ruta del catálogo?
 *
 *   tieneAcceso(p, "gestion_estudiantes", "faltas")            → puede entrar
 *   tieneAcceso(p, "gestion_estudiantes", "faltas", "agregar") → puede agregar
 *
 * Una clave ausente cuenta como permitida: así una pestaña nueva no deja
 * fuera a quien ya tenía sus permisos guardados de antes. Al guardar desde el
 * panel se escribe el objeto completo, y a partir de ahí solo entra lo marcado.
 */
export const tieneAcceso = (permisos: unknown, ...ruta: string[]): boolean => {
  const obj = comoObjeto(permisos);
  if (!obj) return false;
  if (obj.all === true) return true; // super administrador

  const [modulo, pestana, accion] = ruta;
  if (esAccion(accion)) {
    if (SOLO_SI_SE_MARCA.some(([m, p, a]) => m === modulo && p === pestana && a === accion)
        && !marcadaAProposito(obj, modulo, pestana, accion)) return false;
    const requisito = ACCION_REQUIERE[accion];
    if (requisito && !tieneAcceso(obj, modulo, pestana, requisito)) return false;
  }

  return accesoEn(conHeredados(obj), ruta);
};

/** Objeto con todo el catálogo en true: lo que recibe un administrador nuevo. */
export const permisosCompletos = (nodos: NodoPermiso[] = CATALOGO_PERMISOS): Permisos => {
  const salida: Permisos = {};
  for (const nodo of nodos) {
    const hijos = hijosDe(nodo);
    salida[nodo.id] = hijos ? permisosCompletos(hijos) : true;
  }
  return salida;
};

/** Rama entera en false. */
export const apagar = (nodos: NodoPermiso[]): Permisos => {
  const salida: Permisos = {};
  for (const nodo of nodos) {
    const hijos = hijosDe(nodo);
    salida[nodo.id] = hijos ? apagar(hijos) : false;
  }
  return salida;
};

/** Sin `ver` no hay acciones: se apagan para no dejar un permiso escondido. */
const coherente = (nodo: NodoPermiso, valor: Permisos): Permisos => {
  if (!nodo.acciones?.length || valor.ver !== false) return valor;
  const salida = { ...valor };
  for (const a of nodo.acciones) salida[a] = false;
  return salida;
};

/**
 * Completa lo guardado con el catálogo actual. Respeta lo que ya estaba
 * decidido y da por activado lo que nunca se configuró. Una pestaña guardada
 * como `true` de antes de existir las acciones las conserva todas.
 */
export const normalizar = (
  permisos: unknown,
  nodos: NodoPermiso[] = CATALOGO_PERMISOS
): Permisos => {
  const guardados = comoObjeto(permisos) ?? {};
  const raiz = nodos === CATALOGO_PERMISOS;
  const obj = raiz ? conHeredados(guardados) : guardados;
  const todo = obj.all === true;
  const salida: Permisos = {};

  for (const nodo of nodos) {
    const guardado = todo ? true : obj[nodo.id];
    const hijos = hijosDe(nodo);

    if (!hijos) {
      salida[nodo.id] = guardado === undefined ? true : guardado === true;
      continue;
    }

    // Una rama guardada como booleano se propaga entera a sus hijos
    if (guardado === false) {
      salida[nodo.id] = apagar(hijos);
    } else if (guardado === true || guardado === undefined) {
      salida[nodo.id] = permisosCompletos(hijos);
    } else {
      salida[nodo.id] = coherente(nodo, normalizar(guardado, hijos));
    }
  }

  if (raiz && !todo) {
    for (const [modulo, pestana, accion] of SOLO_SI_SE_MARCA) {
      const pestanas = salida[modulo] as Permisos;
      pestanas[pestana] = {
        ...(pestanas[pestana] as Permisos),
        [accion]: tieneAcceso(guardados, modulo, pestana, accion),
      };
    }
  }
  return salida;
};

/**
 * Marca o desmarca un nodo. Al desmarcar un apartado se desmarcan sus
 * pestañas, y al marcarlo se vuelven a marcar todas: es lo que espera quien
 * usa la casilla del título para abrir o cerrar un módulo completo.
 *
 * En una pestaña con acciones: marcar una acción marca también `ver` (no se
 * puede agregar en una pestaña que no se ve), y quitar `ver` quita las
 * acciones. Igual con la que necesita otra (ACCION_REQUIERE): van juntas.
 */
export const establecer = (
  permisos: Permisos,
  ruta: string[],
  valor: boolean,
  nodos: NodoPermiso[] = CATALOGO_PERMISOS
): Permisos => {
  const [clave, ...resto] = ruta;
  const nodo = nodos.find((n) => n.id === clave);
  if (!nodo) return permisos;
  const hijos = hijosDe(nodo);

  if (resto.length === 0) {
    return {
      ...permisos,
      [clave]: hijos ? (valor ? permisosCompletos(hijos) : apagar(hijos)) : valor,
    };
  }

  const actual = comoObjeto(permisos[clave]) ?? permisosCompletos(hijos ?? []);

  if (nodo.acciones?.length && resto.length === 1) {
    const [hoja] = resto;
    let siguiente: Permisos = { ...actual, [hoja]: valor };
    if (hoja === "ver" && !valor) siguiente = coherente(nodo, siguiente);
    if (hoja !== "ver" && valor) siguiente.ver = true;
    for (const [accion, requisito] of Object.entries(ACCION_REQUIERE)) {
      if (valor && hoja === accion) siguiente[requisito] = true;
      if (!valor && hoja === requisito && accion in siguiente) siguiente[accion] = false;
    }
    return { ...permisos, [clave]: siguiente };
  }

  return {
    ...permisos,
    [clave]: establecer(actual, resto, valor, hijos ?? []),
  };
};

/** Cuántas casillas de una rama están activas, para el contador del panel. */
export const contarCasillas = (
  permisos: Permisos,
  ruta: string[]
): { activas: number; total: number } => {
  let actual: unknown = permisos;
  for (const clave of ruta) {
    if (!actual || typeof actual !== "object") return { activas: 0, total: 0 };
    actual = (actual as Permisos)[clave];
  }

  const hojas: boolean[] = [];
  const recorrer = (v: unknown) => {
    if (typeof v === "boolean") hojas.push(v);
    else if (v && typeof v === "object") Object.values(v as Permisos).forEach(recorrer);
  };
  recorrer(actual);

  return { activas: hojas.filter(Boolean).length, total: hojas.length };
};

/** Estado visual de una casilla con hijos: todo, nada o a medias. */
export const estadoCasilla = (
  permisos: Permisos,
  ruta: string[]
): "todo" | "nada" | "parcial" => {
  let actual: unknown = permisos;
  for (const clave of ruta) {
    if (!actual || typeof actual !== "object") return "nada";
    actual = (actual as Permisos)[clave];
  }
  if (typeof actual === "boolean") return actual ? "todo" : "nada";
  if (!actual || typeof actual !== "object") return "nada";

  const hojas: boolean[] = [];
  const recorrer = (v: unknown) => {
    if (typeof v === "boolean") hojas.push(v);
    else if (v && typeof v === "object") Object.values(v as Permisos).forEach(recorrer);
  };
  recorrer(actual);

  if (hojas.every(Boolean)) return "todo";
  if (hojas.every((h) => !h)) return "nada";
  return "parcial";
};
