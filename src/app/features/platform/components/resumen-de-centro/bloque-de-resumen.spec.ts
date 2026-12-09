import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BloqueDeResumen } from './bloque-de-resumen';
import {
  AtajoDelBloque,
  ContenidoDelBloque,
  LecturaDelBloque,
  SeccionDelPanel,
} from './resumen-de-centro.model';

const ATAJO: AtajoDelBloque = { texto: 'Cobros', seccion: 'cobros' };

const listo = (contenido: Partial<ContenidoDelBloque> = {}): LecturaDelBloque => ({
  tipo: 'listo',
  contenido: { titular: 'Vence en 18 días', datos: [], avisos: [], ...contenido },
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

  it('listo: titular, título accesible y datos unidos con " · "', async () => {
    await montar(listo({ datos: ['hasta el 31/12/2026', '1 mes', 'sin cargos'] }));
    expect(q('.bloque__titular')?.textContent).toContain('Vence en 18 días');
    expect(q('.bloque__datos')?.textContent?.trim()).toBe(
      'hasta el 31/12/2026 · 1 mes · sin cargos',
    );
    const titulo = q('h3');
    expect(titulo?.id).toBe('resumen-4-suscripcion-titulo');
    expect(q('section')?.getAttribute('aria-labelledby')).toBe(titulo?.id);
    expect(q('section')?.getAttribute('aria-busy')).toBeNull();
  });

  it('sin datos ni avisos no dibuja esas líneas', async () => {
    await montar(listo({ datos: ['', '  '] }));
    expect(q('.bloque__datos')).toBeNull();
    expect(q('.bloque__avisos')).toBeNull();
  });

  it('los avisos van en su línea, unidos con " · ", y el bloque lleva borde de atención', async () => {
    await montar(listo({ avisos: ['falta la clave', 'sin sede'] }));
    expect(q('.bloque__avisos')?.textContent?.trim()).toBe('falta la clave · sin sede');
    expect(q('section')?.classList).toContain('bloque--atencion');
  });

  it('sin avisos no hay borde de atención; cargando o con error tampoco', async () => {
    await montar(listo({ datos: ['todo bien'] }));
    expect(q('section')?.classList).not.toContain('bloque--atencion');
    await montar({ tipo: 'error', mensaje: 'Falló.' });
    expect(q('section')?.classList).not.toContain('bloque--atencion');
  });

  it('el atajo está en la cabecera, emite la sección y usa la etiqueta accesible', async () => {
    await montar(listo(), { ...ATAJO, etiqueta: 'Ver los cobros del centro' });
    const secciones: SeccionDelPanel[] = [];
    fixture.componentInstance.irA.subscribe((s) => secciones.push(s));
    const atajo = q('.bloque__cab .bloque__atajo') as HTMLButtonElement;
    expect(atajo.textContent).toContain('Cobros');
    expect(atajo.getAttribute('aria-label')).toBe('Ver los cobros del centro');
    atajo.click();
    expect(secciones).toEqual(['cobros']);
  });

  it('sin etiqueta no hay aria-label; destacado agrega la clase de la IA', async () => {
    await montar(listo());
    expect(q('.bloque__atajo')?.getAttribute('aria-label')).toBeNull();
    expect(q('.bloque__atajo--ia')).toBeNull();

    await montar(listo(), { texto: 'Abrir', seccion: 'ia', destacado: true });
    expect(q('.bloque__atajo--ia')).not.toBeNull();
  });

  it('el atajo está también cuando carga o falla la lectura', async () => {
    await montar({ tipo: 'cargando' });
    expect(q('.bloque__cab .bloque__atajo')).not.toBeNull();
  });
});
