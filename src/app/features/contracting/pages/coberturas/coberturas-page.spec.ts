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

  it('buscar un plan muestra "Plan encontrado" y al elegirla queda ese plan', async () => {
    const fixture = await montar();
    const html = fixture.nativeElement as HTMLElement;

    tipear(html.querySelector<HTMLInputElement>('#buscar-obra-social'), 'SMG30');
    fixture.detectChanges();
    const opciones = html.querySelectorAll<HTMLButtonElement>(
      '.lista-os__item:not(.lista-os__item--particular)',
    );
    expect(opciones.length).toBe(1);
    expect(opciones[0].textContent).toContain('Plan encontrado: SMG30');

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
      expect.objectContaining({ servicioId: 7, tipo: 'PORCENTAJE', valor: 80 }),
    );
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

  async function montar(): Promise<ComponentFixture<CoberturasPage>> {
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
    httpMock.expectOne(FINANCIADORES).flush([OSDE, SWISS]);
    httpMock
      .match((r: HttpRequest<unknown>) => r.url.includes('/consultorios'))
      .forEach((r) =>
        r.flush({
          content: [
            { id: 3, name: 'Centro' },
            { id: 4, name: 'Norte' },
          ],
          totalPages: 1,
        }),
      );
    httpMock.expectOne((r) => r.url === PRACTICAS).flush([SESION]);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  async function elegirOsde(
    fixture: ComponentFixture<CoberturasPage>,
    reglas: readonly unknown[] = [GENERAL],
  ): Promise<void> {
    const html = fixture.nativeElement as HTMLElement;
    [...html.querySelectorAll<HTMLButtonElement>('.lista-os__item')]
      .find((b) => b.textContent?.includes('OSDE'))
      ?.click();
    httpMock.expectOne((r) => r.url === PRACTICAS).flush([HIDRO_OSDE_210, { ...SESION }]);
    httpMock.expectOne(reglasDe(31)).flush(reglas);
    await fixture.whenStable();
    fixture.detectChanges();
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
    input.dispatchEvent(new Event('input'));
  }
});
