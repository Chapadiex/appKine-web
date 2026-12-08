import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ConvenioResponse } from '../../../api/generated/model/convenio-response';
import { ConveniosYArancelesService } from '../../../api/generated/api/convenios-y-aranceles.service';
import { CreateConvenioRequest } from '../../../api/generated/model/create-convenio-request';
import { DeactivateContractingRequest } from '../../../api/generated/model/deactivate-contracting-request';
import { UpdateConvenioRequest } from '../../../api/generated/model/update-convenio-request';
import { FiltroEstado } from './contracting-api';

/**
 * Unico punto de las pantallas de convenios que toca el cliente generado (M16, AKINE-03.05).
 *
 * <h2>Por que va separada de {@link ContractingApi}</h2>
 *
 * <p>Lo anticipa el javadoc de aquella clase y sigue siendo la razon: <b>el convenio es de la
 * sede y el financiador es de la organizacion</b>. Las diez operaciones de aca cuelgan de
 * `/api/v1/consultorios/{consultorioId}/...` y todas necesitan ese id; ninguna de las ocho de
 * financiadores y planes lo lleva, porque el tenant sale del token. Meterlas en una sola fachada
 * habria obligado a pasar un `consultorioId` que la mitad de los metodos ignora, y ese parametro
 * ignorado es exactamente el que alguien termina pasando mal.
 *
 * <p>La separacion tambien es la que hace visible RN-M16-001 desde el codigo: dos sedes de la
 * misma organizacion pueden tener aranceles distintos para la misma practica bajo el mismo plan,
 * y eso es el caso normal de una cadena.
 *
 * <p><b>Lo que NO hace.</b> No traduce errores —eso es `models/contracting-errors.ts`—, no guarda
 * estado, y no decide que hacer cuando no hay arancel: eso es de la pantalla.
 *
 * <h2>El `consultorioId` entra por parametro y no se lee del contexto aca</h2>
 *
 * <p>Podria inyectar `TenantContextStore` y sacarlo solo, y seria peor: un servicio que lee el
 * contexto por su cuenta esconde la dependencia y vuelve intestable cada llamada. Ademas la sede
 * de la ruta es lo que el backend usa para <b>autorizar</b> —no la del token—, asi que dejarla
 * explicita en cada firma es coherente con lo que realmente decide el permiso.
 */
@Injectable({ providedIn: 'root' })
export class ConveniosApi {
  private readonly api = inject(ConveniosYArancelesService);

  /**
   * El convenio del plan (contrato 0.187.0): sus aranceles son lo que paga la obra social por cada
   * práctica, en todas las sedes. 404 si el plan todavía no tiene precios.
   */
  convenioDelPlan(financiadorId: number, planId: number): Observable<ConvenioResponse> {
    return this.api.getConvenioDelPlan({ financiadorId, planId });
  }

  /** Devuelve el convenio del plan y lo crea si falta. Exige convenio:manage. */
  asegurarConvenioDelPlan(financiadorId: number, planId: number): Observable<ConvenioResponse> {
    return this.api.asegurarConvenioDelPlan({ financiadorId, planId });
  }

  /**
   * Convenios de una sede, ordenados por nombre.
   *
   * <p><b>`estado` filtra el ciclo de vida y `fecha` NO filtra nada</b>: es el dia contra el que
   * el backend calcula `vigente`. Un convenio activo con la vigencia vencida se devuelve igual,
   * con `vigente = false`, y es justamente lo que hace falta para explicar por que una prestacion
   * de marzo se liquido distinto que una de octubre. Filtrar por vigencia en el servidor dejaria
   * a la grilla sin poder mostrar esa fila.
   *
   * <p>Sin `estado`, el backend trae solo los ACTIVOS.
   */
  listarConvenios(
    consultorioId: number,
    filtros: { readonly estado?: FiltroEstado; readonly fecha?: string } = {},
  ): Observable<ConvenioResponse[]> {
    return this.api.listConvenios({
      consultorioId,
      estado: filtros.estado,
      fecha: filtros.fecha,
    });
  }

  /**
   * Un convenio, con su `vigente` calculado contra `fecha`.
   *
   * <p>Un convenio <b>INACTIVO se lee con 200 y no con 404</b>: lo que ya se liquido bajo el
   * tiene que seguir siendo explicable (§38). La pantalla que lo abra tiene que estar preparada
   * para mostrar una ficha dada de baja, no para tratarla como inexistente.
   */
  obtenerConvenio(
    consultorioId: number,
    convenioId: number,
    fecha?: string,
  ): Observable<ConvenioResponse> {
    return this.api.getConvenio({ consultorioId, convenioId, fecha });
  }

  /**
   * Da de alta un convenio en la sede.
   *
   * <p>El `planId` es <b>obligatorio</b> y tiene que ser del financiador declarado. No es
   * burocracia: es lo que hace que la resolucion del arancel tenga como mucho una candidata para
   * una fecha, sin necesidad de ninguna regla de prioridad. Un convenio "para todo el
   * financiador" seria una segunda candidata y obligaria a inventar un desempate.
   *
   * <p>Puede responder `409 convenio-solapado`: dos convenios de la misma
   * `(sede, financiador, plan)` no pueden pisarse en el tiempo (RN-M16-002).
   */
  crearConvenio(
    consultorioId: number,
    cuerpo: CreateConvenioRequest,
  ): Observable<ConvenioResponse> {
    return this.api.createConvenio({ consultorioId, createConvenioRequest: cuerpo });
  }

  /**
   * Edita un convenio, <b>o le cierra la vigencia</b>.
   *
   * <p>Son la misma escritura, y esa es la mitad que la pantalla no puede aplanar: cerrar la
   * vigencia es mandar `vigenciaHasta` por acá (RF-M16-003), y el convenio queda <b>ACTIVO y
   * consultable</b>. Dar de baja es {@link darDeBajaConvenio}, exige motivo y no tiene vuelta
   * atras.
   *
   * <p>Mover la vigencia puede producir `409 convenio-solapado`, igual que el alta: estirar el
   * fin de un convenio hasta pisar al siguiente es exactamente lo que RN-M16-002 prohibe.
   *
   * <p>Ni el codigo, ni el financiador, ni el plan estan en el cuerpo: son la identidad del
   * convenio y lo que ya se liquido bajo el los referencia.
   */
  editarConvenio(
    consultorioId: number,
    convenioId: number,
    cuerpo: UpdateConvenioRequest,
  ): Observable<ConvenioResponse> {
    return this.api.updateConvenio({ consultorioId, convenioId, updateConvenioRequest: cuerpo });
  }

  /**
   * Baja logica del convenio, con motivo obligatorio.
   *
   * <p><b>No cascadea a sus aranceles y no se bloquea por tenerlos</b>: dejan de resolver porque
   * su convenio dejo de resolver, y el numero queda en la auditoria. Lo ya liquidado sigue
   * explicandose con su copia congelada — RN-M16-003 prohibe recalcular historicos.
   *
   * <p>Libera el codigo <b>y el periodo</b> para un convenio nuevo de la misma sede: el
   * no-solapamiento solo mira los activos.
   */
  darDeBajaConvenio(
    consultorioId: number,
    convenioId: number,
    cuerpo: DeactivateContractingRequest,
  ): Observable<unknown> {
    return this.api.deactivateConvenio({
      consultorioId,
      convenioId,
      deactivateContractingRequest: cuerpo,
    });
  }
}
