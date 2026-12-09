import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AltaDeEgreso } from './alta-de-egreso';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';

const CONSULTORIO = 3;
const BASE = `/api/v1/consultorios/${CONSULTORIO}`;
const HOY_DE_LA_SEDE = '2026-10-11';

const EGRESO = {
  id: 41,
  estado: 'CONFIRMADO',
  categoria: 'HONORARIOS_PROFESIONALES',
  concepto: 'Honorarios septiembre',
  beneficiarioNombre: 'Lic. Sintetica',
  tipoBeneficiario: 'COLABORADOR',
  importeTotal: 150000,
  saldoPendiente: 50000,
  moneda: 'ARS',
  registradoEn: '2026-10-05T14:00:00Z',
};

/**
 * Alta de un egreso en borrador (M22), dentro del panel Registrar de la Caja: manda el cuerpo del
 * contrato con su clave, avisa el egreso creado, y el beneficiario o el periodo que faltan la frenan.
 */
describe('AltaDeEgreso', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AltaDeEgreso],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
    vi.spyOn(TestBed.inject(DiaDeLaSede), 'hoy').mockReturnValue(HOY_DE_LA_SEDE);
  });

  afterEach(() => httpMock.verify());

  it('cargar un egreso de un colaborador manda el contrato con clave y avisa el creado', async () => {
    const fixture = await montar();
    const creados: number[] = [];
    fixture.componentInstance.creado.subscribe((e) => creados.push(e.id!));

    elegir(fixture, '#alta-colaborador', '7');
    escribir(fixture, '#alta-concepto', 'Honorarios septiembre');
    escribir(fixture, '#alta-importe', '150000,50');
    elegir(fixture, '#alta-comprobante-tipo', 'Factura C');
    escribir(fixture, '#alta-comprobante-numero', '0001-00000042');
    enviar(fixture);

    const alta = httpMock.expectOne((p) => p.method === 'POST' && p.url === `${BASE}/egresos`);
    const cuerpo = alta.request.body as Record<string, unknown>;
    expect(cuerpo).toMatchObject({
      tipoBeneficiario: 'COLABORADOR',
      beneficiarioMembershipId: 7,
      categoria: 'HONORARIOS_PROFESIONALES',
      concepto: 'Honorarios septiembre',
      importeTotal: 150000.5,
      moneda: 'ARS',
      comprobanteTipo: 'Factura C',
      comprobanteNumero: '0001-00000042',
      comprobanteFecha: HOY_DE_LA_SEDE,
    });
    expect(cuerpo['beneficiarioNombre']).toBeUndefined();
    // Sin elegir servicio el egreso va sin imputar (DP-39).
    expect(cuerpo['ofertaId']).toBeUndefined();
    expect(typeof cuerpo['idempotencyKey']).toBe('string');
    alta.flush({ ...EGRESO, id: 90, estado: 'BORRADOR' });
    await estabilizar(fixture);

    expect(creados).toEqual([90]);
  });

  it('un externo sin nombre no se envia, y el rechazo del servidor se muestra traducido', async () => {
    const fixture = await montar();

    (fixture.nativeElement as HTMLElement)
      .querySelectorAll<HTMLInputElement>('input[type=radio]')[1]
      .click();
    fixture.detectChanges();
    escribir(fixture, '#alta-concepto', 'Alquiler octubre');
    escribir(fixture, '#alta-importe', '300000');
    escribir(fixture, '#alta-periodo-desde', '2026-10-31');
    escribir(fixture, '#alta-periodo-hasta', '2026-10-01');
    enviar(fixture);
    await estabilizar(fixture);

    httpMock.expectNone((p) => p.method === 'POST');
    expect(contenido(fixture)).toContain('Escribí a quién se le paga.');
    expect(contenido(fixture)).toContain('no puede terminar antes de empezar');

    escribir(fixture, '#alta-nombre', 'Inmobiliaria Sintetica');
    escribir(fixture, '#alta-periodo-desde', '2026-10-01');
    escribir(fixture, '#alta-periodo-hasta', '2026-10-31');
    enviar(fixture);
    httpMock
      .expectOne((p) => p.method === 'POST')
      .flush(
        {
          type: 'https://akine.app/problems/egreso-comprobante-duplicado',
          status: 409,
          detail: 'x',
        },
        { status: 409, statusText: 'Conflict' },
      );
    await estabilizar(fixture);

    expect(contenido(fixture)).toContain('ya esta cargado en otro egreso');
  });

  it('el servicio elegido viaja como ofertaId y solo se ofrecen las ofertas activas', async () => {
    const fixture = await montar();
    expect(contenido(fixture)).toContain('Pilates grupal');
    expect(contenido(fixture)).not.toContain('Oferta de baja');

    elegir(fixture, '#alta-colaborador', '7');
    elegir(fixture, '#alta-oferta', '31');
    escribir(fixture, '#alta-concepto', 'Insumos de Pilates');
    escribir(fixture, '#alta-importe', '5000');
    enviar(fixture);
    const alta = httpMock.expectOne((p) => p.method === 'POST');
    expect((alta.request.body as Record<string, unknown>)['ofertaId']).toBe(31);
    alta.flush({ ...EGRESO, id: 91, ofertaId: 31 });
    await estabilizar(fixture);
  });

  // ------------------------------------------------------------------------------------

  async function montar(): Promise<ComponentFixture<AltaDeEgreso>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    const fixture = TestBed.createComponent(AltaDeEgreso);
    fixture.detectChanges();
    httpMock
      .expectOne((p) => p.url === '/api/v1/organizations/1/memberships')
      .flush({
        content: [
          { id: 7, accountName: 'Lic. Sintetica', estado: 'ACTIVA' },
          { id: 8, accountName: 'Revocada Sintetica', estado: 'REVOCADA' },
        ],
      });
    httpMock
      .expectOne((p) => p.url === `${BASE}/ofertas`)
      .flush([
        { id: 31, nombreComercial: 'Pilates grupal', estado: 'ACTIVO' },
        { id: 32, nombreComercial: 'Oferta de baja', estado: 'INACTIVO' },
      ]);
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<AltaDeEgreso>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function contenido(fixture: ComponentFixture<AltaDeEgreso>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function campo<T extends HTMLElement>(fixture: ComponentFixture<AltaDeEgreso>, selector: string) {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;
  }

  function elegir(fixture: ComponentFixture<AltaDeEgreso>, selector: string, valor: string) {
    const select = campo<HTMLSelectElement>(fixture, selector);
    select.value = valor;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function escribir(fixture: ComponentFixture<AltaDeEgreso>, selector: string, valor: string) {
    const input = campo<HTMLInputElement>(fixture, selector);
    input.value = valor;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function enviar(fixture: ComponentFixture<AltaDeEgreso>) {
    const raiz = fixture.nativeElement as HTMLElement;
    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    // Desde el 09/12/2026 el primer envío muestra el resumen; el segundo confirma.
    if (raiz.querySelector('.a-confirmar')) {
      raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
    }
  }
});
