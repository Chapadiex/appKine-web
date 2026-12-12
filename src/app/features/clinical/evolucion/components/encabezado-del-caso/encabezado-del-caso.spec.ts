import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import {
  EVOLUCION_LUCAS,
  EVOLUCION_MARTA,
  PERSONA_LUCAS,
  PERSONA_MARTA,
} from '../../pruebas/datos-de-prueba';
import { EncabezadoDelCaso } from './encabezado-del-caso';

describe('EncabezadoDelCaso', () => {
  function montar(entradas: Record<string, unknown>) {
    const fixture = TestBed.createComponent(EncabezadoDelCaso);
    for (const [clave, valor] of Object.entries(entradas)) {
      fixture.componentRef.setInput(clave, valor);
    }
    fixture.detectChanges();
    return fixture;
  }

  const marta = () =>
    montar({ caso: PERSONA_MARTA.casos![0], evolucion: EVOLUCION_MARTA, anioComparable: '2024' });

  it('Marta: diagnóstico, problema, fechas, sesiones, plan, objetivo y la alerta de M31', () => {
    const html = marta().nativeElement as HTMLElement;
    expect(html.querySelector('h2')?.textContent?.trim()).toBe('Caso 4 · Gonalgia, recaída');
    expect(html.querySelector('.encabezado-del-caso__nota')?.textContent?.trim()).toBe(
      'Rodilla derecha · abierto el 05/10/2026 · 13 sesiones · Plan v2 activo · 2 por semana · 8 semanas',
    );
    expect(html.textContent).toContain(
      'Objetivo del caso: Subir escaleras sin dolor y volver a caminar 30 minutos',
    );
    expect(html.querySelectorAll('app-alerta')).toHaveLength(1);
  });

  it('el selector «Caso actual | Comparar con 2024» cambia el modo', () => {
    const fixture = marta();
    const html = fixture.nativeElement as HTMLElement;
    const opciones = Array.from(html.querySelectorAll('label')).map((l) => l.textContent?.trim());
    expect(opciones).toEqual(['Caso actual', 'Comparar con 2024']);
    const comparar = html.querySelectorAll<HTMLInputElement>('input[type=radio]')[1];
    comparar.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.comparando()).toBe(true);
  });

  it('sin función de alertas en el centro no las muestra', () => {
    const html = montar({
      caso: PERSONA_MARTA.casos![0],
      evolucion: { ...EVOLUCION_MARTA, alertasDisponibles: false },
    }).nativeElement as HTMLElement;
    expect(html.querySelectorAll('app-alerta')).toHaveLength(0);
  });

  it('Lucas: sin episodio anterior no hay con qué comparar', () => {
    const html = montar({ caso: PERSONA_LUCAS.casos![0], evolucion: EVOLUCION_LUCAS })
      .nativeElement as HTMLElement;
    expect(html.querySelector('app-segmentado')).toBeNull();
    expect(html.textContent).toContain('3 sesiones · Plan v1 activo · 3 por semana · 4 semanas');
  });

  it('un caso cerrado dice sus dos fechas; sin plan, no inventa uno', () => {
    const html = montar({ caso: PERSONA_MARTA.casos![2], evolucion: null })
      .nativeElement as HTMLElement;
    expect(html.querySelector('.encabezado-del-caso__nota')?.textContent?.trim()).toBe(
      'Rodilla derecha · del 03/06/2024 al 19/09/2024 · 32 sesiones',
    );
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(marta().nativeElement);
    },
    TIMEOUT_AXE,
  );
});
