import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BloqueDeResumen } from './bloque-de-resumen';
import {
  AtajoDelBloque,
  ContenidoDelBloque,
  LecturaDelBloque,
  SeccionDelPanel,
} from './resumen-de-centro.model';

const ATAJO: AtajoDelBloque = { texto: 'Ver cobros', seccion: 'cobros' };

const listo = (contenido: Partial<ContenidoDelBloque> = {}): LecturaDelBloque => ({
  tipo: 'listo',
  contenido: { titular: 'Vence en 18 días', frases: [], ...contenido },
});

describe('BloqueDeResumen', () => {
  let fixture: ComponentFixture<BloqueDeResumen>;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const q = (selector: string): HTMLElement | null => html().querySelector(selector);

  async function montar(lectura: LecturaDelBloque, atajo: AtajoDelBloque = ATAJO): Promise<void> {
    fixture = TestBed.createComponent(BloqueDeResumen);
    fixture.componentRef.setInput('titulo', 'Suscripción');
    fixture.componentRef.setInput('idDelBloque', 'resumen-4-suscripcion');
    fixture.componentRef.setInput('lectura', lectura);
    fixture.componentRef.setInput('atajo', atajo);
    await fixture.whenStable();
  }

  it('cargando: avisa que lee y marca el bloque como ocupado', async () => {
    await montar({ tipo: 'cargando' });
    expect(q('[role="status"]')?.textContent).toContain('Leyendo');
    expect(q('section')?.getAttribute('aria-busy')).toBe('true');
    expect(q('.bloque__titular')).toBeNull();
  });

  it('error: muestra el mensaje y Reintentar emite reintentar', async () => {
    await montar({ tipo: 'error', mensaje: 'No se pudo leer.' });
    expect(q('[role="alert"]')?.textContent).toContain('No se pudo leer.');
    let reintentos = 0;
    fixture.componentInstance.reintentar.subscribe(() => reintentos++);
    const boton = [...html().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Reintentar'),
    );
    boton?.click();
    expect(reintentos).toBe(1);
  });

  it('listo: titular, bajada, estado y título accesible', async () => {
    await montar(
      listo({
        bajada: 'el 31/12/2026 · período de 1 mes',
        estado: { texto: 'Al día', tono: 'activa' },
      }),
    );
    expect(q('.bloque__titular')?.textContent).toContain('Vence en 18 días');
    expect(q('.bloque__bajada')?.textContent).toContain('período de 1 mes');
    expect(q('.marca-estado--activa')?.textContent).toContain('Al día');
    const titulo = q('h3');
    expect(titulo?.id).toBe('resumen-4-suscripcion-titulo');
    expect(q('section')?.getAttribute('aria-labelledby')).toBe(titulo?.id);
    expect(q('section')?.getAttribute('aria-busy')).toBeNull();
  });

  it('sin bajada ni frases no dibuja esos elementos', async () => {
    await montar(listo());
    expect(q('.bloque__bajada')).toBeNull();
    expect(q('.bloque__frases')).toBeNull();
  });

  it('pone los avisos primero y muestra como mucho tres frases', async () => {
    await montar(
      listo({
        frases: [
          { texto: 'Uno.' },
          { texto: 'Dos.' },
          { texto: 'Aviso tres.', aviso: true },
          { texto: 'Cuatro.' },
        ],
      }),
    );
    const frases = [...html().querySelectorAll('.bloque__frases li')];
    expect(frases.map((f) => f.textContent?.trim())).toEqual(['Aviso tres.', 'Uno.', 'Dos.']);
    expect(frases[0].classList).toContain('bloque__frase--aviso');
    expect(frases[1].classList).not.toContain('bloque__frase--aviso');
  });

  it('borde de atención: con un aviso sí, sin avisos no, y `atencion` manda', async () => {
    await montar(listo({ frases: [{ texto: 'Falta algo.', aviso: true }] }));
    expect(q('section')?.classList).toContain('bloque--atencion');

    await montar(listo({ frases: [{ texto: 'Todo bien.' }] }));
    expect(q('section')?.classList).not.toContain('bloque--atencion');

    await montar(listo({ frases: [{ texto: 'Todo bien.' }], atencion: true }));
    expect(q('section')?.classList).toContain('bloque--atencion');

    await montar(listo({ frases: [{ texto: 'Falta.', aviso: true }], atencion: false }));
    expect(q('section')?.classList).not.toContain('bloque--atencion');
  });

  it('cargando o con error no marca atención', async () => {
    await montar({ tipo: 'error', mensaje: 'Falló.' });
    expect(q('section')?.classList).not.toContain('bloque--atencion');
  });

  it('el atajo emite la sección', async () => {
    await montar(listo());
    const secciones: SeccionDelPanel[] = [];
    fixture.componentInstance.irA.subscribe((s) => secciones.push(s));
    (q('.bloque__pie button') as HTMLButtonElement).click();
    expect(secciones).toEqual(['cobros']);
    expect(q('.bloque__pie button')?.textContent).toContain('Ver cobros');
  });

  it('el atajo destacado es un botón y el común un enlace', async () => {
    await montar(listo(), { texto: 'Abrir IA', seccion: 'ia', destacado: true });
    expect(q('.bloque__atajo--destacado')?.classList).toContain('boton');
    expect(q('.bloque__atajo')).toBeNull();

    await montar(listo());
    expect(q('.bloque__atajo')).not.toBeNull();
    expect(q('.bloque__atajo--destacado')).toBeNull();
  });

  it('el atajo está también cuando carga o falla la lectura', async () => {
    await montar({ tipo: 'cargando' });
    expect(q('.bloque__pie button')).not.toBeNull();
  });
});
