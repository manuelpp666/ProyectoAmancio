import { apiFetch, mensajeDeError, sesionCaducada } from "@/src/lib/api";

/**
 * Descarga un archivo de la API y lo guarda con ese nombre.
 *
 * Se pide con fetch en vez de abrirlo en otra pestaña: así, si el servidor lo
 * rechaza, quien lo pidió ve el motivo y no una página con texto técnico.
 * Lanza Error con un mensaje para enseñar.
 */
export const descargarArchivo = async (ruta: string, nombre: string): Promise<void> => {
  let res: Response;
  try {
    res = await apiFetch(ruta);
  } catch {
    throw new Error("No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.");
  }
  if (!res.ok) throw new Error(await mensajeDeError(res, "No se pudo generar el archivo."));

  let archivo: Blob;
  try {
    archivo = await res.blob();
  } catch {
    throw new Error("La descarga se cortó a la mitad. Inténtalo de nuevo.");
  }
  if (!archivo.size) throw new Error("El servidor devolvió un archivo vacío. Inténtalo de nuevo.");
  if (sesionCaducada()) return;

  const url = URL.createObjectURL(archivo);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  // Safari necesita que la dirección siga viva un momento tras el clic.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
