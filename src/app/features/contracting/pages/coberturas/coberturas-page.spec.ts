import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { ReglaCoberturaResponseTipoEnum } from '../../../../api/generated/model/regla-cobertura-response';
import { CoberturasPage, porcentajeDeLaRegla, vigenciaDe } from './coberturas-page';

const FINANCIADORES = '/api/v1/coberturas/financiadores';
const PRACTICAS = '/api/v1/coberturas/practicas';
const reglasDe = (id: number): string => `/api/v1/financiadores/${id}/reglas-de-cobertura`;

const OSDE = {
  id: 31,
  nombre: 'OSDE',
  tipo: 'PREPAGA',
  planes: [
    { id: 210, nombre: '210', conExcepcion: true },
    { id: 310, nombre: '310', conExcepcion: false },
  ],
  reglas: 2,
};
const SWISS = {
  id: 40,
  nombre: 'Swiss Medical',
  tipo: 'PREPAGA',
  planes: [
    { id: 620, nombre: 'SMG20', conExcepcion: false },
    { id: 630, nombre: 'SMG30', conExcepcion: true },
  ],
  reglas: 1,
};

const SESION = {
  practicaId: 1,
  codigo: 'KIN-01',
  nombre: 'Sesión de kinesiología',
  propia: true,
  servicioId: 7,
  servicioNombre: 'Kinesiología y rehabilitación',
  arancel: 20000,
  moneda: 'ARS',
  arancelVersion: 3,
  porcentajeFinanciador: 0,
  pagaFinanciador: 0,
  coseguro: 20000,
  origen: 'PARTICULAR',
  reglaAplicada: 'Particular',
};
const HIDRO_OSDE_210 = {
  ...SESION,
  practicaId: 3,
  codigo: 'KIN-03',
  nombre: 'Hidrokinesia',
  arancel: 30000,
  porcentajeFinanciador: 50,
  pagaFinanciador: 15000,
  coseguro: 15000,
  origen: 'EXCEPCION',
  reglaAplicada: 'Excepción plan 210',
  regla: { id: 2, tipo: 'MONTO', valor: 15000, vigenciaDesde: '2026-03-01', vigenciaHasta: null },
};

const GENERAL = {
  id: 1,
  financiadorId: 31,
  planId: null,
  planNombre: null,
  servicioId: 7,
  servicioNombre: 'Kinesiología y rehabilitación',
  practicaId: null,
  practicaNombre: null,
  consultorioId: null,
  consultorioNombre: null,
  tipo: 'PORCENTAJE',
  valor: 80,
  vigenciaDesde: '2026-01-01',
  vigenciaHasta: null,
  vigente: true,
  version: 0,
};
const VENCIDA = {
  ...GENERAL,
  id: 5,
  valor: 70,
  vigenciaDesde: '2025-01-01',
  vigenciaHasta: '2025-12-31',
  vigente: false,
};

describe('CoberturasPage', () => {
  let httpMock: HttpTestingController;
  let avisos: AvisosStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CoberturasPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    avisos = TestBed.inject(AvisosStore);
  });

  afterEach(() => httpMock.verify());

  it('arranca en particular: el coseguro es el arancel y no se pueden cargar reglas', async () => {
    const fixture = await montar();
    const html = fixture.nativeElement as HTMLElement;

    expect(html.querySelector('#coberturas-titulo')?.textContent).toContain('Particular');
    expect(html.querySelector('tbody tr')?.textContent).toContain('$ 20.000,00');
    expect(botonNuevaRegla(html).disabled).toBe(true);
  });

  it('buscar un plan encuentra su obra social y al elegirla queda ese plan', async () => {
    const fixture = await montar();
    const html = fixture.nativeElement as HTMLElement;

    tipear(html.querySelector<HTMLInputElement>('#coberturas-obra-social'), 'SMG30');
    fixture.detectChanges();
    const opciones = html.querySelectorAll<HTMLElement>('[role="option"]');
    expect(opciones.length).toBe(1);

    opciones[0].click();
    const pedido = httpMock.expectOne((r) => r.url === PRACTICAS);
    expect(pedido.request.params.get('financiadorId')).toBe('40');
    expect(pedido.request.params.get('planId')).toBe('630');
    pedido.flush([]);
    httpMock.expectOne(reglasDe(40)).flush([]);
    fixture.detectChanges();

    const elegido = html.querySelector('.plan[aria-pressed="true"]');
    expect(elegido?.textContent).toContain('SMG30');
  });

  it('con una obra social muestra lo que paga, el coseguro y la regla aplicada', async () => {
    const fixture = await montar();
    await elegirOsde(fixture);
    const fila = (fixture.nativeElement as HTMLElement).querySelector('tbody tr');

    expect(fila?.textContent).toContain('50 %');
    expect(fila?.textContent).toContain('$ 15.000,00');
    expect(fila?.textContent).toContain('Excepción plan 210');
    expect(fila?.querySelector('.vigencia')?.getAttribute('aria-label')).toContain('Vigente.');
  });

  it('la pestaña Reglas resalta lo puntual y marca en rojo la no vigente', async () => {
    const fixture = await montar();
    await elegirOsde(fixture, [GENERAL, VENCIDA]);
    const html = fixture.nativeElement as HTMLElement;

    html.querySelector<HTMLButtonElement>('#pestana-reglas')?.click();
    fixture.detectChanges();
    const filas = html.querySelectorAll('#panel-reglas tbody tr');

    expect(filas.length).toBe(2);
    expect(filas[0].textContent).toContain('Todas las de Kinesiología y rehabilitación');
    expect(filas[0].textContent).toContain('80 %');
    expect(filas[1].classList).toContain('fila--atenuada');
    expect(filas[1].querySelector('.vigencia--no')?.getAttribute('aria-label')).toContain(
      'No vigente',
    );
  });

  it('una regla nueva muestra la vista previa del backend y al guardar pasa a Reglas', async () => {
    const fixture = await montar();
    await elegirOsde(fixture);
    const html = fixture.nativeElement as HTMLElement;
    const exito = vi.spyOn(avisos, 'exito');

    botonNuevaRegla(html).click();
    fixture.detectChanges();
    tipear(html.querySelector<HTMLInputElement>('#regla-valor'), '80');
    await new Promise((listo) => setTimeout(listo, 350));
    const simulacion = httpMock.expectOne(`${reglasDe(31)}/simular`);
    expect(simulacion.request.body).toEqual(
      expect.objectContaining({ tipo: 'PORCENTAJE', valor: 80 }),
    );
    // V72: las reglas nuevas no llevan servicio.
    expect(simulacion.request.body).not.toHaveProperty('servicioId');
    simulacion.flush({
      frase: 'OSDE (todos los planes) paga el 80% del arancel en todas las prácticas.',
      practicaId: 1,
      practicaNombre: 'Sesión de kinesiología',
      arancel: 20000,
      pagaFinanciador: 16000,
      coseguro: 4000,
      superaElArancel: false,
    });
    fixture.detectChanges();
    expect(html.querySelector('.vista-previa')?.textContent).toContain('$ 4.000,00');

    html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();
    const alta = httpMock.expectOne((r) => r.method === 'POST' && r.url === reglasDe(31));
    expect(alta.request.body.expectedVersion).toBeUndefined();
    alta.flush(GENERAL);
    httpMock.expectOne(reglasDe(31)).flush([GENERAL]);
    httpMock.expectOne((r) => r.url === PRACTICAS).flush([HIDRO_OSDE_210]);
    httpMock.expectOne(FINANCIADORES).flush([OSDE, SWISS]);
    fixture.detectChanges();

    expect(exito).toHaveBeenCalledWith('Regla cargada', expect.anything());
    expect(html.querySelector('#panel-reglas')).not.toBeNull();
  });

  it('una regla igual con vigencia superpuesta se informa dentro del formulario', async () => {
    const fixture = await montar();
    await elegirOsde(fixture);
    const html = fixture.nativeElement as HTMLElement;

    botonNuevaRegla(html).click();
    fixture.detectChanges();
    tipear(html.querySelector<HTMLInputElement>('#regla-valor'), '85');
    html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();
    httpMock
      .expectOne((r) => r.method === 'POST' && r.url === reglasDe(31))
      .flush(
        {
          type: 'https://akine.app/problems/regla-cobertura-solapada',
          title: 'Regla de cobertura superpuesta',
          status: 409,
          detail: 'Ya existe una regla igual con vigencia superpuesta.',
        },
        { status: 409, statusText: 'Conflict' },
      );
    httpMock.match(`${reglasDe(31)}/simular`).forEach((r) => r.flush(null));
    fixture.detectChanges();

    expect(html.querySelector('app-panel-lateral app-alerta')?.textContent).toContain(
      'Se superpone con otra regla',
    );
  });

  it('el porcentaje fuera de rango no sale al servidor', async () => {
    const fixture = await montar();
    await elegirOsde(fixture);
    const html = fixture.nativeElement as HTMLElement;

    botonNuevaRegla(html).click();
    fixture.detectChanges();
    tipear(html.querySelector<HTMLInputElement>('#regla-valor'), '120');
    html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();
    fixture.detectChanges();

    expect(html.querySelector('app-panel-lateral app-alerta')?.textContent).toContain(
      'entre 0 y 100',
    );
    httpMock.expectNone((r) => r.method === 'POST' && r.url === reglasDe(31));
  });

  it('editar el arancel manda la versión leída y recarga las prácticas', async () => {
    const fixture = await montar();
    const html = fixture.nativeElement as HTMLElement;

    html.querySelector<HTMLButtonElement>('.coberturas__accion button')?.click();
    fixture.detectChanges();
    tipear(html.querySelector<HTMLInputElement>('#arancel-importe'), '22000');
    html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();

    const pedido = httpMock.expectOne('/api/v1/coberturas/practicas/1/arancel');
    expect(pedido.request.body).toEqual({ arancel: 22000, expectedVersion: 3 });
    pedido.flush({ ...SESION, arancel: 22000, coseguro: 22000 });
    httpMock.expectOne((r) => r.url === PRACTICAS).flush([{ ...SESION, arancel: 22000 }]);
  });

  describe('ícono de vigencia', () => {
    it('verde si se aplica hoy, rojo si venció o no empezó', () => {
      expect(vigenciaDe('2026-01-01', null, '2026-11-30')).toEqual({
        vigente: true,
        texto: expect.stringContaining('Vigente desde'),
      });
      expect(vigenciaDe('2025-01-01', '2025-12-31', '2026-11-30').vigente).toBe(false);
      expect(vigenciaDe('2027-01-01', null, '2026-11-30').texto).toContain('Empieza el');
      expect(vigenciaDe(undefined, null, '2026-11-30').vigente).toBe(false);
    });
  });

  it('el porcentaje de una regla dice 100 % si cubre todo y "No se atiende" si excluye', () => {
    const regla = (tipo: ReglaCoberturaResponseTipoEnum, valor: number | null = null) => ({
      ...GENERAL,
      tipo,
      valor,
    });
    expect(porcentajeDeLaRegla(regla(ReglaCoberturaResponseTipoEnum.TOTAL))).toBe('100 %');
    expect(porcentajeDeLaRegla(regla(ReglaCoberturaResponseTipoEnum.NO_CUBRE))).toBe(
      'No se atiende',
    );
    expect(porcentajeDeLaRegla(regla(ReglaCoberturaResponseTipoEnum.MONTO, 15000))).toBe('—');
  });

  it('si no se pueden leer las obras sociales ni las prácticas, lo dice y deja reintentar', async () => {
    const fixture = await montar({ fallar: true });
    const html = fixture.nativeElement as HTMLElement;

    expect(html.textContent).toContain('No pudimos leer las obras sociales');
    expect(html.textContent).toContain('No pudimos calcular los coseguros');

    [...html.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.includes('Reintentar'))
      ?.click();
    httpMock.expectOne(FINANCIADORES).flush([OSDE]);
    fixture.detectChanges();
    expect(html.textContent).not.toContain('No pudimos leer las obras sociales');
    expect(html.querySelector('#coberturas-obra-social')).not.toBeNull();
  });

  it('con más de cuatro sedes usa un selector, y cambiar de sede recalcula', async () => {
    const sedes = [1, 2, 3, 4, 5].map((id) => ({ id, name: `Sede ${id}` }));
    const fixture = await montar({ sedes });
    const html = fixture.nativeElement as HTMLElement;
    const selector = html.querySelector<HTMLSelectElement>('#coberturas-sede');

    expect(selector).not.toBeNull();
    selector!.value = '5';
    selector!.dispatchEvent(new Event('change'));
    const pedido = httpMock.expectOne((r) => r.url === PRACTICAS);
    expect(pedido.request.params.get('consultorioId')).toBe('5');
    pedido.flush([SESION]);
  });

  it('con una sola sede no muestra la sede: no hay qué elegir', async () => {
    const fixture = await montar({ sedes: [{ id: 3, name: 'Centro' }] });
    const html = fixture.nativeElement as HTMLElement;

    expect(html.querySelector('.coberturas__sede')).toBeNull();
    expect(html.textContent).not.toContain('Sede:');
  });

  it('una búsqueda sin coincidencias lo dice, en el buscador y en la tabla', async () => {
    const fixture = await montar();
    const html = fixture.nativeElement as HTMLElement;

    tipear(html.querySelector<HTMLInputElement>('#coberturas-obra-social'), 'zzz');
    tipear(html.querySelector<HTMLInputElement>('#buscar-practica'), 'zzz');
    fixture.detectChanges();

    expect(html.textContent).toContain('No hay coincidencias para «zzz».');
    expect(html.textContent).toContain('No encontramos prácticas');
  });

  it('volver a Particular saca la obra social del pedido', async () => {
    const fixture = await montar();
    await elegirOsde(fixture);
    const html = fixture.nativeElement as HTMLElement;

    elegirOpcion(fixture, 'Particular');
    const pedido = httpMock.expectOne((r) => r.url === PRACTICAS);
    expect(pedido.request.params.has('financiadorId')).toBe(false);
    pedido.flush([SESION]);
    fixture.detectChanges();
    expect(html.querySelector('#coberturas-titulo')?.textContent).toContain('Particular');
  });

  it('editar una regla de monto fijo la precarga y manda la versión leída', async () => {
    const monto = {
      ...GENERAL,
      id: 2,
      planId: 210,
      planNombre: '210',
      practicaId: 3,
      practicaNombre: 'Hidrokinesia',
      tipo: 'MONTO',
      valor: 15000,
      version: 4,
    };
    const fixture = await montar();
    await elegirOsde(fixture, [GENERAL, monto]);
    const html = fixture.nativeElement as HTMLElement;

    html.querySelector<HTMLButtonElement>('#pestana-reglas')?.click();
    fixture.detectChanges();
    html.querySelectorAll<HTMLButtonElement>('#panel-reglas tbody tr button')[1]?.click();
    fixture.detectChanges();
    expect(html.querySelector<HTMLInputElement>('#regla-valor')?.value).toBe('15000.00');
    expect(html.querySelector<HTMLSelectElement>('#regla-plan')?.value).toBe('210');

    html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();
    const edicion = httpMock.expectOne((r) => r.method === 'PUT' && r.url === `${reglasDe(31)}/2`);
    expect(edicion.request.body).toEqual(
      expect.objectContaining({ tipo: 'MONTO', valor: 15000, planId: 210, expectedVersion: 4 }),
    );
    httpMock.match(`${reglasDe(31)}/simular`).forEach((r) => r.flush(null));
  });

  it('cubre todo y no se atiende no piden valor', async () => {
    const fixture = await montar();
    await elegirOsde(fixture);
    const html = fixture.nativeElement as HTMLElement;

    botonNuevaRegla(html).click();
    fixture.detectChanges();
    html
      .querySelector<HTMLInputElement>('app-panel-lateral app-segmentado input[value="TOTAL"]')
      ?.click();
    fixture.detectChanges();

    expect(html.querySelector('#regla-valor')).toBeNull();
    html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();
    const alta = httpMock.expectOne((r) => r.method === 'POST' && r.url === reglasDe(31));
    expect(alta.request.body.valor).toBeUndefined();
    httpMock.match(`${reglasDe(31)}/simular`).forEach((r) => r.flush(null));
  });

  describe('validaciones antes de salir al servidor', () => {
    async function abrirNuevaRegla(): Promise<ComponentFixture<CoberturasPage>> {
      const fixture = await montar();
      await elegirOsde(fixture);
      botonNuevaRegla(fixture.nativeElement as HTMLElement).click();
      fixture.detectChanges();
      return fixture;
    }

    function enviar(fixture: ComponentFixture<CoberturasPage>): string {
      const html = fixture.nativeElement as HTMLElement;
      html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();
      fixture.detectChanges();
      return html.querySelector('app-panel-lateral app-alerta')?.textContent ?? '';
    }

    function sinAlta(): void {
      httpMock.expectNone((r) => r.method === 'POST' && r.url === reglasDe(31));
      httpMock.match(`${reglasDe(31)}/simular`).forEach((r) => r.flush(null));
    }

    it('"Vigente hasta" anterior a "Vigente desde" se rechaza', async () => {
      const fixture = await abrirNuevaRegla();
      const html = fixture.nativeElement as HTMLElement;
      tipear(html.querySelector<HTMLInputElement>('#regla-valor'), '50');
      tipear(html.querySelector<HTMLInputElement>('#regla-desde'), '2026-06-01');
      tipear(html.querySelector<HTMLInputElement>('#regla-hasta'), '2026-05-01');

      expect(enviar(fixture)).toContain('no puede ser anterior');
      sinAlta();
    });

    it('sin "Vigente desde" pide la fecha', async () => {
      const fixture = await abrirNuevaRegla();
      const html = fixture.nativeElement as HTMLElement;
      tipear(html.querySelector<HTMLInputElement>('#regla-valor'), '50');
      tipear(html.querySelector<HTMLInputElement>('#regla-desde'), '');

      expect(enviar(fixture)).toContain('Vigente desde');
      sinAlta();
    });

    it('un monto fijo negativo se rechaza', async () => {
      const fixture = await abrirNuevaRegla();
      const html = fixture.nativeElement as HTMLElement;
      html
        .querySelector<HTMLInputElement>('app-panel-lateral app-segmentado input[value="MONTO"]')
        ?.click();
      fixture.detectChanges();
      tipear(html.querySelector<HTMLInputElement>('#regla-valor'), '-5');

      expect(enviar(fixture)).toContain('0 o más');
      sinAlta();
    });

    it('con sede y "Vigente hasta" los manda en el pedido', async () => {
      const fixture = await abrirNuevaRegla();
      const html = fixture.nativeElement as HTMLElement;
      tipear(html.querySelector<HTMLInputElement>('#regla-valor'), '60');
      const sede = html.querySelector<HTMLSelectElement>('#regla-sede');
      sede!.value = sede!.options[sede!.options.length - 1].value;
      sede!.dispatchEvent(new Event('change'));
      tipear(html.querySelector<HTMLInputElement>('#regla-desde'), '2026-01-01');
      tipear(html.querySelector<HTMLInputElement>('#regla-hasta'), '2026-12-31');

      enviar(fixture);
      const alta = httpMock.expectOne((r) => r.method === 'POST' && r.url === reglasDe(31));
      expect(alta.request.body).toEqual(
        expect.objectContaining({ consultorioId: 4, vigenciaHasta: '2026-12-31', valor: 60 }),
      );
      httpMock.match(`${reglasDe(31)}/simular`).forEach((r) => r.flush(null));
    });

    it('un arancel negativo se rechaza', async () => {
      const fixture = await montar();
      const html = fixture.nativeElement as HTMLElement;
      html.querySelector<HTMLButtonElement>('.coberturas__accion button')?.click();
      fixture.detectChanges();
      tipear(html.querySelector<HTMLInputElement>('#arancel-importe'), '-1');
      html.querySelector<HTMLFormElement>('app-panel-lateral form')?.requestSubmit();
      fixture.detectChanges();

      expect(html.querySelector('#arancel-importe-error')?.textContent).toContain('0 o más');
      httpMock.expectNone('/api/v1/coberturas/practicas/1/arancel');
    });
  });

  interface OpcionesDeMontaje {
    readonly sedes?: readonly { readonly id: number; readonly name: string }[];
    readonly fallar?: boolean;
  }

  async function montar(
    opciones: OpcionesDeMontaje = {},
  ): Promise<ComponentFixture<CoberturasPage>> {
    const sedes = opciones.sedes ?? [
      { id: 3, name: 'Centro' },
      { id: 4, name: 'Norte' },
    ];
    const error = { status: 500, statusText: 'Server Error' };
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_CONVENIO_MANAGE] });

    const fixture = TestBed.createComponent(CoberturasPage);
    fixture.detectChanges();
    const financiadores = httpMock.expectOne(FINANCIADORES);
    if (opciones.fallar) {
      financiadores.flush(null, error);
    } else {
      financiadores.flush([OSDE, SWISS]);
    }
    httpMock
      .match((r: HttpRequest<unknown>) => r.url.includes('/consultorios'))
      .forEach((r) => r.flush({ content: sedes, totalPages: 1 }));
    const practicas = httpMock.expectOne((r) => r.url === PRACTICAS);
    if (opciones.fallar) {
      practicas.flush(null, error);
    } else {
      practicas.flush([SESION]);
    }
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  async function elegirOsde(
    fixture: ComponentFixture<CoberturasPage>,
    reglas: readonly unknown[] = [GENERAL],
  ): Promise<void> {
    elegirOpcion(fixture, 'OSDE');
    httpMock.expectOne((r) => r.url === PRACTICAS).flush([HIDRO_OSDE_210, { ...SESION }]);
    httpMock.expectOne(reglasDe(31)).flush(reglas);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  /** Abre el buscador de obra social y elige la opcion que dice `texto`. */
  function elegirOpcion(fixture: ComponentFixture<CoberturasPage>, texto: string): void {
    const html = fixture.nativeElement as HTMLElement;
    html
      .querySelector<HTMLInputElement>('#coberturas-obra-social')
      ?.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    [...html.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((o) => o.textContent?.includes(texto))
      ?.click();
  }

  function botonNuevaRegla(html: HTMLElement): HTMLButtonElement {
    return [...html.querySelectorAll<HTMLButtonElement>('app-cabecera-de-pagina button')].find(
      (b) => b.textContent?.includes('Nueva regla'),
    ) as HTMLButtonElement;
  }

  function tipear(input: HTMLInputElement | null, valor: string): void {
    if (input === null) {
      throw new Error('No encontré el campo');
    }
    input.value = valor;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
});
