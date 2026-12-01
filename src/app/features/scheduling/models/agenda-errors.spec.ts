import { AkineHttpError, ProblemDetail } from '../../../core/interceptors/error.interceptor';

import {
  conflictoEnOtraSede,
  detalleDelConflicto,
  nombreDeSede,
  recortarVentana,
  traducirErrorAgenda,
  traducirErrorRecepcion,
  turnosDelRechazo,
} from './agenda-errors';

/**
 * Arma un cuerpo de Problem Details con extensiones.
 *
 * <p>El `ProblemDetail` del contrato no declara `maxDays`, `motivo`, `cupoTotal` ni `recurso`:
 * Spring las serializa como claves de primer nivel y el tipo generado no las conoce. Esta es
 * exactamente la forma que llega por el cable, y es la que `extension()` sabe leer.
 */
function cuerpo(datos: Record<string, unknown>): ProblemDetail {
  return datos as ProblemDetail;
}

/**
 * Spec del traductor de errores de agenda (M12, AKINE-05.01 y 05.02).
 *
 * <p>Cubre <b>lo unico que decide comportamiento</b>: que cada uno de los cinco conflictos llegue
 * a su propia accion, con el dato que esa accion necesita, y que la ventana se recorte sola.
 *
 * <p>Si esto se rompe, el sintoma no es un error visible: la pantalla muestra un cartel y el
 * operador queda sin salida, que es exactamente lo que el backend evito publicando cinco tipos en
 * vez de un `conflict` generico.
 */
describe('traducirErrorAgenda', () => {
  function conflicto(tipo: string, extras: Record<string, unknown> = {}): AkineHttpError {
    return new AkineHttpError(
      409,
      cuerpo({
        type: `https://akine.app/problems/${tipo}`,
        status: 409,
        detail: 'Rechazado por el servidor.',
        ...extras,
      }),
      false,
    );
  }

  it('el tope del plan sólo habla de pacientes con MAX_PACIENTES', () => {
    expect(
      traducirErrorAgenda(conflicto('plan-limit-exceeded', { limitCode: 'MAX_PACIENTES' })).causa,
    ).toBe('tope-de-pacientes');
    const otro = traducirErrorAgenda(conflicto('plan-limit-exceeded'));
    expect(otro.causa).toBe('tope-del-plan');
    expect(otro.mensaje).not.toContain('pacientes');
  });

  it('recurso-ocupado con una clase lo dice, y trae la clase y la sede (contrato 0.156.0)', () => {
    const traducido = traducirErrorAgenda(
      conflicto('recurso-ocupado', {
        recurso: 'profesional',
        conflictoTipo: 'CLASE',
        claseEnConflictoId: 55,
        conflictoConsultorioId: 8,
        conflictoInicio: '2030-03-04T13:00:00Z',
        conflictoFin: '2030-03-04T14:00:00Z',
      }),
    );

    expect(traducido.mensaje).toContain('clase');
    expect(traducido.mensaje).toContain('no admite sobreturno');
    expect(traducido.conflictoTipo).toBe('CLASE');
    expect(traducido.claseEnConflictoId).toBe(55);
    expect(traducido.conflictoConsultorioId).toBe(8);
    expect(conflictoEnOtraSede(traducido, 3)).toBe(true);
    expect(conflictoEnOtraSede(traducido, 8)).toBe(false);

    const hora = (instante: string): string => instante.slice(11, 16);
    expect(detalleDelConflicto(traducido, 3, () => 'Norte', hora)).toBe(
      'Clase en la sede Norte, 13:00 a 14:00',
    );
    // Sin nombre para otra sede no se supone nada: queda el detail del servidor.
    expect(detalleDelConflicto(traducido, 3, () => '', hora)).toBe('Rechazado por el servidor.');
    expect(detalleDelConflicto(traducido, 8, () => 'Norte', hora)).toBe(
      'Clase en la sede Norte, 13:00 a 14:00',
    );
  });

  it('0.158.0: la sede y si es la misma vienen del servidor, con el instructor si lo hay', () => {
    const traducido = traducirErrorAgenda(
      conflicto('recurso-ocupado', {
        recurso: 'profesional',
        conflictoTipo: 'TURNO',
        turnoEnConflictoId: 9,
        conflictoConsultorioId: 8,
        conflictoConsultorioNombre: 'Centro',
        conflictoMismaSede: true,
        conflictoInicio: '2030-03-04T13:00:00Z',
        conflictoFin: '2030-03-04T13:45:00Z',
      }),
    );
    const hora = (instante: string): string => instante.slice(11, 16);

    expect(traducido.mensaje).toContain('Ya hay otro turno');
    // La bandera del servidor manda sobre la comparacion de ids.
    expect(conflictoEnOtraSede(traducido, 3)).toBe(false);
    expect(detalleDelConflicto(traducido, 3, () => 'otro nombre', hora)).toBe(
      'Turno en la sede Centro, 13:00 a 13:45',
    );
  });

  it.each([
    ['BLOQUEO', 'agenda bloqueada', 'Agenda bloqueada en la sede Norte, 10:00 a 12:00'],
    ['AUSENCIA', 'ausencia registrada', 'Ausencia registrada en la sede Norte, 10:00 a 12:00'],
    ['CIERRE_DE_SEDE', 'sede está cerrada', 'Sede cerrada (Norte), 10:00 a 12:00'],
    ['DISPONIBILIDAD', 'dos lugares', 'Horario de atención en la sede Norte, 10:00 a 12:00'],
  ])(
    'slot-no-disponible por %s dice la causa, no "se fue mientras mirabas"',
    (tipo, texto, linea) => {
      const traducido = traducirErrorAgenda(
        conflicto('slot-no-disponible', {
          motivo: 'cerrado',
          conflictoTipo: tipo,
          conflictoConsultorioNombre: 'Norte',
          conflictoMismaSede: false,
          conflictoInicio: '2030-03-04T10:00:00Z',
          conflictoFin: '2030-03-04T12:00:00Z',
        }),
      );

      expect(traducido.causa).toBe('slot-no-disponible');
      expect(traducido.mensaje).toContain(texto);
      expect(
        detalleDelConflicto(
          traducido,
          3,
          () => '',
          (i) => i.slice(11, 16),
        ),
      ).toBe(linea);
    },
  );

  it('un turno sin intervalo ni sede cae al detail; los nombres de sede salen de los contextos', () => {
    const turno = traducirErrorAgenda(conflicto('recurso-ocupado', { conflictoTipo: 'TURNO' }));
    expect(turno.mensaje).toContain('Ya hay otro turno');
    expect(
      detalleDelConflicto(
        turno,
        3,
        () => '',
        (i) => i,
      ),
    ).toBe('Rechazado por el servidor.');
    expect(
      detalleDelConflicto(
        traducirErrorAgenda(conflicto('slot-completo')),
        3,
        () => '',
        (i) => i,
      ),
    ).toBe('');
    expect(nombreDeSede([{ consultorioId: 8, consultorioName: 'Norte' }], 8)).toBe('Norte');
    expect(nombreDeSede([], 8)).toBe('');
  });

  it('slot-no-disponible manda a recargar la agenda y trae el motivo', () => {
    const traducido = traducirErrorAgenda(
      conflicto('slot-no-disponible', { motivo: 'el profesional dejo de atender ese día' }),
    );

    expect(traducido.causa).toBe('slot-no-disponible');
    expect(traducido.accion).toBe('recargar-agenda');
    expect(traducido.motivo).toBe('el profesional dejo de atender ese día');
  });

  it('slot-completo NO manda a recargar: ofrece el siguiente, y trae el cupo total', () => {
    const traducido = traducirErrorAgenda(conflicto('slot-completo', { cupoTotal: 4 }));

    expect(traducido.causa).toBe('slot-completo');
    // Recargar mostraria el mismo horario lleno: el hueco existe, lo que se agoto es el cupo.
    expect(traducido.accion).toBe('ofrecer-siguiente');
    expect(traducido.cupoTotal).toBe(4);
  });

  it('recurso-ocupado manda a elegir otro horario o profesional, y dice cual recurso', () => {
    const traducido = traducirErrorAgenda(conflicto('recurso-ocupado', { recurso: 'profesional' }));

    expect(traducido.causa).toBe('recurso-ocupado');
    expect(traducido.accion).toBe('elegir-otro');
    expect(traducido.recurso).toBe('profesional');
  });

  it('un box ocupado no sugiere otro profesional, que no lo resolveria', () => {
    const conBox = traducirErrorAgenda(conflicto('recurso-ocupado', { recurso: 'espacio' }));
    const conProfesional = traducirErrorAgenda(
      conflicto('recurso-ocupado', { recurso: 'profesional' }),
    );

    expect(conBox.mensaje).toContain('otro box');
    expect(conBox.mensaje).not.toContain('profesional');
    expect(conProfesional.mensaje).toContain('otro profesional');
  });

  it('persona-sin-perfil-paciente manda a activar el perfil, no a la agenda', () => {
    const traducido = traducirErrorAgenda(conflicto('persona-sin-perfil-paciente'));

    expect(traducido.causa).toBe('persona-sin-perfil-paciente');
    // No es un problema de agenda y por eso no se resuelve en la agenda.
    expect(traducido.accion).toBe('activar-perfil');
  });

  it('idempotency-key-conflict pide reintentar con clave nueva y no culpa al usuario', () => {
    const traducido = traducirErrorAgenda(conflicto('idempotency-key-conflict'));

    expect(traducido.causa).toBe('clave-reusada');
    expect(traducido.accion).toBe('reintentar-con-clave-nueva');
    expect(traducido.mensaje).toContain('no es un error tuyo');
  });

  /**
   * Los dos tipos del ciclo de vida (AKINE-05.03).
   *
   * <p>Estos nombres son <b>contrato</b>. Si el backend renombra `turno-con-atencion`, este
   * traductor cae en el `default`, la pantalla muestra el 409 generico y el operador vuelve a
   * quedar sin entender por que no puede cancelar un turno. El sintoma no es un test rojo ni un
   * error en consola: es un cartel inutil. Por eso los literales se fijan aca.
   */
  it('turno-transicion-no-permitida manda a releer el turno y trae el motivo', () => {
    const traducido = traducirErrorAgenda(
      conflicto('turno-transicion-no-permitida', { motivo: 'ya empezo y no se puede mover' }),
    );

    expect(traducido.causa).toBe('turno-transicion-no-permitida');
    // Releer el TURNO, no la agenda: lo que quedo viejo es la fila y su version.
    expect(traducido.accion).toBe('recargar-turno');
    expect(traducido.motivo).toBe('ya empezo y no se puede mover');
  });

  it('turno-con-atencion explica por que y manda a la atención, no a reintentar', () => {
    const traducido = traducirErrorAgenda(conflicto('turno-con-atencion'));

    expect(traducido.causa).toBe('turno-con-atencion');
    // Reintentar devuelve el mismo 409 para siempre: lo que hay que resolver es la Sesion.
    expect(traducido.accion).toBe('resolver-atencion');
    // El requisito era explicito: esto NO se muestra como "error inesperado".
    expect(traducido.mensaje).toContain('atención clínica registrada');
    expect(traducido.mensaje).toContain('no se puede cancelar, reprogramar ni marcar como ausente');
  });

  it('los siete conflictos publicados llevan a acciones propias, no a una bolsa comun', () => {
    const acciones = [
      'slot-no-disponible',
      'slot-completo',
      'recurso-ocupado',
      'persona-sin-perfil-paciente',
      'idempotency-key-conflict',
      'turno-transicion-no-permitida',
      'turno-con-atencion',
    ].map((tipo) => traducirErrorAgenda(conflicto(tipo)).accion);

    expect(new Set(acciones).size).toBe(acciones.length);
  });

  /**
   * DP-21: la version vieja llega como `concurrent-modification`, y la agenda no le da causa
   * propia: cae en `conflicto`, conserva el `detail` y manda a recargar, que es lo correcto.
   */
  it('la versión vieja llega como conflicto generico y conserva el mensaje del backend', () => {
    const traducido = traducirErrorAgenda(
      conflicto('concurrent-modification', {
        detail: 'El recurso fue modificado por otra operación. Vuelva a leerlo y reintente.',
      }),
    );

    expect(traducido.causa).toBe('conflicto');
    expect(traducido.mensaje).toContain('Vuelva a leerlo y reintente');
  });

  it('los cinco conflictos son cinco acciones distintas', () => {
    const acciones = [
      'slot-no-disponible',
      'slot-completo',
      'recurso-ocupado',
      'persona-sin-perfil-paciente',
      'idempotency-key-conflict',
    ].map((tipo) => traducirErrorAgenda(conflicto(tipo)).accion);

    // Es la afirmacion que sostiene toda la etapa: colapsar dos de estas acciones deja al
    // operador sin la salida de uno de los casos.
    expect(new Set(acciones).size).toBe(5);
  });

  it('ventana-demasiado-amplia trae maxDays para que la pantalla recorte sola', () => {
    const error = new AkineHttpError(
      400,
      cuerpo({
        type: 'https://akine.app/problems/ventana-demasiado-amplia',
        status: 400,
        detail: 'Ventana demasiado amplia.',
        maxDays: 62,
      }),
      false,
    );

    const traducido = traducirErrorAgenda(error);

    expect(traducido.causa).toBe('ventana-demasiado-amplia');
    expect(traducido.maxDias).toBe(62);
    expect(traducido.mensaje).toContain('62');
  });

  it('lee las extensiones también cuando llegan anidadas bajo properties', () => {
    const error = new AkineHttpError(
      409,
      cuerpo({
        type: 'https://akine.app/problems/slot-completo',
        status: 409,
        detail: 'Sin cupo.',
        properties: { cupoTotal: 3 },
      }),
      false,
    );

    // Spring las serializa en la raiz y el contrato las declara anidadas: hay que soportar las dos.
    expect(traducirErrorAgenda(error).cupoTotal).toBe(3);
  });

  it('los rechazos que NO son de agenda no ofrecen una acción de agenda', () => {
    // Cada uno lleva a otro lado, y ninguno se arregla recargando la grilla: sin contexto se
    // elige contexto, sin permiso no hay nada que el usuario pueda hacer solo, y la suscripcion
    // suspendida se resuelve en otra pantalla.
    const sinContexto = traducirErrorAgenda(
      new AkineHttpError(
        403,
        cuerpo({ type: 'https://akine.app/problems/missing-tenant-context', status: 403 }),
        false,
      ),
    );
    expect(sinContexto.causa).toBe('sin-contexto');
    expect(sinContexto.accion).toBe('elegir-contexto');

    const sinPermiso = traducirErrorAgenda(
      new AkineHttpError(
        403,
        cuerpo({ type: 'https://akine.app/problems/forbidden', status: 403 }),
        false,
      ),
    );
    expect(sinPermiso.causa).toBe('sin-permiso');
    expect(sinPermiso.accion).toBe('ninguna');

    const suspendida = traducirErrorAgenda(
      new AkineHttpError(
        409,
        cuerpo({ type: 'https://akine.app/problems/subscription-suspended', status: 409 }),
        false,
      ),
    );
    expect(suspendida.causa).toBe('suscripcion-suspendida');
    expect(suspendida.accion).toBe('ninguna');
  });

  it('la oferta de baja y la no agendable dicen lo mismo: no se puede agendar', () => {
    for (const tipo of ['oferta-inactiva', 'oferta-no-agendable']) {
      expect(traducirErrorAgenda(conflicto(tipo)).causa).toBe('oferta-no-agendable');
    }
  });

  it('el 404 manda a releer, y el 409 desconocido conserva el mensaje del backend', () => {
    const noEncontrado = traducirErrorAgenda(
      new AkineHttpError(
        404,
        cuerpo({ type: 'https://akine.app/problems/not-found', status: 404 }),
        false,
      ),
    );
    expect(noEncontrado.causa).toBe('no-encontrado');
    expect(noEncontrado.accion).toBe('recargar-agenda');

    // AGENT.md 8: el mensaje real del backend, no un generico que tira a la basura lo unico
    // accionable que trae la respuesta.
    const otro = traducirErrorAgenda(
      new AkineHttpError(
        409,
        cuerpo({
          type: 'https://akine.app/problems/conflict',
          status: 409,
          detail: 'Algo raro paso.',
        }),
        false,
      ),
    );
    expect(otro.causa).toBe('conflicto');
    expect(otro.mensaje).toBe('Algo raro paso.');
  });

  it('sin red y con rate limit no se inventa una acción', () => {
    const red = traducirErrorAgenda(new AkineHttpError(0, null, true));
    expect(red.causa).toBe('red');

    const conPlazo = traducirErrorAgenda(new AkineHttpError(429, null, false, 12));
    expect(conPlazo.causa).toBe('limite');
    expect(conPlazo.segundosDeEspera).toBe(12);

    // Sin `Retry-After` no se inventa un numero de segundos.
    const sinPlazo = traducirErrorAgenda(new AkineHttpError(429, null, false));
    expect(sinPlazo.segundosDeEspera).toBe(0);

    // Lo que no es un error HTTP tampoco se muestra crudo.
    expect(traducirErrorAgenda(new Error('boom')).causa).toBe('otro');
  });

  it('sin maxDays el mensaje no promete un recorte que no puede hacer', () => {
    const traducido = traducirErrorAgenda(conflicto('ventana-demasiado-amplia'));

    expect(traducido.maxDias).toBe(0);
    expect(traducido.mensaje).not.toContain('recortamos');
  });

  it('una extension con el tipo equivocado no se muestra cruda', () => {
    const traducido = traducirErrorAgenda(conflicto('slot-no-disponible', { motivo: 42 }));

    expect(traducido.motivo).toBe('');
  });
});

/**
 * Spec del traductor de la recepcion del dia (M13, AKINE-05.04).
 *
 * <p><b>Fija los nombres de los `problemType`.</b> Es lo que este archivo tiene que hacer y lo
 * unico que ningun otro test hace: la traduccion se ramifica por el tipo publicado, no por la
 * prosa del `detail`, asi que si el backend renombra `turno-transicion-no-permitida` la pantalla
 * se queda muda y ninguna otra prueba se entera.
 *
 * <p>Las cuatro operaciones de esta pantalla publican un solo tipo propio. El resto de sus fallos
 * —403, 404, 409 sin tipo, red— llega por status, y lo unico que cambia aca es la accion.
 */
describe('traducirErrorRecepcion', () => {
  function conflicto(tipo: string, extras: Record<string, unknown> = {}): AkineHttpError {
    return new AkineHttpError(
      409,
      cuerpo({
        type: `https://akine.app/problems/${tipo}`,
        status: 409,
        detail: 'Rechazado por el servidor.',
        ...extras,
      }),
      false,
    );
  }

  it('el 409 de la recepción explica la asimetria y NO es un "error inesperado"', () => {
    const traducido = traducirErrorRecepcion(
      conflicto('recepcion-transicion-no-permitida', {
        motivo: 'no hay recepción abierta: no hay ninguna llegada que anular',
      }),
    );

    expect(traducido.causa).toBe('recepcion-transicion-no-permitida');
    // Registrar es idempotente y anular no: el texto lo dice.
    expect(traducido.mensaje).toContain('idempotente');
    expect(traducido.mensaje).not.toContain('No pudimos completar la operación');
    expect(traducido.motivo).toBe('no hay recepción abierta: no hay ninguna llegada que anular');
    expect(traducido.accion).toBe('recargar-dia');
  });

  it('el 409 del check-in sobre un turno cancelado nombra la llegada', () => {
    const traducido = traducirErrorRecepcion(
      conflicto('turno-transicion-no-permitida', {
        motivo: 'esta cancelado y no admite registrar una llegada',
      }),
    );

    expect(traducido.causa).toBe('turno-transicion-no-permitida');
    expect(traducido.mensaje).toContain('ya no admite registrar una llegada');
    expect(traducido.motivo).toBe('esta cancelado y no admite registrar una llegada');
    expect(traducido.accion).toBe('recargar-dia');
  });

  it('no manda a releer la agenda, que en esta pantalla no existe', () => {
    // 404: el turno se borro, o la sede es de otro tenant. En la agenda la accion era
    // `recargar-agenda`, y ofrecer aca un boton que recarga algo que no esta en pantalla es peor
    // que no ofrecer ninguno.
    const noEncontrado = traducirErrorRecepcion(new AkineHttpError(404, null, false));
    expect(noEncontrado.causa).toBe('no-encontrado');
    expect(noEncontrado.accion).toBe('recargar-dia');

    // Cualquier 409 sin tipo propio, que incluye el `conflict` generico al que el handler global
    // mapea la version vieja.
    const generico = traducirErrorRecepcion(conflicto('otra-cosa'));
    expect(generico.causa).toBe('conflicto');
    expect(generico.accion).toBe('recargar-dia');
  });

  it('lo que no cambia de significado por estar en otra pantalla pasa tal cual', () => {
    const sinContexto = traducirErrorRecepcion(
      new AkineHttpError(
        403,
        cuerpo({ type: 'https://akine.app/problems/missing-tenant-context', status: 403 }),
        false,
      ),
    );
    expect(sinContexto.causa).toBe('sin-contexto');
    expect(sinContexto.accion).toBe('elegir-contexto');

    const sinPermiso = traducirErrorRecepcion(new AkineHttpError(403, null, false));
    expect(sinPermiso.causa).toBe('sin-permiso');
    expect(sinPermiso.accion).toBe('ninguna');

    const red = traducirErrorRecepcion(new AkineHttpError(0, null, true));
    expect(red.causa).toBe('red');
    expect(red.accion).toBe('ninguna');
  });
});

describe('recortarVentana', () => {
  it('devuelve desde + maxDias, que es el `hasta` exclusivo que el backend acepta', () => {
    expect(recortarVentana('2026-09-15', 62)).toBe('2026-11-16');
  });

  it('sin un máximo utilizable no inventa un ancho', () => {
    // Adivinar la regla del servidor daria un segundo 400 y un bucle de reintentos.
    expect(recortarVentana('2026-09-15', 0)).toBeNull();
    expect(recortarVentana('2026-09-15', -1)).toBeNull();
    expect(recortarVentana('no es una fecha', 62)).toBeNull();
  });
});

describe('conflictos del flujo de turnos (contrato 0.154.0)', () => {
  function rechazo(tipo: string, extras: Record<string, unknown> = {}): AkineHttpError {
    return new AkineHttpError(
      409,
      cuerpo({ type: `https://akine.app/problems/${tipo}`, status: 409, ...extras }),
      false,
    );
  }

  it('sin detalle del servidor, cada conflicto dice lo suyo y no ofrece una acción que no sirve', () => {
    expect(traducirErrorAgenda(rechazo('plan-sin-sesiones'))).toMatchObject({
      mensaje: 'El plan no tiene sesiones disponibles.',
      accion: 'ninguna',
      pendientes: 0,
    });
    expect(traducirErrorAgenda(rechazo('contexto-clinico-invalido'))).toMatchObject({
      mensaje: 'El caso o el plan no sirven para este turno.',
      accion: 'ninguna',
    });
    expect(traducirErrorAgenda(rechazo('espacio-no-elegible')).accion).toBe('elegir-otro');
    expect(traducirErrorAgenda(rechazo('lista-de-espera-cerrada')).accion).toBe('recargar-agenda');
  });

  it('el bloqueo con turnos afectados trae la cuenta y la lista', () => {
    const error = rechazo('bloqueo-con-turnos-afectados', {
      detail: 'El bloqueo deja 2 turnos afuera.',
      turnosAfectados: 2,
      turnos: [{ turnoId: 1 }, null, { turnoId: 2 }],
    });

    expect(traducirErrorAgenda(error)).toMatchObject({
      mensaje: 'El bloqueo deja 2 turnos afuera.',
      turnosAfectados: 2,
    });
    expect(turnosDelRechazo(error)).toEqual([{ turnoId: 1 }, { turnoId: 2 }]);
    // Sin lista (un backend anterior) o sin un error del servidor no hay filas que mostrar.
    expect(turnosDelRechazo(rechazo('bloqueo-con-turnos-afectados'))).toEqual([]);
    expect(turnosDelRechazo(new Error('red'))).toEqual([]);
    expect(traducirErrorAgenda(rechazo('bloqueo-con-turnos-afectados'))).toMatchObject({
      mensaje: 'Este bloqueo afecta turnos.',
      turnosAfectados: 0,
    });
  });
});
