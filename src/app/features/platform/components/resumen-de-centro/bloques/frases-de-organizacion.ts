import {
  ConfiguracionArca,
  ConfiguracionArcaEstadoEnum,
  InvitacionResponse,
  MembershipResponse,
  MembershipResponseEstadoEnum,
  OrganizationResponse,
  ConsultorioResponse,
} from '../../../../../api/generated';
import { ContenidoDelBloque, FraseDelResumen, ordenarFrases } from '../resumen-de-centro.model';

/**
 * Lo que se pudo leer del centro. Los datos son la lectura principal; lo demás es `null` cuando
 * esa lectura falló, y entonces su frase no va.
 */
export interface LecturaDeOrganizacion {
  readonly datos: OrganizationResponse;
  /** Nombre del centro en el listado, para el titular cuando no hay razón social. */
  readonly nombreDelCentro?: string | null;
  readonly administradores: readonly MembershipResponse[] | null;
  readonly invitaciones: readonly InvitacionResponse[] | null;
  readonly sedes: readonly ConsultorioResponse[] | null;
  readonly arca: ConfiguracionArca | null;
}

function lleno(texto: string | null | undefined): string | null {
  const limpio = texto?.trim();
  return limpio ? limpio : null;
}

/** "30-71234567-8" a partir de once dígitos con o sin guiones; si no encaja, el texto tal cual. */
export function cuitConGuiones(cuit: string): string {
  const digitos = cuit.replace(/\D/g, '');
  return digitos.length === 11 && /^[\d-]+$/.test(cuit.trim())
    ? `${digitos.slice(0, 2)}-${digitos.slice(2, 10)}-${digitos.slice(10)}`
    : cuit.trim();
}

function cantidad(n: number, singular: string, plural: string): string {
  if (n === 0) return singular === 'administrador' ? 'ningún administrador' : `ninguna ${singular}`;
  return n === 1 ? `1 ${singular}` : `${n} ${plural}`;
}

/** Arma el bloque Organización: razón social, CUIT, invitaciones sin aceptar, equipo y ARCA. */
export function contenidoDeOrganizacion(lectura: LecturaDeOrganizacion): ContenidoDelBloque {
  const { datos, administradores, invitaciones, sedes, arca } = lectura;
  const razonSocial = lleno(datos.legalName);
  const cuit = lleno(datos.taxId);
  const titular =
    razonSocial ?? lleno(datos.name) ?? lleno(lectura.nombreDelCentro) ?? 'Sin nombre';

  const avisos: FraseDelResumen[] = [];
  const normales: FraseDelResumen[] = [];

  const pendientes = invitaciones?.filter((i) => i.estado === 'PENDIENTE').length ?? 0;
  if (pendientes > 0) {
    avisos.push({
      texto:
        pendientes === 1
          ? 'Una invitación de administrador sin aceptar.'
          : `${pendientes} invitaciones de administrador sin aceptar.`,
      aviso: true,
    });
  }

  const faltan = [...(razonSocial ? [] : ['razón social']), ...(cuit ? [] : ['CUIT'])];
  if (faltan.length > 0) {
    avisos.push({ texto: `Falta completar ${faltan.join(' y ')}.`, aviso: true });
  }

  // ARCA sin configurar es aviso sólo si el centro factura solo: el back lo marca en
  // `facturarCobrosAutomaticamente`.
  if (arca) {
    const puntoDeVenta = arca.puntoVenta != null ? `, punto de venta ${arca.puntoVenta}` : '';
    switch (arca.estado) {
      case ConfiguracionArcaEstadoEnum.LISTA:
        normales.push({ texto: `ARCA configurado${puntoDeVenta}.` });
        break;
      case ConfiguracionArcaEstadoEnum.ESPERANDO_CERTIFICADO:
        normales.push({ texto: 'ARCA espera el certificado.' });
        break;
      case ConfiguracionArcaEstadoEnum.CERTIFICADO_VENCIDO:
        avisos.push({ texto: 'El certificado de ARCA está vencido.', aviso: true });
        break;
      default:
        if (arca.facturarCobrosAutomaticamente) {
          avisos.push({ texto: 'ARCA sin configurar.', aviso: true });
        } else {
          normales.push({ texto: 'ARCA sin configurar.' });
        }
    }
  }

  const admins = administradores?.filter((a) => a.estado === MembershipResponseEstadoEnum.ACTIVA);
  const sedesVigentes = sedes?.filter((s) => s.active !== false);
  const equipo = [
    ...(admins ? [cantidad(admins.length, 'administrador', 'administradores')] : []),
    ...(sedesVigentes ? [cantidad(sedesVigentes.length, 'sede', 'sedes')] : []),
  ];
  if (equipo.length > 0) {
    const texto = equipo.join(' y ');
    normales.unshift({ texto: `${texto.charAt(0).toUpperCase()}${texto.slice(1)}.` });
  }

  const cantidadDeAvisos = avisos.length;
  return {
    estado:
      cantidadDeAvisos > 0
        ? {
            texto: cantidadDeAvisos === 1 ? '1 pendiente' : `${cantidadDeAvisos} pendientes`,
            tono: 'suspendida',
          }
        : null,
    titular,
    bajada: cuit ? `CUIT ${cuitConGuiones(cuit)}` : null,
    frases: ordenarFrases([...avisos, ...normales]),
  };
}

/** Si hay invitaciones sin aceptar, el atajo lleva a la pestaña de administradores. */
export function hayInvitacionesPendientes(
  invitaciones: readonly InvitacionResponse[] | null,
): boolean {
  return invitaciones?.some((i) => i.estado === 'PENDIENTE') ?? false;
}
