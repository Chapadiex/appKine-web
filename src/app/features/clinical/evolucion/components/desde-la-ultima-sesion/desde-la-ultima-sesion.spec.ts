import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { EvolucionDelCasoDesdeLaUltimaSesion } from '../../../../../api/generated/model/evolucion-del-caso-desde-la-ultima-sesion';
import { EVOLUCION_LUCAS, EVOLUCION_MARTA } from '../../pruebas/datos-de-prueba';
import { DesdeLaUltimaSesion } from './desde-la-ultima-sesion';

describe('DesdeLaUltimaSesion', () => {
  function montar(datos: EvolucionDelCasoDesdeLaUltimaSesion): HTMLElement {
    const fixture = TestBed.createComponent(DesdeLaUltimaSesion);
    fixture.componentRef.setInput('datos', datos);
    fixture.componentRef.setInput('titulo', 'Caso 4 · Gonalgia, recaída');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const columnas = (html: HTMLElement) =>
    Array.from(html.querySelectorAll('ul')).map((ul) =>
      Array.from(ul.querySelectorAll('li')).map((li) => li.textContent?.trim()),
    );

  it('Marta: quién atendió, qué quedó dicho, qué cambió y qué medida está atrasada', () => {
    const html = montar(EVOLUCION_MARTA.desdeLaUltimaSesion!);
    expect(html.querySelector('.desde-la-ultima__nota')?.textContent?.trim()).toBe(
      'Caso 4 · Gonalgia, recaída · Lunes 07/12 · la atendió Lic. Pérez, en reemplazo de Lic. Gómez',
    );
    const [dicho, cambios, medidas] = columnas(html);
    expect(dicho).toHaveLength(3);
    expect(cambios[0]).toContain('Adjunto nuevo: resonancia de rodilla derecha');
    expect(medidas).toEqual([
      'Perímetro de rodilla: última el 26/11, hace 3 sesiones',
      'El resto (1) se tomaron en la última sesión',
    ]);
  });

  it('Lucas: nada nuevo y todas las medidas al día', () => {
    const [, cambios, medidas] = columnas(montar(EVOLUCION_LUCAS.desdeLaUltimaSesion!));
    expect(cambios).toEqual(['Nada nuevo desde la última sesión']);
    expect(medidas).toEqual(['Todas (1) se tomaron en la última sesión']);
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(EVOLUCION_MARTA.desdeLaUltimaSesion!));
    },
    TIMEOUT_AXE,
  );
});
