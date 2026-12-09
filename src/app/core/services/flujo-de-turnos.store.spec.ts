import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { vi } from 'vitest';

import { FlujoDeTurnosStore, REGRESO_AL_TURNO } from './flujo-de-turnos.store';
import { RegresoStore } from './regreso.store';

const navigateByUrl = vi.fn(() => Promise.resolve(true));
function crear(): FlujoDeTurnosStore {
  TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: { navigateByUrl } }] });
  return TestBed.inject(FlujoDeTurnosStore);
}

/**
 * La puerta de entrada al flujo de turnos: una sola solicitud a la vez, y `cambios` para que las
 * pantallas relean sin cerrar el panel.
 */
describe('FlujoDeTurnosStore', () => {
  it('muestra una sola cosa a la vez: el último pedido reemplaza al anterior', () => {
    const flujo = crear();
    const contexto = { origen: 'AGENDA', fecha: '2026-10-30' } as const;

    expect(flujo.solicitud()).toBeNull();

    flujo.nuevoTurno(contexto);
    expect(flujo.solicitud()).toEqual({ tipo: 'nuevo', contexto });

    flujo.programacionMultiple(contexto);
    expect(flujo.solicitud()).toEqual({ tipo: 'multiple', contexto });

    flujo.listaDeEspera(contexto);
    expect(flujo.solicitud()).toEqual({ tipo: 'espera', contexto });

    flujo.bloqueoDeAgenda(contexto);
    expect(flujo.solicitud()).toEqual({ tipo: 'bloqueo', contexto });

    flujo.verTurno(7);
    expect(flujo.solicitud()).toEqual({ tipo: 'detalle', turnoId: 7 });

    flujo.cerrar();
    expect(flujo.solicitud()).toBeNull();
  });

  it('notificar un cambio avisa a las pantallas sin tocar lo que está abierto', () => {
    const flujo = crear();
    flujo.verTurno(7);
    const antes = flujo.cambios();

    flujo.notificarCambio();

    expect(flujo.cambios()).toBe(antes + 1);
    expect(flujo.solicitud()).toEqual({ tipo: 'detalle', turnoId: 7 });
  });

  it('recuerda el turno al salir: vuelve a la pantalla y deja el turno para reabrir', async () => {
    const flujo = crear();
    const regresos = TestBed.inject(RegresoStore);
    flujo.recordarRegreso(42, '/agenda?fecha=2026-12-09');
    expect(regresos.regreso()?.etiqueta).toBe('Volver al turno');

    let reabierto: number | null = null;
    regresos.volver(() => (reabierto = regresos.tomar<number>(REGRESO_AL_TURNO)));
    await Promise.resolve();
    await Promise.resolve();
    expect(navigateByUrl).toHaveBeenCalledWith('/agenda?fecha=2026-12-09');
    expect(reabierto).toBe(42);
    expect(regresos.regreso()).toBeNull();
    expect(regresos.tomar(REGRESO_AL_TURNO)).toBeNull();
  });

  it('abrir otro turno descarta el regreso pendiente', () => {
    const flujo = crear();
    flujo.recordarRegreso(7, '/agenda');
    flujo.verTurno(8);
    expect(TestBed.inject(RegresoStore).regreso()).toBeNull();
  });
});
