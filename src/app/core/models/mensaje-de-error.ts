import { AkineHttpError } from '../interceptors/error.interceptor';

/** El texto que el servidor redactó para el error o, si no fue un error HTTP, el respaldo. */
export function mensajeDeError(error: unknown): string {
  return error instanceof AkineHttpError ? error.mensaje : 'Volvé a intentar en un momento.';
}
