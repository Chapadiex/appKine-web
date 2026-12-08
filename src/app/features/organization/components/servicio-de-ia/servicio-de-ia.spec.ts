import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { ConsumoDeIa } from '../../../../api/generated/model/consumo-de-ia';
import { ServicioDeIa } from '../../../../api/generated/model/servicio-de-ia';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { ServicioDeIaDelCentro } from './servicio-de-ia';

const URL = '/api/v1/organizations/1/ia/servicio';
const URL_CLAVE = `${URL}/clave`;
const CLAVE = 'sk-ant-api03-claveSinteticaSoloParaTests_abcdefghijklmnopqrstuvwxyzW9xY';

const INCLUIDA = { nivelIa: 'INTEGRADA' } as ServicioDeIa;
const SIN_IA = { nivelIa: 'NINGUNA' } as ServicioDeIa;
const SIN_CLAVE = { nivelIa: 'PROPIA' } as ServicioDeIa;
const CON_CLAVE = {
  nivelIa: 'PROPIA',
  modelo: 'claude-sonnet-5-5',
  clave: {
    ultimos4: 'W9xY',
    utilizable: true,
    cargadaPor: 'Ana Admin',
    cargadaEn: '2026-12-06T22:00:00Z',
  },
} as ServicioDeIa;

const consumo = (extra: Partial<ConsumoDeIa>): ConsumoDeIa => ({
  mes: '2026-12',
  consultas: 180,
  costoEstimadoUsd: 12.4,
  cupoUsd: 20,
  porcentajeDelCupo: 62,
  consultasRestantesEstimadas: 217,
  superoAviso: false,
  agotado: false,
  ...extra,
});

describe('ServicioDeIaDelCentro', () => {
  let fixture: ComponentFixture<ServicioDeIaDelCentro>;
  let httpMock: HttpTestingController;

  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const estado = (status: number) => ({ status, statusText: 'x' });
  const boton = (texto: string): HTMLButtonElement | undefined =>
    Array.from(html().querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes(texto),
    );
  const campo = (): HTMLInputElement =>
    html().querySelector<HTMLInputElement>('#servicio-clave-anthropic')!;
  const cargar = async (servicio: ServicioDeIa): Promise<void> => {
    httpMock.expectOne(URL).flush(servicio);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ServicioDeIaDelCentro],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
        provideRouter([]),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(TenantContextStore).select({ organizationId: 1, organizationName: 'Centro A' });
    fixture = TestBed.createComponent(ServicioDeIaDelCentro);
    await fixture.whenStable();
  });

  afterEach(() => httpMock.verify());

  it(
    'IA integrada: tarjeta del plan, sin campos de clave ni barra de cupo inventada',
    async () => {
      await cargar(INCLUIDA);
      expect(html().textContent).toContain('Asistente incluido en tu plan');
      expect(html().querySelector('.marca-estado')?.textContent).toContain('Incluida en tu plan');
      expect(campo()).toBeNull();
      expect(html().querySelector('[role="meter"], progress')).toBeNull();
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it(
    'IA integrada, uso normal: % usado, dólares de dólares, barra con marca al 80 %, consultas restantes',
    async () => {
      await cargar({ ...INCLUIDA, consumo: consumo({}) });
      expect(html().querySelector('[data-testid="cupo-porcentaje"]')?.textContent).toContain(
        '62 % usado',
      );
      expect(html().querySelector('.servicio__cupo-numero')?.textContent).toContain(
        'US$ 12,40 de US$ 20',
      );
      expect(html().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('62');
      expect(html().querySelector('.barra__marca')).not.toBeNull();
      expect(html().querySelector('[data-testid="cupo-restantes"]')?.textContent).toContain(
        '≈ 217 consultas',
      );
      expect(html().textContent).toContain('Se renueva el 1 de enero');
      expect(html().textContent).toContain('Para ampliar el cupo, comunicate con AKINE');
      expect(html().textContent).not.toContain('Usaste más del 80 %');
      expect(html().querySelectorAll('button').length).toBe(0);
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it(
    'IA integrada, pasó el 80 %: aviso con hasta cuándo alcanza',
    async () => {
      await cargar({
        ...INCLUIDA,
        consumo: consumo({
          costoEstimadoUsd: 16.4,
          porcentajeDelCupo: 82,
          superoAviso: true,
          consultasRestantesEstimadas: 60,
          fechaEstimadaDeAgotamiento: '2026-12-24',
        }),
      });
      expect(html().textContent).toContain('Usaste más del 80 % del cupo');
      expect(html().textContent).toContain('Al ritmo actual se termina el 24/12');
      expect(html().querySelector('[data-testid="cupo-ritmo"]')?.textContent).toContain('24/12');
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it(
    'IA integrada, cupo agotado: el asistente se detuvo y se pide a AKINE, no hay botón para pedir más',
    async () => {
      await cargar({
        ...INCLUIDA,
        consumo: consumo({
          costoEstimadoUsd: 20.3,
          porcentajeDelCupo: 101,
          superoAviso: true,
          agotado: true,
          consultasRestantesEstimadas: undefined,
        }),
      });
      expect(html().textContent).toContain('El asistente se detuvo: llegaste al cupo de diciembre');
      expect(html().textContent).toContain('hasta el 1 de enero');
      expect(html().textContent).toContain('Sin consultas disponibles este mes');
      expect(html().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('100');
      expect(html().querySelector('.barra--tope')).not.toBeNull();
      expect(html().querySelector('[data-testid="cupo-ritmo"]')).toBeNull();
      expect(html().querySelectorAll('button').length).toBe(0);
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it(
    'con tu key: consumo estimado del mes con enlace a Claude Console',
    async () => {
      await cargar({
        ...CON_CLAVE,
        consumo: consumo({
          consultas: 95,
          costoEstimadoUsd: 3.2,
          cupoUsd: undefined,
          porcentajeDelCupo: undefined,
          consultasRestantesEstimadas: undefined,
        }),
      } as ServicioDeIa);
      const bloque = html().querySelector('[data-testid="consumo-cuenta-propia"]')!;
      expect(bloque.textContent).toContain('Consumo de diciembre');
      expect(bloque.querySelector('[data-testid="consumo-estimado"]')?.textContent).toContain(
        '≈ US$ 3,20',
      );
      expect(bloque.textContent).toContain('95 consultas');
      expect(bloque.querySelector('a')?.getAttribute('href')).toBe(
        'https://platform.claude.com/usage',
      );
      expect(html().querySelector('[role="meter"]')).toBeNull();
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('con tu key sin consumo (otro rol): no muestra el bloque', async () => {
    await cargar(CON_CLAVE);
    expect(html().querySelector('[data-testid="consumo-cuenta-propia"]')).toBeNull();
  });

  it(
    'sin IA: explica las dos formas de sumarla y lleva a la suscripción',
    async () => {
      await cargar(SIN_IA);
      expect(html().textContent).toContain('Tu plan no incluye inteligencia artificial');
      expect(html().textContent).toContain('IA integrada');
      expect(html().textContent).toContain('IA con tu key');
      const enlace = html().querySelector<HTMLAnchorElement>('a.boton')!;
      expect(enlace.getAttribute('href')).toBe('/organizacion/suscripcion');
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it(
    'con tu key sin clave: Claude activo, OpenAI deshabilitado, ayuda visible y la clave se vacía',
    async () => {
      await cargar(SIN_CLAVE);
      expect(html().textContent).toContain('El asistente todavía no funciona');
      const proveedores = html().querySelectorAll<HTMLButtonElement>('.servicio__proveedor');
      expect(proveedores[0].getAttribute('aria-pressed')).toBe('true');
      expect(proveedores[1].disabled).toBe(true);
      expect(proveedores[1].textContent).toContain('próximamente');
      expect(campo().type).toBe('password');
      expect(campo().getAttribute('autocomplete')).toBe('off');
      expect(campo().getAttribute('spellcheck')).toBe('false');
      expect(html().querySelector('#servicio-clave-ayuda')!.classList).toContain('ayuda--fija');

      campo().value = ` ${CLAVE} `;
      campo().dispatchEvent(new Event('input'));
      boton('Verificar y guardar')!.click();

      const put = httpMock.expectOne({ method: 'PUT', url: URL_CLAVE });
      expect(put.request.body).toEqual({ clave: CLAVE });
      // Se vacia antes de que responda el servidor.
      await fixture.whenStable();
      expect(campo().value).toBe('');
      put.flush(CON_CLAVE);
      await fixture.whenStable();

      expect(html().textContent).toContain('sk-ant-…W9xY');
      expect(html().textContent).toContain('Ana Admin');
      expect(html().textContent).not.toContain(CLAVE);
      expect(campo()).toBeNull();
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('una clave rechazada muestra el motivo del servidor y vacía el campo', async () => {
    await cargar(SIN_CLAVE);
    campo().value = 'sk-ant-oat01-tokenDeSuscripcion';
    campo().dispatchEvent(new Event('input'));
    boton('Verificar y guardar')!.click();
    httpMock.expectOne({ method: 'PUT', url: URL_CLAVE }).flush(
      {
        type: 'https://akine.app/problems/validation-error',
        title: 'Clave de Anthropic invalida',
        status: 400,
        detail:
          'Eso es un token de una suscripción de Claude (claude setup-token), no una clave de API.',
      },
      estado(400),
    );
    await fixture.whenStable();
    expect(html().textContent).toContain('no una clave de API');
    expect(campo().value).toBe('');
  });

  it('el campo vacío no sale a la red', async () => {
    await cargar(SIN_CLAVE);
    boton('Verificar y guardar')!.click();
    await fixture.whenStable();
    httpMock.expectNone({ method: 'PUT', url: URL_CLAVE });
    expect(html().textContent).toContain('Pegá la clave');
  });

  it('conectada: Probar funciona y "Cambiar clave" abre el campo y se puede cancelar', async () => {
    await cargar(CON_CLAVE);
    expect(html().querySelector('.marca-estado')?.textContent).toContain('Conectada');

    boton('Probar')!.click();
    httpMock
      .expectOne({ method: 'POST', url: `${URL_CLAVE}/prueba` })
      .flush({ resultado: 'VALIDA', detalle: 'Anthropic aceptó la clave.' });
    await fixture.whenStable();
    expect(html().textContent).toContain('La clave funciona');
    expect(html().querySelector('.marca-estado')?.textContent).toContain('Funcionando');

    boton('Cambiar clave')!.click();
    await fixture.whenStable();
    expect(campo()).not.toBeNull();
    boton('Cancelar')!.click();
    await fixture.whenStable();
    expect(campo()).toBeNull();
  });

  it(
    'la prueba que falla dice qué hacer, con el detalle del servidor',
    async () => {
      await cargar(CON_CLAVE);
      boton('Probar')!.click();
      httpMock
        .expectOne({ method: 'POST', url: `${URL_CLAVE}/prueba` })
        .flush({ resultado: 'RECHAZADA', detalle: 'Anthropic respondió 401.' });
      await fixture.whenStable();
      expect(html().textContent).toContain('Anthropic no acepta la clave');
      expect(html().textContent).toContain('Anthropic respondió 401.');
      expect(html().textContent).toContain('Creá una clave nueva');
      expect(html().querySelector('.marca-estado')?.textContent).toContain('No funciona');
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('desconectar pide confirmación que avisa que el asistente deja de funcionar', async () => {
    await cargar(CON_CLAVE);
    boton('Desconectar')!.click();
    await fixture.whenStable();
    httpMock.expectNone({ method: 'DELETE', url: URL_CLAVE });
    expect(html().textContent).toContain('el asistente deja de funcionar');

    // Cancelar no borra nada.
    boton('Cancelar')!.click();
    await fixture.whenStable();
    httpMock.expectNone({ method: 'DELETE', url: URL_CLAVE });
    expect(html().textContent).not.toContain('el asistente deja de funcionar');

    boton('Desconectar')!.click();
    await fixture.whenStable();
    html().querySelector<HTMLButtonElement>('.boton--peligro')!.click();
    httpMock.expectOne({ method: 'DELETE', url: URL_CLAVE }).flush(SIN_CLAVE);
    await fixture.whenStable();
    expect(campo()).not.toBeNull();
    expect(html().textContent).toContain('El asistente todavía no funciona');
  });

  it('una clave que ya no se puede descifrar lo avisa y no ofrece probar', async () => {
    await cargar({ ...CON_CLAVE, clave: { ultimos4: 'W9xY', utilizable: false } });
    expect(html().textContent).toContain('Hay que volver a cargarla');
    expect(boton('Probar')).toBeUndefined();
  });

  it('un rol sin permiso (403) no ve nada', async () => {
    httpMock
      .expectOne(URL)
      .flush({ type: 'https://akine.app/problems/forbidden', status: 403 }, estado(403));
    await fixture.whenStable();
    expect(html().querySelector('section')).toBeNull();
  });

  it('un error de lectura ofrece reintentar', async () => {
    httpMock.expectOne(URL).flush({ status: 500 }, estado(500));
    await fixture.whenStable();
    boton('Reintentar')!.click();
    await cargar(INCLUIDA);
    expect(html().textContent).toContain('Asistente incluido en tu plan');
  });

  it('al destruirse corta la lectura en vuelo', () => {
    const lectura = httpMock.expectOne(URL);
    fixture.destroy();
    expect(lectura.cancelled).toBe(true);
  });

  it('al destruirse no corta una escritura en vuelo y su respuesta no rompe', async () => {
    await cargar(CON_CLAVE);
    boton('Desconectar')!.click();
    await fixture.whenStable();
    html().querySelector<HTMLButtonElement>('.boton--peligro')!.click();
    const borrado = httpMock.expectOne({ method: 'DELETE', url: URL_CLAVE });
    const exito = vi.spyOn(TestBed.inject(AvisosStore), 'exito');
    fixture.destroy();
    expect(borrado.cancelled).toBe(false);
    borrado.flush(SIN_CLAVE);
    expect(exito).toHaveBeenCalled();
  });

  it('al reintentar con éxito se va la alerta del fallo anterior', async () => {
    httpMock.expectOne(URL).flush({ status: 500 }, estado(500));
    await fixture.whenStable();
    expect(html().querySelector('app-alerta')).not.toBeNull();
    boton('Reintentar')!.click();
    await cargar(INCLUIDA);
    expect(html().querySelector('app-alerta')).toBeNull();
  });

  it('al cambiar de centro con una escritura en vuelo no queda ocupado', async () => {
    await cargar(CON_CLAVE);
    boton('Probar')!.click();
    const prueba = httpMock.expectOne({ method: 'POST', url: `${URL_CLAVE}/prueba` });
    TestBed.inject(TenantContextStore).select({ organizationId: 2, organizationName: 'Centro B' });
    await fixture.whenStable();
    httpMock.expectOne('/api/v1/organizations/2/ia/servicio').flush(CON_CLAVE);
    prueba.flush({ resultado: 'VALIDA' });
    await fixture.whenStable();
    expect(boton('Probar')!.disabled).toBe(false);
  });

  it('una clave de solo espacios es inválida y no sale a la red', async () => {
    await cargar(SIN_CLAVE);
    campo().value = '   ';
    campo().dispatchEvent(new Event('input'));
    boton('Verificar y guardar')!.click();
    await fixture.whenStable();
    httpMock.expectNone({ method: 'PUT', url: URL_CLAVE });
    expect(html().textContent).toContain('Pegá la clave');
  });

  it('sin centro elegido no queda consultando', async () => {
    httpMock.expectOne(URL);
    TestBed.inject(TenantContextStore).clear();
    await fixture.whenStable();
    expect(html().textContent).not.toContain('Consultando');
  });
});
