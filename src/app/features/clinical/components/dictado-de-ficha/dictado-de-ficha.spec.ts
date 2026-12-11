import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DictadoStore } from '../../../../shared/dictado/dictado.store';
import { ItemDeFichaIa } from '../../models/union-de-dictados';
import {
  DictadoDeFicha,
  DictadoEntendido,
  FRASES_DE_ESPERA,
  PLAZO_IA_MS,
  ResolucionDeDuda,
  ResultadoDeDictado,
  SILENCIO_MS,
} from './dictado-de-ficha';

/** Un micrófono de mentira: graba al instante y transcribe cuando el test lo dice. */
class MicrofonoFalso {
  readonly dueno = signal<object | null>(null);
  private resolver: ((texto: string) => void) | null = null;
  private rechazar: ((error: unknown) => void) | null = null;
  /** Lo que contesta el modelo; por defecto, un centro sin IA (el dictado sigue con las reglas). */
  propuesta: (texto: string) => Promise<readonly ItemDeFichaIa[]> = () =>
    Promise.reject({ mensaje: 'Sin IA', causa: 'deshabilitado' });

  readonly store: Partial<DictadoStore> = {
    disponible: (() => true) as unknown as DictadoStore['disponible'],
    grabando: (dueno: object) => this.dueno() === dueno,
    empezar: async (dueno: object) => {
      this.dueno.set(dueno);
    },
    cancelar: () => this.dueno.set(null),
    proponerFicha: (texto: string) => this.propuesta(texto),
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
  let cargado: DictadoEntendido[];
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
    // Unos saltos más que antes: el modelo se espera con una carrera contra el plazo.
    for (let i = 0; i < 8; i++) {
      await Promise.resolve();
    }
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
    expect(cargado[0].directo.pesoKg).toBe(80);
    expect(cargado[0].via).toBe('reglas');
    expect(cargado[0].sinIa).toBe(false);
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

  describe('las dos vías: modelo y reglas', () => {
    const item = (campo: ItemDeFichaIa['campo'], valor: string): ItemDeFichaIa => ({
      campo,
      valor,
      origen: 'MODELO',
    });

    it('pide al modelo y a las reglas con el mismo texto y une lo que dicen', async () => {
      const pedidos: string[] = [];
      microfono.propuesta = (texto) => {
        pedidos.push(texto);
        return Promise.resolve([item('PESO', '80')]);
      };
      await grabarYTerminar();
      microfono.entrega('Peso 80, tiene diabetes');
      await listo();

      expect(pedidos).toEqual(['Peso 80, tiene diabetes']);
      expect(cargado).toHaveLength(1);
      expect(cargado[0].via).toBe('ia');
      expect(cargado[0].directo.pesoKg).toBe(80);
      // Solo las reglas vieron la diabetes: queda por confirmar, no se carga sola.
      expect(cargado[0].directo.condiciones).toEqual([]);
      expect(cargado[0].porConfirmar.map((d) => d.clave)).toEqual(['condicion:DIABETES']);
      expect(cargado[0].sinIa).toBe(false);
    });

    it('si el modelo falla sigue solo con las reglas y lo avisa', async () => {
      microfono.propuesta = () => Promise.reject({ mensaje: 'Caído', causa: 'no-disponible' });
      await grabarYTerminar();
      microfono.entrega('Peso 80, tiene diabetes');
      await listo();

      expect(cargado[0].via).toBe('reglas');
      expect(cargado[0].directo.condiciones).toEqual(['DIABETES']);
      expect(cargado[0].porConfirmar).toEqual([]);
      expect(cargado[0].sinIa).toBe(true);
    });

    it('si el modelo tarda más que el plazo sigue con las reglas', async () => {
      vi.useFakeTimers();
      microfono.propuesta = () => new Promise<never>(() => undefined);
      await grabarYTerminar();
      microfono.entrega('Peso 80');
      await vi.advanceTimersByTimeAsync(PLAZO_IA_MS - 1);
      expect(cargado).toEqual([]);

      await vi.advanceTimersByTimeAsync(2);
      expect(cargado).toHaveLength(1);
      expect(cargado[0].via).toBe('reglas');
      expect(cargado[0].directo.pesoKg).toBe(80);
      expect(cargado[0].sinIa).toBe(true);
    });

    it('si nada se reconoce en ninguna de las dos vías avisa como siempre', async () => {
      microfono.propuesta = () => Promise.resolve([]);
      await grabarYTerminar();
      microfono.entrega('hola qué tal');
      await listo();

      expect(cargado).toEqual([]);
      expect(problemas[0]).toContain('No reconocí ningún dato en «hola qué tal»');
    });

    it('un dictado que solo niega una condición se entiende: va a la pantalla para quitarla', async () => {
      microfono.propuesta = () =>
        Promise.resolve([
          {
            campo: 'CONDICION',
            valor: 'HIPERTENSION',
            origen: 'NEGADO',
            cita: 'no es hipertenso',
          },
        ]);
      await grabarYTerminar();
      microfono.entrega('No es hipertenso');
      await listo();

      expect(problemas).toEqual([]);
      expect(cargado).toHaveLength(1);
      expect(cargado[0].quitar).toEqual(['HIPERTENSION']);
      expect(cargado[0].porConfirmar).toEqual([]);
      expect(cargado[0].observaciones).toEqual([]);
    });

    it('sin IA, lo negado lo detectan las reglas y tampoco avisa «no reconocí»', async () => {
      microfono.propuesta = () => Promise.reject({ mensaje: 'Caído', causa: 'no-disponible' });
      await grabarYTerminar();
      microfono.entrega('Niega diabetes');
      await listo();

      expect(problemas).toEqual([]);
      expect(cargado[0].via).toBe('reglas');
      expect(cargado[0].quitar).toEqual(['DIABETES']);
    });

    it('lo que el modelo ubicó solo en Observaciones también cuenta como entendido', async () => {
      microfono.propuesta = () =>
        Promise.resolve([
          { campo: 'OBSERVACION', valor: 'Le duele al subir escaleras', origen: 'SIN_UBICAR' },
        ]);
      await grabarYTerminar();
      microfono.entrega('le duele al subir escaleras');
      await listo();

      expect(problemas).toEqual([]);
      expect(cargado[0].observaciones).toEqual(['Le duele al subir escaleras']);
    });
  });

  describe('por confirmar', () => {
    const resultado: ResultadoDeDictado = {
      vez: 1,
      cambios: [
        { clave: 'ocupacion', rotulo: 'Ocupación', valor: 'Docente' },
        { clave: 'peso', rotulo: 'Peso', valor: '70 kg' },
        { clave: 'altura', rotulo: 'Altura', valor: '175 cm' },
      ],
      porConfirmar: [
        {
          clave: 'actividad',
          campo: 'actividad',
          texto: 'Actividad física: Regular',
          valor: 'REGULAR',
          origen: 'reglas',
        },
        {
          clave: 'condicion:HIPERTENSION',
          campo: 'condicion',
          texto: 'Condición: Hipertensión',
          valor: 'HIPERTENSION',
          origen: 'reglas',
        },
      ],
    };
    let resoluciones: ResolucionDeDuda[];

    beforeEach(() => {
      resoluciones = [];
      fixture.componentInstance.resolver.subscribe((r) => resoluciones.push(r));
      fixture.componentRef.setInput('resultado', resultado);
      fixture.componentRef.setInput('deshacibles', 1);
      fixture.detectChanges();
    });

    it('suma un chip con la cuenta y un panel con una fila por duda, sin mover los botones de la barra', () => {
      const chips = Array.from(raiz().querySelectorAll('.barra__chip')).map((c) =>
        c.textContent?.trim(),
      );
      expect(chips).toEqual(['Docente', '70 kg', '175 cm', '2 por confirmar']);
      expect(raiz().querySelector('.barra strong')?.textContent?.trim()).toBe(
        'Se cargaron 3 datos',
      );
      expect(raiz().querySelector('.barra__pendientes-cab')?.textContent?.trim()).toBe(
        'Por confirmar · 2',
      );
      const acciones = Array.from(raiz().querySelectorAll('.barra__acciones > *')).map(
        (b) => b.textContent?.trim() || b.getAttribute('aria-label'),
      );
      expect(acciones).toEqual(['Ver cambios', 'Listo', 'Deshacer', 'Dictar de nuevo']);
      // El panel está fuera de la fila de la barra.
      expect(raiz().querySelector('.barra__fila .barra__pendientes')).toBeNull();
      expect(raiz().querySelector('[role="status"]')?.textContent).toContain(
        'Faltan 2 por confirmar: Actividad física: Regular; Condición: Hipertensión.',
      );
    });

    it('cada fila tiene dos botones: Aceptar y Descartar', () => {
      const filas = Array.from(raiz().querySelectorAll('.barra__pendiente'));
      const botones = filas.map((f) =>
        Array.from(f.querySelectorAll('button')).map((b) => b.textContent?.trim()),
      );
      expect(botones).toEqual([
        ['Aceptar', 'Descartar'],
        ['Aceptar', 'Descartar'],
      ]);
      expect(filas[0].querySelector('button')?.getAttribute('aria-label')).toBe(
        'Aceptar Actividad física: Regular',
      );
    });

    it('aceptar y descartar avisan a la pantalla qué se decidió', () => {
      const fila = (i: number) => raiz().querySelectorAll('.barra__pendiente')[i];
      const botonDe = (i: number, etiqueta: string) =>
        Array.from(fila(i).querySelectorAll<HTMLButtonElement>('button')).find(
          (b) => b.textContent?.trim() === etiqueta,
        )!;
      botonDe(0, 'Aceptar').click();
      botonDe(1, 'Aceptar').click();
      botonDe(1, 'Descartar').click();

      expect(resoluciones).toEqual([
        { clave: 'actividad', eleccion: 'aceptar' },
        { clave: 'condicion:HIPERTENSION', eleccion: 'aceptar' },
        { clave: 'condicion:HIPERTENSION', eleccion: 'descartar' },
      ]);
    });

    it('mientras la pantalla aplica una decisión los botones esperan', () => {
      fixture.componentRef.setInput('resolviendo', true);
      fixture.detectChanges();
      const botones = Array.from(
        raiz().querySelectorAll<HTMLButtonElement>('.barra__pendiente button'),
      );
      expect(botones.every((b) => b.disabled)).toBe(true);
    });

    it('sin datos cargados todavía igual muestra la barra con el panel', () => {
      fixture.componentRef.setInput('resultado', { ...resultado, cambios: [] });
      fixture.detectChanges();
      expect(paso()).toBe('resultado');
      expect(raiz().querySelector('.barra strong')?.textContent?.trim()).toBe(
        'Todavía no se cargó ningún dato',
      );
    });

    it('la caída a solo reglas es una línea neutra y solo cuando la IA falló', () => {
      expect(raiz().querySelector('.barra__aviso')).toBeNull();
      fixture.componentRef.setInput('resultado', {
        ...resultado,
        porConfirmar: [],
        sinIa: true,
      });
      fixture.detectChanges();
      expect(raiz().querySelector('.barra__aviso')?.textContent?.trim()).toBe(
        'Esta vez se leyó sin la IA, solo con las reglas. Revisá que no falte nada.',
      );
      expect(raiz().querySelector('.barra__pendientes')).toBeNull();
      expect(raiz().querySelector('.barra__chip--pendiente')).toBeNull();
    });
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
