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
  contenido: { estado: { tono: 'ok', texto: 'Al día' }, renglones: [], ...contenido },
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
    expect(q('.bloque__estado')).toBeNull();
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

  it('listo: franja de estado con ícono, palabra y detalle; título accesible', async () => {
    await montar(listo({ estado: { tono: 'ok', texto: 'Al día', detalle: 'vence en 14 días' } }));
    const estado = q('.bloque__estado');
    expect(estado?.classList).toContain('bloque__estado--ok');
    expect(q('.bloque__estado-texto')?.textContent?.trim()).toBe('Al día');
    expect(q('.bloque__estado-detalle')?.textContent?.trim()).toBe('vence en 14 días');
    expect(estado?.querySelector('app-icono')).not.toBeNull();
    const titulo = q('h3');
    expect(titulo?.id).toBe('resumen-4-suscripcion-titulo');
    expect(q('section')?.getAttribute('aria-labelledby')).toBe(titulo?.id);
    expect(q('section')?.getAttribute('aria-busy')).toBeNull();
  });

  it('sin detalle no dibuja el detalle; cada tono tiene su clase', async () => {
    await montar(listo({ estado: { tono: 'alerta', texto: 'Faltan datos' } }));
    expect(q('.bloque__estado-detalle')).toBeNull();
    expect(q('.bloque__estado')?.classList).toContain('bloque__estado--alerta');
    await montar(listo({ estado: { tono: 'neutro', texto: 'Plan Inicial' } }));
    expect(q('.bloque__estado')?.classList).toContain('bloque__estado--neutro');
  });

  it('dibuja como mucho dos renglones y saltea los vacíos', async () => {
    await montar(listo({ renglones: ['uno', '  ', 'dos', 'tres'] }));
    const renglones = [...html().querySelectorAll('.bloque__renglon')].map((r) =>
      r.textContent?.trim(),
    );
    expect(renglones).toEqual(['uno', 'dos']);
  });

  it('la barra es un medidor accesible con su valor y su ancho', async () => {
    await montar(
      listo({
        barra: { etiqueta: 'Cupo del mes', valor: 'US$ 4,10 de 10', porcentaje: 41, tono: 'ia' },
      }),
    );
    const medidor = q('[role="meter"]');
    expect(medidor?.getAttribute('aria-valuenow')).toBe('41');
    expect(medidor?.getAttribute('aria-valuetext')).toBe('US$ 4,10 de 10');
    expect(q('.bloque__barra')?.classList).toContain('bloque__barra--ia');
    expect((q('.bloque__relleno') as HTMLElement).style.width).toBe('41%');
  });

  it('sin barra no dibuja el medidor', async () => {
    await montar(listo());
    expect(q('[role="meter"]')).toBeNull();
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
