import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../api/generated/provide-api';
import { ConfiguracionArca } from '../../../api/generated/model/configuracion-arca';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../core/testing/axe';
import { ConfiguracionArcaComponent } from './configuracion-arca';

const CENTRO = '/api/v1/organizations/1/arca';
const PLATAFORMA = '/api/v1/platform/organizations/1/arca';
const ORG_CENTRO = '/api/v1/organizations/1';
const ORG_PLATAFORMA = '/api/v1/platform/organizations/1/datos';

/** Los datos del centro: la factura los imprime como emisor. */
const ORGANIZACION = {
  id: 1,
  name: 'Centro Demo',
  legalName: 'Kinesio Demo SRL',
  taxId: '20123456786',
  fiscalAddressLine: 'Av. Colón 1234, Córdoba',
};

const SIN_CONFIGURAR: ConfiguracionArca = {
  organizationId: 1,
  version: 0,
  estado: 'SIN_CONFIGURAR' as ConfiguracionArca['estado'],
  ambiente: 'SIMULADO' as ConfiguracionArca['ambiente'],
  cuitSugerido: '20123456786',
  pedidoPendiente: false,
  facturarCobrosAutomaticamente: false,
};

const LISTA: ConfiguracionArca = {
  ...SIN_CONFIGURAR,
  version: 1,
  estado: 'LISTA' as ConfiguracionArca['estado'],
  cuit: '20123456786',
  condicionIva: 'MONOTRIBUTO' as ConfiguracionArca['condicionIva'],
  puntoVenta: 3,
  letraComprobante: 'C',
};

const PRODUCCION: ConfiguracionArca = {
  ...LISTA,
  version: 2,
  estado: 'ESPERANDO_CERTIFICADO' as ConfiguracionArca['estado'],
  ambiente: 'PRODUCCION' as ConfiguracionArca['ambiente'],
};

describe('ConfiguracionArcaComponent', () => {
  let fixture: ComponentFixture<ConfiguracionArcaComponent>;
  let httpMock: HttpTestingController;

  const raiz = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const boton = (texto: string): HTMLButtonElement =>
    [...raiz().querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes(texto),
    )!;
  const montar = async (
    alcance: 'centro' | 'plataforma',
    inicial: ConfiguracionArca,
    organizacion: object = ORGANIZACION,
  ) => {
    fixture = TestBed.createComponent(ConfiguracionArcaComponent);
    fixture.componentRef.setInput('orgId', 1);
    fixture.componentRef.setInput('alcance', alcance);
    await fixture.whenStable();
    httpMock
      .expectOne({ method: 'GET', url: alcance === 'centro' ? ORG_CENTRO : ORG_PLATAFORMA })
      .flush(organizacion);
    httpMock
      .expectOne({ method: 'GET', url: alcance === 'centro' ? CENTRO : PLATAFORMA })
      .flush(inicial);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ConfiguracionArcaComponent],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
        provideRouter([]),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it(
    'sin configurar: propone el CUIT del centro, avisa el modo simulado y no deja probar',
    async () => {
      await montar('centro', SIN_CONFIGURAR);

      expect(raiz().textContent).toContain('Sin configurar');
      expect(raiz().textContent).toContain('Modo simulado');
      expect(raiz().querySelector<HTMLInputElement>('#arca-cuit')!.value).toBe('20123456786');
      expect(boton('Probar conexión').disabled).toBe(true);
      expect(raiz().textContent).not.toContain('Certificado (.crt');
      await esperarSinViolaciones(raiz());
    },
    TIMEOUT_AXE,
  );

  it('muestra el emisor de los datos del centro y no deja editar su CUIT', async () => {
    await montar('centro', { ...LISTA, cuit: '27999999990' });

    const emisor = raiz().querySelector('.arca-emisor')!.textContent!;
    expect(emisor).toContain('Kinesio Demo SRL');
    expect(emisor).toContain('20123456786');
    expect(emisor).toContain('Av. Colón 1234, Córdoba');
    const cuit = raiz().querySelector<HTMLInputElement>('#arca-cuit')!;
    expect(cuit.disabled).toBe(true);
    expect(cuit.value).toBe('20123456786');
    // ARCA tenía otro CUIT: guardar ya lo corrige, sin tocar nada.
    expect(raiz().textContent).toContain('ARCA tenía cargado 27999999990');
    expect(boton('Guardar').disabled).toBe(false);
  });

  it('sin CUIT en el centro el campo se carga a mano', async () => {
    await montar('plataforma', { ...SIN_CONFIGURAR, cuitSugerido: null }, { name: 'Centro Demo' });

    expect(raiz().querySelector('.arca-emisor')!.textContent).toContain('Sin cargar');
    expect(raiz().querySelector<HTMLInputElement>('#arca-cuit')!.disabled).toBe(false);
    expect(raiz().textContent).toContain('Se cambia en la pestaña Datos de la organización');
  });

  it('guarda los datos con la versión leída', async () => {
    await montar('centro', SIN_CONFIGURAR);
    const condicion = raiz().querySelector<HTMLSelectElement>('#arca-condicion')!;
    condicion.value = 'MONOTRIBUTO';
    condicion.dispatchEvent(new Event('change'));
    const pto = raiz().querySelector<HTMLInputElement>('#arca-pto-vta')!;
    pto.value = '3';
    pto.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    boton('Guardar').click();

    const put = httpMock.expectOne({ method: 'PUT', url: CENTRO });
    expect(put.request.body).toEqual({
      cuit: '20123456786',
      condicionIva: 'MONOTRIBUTO',
      puntoVenta: 3,
      ambiente: 'SIMULADO',
      facturarCobrosAutomaticamente: false,
      version: 0,
    });
    put.flush(LISTA);
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Lista');
    expect(raiz().textContent).toContain('Emite factura C');
  });

  it('si otra persona cambió los datos (409), vuelve a leer y lo dice', async () => {
    await montar('centro', LISTA);
    const pto = raiz().querySelector<HTMLInputElement>('#arca-pto-vta')!;
    pto.value = '4';
    pto.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    boton('Guardar').click();
    httpMock.expectOne({ method: 'PUT', url: CENTRO }).flush(
      {
        type: 'https://akine.app/problems/concurrent-modification',
        title: 'Conflicto',
        status: 409,
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    httpMock.expectOne({ method: 'GET', url: CENTRO }).flush({ ...LISTA, version: 5 });
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Los datos cambiaron mientras los mirabas');
    expect(raiz().querySelector<HTMLInputElement>('#arca-pto-vta')!.value).toBe('3');
  });

  it('la plataforma prueba la conexión por su ruta y relee la versión', async () => {
    await montar('plataforma', LISTA);
    boton('Probar conexión').click();

    httpMock.expectOne({ method: 'POST', url: `${PLATAFORMA}/prueba` }).flush({
      ok: true,
      ambiente: 'SIMULADO',
      detalle: 'Conexion correcta (simulada).',
      probadaEn: '2026-12-08T10:00:00Z',
      version: 2,
    });
    await fixture.whenStable();
    httpMock.expectOne({ method: 'GET', url: PLATAFORMA }).flush({ ...LISTA, version: 2 });
    await fixture.whenStable();

    expect(raiz().textContent).toContain('Conexión correcta');
  });

  it('una prueba fallida muestra la etapa', async () => {
    await montar('centro', LISTA);
    boton('Probar conexión').click();
    httpMock.expectOne({ method: 'POST', url: `${CENTRO}/prueba` }).flush({
      ok: false,
      ambiente: 'PRODUCCION',
      etapa: 'ACCESO',
      detalle: 'ARCA rechazó el certificado.',
      probadaEn: '2026-12-08T10:00:00Z',
      version: 2,
    });
    await fixture.whenStable();
    httpMock.expectOne({ method: 'GET', url: CENTRO }).flush(LISTA);
    await fixture.whenStable();

    expect(raiz().textContent).toContain('La prueba falló');
    expect(raiz().textContent).toContain('Acceso (WSAA)');
  });

  it('en producción genera el pedido y carga el certificado', async () => {
    const crear = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const revocar = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await montar('centro', PRODUCCION);

    boton('Generar pedido de certificado').click();
    const post = httpMock.expectOne({ method: 'POST', url: `${CENTRO}/solicitud-certificado` });
    expect(post.request.body).toEqual({ version: 2 });
    post.flush({
      csrPem: '-----BEGIN CERTIFICATE REQUEST-----',
      arca: { ...PRODUCCION, version: 3, pedidoPendiente: true },
    });
    await fixture.whenStable();
    expect(clic).toHaveBeenCalled();
    expect(raiz().querySelector<HTMLTextAreaElement>('#arca-csr')!.value).toContain('REQUEST');

    boton('Cargar certificado').click();
    await fixture.whenStable();
    expect(raiz().textContent).toContain('Pegá o subí el certificado');

    const cert = raiz().querySelector<HTMLTextAreaElement>('#arca-certificado')!;
    cert.value = '-----BEGIN CERTIFICATE-----';
    cert.dispatchEvent(new Event('input'));
    boton('Cargar certificado').click();
    const put = httpMock.expectOne({ method: 'PUT', url: `${CENTRO}/certificado` });
    expect(put.request.body).toEqual({
      certificadoPem: '-----BEGIN CERTIFICATE-----',
      clavePrivadaPem: null,
      version: 3,
    });
    put.flush({ ...PRODUCCION, version: 4, estado: 'LISTA', certificadoSujeto: 'CN=akine1' });
    await fixture.whenStable();
    expect(raiz().textContent).toContain('CN=akine1');

    crear.mockRestore();
    revocar.mockRestore();
    clic.mockRestore();
  });

  it('si no se puede leer, ofrece reintentar', async () => {
    fixture = TestBed.createComponent(ConfiguracionArcaComponent);
    fixture.componentRef.setInput('orgId', 1);
    await fixture.whenStable();
    // Sin los datos del centro se configura igual: sólo falta el bloque del emisor.
    httpMock
      .expectOne({ method: 'GET', url: ORG_CENTRO })
      .flush({ title: 'Error', status: 500 }, { status: 500, statusText: 'Error' });
    httpMock
      .expectOne({ method: 'GET', url: CENTRO })
      .flush({ title: 'Error', status: 500 }, { status: 500, statusText: 'Error' });
    await fixture.whenStable();

    expect(raiz().textContent).toContain('No pudimos leer los datos de ARCA');
    boton('Reintentar').click();
    httpMock.expectOne({ method: 'GET', url: ORG_CENTRO }).flush(ORGANIZACION);
    httpMock.expectOne({ method: 'GET', url: CENTRO }).flush(LISTA);
    await fixture.whenStable();
    expect(raiz().textContent).toContain('Lista');
  });
});
