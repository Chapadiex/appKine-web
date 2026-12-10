import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { IaDelCentro } from './ia-del-centro';

const URL = '/api/v1/platform/organizations/4/ia';
const CLAVE = 'sk-ant-api03-claveSinteticaSoloParaTests_abcdefghijklmnopqrstuvwxyzW9xY';
const MODELOS = ['claude-sonnet-5-5', 'claude-haiku-5-5'];

const FUNCIONANDO = {
  nivelIa: 'INTEGRADA',
  adminConfigurada: false,
  estado: 'ACTIVA',
  modelo: 'claude-sonnet-5-5',
  modelosPermitidos: MODELOS,
  workspace: { id: 'wrkspc_01ABC', nombre: 'akine-centro-4-kinesio-norte' },
  clave: { cargadaEn: '2026-12-06T22:00:00Z', ultimos4: 'a1B2', utilizable: true },
  ultimaConsultaRespondida: '2026-12-07T15:00:00Z',
};
const FALTA_CLAVE = {
  nivelIa: 'INTEGRADA',
  adminConfigurada: false,
  estado: 'FALTA_CLAVE',
  modelo: 'claude-sonnet-5-5',
  modelosPermitidos: MODELOS,
};
const CONSUMO = {
  mes: '2026-12',
  consultas: 180,
  costoEstimadoUsd: 12.4,
  costoOficialUsd: 11.9,
  cupoUsd: 20,
  porcentajeDelCupo: 62,
  consultasRestantesEstimadas: 217,
  superoAviso: false,
  agotado: false,
};
const MES = (mes: string, extra: object = {}): object => ({
  mes,
  consultas: 400,
  costoEstimadoUsd: 7.2,
  costoOficialUsd: 7.0,
  cupoUsd: 20,
  porcentajeDelCupo: 36,
  modelos: [{ modelo: 'claude-sonnet-5-5', consultas: 400, costoEstimadoUsd: 7.2 }],
  ...extra,
});
const HISTORIAL = [MES('2026-12'), MES('2026-11'), MES('2026-10'), MES('2026-09'), MES('2026-08')];
const CON_ERROR = {
  ...FUNCIONANDO,
  estado: 'NO_FUNCIONA',
  ultimoError: { ocurridoEn: '2026-12-07T21:05:00Z', detalle: '401: la clave fue desactivada' },
};

describe('IaDelCentro', () => {
  let fixture: ComponentFixture<IaDelCentro>;
  let httpMock: HttpTestingController;

  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const boton = (texto: string): HTMLButtonElement =>
    Array.from(html().querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes(texto),
    )!;
  const campo = (id: string): HTMLInputElement => html().querySelector<HTMLInputElement>(id)!;
  const escribir = (id: string, valor: string): void => {
    campo(id).value = valor;
    campo(id).dispatchEvent(new Event('input'));
  };

  async function abrir(
    respuesta: object,
    orgId = 4,
    historial: readonly object[] = [],
  ): Promise<void> {
    fixture = TestBed.createComponent(IaDelCentro);
    fixture.componentRef.setInput('orgId', orgId);
    await fixture.whenStable();
    httpMock.expectOne(`/api/v1/platform/organizations/${orgId}/ia`).flush(respuesta);
    await fixture.whenStable();
    if ((respuesta as { nivelIa: string }).nivelIa === 'INTEGRADA') {
      const pedido = httpMock.expectOne(
        (r) => r.url === `/api/v1/platform/organizations/${orgId}/ia/historial`,
      );
      expect(pedido.request.params.get('size')).toBe('4');
      pedido.flush({ content: historial, page: 0, size: 4, totalElements: historial.length });
      await fixture.whenStable();
    }
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [IaDelCentro],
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
    'funcionando: estado, última consulta, modelo y diagnóstico plegado sin acciones urgentes',
    async () => {
      await abrir(FUNCIONANDO);
      expect(html().querySelector('[data-testid="ia-falta-clave"]')).toBeNull();
      expect(html().querySelector('[data-testid="ia-no-funciona"]')).toBeNull();
      expect(html().querySelector('[data-testid="ia-modalidad"]')?.textContent).toContain(
        'IA integrada',
      );
      expect(html().querySelector('[data-testid="ia-estado"]')?.textContent).toContain(
        'Funcionando',
      );
      expect(html().querySelector('[data-testid="ia-ultima-consulta"]')?.textContent).toContain(
        'Última consulta respondida',
      );
      const chips = Array.from(html().querySelectorAll('.ia__chip'));
      expect(
        chips.map(
          (c) => `${c.querySelector('b')?.textContent}|${c.querySelector('span')?.textContent}`,
        ),
      ).toEqual(['Sonnet 5.5|Recomendado', 'Haiku 5.5|Económico']);
      expect(html().querySelector('.ia__chip')?.getAttribute('title')).toContain('preguntas');
      const tecnico = html().querySelector<HTMLDetailsElement>('[data-testid="ia-tecnico"]')!;
      expect(tecnico.open).toBe(false);
      expect(tecnico.textContent).toContain('sk-ant-…a1B2');
      expect(tecnico.textContent).toContain('akine-centro-4-kinesio-norte');
      expect(html().textContent).not.toContain(CLAVE);
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('cambiar el modelo manda solo el modelo elegido y guarda con la respuesta', async () => {
    await abrir(FUNCIONANDO);
    expect(boton('Guardar cambios').disabled).toBe(true);
    expect(boton('Descartar').disabled).toBe(true);
    html().querySelector<HTMLInputElement>('input[value="claude-haiku-5-5"]')!.click();
    await fixture.whenStable();
    boton('Guardar cambios').click();
    const put = httpMock.expectOne({ method: 'PUT', url: `${URL}/modelo` });
    expect(put.request.body).toEqual({ modelo: 'claude-haiku-5-5' });
    httpMock.expectNone({ method: 'PUT', url: `${URL}/cupo` });
    put.flush({ ...FUNCIONANDO, modelo: 'claude-haiku-5-5' });
    await fixture.whenStable();
    expect(boton('Guardar cambios').disabled).toBe(true);
  });

  it('descartar vuelve el modelo y el cupo a lo guardado sin enviar nada', async () => {
    await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, HISTORIAL);
    html().querySelector<HTMLInputElement>('input[value="claude-haiku-5-5"]')!.click();
    escribir('#ia-cupo', '35');
    await fixture.whenStable();
    expect(boton('Descartar').disabled).toBe(false);
    boton('Descartar').click();
    await fixture.whenStable();
    expect(campo('input[value="claude-sonnet-5-5"]').checked).toBe(true);
    expect(campo('#ia-cupo').value).toBe('');
    expect(boton('Guardar cambios').disabled).toBe(true);
  });

  it('modelo y cupo cambiados juntos: un solo botón manda los dos pedidos', async () => {
    await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, HISTORIAL);
    html().querySelector<HTMLInputElement>('input[value="claude-haiku-5-5"]')!.click();
    escribir('#ia-cupo', '30,50');
    await fixture.whenStable();
    boton('Guardar cambios').click();
    httpMock
      .expectOne({ method: 'PUT', url: `${URL}/modelo` })
      .flush({ ...FUNCIONANDO, modelo: 'claude-haiku-5-5', consumo: CONSUMO });
    await fixture.whenStable();
    const cupo = httpMock.expectOne({ method: 'PUT', url: `${URL}/cupo` });
    expect(cupo.request.body).toEqual({ cupoUsd: 30.5 });
    cupo.flush({ ...CONSUMO, cupoUsd: 30.5 });
    await fixture.whenStable();
    expect(html().querySelector('[data-testid="ia-error"]')).toBeNull();
    expect(campo('input[value="claude-haiku-5-5"]').checked).toBe(true);
    // La respuesta del modelo no pisa el cupo nuevo.
    expect(html().querySelector('[data-testid="ia-consumo"]')?.textContent).toContain(
      'de US$ 30,50 de cupo',
    );
  });

  it('si falla uno de los dos, guarda el otro y dice cuál falló', async () => {
    await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, HISTORIAL);
    html().querySelector<HTMLInputElement>('input[value="claude-haiku-5-5"]')!.click();
    escribir('#ia-cupo', '40');
    await fixture.whenStable();
    boton('Guardar cambios').click();
    httpMock
      .expectOne({ method: 'PUT', url: `${URL}/modelo` })
      .flush(
        { status: 409, detail: 'Modelo no permitido' },
        { status: 409, statusText: 'Conflict' },
      );
    await fixture.whenStable();
    httpMock.expectOne({ method: 'PUT', url: `${URL}/cupo` }).flush({ ...CONSUMO, cupoUsd: 40 });
    await fixture.whenStable();
    const error = html().querySelector('[data-testid="ia-error"]')?.textContent;
    expect(error).toContain('No pudimos cambiar el modelo');
    expect(error).toContain('Modelo no permitido');
    expect(error).not.toContain('cupo:');
    expect(html().querySelector('[data-testid="ia-consumo"]')?.textContent).toContain(
      'de US$ 40 de cupo',
    );
    // El modelo sigue elegido para reintentar.
    expect(boton('Guardar cambios').disabled).toBe(false);
  });

  it(
    'falta la clave: muestra los pasos, manda la clave limpia, la vacía al enviar y activa',
    async () => {
      await abrir(FALTA_CLAVE);
      expect(html().querySelector('[data-testid="ia-falta-clave"]')?.textContent).toContain(
        'falta cargar su clave',
      );
      // Sin clave no hay mes en curso ni diagnóstico.
      expect(html().querySelector('[data-testid="ia-mes"]')).toBeNull();
      expect(html().querySelector('[data-testid="ia-tecnico"]')).toBeNull();
      expect(html().querySelector('[data-testid="ia-estado"]')?.textContent).toContain(
        'Falta la clave',
      );
      expect(html().querySelector('.ia__grilla--una')).not.toBeNull();
      const clave = campo('#ia-clave');
      expect(clave.type).toBe('password');
      expect(clave.getAttribute('autocomplete')).toBe('off');
      expect(clave.getAttribute('spellcheck')).toBe('false');
      const ayuda = html().querySelector('#ia-clave-ayuda')!;
      expect(ayuda.classList).toContain('ayuda--fija');
      await esperarSinViolaciones(html());

      escribir('#ia-clave', ` ${CLAVE} `);
      boton('Verificar y activar').click();
      const put = httpMock.expectOne({ method: 'PUT', url: `${URL}/clave` });
      expect(put.request.body).toEqual({ clave: CLAVE });
      await fixture.whenStable();
      expect(campo('#ia-clave').value).toBe('');
      put.flush(FUNCIONANDO);
      await fixture.whenStable();

      expect(html().querySelector('[data-testid="ia-falta-clave"]')).toBeNull();
      expect(html().querySelector('#ia-clave')).toBeNull();
      expect(html().querySelector('[data-testid="ia-estado"]')?.textContent).toContain(
        'Funcionando',
      );
      expect(html().textContent).not.toContain(CLAVE);
    },
    TIMEOUT_AXE,
  );

  it('sin clave también se elige el modelo', async () => {
    await abrir(FALTA_CLAVE);
    html().querySelector<HTMLInputElement>('input[value="claude-haiku-5-5"]')!.click();
    await fixture.whenStable();
    boton('Guardar cambios').click();
    const put = httpMock.expectOne({ method: 'PUT', url: `${URL}/modelo` });
    expect(put.request.body).toEqual({ modelo: 'claude-haiku-5-5' });
    put.flush({ ...FALTA_CLAVE, modelo: 'claude-haiku-5-5' });
    await fixture.whenStable();
    expect(campo('input[value="claude-haiku-5-5"]').checked).toBe(true);
  });

  it('una clave de otro espacio de trabajo se rechaza con su motivo y el campo queda vacío', async () => {
    await abrir(FALTA_CLAVE);
    escribir('#ia-clave', CLAVE);
    boton('Verificar y activar').click();
    httpMock.expectOne({ method: 'PUT', url: `${URL}/clave` }).flush(
      {
        status: 400,
        detail:
          'La clave es válida pero pertenece a otro espacio de trabajo. Creala dentro del espacio de trabajo de este centro.',
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await fixture.whenStable();
    expect(html().querySelector('[data-testid="ia-error"]')?.textContent).toContain(
      'pertenece a otro espacio de trabajo',
    );
    expect(campo('#ia-clave').value).toBe('');
    expect(html().querySelector('[data-testid="ia-falta-clave"]')).not.toBeNull();
    expect(html().textContent).not.toContain(CLAVE);
  });

  it('con Admin API el espacio de trabajo lo crea AKINE con un botón, sin pegar nada', async () => {
    await abrir({ ...FALTA_CLAVE, adminConfigurada: true });
    expect(html().querySelector('#ia-clave')).toBeNull();
    expect(html().querySelector('#ia-workspace-id')).toBeNull();
    boton('Crear el espacio de trabajo').click();
    const post = httpMock.expectOne({ method: 'POST', url: `${URL}/workspace` });
    expect(post.request.body).toBeNull();
    post.flush({
      ...FALTA_CLAVE,
      adminConfigurada: true,
      workspace: { id: 'wrkspc_01NEW', nombre: 'akine-centro-4-kinesio-norte' },
    });
    await fixture.whenStable();
    expect(html().querySelector('#ia-clave')).not.toBeNull();
    expect(html().textContent).toContain('akine-centro-4-kinesio-norte');
  });

  it('sin Admin API el administrador pega el id del espacio de trabajo que creó en Console', async () => {
    await abrir(FALTA_CLAVE);
    escribir('#ia-workspace-id', ' wrkspc_01MANUAL ');
    escribir('#ia-workspace-nombre', 'Kinesio Norte');
    boton('Registrar el espacio de trabajo').click();
    const post = httpMock.expectOne({ method: 'POST', url: `${URL}/workspace` });
    expect(post.request.body).toEqual({ workspaceId: 'wrkspc_01MANUAL', nombre: 'Kinesio Norte' });
    post.flush({ ...FALTA_CLAVE, workspace: { id: 'wrkspc_01MANUAL', nombre: 'Kinesio Norte' } });
    await fixture.whenStable();
    expect(html().textContent).toContain('Kinesio Norte');
  });

  it(
    'Anthropic rechaza las consultas: dice el motivo, abre el diagnóstico y permite probar o reemplazar',
    async () => {
      await abrir(CON_ERROR);
      const aviso = html().querySelector('[data-testid="ia-no-funciona"]')!;
      expect(aviso.textContent).toContain('Anthropic rechaza las consultas');
      expect(html().querySelector('[data-testid="ia-ultimo-error-aviso"]')?.textContent).toContain(
        '401: la clave fue desactivada',
      );
      expect(html().querySelector('[data-testid="ia-estado"]')?.textContent).toContain(
        'No funciona',
      );
      expect(html().querySelector<HTMLDetailsElement>('[data-testid="ia-tecnico"]')!.open).toBe(
        true,
      );
      expect(html().querySelector('[data-testid="ia-ultimo-error"]')?.textContent).toContain(
        '401: la clave fue desactivada',
      );
      await esperarSinViolaciones(html());

      boton('Probar de nuevo').click();
      httpMock
        .expectOne({ method: 'POST', url: `${URL}/clave/prueba` })
        .flush({ resultado: 'RECHAZADA', detalle: 'Anthropic no reconoce la clave.' });
      await fixture.whenStable();
      expect(html().querySelector('[data-testid="ia-prueba"]')?.textContent).toContain(
        'Anthropic no reconoce la clave.',
      );

      boton('Reemplazar la clave').click();
      await fixture.whenStable();
      expect(html().querySelector('#ia-clave')).not.toBeNull();
      boton('Cancelar').click();
      await fixture.whenStable();
      expect(html().querySelector('#ia-clave')).toBeNull();
    },
    TIMEOUT_AXE,
  );

  it(
    'con su key: solo la leyenda de privacidad, sin consumo, modelo ni configuración',
    async () => {
      await abrir({ nivelIa: 'PROPIA', adminConfigurada: false });
      expect(html().querySelector('[data-testid="ia-cuenta-propia"]')?.textContent).toContain(
        'AKINE no ve su consumo, su modelo ni su configuración',
      );
      expect(html().querySelector('[data-testid="ia-modalidad"]')?.textContent).toContain(
        'IA con su key',
      );
      expect(html().querySelector('input, button, details, .ia__grilla')).toBeNull();
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('sin IA: "No contrató IA" y nada más', async () => {
    await abrir({ nivelIa: 'NINGUNA', adminConfigurada: false });
    expect(html().querySelector('[data-testid="ia-sin-ia"]')?.textContent).toContain(
      'No contrató IA',
    );
    expect(html().querySelector('input, button, details, .ia__grilla')).toBeNull();
  });

  it(
    'mes en curso: consumo contra cupo con barra y los tres meses anteriores sin repetir el actual',
    async () => {
      await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, HISTORIAL);
      expect(html().querySelector('[data-testid="ia-consumo-usd"]')?.textContent).toContain(
        'US$ 12,40',
      );
      expect(html().querySelector('[data-testid="ia-consumo"]')?.textContent).toContain(
        'de US$ 20 de cupo',
      );
      expect(html().querySelector('[data-testid="ia-consumo-pct"]')?.textContent).toContain(
        '62 % usado',
      );
      expect(html().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('62');
      expect(html().querySelector('[data-testid="ia-consumo"]')?.textContent).toContain(
        'costo oficial de Anthropic US$ 11,90',
      );
      expect(html().querySelector('[data-testid="ia-cupo-casi-agotado"]')).toBeNull();
      expect(html().querySelector('[data-testid="ia-cupo-agotado"]')).toBeNull();
      const filas = html().querySelectorAll('[data-testid="ia-anteriores"] tbody tr');
      expect(filas.length).toBe(3);
      expect(filas[0].textContent).toContain('noviembre de 2026');
      expect(html().textContent).not.toContain('agosto de 2026');
      const enlace = html().querySelector<HTMLAnchorElement>('[data-testid="ia-ver-historial"]')!;
      expect(enlace.getAttribute('href')).toBe('/plataforma/centros/4/consumo-de-ia');
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('sin meses anteriores lo dice y no dibuja la tabla', async () => {
    await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, [MES('2026-12')]);
    expect(html().querySelector('[data-testid="ia-anteriores"] table')).toBeNull();
    expect(html().querySelector('[data-testid="ia-anteriores"]')?.textContent).toContain(
      'Todavía no hay meses anteriores',
    );
  });

  it(
    'pasó el 80 %: bloque "Cupo casi agotado" que lleva al campo del cupo',
    async () => {
      await abrir(
        {
          ...FUNCIONANDO,
          consumo: {
            ...CONSUMO,
            costoEstimadoUsd: 18.2,
            porcentajeDelCupo: 91,
            superoAviso: true,
            fechaEstimadaDeAgotamiento: '2026-12-24',
          },
        },
        4,
        HISTORIAL,
      );
      const aviso = html().querySelector('[data-testid="ia-cupo-casi-agotado"]')!;
      expect(aviso.textContent).toContain('Cupo casi agotado');
      expect(aviso.textContent).toContain('Usó el 91 % del cupo');
      expect(aviso.textContent).toContain('se termina el 24/12');
      expect(html().querySelector('.barra--aviso')).not.toBeNull();
      const campoCupo = campo('#ia-cupo');
      campoCupo.scrollIntoView = vi.fn();
      const enfocar = vi.spyOn(campoCupo, 'focus');
      Array.from(aviso.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Ir a Configuración'))!
        .click();
      expect(enfocar).toHaveBeenCalled();
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it(
    'cupo agotado: bloque "Cupo agotado" con la barra llena',
    async () => {
      await abrir(
        {
          ...FUNCIONANDO,
          consumo: {
            ...CONSUMO,
            costoEstimadoUsd: 20.4,
            porcentajeDelCupo: 102,
            superoAviso: true,
            agotado: true,
            consultasRestantesEstimadas: undefined,
          },
        },
        4,
        HISTORIAL,
      );
      const aviso = html().querySelector('[data-testid="ia-cupo-agotado"]')!;
      expect(aviso.textContent).toContain('Cupo agotado');
      expect(aviso.textContent).toContain('detenido hasta el mes siguiente');
      expect(html().querySelector('[data-testid="ia-cupo-casi-agotado"]')).toBeNull();
      expect(html().querySelector('.barra--tope')).not.toBeNull();
      expect(html().querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe('100');
      await esperarSinViolaciones(html());
    },
    TIMEOUT_AXE,
  );

  it('cambiar el cupo manda PUT /ia/cupo con el monto y actualiza el mes en curso', async () => {
    await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, HISTORIAL);
    expect(boton('Guardar cambios').disabled).toBe(true);
    escribir('#ia-cupo', '30,50');
    await fixture.whenStable();
    expect(boton('Guardar cambios').disabled).toBe(false);
    boton('Guardar cambios').click();
    const put = httpMock.expectOne({ method: 'PUT', url: `${URL}/cupo` });
    expect(put.request.body).toEqual({ cupoUsd: 30.5 });
    put.flush({ ...CONSUMO, cupoUsd: 30.5, porcentajeDelCupo: 41 });
    await fixture.whenStable();
    expect(html().querySelector('[data-testid="ia-consumo"]')?.textContent).toContain(
      'de US$ 30,50 de cupo',
    );
    expect(html().querySelector('[data-testid="ia-consumo-pct"]')?.textContent).toContain(
      '41 % usado',
    );
    expect(campo('#ia-cupo').value).toBe('');
  });

  it('un cupo fuera de rango no se envía y se explica', async () => {
    await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, HISTORIAL);
    escribir('#ia-cupo', '0');
    await fixture.whenStable();
    boton('Guardar cambios').click();
    await fixture.whenStable();
    httpMock.expectNone({ method: 'PUT', url: `${URL}/cupo` });
    expect(html().querySelector('.campo__error')?.textContent).toContain('entre 0,01 y 100.000');
  });

  it('si el servidor rechaza el cupo se muestra su mensaje y el cupo no cambia', async () => {
    await abrir({ ...FUNCIONANDO, consumo: CONSUMO }, 4, HISTORIAL);
    escribir('#ia-cupo', '40');
    await fixture.whenStable();
    boton('Guardar cambios').click();
    httpMock.expectOne({ method: 'PUT', url: `${URL}/cupo` }).flush(
      {
        status: 409,
        type: 'https://akine.app/problems/ia-no-incluida',
        detail: 'No tiene IA integrada',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await fixture.whenStable();
    expect(html().querySelector('[data-testid="ia-error"]')?.textContent).toContain(
      'No tiene IA integrada',
    );
    expect(html().querySelector('[data-testid="ia-consumo"]')?.textContent).toContain(
      'de US$ 20 de cupo',
    );
  });

  it('con su key: no pide el historial ni muestra consumo', async () => {
    await abrir({ nivelIa: 'PROPIA', adminConfigurada: false });
    expect(html().querySelector('[data-testid="ia-consumo"]')).toBeNull();
    expect(html().querySelector('[data-testid="ia-anteriores"]')).toBeNull();
  });

  it('un error de lectura se dice y deja reintentar', async () => {
    fixture = TestBed.createComponent(IaDelCentro);
    fixture.componentRef.setInput('orgId', 4);
    await fixture.whenStable();
    httpMock
      .expectOne(URL)
      .flush({ status: 500, detail: 'Falló' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    expect(html().textContent).toContain('No pudimos leer la IA del centro');
    boton('Reintentar').click();
    httpMock.expectOne(URL).flush({ nivelIa: 'NINGUNA', adminConfigurada: false });
    await fixture.whenStable();
    expect(html().querySelector('[data-testid="ia-sin-ia"]')).not.toBeNull();
  });

  it('cambiar de centro descarta la respuesta del anterior', async () => {
    fixture = TestBed.createComponent(IaDelCentro);
    fixture.componentRef.setInput('orgId', 4);
    await fixture.whenStable();
    const vieja = httpMock.expectOne(URL);
    fixture.componentRef.setInput('orgId', 5);
    await fixture.whenStable();
    httpMock.expectOne('/api/v1/platform/organizations/5/ia').flush({
      nivelIa: 'NINGUNA',
      adminConfigurada: false,
    });
    expect(vieja.cancelled).toBe(true);
    await fixture.whenStable();
    expect(html().querySelector('[data-testid="ia-sin-ia"]')).not.toBeNull();
    expect(html().querySelector('[data-testid="ia-tecnico"]')).toBeNull();
  });

  const urlDeHistorial = (r: { url: string }): boolean => r.url === `${URL}/historial`;

  it('si falla solo el historial, la ficha se muestra y lo dice en meses anteriores', async () => {
    fixture = TestBed.createComponent(IaDelCentro);
    fixture.componentRef.setInput('orgId', 4);
    await fixture.whenStable();
    httpMock.expectNone(urlDeHistorial);
    httpMock.expectOne(URL).flush(FUNCIONANDO);
    httpMock
      .expectOne(urlDeHistorial)
      .flush(
        { status: 500, detail: 'Falló el historial' },
        { status: 500, statusText: 'Server Error' },
      );
    await fixture.whenStable();
    expect(html().querySelector('[data-testid="ia-anteriores"]')?.textContent).toContain(
      'Falló el historial',
    );
  });

  it('al destruirse corta las lecturas en vuelo', async () => {
    fixture = TestBed.createComponent(IaDelCentro);
    fixture.componentRef.setInput('orgId', 4);
    await fixture.whenStable();
    const ficha = httpMock.expectOne(URL);
    fixture.destroy();
    expect(ficha.cancelled).toBe(true);
  });

  it('al destruirse no corta una escritura en vuelo y su respuesta no rompe', async () => {
    await abrir(FALTA_CLAVE);
    const exito = vi.spyOn(TestBed.inject(AvisosStore), 'exito');
    escribir('#ia-clave', CLAVE);
    boton('Verificar y activar').click();
    const put = httpMock.expectOne({ method: 'PUT', url: `${URL}/clave` });
    fixture.destroy();
    expect(put.cancelled).toBe(false);
    put.flush(FUNCIONANDO);
    expect(exito).toHaveBeenCalled();
  });
});
