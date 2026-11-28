import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { PreciosPage } from './precios-page';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';

const PRECIOS = '/api/v1/platform/precios';
const CAMBIO = '/api/v1/platform/tipo-de-cambio';
const DESDE = '2026-11-01T00:00:00Z';

const PLANES = [
  {
    code: 'BASE',
    name: 'Inicial',
    ofrecido: true,
    limits: [
      { code: 'MAX_CONSULTORIOS', value: 1 },
      { code: 'MAX_PROFESIONALES', value: 2 },
      { code: 'MAX_PACIENTES', value: 20 },
    ],
  },
  { code: 'CRECIMIENTO', name: 'Consultorio', ofrecido: true },
  { code: 'RED', name: 'Centro', ofrecido: true },
];

const MATRIZ: Record<string, Record<string, number>> = {
  BASE: { ACTIVIDADES: 10, KINESIOLOGIA: 15, AMBOS: 20 },
  CRECIMIENTO: { ACTIVIDADES: 30, KINESIOLOGIA: 50, AMBOS: 65 },
  RED: { ACTIVIDADES: 60, KINESIOLOGIA: 100, AMBOS: 120 },
};

const VIGENTES = {
  precios: [
    ...Object.entries(MATRIZ).flatMap(([codigo, fila]) =>
      Object.entries(fila).map(([servicios, montoMensual]) => ({
        concepto: 'PLAN',
        codigo,
        servicios,
        montoMensual,
        vigenteDesde: DESDE,
      })),
    ),
    { concepto: 'ADICIONAL', codigo: 'IA', montoMensual: 15, vigenteDesde: DESDE },
  ],
  escalones: [{ mesesDesde: 3, porcentaje: 5, vigenteDesde: DESDE }],
};

type Pagina = Record<string, (...a: unknown[]) => unknown>;

describe('PreciosPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PreciosPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function responderPrecios(vigentes: object = VIGENTES, historial: object[] = []): void {
    httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'GET').flush(vigentes);
    httpMock.expectOne(`${PRECIOS}/historial`).flush(historial);
    httpMock.expectOne((r) => r.url.endsWith('/plans')).flush(PLANES);
  }

  function responderCambio(vigente: object | null = null, historial: object[] = []): void {
    httpMock
      .expectOne((r) => r.url === CAMBIO && r.method === 'GET')
      .flush(vigente === null ? {} : { vigente });
    httpMock.expectOne(`${CAMBIO}/historial`).flush(historial);
  }

  async function abrir(cambio: object | null = null) {
    const fixture = TestBed.createComponent(PreciosPage);
    fixture.detectChanges();
    responderPrecios(VIGENTES, [VIGENTES]);
    responderCambio(cambio);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, pagina: fixture.componentInstance as unknown as Pagina };
  }

  it('muestra la matriz vigente y guarda los nueve precios de plan, la IA y los descuentos', async () => {
    const { fixture, pagina } = await abrir();
    const el = fixture.nativeElement as HTMLElement;
    const matriz = el.querySelector('.precios__matriz') as HTMLTableElement;
    expect(matriz.textContent).toContain('Consultorio');
    expect(matriz.textContent).toContain(
      'Hasta 1 sede · Hasta 2 profesionales · Hasta 20 pacientes',
    );
    const ambos = [...matriz.querySelectorAll('tbody tr')][2];
    expect(ambos.textContent).toContain('Ambos servicios');
    expect(ambos.textContent).toContain('US$ 65');
    expect(matriz.textContent).toContain('+US$ 15');
    expect(el.textContent).toContain('Sin tipo de cambio');

    pagina['abrirEdicion']();
    fixture.detectChanges();
    const celda = el.querySelector<HTMLInputElement>('#precio-CRECIMIENTO-AMBOS');
    expect(celda?.value).toBe('65');
    expect(el.querySelector('label[for="precio-CRECIMIENTO-AMBOS"]')?.textContent).toContain(
      'Precio Consultorio – Ambos servicios',
    );

    pagina['cambiarCelda']('CRECIMIENTO', 'AMBOS', '70,50');
    pagina['agregarEscalon']();
    pagina['cambiarEscalon'](1, 'mesesDesde', '6');
    pagina['cambiarEscalon'](1, 'porcentaje', '10');
    pagina['guardar']();
    pagina['guardar'](); // el segundo clic no manda otra tanda

    const carga = httpMock.expectOne((r) => r.url === PRECIOS && r.method === 'POST');
    const cuerpo = carga.request.body as {
      precios: { concepto: string; codigo: string; servicios?: string; montoMensual: number }[];
      escalones: unknown[];
    };
    const planes = cuerpo.precios.filter((p) => p.concepto === 'PLAN');
    expect(planes).toHaveLength(9);
    expect(planes).toContainEqual({
      concepto: 'PLAN',
      codigo: 'CRECIMIENTO',
      servicios: 'AMBOS',
      montoMensual: 70.5,
    });
    expect(planes).toContainEqual({
      concepto: 'PLAN',
      codigo: 'BASE',
      servicios: 'ACTIVIDADES',
      montoMensual: 10,
    });
    expect(cuerpo.precios).toContainEqual({
      concepto: 'ADICIONAL',
      codigo: 'IA',
      montoMensual: 15,
    });
    expect(cuerpo.escalones).toEqual([
      { mesesDesde: 3, porcentaje: 5 },
      { mesesDesde: 6, porcentaje: 10 },
    ]);
    carga.flush(VIGENTES);
    responderPrecios();
  });

  it('una celda con más de dos decimales no se envía', async () => {
    const { fixture, pagina } = await abrir();
    pagina['abrirEdicion']();
    pagina['cambiarCelda']('RED', 'AMBOS', '12,345');
    pagina['guardar']();
    fixture.detectChanges();
    httpMock.expectNone((r) => r.method === 'POST');
    const celda = (fixture.nativeElement as HTMLElement).querySelector('#precio-RED-AMBOS');
    expect(celda?.getAttribute('aria-invalid')).toBe('true');
  });

  it('carga un tipo de cambio y relee el vigente', async () => {
    const { fixture, pagina } = await abrir({ arsPorUsd: 1150, vigenteDesde: DESDE });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('1 US$ = $ 1.150,00');

    pagina['abrirCambio']();
    fixture.detectChanges();
    const campo = el.querySelector<HTMLInputElement>('#cambio-ars');
    expect(campo).not.toBeNull();
    campo!.value = '1.200,00';
    campo!.dispatchEvent(new Event('input'));
    pagina['guardarCambio']();

    const carga = httpMock.expectOne((r) => r.url === CAMBIO && r.method === 'POST');
    expect(carga.request.body).toEqual({ arsPorUsd: 1200 });
    carga.flush({ arsPorUsd: 1200, vigenteDesde: '2026-11-28T12:00:00Z', cargadoPor: 1 });
    responderCambio({ arsPorUsd: 1200, vigenteDesde: '2026-11-28T12:00:00Z' }, [
      { arsPorUsd: 1200, vigenteDesde: '2026-11-28T12:00:00Z', cargadoPor: 1 },
    ]);
    fixture.detectChanges();
    expect(el.textContent).toContain('1 US$ = $ 1.200,00');
  });

  it('sin precios cargados la matriz arranca en edición', async () => {
    const fixture = TestBed.createComponent(PreciosPage);
    fixture.detectChanges();
    responderPrecios({ precios: [], escalones: [] });
    responderCambio();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Todavía no hay precios cargados');
    expect(el.querySelector('#precio-BASE-ACTIVIDADES')).not.toBeNull();
  });
});
