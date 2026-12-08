import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Agenda } from '../../../api/generated/model/agenda';
import { CoberturaResponse } from '../../../api/generated/model/cobertura-response';
import { CoberturasDelPacienteService } from '../../../api/generated/api/coberturas-del-paciente.service';
import { AgendaService } from '../../../api/generated/api/agenda.service';
import { EventoDeTurno } from '../../../api/generated/model/evento-de-turno';
import { HabilitacionesResponse } from '../../../api/generated/model/habilitaciones-response';
import {
  OfertaResponse,
  OfertaResponseModalidadEnum,
} from '../../../api/generated/model/oferta-response';
import { PersonaPageResponse } from '../../../api/generated/model/persona-page-response';
import { PersonasService } from '../../../api/generated/api/personas.service';
import { EventoDeRecepcion } from '../../../api/generated/model/evento-de-recepcion';
import { Recepcion } from '../../../api/generated/model/recepcion';
import { Cobro } from '../../../api/generated/model/cobro';
import { CobrosService } from '../../../api/generated/api/cobros.service';
import { MedioDeCobroMedioEnum } from '../../../api/generated/model/medio-de-cobro';
import { RecepcionService } from '../../../api/generated/api/recepcion.service';
import { ServiciosYOfertasService } from '../../../api/generated/api/servicios-y-ofertas.service';
import { Turno } from '../../../api/generated/model/turno';
import { AgendaDelDia } from '../../../api/generated/model/agenda-del-dia';
import { CancelarTurno } from '../../../api/generated/model/cancelar-turno';
import { AgendaOperativa } from '../../../api/generated/model/agenda-operativa';
import { AltaEnListaDeEspera } from '../../../api/generated/model/alta-en-lista-de-espera';
import { BuscarDisponibilidadDeTurnos } from '../../../api/generated/model/buscar-disponibilidad-de-turnos';
import { ContextoDeAgenda } from '../../../api/generated/model/contexto-de-agenda';
import { CreateExcepcionRequest } from '../../../api/generated/model/create-excepcion-request';
import { CreatePersonaRequest } from '../../../api/generated/model/create-persona-request';
import { DisponibilidadDeTurnos } from '../../../api/generated/model/disponibilidad-de-turnos';
import { DisponibilidadService } from '../../../api/generated/api/disponibilidad.service';
import { EntradaDeListaDeEspera } from '../../../api/generated/model/entrada-de-lista-de-espera';
import { ExcepcionResponse } from '../../../api/generated/model/excepcion-response';
import { ExcepcionesDeDisponibilidadService } from '../../../api/generated/api/excepciones-de-disponibilidad.service';
import { ImpactoDisponibilidadResponse } from '../../../api/generated/model/impacto-disponibilidad-response';
import { ListaDeEsperaPage } from '../../../api/generated/model/lista-de-espera-page';
import { ListaDeEsperaService } from '../../../api/generated/api/lista-de-espera.service';
import { PersonaResponse } from '../../../api/generated/model/persona-response';
import { RecursoLibre } from '../../../api/generated/model/recurso-libre';
import { ReservarTurno } from '../../../api/generated/model/reservar-turno';
import { TurnosDePersona } from '../../../api/generated/model/turnos-de-persona';
import { ValidacionDeHorario } from '../../../api/generated/model/validacion-de-horario';
import { ValidarHorarioDeTurno } from '../../../api/generated/model/validar-horario-de-turno';
import { AgendaUnificadaService } from '../../../api/generated/api/agenda-unificada.service';
import { EventoDeAgenda } from '../../../api/generated/model/evento-de-agenda';
import { TurnoDelDia } from '../../../api/generated/model/turno-del-dia';
import { TurnosService } from '../../../api/generated/api/turnos.service';
import { TurnosDeSede } from '../../../api/generated/model/turnos-de-sede';
import { TrasladarTurno } from '../../../api/generated/model/trasladar-turno';
import { TrasladoDeTurno } from '../../../api/generated/model/traslado-de-turno';
import { CancelarTurnosEnLote } from '../../../api/generated/model/cancelar-turnos-en-lote';
import { CancelacionEnLote } from '../../../api/generated/model/cancelacion-en-lote';
import { ReasignarTurnosEnLote } from '../../../api/generated/model/reasignar-turnos-en-lote';
import { ReasignacionEnLote } from '../../../api/generated/model/reasignacion-en-lote';
import { PoliticaDeAgenda } from '../../../api/generated/model/politica-de-agenda';

/**
 * Unico punto de la feature `scheduling` que toca el cliente generado (M12/M13, AKINE-05.01 a E-4).
 *
 * <p>Mismo criterio que `PersonApi` y `OfferingApi`: las pantallas dependen de esta clase y de los
 * tipos del contrato, nunca de los servicios generados directo.
 *
 * <h2>Por que esta fachada habla con cuatro servicios generados y no con uno</h2>
 *
 * <p>La agenda necesita cuatro cosas que viven en tags distintos del contrato: los slots
 * (`Agenda`), la reserva (`Turnos`), que ofertas tiene la sede y quien esta habilitado a
 * prestarlas (`Servicios y ofertas`) y a quien se le reserva (`Personas`).
 *
 * <p><b>No importa `OfferingApi` ni `PersonApi`</b>, y es deliberado: un feature no importa de
 * otro (AGENT.md 4.5). Lo que se comparte es el <b>cliente generado</b>, que es de todos. Dos
 * fachadas llamando al mismo servicio generado no es duplicacion de dominio: es cada feature
 * declarando que parte del contrato consume.
 *
 * <h2>El ciclo de vida del turno (AKINE-05.03)</h2>
 *
 * <p>Las cuatro transiciones y el historial entraron con 05.03. Las tres que mutan estado llevan
 * `expectedVersion`: la version que devolvio la <b>ultima lectura</b> del turno. Si otro operador
 * lo toco entre medio el backend rechaza con 409 en vez de pisarlo, y quien llama tiene que releer
 * —de ahi que todas devuelvan el {@link Turno} entero, con su version nueva—.
 *
 * <h2>La recepcion del dia (M13, AKINE-05.04)</h2>
 *
 * <p>El contrato <b>0.23.0</b> agrego lo que 0.21.0 no tenia: <b>leer turnos</b>.
 * {@link turnosDelDia} lista los de una sede en un dia con el paciente ya resuelto, y
 * {@link verTurno} lee uno solo. Las dos devuelven {@link TurnoDelDia}, que <b>si trae la
 * `version`</b>.
 *
 * <h2>La recepcion con maquina propia (M13, AKINE E-4, DP-16)</h2>
 *
 * <p>Desde el contrato <b>0.63.0</b> la llegada, la validacion, la espera y el llamado son de la
 * entidad `Recepcion` (`RecepcionService`), no del turno: el turno vuelve a ser solo la reserva.
 * Los `POST`/`DELETE /turnos/{id}/llegada` y el `EN_ESPERA` del turno quedaron deprecados y
 * <b>esta fachada ya no los expone</b>. Las transiciones de recepcion llevan la `version` de la
 * <b>recepcion</b>, que no es la del turno.
 *
 * <p>Esta fachada no traduce errores —eso es `models/agenda-errors.ts`— ni guarda estado.
 */
@Injectable({ providedIn: 'root' })
export class SchedulingApi {
  private readonly agenda = inject(AgendaService);
  private readonly agendaUnificada = inject(AgendaUnificadaService);
  private readonly turnos = inject(TurnosService);
  private readonly recepcion = inject(RecepcionService);
  private readonly cobros = inject(CobrosService);
  private readonly ofertas = inject(ServiciosYOfertasService);
  private readonly personas = inject(PersonasService);
  private readonly coberturas = inject(CoberturasDelPacienteService);
  private readonly disponibilidad = inject(DisponibilidadService);
  private readonly espera = inject(ListaDeEsperaService);
  private readonly excepciones = inject(ExcepcionesDeDisponibilidadService);

  /**
   * Slots de una oferta entre dos fechas locales de la sede.
   *
   * <p>`hasta` es <b>exclusivo</b> y la ventana no puede pasar de 62 dias: pedir mas devuelve 400
   * `ventana-demasiado-amplia` con `maxDays`, que la pantalla usa para recortar sola.
   *
   * <p>Un slot devuelto <b>no es una reserva</b>. Entre esta lectura y la escritura puede entrar
   * otro: la exclusion real la hace {@link reservar}.
   */
  buscarAgenda(
    consultorioId: number,
    ofertaId: number,
    ventana: { readonly desde: string; readonly hasta: string; readonly profesionalId?: number },
  ): Observable<Agenda> {
    return this.agenda.buscarAgenda({
      consultorioId,
      ofertaId,
      desde: ventana.desde,
      hasta: ventana.hasta,
      profesionalId: ventana.profesionalId,
    });
  }

  /**
   * Toma un slot.
   *
   * <p>`idempotencyKey` es lo que hace que el doble click no cree dos turnos: el mismo intento
   * reintentado devuelve <b>200 con el turno ya creado</b> en vez de un segundo 201. Reusarla con
   * otro contenido es 409 `idempotency-key-conflict`, que es un bug del cliente y no del usuario.
   *
   * <p>El servidor revalida todo y elige el espacio: pedirlo desde aca seria una promesa que dos
   * busquedas concurrentes rompen.
   */
  reservar(
    consultorioId: number,
    ofertaId: number,
    cuerpo: {
      readonly inicio: string;
      readonly personaId: number;
      readonly profesionalId?: number;
      readonly coberturaId?: number;
      readonly idempotencyKey: string;
    } & Partial<ReservarTurno>,
  ): Observable<Turno> {
    return this.turnos.reservar({ consultorioId, ofertaId, reservarTurno: cuerpo });
  }

  // -------------------------------------------------------------------------------------
  // Flujo unico de turnos: el motor de disponibilidad y lo que necesita el formulario
  // -------------------------------------------------------------------------------------

  /** Los proximos horarios libres de una prestacion. Con `limite: 1` es el primer disponible. */
  buscarHorarios(
    consultorioId: number,
    criterios: BuscarDisponibilidadDeTurnos,
  ): Observable<DisponibilidadDeTurnos> {
    return this.disponibilidad.buscarDisponibilidadDeTurnos({
      consultorioId,
      buscarDisponibilidadDeTurnos: criterios,
    });
  }

  /** Si un horario puntual se puede reservar y, si no, por que y que hay en su lugar. */
  validarHorario(
    consultorioId: number,
    pedido: ValidarHorarioDeTurno,
  ): Observable<ValidacionDeHorario> {
    return this.disponibilidad.validarHorarioDeTurno({
      consultorioId,
      validarHorarioDeTurno: pedido,
    });
  }

  /** Quien puede atender esa prestacion en la sede. Sin oferta, todos los profesionales de la sede. */
  profesionales(consultorioId: number, ofertaId?: number): Observable<RecursoLibre[]> {
    return this.disponibilidad.profesionalesParaTurnos({ consultorioId, ofertaId });
  }

  /** Los casos activos de la persona con sus planes y las sesiones que les quedan. */
  contextoDePersona(consultorioId: number, personaId: number): Observable<ContextoDeAgenda> {
    return this.disponibilidad.contextoDeAgendaDePersona({ consultorioId, personaId });
  }

  agendaOperativa(
    consultorioId: number,
    filtro: {
      readonly desde: string;
      readonly hasta: string;
      readonly profesionalId?: number;
      readonly ofertaId?: number;
      readonly espacioId?: number;
      readonly incluirCancelados?: boolean;
      readonly estado?: string[];
      readonly personaId?: number;
    },
  ): Observable<AgendaOperativa> {
    return this.disponibilidad.agendaOperativa({ consultorioId, ...filtro });
  }

  turnosDePersona(
    consultorioId: number,
    personaId: number,
    filtro: { readonly soloFuturos?: boolean; readonly page?: number; readonly size?: number } = {},
  ): Observable<TurnosDePersona> {
    return this.turnos.listarTurnosDePersona({ consultorioId, personaId, ...filtro });
  }

  asociarContexto(
    consultorioId: number,
    turnoId: number,
    cuerpo: {
      readonly casoId?: number;
      readonly planId?: number;
      readonly expectedVersion: number;
    },
  ): Observable<Turno> {
    return this.turnos.asociarContextoDeTurno({
      consultorioId,
      turnoId,
      asociarContextoDeTurno: cuerpo,
    });
  }

  verPersona(personaId: number): Observable<PersonaResponse> {
    return this.personas.verPersona({ personaId });
  }

  /** El alta del paciente nuevo son dos pasos en el contrato: la persona y su perfil de paciente. */
  crearPersona(datos: CreatePersonaRequest): Observable<PersonaResponse> {
    return this.personas.crearPersona({ createPersonaRequest: datos });
  }

  activarPerfilDePaciente(personaId: number): Observable<PersonaResponse> {
    return this.personas.activarPerfilPaciente({
      personaId,
      activarPerfilPacienteRequest: { motivo: 'Alta desde la reserva de un turno' },
    });
  }

  // -------------------------------------------------------------------------------------
  // Lista de espera
  // -------------------------------------------------------------------------------------

  anotarEnEspera(
    consultorioId: number,
    alta: AltaEnListaDeEspera,
  ): Observable<EntradaDeListaDeEspera> {
    return this.espera.anotarEnListaDeEspera({ consultorioId, altaEnListaDeEspera: alta });
  }

  listarEspera(
    consultorioId: number,
    filtro: {
      readonly estado?: 'ACTIVA' | 'ASIGNADA' | 'DESCARTADA';
      readonly ofertaId?: number;
      readonly personaId?: number;
      readonly page?: number;
      readonly size?: number;
    },
  ): Observable<ListaDeEsperaPage> {
    return this.espera.listarListaDeEspera({ consultorioId, ...filtro });
  }

  coincidenciasEnEspera(
    consultorioId: number,
    criterio: {
      readonly turnoId?: number;
      readonly ofertaId?: number;
      readonly inicio?: string;
      readonly profesionalId?: number;
    },
  ): Observable<EntradaDeListaDeEspera[]> {
    return this.espera.coincidenciasEnListaDeEspera({ consultorioId, ...criterio });
  }

  asignarDesdeEspera(
    consultorioId: number,
    entradaId: number,
    cuerpo: {
      readonly inicio: string;
      readonly profesionalId?: number;
      readonly espacioId?: number;
      readonly expectedVersion: number;
    },
  ): Observable<EntradaDeListaDeEspera> {
    return this.espera.asignarDesdeListaDeEspera({
      consultorioId,
      entradaId,
      asignarDesdeListaDeEspera: cuerpo,
    });
  }

  descartarDeEspera(
    consultorioId: number,
    entradaId: number,
    cuerpo: { readonly motivo?: string; readonly expectedVersion: number },
  ): Observable<EntradaDeListaDeEspera> {
    return this.espera.descartarDeListaDeEspera({
      consultorioId,
      entradaId,
      descartarDeListaDeEspera: cuerpo,
    });
  }

  // -------------------------------------------------------------------------------------
  // Bloqueo de agenda (TURNO.md §22): un cierre de disponibilidad visto desde los turnos
  // -------------------------------------------------------------------------------------

  /**
   * Que turnos dejaria afuera el cierre, sin cargarlo: no guarda, no toma locks y no audita.
   *
   * <p>Exige `agenda:excepciones`. La cuenta es la completa aunque `turnos` venga recortada a 50, y
   * se evalua desde hoy hasta `evaluadoHasta`, a lo sumo noventa dias.
   */
  simularImpactoDeBloqueo(
    consultorioId: number,
    cierre: CreateExcepcionRequest,
  ): Observable<ImpactoDisponibilidadResponse> {
    return this.excepciones.simularImpactoAltaExcepcion({
      consultorioId,
      createExcepcionRequest: cierre,
    });
  }

  /**
   * Carga el cierre. Sin `confirmaTurnosAfectados`, si deja turnos afuera responde 409
   * `bloqueo-con-turnos-afectados` y no guarda nada.
   *
   * <p>`fechaHasta` es <b>exclusiva</b> y omitir `membershipId` es <b>sede entera</b>. Es idempotente
   * sin clave: el mismo pedido responde 200 con la fila que ya existe.
   */
  crearBloqueo(
    consultorioId: number,
    cierre: CreateExcepcionRequest,
  ): Observable<ExcepcionResponse> {
    return this.excepciones.createExcepcion({ consultorioId, createExcepcionRequest: cierre });
  }

  /**
   * Las coberturas que se pueden elegir al reservar: financiadas, activas y vigentes el dia del
   * turno.
   *
   * <p>Es el mismo filtro con el que el backend valida `coberturaId` —fuera de el responde 404—,
   * aplicado sobre `vigente`, que el servidor calcula contra `fecha`. Particular no se ofrece: es
   * la ausencia de plan financiado y no una cobertura que se elija.
   */
  coberturasElegibles(personaId: number, fecha: string): Observable<CoberturaResponse[]> {
    return this.coberturas
      .listCoberturasDePaciente({ personaId, estado: 'ACTIVA', fecha })
      .pipe(map((lista) => lista.filter((c) => c.vigente === true && c.tipo !== 'PARTICULAR')));
  }

  /**
   * Confirma la reserva. Es idempotente: confirmar dos veces devuelve 200 sin cambiar nada.
   *
   * <p><b>Es la unica transicion sin `expectedVersion`</b>, y por eso es tambien la unica que se
   * puede ofrecer cuando la pantalla no conoce la version del turno. Confirmar es un estado de la
   * RESERVA: no dice nada del cobro ni de que el paciente haya llegado.
   */
  confirmar(consultorioId: number, turnoId: number): Observable<Turno> {
    return this.turnos.confirmarTurno({ consultorioId, turnoId });
  }

  /**
   * Cancela un turno futuro. <b>Libera el lugar</b> y no borra nada (RN-M12-002).
   *
   * <p>El motivo es <b>obligatorio</b> (DP-04) y la version tambien. No es idempotente: entre dos
   * cancelaciones el lugar pudo haber sido tomado por otro paciente, asi que la segunda no
   * contesta 200 en silencio.
   */
  cancelar(
    consultorioId: number,
    turnoId: number,
    cuerpo: {
      readonly motivo: string;
      readonly expectedVersion: number;
      readonly origen?: CancelarTurno['origen'];
    },
  ): Observable<Turno> {
    return this.turnos.cancelarTurno({
      consultorioId,
      turnoId,
      cancelarTurno: {
        motivo: cuerpo.motivo,
        expectedVersion: cuerpo.expectedVersion,
        origen: cuerpo.origen,
      },
    });
  }

  /**
   * Mueve el turno a otro horario. <b>Es el mismo turno</b>: conserva id, paciente e historial.
   *
   * <p>No cancela uno y crea otro, entre otras cosas porque la Sesion de M14 cuelga del `turnoId`
   * y ese vinculo se cortaria. `inicio` tiene que ser un instante que <b>devolvio la agenda</b>:
   * el servidor revalida el destino entero bajo el mismo lock de sede que usa una reserva.
   *
   * <p>`profesionalId` puede ser <b>otro</b>: mover el turno porque el profesional se ausento es
   * el caso mas frecuente. Un turno confirmado vuelve a `RESERVADO`.
   */
  reprogramar(
    consultorioId: number,
    turnoId: number,
    cuerpo: {
      readonly inicio: string;
      readonly motivo: string;
      readonly expectedVersion: number;
      readonly profesionalId?: number;
      readonly espacioId?: number;
    },
  ): Observable<Turno> {
    return this.turnos.reprogramarTurno({
      consultorioId,
      turnoId,
      reprogramarTurno: {
        inicio: cuerpo.inicio,
        motivo: cuerpo.motivo,
        expectedVersion: cuerpo.expectedVersion,
        profesionalId: cuerpo.profesionalId,
        espacioId: cuerpo.espacioId,
      },
    });
  }

  /**
   * Lleva el turno a otra sede (contrato 0.154.0). <b>No es reprogramar</b>: `consultorio_id` no se
   * actualiza, asi que el servidor cancela el original y reserva uno nuevo con `turnoOrigenId`, en
   * una sola transaccion. Exige `turno:manage` en las dos sedes.
   */
  trasladar(
    consultorioId: number,
    turnoId: number,
    cuerpo: TrasladarTurno,
  ): Observable<TrasladoDeTurno> {
    return this.turnos.trasladarTurno({ consultorioId, turnoId, trasladarTurno: cuerpo });
  }

  /** Notas administrativas del turno, nunca clinicas. Vacio las borra. */
  actualizarObservaciones(
    consultorioId: number,
    turnoId: number,
    cuerpo: { readonly observaciones: string; readonly expectedVersion: number },
  ): Observable<Turno> {
    const texto = cuerpo.observaciones.trim();
    return this.turnos.actualizarObservacionesDeTurno({
      consultorioId,
      turnoId,
      actualizarObservacionesDeTurno: {
        observaciones: texto === '' ? undefined : texto,
        expectedVersion: cuerpo.expectedVersion,
      },
    });
  }

  /**
   * Cancela varios turnos con el mismo motivo. Cada item corre en su propia transaccion: un rechazo
   * no deshace los demas y vuelve con el `problemType` que habria recibido solo.
   */
  cancelarEnLote(
    consultorioId: number,
    cuerpo: CancelarTurnosEnLote,
  ): Observable<CancelacionEnLote> {
    return this.turnos.cancelarTurnosEnLote({ consultorioId, cancelarTurnosEnLote: cuerpo });
  }

  /**
   * Pasa varios turnos a otro profesional sin cambiar la hora (RQ-CAL-01). `profesionalesDestino` va
   * en orden de preferencia: cada turno queda con el primero que tiene lugar. Uno sin lugar con ninguno
   * vuelve `SIN_LUGAR` y no se toca.
   */
  reasignarEnLote(
    consultorioId: number,
    cuerpo: ReasignarTurnosEnLote,
  ): Observable<ReasignacionEnLote> {
    return this.turnos.reasignarTurnosEnLote({ consultorioId, reasignarTurnosEnLote: cuerpo });
  }

  /** Cuantos sobreturnos admite la sede por horario. Sin `maxSobreturnosPorFranja` no hay tope. */
  politicaDeAgenda(consultorioId: number): Observable<PoliticaDeAgenda> {
    return this.turnos.verPoliticaDeAgenda({ consultorioId });
  }

  /**
   * Registra que el paciente no vino. <b>NO libera el lugar</b>: la hora se consumio igual.
   *
   * <p>Es la diferencia con cancelar, y es la razon por la que son dos operaciones distintas.
   * Solo se registra <b>despues</b> de la hora del turno: una ausencia anticipada es una
   * cancelacion.
   *
   * <p><b>El motivo es opcional aca</b> —el contrato solo exige `expectedVersion`—, asi que el
   * panel que la confirma tiene que declararlo opcional o el boton no hace nada.
   */
  registrarAusencia(
    consultorioId: number,
    turnoId: number,
    cuerpo: {
      readonly expectedVersion: number;
      readonly motivo?: string;
      readonly consumeSesionDelPlan?: boolean;
    },
  ): Observable<Turno> {
    return this.turnos.registrarAusencia({
      consultorioId,
      turnoId,
      registrarAusencia: {
        expectedVersion: cuerpo.expectedVersion,
        motivo: cuerpo.motivo === '' ? undefined : cuerpo.motivo,
        consumeSesionDelPlan: cuerpo.consumeSesionDelPlan,
      },
    });
  }

  /**
   * Todas las transiciones del turno, de la mas vieja a la mas nueva (RF-M12-008).
   *
   * <p>Exige `turno:read` y no `turno:manage`: leer quien cancelo y por que es parte de mirar la
   * agenda, no de operarla. <b>No trae la version</b>: esa sale de {@link verTurno}.
   */
  historial(consultorioId: number, turnoId: number): Observable<readonly EventoDeTurno[]> {
    return this.turnos.historialTurno({ consultorioId, turnoId });
  }

  // -------------------------------------------------------------------------------------
  // Recepcion del dia (M13, AKINE-05.04)
  // -------------------------------------------------------------------------------------

  /**
   * Los turnos de la sede en un dia, del mas temprano al mas tarde (RF-M13-001).
   *
   * <p><b>Incluye los cancelados, con su motivo, y no hay que filtrarlos.</b> Es una decision
   * deliberada del backend y la razon por la que la respuesta trae `motivoCancelacion`: alguien
   * se presenta en el mostrador a un turno que se cancelo, y una lista que lo esconda deja a la
   * recepcion sin nada que decirle.
   *
   * <p>Cada fila llega con `personaNombre`, `documento` y `ofertaNombre` <b>ya resueltos</b>: no
   * hay ninguna consulta por fila que hacer. Y no trae <b>ningun dato clinico</b>, que tampoco hay
   * que ir a buscar a otro lado: la recepcion no es la pantalla de la atencion (DP-05).
   *
   * <p>`fecha` es la fecha <b>local de la sede</b> (`YYYY-MM-DD`); los instantes que vuelven son
   * UTC. Exige `turno:read` y no `turno:manage`: mirar quien viene hoy es leer la agenda.
   *
   * <p><b>La respuesta trae la zona horaria de la sede</b> y hay que usar esa para mostrar las
   * horas. Desde 0.24.0 viaja en el cuerpo —antes no, y la pantalla tenia que deducirla de una
   * segunda lectura sobre la agenda de la oferta del primer turno, que no existe en un dia
   * vacio—. Convertir con la zona del navegador corre la agenda entera y no falla: muestra otra
   * cosa.
   */
  turnosDelDia(consultorioId: number, fecha: string): Observable<AgendaDelDia> {
    return this.turnos.delDiaTurno({ consultorioId, fecha });
  }

  /**
   * Los turnos reservados de la sede que empiezan en `[desde, hasta)`, para el calendario semanal
   * (DP-45, contrato 0.148.0).
   *
   * <p>Las fechas son dias locales de la sede y `hasta` es <b>exclusivo</b>; el rango no puede
   * pasar de 42 dias (400 `validation-error`). Los cancelados no vienen. Igual que
   * {@link turnosDelDia}, la respuesta trae la zona de la sede y cada turno el nombre del
   * profesional. Exige `turno:read`.
   */
  turnosDeSede(consultorioId: number, desde: string, hasta: string): Observable<TurnosDeSede> {
    return this.turnos.listarTurnosDeSede({ consultorioId, desde, hasta });
  }

  /**
   * Las CLASES grupales que empiezan ese dia, de la agenda unificada (M12, RF-M12-013, 08.01).
   *
   * <p>La agenda unificada es una union discriminada por `tipo` (`TURNO` o `CLASE`); los turnos ya
   * los trae {@link turnosDelDia} con su recepcion, asi que de aca solo se toman las clases. El id
   * no es unico entre tipos: una clase 7 y un turno 7 conviven. Exige `turno:read`. Las clases no
   * exponen participantes.
   */
  clasesDelDia(
    consultorioId: number,
    fecha: string,
  ): Observable<{ readonly timezone: string; readonly clases: readonly EventoDeAgenda[] }> {
    return this.agendaUnificada.delDiaAgendaUnificada({ consultorioId, fecha }).pipe(
      map((agenda) => ({
        timezone: agenda.timezone ?? '',
        clases: (agenda.eventos ?? []).filter((evento) => evento.tipo === 'CLASE'),
      })),
    );
  }

  /**
   * Un turno solo, con la misma forma que una fila del dia.
   *
   * <p>La pantalla lo usa para <b>corregir una fila sola</b> cuando una operacion choca contra un
   * 409: releer el dia entero por un turno le mueve la lista bajo el dedo a quien esta atendiendo
   * a alguien. Devuelve la `version` vigente, que es lo que destraba el conflicto.
   */
  verTurno(consultorioId: number, turnoId: number): Observable<TurnoDelDia> {
    return this.turnos.verTurno({ consultorioId, turnoId });
  }

  // -------------------------------------------------------------------------------------
  // Recepcion con maquina propia (M13, AKINE E-4, DP-16)
  // -------------------------------------------------------------------------------------

  /**
   * Check-in: abre la recepcion del turno en `LLEGO` (RF-M13-002). <b>Sin cuerpo</b> — la hora la
   * pone el servidor, que es lo que la hace la hora REAL de llegada.
   *
   * <p><b>Es idempotente</b>: con una recepcion abierta devuelve 200 con esa misma, sin mover la
   * hora. El doble click del mostrador es el caso normal, no un error.
   *
   * <p><b>No cambia el estado del turno</b> (DP-16): la reserva sigue `RESERVADO` o `CONFIRMADO`.
   * Lo que si avanza es la `version` del turno —para que una cancelacion que leyo el turno antes
   * de la llegada se rechace—, asi que quien tenga la version del turno en memoria tiene que
   * releerla despues de esta llamada.
   *
   * <p>409 `turno-transicion-no-permitida` si el turno esta cancelado o ausente.
   */
  registrarLlegada(consultorioId: number, turnoId: number): Observable<Recepcion> {
    return this.recepcion.registrarLlegadaRecepcion({ consultorioId, turnoId });
  }

  /**
   * Cobra lo que le toca pagar al paciente por este turno, desde el panel del turno: el precio
   * particular o el coseguro que calculo la recepcion. Es un anticipo puro atado al turno —sin
   * imputaciones y con `anticipo = total`—, la misma forma que el prepago de la recepcion: al
   * cerrar la sesion se imputa solo a la deuda del paciente. La clave de idempotencia la arma
   * quien llama, una por intento, para que un doble click no cobre dos veces.
   */
  cobrarTurno(
    consultorioId: number,
    cuerpo: {
      readonly personaId: number;
      readonly turnoId: number;
      readonly importe: number;
      readonly moneda?: string;
      readonly medio: MedioDeCobroMedioEnum;
      readonly referencia?: string;
      readonly idempotencyKey: string;
    },
  ): Observable<Cobro> {
    return this.cobros.registrarCobro({
      consultorioId,
      registrarCobro: {
        personaId: cuerpo.personaId,
        turnoId: cuerpo.turnoId,
        total: cuerpo.importe,
        anticipo: cuerpo.importe,
        imputaciones: [],
        moneda: cuerpo.moneda,
        medios: [
          {
            medio: cuerpo.medio,
            importe: cuerpo.importe,
            ...(cuerpo.referencia ? { referencia: cuerpo.referencia } : {}),
          },
        ],
        idempotencyKey: cuerpo.idempotencyKey,
      },
    });
  }

  /**
   * Valida cobertura y documentacion (RF-M13-003/004). <b>El servidor decide</b> si queda
   * `VALIDADA` u `OBSERVADA`: no se manda el resultado.
   *
   * <p>Una observacion <b>no es un error</b>: responde 200 y la recepcion puede pasar a espera
   * igual o seguir como Particular. Sin `coberturaId` el servidor usa la primera aplicable.
   */
  validarRecepcion(
    consultorioId: number,
    turnoId: number,
    cuerpo: { readonly expectedVersion: number; readonly coberturaId?: number },
  ): Observable<Recepcion> {
    return this.recepcion.validarRecepcion({
      consultorioId,
      turnoId,
      validarRecepcion: {
        expectedVersion: cuerpo.expectedVersion,
        coberturaId: cuerpo.coberturaId,
      },
    });
  }

  /**
   * Continua como Particular (RF-M13-005). El motivo es <b>obligatorio</b>: es una decision del
   * operador. No modifica la cobertura maestra del paciente (RN-M13-004).
   */
  atenderComoParticular(
    consultorioId: number,
    turnoId: number,
    cuerpo: { readonly expectedVersion: number; readonly motivo: string },
  ): Observable<Recepcion> {
    return this.recepcion.atenderComoParticular({
      consultorioId,
      turnoId,
      atenderComoParticular: { expectedVersion: cuerpo.expectedVersion, motivo: cuerpo.motivo },
    });
  }

  /**
   * Pasa a la sala de espera una recepcion `VALIDADA` u `OBSERVADA`.
   *
   * <p>Si el centro cobra antes de atender y falta el cobro, responde 409 `cobro-previo-pendiente`
   * (con `importeSugerido` y `moneda`). `motivoSinCobro` es la excepcion que autoriza quien
   * administra la sede (contrato 0.202.0).
   */
  pasarAEspera(
    consultorioId: number,
    turnoId: number,
    expectedVersion: number,
    motivoSinCobro?: string,
  ): Observable<Recepcion> {
    return this.recepcion.pasarAEsperaRecepcion({
      consultorioId,
      turnoId,
      pasarAEspera:
        motivoSinCobro === undefined ? { expectedVersion } : { expectedVersion, motivoSinCobro },
    });
  }

  /**
   * Llama a quien esta en espera. <b>No abre la Sesion</b>, y `LLAMADA` no es "atendido": son dos
   * actos de dos personas (DP-05).
   */
  llamar(consultorioId: number, turnoId: number, expectedVersion: number): Observable<Recepcion> {
    return this.recepcion.llamarRecepcion({
      consultorioId,
      turnoId,
      transicionDeRecepcion: { expectedVersion },
    });
  }

  /**
   * Anula un check-in hecho por error. La recepcion queda `ANULADA` como historia y la llegada
   * deja de valer. <b>No es idempotente</b>: anular sin recepcion abierta responde 409
   * `recepcion-transicion-no-permitida`.
   */
  anularRecepcion(
    consultorioId: number,
    turnoId: number,
    cuerpo: { readonly expectedVersion: number; readonly motivo?: string },
  ): Observable<Recepcion> {
    return this.recepcion.anularRecepcion({
      consultorioId,
      turnoId,
      anularRecepcion: {
        expectedVersion: cuerpo.expectedVersion,
        motivo: cuerpo.motivo === '' ? undefined : cuerpo.motivo,
      },
    });
  }

  /**
   * Registra que la persona se retiro sin ser atendida (U-21). Desde `LLEGO` o `EN_ESPERA`, con
   * motivo <b>obligatorio</b>. La recepcion queda `RETIRADO`, terminal, y sigue siendo la vigente:
   * la llegada vale. El turno no cambia.
   */
  retirarRecepcion(
    consultorioId: number,
    turnoId: number,
    cuerpo: { readonly expectedVersion: number; readonly motivo: string },
  ): Observable<Recepcion> {
    return this.recepcion.retirarRecepcion({
      consultorioId,
      turnoId,
      retirarRecepcion: { expectedVersion: cuerpo.expectedVersion, motivo: cuerpo.motivo },
    });
  }

  /** Historial de la recepcion del turno: llegada, validacion, espera, retiro, anulacion. */
  historialRecepcion(
    consultorioId: number,
    turnoId: number,
  ): Observable<readonly EventoDeRecepcion[]> {
    return this.recepcion.historialRecepcion({ consultorioId, turnoId });
  }

  /**
   * Las practicas ACTIVAS de la sede: lo unico que se reserva como turno (turno por practica,
   * contrato 0.222.0). Una oferta individual es una practica de la sede: el backend garantiza
   * `INDIVIDUAL` ⇔ `practicaId` (V83). Las grupales son clases y se programan aparte, asi que no
   * entran.
   */
  ofertasAgendables(consultorioId: number): Observable<readonly OfertaResponse[]> {
    return this.ofertas
      .listOfertas({ consultorioId, estado: 'ACTIVO' })
      .pipe(
        map((ofertas) =>
          ofertas.filter((oferta) => oferta.modalidad !== OfertaResponseModalidadEnum.GRUPAL),
        ),
      );
  }

  /**
   * Cambia la practica del turno antes de que se cierre su atencion (recepcion, 0.222.0). El
   * horario no cambia; la cuenta del turno se recalcula con el arancel de la practica nueva.
   */
  cambiarPractica(
    consultorioId: number,
    turnoId: number,
    cuerpo: { readonly ofertaId: number; readonly expectedVersion: number },
  ): Observable<Turno> {
    return this.turnos.cambiarPracticaDeTurno({
      consultorioId,
      turnoId,
      cambiarPracticaDeTurno: { ...cuerpo },
    });
  }

  /**
   * Habilitaciones de la oferta. Alimenta el selector de profesional con <b>nombres</b>.
   *
   * <p>Sin esto el filtro pediria un id a mano, que nadie sabe, y el conflicto
   * `recurso-ocupado` no podria ofrecer "elegi otro profesional" con una lista real.
   */
  habilitaciones(consultorioId: number, ofertaId: number): Observable<HabilitacionesResponse> {
    return this.ofertas.getHabilitaciones({ consultorioId, ofertaId });
  }

  /**
   * Busca personas del padron para elegir a quien se le reserva.
   *
   * <p><b>Sin filtrar por perfil de paciente.</b> Podria filtrarse a `CON_PERFIL` y evitar el 409,
   * pero eso esconderia el caso real: la persona esta en el padron, vino a atenderse y todavia no
   * tiene perfil clinico. El backend responde `persona-sin-perfil-paciente` y la pantalla ofrece
   * activarlo, que es la accion que resuelve el problema del mostrador.
   */
  buscarPersonas(texto: string): Observable<PersonaPageResponse> {
    const q = texto.trim();
    return this.personas.buscarPersonas({
      q: q === '' ? undefined : q,
      estado: 'ACTIVO',
      perfil: 'TODOS',
      page: 0,
      size: 10,
    });
  }
}
