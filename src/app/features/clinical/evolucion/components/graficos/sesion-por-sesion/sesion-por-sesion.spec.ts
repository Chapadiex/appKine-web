import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../../../core/testing/axe';
import { CasoDeLaMaqueta, lucas, marta } from '../datos-de-la-maqueta';
import { SesionDelGrafico, TratamientoDelGrafico } from '../modelos-de-graficos';
import { SesionPorSesion } from './sesion-por-sesion';

/**
 * «Sesión por sesión» con los dos pacientes de la maqueta: Marta (13 sesiones, un hueco de 3
 * semanas y dos versiones del plan) y Lucas (3 sesiones).
 */
describe('SesionPorSesion', () => {
  function montar(caso: CasoDeLaMaqueta, extra: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(SesionPorSesion);
    fixture.componentRef.setInput('sesiones', caso.sesiones);
    fixture.componentRef.setInput('tratamientos', caso.tratamientos);
    fixture.componentRef.setInput('huecos', caso.huecos);
    fixture.componentRef.setInput('eventosDelPlan', caso.eventosDelPlan);
    for (const [clave, valor] of Object.entries(extra)) {
      fixture.componentRef.setInput(clave, valor);
    }
    fixture.detectChanges();
    return { fixture, html: fixture.nativeElement as HTMLElement };
  }

  const textos = (html: HTMLElement, selector: string) =>
    [...html.querySelectorAll(selector)].map((n) => n.textContent?.trim());

  function elegir(fixture: ComponentFixture<SesionPorSesion>, etiqueta: string): void {
    const html = fixture.nativeElement as HTMLElement;
    const opcion = [...html.querySelectorAll<HTMLLabelElement>('.segmentado-tactil__opcion')].find(
      (l) => l.textContent?.trim() === etiqueta,
    )!;
    const radio = opcion.querySelector('input')!;
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('Marta: una vertical y una fecha por sesión, el hueco rayado y la línea cortada en dos', () => {
    const { html } = montar(marta());
    expect(html.querySelectorAll('.sesiones__vertical')).toHaveLength(13);
    expect(textos(html, '.sesiones__fecha')[0]).toBe('05/10');
    expect(textos(html, '.sesiones__fecha').at(-1)).toBe('07/12');
    expect(textos(html, '.sesiones__hueco-texto')).toEqual(['Sin sesiones: 3 semanas']);
    expect(html.querySelector('.sesiones__hueco-rayas')?.getAttribute('d')).toMatch(/^M/);
    // 9 sesiones antes del hueco y 4 después: dos tramos.
    expect(html.querySelectorAll('.sesiones__linea')).toHaveLength(2);
    expect(html.querySelectorAll('.sesiones__punto-dibujo')).toHaveLength(13);
  });

  it('Marta: escala del dolor, referencias y los dos cambios de plan con su rótulo', () => {
    const { html } = montar(marta());
    const todo = html.querySelector('svg')!.textContent!;
    for (const rotulo of ['Dolor', '↓ Más abajo es mejor', 'Peor imaginable', 'Sin dolor']) {
      expect(todo).toContain(rotulo);
    }
    expect(textos(html, '.sesiones__referencia-texto')).toEqual([
      'Al empezar: 7',
      'Referencia −2 puntos: 5',
    ]);
    expect(textos(html, '.sesiones__plan-texto')).toEqual([
      'Plan v1: 2 por semana, 8 semanas',
      'Plan v2: se suma magnetoterapia',
    ]);
    expect(html.querySelectorAll('.sesiones__plan')).toHaveLength(2);
  });

  it('Marta: «Refiere el paciente» escribe la palabra de cada sesión y solo resalta «peor»', () => {
    const { html } = montar(marta());
    const palabras = textos(html, '.sesiones__refiere');
    // La primera sesión no tiene anterior: 12 palabras.
    expect(palabras).toHaveLength(12);
    expect(palabras.slice(0, 3)).toEqual(['mejor', 'igual', 'igual']);
    expect(textos(html, '.sesiones__refiere--peor')).toEqual(['peor']);
  });

  it('Marta: las palabras de sesiones juntas alternan renglón para no pisarse (24/11 y 26/11)', () => {
    const { fixture, html } = montar(marta());
    elegir(fixture, 'Todo el caso');
    const palabras = [...html.querySelectorAll<SVGTextElement>('.sesiones__refiere')].map((t) => ({
      x: Number(t.getAttribute('x')),
      y: Number(t.getAttribute('y')),
    }));
    // Dos palabras seguidas a menos de 44 (el mismo criterio que las fechas) nunca comparten renglón.
    const juntas = palabras.filter((p, i) => i > 0 && p.x - palabras[i - 1].x < 44);
    expect(juntas.length).toBeGreaterThan(0);
    for (let i = 1; i < palabras.length; i++) {
      if (palabras[i].x - palabras[i - 1].x < 44) {
        expect(palabras[i].y).not.toBe(palabras[i - 1].y);
      }
    }
    const renglones = new Set(palabras.map((p) => p.y));
    expect(renglones.size).toBe(2);
    // El segundo renglón queda por encima del bloque de tratamientos.
    const titulo = [...html.querySelectorAll<SVGTextElement>('.sesiones__titulo')].find(
      (t) => t.textContent?.trim() === 'Tratamientos aplicados',
    )!;
    expect(Math.max(...renglones)).toBeLessThan(Number(titulo.getAttribute('y')) - 10);
  });

  it('Marta: tratamientos con forma, total al lado del nombre y aclaración de causa', () => {
    const { html } = montar(marta());
    expect(textos(html, '.sesiones__rotulo').slice(1)).toEqual([
      'Ejercicios terapéuticos · 13',
      'Crioterapia · 4',
      'TENS · 6',
      'Magnetoterapia · 7',
    ]);
    // 13 + 4 + 6 + 7 marcas, más las 4 muestras al lado de los nombres.
    expect(html.querySelectorAll('.sesiones__forma')).toHaveLength(30 + 4);
    expect(html.textContent).toContain('no prueba qué causó el cambio');
    expect(textos(html, '.sesiones__clave')).toEqual([
      'Dolor en cada sesión',
      'Valor al empezar',
      'Referencia: 2 puntos menos que al empezar',
      'Cambio de plan',
      'Sin sesiones',
    ]);
  });

  it('con más de cuatro tratamientos, los que sobran van juntos en «Otros»', () => {
    const base = marta();
    const extra: TratamientoDelGrafico[] = [
      { id: 'laser', nombre: 'Láser', total: 2 },
      { id: 'masoterapia', nombre: 'Masoterapia', total: 1 },
    ];
    const sesiones: SesionDelGrafico[] = base.sesiones.map((s, i) => ({
      ...s,
      practicas: [...s.practicas, ...(i < 2 ? ['laser'] : []), ...(i === 1 ? ['masoterapia'] : [])],
    }));
    const { html } = montar({
      ...base,
      sesiones,
      tratamientos: [...base.tratamientos, ...extra],
    });
    const filas = textos(html, '.sesiones__rotulo').slice(1);
    expect(filas).toHaveLength(5);
    // Láser en las sesiones 1 y 2, Masoterapia en la 2: «Otros» en 2 sesiones.
    expect(filas.at(-1)).toBe('Otros · 2');
    expect(html.querySelectorAll('.sesiones__forma-otros')).toHaveLength(1 + 2);
    expect(html.querySelectorAll('.sesiones__tratamiento title')[4]?.textContent).toBe(
      'Otros: Láser, Masoterapia',
    );
  });

  it('Marta abre en las últimas 4 semanas (el caso dura más de 12) y se puede ver todo', () => {
    const base = marta();
    // Un caso de 13 semanas: se agrega una sesión el 07/09.
    const temprana: SesionDelGrafico = {
      sesionId: 's0',
      fecha: '2026-09-07',
      numero: 0,
      dolor: 8,
      refiere: null,
      practicas: [],
    };
    const { fixture, html } = montar({ ...base, sesiones: [temprana, ...base.sesiones] });
    const elegido = () =>
      html.querySelector<HTMLInputElement>('.segmentado-tactil__opcion input:checked')
        ?.parentElement?.textContent;
    expect(elegido()?.trim()).toBe('Últimas 4 semanas');
    // Del 11/11 al 11/12: las 4 sesiones después del hueco.
    expect(textos(html, '.sesiones__fecha')).toEqual(['26/11', '30/11', '03/12', '07/12']);

    elegir(fixture, 'Todo el caso');
    expect(elegido()?.trim()).toBe('Todo el caso');
    expect(html.querySelectorAll('.sesiones__vertical')).toHaveLength(14);
  });

  it('Marta (9 semanas) abre en todo el caso; Lucas también, con 3 sesiones', () => {
    const elegido = (html: HTMLElement) =>
      html
        .querySelector<HTMLInputElement>('.segmentado-tactil__opcion input:checked')
        ?.parentElement?.textContent?.trim();
    const deMarta = montar(marta());
    expect(elegido(deMarta.html)).toBe('Todo el caso');

    elegir(deMarta.fixture, 'Últimas 4 semanas');
    expect(deMarta.html.querySelectorAll('.sesiones__vertical')).toHaveLength(4);

    const deLucas = montar(lucas());
    expect(elegido(deLucas.html)).toBe('Todo el caso');
    expect(deLucas.html.querySelectorAll('.sesiones__vertical')).toHaveLength(3);
    expect(textos(deLucas.html, '.sesiones__refiere')).toEqual(['mejor', 'igual']);
    expect(deLucas.html.querySelectorAll('.sesiones__clave--hueco')).toHaveLength(0);
  });

  it('el globo se abre con el foco del teclado y las flechas recorren las sesiones', () => {
    const { fixture, html } = montar(lucas());
    const botones = [...html.querySelectorAll<HTMLButtonElement>('.sesiones__punto')];
    expect(botones).toHaveLength(3);
    // Una sola parada de tabulación: la sesión más reciente.
    expect(botones.map((b) => b.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
    expect(botones[2].getAttribute('aria-label')).toBe(
      '09/12 · sesión 3 · dolor 5 · refiere: igual que la sesión anterior',
    );

    botones[2].dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')?.textContent?.trim()).toBe(
      '09/12 · sesión 3 · dolor 5 · refiere: igual que la sesión anterior',
    );

    botones[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')?.textContent?.trim()).toBe(
      '01/12 · sesión 1 · dolor 6',
    );
    expect(botones[0].getAttribute('tabindex')).toBe('0');

    botones[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')).toBeNull();
  });

  it('el globo también se abre con el puntero', () => {
    const { fixture, html } = montar(marta());
    const boton = html.querySelectorAll<HTMLButtonElement>('.sesiones__punto')[9];
    boton.dispatchEvent(new Event('pointerenter'));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')?.textContent?.trim()).toBe(
      '26/11 · sesión 10 · dolor 5 · refiere: peor que la sesión anterior',
    );
    boton.dispatchEvent(new Event('pointerleave'));
    fixture.detectChanges();
    expect(html.querySelector('.sesiones__globo')).toBeNull();
  });

  it('es una imagen con resumen y una tabla equivalente para el lector de pantalla', () => {
    const { html } = montar(marta());
    const svg = html.querySelector('svg')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(
      'Dolor y tratamientos en cada sesión, del 05/10 al 07/12: 13 sesiones, dolor de 7 a 3. ' +
        'Los datos están en la tabla que sigue.',
    );
    const filas = html.querySelectorAll('.visualmente-oculto table tbody tr');
    expect(filas).toHaveLength(13);
    expect(filas[6].textContent).toContain('Ejercicios terapéuticos, Magnetoterapia');
  });

  it('sin sesiones lo dice en vez de dibujar', () => {
    const { html } = montar({ ...lucas(), sesiones: [] });
    expect(html.textContent).toContain('Todavía no hay sesiones cerradas en el caso.');
    expect(html.querySelector('svg')).toBeNull();
  });

  it('si empezó con dolor bajo no dibuja la referencia de −2 puntos', () => {
    const base = lucas();
    const { html } = montar(base, { alEmpezar: 2 });
    expect(textos(html, '.sesiones__referencia-texto')).toEqual(['Al empezar: 2']);
    expect(html.querySelector('.sesiones__clave--referencia')).toBeNull();
  });

  it(
    'pasa axe con Marta',
    async () => {
      const { html } = montar(marta());
      await esperarSinViolaciones(html);
    },
    TIMEOUT_AXE,
  );
});
