import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { CreatePersonaRequest } from '../../../api/generated/model/create-persona-request';
import { PersonaPageResponse } from '../../../api/generated/model/persona-page-response';
import { PersonaResponse } from '../../../api/generated/model/persona-response';
import { PersonasService } from '../../../api/generated/api/personas.service';
import { BuscarPersonasRequestParams } from '../../../api/generated/api/personas.serviceInterface';
import { ResumenDePersonaResponse } from '../../../api/generated/model/resumen-de-persona-response';
import { UpdatePersonaRequest } from '../../../api/generated/model/update-persona-request';

/** Filtro por ciclo de vida de la ficha. Los tres valores son los del contrato. */
export type FiltroEstadoPersona = 'ACTIVO' | 'INACTIVO' | 'TODOS';

/**
 * Filtro por perfil clinico.
 *
 * <p>Es la consulta que hace operativa la separacion Persona/Paciente: "dame las que ya son
 * pacientes" y "dame las que todavia no" son dos preguntas distintas, y las dos se hacen en el
 * mostrador.
 */
export type FiltroPerfil = 'CON_PERFIL' | 'SIN_PERFIL' | 'TODOS';

/** Filtro por actividades vigentes hoy (clases, pases, abonos). Independiente del perfil. */
export type FiltroActividad = 'CON_ACTIVIDAD' | 'SIN_ACTIVIDAD' | 'TODOS';

/**
 * Unico punto de la feature `person` que toca el cliente generado (M07, AKINE-03.01).
 *
 * <p>Mismo criterio que `OfferingApi`: la pantalla depende de esta clase y de los tipos del
 * contrato, nunca de {@link PersonasService} directo. Si una regeneracion del cliente cambia un
 * nombre, lo que hay que corregir es <b>este archivo</b> y no diez lugares repartidos entre la
 * plantilla y su spec.
 *
 * <h2>Lo que esta fachada NO tiene, y es lo importante</h2>
 *
 * <p><b>No hay ningun metodo que cree una persona con perfil clinico de una sola vez.</b> No es
 * una omision: el contrato tampoco lo ofrece, y por el mismo motivo. Dar de alta a alguien y
 * convertirlo en paciente son dos operaciones separadas —RF-M07-010— y esta capa no las junta en
 * una comodidad que despues alguien llame desde una inscripcion a una clase de pilates.
 *
 * <p>Tampoco traduce errores —eso es `models/person-errors.ts`— ni guarda estado.
 *
 * <p><b>Ningun metodo recibe `organizationId`.</b> El tenant sale del contexto validado del
 * request y el backend lo resuelve solo: no hay ningun lugar en la URL donde el cliente pueda
 * afirmar una pertenencia. Es la diferencia con `OfferingApi`, que si recibe `consultorioId`
 * porque las ofertas cuelgan de una sede.
 */
@Injectable({ providedIn: 'root' })
export class PersonApi {
  private readonly api = inject(PersonasService);

  /**
   * Busca en el padron. Un unico `texto` cubre documento, apellido, nombre y telefono.
   *
   * <p>`texto` vacio viaja como `undefined` y no como `''`: el cliente generado omite el
   * parametro y el backend distingue "sin filtro" de "filtra por la cadena vacia". Misma
   * decision que el catalogo clinico y que las ofertas.
   */
  buscar(filtros: {
    readonly texto?: string;
    readonly estado: FiltroEstadoPersona;
    readonly perfil: FiltroPerfil;
    /** Sin él, indistinto. */
    readonly actividad?: FiltroActividad;
    /** Con o sin historia clinica (13/11/2026). Sin el, indistinto. */
    readonly historia?: BuscarPersonasRequestParams['historia'];
    readonly pagina: number;
    readonly tamano: number;
    /** Solo los pacientes de quien consulta en la sede del contexto ("Mis pacientes"). */
    readonly mios?: boolean;
    /** Orden pedido al servidor (DP-45). Sin el, por apellido y nombre. */
    readonly sort?: BuscarPersonasRequestParams['sort'];
  }): Observable<PersonaPageResponse> {
    const texto = filtros.texto?.trim();
    return this.api.buscarPersonas({
      q: texto === undefined || texto === '' ? undefined : texto,
      estado: filtros.estado,
      perfil: filtros.perfil,
      // `TODOS` no viaja: es el defecto del backend y la URL queda como antes del filtro.
      actividad: filtros.actividad === 'TODOS' ? undefined : filtros.actividad,
      historia: filtros.historia === 'TODOS' ? undefined : filtros.historia,
      mios: filtros.mios || undefined,
      page: filtros.pagina,
      size: filtros.tamano,
      sort: filtros.sort,
    });
  }

  ver(personaId: number): Observable<PersonaResponse> {
    return this.api.verPersona({ personaId });
  }

  /**
   * Alta de una PERSONA. Nunca de un paciente.
   *
   * <p>`confirmaPosibleDuplicado` es el reenvio despues de que el backend devolviera 409 con la
   * lista de candidatos: el operador ya los vio y declara que es otra persona. <b>No saltea el
   * documento repetido</b>, que es un invariante duro y no una advertencia.
   */
  crear(cuerpo: CreatePersonaRequest): Observable<PersonaResponse> {
    return this.api.crearPersona({ createPersonaRequest: cuerpo });
  }

  /** Edicion parcial: lo que no viaja, no se toca. Un campo ausente NO vacia el valor. */
  editar(personaId: number, cuerpo: UpdatePersonaRequest): Observable<PersonaResponse> {
    return this.api.editarPersona({ personaId, updatePersonaRequest: cuerpo });
  }

  /**
   * Activa el perfil clinico sobre una persona que ya existe.
   *
   * <p><b>Es idempotente y responde 200</b>, no 201: activar dos veces devuelve el perfil que ya
   * estaba. La pantalla no necesita distinguir "recien activado" de "ya lo estaba", y esa es
   * justamente la razon por la que el contrato lo resolvio asi.
   *
   * <p><b>Y no crea Historia Clinica.</b> La HC es M09, de un modulo que todavia no existe.
   */
  activarPerfil(personaId: number, motivo: string | undefined): Observable<PersonaResponse> {
    return this.api.activarPerfilPaciente({
      personaId,
      activarPerfilPacienteRequest: { motivo: motivo === '' ? undefined : motivo },
    });
  }

  /**
   * La ficha 360 (RF-M07-004, AKINE-03.02).
   *
   * <p><b>Es una sola peticion y no una por seccion.</b> El backend consolida lo que aporta cada
   * modulo —turnos, situacion economica, y lo que se agregue despues— y devuelve tambien lo que
   * <b>no</b> pudo aportar, en `seccionesOmitidas`, con el permiso que faltaba. Armar la ficha
   * desde la pantalla con N lecturas obligaria a que el frontend supiera con que permiso se lee
   * cada modulo, que es justamente lo que la etapa decidio no hacer: el permiso lo declara el
   * modulo que aporta la seccion.
   *
   * <p><b>No recorta ni interpreta la respuesta.</b> Distinguir "no hay datos" de "no podes ver
   * estos datos" es de la pantalla, y es la unica lectura de este metodo que no se puede
   * equivocar sin mentirle al operador.
   */
  resumen(personaId: number): Observable<ResumenDePersonaResponse> {
    return this.api.verResumenDePersona({ personaId });
  }

  /**
   * Baja logica de la ficha (RF-M07-005).
   *
   * <p><b>No borra nada</b> y no es reversible desde la interfaz: la persona se sigue leyendo, sus
   * turnos siguen existiendo, sus obligaciones se siguen debiendo y sus adjuntos se siguen
   * descargando. Lo que deja de admitir son operaciones nuevas.
   *
   * <p><b>Da de baja tambien el perfil de paciente vigente</b>, en la misma transaccion del
   * backend. El estado "persona cerrada, paciente vigente" no existe, y por eso la pantalla no
   * ofrece las dos bajas como pasos encadenados.
   *
   * <p>Devuelve la ficha como quedo —con su version nueva— y no un 204: quien la llama refresca
   * sin pedir otro GET.
   */
  darDeBaja(
    personaId: number,
    motivo: string,
    expectedVersion: number,
  ): Observable<PersonaResponse> {
    return this.api.darDeBajaPersona({
      personaId,
      bajaDePersonaRequest: { motivo, expectedVersion },
    });
  }

  /**
   * Baja del perfil clinico, dejando viva a la persona (RF-M07-005).
   *
   * <p>Es exactamente el estado que RN-M07-006 describe: alguien que sigue consumiendo servicios
   * no clinicos sin perfil clinico. <b>Es idempotente</b> y responde 200, asi que la pantalla no
   * necesita una rama para "ya no era paciente".
   *
   * <p><b>El motivo es obligatorio aca y opcional al activar</b>, y esa asimetria no es un
   * descuido del contrato: la operacion que restringe es la que alguien va a tener que justificar
   * despues.
   *
   * <p><b>No borra la historia clinica.</b> Igual que activar no la crea, esto no la borra.
   */
  darDeBajaPerfil(personaId: number, motivo: string): Observable<PersonaResponse> {
    return this.api.darDeBajaPerfilPaciente({
      personaId,
      bajaDePerfilPacienteRequest: { motivo },
    });
  }
}
