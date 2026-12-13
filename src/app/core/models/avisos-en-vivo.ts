import { Cobro } from '../../api/generated/model/cobro';
import { AvisoFlotante } from '../../shared/components/aviso-en-vivo/aviso-en-vivo';
import { hoyEnZona } from '../services/dia-de-la-sede';
import { medioEnPalabras } from './medios-de-cobro';

/** "Hoy a las 13:02", o con la fecha si fue otro dia. Vacio si el instante no se entiende. */
export function momentoEnPalabras(instante: string | undefined, zona: string, hoy: string): string {
  const cuando = new Date(instante ?? '');
  if (Number.isNaN(cuando.getTime())) {
    return '';
  }
  const hora = new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: zona || undefined,
  }).format(cuando);
  const fecha = hoyEnZona(zona, cuando);
  return fecha === hoy
    ? `Hoy a las ${hora}`
    : `${fecha.slice(8, 10)}/${fecha.slice(5, 7)} a las ${hora}`;
}

/** El aviso de los cobros que entraron en la ficha o en las cuentas de un paciente. */
export function avisoDeCobros(
  cobros: readonly Cobro[],
  importe: (cobro: Cobro) => string,
  zona: string,
  hoy: string,
): AvisoFlotante {
  if (cobros.length > 1) {
    return {
      titulo: `Entraron ${cobros.length} cobros nuevos`,
      detalle: 'La pantalla ya está actualizada.',
    };
  }
  const cobro = cobros[0];
  const medios = [...new Set((cobro.medios ?? []).map((m) => medioEnPalabras(m.medio)))];
  return {
    titulo: `Cobro nuevo: ${importe(cobro)}`,
    detalle: [momentoEnPalabras(cobro.cobradoEn, zona, hoy), medios.join(', ')]
      .filter(Boolean)
      .join(' · '),
  };
}
