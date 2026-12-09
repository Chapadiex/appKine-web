import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationError } from '@angular/router';
import { vi } from 'vitest';

import {
  CLAVE_RECARGA,
  esModuloDeOtraVersion,
  recargarTrasDespliegue,
} from './recarga-tras-despliegue';

describe('recargarTrasDespliegue', () => {
  let assign: ReturnType<typeof vi.fn>;
  let almacen: Map<string, string>;

  beforeEach(() => {
    assign = vi.fn();
    almacen = new Map();
    const ventana = {
      location: { assign },
      sessionStorage: {
        getItem: (k: string) => almacen.get(k) ?? null,
        setItem: (k: string, v: string) => {
          almacen.set(k, v);
        },
      },
    };
    TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: ventana } }],
    });
  });

  function navegarCon(error: unknown, url = '/organizacion/suscripcion'): void {
    TestBed.runInInjectionContext(() => recargarTrasDespliegue(new NavigationError(1, url, error)));
  }

  it('reconoce el rechazo del import dinámico en Chrome, Firefox y Safari', () => {
    expect(
      esModuloDeOtraVersion(
        new TypeError('Failed to fetch dynamically imported module: https://x/chunk-boxfbokq.js'),
      ),
    ).toBe(true);
    expect(esModuloDeOtraVersion(new TypeError('error loading dynamically imported module'))).toBe(
      true,
    );
    expect(esModuloDeOtraVersion(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(esModuloDeOtraVersion(new Error('Http failure response: 500'))).toBe(false);
  });

  it('una pantalla de la versión anterior recarga a la URL de destino', () => {
    navegarCon(new TypeError('Failed to fetch dynamically imported module: /chunk-a.js'));

    expect(assign).toHaveBeenCalledWith('/organizacion/suscripcion');
    expect(almacen.get(CLAVE_RECARGA)).toContain('/organizacion/suscripcion');
  });

  it('no recarga dos veces seguidas al mismo destino: el error queda a la vista', () => {
    const error = new TypeError('Failed to fetch dynamically imported module: /chunk-a.js');
    navegarCon(error);
    navegarCon(error);

    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('otro destino sí recarga', () => {
    const error = new TypeError('Failed to fetch dynamically imported module: /chunk-a.js');
    navegarCon(error, '/agenda');
    navegarCon(error, '/pacientes');

    expect(assign).toHaveBeenCalledTimes(2);
  });

  it('cualquier otro error de navegación no recarga', () => {
    navegarCon(new Error('guard rechazó'));

    expect(assign).not.toHaveBeenCalled();
  });
});
