/** Un punto WGS84. */
export interface Punto {
  readonly latitud: number;
  readonly longitud: number;
}

const RADIO_TIERRA_KM = 6371;

function radianes(grados: number): number {
  return (grados * Math.PI) / 180;
}

/**
 * Distancia en línea recta (haversine) entre dos puntos, en kilómetros. No es la distancia por
 * calle: sirve para ordenar sedes de una misma ciudad, no para estimar el viaje.
 */
export function distanciaKm(a: Punto, b: Punto): number {
  const dLat = radianes(b.latitud - a.latitud);
  const dLon = radianes(b.longitud - a.longitud);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radianes(a.latitud)) * Math.cos(radianes(b.latitud)) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "a 800 m", "a 2,3 km", "a 15 km". */
export function textoDistancia(km: number): string {
  // Hasta 950 m en metros redondeados a la centena; desde ahí "a 1,0 km" (nunca "a 1000 m").
  if (km < 0.95) {
    return `a ${Math.max(100, Math.round(km * 10) * 100)} m`;
  }
  const valor = km < 10 ? km.toFixed(1).replace('.', ',') : String(Math.round(km));
  return `a ${valor} km`;
}

/**
 * Enlace para llegar a la sede: abre la app de mapas del teléfono (o Google Maps en la
 * computadora). Con coordenadas va al punto exacto; sin ellas, busca la dirección.
 */
export function enlaceComoLlegar(destino: Punto | null, direccion: string | null): string | null {
  if (destino) {
    return `https://www.google.com/maps/dir/?api=1&destination=${destino.latitud},${destino.longitud}`;
  }
  if (direccion) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}`;
  }
  return null;
}
