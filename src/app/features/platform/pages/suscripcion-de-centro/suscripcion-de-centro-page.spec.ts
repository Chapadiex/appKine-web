import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { SuscripcionDeCentroPage } from './suscripcion-de-centro-page';
import { PlatformOrganizationResponse } from '../../../../api/generated/model/platform-organization-response';
import { ResumenDeCentro } from '../../components/resumen-de-centro/resumen-de-centro';
import { SeccionDelPanel } from '../../components/resumen-de-centro/resumen-de-centro.model';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';

const PLANES = '/api/v1/plans';
const LISTADO = '/api/v1/platform/organizations';
const LECTURA = '/api/v1/platform/organizations/4/contratacion';
const COBROS = '/api/v1/platform/organizations/4/cobros';

const contratacion = (version: number, estado = 'ACTIVA', extra: Record<string, unknown> = {}) => ({
  planCode: 'BASE',
  planNombre: 'Inicial',
  maxSedes: 1,
  servicios: ['KINESIOLOGIA'],
  adicionales: [],
  estado,
  soloLectura: false,
  version,
  ...extra,
});

const centro = (id: number, name: string, status = 'ACTIVA') => ({
  id,
  name,
  slug: name.toLowerCase().replace(/ /g, '-'),
  status,
  planCode: 'BASE',
  planName: 'Inicial',
  createdAt: '2026-10-01T15:00:00Z',
});

const pagina = (content: unknown[], page = 0, totalPages = 1, totalElements = content.length) => ({
  content,
  page,
  size: 20,
  totalPages,
  totalElements,
});

const KINESIO_NORTE = centro(4, 'Kinesio Norte');

/** El resumen real lee cuatro endpoints por centro: acá se reemplaza por uno que solo emite el atajo. */
@Component({
  selector: 'app-resumen-de-centro',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span data-testid="resumen-falso">{{ centro().name }}</span>
    <button type="button" data-seccion="ia" (click)="irA.emit('ia')">IA</button>
    <button type="button" data-seccion="cobros" (click)="irA.emit('cobros')">Cobros</button>
    <button type="button" data-seccion="datos" (click)="irA.emit('datos')">Datos</button>
  `,
})
class ResumenFalso {
  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly irA = output<SeccionDelPanel>();
}

/**
 * La suscripcion de un centro desde la consola (D3, `appKine-api` #133). Lo que importa: que la
 * version del cambio de plan salga de la lectura de plataforma —no del GET del tenant, que sin
 * soporte es 403— y que una version vieja relea en vez de dejar al operador sin salida.
 */
describe('SuscripcionDeCentroPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SuscripcionDeCentroPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    })
      .overrideComponent(SuscripcionDeCentroPage, {
        remove: { imports: [ResumenDeCentro] },
        add: { imports: [ResumenFalso] },
      })
      .compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  // Cada lectura del panel pide tambien el historial de cobros: los tests que no lo miran lo
  // responden vacio aca, antes de verificar que no quede nada pendiente.
  afterEach(() => {
    httpMock
      .match((r) => r.url === COBROS && r.method === 'GET')
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush([]));
    // Y el debito automatico del centro elegido (contrato 0.211.0): sin debito vivo.
    httpMock
      .match((r) => r.url.endsWith('/debito-automatico') && r.method === 'GET')
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ status: 404 }, { status: 404, statusText: 'Not Found' }));
    // Lo mismo con los precios (costo sugerido) y los ajustes (cambio programado y cargos).
    httpMock
      .match((r) => r.url === '/api/v1/platform/precios' && r.method === 'GET')
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ precios: [], escalones: [] }));
    httpMock
      .match((r) => r.url.endsWith('/contratacion/ajustes') && r.method === 'GET')
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush({ cargos: [] }));
    httpMock.verify();
  });

  it('lee la contratación de plataforma y la cambia con esa versión, solo con planes ofrecidos', async () => {
    const fixture = await buscar();
    httpMock.expectNone('/api/v1/organizations/4/subscription');
    httpMock.expectOne(LECTURA).flush(contratacion(7));
    await estabilizar(fixture);
    expect(texto(fixture, '[data-testid="suscripcion-version"]')).toBe('7');
    expect(texto(fixture, '[data-testid="suscripcion-estado"]')).toBe('Activa');
    const opciones = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll(
        'input[name="suscripcion-plan-nuevo"]',
      ),
    ].map((o) => (o as HTMLInputElement).value);
    expect(opciones).toEqual(['BASE', 'CRECIMIENTO']);

    elegirPlan(fixture, 'CRECIMIENTO');
    marcarServicio(fixture, 1);
    enviar(fixture, 2);
    const cambio = httpMock.expectOne(LECTURA);
    expect(cambio.request.method).toBe('PUT');
    expect(cambio.request.body).toEqual({
      planCode: 'CRECIMIENTO',
      servicios: ['KINESIOLOGIA', 'ACTIVIDADES'],
      adicionales: [],
      contratar: false,
      version: 7,
    });
    cambio.flush(
      contratacion(8, 'ACTIVA', {
        planCode: 'CRECIMIENTO',
        planNombre: 'Consultorio',
        servicios: ['ACTIVIDADES', 'KINESIOLOGIA'],
      }),
    );
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE]));
    await estabilizar(fixture);

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('Contratación guardada');
    expect(texto(fixture, '[data-testid="suscripcion-version"]')).toBe('8');
  });

  it('en prueba muestra los días que quedan y pasa a contrato con contratar: true', async () => {
    const fixture = await buscar();
    const enDiez = new Date(Date.now() + 9.5 * 24 * 60 * 60 * 1000).toISOString();
    httpMock.expectOne(LECTURA).flush(contratacion(2, 'PRUEBA', { pruebaHasta: enDiez }));
    await estabilizar(fixture);
    expect(texto(fixture, '[data-testid="suscripcion-estado"]')).toBe('En prueba');
    expect(texto(fixture, '[data-testid="suscripcion-prueba"]')).toContain('Quedan 10 días');

    (
      fixture.nativeElement.querySelector('[data-testid="pasar-a-contrato"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    const cambio = httpMock.expectOne(LECTURA);
    expect(cambio.request.body).toEqual(
      expect.objectContaining({ planCode: 'BASE', contratar: true, version: 2 }),
    );
    cambio.flush(contratacion(3));
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE]));
    await estabilizar(fixture);
    expect(TestBed.inject(AvisosStore).avisos()[0]?.titulo).toBe('Pasó a contrato');
  });

  it('una prueba vencida se rotula aparte y sigue pudiendo pasar a contrato', async () => {
    const fixture = await buscar();
    httpMock
      .expectOne(LECTURA)
      .flush(contratacion(2, 'PRUEBA', { pruebaHasta: '2026-01-01T00:00:00Z', soloLectura: true }));
    await estabilizar(fixture);
    expect(texto(fixture, '[data-testid="suscripcion-estado"]')).toBe('Prueba vencida');
    expect(texto(fixture, '[data-testid="suscripcion-prueba"]')).toContain('solo lectura');
    expect(fixture.nativeElement.querySelector('[data-testid="pasar-a-contrato"]')).not.toBeNull();
  });

  it('una versión vieja no aplica nada, lo dice y relee la contratación', async () => {
    const fixture = await buscar();
    httpMock.expectOne(LECTURA).flush(contratacion(7));
    await estabilizar(fixture);

    elegirPlan(fixture, 'CRECIMIENTO');
    enviar(fixture, 2);
    httpMock
      .expectOne((r) => r.url === LECTURA && r.method === 'PUT')
      .flush(
        { type: 'https://akine.app/problems/concurrent-modification', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    httpMock.expectOne((r) => r.url === LECTURA && r.method === 'GET').flush(contratacion(9));
    await estabilizar(fixture);

    // Con el panel abierto, el rechazo va arriba del formulario.
    expect(texto(fixture, 'form app-alerta')).toContain('No se aplicó nada');
    expect(texto(fixture, '[data-testid="suscripcion-version"]')).toBe('9');
  });

  it('con la suscripción suspendida no ofrece cambiar la contratación', async () => {
    const fixture = await buscar();
    httpMock.expectOne(LECTURA).flush(contratacion(2, 'SUSPENDIDA', { soloLectura: true }));
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('la contratación solo se cambia con la suscripción activa');
    expect(fixture.nativeElement.querySelector('input[name="suscripcion-plan-nuevo"]')).toBeNull();
    // Tampoco se cobra: primero se reactiva.
    expect(fixture.nativeElement.querySelector('[data-testid="registrar-cobro"]')).toBeNull();
  });

  it(
    'avisa los centros con IA integrada que no tienen clave cargada',
    async () => {
      const fixture = await abrir([
        { ...centro(1, 'Con clave'), ia: true },
        { ...centro(2, 'Sin clave'), ia: true, iaFaltaClave: true },
      ]);
      const filas = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')];
      expect(
        filas.map((f) => f.querySelector('[data-testid="fila-ia-falta-clave"]') !== null),
      ).toEqual([false, true]);
      expect(texto(fixture, '[data-testid="listado-atencion"]')).toContain('1 centro');
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  it('el filtro de nivel de IA lo resuelve el servidor con nivelIa', async () => {
    const fixture = await abrir([centro(1, 'Una')]);
    elegir(fixture, '#suscripcion-filtro-ia', 'PROPIA');
    const filtrado = httpMock.expectOne((r) => r.url === LISTADO);
    expect(filtrado.request.params.get('nivelIa')).toBe('PROPIA');
    expect(filtrado.request.params.has('ia')).toBe(false);
    filtrado.flush(pagina([]));
    await estabilizar(fixture);
  });

  it('el panel no tiene pestaña de IA y ofrece el enlace a su pantalla solo si el centro tiene IA', async () => {
    const fixture = await buscar();
    httpMock.expectOne(LECTURA).flush(contratacion(3));
    await estabilizar(fixture);
    expect(fixture.nativeElement.querySelector('[data-testid="pestana-ia"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="enlace-ia"]')).toBeNull();

    elegirCentro(fixture, 'Kinesio Norte');
    httpMock.expectOne(LECTURA).flush(contratacion(4, 'ACTIVA', { adicionales: ['IA'] }));
    await estabilizar(fixture);
    const enlace = fixture.nativeElement.querySelector(
      '[data-testid="enlace-ia"]',
    ) as HTMLAnchorElement;
    expect(enlace.getAttribute('href')).toBe(
      '/plataforma/centros/4/inteligencia-artificial?nombre=Kinesio%20Norte',
    );
  });

  describe('estado del listado en la URL', () => {
    @Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
    class Vacia {}

    let router: Router;
    beforeEach(() => {
      router = TestBed.inject(Router);
      router.resetConfig([{ path: '**', component: Vacia }]);
    });

    const params = () => router.parseUrl(router.url).queryParams;

    it('escribe filtros, orden, página y filas, y no escribe los valores por defecto', async () => {
      const fixture = await abrir([KINESIO_NORTE], 3, 50);
      await estabilizar(fixture);
      expect(router.url).not.toContain('situacion');
      expect(params()).toEqual({});

      escribir(fixture, 'norte');
      enviar(fixture, 0);
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE], 0, 3, 50));
      await estabilizar(fixture);
      elegir(fixture, '#suscripcion-filtro-plan', 'BASE');
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE], 0, 3, 50));
      elegir(fixture, '#suscripcion-filtro-estado', '');
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE], 0, 3, 50));
      await estabilizar(fixture);
      expect(params()).toEqual({ q: 'norte', plan: 'BASE', situacion: 'todos' });

      fixture.componentInstance['irAPagina'](2);
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE], 2, 3, 50));
      await estabilizar(fixture);
      expect(params()['pagina']).toBe('3');

      fixture.componentInstance['cambiarPorPagina'](50);
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE], 0, 1, 50));
      await estabilizar(fixture);
      expect(params()['filas']).toBe('50');
      expect(params()['pagina']).toBeUndefined();

      fixture.componentInstance['orden'].ordenarPor('name');
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE]));
      await estabilizar(fixture);
      expect(params()['ordenar']).toBe('name,asc');
    });

    it('lee de la URL la búsqueda, los filtros, el orden, la página y las filas', async () => {
      const fixture = TestBed.createComponent(SuscripcionDeCentroPage);
      fixture.componentRef.setInput('q', 'norte');
      fixture.componentRef.setInput('plan', 'BASE');
      fixture.componentRef.setInput('servicio', 'KINESIOLOGIA');
      fixture.componentRef.setInput('ia', 'PROPIA');
      fixture.componentRef.setInput('situacion', 'todos');
      fixture.componentRef.setInput('ordenar', 'name,desc');
      fixture.componentRef.setInput('pagina', '3');
      fixture.componentRef.setInput('filas', '50');
      fixture.detectChanges();
      httpMock.expectOne(PLANES).flush([{ code: 'BASE', name: 'Inicial', ofrecido: true }]);
      const listado = httpMock.expectOne((r) => r.url === LISTADO);
      const p = listado.request.params;
      expect(p.get('q')).toBe('norte');
      expect(p.get('plan')).toBe('BASE');
      expect(p.get('servicio')).toBe('KINESIOLOGIA');
      expect(p.get('nivelIa')).toBe('PROPIA');
      expect(p.has('status')).toBe(false);
      expect(decodeURIComponent(p.get('sort') ?? '')).toBe('name,desc');
      expect(p.get('page')).toBe('2');
      expect(p.get('size')).toBe('50');
      listado.flush(pagina([KINESIO_NORTE], 2, 3, 120));
      await estabilizar(fixture);
    });

    it('con abierto en la URL, despliega ese centro, lo lleva a la vista y enfoca su botón', async () => {
      const fixture = TestBed.createComponent(SuscripcionDeCentroPage);
      fixture.componentRef.setInput('abierto', '4');
      const elemento = fixture.nativeElement as HTMLElement;
      document.body.appendChild(elemento);
      const alVista = vi.fn();
      Element.prototype.scrollIntoView = alVista;
      fixture.detectChanges();
      httpMock.expectOne(PLANES).flush([]);
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE]));
      await estabilizar(fixture);
      await estabilizar(fixture);
      expect(elemento.querySelector('[data-testid="resumen-falso"]')).not.toBeNull();
      expect(alVista).toHaveBeenCalledWith({ block: 'center' });
      expect(document.activeElement).toBe(elemento.querySelector('button[data-resumen-de="4"]'));
      elemento.remove();
    });

    it('si el centro de abierto no está en la página, no pasa nada', async () => {
      const fixture = TestBed.createComponent(SuscripcionDeCentroPage);
      fixture.componentRef.setInput('abierto', '99');
      fixture.detectChanges();
      httpMock.expectOne(PLANES).flush([]);
      httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE]));
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('[data-testid="resumen-falso"]')).toBeNull();
    });

    it('el atajo de IA deja abierto en la URL y navega a la pantalla de IA', async () => {
      const fixture = await abrir();
      (
        fixture.nativeElement.querySelector('button[data-resumen-de="4"]') as HTMLButtonElement
      ).click();
      await estabilizar(fixture);
      expect(params()['abierto']).toBe('4');
      (fixture.nativeElement.querySelector('[data-seccion="ia"]') as HTMLButtonElement).click();
      await estabilizar(fixture);
      await fixture.whenStable();
      expect(router.url).toBe(
        '/plataforma/centros/4/inteligencia-artificial?nombre=Kinesio%20Norte',
      );
      // El historial quedó con el centro abierto: el atrás del navegador vuelve a ese lugar.
      expect(fixture.nativeElement.querySelector('app-panel-lateral')).toBeNull();
    });

    it('abrir Gestionar escribe org y nombre en la URL, y cerrarlo los borra', async () => {
      const fixture = await buscar();
      httpMock.expectOne(LECTURA).flush(contratacion(3));
      await estabilizar(fixture);
      expect(params()['org']).toBe('4');
      expect(params()['nombre']).toBe('Kinesio Norte');

      fixture.componentInstance['cerrarSuscripcion']();
      await estabilizar(fixture);
      expect(params()['org']).toBeUndefined();
      expect(params()['nombre']).toBeUndefined();
    });
  });

  it('el plazo de cada fila es el de la prueba o el del período pagado', async () => {
    const enDias = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString();
    const fixture = await abrir([
      { ...centro(1, 'A'), situacionDeCobro: 'AL_DIA', pagadoHasta: '2027-02-23T12:00:00Z' },
      { ...centro(2, 'B'), situacionDeCobro: 'POR_VENCER', pagadoHasta: enDias(4.5) },
      { ...centro(3, 'C'), situacionDeCobro: 'POR_VENCER', pagadoHasta: enDias(0.5) },
      { ...centro(5, 'D'), situacionDeCobro: 'SOLO_LECTURA' },
      { ...centro(6, 'E'), situacionDeCobro: 'SIN_CONTROL' },
      { ...centro(7, 'F', 'PRUEBA'), pruebaHasta: enDias(6.5) },
      { ...centro(8, 'G', 'PRUEBA'), pruebaHasta: enDias(0.5) },
      { ...centro(9, 'H', 'PRUEBA'), pruebaHasta: enDias(-2) },
      centro(10, 'I', 'PRUEBA'),
    ]);
    const plazos = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')].map(
      (fila) => fila.querySelectorAll('td')[3]?.textContent?.trim(),
    );
    expect(plazos).toEqual([
      expect.stringMatching(/^Faltan \d+ días$/),
      'Vence en 5 días',
      'Vence mañana',
      'Solo lectura por falta de pago',
      '—',
      'Prueba: quedan 7 días',
      'Prueba: termina mañana',
      'Prueba vencida',
      '—',
    ]);
  });

  it('muestra el pago automático del centro y lo cancela después de confirmar', async () => {
    const fixture = await buscar();
    httpMock.expectOne(LECTURA).flush(contratacion(7, 'ACTIVA', { situacionDeCobro: 'AL_DIA' }));
    httpMock.expectOne(COBROS).flush([]);
    httpMock
      .expectOne('/api/v1/platform/organizations/4/debito-automatico')
      .flush({ referencia: 'd-1', estado: 'AUTORIZADO', montoArs: 42000 });
    await estabilizar(fixture);

    const bloque = texto(fixture, '[data-testid="debito-de-centro"]');
    expect(bloque).toContain('Pago automático activo');
    expect(bloque).toContain('42.000');

    const botones = () =>
      Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    botones()
      .find((b) => b.textContent?.includes('Cancelar débito'))!
      .click();
    fixture.detectChanges();
    botones()
      .find((b) => b.textContent?.includes('Sí, cancelar'))!
      .click();
    httpMock
      .expectOne(
        (r) =>
          r.url === '/api/v1/platform/organizations/4/debito-automatico/cancelacion' &&
          r.method === 'POST',
      )
      .flush(null, { status: 204, statusText: 'No Content' });
    await estabilizar(fixture);

    expect(fixture.nativeElement.querySelector('[data-testid="debito-de-centro"]')).toBeNull();
  });

  it('registra un cobro con los meses y la nota, y relee la situación y el historial', async () => {
    const fixture = await buscar();
    httpMock
      .expectOne(LECTURA)
      .flush(contratacion(7, 'ACTIVA', { situacionDeCobro: 'SIN_CONTROL' }));
    httpMock.expectOne(COBROS).flush([]);
    await estabilizar(fixture);
    expect(texto(fixture, '[data-testid="cobro-situacion"]')).toBe('Sin control de cobro');
    expect(texto(fixture, '.resumen')).toContain('Sin cobros');

    elegir(fixture, '#cobro-meses', '3');
    const nota = fixture.nativeElement.querySelector('#cobro-nota') as HTMLInputElement;
    nota.value = '  Transferencia  ';
    nota.dispatchEvent(new Event('input'));
    enviar(fixture, 1);
    const cobro = httpMock.expectOne((r) => r.url === COBROS && r.method === 'POST');
    expect(cobro.request.body).toEqual({ meses: 3, nota: 'Transferencia', descuentoPorcentaje: 0 });
    cobro.flush({
      id: 1,
      meses: 3,
      nota: 'Transferencia',
      periodoDesde: '2026-11-23T12:00:00Z',
      periodoHasta: '2027-02-23T12:00:00Z',
      registradoEn: '2026-11-23T12:00:00Z',
    });

    httpMock.expectOne(LECTURA).flush(
      contratacion(8, 'ACTIVA', {
        situacionDeCobro: 'AL_DIA',
        pagadoHasta: '2027-02-23T12:00:00Z',
      }),
    );
    httpMock.expectOne(COBROS).flush([
      {
        id: 1,
        meses: 3,
        nota: 'Transferencia',
        periodoDesde: '2026-11-23T12:00:00Z',
        periodoHasta: '2027-02-23T12:00:00Z',
        registradoEn: '2026-11-23T12:00:00Z',
      },
    ]);
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE]));
    await estabilizar(fixture);

    expect(TestBed.inject(AvisosStore).avisos()[0]?.titulo).toBe('Cobro registrado');
    expect(texto(fixture, '[data-testid="cobro-situacion"]')).toBe('Al día');
    (
      fixture.nativeElement.querySelector('[data-testid="pestana-cobros"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(texto(fixture, '[data-testid="cobro-historial"]')).toContain('Desde 23/11/2026');
    expect(texto(fixture, '[data-testid="cobro-historial"]')).toContain('Transferencia');
  });

  it('lista los centros al entrar y los elige por nombre, no por número', async () => {
    const fixture = await abrir();
    expect(texto(fixture, 'table')).toContain('Kinesio Norte');
    expect(texto(fixture, 'table')).toContain('kinesio-norte');
    expect(fixture.nativeElement.querySelector('#suscripcion-organizacion')).toBeNull();
    // Insignia del plan y la IA: sin IA, la celda solo lo dice al lector.
    expect(texto(fixture, 'tbody .marca-plan__sigla')).toBe('IN');
    expect(fixture.nativeElement.querySelector('tbody .marca-plan').dataset.globo).toMatch(
      /^INICIAL\n/,
    );
    expect(fixture.nativeElement.querySelector('tbody .marca-plan--base')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('tbody .marca-ia')).toBeNull();
    expect(texto(fixture, 'tbody')).toContain('Sin IA');

    elegirCentro(fixture, 'Kinesio Norte');
    httpMock.expectOne(LECTURA).flush(contratacion(7));
    await estabilizar(fixture);
    expect(texto(fixture, '.panel-lateral__titulo')).toBe('Kinesio Norte');
  });

  it('busca por texto con Enter y por estado al cambiarlo, y página con el filtro enviado', async () => {
    const fixture = await abrir(
      [
        KINESIO_NORTE,
        { ...centro(5, 'Kinesio Sur'), planCode: 'RED', planName: 'Centro', ia: true },
      ],
      2,
      25,
    );
    // El total en la barra, el estado a la vista (sin embudo ni boton de buscar) y el pie estandar.
    expect(texto(fixture, '.barra-centros__total')).toBe('25 organizaciones');
    expect(texto(fixture, '.paginacion-pie__resumen')).toBe('Mostrando 1–10 de 25');
    expect(fixture.nativeElement.querySelector('app-filtros')).toBeNull();
    expect(texto(fixture, 'form')).not.toContain('Buscar centros');
    expect(
      (fixture.nativeElement.querySelector('#suscripcion-filtro-estado') as HTMLSelectElement)
        .value,
    ).toBe('ACTIVA');
    expect(texto(fixture, 'tbody tr:nth-child(2) .marca-plan__sigla')).toBe('CE');
    expect(texto(fixture, 'tbody tr:nth-child(2) .marca-ia')).toBe('IA');
    expect(fixture.nativeElement.querySelector('.marca-ia--boton')).toBeNull();

    escribir(fixture, '  norte ');
    enviar(fixture, 0);
    const porTexto = httpMock.expectOne((r) => r.url === LISTADO);
    expect(porTexto.request.params.get('q')).toBe('norte');
    expect(porTexto.request.params.get('status')).toBe('ACTIVA');
    porTexto.flush(pagina([KINESIO_NORTE], 0, 1, 1));
    await estabilizar(fixture);

    elegir(fixture, '#suscripcion-filtro-estado', 'SUSPENDIDA');
    const busqueda = httpMock.expectOne((r) => r.url === LISTADO);
    expect(busqueda.request.params.get('q')).toBe('norte');
    expect(busqueda.request.params.get('status')).toBe('SUSPENDIDA');
    expect(busqueda.request.params.get('page')).toBe('0');
    busqueda.flush(pagina([KINESIO_NORTE], 0, 2, 21));
    await estabilizar(fixture);

    escribir(fixture, 'otra cosa');
    const siguiente = fixture.nativeElement.querySelector(
      'nav[aria-label="Páginas de centros"] button:last-of-type',
    ) as HTMLButtonElement;
    siguiente.click();
    const pagina2 = httpMock.expectOne((r) => r.url === LISTADO);
    expect(pagina2.request.params.get('q')).toBe('norte');
    expect(pagina2.request.params.get('page')).toBe('1');
    pagina2.flush(pagina([], 1, 2, 21));
    await estabilizar(fixture);
    expect(texto(fixture, 'app-estado-vacio')).toContain('Ningún centro coincide con la búsqueda');

    // "Limpiar filtros" del vacio: sin texto ni estado, desde la primera pagina.
    const limpiar = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        'app-estado-vacio button',
      ),
    ].find((boton) => boton.textContent?.includes('Limpiar filtros'))!;
    limpiar.click();
    const limpio = httpMock.expectOne((r) => r.url === LISTADO);
    expect(limpio.request.params.has('q')).toBe(false);
    expect(limpio.request.params.has('status')).toBe(false);
    expect(limpio.request.params.get('page')).toBe('0');
    expect(limpio.request.params.get('size')).toBe('10');
    limpio.flush(pagina([KINESIO_NORTE], 0, 1, 1));
    await estabilizar(fixture);
  });

  it('si el listado falla lo dice y deja reintentar', async () => {
    const fixture = TestBed.createComponent(SuscripcionDeCentroPage);
    fixture.detectChanges();
    httpMock.expectOne(PLANES).flush([]);
    httpMock
      .expectOne((r) => r.url === LISTADO)
      .flush(
        { type: 'https://akine.app/problems/forbidden', status: 403 },
        { status: 403, statusText: 'Forbidden' },
      );
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Tu cuenta ya no administra la plataforma');

    const reintentar = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => b.textContent?.trim() === 'Reintentar');
    reintentar?.click();
    httpMock.expectOne((r) => r.url === LISTADO).flush(pagina([KINESIO_NORTE]));
    await estabilizar(fixture);
    expect(texto(fixture, 'table')).toContain('Kinesio Norte');
  });

  it('un centro que ya no esta vigente se explica', async () => {
    const fixture = await buscar();
    httpMock
      .expectOne(LECTURA)
      .flush(
        { type: 'https://akine.app/problems/not-found', status: 404 },
        { status: 404, statusText: 'Not Found' },
      );
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('El centro ya no está vigente');
  });

  it(
    'con una suscripción cargada no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await buscar();
      httpMock.expectOne(LECTURA).flush(contratacion(7));
      await estabilizar(fixture);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  describe('acordeón de centros', () => {
    const SUR = centro(5, 'Kinesio Sur');
    const IDS: Record<string, number> = { 'Kinesio Norte': 4, 'Kinesio Sur': 5 };
    const boton = (fixture: ComponentFixture<SuscripcionDeCentroPage>, nombre: string) =>
      fixture.nativeElement.querySelector(
        `button[data-resumen-de="${IDS[nombre]}"]`,
      ) as HTMLButtonElement;
    const fila = (fixture: ComponentFixture<SuscripcionDeCentroPage>, nombre: string) =>
      boton(fixture, nombre).closest('tr') as HTMLTableRowElement;

    it('abre y cierra el resumen con aria-expanded, aria-controls y el rótulo oculto del botón', async () => {
      const fixture = await abrir([KINESIO_NORTE, SUR]);
      const b = boton(fixture, 'Kinesio Norte');
      expect(b.textContent).toContain('Kinesio Norte');
      expect(b.textContent).toContain('(ver resumen)');
      expect(b.getAttribute('aria-expanded')).toBe('false');
      expect(b.getAttribute('aria-controls')).toBeNull();
      expect(fixture.nativeElement.querySelector('.fila-resumen')).toBeNull();

      b.click();
      await estabilizar(fixture);
      expect(b.getAttribute('aria-expanded')).toBe('true');
      expect(b.textContent).toContain('(ocultar resumen)');
      const detalle = fixture.nativeElement.querySelector('.fila-resumen') as HTMLElement;
      expect(detalle.id).toBe('resumen-4');
      expect(b.getAttribute('aria-controls')).toBe('resumen-4');
      expect(detalle.querySelector('td')?.getAttribute('colspan')).toBe('7');
      expect(texto(fixture, '.fila-resumen')).toContain('Kinesio Norte');
      expect(fixture.nativeElement.querySelector('tr.fila--abierta')).not.toBeNull();

      b.click();
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.fila-resumen')).toBeNull();
      expect(fixture.nativeElement.querySelector('tr.fila--abierta')).toBeNull();
    });

    it('el clic en cualquier parte de la fila despliega y cierra', async () => {
      const fixture = await abrir();
      const celda = fila(fixture, 'Kinesio Norte').querySelector('td') as HTMLElement;
      celda.click();
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.fila-resumen')).not.toBeNull();
      expect(
        TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams['abierto'],
      ).toBe('4');
      celda.click();
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.fila-resumen')).toBeNull();
    });

    it('el clic en el botón del nombre se procesa una sola vez', async () => {
      const fixture = await abrir();
      boton(fixture, 'Kinesio Norte').click();
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelectorAll('.fila-resumen')).toHaveLength(1);
    });

    it('el clic en Gestionar no despliega el resumen', async () => {
      const fixture = await abrir();
      (
        fila(fixture, 'Kinesio Norte').querySelector('.tabla__acciones button') as HTMLButtonElement
      ).click();
      httpMock.expectOne(LECTURA).flush(contratacion(3));
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.fila-resumen')).toBeNull();
    });

    it('deja un solo centro desplegado a la vez', async () => {
      const fixture = await abrir([KINESIO_NORTE, SUR]);
      boton(fixture, 'Kinesio Norte').click();
      await estabilizar(fixture);
      boton(fixture, 'Kinesio Sur').click();
      await estabilizar(fixture);
      const filas = fixture.nativeElement.querySelectorAll('.fila-resumen');
      expect(filas).toHaveLength(1);
      expect((filas[0] as HTMLElement).id).toBe('resumen-5');
      expect(boton(fixture, 'Kinesio Norte').getAttribute('aria-expanded')).toBe('false');
    });

    it('abrir el resumen no mueve el foco', async () => {
      const fixture = await abrir();
      const b = boton(fixture, 'Kinesio Norte');
      b.focus();
      b.click();
      await estabilizar(fixture);
      expect(document.activeElement).toBe(b);
    });

    it('Esc dentro de la fila desplegada la cierra y devuelve el foco al botón', async () => {
      const fixture = await abrir();
      boton(fixture, 'Kinesio Norte').click();
      await estabilizar(fixture);
      const interno = fixture.nativeElement.querySelector(
        '.fila-resumen button',
      ) as HTMLButtonElement;
      interno.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.fila-resumen')).toBeNull();
      expect(document.activeElement).toBe(boton(fixture, 'Kinesio Norte'));
    });

    it('Esc en el botón del centro abierto lo cierra', async () => {
      const fixture = await abrir();
      const b = boton(fixture, 'Kinesio Norte');
      b.click();
      await estabilizar(fixture);
      b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.fila-resumen')).toBeNull();
      expect(document.activeElement).toBe(b);
    });

    it('Esc en el botón de otro centro no cierra el desplegado', async () => {
      const fixture = await abrir([KINESIO_NORTE, SUR]);
      boton(fixture, 'Kinesio Norte').click();
      await estabilizar(fixture);
      boton(fixture, 'Kinesio Sur').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.fila-resumen')).not.toBeNull();
    });

    it('el atajo de cobros abre Gestionar y lee el historial de cobros', async () => {
      const fixture = await abrir();
      boton(fixture, 'Kinesio Norte').click();
      await estabilizar(fixture);
      (fixture.nativeElement.querySelector('[data-seccion="cobros"]') as HTMLButtonElement).click();
      httpMock.expectOne(LECTURA).flush(contratacion(3));
      httpMock.expectOne((r) => r.url === COBROS && r.method === 'GET').flush([]);
      await estabilizar(fixture);
      expect(
        fixture.nativeElement.querySelector('app-panel-lateral [role="tab"][aria-selected="true"]')
          ?.textContent,
      ).toContain('Cobros');
    });
  });

  /** Abre la pantalla: el catalogo de planes y la primera pagina del listado, en ACTIVA. */
  async function abrir(
    centros: unknown[] = [KINESIO_NORTE],
    totalPaginas = 1,
    total = centros.length,
  ): Promise<ComponentFixture<SuscripcionDeCentroPage>> {
    const fixture = TestBed.createComponent(SuscripcionDeCentroPage);
    fixture.detectChanges();
    httpMock.expectOne(PLANES).flush([
      { code: 'RETIRADO', name: 'Retirado', ofrecido: false },
      { code: 'BASE', name: 'Inicial', ofrecido: true },
      { code: 'CRECIMIENTO', name: 'Consultorio', ofrecido: true },
    ]);
    const listado = httpMock.expectOne((r) => r.url === LISTADO);
    expect(listado.request.params.has('q')).toBe(false);
    expect(listado.request.params.get('status')).toBe('ACTIVA');
    listado.flush(pagina(centros, 0, totalPaginas, total));
    await estabilizar(fixture);
    return fixture;
  }

  /** Abre la pantalla y elige Kinesio Norte (organizacion 4) del listado. */
  async function buscar(): Promise<ComponentFixture<SuscripcionDeCentroPage>> {
    const fixture = await abrir();
    elegirCentro(fixture, 'Kinesio Norte');
    return fixture;
  }

  function elegirCentro(fixture: ComponentFixture<SuscripcionDeCentroPage>, nombre: string): void {
    const boton = fixture.nativeElement.querySelector(
      `button[aria-label="Ver la suscripción de ${nombre}"]`,
    ) as HTMLButtonElement;
    boton.click();
    fixture.detectChanges();
  }

  async function estabilizar(fixture: ComponentFixture<SuscripcionDeCentroPage>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function escribir(fixture: ComponentFixture<SuscripcionDeCentroPage>, valor: string): void {
    const campo = fixture.nativeElement.querySelector('#suscripcion-busqueda') as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function elegir(
    fixture: ComponentFixture<SuscripcionDeCentroPage>,
    selector: string,
    valor: string,
  ): void {
    const select = fixture.nativeElement.querySelector(selector) as HTMLSelectElement;
    select.value = valor;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  /** Tilda o destilda el servicio numero `indice` del panel (0: Kinesiologia, 1: Actividades). */
  function elegirPlan(fixture: ComponentFixture<SuscripcionDeCentroPage>, codigo: string): void {
    (
      fixture.nativeElement.querySelector(
        `input[name="suscripcion-plan-nuevo"][value="${codigo}"]`,
      ) as HTMLInputElement
    ).click();
    fixture.detectChanges();
  }

  function marcarServicio(
    fixture: ComponentFixture<SuscripcionDeCentroPage>,
    indice: number,
  ): void {
    const casillas = fixture.nativeElement.querySelectorAll('app-panel-lateral fieldset input');
    (casillas[indice] as HTMLInputElement).click();
    fixture.detectChanges();
  }

  /**
   * Envia el formulario numero `indice` de la pantalla (0: buscar centros, 1: el cobro mensual,
   * 2: la contratacion).
   */
  function enviar(fixture: ComponentFixture<SuscripcionDeCentroPage>, indice: number): void {
    const formularios = fixture.nativeElement.querySelectorAll('form');
    (formularios[indice] as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  function texto(fixture: ComponentFixture<SuscripcionDeCentroPage>, selector?: string): string {
    const raiz = fixture.nativeElement as HTMLElement;
    const elemento = selector ? raiz.querySelector(selector) : raiz;
    return elemento?.textContent?.trim() ?? '';
  }
});
