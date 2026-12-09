import { CobroDeSuscripcionResponse } from '../../../../../api/generated/model/cobro-de-suscripcion-response';
import { DebitoAutomaticoResponse } from '../../../../../api/generated/model/debito-automatico-response';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { formatearImporte } from '../../../../../shared/utils/importe-en-texto';
import { formatearFecha } from '../../../../../shared/utils/instantes';
import {
  MarcaDeEstado,
  diasRestantes,
  marcaDeCobro,
  marcaDeSuscripcion,
} from '../../../models/contratacion';
import {
  ContenidoDelBloque,
  EstadoDelBloque,
  FraseDelResumen,
  TonoDeEstado,
} from '../resumen-de-centro.model';

/** Lo que se pudo leer además de la fila; `null` = no existe o no se pudo leer (la frase no va). */
export interface DatosDeSuscripcion {
  readonly centro: PlatformOrganizationResponse;
  readonly debito: DebitoAutomaticoResponse | null;
  /** El último cobro no anulado. */
  readonly ultimoCobro: CobroDeSuscripcionResponse | null;
  /** `true` si se leyó el historial y no tiene ningún cobro vigente. */
  readonly sinCobros?: boolean;
  /** Cantidad de cargos en estado PENDIENTE; `null` si no se pudo leer. */
  readonly cargosPendientes: number | null;
  readonly ahora?: number;
}

const EN_DEUDA = ['EN_GRACIA', 'SOLO_LECTURA', 'SIN_ACCESO'];

/** `dd/mm` de una fecha o instante; vacío si no hay fecha. */
function corta(valor: string | undefined | null): string {
  return formatearFecha(valor).slice(0, 5);
}

function tonoDe(marca: MarcaDeEstado): TonoDeEstado {
  const tono = marca.clase.replace('marca-estado--', '');
  return tono === 'activa' || tono === 'info' || tono === 'suspendida' || tono === 'revocada'
    ? tono
    : 'neutra';
}

function aEstado(marca: MarcaDeEstado): EstadoDelBloque {
  return { texto: marca.texto, tono: tonoDe(marca) };
}

function enMeses(meses: number): string {
  return meses === 1 ? '1 mes' : `${meses} meses`;
}

function enDias(dias: number): string {
  return dias === 1 ? '1 día' : `${dias} días`;
}

function marcaDelCentro(centro: PlatformOrganizationResponse, vencida: boolean): MarcaDeEstado {
  const conControl =
    centro.status === 'ACTIVA' &&
    centro.situacionDeCobro !== undefined &&
    centro.situacionDeCobro !== 'SIN_CONTROL';
  return conControl
    ? marcaDeCobro(centro.situacionDeCobro)
    : marcaDeSuscripcion(centro.status, vencida);
}

/** Titular, bajada y estado según el momento de la suscripción. */
function cabecera(
  centro: PlatformOrganizationResponse,
  ahora: number | undefined,
): Pick<ContenidoDelBloque, 'titular' | 'bajada' | 'estado' | 'frases'> {
  const avisos: FraseDelResumen[] = [];
  if (centro.status === 'PRUEBA') {
    const dias = diasRestantes(centro.pruebaHasta, ahora);
    if (dias !== null && dias <= 0) {
      return {
        titular: `La prueba venció el ${formatearFecha(centro.pruebaHasta)}`,
        bajada: null,
        estado: aEstado(marcaDeSuscripcion('PRUEBA', true)),
        frases: avisos,
      };
    }
    return {
      titular:
        dias === null
          ? 'En prueba'
          : dias === 1
            ? 'Prueba: termina mañana'
            : `Prueba: quedan ${dias} días`,
      bajada: centro.pruebaHasta ? `hasta el ${formatearFecha(centro.pruebaHasta)}` : null,
      estado: aEstado(marcaDeSuscripcion('PRUEBA', false)),
      frases: avisos,
    };
  }

  const estado = aEstado(marcaDelCentro(centro, false));
  if (centro.status === 'SUSPENDIDA' || centro.status === 'CANCELADA') {
    return { titular: estado.texto, bajada: null, estado, frases: avisos };
  }

  const hasta = formatearFecha(centro.pagadoHasta);
  const periodo = centro.mesesDelPeriodo ? ` · período de ${enMeses(centro.mesesDelPeriodo)}` : '';
  const bajada = hasta ? `el ${hasta}${periodo}` : null;
  const dias = diasRestantes(centro.pagadoHasta, ahora);

  if (centro.situacionDeCobro && EN_DEUDA.includes(centro.situacionDeCobro)) {
    if (centro.situacionDeCobro === 'EN_GRACIA' && centro.cierreEl) {
      avisos.push({ texto: `Pasa a solo lectura el ${corta(centro.cierreEl)}.`, aviso: true });
    } else if (centro.situacionDeCobro === 'SOLO_LECTURA') {
      avisos.push({ texto: 'Está en solo lectura por falta de pago.', aviso: true });
    } else if (centro.situacionDeCobro === 'SIN_ACCESO') {
      avisos.push({ texto: 'No puede entrar por falta de pago.', aviso: true });
    }
    return {
      titular: hasta ? `Venció el ${corta(centro.pagadoHasta)}` : estado.texto,
      bajada: null,
      estado,
      frases: avisos,
    };
  }
  if (dias === null) {
    return { titular: estado.texto, bajada: null, estado, frases: avisos };
  }
  const titular =
    dias < 0
      ? `Venció el ${corta(centro.pagadoHasta)}`
      : dias === 0
        ? 'Vence hoy'
        : dias === 1
          ? 'Vence mañana'
          : `Vence en ${enDias(dias)}`;
  return { titular, bajada, estado, frases: avisos };
}

function frasesDelDebito(
  centro: PlatformOrganizationResponse,
  debito: DebitoAutomaticoResponse | null,
): FraseDelResumen[] {
  const avisos: FraseDelResumen[] = [];
  // `conProblema`: el monto o la cancelación no se pudieron fijar en Mercado Pago (no es un rechazo).
  if (centro.debitoConProblema || debito?.conProblema) {
    avisos.push({
      texto: 'El débito automático tiene un problema en Mercado Pago.',
      aviso: true,
    });
  }
  if (debito?.ultimoCobroRechazado) {
    avisos.push({ texto: 'El último cobro del débito automático fue rechazado.', aviso: true });
  }
  if (avisos.length > 0) return avisos;
  const estado = centro.debitoAutomatico ?? debito?.estado;
  switch (estado) {
    case 'AUTORIZADO':
      return [{ texto: 'Paga con débito automático.' }];
    case 'PAUSADO':
      return [{ texto: 'El débito automático está pausado.', aviso: true }];
    case 'PENDIENTE':
      return [{ texto: 'El débito automático espera su autorización.' }];
    default:
      return [];
  }
}

function fraseDelUltimoCobro(
  cobro: CobroDeSuscripcionResponse | null,
  sinCobros: boolean,
): FraseDelResumen[] {
  if (sinCobros) return [{ texto: 'Todavía no tiene cobros registrados.' }];
  const fecha = corta(cobro?.registradoEn);
  if (!cobro || !fecha) return [];
  const monto = formatearImporte(cobro.total);
  return [{ texto: monto ? `Último cobro: $ ${monto} el ${fecha}.` : `Último cobro el ${fecha}.` }];
}

function fraseDeCargos(pendientes: number | null): FraseDelResumen[] {
  if (pendientes === null) return [];
  if (pendientes === 0) return [{ texto: 'No tiene cargos pendientes.' }];
  return [
    {
      texto:
        pendientes === 1 ? 'Tiene 1 cargo pendiente.' : `Tiene ${pendientes} cargos pendientes.`,
      aviso: true,
    },
  ];
}

/**
 * Contenido del bloque Suscripción. Los avisos van primero y como mucho tres frases (el bloque
 * recorta, acá se ordena por importancia). Lo que no se pudo leer no genera frase.
 */
export function contenidoDeSuscripcion(datos: DatosDeSuscripcion): ContenidoDelBloque {
  const { centro, debito, ultimoCobro, sinCobros, cargosPendientes, ahora } = datos;
  const { frases: avisos, ...resto } = cabecera(centro, ahora);
  const frases = [
    ...avisos,
    ...frasesDelDebito(centro, debito),
    ...fraseDelUltimoCobro(ultimoCobro, sinCobros === true),
    ...fraseDeCargos(cargosPendientes),
  ];
  return {
    ...resto,
    frases: [...frases.filter((f) => f.aviso), ...frases.filter((f) => !f.aviso)].slice(0, 3),
  };
}
