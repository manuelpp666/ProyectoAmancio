/**
 * Enlaces de YouTube que escribe el administrador (los manuales de usuario del
 * login). Se aceptan solo direcciones de YouTube con https: el enlace acaba en
 * un `href` de la página pública, y algo como `javascript:...` ahí sería una
 * puerta abierta. El backend vuelve a comprobarlo al guardar
 * (pagina_principal/router.py); esto es para avisar al momento.
 */

const HOSTS_YOUTUBE = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

export const ENLACE_MAX = 500;

/** Devuelve el enlace listo para usar, o null si no es de YouTube. */
export function enlaceYoutube(texto: string | null | undefined): string | null {
  const limpio = (texto ?? "").trim();
  if (!limpio || limpio.length > ENLACE_MAX) return null;
  // Quien copia de la barra a veces se deja el «https://».
  const conEsquema = /^[a-z][a-z0-9+.-]*:/i.test(limpio) ? limpio : `https://${limpio}`;
  let url: URL;
  try {
    url = new URL(conEsquema);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port || /\s/.test(limpio)) return null;
  if (!HOSTS_YOUTUBE.has(url.hostname.toLowerCase())) return null;
  url.protocol = "https:";
  return url.toString();
}

/** Mensaje para el administrador, o null si el valor sirve (vacío también sirve). */
export function errorDeEnlaceYoutube(texto: string | null | undefined): string | null {
  const limpio = (texto ?? "").trim();
  if (!limpio) return null;
  if (limpio.length > ENLACE_MAX) return `El enlace es demasiado largo (máximo ${ENLACE_MAX} caracteres).`;
  return enlaceYoutube(limpio)
    ? null
    : "Pega un enlace de YouTube, por ejemplo https://www.youtube.com/watch?v=… o https://youtu.be/…";
}
