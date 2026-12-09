import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DictadoStore } from '../../../../shared/dictado/dictado.store';
import { FichaDictada } from '../../models/dictado-de-ficha';
import {
  DictadoDeFicha,
  FRASES_DE_ESPERA,
  ResultadoDeDictado,
  SILENCIO_MS,
} from './dictado-de-ficha';

/** Un micrófono de mentira: graba al instante y transcribe cuando el test lo dice. */
class MicrofonoFalso {
  readonly dueno = signal<object | null>(null);
  private resolver: ((texto: string) => void) | null = null;
  private rechazar: ((error: unknown) => void) | null = null;

  readonly store: Partial<DictadoStore> = {
    disponible: (() => true) as unknown as DictadoStore['disponible'],
    grabando: (dueno: object) => this.dueno() === dueno,
    empezar: async (dueno: object) => {
      this.dueno.set(dueno);
    },
    cancelar: () => this.dueno.set(null),
    transcribir: () =>
      new Promise<string>((resolve, reject) => {
        this.dueno.set(null);
        this.resolver = resolve;
        this.rechazar = reject;
      }),
  };

  entrega(texto: string): void {
    this.resolver?.(texto);
  }

  falla(mensaje: string): void {
    this.rechazar?.({ mensaje });
  }
}

describe('DictadoDeFicha: la barra de dictado', () => {
  let microfono: MicrofonoFalso;
  let fixture: ComponentFixture<DictadoDeFicha>;
  let cargado: FichaDictada[];
  let ordenes: string[];
  let problemas: string[];

  beforeEach(async () => {
    microfono = new MicrofonoFalso();
    await TestBed.configureTestingModule({
      imports: [DictadoDeFicha],
      providers: [{ provide: DictadoStore, useValue: microfono.store }],
    }).compileComponents();
    fixture = TestBed.createComponent(DictadoDeFicha);
    cargado = [];
    ordenes = [];
    problemas = [];
    fixture.componentInstance.cargar.subscribe((f) => cargado.push(f));
    fixture.componentInstance.ordenar.subscribe((t) => ordenes.push(t));
    fixture.componentInstance.problema.subscribe((p) => problemas.push(p));
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
    fixture.destroy();
  });

  function raiz(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function paso(): string | null {
    return raiz().querySelector('.barra')?.getAttribute('data-paso') ?? null;
  }

  function boton(texto: string): HTMLButtonElement {
    const hallado = Array.from(raiz().querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === texto || b.getAttribute('aria-label') === texto,
    );
    if (!hallado) {
      throw new Error(`No está el botón ${texto}`);
    }
    return hallado;
  }

  async function listo(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function grabarYTerminar(): Promise<void> {
    boton('Dictar la ficha').click();
    await listo();
    boton('Terminar el dictado y cargar').click();
    await listo();
  }

  it('en reposo invita a dictar y explica qué decir', () => {
    expect(paso()).toBe('reposo');
    expect(raiz().textContent).toContain('Dictar ficha');
    expect(raiz().textContent).toContain('empezá con «sacá»');
  });

  it('grabando muestra el tiempo y deja cancelar sin cargar nada', async () => {
    vi.useFakeTimers();
    boton('Dictar la ficha').click();
    await listo();
    expect(paso()).toBe('grabando');
    expect(raiz().textContent).toContain('Escuchando · 0:00');

    vi.advanceTimersByTime(3000);
    fixture.detectChanges();
    expect(raiz().textContent).toContain('Escuchando · 0:03');

    boton('Cancelar').click();
    await listo();
    expect(paso()).toBe('reposo');
    expect(cargado).toEqual([]);
  });

  it('mientras procesa no deja la pantalla vacía: muestra la etapa real y luego la siguiente', async () => {
    await grabarYTerminar();

    expect(paso()).toBe('procesando');
    expect(raiz().querySelector('.barra__etapa--actual')?.textContent).toContain(
      'Transcribiendo tu voz…',
    );
    expect(raiz().querySelector('[role="status"]')?.textContent).toContain(
      'Transcribiendo tu voz…',
    );

    // La pantalla guarda: la barra sigue en "Cargando en la ficha" con lo anterior tildado.
    fixture.componentRef.setInput('cargando', true);
    microfono.entrega('Peso 80, tiene diabetes');
    await listo();

    expect(cargado).toHaveLength(1);
    expect(cargado[0].pesoKg).toBe(80);
    expect(paso()).toBe('procesando');
    const hechas = Array.from(raiz().querySelectorAll('.barra__etapa--hecha')).map((e) =>
      e.textContent?.trim(),
    );
    expect(hechas).toEqual(['Transcribiendo tu voz', 'Entendiendo los datos']);
    expect(raiz().querySelector('.barra__etapa--actual')?.textContent).toContain(
      'Cargando en la ficha…',
    );

    fixture.componentRef.setInput('cargando', false);
    fixture.detectChanges();
    expect(paso()).toBe('reposo');
  });

  it('si una etapa tarda, acompaña con una frase que va cambiando', async () => {
    vi.useFakeTimers();
    boton('Dictar la ficha').click();
    await listo();
    boton('Terminar el dictado y cargar').click();
    await listo();
    expect(raiz().querySelector('.barra__compania')).toBeNull();

    vi.advanceTimersByTime(SILENCIO_MS + 300);
    fixture.detectChanges();
    expect(raiz().querySelector('.barra__compania')?.textContent?.trim()).toBe(FRASES_DE_ESPERA[0]);

    vi.advanceTimersByTime(3600);
    fixture.detectChanges();
    expect(raiz().querySelector('.barra__compania')?.textContent?.trim()).toBe(FRASES_DE_ESPERA[1]);
  });

  it('una orden de borrado no se carga: se pasa a la pantalla', async () => {
    await grabarYTerminar();
    microfono.entrega('Sacá la diabetes');
    await listo();

    expect(ordenes).toEqual(['Sacá la diabetes']);
    expect(cargado).toEqual([]);
  });

  it('sin texto, sin datos reconocidos o con error del servidor avisa y vuelve a reposo', async () => {
    await grabarYTerminar();
    microfono.entrega('');
    await listo();
    await grabarYTerminar();
    microfono.entrega('hola qué tal');
    await listo();
    await grabarYTerminar();
    microfono.falla('El servicio de dictado no responde');
    await listo();

    expect(problemas[0]).toContain('No se entendió el dictado');
    expect(problemas[1]).toContain('No reconocí ningún dato en «hola qué tal»');
    expect(problemas[2]).toBe('El servicio de dictado no responde');
    expect(cargado).toEqual([]);
    expect(paso()).toBe('reposo');
  });

  describe('resultado', () => {
    const resultado: ResultadoDeDictado = {
      vez: 1,
      cambios: [
        { clave: 'ocupacion', rotulo: 'Ocupación', valor: 'Docente' },
        { clave: 'peso', rotulo: 'Peso', valor: '70 kg' },
        { clave: 'altura', rotulo: 'Altura', valor: '175 cm' },
        { clave: 'actividad', rotulo: 'Actividad', valor: 'Regular' },
        { clave: 'cond:DIABETES', rotulo: 'Condición', valor: 'Diabetes' },
        { clave: 'ant:3', rotulo: 'Alergia', valor: 'Penicilina' },
        { clave: 'quitado:x', rotulo: 'Condición', valor: 'Artrosis', quitado: true },
      ],
    };

    beforeEach(() => {
      fixture.componentRef.setInput('resultado', resultado);
      fixture.componentRef.setInput('deshacibles', 2);
      fixture.detectChanges();
    });

    it('cuenta lo cargado y lo quitado, y cada chip entra después del anterior', () => {
      expect(paso()).toBe('resultado');
      expect(raiz().querySelector('.barra strong')?.textContent?.trim()).toBe(
        'Se cargaron 6 datos y se quitó 1 dato',
      );
      const chips = Array.from(raiz().querySelectorAll<HTMLElement>('.barra__chip'));
      expect(chips.map((c) => c.textContent?.trim())).toEqual([
        'Docente',
        '70 kg',
        '175 cm',
        'Regular',
        'Diabetes',
        '+2',
      ]);
      expect(chips.map((c) => c.style.animationDelay)).toEqual([
        '0ms',
        '165ms',
        '330ms',
        '495ms',
        '660ms',
        '825ms',
      ]);
      expect(raiz().querySelector('[role="status"]')?.textContent).toContain('Penicilina');
    });

    it('«Ver cambios» abre la lista completa con lo quitado tachado', () => {
      boton('Ver cambios').click();
      fixture.detectChanges();

      const filas = raiz().querySelectorAll('.barra__cambio');
      expect(filas).toHaveLength(7);
      expect(filas[6].classList).toContain('barra__cambio--quitado');
      expect(filas[6].textContent).toContain('−');
      expect(boton('Ocultar cambios').getAttribute('aria-expanded')).toBe('true');
    });

    it('deshacer y «Listo» avisan a la pantalla', () => {
      let deshecho = 0;
      let cerrado = 0;
      fixture.componentInstance.deshacer.subscribe(() => deshecho++);
      fixture.componentInstance.cerrar.subscribe(() => cerrado++);

      boton('Deshacer el último dictado (quedan 2)').click();
      boton('Listo').click();

      expect(deshecho).toBe(1);
      expect(cerrado).toBe(1);
    });

    it('una orden pendiente ocupa el lugar del resultado y el micrófono espera', () => {
      fixture.componentRef.setInput('conOrden', true);
      fixture.detectChanges();
      expect(paso()).toBe('reposo');
      expect(raiz().querySelector('.barra__chips')).toBeNull();
      expect(raiz().querySelector<HTMLButtonElement>('.barra__mic')?.disabled).toBe(true);
    });

    it('el micrófono es el mismo botón y queda último en todos los estados', async () => {
      const ultimo = () => raiz().querySelector('.barra__acciones')?.lastElementChild;
      const mic = ultimo();
      expect(mic?.classList).toContain('barra__mic');

      fixture.componentRef.setInput('resultado', null);
      fixture.detectChanges();
      expect(ultimo()).toBe(mic);

      boton('Dictar la ficha').click();
      await listo();
      expect(paso()).toBe('grabando');
      expect(ultimo()).toBe(mic);
      expect(mic?.getAttribute('aria-label')).toBe('Terminar el dictado y cargar');
    });
  });
});
