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
  contenido: { titular: 'Plan Inicial', renglones: [], ...contenido },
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

  it('listo: titular en texto, sin ícono ni borde si no pide acción; título accesible', async () => {
    await montar(listo({ titular: 'US$ 4,10 de 10', detalle: '41 %' }));
    expect(q('.bloque__titular-texto')?.textContent?.trim()).toBe('US$ 4,10 de 10');
    expect(q('.bloque__detalle')?.textContent?.trim()).toBe('41 %');
    expect(q('.bloque__titular app-icono')).toBeNull();
    expect(q('section')?.classList).not.toContain('bloque--atencion');
    const titulo = q('h3');
    expect(titulo?.id).toBe('resumen-4-suscripcion-titulo');
    expect(q('section')?.getAttribute('aria-labelledby')).toBe(titulo?.id);
    expect(q('section')?.getAttribute('aria-busy')).toBeNull();
  });

  it('con atención: titular ámbar con ícono de advertencia y borde del bloque', async () => {
    await montar(listo({ titular: 'Faltan datos', atencion: true }));
    expect(q('.bloque__titular')?.classList).toContain('bloque__titular--atencion');
    expect(q('.bloque__titular app-icono')).not.toBeNull();
    expect(q('section')?.classList).toContain('bloque--atencion');
  });

  it('un renglón con aviso también marca el borde y va en ámbar', async () => {
    await montar(listo({ renglones: [{ texto: '1 invitación sin aceptar', aviso: true }] }));
    expect(q('.bloque__renglon--aviso')?.textContent?.trim()).toBe('1 invitación sin aceptar');
    expect(q('section')?.classList).toContain('bloque--atencion');
  });

  it('sin titular solo dibuja los renglones; como mucho tres y sin los vacíos', async () => {
    await montar(
      listo({
        titular: null,
        renglones: [
          { fuerte: '20', texto: 'pacientes' },
          { texto: '  ' },
          { fuerte: '2', texto: 'profesionales' },
          { fuerte: '1', texto: 'sede' },
          { texto: 'Sobra' },
        ],
      }),
    );
    expect(q('.bloque__titular')).toBeNull();
    const renglones = [...html().querySelectorAll('.bloque__renglon')].map((r) =>
      r.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(renglones).toEqual(['20 pacientes', '2 profesionales', '1 sede']);
  });

  it('la parte fuerte va en negrita, antes o al final', async () => {
    await montar(
      listo({
        renglones: [
          { fuerte: '20', texto: 'pacientes' },
          { texto: 'Sedes', fuerte: 'sin límite', fuerteAlFinal: true },
        ],
      }),
    );
    const [uno, dos] = [...html().querySelectorAll('.bloque__renglon')];
    expect(uno.querySelector('b')?.textContent).toBe('20');
    expect(uno.textContent?.replace(/\s+/g, ' ').trim()).toBe('20 pacientes');
    expect(dos.textContent?.replace(/\s+/g, ' ').trim()).toBe('Sedes sin límite');
  });

  it('la barra es un medidor accesible con su ancho; en alerta cambia de clase', async () => {
    await montar(listo({ titular: 'US$ 4,10 de 10', barra: { porcentaje: 41 } }));
    const medidor = q('[role="meter"]');
    expect(medidor?.getAttribute('aria-valuenow')).toBe('41');
    expect(medidor?.getAttribute('aria-valuetext')).toBe('US$ 4,10 de 10');
    expect((q('.bloque__relleno') as HTMLElement).style.width).toBe('41%');
    expect(medidor?.classList).not.toContain('bloque__riel--alerta');
    await montar(listo({ barra: { porcentaje: 100, alerta: true } }));
    expect(q('[role="meter"]')?.classList).toContain('bloque__riel--alerta');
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
