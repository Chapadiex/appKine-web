import { AkineHttpError } from '../../../core/interceptors/error.interceptor';
import { traducirErrorAsistente } from './asistente-errors';

function problema(tipo: string, detail?: string): AkineHttpError {
  return new AkineHttpError(409, { type: `https://akine.app/problems/${tipo}`, detail }, false);
}

describe('traducirErrorAsistente', () => {
  it('unErrorQueNoEsHttpEsGenerico', () => {
    expect(traducirErrorAsistente(new Error('x')).causa).toBe('otro');
  });

  it('unErrorDeRedPideRevisarLaConexion', () => {
    expect(traducirErrorAsistente(new AkineHttpError(0, null, true)).causa).toBe('red');
  });

  it.each([
    ['asistente-deshabilitado', 'deshabilitado'],
    ['asistente-no-disponible', 'no-disponible'],
    ['asistente-sin-servicio', 'sin-servicio'],
    ['ia-cupo-agotado', 'sin-servicio'],
    ['accion-no-vigente', 'no-vigente'],
    ['not-found', 'no-vigente'],
    ['acciones-deshabilitadas', 'deshabilitado'],
    ['forbidden', 'sin-permiso'],
    ['conflict', 'otro'],
  ])('%s se traduce a %s', (tipo, causa) => {
    expect(traducirErrorAsistente(problema(tipo)).causa).toBe(causa);
  });

  it('validacionUsaElDetalleDelServidorOElTextoPorDefecto', () => {
    expect(
      traducirErrorAsistente(problema('validation-error', 'La pregunta es obligatoria')).mensaje,
    ).toBe('La pregunta es obligatoria');
    expect(traducirErrorAsistente(problema('validation-error')).mensaje).toContain('no es válida');
  });

  it('cupoAgotadoMuestraElMensajeDelBackendTalCual', () => {
    const texto = 'El asistente llegó al cupo de este mes y no puede responder.';
    expect(traducirErrorAsistente(problema('ia-cupo-agotado', texto)).mensaje).toBe(texto);
  });

  it('sinServicioMuestraElMensajeDelBackendTalCual', () => {
    const texto =
      'El asistente llegó al cupo de este mes y no puede responder. Avisale a quien administra el centro.';
    expect(traducirErrorAsistente(problema('asistente-sin-servicio', texto)).mensaje).toBe(texto);
  });
});
