import { TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../core/testing/axe';
import { problemasDelPaciente } from '../../modelos/evolucion-vista';
import { HOY, PERSONA_LUCAS, PERSONA_MARTA } from '../../pruebas/datos-de-prueba';
import { EvolucionDeLaPersonaCaso } from '../../../../../api/generated/model/evolucion-de-la-persona-caso';
import {
  ANCHO_LETRA,
  HistorialCompleto,
  periodoDelCaso,
  recortar,
  ubicarRotulos,
} from './historial-completo';

describe('HistorialCompleto', () => {
  function montar(persona: typeof PERSONA_MARTA) {
    const fixture = TestBed.createComponent(HistorialCompleto);
    fixture.componentRef.setInput('casos', persona.casos);
    fixture.componentRef.setInput('problemas', problemasDelPaciente(persona.casos!, HOY));
    fixture.componentRef.setInput('hoy', HOY);
    fixture.detectChanges();
    return fixture;
  }

  it('Marta: resumen, una fila por problema y una barra por caso', () => {
    const html = montar(PERSONA_MARTA).nativeElement as HTMLElement;
    expect(html.querySelector('.historial__resumen')?.textContent?.trim()).toBe(
      '4 casos entre 2023 y 2026 · 81 sesiones · 1 caso abierto. Un clic en un caso abre ese problema.',
    );
    expect(
      Array.from(html.querySelectorAll('.historial__problema')).map((t) => t.textContent?.trim()),
    ).toEqual(['Rodilla derecha', 'Hombro izquierdo', 'Columna lumbar']);
    expect(html.querySelectorAll('.historial__caso')).toHaveLength(4);
    expect(html.querySelectorAll('.historial__barra--abierta')).toHaveLength(1);
    expect(html.querySelectorAll('tbody tr')).toHaveLength(4);
    // El cierre va debajo del caso, no en una columna angosta.
    expect(html.querySelector('thead')?.textContent).not.toContain('Cierre');
    expect(
      Array.from(html.querySelectorAll('tbody th .historial__cierre')).map((c) =>
        c.textContent?.trim(),
      ),
    ).toContain('Cierre: Deriva a traumatología');
  });

  it('el período deja afuera los casos que terminaron antes', () => {
    const fixture = montar(PERSONA_MARTA);
    const html = fixture.nativeElement as HTMLElement;
    const seisMeses = html.querySelectorAll<HTMLInputElement>('input[type=radio]')[0];
    seisMeses.click();
    fixture.detectChanges();
    expect(html.querySelectorAll('.historial__caso')).toHaveLength(1);
    expect(html.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(html.textContent).toContain('Sin casos en el período');
  });

  it('un clic o Enter en un caso abre su problema', () => {
    const fixture = montar(PERSONA_MARTA);
    const html = fixture.nativeElement as HTMLElement;
    const abiertos: string[] = [];
    fixture.componentInstance.abrir.subscribe((clave) => abiertos.push(clave));
    (html.querySelectorAll('.historial__caso')[1] as SVGGElement).dispatchEvent(
      new MouseEvent('click', { bubbles: true }),
    );
    html
      .querySelectorAll('.historial__caso')[0]
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    html.querySelector<HTMLButtonElement>('tbody tr:last-child button')!.click();
    expect(abiertos).toEqual(['p:rodilla derecha', 'p:rodilla derecha', 'p:columna lumbar']);
  });

  it('el puntero o el foco en un caso abre un globo con el período exacto', () => {
    const fixture = montar(PERSONA_MARTA);
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('.historial__globo')).toBeNull();
    const caso = html.querySelectorAll('.historial__caso')[1];
    caso.dispatchEvent(new PointerEvent('pointerenter'));
    fixture.detectChanges();
    const globo = html.querySelector('.historial__globo');
    expect(globo?.textContent).toMatch(/Del \d{2}\/\d{2}\/\d{4} al \d{2}\/\d{2}\/\d{4} · \d+ días/);
    caso.dispatchEvent(new PointerEvent('pointerleave'));
    fixture.detectChanges();
    expect(html.querySelector('.historial__globo')).toBeNull();
    html.querySelectorAll('.historial__caso')[0].dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(html.querySelector('.historial__globo')?.textContent).toContain('sigue abierto');
  });

  it('periodoDelCaso: cerrado con duración, abierto hasta hoy', () => {
    expect(periodoDelCaso({ abiertoEn: '2026-07-20', cerradoEn: '2026-08-20' }, '2026-12-11')).toBe(
      'Del 20/07/2026 al 20/08/2026 · 31 días',
    );
    expect(periodoDelCaso({ abiertoEn: '2026-12-10' }, '2026-12-11')).toBe(
      'Desde el 10/12/2026 · sigue abierto · 1 día',
    );
  });

  it('Lucas: un caso en el año', () => {
    const html = montar(PERSONA_LUCAS).nativeElement as HTMLElement;
    expect(html.querySelector('.historial__resumen')?.textContent).toContain(
      '1 caso en 2026 · 3 sesiones · 1 caso abierto.',
    );
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      await esperarSinViolaciones(montar(PERSONA_MARTA).nativeElement);
    },
    TIMEOUT_AXE,
  );

  describe('rótulos con datos reales (P2)', () => {
    /** Los tres casos del paciente 307 de la verificación, con sus diagnósticos largos. */
    const REALES: EvolucionDeLaPersonaCaso[] = [
      {
        casoId: 3,
        numeroCaso: 3,
        diagnostico:
          'Rigidez de codo postinmovilización (codo derecho) de inicio insidioso, 4 meses de evolución. Estudiante universitario. Trae ecografía.',
        problema: 'Codo derecho',
        estado: 'ACTIVO',
        abiertoEn: '2026-10-26',
        sesiones: 11,
      },
      {
        casoId: 2,
        numeroCaso: 2,
        diagnostico:
          'Parálisis facial periférica de diagnóstico reciente, 4 meses de evolución. Enfermero con turnos rotativos. Sin estudios por imágenes.',
        problema: 'Hemicuerpo',
        estado: 'CERRADO',
        abiertoEn: '2026-09-10',
        cerradoEn: '2026-10-09',
        sesiones: 7,
      },
      {
        casoId: 1,
        numeroCaso: 1,
        diagnostico:
          'Síndrome subacromial (hombro izquierdo) tras levantar peso en el trabajo, 3 semanas de evolución.',
        problema: 'Hombro izquierdo',
        estado: 'CERRADO',
        abiertoEn: '2026-07-20',
        cerradoEn: '2026-08-20',
        sesiones: 10,
      },
    ];
    const HOY_REAL = '2026-12-10';

    function montarReales() {
      const fixture = TestBed.createComponent(HistorialCompleto);
      fixture.componentRef.setInput('casos', REALES);
      fixture.componentRef.setInput('problemas', problemasDelPaciente(REALES, HOY_REAL));
      fixture.componentRef.setInput('hoy', HOY_REAL);
      fixture.detectChanges();
      return fixture;
    }

    /** Caja estimada de un rótulo, con el mismo ancho por letra que usa el componente. */
    function caja(t: Element) {
      const x = Number(t.getAttribute('x'));
      const ancho = (t.textContent ?? '').trim().length * ANCHO_LETRA;
      const alFinal = t.getAttribute('text-anchor') === 'end';
      return {
        desde: alFinal ? x - ancho : x,
        hasta: alFinal ? x : x + ancho,
        y: Number(t.getAttribute('y')),
      };
    }

    it('cada rótulo es corto, «Caso N · diagnóstico…», y el texto completo va en el título', () => {
      const fixture = montarReales();
      const html = fixture.nativeElement as HTMLElement;
      const rotulos = [...html.querySelectorAll('.historial__rotulo-caso')].map((t) =>
        (t.textContent ?? '').trim(),
      );
      expect(rotulos).toHaveLength(3);
      for (const rotulo of rotulos) {
        expect(rotulo).toMatch(/^Caso \d · /);
        expect(rotulo.length).toBeLessThanOrEqual(45);
      }
      expect(rotulos[0]).toMatch(/^Caso 3 · Rigidez de codo .*…$/);
      // El texto completo va en el globo, con el período exacto.
      html.querySelector('.historial__caso')!.dispatchEvent(new PointerEvent('pointerenter'));
      fixture.detectChanges();
      expect(html.querySelector('.historial__globo')?.textContent).toContain(
        `Caso 3 · ${REALES[0].diagnostico}`,
      );
      expect(html.querySelector('.historial__globo-periodo')?.textContent?.trim()).toBe(
        'Desde el 26/10/2026 · sigue abierto · 45 días',
      );
      // El nombre accesible sigue siendo el completo.
      expect(html.querySelector('.historial__caso')?.getAttribute('aria-label')).toContain(
        'Rigidez de codo postinmovilización (codo derecho) de inicio insidioso',
      );
    });

    it('ningún rótulo se sale del dibujo ni invade la columna de los problemas', () => {
      const html = montarReales().nativeElement as HTMLElement;
      for (const t of html.querySelectorAll('.historial__rotulo-caso')) {
        const { desde, hasta } = caja(t);
        expect(desde).toBeGreaterThanOrEqual(170);
        expect(hasta).toBeLessThanOrEqual(1100 - 20);
      }
    });

    it('ningún rótulo pisa una barra de su fila', () => {
      const html = montarReales().nativeElement as HTMLElement;
      for (const caso of html.querySelectorAll('.historial__caso')) {
        const barra = caso.querySelector('rect')!;
        const xa = Number(barra.getAttribute('x'));
        const xb = xa + Number(barra.getAttribute('width'));
        const ya = Number(barra.getAttribute('y'));
        const yb = ya + 22;
        for (const t of html.querySelectorAll('.historial__rotulo-caso')) {
          const r = caja(t);
          const mismaAltura = r.y > ya && r.y - 11 < yb;
          if (mismaAltura) {
            expect(r.hasta <= xa || r.desde >= xb).toBe(true);
          }
        }
      }
    });

    it('un problema con nombre largo se recorta con «…» y conserva el completo en el título', () => {
      const largo = [{ ...REALES[0], problema: 'Articulación temporomandibular izquierda' }];
      const fixture = TestBed.createComponent(HistorialCompleto);
      fixture.componentRef.setInput('casos', largo);
      fixture.componentRef.setInput('problemas', problemasDelPaciente(largo, HOY_REAL));
      fixture.componentRef.setInput('hoy', HOY_REAL);
      fixture.detectChanges();
      const nombre = (fixture.nativeElement as HTMLElement).querySelector('.historial__problema')!;
      expect(nombre.querySelector('title')?.textContent).toBe(
        'Articulación temporomandibular izquierda',
      );
      expect(nombre.textContent?.trim()).toMatch(/…$/);
    });
  });

  describe('ubicarRotulos', () => {
    it('a la derecha si entra; si no, a la izquierda', () => {
      const [derecha, izquierda] = ubicarRotulos(
        [
          { x: 200, fin: 260, texto: 'Caso 1 · Lumbalgia' },
          { x: 1000, fin: 1070, texto: 'Caso 2 · Lumbalgia' },
        ],
        174,
        1080,
      );
      expect(derecha).toEqual({ texto: 'Caso 1 · Lumbalgia', x: 268, alFinal: false, renglon: 0 });
      expect(izquierda).toEqual({ texto: 'Caso 2 · Lumbalgia', x: 992, alFinal: true, renglon: 0 });
    });

    it('dos barras pegadas: el segundo rótulo no pisa al primero', () => {
      const rotulos = ubicarRotulos(
        [
          { x: 400, fin: 460, texto: 'Caso 1 · Gonalgia, recaída de la rodilla' },
          { x: 470, fin: 520, texto: 'Caso 2 · Gonalgia, recaída de la rodilla' },
        ],
        174,
        1080,
      );
      const cajas = rotulos.map((r) => {
        const ancho = r.texto.length * ANCHO_LETRA;
        return { ...r, desde: r.alFinal ? r.x - ancho : r.x, hasta: r.alFinal ? r.x : r.x + ancho };
      });
      const [a, b] = cajas;
      const mismoRenglon = a.renglon === b.renglon;
      expect(!mismoRenglon || a.hasta <= b.desde || b.hasta <= a.desde).toBe(true);
    });

    it('sin lugar a ningún lado, el rótulo va en un segundo renglón debajo de la barra', () => {
      const [, medio] = ubicarRotulos(
        [
          { x: 180, fin: 300, texto: 'Caso 1 · Uno' },
          { x: 310, fin: 320, texto: 'Caso 2 · Dos' },
          { x: 330, fin: 1070, texto: 'Caso 3 · Tres' },
        ],
        174,
        1080,
      );
      expect(medio.renglon).toBe(1);
      expect(medio.x).toBe(310);
    });

    it('recortar deja el texto con «…» al largo pedido', () => {
      expect(recortar('Rigidez de codo postinmovilización', 10)).toBe('Rigidez d…');
      expect(recortar('Corto', 10)).toBe('Corto');
    });
  });

  describe('a 375 px: lista en vez de línea de tiempo (P3)', () => {
    it('lista cada caso con año, problema, sesiones y estado', () => {
      const html = montar(PERSONA_MARTA).nativeElement as HTMLElement;
      const items = [...html.querySelectorAll('.historial__lista .historial__item')].map((b) =>
        [...b.querySelectorAll('.historial__item-anio, .historial__item-texto > span')]
          .map((parte) => (parte.textContent ?? '').trim())
          .join(' '),
      );
      expect(items).toHaveLength(4);
      expect(items[0]).toMatch(
        /^2026 Rodilla derecha Caso 4 · Gonalgia, recaída \d+ sesiones · en tratamiento Abrir este problema$/,
      );
      expect(items.at(-1)).toMatch(/ · cerrado Abrir este problema$/);
    });

    it('tocar un caso de la lista abre su problema', () => {
      const fixture = montar(PERSONA_MARTA);
      const abiertos: string[] = [];
      fixture.componentInstance.abrir.subscribe((clave) => abiertos.push(clave));
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>('.historial__lista .historial__item')!
        .click();
      expect(abiertos).toEqual(['p:rodilla derecha']);
    });

    it('cada ítem ofrece «Abrir este problema», como la barra, y se abre con el teclado', () => {
      const fixture = montar(PERSONA_MARTA);
      const html = fixture.nativeElement as HTMLElement;
      const abiertos: string[] = [];
      fixture.componentInstance.abrir.subscribe((clave) => abiertos.push(clave));
      const botones = [
        ...html.querySelectorAll<HTMLButtonElement>('.historial__lista button.historial__item'),
      ];
      expect(botones).toHaveLength(4);
      for (const boton of botones) {
        expect(boton.type).toBe('button');
        expect(boton.tabIndex).toBe(0);
        expect(boton.querySelector('.historial__item-accion')?.textContent?.trim()).toBe(
          'Abrir este problema',
        );
        expect(boton.textContent).toContain('Abrir este problema');
      }
      // Es un <button> nativo enfocable: Enter y Espacio lo activan con un clic.
      botones.at(-1)!.click();
      expect(abiertos).toEqual(['p:columna lumbar']);
    });
  });
});
