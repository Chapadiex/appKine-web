import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { FichaDePersonaPage } from './ficha-de-persona-page';
import { PrecargaDeFicha } from '../../services/precarga-de-ficha';
import { ResumenDePersonaResponse } from '../../../../api/generated/model/resumen-de-persona-response';
import {
  PERMISO_COBRO_REGISTER,
  PERMISO_HC_READ,
  PERMISO_PACIENTE_MANAGE,
  PERMISO_SESION_REGISTER,
  PERMISO_TURNO_MANAGE,
} from '../../../../core/models/permisos';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { PerfilPropioStore } from '../../../../core/services/perfil-propio.store';
import {
  AvisoDelResumen,
  LineaDeTurnoDelResumen,
  CARGADOR_DEL_RESUMEN_CLINICO,
} from '../../../../core/resumen-clinico/resumen-clinico';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { FlujoDeTurnosStore } from '../../../../core/services/flujo-de-turnos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import {
  CambiosEnVivoFalso,
  pasarLaEsperaDeEventos,
} from '../../../../core/testing/cambios-en-vivo-falso';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { CoberturaDelHitoResponseEstadoCredencialEnum } from '../../../../api/generated/model/cobertura-del-hito-response';
import { crearConCabeceraDeFichaFija } from '../../../../layout/cabecera-de-ficha-fija/cabecera-de-ficha-fija.testing';

/**
 * El resumen clínico de verdad lo escribe la feature clinical y la ficha no lo importa (ADR-0004):
 * acá lo reemplaza uno falso con las mismas entradas y el mismo `display: contents`.
 */
@Component({
  selector: 'app-resumen-clinico-falso',
  template: '<section class="clinico-falso">Resumen clínico</section>',
  styles: ':host { display: contents; }',
})
class ResumenClinicoFalso {
  readonly personaId = input.required<number>();
  readonly avisosExtra = input<readonly AvisoDelResumen[]>([]);
  readonly financiador = input<string | null>(null);
  readonly urlDelResumen = input('');
  readonly turno = input<LineaDeTurnoDelResumen | undefined>(undefined);
  readonly alVerElTurno = input<() => void>(() => undefined);
}

const PERSONA = 7;
const RESUMEN = `/api/v1/personas/${PERSONA}/resumen`;
const BAJA_PERSONA = `/api/v1/personas/${PERSONA}`;
const BAJA_PERFIL = `/api/v1/personas/${PERSONA}/perfil-paciente`;
const PROXIMOS = (p: HttpRequest<unknown>): boolean =>
  p.url === `/api/v1/consultorios/3/turnos/personas/${PERSONA}`;

const PACIENTE = {
  id: PERSONA,
  apellido: 'Gomez',
  nombre: 'Ana',
  tipoDocumento: 'DNI',
  numeroDocumento: '27888999',
  telefono: '351-5550000',
  esPaciente: true,
  estado: 'ACTIVO',
  version: 3,
};

/** Un 360 completo: una seccion con datos, otra vacia, y una tercera omitida por permisos. */
const RESUMEN_COMPLETO = {
  persona: PACIENTE,
  adjuntosTotal: 2,
  adjuntosPorCategoria: { CREDENCIAL_COBERTURA: 1, DOCUMENTO_IDENTIDAD: 1 },
  secciones: [
    {
      seccion: 'turnos',
      indicadores: [
        { clave: 'turnos-futuros', etiqueta: 'Turnos futuros', cantidad: 3 },
        { clave: 'turnos-ausencias', etiqueta: 'Ausencias', cantidad: 0 },
      ],
      hitos: [
        {
          seccion: 'turnos',
          tipo: 'TURNO',
          ocurrioEn: '2026-09-15T12:48:00Z',
          titulo: 'Turno',
          estado: 'CONFIRMADO',
          referencia: 501,
        },
      ],
    },
    {
      // Forma real del contribuyente de B-5: la principal primero, afiliado ya enmascarado.
      seccion: 'coberturas',
      indicadores: [
        { clave: 'coberturas-vigentes', etiqueta: 'Coberturas vigentes', cantidad: 2 },
        { clave: 'credenciales-vencidas', etiqueta: 'Credenciales vencidas', cantidad: 1 },
      ],
      hitos: [
        {
          seccion: 'coberturas',
          tipo: 'COBERTURA_PRINCIPAL',
          ocurrioEn: '2026-03-01T00:00:00Z',
          titulo: 'OSDE · 310 · Afiliado ···4567 · hasta 2026-12-31',
          estado: 'VIGENTE',
          referencia: 11,
          // Desde 0.70.0 los datos viajan como campos: la pantalla no parte el titulo.
          cobertura: {
            tipo: 'FINANCIADA',
            financiadorId: 7,
            financiadorNombre: 'OSDE',
            planId: 70,
            planNombre: '310',
            afiliadoEnmascarado: '···4567',
            vigenciaDesde: '2026-03-01',
            vigenciaHasta: '2026-12-31',
            principal: true,
            estadoCredencial: CoberturaDelHitoResponseEstadoCredencialEnum.VIGENTE,
            credencialVigenciaHasta: '2027-02-28',
          },
        },
        {
          // Sin `cobertura`: un backend anterior a 0.70.0. Se degrada al titulo entero.
          seccion: 'coberturas',
          tipo: 'COBERTURA',
          ocurrioEn: '2026-01-15T00:00:00Z',
          titulo: 'IOSFA · General · Afiliado ··· · sin vencimiento',
          estado: 'CREDENCIAL_VENCIDA',
          referencia: 12,
        },
      ],
    },
    // Seccion de un contribuyente que el frontend no conoce, vacia: se pinta con la forma generica.
    { seccion: 'clases', indicadores: [], hitos: [] },
  ],
  seccionesOmitidas: [{ seccion: 'economia', permisoRequerido: 'cobro:register' }],
};

/**
 * Spec de la ficha 360 (RF-M07-004, AKINE-03.02).
 *
 * <p>Cubre solo lo que decide comportamiento, y el primer bloque es la razon de ser de la
 * pantalla:
 *
 * <ol>
 *   <li><b>Una seccion omitida por permisos y una seccion vacia no se ven igual.</b> El backend
 *       recorta y no rechaza; si la pantalla tratara las dos igual, el operador leeria "sin
 *       turnos" donde en realidad dice "no podes ver los turnos". Es la unica diferencia que el
 *       usuario no puede deducir por su cuenta.</li>
 *   <li><b>Las dos bajas mandan motivo</b>, y la de persona manda ademas la version. Con el motivo
 *       vacio no sale ninguna peticion: es el defecto que 03.01 pago —un panel que rotula el campo
 *       como opcional y valida como obligatorio deja la accion inejecutable— mirado desde el otro
 *       lado, porque aca el motivo <b>si</b> es obligatorio y el default del componente es el
 *       correcto.</li>
 *   <li><b>La pantalla no muestra nada clínico</b> y lo dice.</li>
 * </ol>
 */
describe('FichaDePersonaPage', () => {
  let enVivo: CambiosEnVivoFalso;
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;
  let permisos: PermissionsStore;

  /** Quién mira la ficha: la membresía 9, que es la del profesional de los turnos de prueba. */
  const perfilFalso = { membershipId: signal<number | null>(9), asegurarCargado: vi.fn() };
  const cargador = vi.fn<() => Promise<unknown>>();

  beforeEach(async () => {
    enVivo = new CambiosEnVivoFalso();
    cargador.mockReset();
    cargador.mockImplementation(() => Promise.resolve(ResumenClinicoFalso));
    await TestBed.configureTestingModule({
      imports: [FichaDePersonaPage],
      providers: [
        { provide: CARGADOR_DEL_RESUMEN_CLINICO, useValue: cargador },
        { provide: PerfilPropioStore, useValue: perfilFalso },
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: CambiosEnVivo, useValue: enVivo },
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
    permisos = TestBed.inject(PermissionsStore);
  });

  afterEach(() => {
    // La seccion de datos administrativos de la HC tiene su propio spec; aca solo se descarta.
    httpMock.match((p) => p.url.endsWith('/datos-administrativos'));
    // Los proximos turnos tienen su propio bloque; el resto de la ficha no depende de ellos.
    httpMock.match(PROXIMOS);
    // El portal pide su estado al montarse: tiene su propio spec.
    httpMock.match((p) => p.url.includes('/portal'));
    // El afiliado completo sale de las coberturas del paciente.
    httpMock.match((p) => p.url.endsWith('/coberturas'));
    // El bloque del portal del paciente tiene su propio spec (acceso-al-portal).
    httpMock.match((p) => /\/personas\/\d+\/portal$/.test(p.url));
    httpMock.verify();
  });

  // -------------------------------------------------------------------------------------
  // 1. Omitida por permisos contra vacia
  // -------------------------------------------------------------------------------------

  it('una sección omitida por permisos dice que falta permiso y nombra cual', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);
    const omitida =
      (fixture.nativeElement as HTMLElement).querySelector('.ficha-omitida')?.textContent ?? '';

    expect(omitida).toContain('Situación económica');
    expect(omitida).toContain('No tenés permiso para ver esta sección');
    // El codigo del permiso es lo que hace accionable el aviso: sin el, quien administra el centro
    // tiene que adivinar que habilitar.
    expect(omitida).toContain('cobro:register');
    // Y la tarjeta de saldo no aparece: "al día" mentiría.
    expect(texto(fixture)).not.toContain('Al día');
  });

  it('lo vacío es una línea con su acción, no una tarjeta en cero', async () => {
    const fixture = await montar({
      ...RESUMEN_COMPLETO,
      adjuntosTotal: 0,
      adjuntosPorCategoria: {},
      secciones: [{ seccion: 'coberturas', indicadores: [], hitos: [] }],
    });
    const contenido = texto(fixture);

    expect(contenido).toContain('Particular, sin obra social');
    expect(contenido).toContain('Sin documentos');
    expect(enlaceA(fixture, 'Cargar documentos')?.getAttribute('href')).toBe(
      `/pacientes/${PERSONA}/documentos`,
    );
    expect(contenido).not.toContain('Sin movimientos registrados');
  });

  it('en la primera carga toma el resumen que la ruta ya pidio, sin volver a la red', async () => {
    // AKINE-LCP: la ruta lo pide apenas vuelve el refresh (PrecargaDeFicha).
    const tomar = vi
      .spyOn(TestBed.inject(PrecargaDeFicha), 'tomar')
      .mockReturnValue(of(RESUMEN_COMPLETO as ResumenDePersonaResponse));
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_PACIENTE_MANAGE] });

    const fixture = crearConCabeceraDeFichaFija(FichaDePersonaPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();
    await estabilizar(fixture);

    expect(tomar).toHaveBeenCalledWith(PERSONA);
    httpMock.expectNone(RESUMEN);
    expect(texto(fixture)).toContain('OSDE');
  });

  // -------------------------------------------------------------------------------------
  // 2. Indicadores e hitos
  // -------------------------------------------------------------------------------------

  it('lo que falta o está vencido va arriba, cada cosa con dónde resolverla', async () => {
    const fixture = await montar({
      ...RESUMEN_COMPLETO,
      persona: { ...PACIENTE, telefono: undefined },
    });
    const pendientes =
      (fixture.nativeElement as HTMLElement).querySelector('.ficha-pendientes')?.textContent ?? '';

    expect(pendientes).toContain('Falta el teléfono');
    expect(pendientes).toContain('Falta la fecha de nacimiento');
    expect(pendientes).not.toContain('Falta el documento');
    // La credencial vencida sale de la cobertura sin campos (estado CREDENCIAL_VENCIDA).
    expect(pendientes).toContain('Credencial de la obra social vencida');
    expect(enlaceA(fixture, 'Completar')?.getAttribute('href')).toBe(
      `/pacientes?editar=${PERSONA}`,
    );
  });

  // -------------------------------------------------------------------------------------
  // 2b. Coberturas vigentes (B-5)
  // -------------------------------------------------------------------------------------

  it('la cobertura muestra la principal con su afiliado enmascarado y cuántas más hay', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);
    const tarjeta = (fixture.nativeElement as HTMLElement).querySelector(
      '[aria-labelledby="titulo-dato-cobertura"]',
    );
    const contenido = tarjeta?.textContent ?? '';

    expect(contenido).toContain('OSDE');
    expect(contenido).toContain('···4567');
    expect(contenido).toContain('y 1 más');
    expect(tarjeta?.querySelector(`a[href="/pacientes/${PERSONA}/coberturas"]`)).not.toBeNull();
  });

  // En un centro de solo actividades la API responde 409 a las coberturas: ni tarjeta ni lectura.
  it('sin KINESIOLOGIA no muestra la cobertura ni pide las coberturas del paciente', async () => {
    vi.spyOn(TestBed.inject(ContratacionStore), 'tiene').mockImplementation(
      (servicio) => servicio === 'ACTIVIDADES',
    );
    const fixture = await montar(RESUMEN_COMPLETO);

    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('[aria-labelledby="titulo-dato-cobertura"]')).toBeNull();
    expect(raiz.querySelector(`a[href="/pacientes/${PERSONA}/coberturas"]`)).toBeNull();
    httpMock.expectNone((p) => p.url.endsWith('/coberturas'));
  });

  it('un indicador de dinero se formatea con su moneda y no se suma con ningún otro', async () => {
    const fixture = await montar({
      ...RESUMEN_COMPLETO,
      seccionesOmitidas: [],
      secciones: [
        {
          seccion: 'economia',
          indicadores: [
            { clave: 'deuda-total', etiqueta: 'Deuda', importe: 8500.5, moneda: 'ARS' },
            { clave: 'obligaciones-abiertas', etiqueta: 'Deudas abiertas', cantidad: 2 },
          ],
          hitos: [],
        },
      ],
    });

    // 8500.5 se lee "8.500,50": una columna de plata se lee comparando, y "8500.5" no se compara.
    expect(texto(fixture)).toContain('8.500,50');
    // Con saldo pendiente se dice arriba y se ofrece cobrar.
    expect(texto(fixture)).toContain('Saldo pendiente');
    expect(enlaceA(fixture, 'Cobrar')?.getAttribute('href')).toBe(
      `/pacientes/${PERSONA}/cuenta-corriente`,
    );
  });

  // -------------------------------------------------------------------------------------
  // 3. Las dos bajas
  // -------------------------------------------------------------------------------------

  it('la baja de la persona manda motivo y expectedVersion', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);

    apretar(fixture, 'Dar de baja la ficha');
    escribirEn(fixture, '#baja-persona', 'Ficha creada por error.');
    apretar(fixture, 'Confirmar la baja de la ficha');

    const pedido = httpMock.expectOne(esBaja(BAJA_PERSONA));
    const cuerpo = pedido.request.body as Record<string, unknown>;
    expect(cuerpo['motivo']).toBe('Ficha creada por error.');
    // Sin la version, el backend no puede detectar la edicion concurrente y la baja pisaria un
    // cambio ajeno en silencio.
    expect(cuerpo['expectedVersion']).toBe(3);

    pedido.flush({ ...PACIENTE, estado: 'INACTIVO', version: 4 });
    responder(httpMock.expectOne(RESUMEN), {
      ...RESUMEN_COMPLETO,
      persona: { ...PACIENTE, estado: 'INACTIVO', esPaciente: false, version: 4 },
    });
    await estabilizar(fixture);

    // El texto de exito tiene que decir que no se borro nada: "dar de baja" en cualquier otro
    // sistema significa otra cosa. Va al aviso global y el panel se cierra (UX-12).
    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toContain('quedó dada de baja del padrón');
    expect(aviso?.descripcion).toContain('No se borro nada');
    expect((fixture.nativeElement as HTMLElement).querySelector('app-panel-lateral')).toBeNull();
  });

  it('con el motivo vacío no manda ninguna baja', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);

    apretar(fixture, 'Dar de baja la ficha');
    // Sin escribir el motivo. Una ficha que se cierra sin explicacion es lo que una auditoria
    // busca, asi que el envio tiene que quedarse aca.
    apretar(fixture, 'Confirmar la baja de la ficha');

    httpMock.expectNone(esBaja(BAJA_PERSONA));
  });

  it('la baja del perfil deja viva a la persona, y lo dice', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);

    apretar(fixture, 'Dar de baja el perfil de paciente');
    escribirEn(fixture, '#baja-perfil', 'Termino el tratamiento.');
    apretar(fixture, 'Confirmar la baja del perfil');

    const pedido = httpMock.expectOne(esBaja(BAJA_PERFIL));
    expect((pedido.request.body as Record<string, unknown>)['motivo']).toBe(
      'Termino el tratamiento.',
    );

    pedido.flush({ ...PACIENTE, esPaciente: false });
    responder(httpMock.expectOne(RESUMEN), {
      ...RESUMEN_COMPLETO,
      persona: { ...PACIENTE, esPaciente: false },
    });
    await estabilizar(fixture);

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toContain('ya no tiene perfil de paciente');
    expect(aviso?.descripcion).toContain('Su ficha sigue vigente');
  });

  it('una persona que no es paciente no ofrece dar de baja el perfil', async () => {
    const fixture = await montar({
      ...RESUMEN_COMPLETO,
      persona: { ...PACIENTE, esPaciente: false },
    });

    // Ofrecerlo seria ofrecer una accion sin efecto: la baja es idempotente y responderia 200 sin
    // cambiar nada, que en pantalla se lee como si hubiera pasado algo.
    expect(rotulosDeBoton(fixture)).not.toContain('Dar de baja el perfil de paciente');
  });

  it('una ficha ya dada de baja no ofrece ninguna baja y explica su estado', async () => {
    const fixture = await montar({
      ...RESUMEN_COMPLETO,
      persona: {
        ...PACIENTE,
        estado: 'INACTIVO',
        esPaciente: false,
        deactivationReason: 'Duplicada.',
      },
    });

    expect(rotulosDeBoton(fixture)).not.toContain('Dar de baja la ficha');
    expect(texto(fixture)).toContain('Duplicada.');
    // La ficha dada de baja SE SIGUE LEYENDO: es justamente donde se consulta su historico.
    expect(texto(fixture)).toContain('se sigue consultando');
  });

  // -------------------------------------------------------------------------------------
  // 3b. Turnos: el punto de entrada al flujo y los proximos
  // -------------------------------------------------------------------------------------

  it('"Nuevo turno" abre el flujo con el paciente', async () => {
    const fixture = await montar(RESUMEN_COMPLETO, [PERMISO_TURNO_MANAGE]);

    apretar(fixture, 'Nuevo turno');

    expect(TestBed.inject(FlujoDeTurnosStore).solicitud()).toEqual({
      tipo: 'nuevo',
      contexto: { origen: 'PACIENTE', personaId: PERSONA },
    });
  });

  it('sin turno:manage no ofrece "Nuevo turno"', async () => {
    const fixture = await montar(RESUMEN_COMPLETO, [PERMISO_PACIENTE_MANAGE]);

    expect(rotulosDeBoton(fixture)).not.toContain('Nuevo turno');
  });

  it('lista los próximos turnos en la zona de la sede y cada uno abre su detalle', async () => {
    const fixture = await montar(RESUMEN_COMPLETO, [PERMISO_TURNO_MANAGE]);
    const pedido = httpMock.expectOne(PROXIMOS);
    expect(pedido.request.params.get('soloFuturos')).toBe('true');
    expect(pedido.request.params.get('size')).toBe('5');
    pedido.flush({
      timezone: 'America/Argentina/Cordoba',
      turnos: [
        {
          profesionalNombre: 'Lopez, Maria',
          turno: { id: 501, inicio: '2030-03-04T12:00:00Z', ofertaNombre: 'Kinesiologia' },
        },
      ],
    });
    await estabilizar(fixture);

    const fila = (fixture.nativeElement as HTMLElement).querySelector(
      '[aria-labelledby="titulo-dato-turno"]',
    );
    expect(fila?.textContent).toContain('Kinesiologia');
    expect(fila?.textContent).toContain('Lopez, Maria');
    // 12:00 UTC son las 09:00 en Cordoba, sea cual sea la zona del navegador.
    expect(fila?.textContent).toContain('09:00');

    fila?.querySelector('button')?.click();
    expect(TestBed.inject(FlujoDeTurnosStore).solicitud()).toEqual({
      tipo: 'detalle',
      turnoId: 501,
    });
  });

  it('sin próximos lo dice; sin permiso de turnos no inventa un error', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);
    httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Sin turnos próximos');

    TestBed.inject(FlujoDeTurnosStore).notificarCambio();
    fixture.detectChanges();
    httpMock.expectOne(RESUMEN).flush(RESUMEN_COMPLETO);
    httpMock
      .expectOne(PROXIMOS)
      .flush(
        { type: 'https://akine.app/problems/forbidden', status: 403 },
        { status: 403, statusText: 'F' },
      );
    await estabilizar(fixture);

    // Sin permiso la tarjeta no aparece: ni "sin turnos" ni un error inventado.
    expect(texto(fixture)).not.toContain('Próximo turno');
    expect(texto(fixture)).not.toContain('No pudimos leer los turnos');
  });

  it('si falla la lectura de próximos no dice "sin turnos": lo dice y deja reintentar', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);
    httpMock
      .expectOne(PROXIMOS)
      .flush({ status: 500, detail: 'Falló' }, { status: 500, statusText: 'E' });
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('No pudimos leer los turnos.');
    expect(texto(fixture)).not.toContain('Sin turnos próximos');

    apretar(fixture, 'Reintentar');
    httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Sin turnos próximos');
  });

  it('lo que hace el flujo se ve en el lugar: relee resumen y próximos con la ficha a la vista', async () => {
    const fixture = await montar(RESUMEN_COMPLETO);
    httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
    await estabilizar(fixture);

    TestBed.inject(FlujoDeTurnosStore).notificarCambio();
    fixture.detectChanges();
    // La ficha sigue a la vista mientras llega la relectura: sin el "Cargando" de la entrada.
    expect(texto(fixture)).toContain('OSDE');
    httpMock.expectOne(RESUMEN).flush(RESUMEN_COMPLETO);
    httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('OSDE');
  });

  // -------------------------------------------------------------------------------------
  // 3c. Resumen según el rol (maqueta del 11/12/2026)
  // -------------------------------------------------------------------------------------

  describe('vista del profesional (hc:read)', () => {
    const PERMISOS_PRO = [PERMISO_HC_READ, PERMISO_TURNO_MANAGE, PERMISO_SESION_REGISTER];
    const TURNO_PROPIO = {
      profesionalNombre: 'Olmedo, Omar',
      turno: {
        id: 501,
        inicio: '2030-03-04T18:30:00Z',
        ofertaNombre: 'Sesión de kinesiología',
        profesionalId: 9,
        estado: 'CONFIRMADO',
      },
    };

    async function montarProfesional(turnos: readonly object[] = [TURNO_PROPIO]) {
      vi.spyOn(TestBed.inject(DiaDeLaSede), 'hoy').mockReturnValue('2030-03-04');
      const fixture = await montar(RESUMEN_COMPLETO, PERMISOS_PRO);
      httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos });
      await estabilizar(fixture);
      return fixture;
    }

    it('pinta la grilla: el resumen clínico por el cargador del token y sin tarjeta de turno', async () => {
      const fixture = await montarProfesional();
      const raiz = fixture.nativeElement as HTMLElement;

      expect(cargador).toHaveBeenCalledTimes(1);
      const grilla = raiz.querySelector('.ficha-resumen--profesional');
      expect(grilla?.querySelector('.clinico-falso')).not.toBeNull();
      // El turno es una línea dentro del caso (maqueta del 12/12/2026): no hay tarjeta.
      expect(raiz.querySelector('.ficha-resumen__turno')).toBeNull();
      // Recepción no está acá: ni contacto, ni documentos, ni saldo.
      expect(raiz.querySelector('[aria-labelledby="titulo-dato-contacto"]')).toBeNull();
      expect(raiz.querySelector('[aria-labelledby="titulo-dato-documentos"]')).toBeNull();
    });

    it('le pasa al resumen clínico la persona, el financiador, el aviso de la credencial y su URL', async () => {
      const fixture = await montarProfesional();
      const clinico = fixture.debugElement.query(By.directive(ResumenClinicoFalso))
        .componentInstance as ResumenClinicoFalso;

      expect(clinico.personaId()).toBe(PERSONA);
      expect(clinico.financiador()).toBe('OSDE');
      expect(clinico.urlDelResumen()).toBe(`/pacientes/${PERSONA}`);
      expect(clinico.avisosExtra()).toEqual([
        {
          texto: 'Credencial de la obra social vencida',
          requiereAccion: true,
          ruta: ['/pacientes', PERSONA, 'coberturas'],
        },
      ]);
      // La credencial vencida va a «Para hoy»: no se repite en «Para completar».
      const pendientes =
        (fixture.nativeElement as HTMLElement).querySelector('.ficha-pendientes')?.textContent ??
        '';
      expect(pendientes).not.toContain('Credencial');
    });

    const clinicoDe = (fixture: ComponentFixture<FichaDePersonaPage>) =>
      fixture.debugElement.query(By.directive(ResumenClinicoFalso))
        .componentInstance as ResumenClinicoFalso;

    it('el turno de hoy le llega al resumen clínico como «Turno de hoy», y «Ver el turno» lo abre', async () => {
      const fixture = await montarProfesional();
      const clinico = clinicoDe(fixture);

      expect(clinico.turno()).toEqual({
        tipo: 'turno',
        rotulo: 'Turno de hoy',
        cuando: 'Hoy · 18:30',
      });
      const flujo = vi.spyOn(TestBed.inject(FlujoDeTurnosStore), 'verTurno');
      clinico.alVerElTurno()();
      expect(flujo).toHaveBeenCalledWith(501, undefined);
      // Reprogramar y cancelar son de recepción.
      expect(rotulosDeBoton(fixture)).not.toContain('Reprogramar');
      expect(rotulosDeBoton(fixture)).not.toContain('Cancelar');
    });

    it('sin turno hoy le llega «Próximo turno» con el día; sin turnos, «sin-turno»', async () => {
      const conProximo = await montarProfesional([
        {
          profesionalNombre: 'Lopez, Maria',
          turno: { ...TURNO_PROPIO.turno, inicio: '2030-03-07T18:30:00Z', profesionalId: 4 },
        },
      ]);
      expect(clinicoDe(conProximo).turno()).toEqual({
        tipo: 'turno',
        rotulo: 'Próximo turno',
        cuando: 'Jue 07/03 · 18:30',
      });
    });

    it('sin turnos el resumen clínico recibe «sin-turno»', async () => {
      const fixture = await montarProfesional([]);
      expect(clinicoDe(fixture).turno()).toEqual({ tipo: 'sin-turno' });
    });

    it('con turno hoy con él, «Atender» abre la atención del turno y vuelve al Resumen', async () => {
      const fixture = await montarProfesional();

      const atender = enlaceA(fixture, 'Atender');
      expect(atender?.getAttribute('href')).toBe('/atencion/turnos/501');
      expect(estadoAlTocar(atender)).toEqual({
        origen: { texto: 'Volver al Resumen', url: `/pacientes/${PERSONA}` },
      });
      expect(enlaceA(fixture, 'Atender sin turno')).toBeNull();
    });

    it('con turno hoy pero de otro profesional, ofrece «Atender sin turno»', async () => {
      const fixture = await montarProfesional([
        { ...TURNO_PROPIO, turno: { ...TURNO_PROPIO.turno, profesionalId: 4 } },
      ]);

      expect(enlaceA(fixture, 'Atender sin turno')?.getAttribute('href')).toBe(
        '/atencion/sin-turno',
      );
      expect(enlaceA(fixture, 'Atender')).toBeNull();
    });

    it('sin turnos ofrece «Atender sin turno», y «Nuevo turno» queda a su lado como secundario', async () => {
      const fixture = await montarProfesional([]);

      expect(enlaceA(fixture, 'Atender sin turno')).not.toBeNull();
      const nuevo = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
      ).find((b) => b.textContent?.trim() === 'Nuevo turno');
      expect(nuevo?.classList).toContain('boton--secundario');
      // «Cobrar» es de recepción.
      expect(enlaceA(fixture, 'Cobrar')).toBeNull();
    });

    it('sin sesion:register no ofrece atender', async () => {
      vi.spyOn(TestBed.inject(DiaDeLaSede), 'hoy').mockReturnValue('2030-03-04');
      const fixture = await montar(RESUMEN_COMPLETO, [PERMISO_HC_READ, PERMISO_TURNO_MANAGE]);
      httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
      await estabilizar(fixture);

      expect(enlaceA(fixture, 'Atender')).toBeNull();
      expect(enlaceA(fixture, 'Atender sin turno')).toBeNull();
    });

    it('los botones de la cabecera esperan a saber si hay turno hoy: no cambian de lugar', async () => {
      const fixture = await montar(RESUMEN_COMPLETO, PERMISOS_PRO);

      expect(rotulosDeBoton(fixture)).not.toContain('Nuevo turno');
      expect(enlaceA(fixture, 'Atender sin turno')).toBeNull();

      httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
      await estabilizar(fixture);
      expect(rotulosDeBoton(fixture)).toContain('Nuevo turno');
    });

    it('mientras baja el resumen clínico dice que está cargando; si falla, deja reintentar', async () => {
      cargador.mockRejectedValueOnce(new Error('chunk'));
      const fixture = await montarProfesional();

      expect(texto(fixture)).toContain('No pudimos cargar el resumen clínico');
      expect(fixture.nativeElement.querySelector('.clinico-falso')).toBeNull();

      apretar(fixture, 'Reintentar');
      await estabilizar(fixture);
      expect(fixture.nativeElement.querySelector('.clinico-falso')).not.toBeNull();
    });

    it('«Para completar» sigue con los pendientes de datos', async () => {
      vi.spyOn(TestBed.inject(DiaDeLaSede), 'hoy').mockReturnValue('2030-03-04');
      const fixture = await montar(
        { ...RESUMEN_COMPLETO, persona: { ...PACIENTE, telefono: undefined } },
        PERMISOS_PRO,
      );
      httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
      await estabilizar(fixture);

      expect(texto(fixture)).toContain('Falta el teléfono');
      expect(enlaceA(fixture, 'Completar')?.getAttribute('href')).toBe(
        `/pacientes?editar=${PERSONA}`,
      );
    });

    it('una persona que no es paciente ve la vista de recepción y no baja lo clínico', async () => {
      const fixture = await montar(
        { ...RESUMEN_COMPLETO, persona: { ...PACIENTE, esPaciente: false } },
        PERMISOS_PRO,
      );
      httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
      await estabilizar(fixture);

      expect(cargador).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('.ficha-resumen--profesional')).toBeNull();
      expect(texto(fixture)).toContain('Contacto');
    });
  });

  describe('vista de recepción (sin hc:read)', () => {
    const PERMISOS_REC = [PERMISO_TURNO_MANAGE, PERMISO_COBRO_REGISTER, PERMISO_PACIENTE_MANAGE];

    it('no baja el resumen clínico ni muestra nada clínico', async () => {
      const fixture = await montar(RESUMEN_COMPLETO, PERMISOS_REC);

      expect(cargador).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('.ficha-resumen--profesional')).toBeNull();
      expect(fixture.nativeElement.querySelector('.clinico-falso')).toBeNull();
    });

    it('reúne turno, cobertura, contacto, documentos y saldo, y deja el portal al final', async () => {
      const fixture = await montar(
        {
          ...RESUMEN_COMPLETO,
          persona: { ...PACIENTE, email: 'ana@ejemplo.com' },
          seccionesOmitidas: [],
          secciones: [
            ...RESUMEN_COMPLETO.secciones,
            {
              seccion: 'economia',
              indicadores: [{ clave: 'deuda-total', etiqueta: 'Deuda', importe: 0, moneda: 'ARS' }],
              hitos: [],
            },
          ],
        },
        PERMISOS_REC,
      );
      httpMock.expectOne(PROXIMOS).flush({
        timezone: 'UTC',
        turnos: [
          {
            profesionalNombre: 'Lopez, Maria',
            turno: {
              id: 501,
              inicio: '2030-03-04T12:00:00Z',
              ofertaNombre: 'Kinesiologia',
              profesionalId: 4,
            },
          },
        ],
      });
      await estabilizar(fixture);
      const titulos = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll('.ficha-resumen h2'),
      ).map((h) => h.textContent?.trim());

      expect(titulos).toEqual([
        'Próximo turno',
        'Cobertura',
        'Contacto',
        'Documentos',
        'Saldo',
        'Portal del paciente',
      ]);
      const contacto = (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-labelledby="titulo-dato-contacto"]',
      );
      expect(contacto?.textContent).toContain('351-5550000');
      expect(contacto?.textContent).toContain('ana@ejemplo.com');
      httpMock.match((p) => p.url.includes('/portal'));
    });

    it('el turno ofrece reprogramar y cancelar con el flujo existente', async () => {
      const fixture = await montar(RESUMEN_COMPLETO, PERMISOS_REC);
      httpMock.expectOne(PROXIMOS).flush({
        timezone: 'UTC',
        turnos: [
          {
            profesionalNombre: 'Lopez, Maria',
            turno: { id: 501, inicio: '2030-03-04T12:00:00Z', profesionalId: 4 },
          },
        ],
      });
      await estabilizar(fixture);
      const flujo = TestBed.inject(FlujoDeTurnosStore);

      apretar(fixture, 'Reprogramar');
      expect(flujo.solicitud()).toEqual({ tipo: 'detalle', turnoId: 501, vista: 'reprogramar' });
      apretar(fixture, 'Cancelar');
      expect(flujo.solicitud()).toEqual({ tipo: 'detalle', turnoId: 501, vista: 'cancelar' });
    });

    it('«Cobrar» está en la cabecera, junto a «Nuevo turno», y lleva al cobro con origen', async () => {
      const fixture = await montar(RESUMEN_COMPLETO, PERMISOS_REC);

      const cobrar = enlaceA(fixture, 'Cobrar');
      expect(cobrar?.getAttribute('href')).toBe(`/pacientes/${PERSONA}/cuenta-corriente/cobrar`);
      expect(estadoAlTocar(cobrar)).toEqual({
        origen: { texto: 'Volver al Resumen', url: `/pacientes/${PERSONA}` },
      });
      expect(rotulosDeBoton(fixture)).toContain('Nuevo turno');
      expect(enlaceA(fixture, 'Atender sin turno')).toBeNull();
    });

    it('sin cobro:register no ofrece «Cobrar»', async () => {
      const fixture = await montar(RESUMEN_COMPLETO, [PERMISO_TURNO_MANAGE]);

      expect(enlaceA(fixture, 'Cobrar')).toBeNull();
    });

    it('todo enlace hacia otra pantalla vuelve al Resumen', async () => {
      const fixture = await montar(RESUMEN_COMPLETO, PERMISOS_REC);
      const esperado = { origen: { texto: 'Volver al Resumen', url: `/pacientes/${PERSONA}` } };
      const enlaces = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a[href^="/"]'),
      ).filter((a) => a.closest('app-cabecera-de-ficha-vista, .cabecera-ficha') === null);

      // La banda lleva pestañas y menú, que NO pasan origen; el resto de la ficha sí.
      expect(enlaces.map((a) => a.textContent?.trim())).toEqual(
        expect.arrayContaining(['Coberturas', 'Datos', 'Ver documentos', 'Completar']),
      );
      for (const enlace of enlaces) {
        expect(estadoAlTocar(enlace), enlace.textContent ?? '').toEqual(esperado);
      }
    });

    it('la cobertura suma copago y credencial con lo que trae el padrón, y ofrece cargar la credencial vencida', async () => {
      const fixture = await montar(RESUMEN_COMPLETO, PERMISOS_REC);
      httpMock
        .match((p) => p.url.endsWith('/coberturas'))
        .forEach((pedido) =>
          pedido.flush([
            {
              id: 11,
              principal: true,
              numeroAfiliado: '41157656753',
              copago: 3500,
              moneda: 'ARS',
              credencialVencida: true,
              credencialVigenciaHasta: '2026-11-30',
            },
          ]),
        );
      await estabilizar(fixture);
      const tarjeta = (fixture.nativeElement as HTMLElement).querySelector(
        '[aria-labelledby="titulo-dato-cobertura"]',
      );

      expect(tarjeta?.textContent).toContain('41157656753');
      expect(tarjeta?.textContent).toContain('3.500');
      expect(tarjeta?.textContent).toContain('Vencida el');
      expect(tarjeta?.textContent).toContain('Cargar credencial');
    });
  });

  // -------------------------------------------------------------------------------------
  // 4. Errores
  // -------------------------------------------------------------------------------------

  it('un 404 no habla de permisos: la persona no existe o es de otra organización', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [] });

    const fixture = crearConCabeceraDeFichaFija(FichaDePersonaPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();

    httpMock
      .expectOne(RESUMEN)
      .flush(
        { type: 'https://akine.app/problems/not-found', status: 404, detail: 'No existe.' },
        { status: 404, statusText: 'Not Found' },
      );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('no es de esta organización');
    expect(rotulosDeBoton(fixture)).toContain('Reintentar');
  });

  it('un personaId que no es un número no dispara ninguna peticion', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [] });

    const fixture = crearConCabeceraDeFichaFija(FichaDePersonaPage);
    fixture.componentRef.setInput('personaId', 'no-soy-un-id');
    fixture.detectChanges();
    await estabilizar(fixture);

    // Mandarla produciria un 400 sobre un parametro, y el operador leeria un error que no habla de
    // nada que el haya hecho.
    httpMock.expectNone((p: HttpRequest<unknown>) => p.url.includes('/personas/'));
    expect(texto(fixture)).toContain('no identifica a ninguna persona');
  });

  // -------------------------------------------------------------------------------------
  // Accesibilidad
  // -------------------------------------------------------------------------------------

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar(RESUMEN_COMPLETO);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  // -------------------------------------------------------------------------------------
  // Apoyo
  // -------------------------------------------------------------------------------------

  async function montar(
    resumen: object,
    efectivos: readonly string[] = [PERMISO_PACIENTE_MANAGE],
  ): Promise<ComponentFixture<FichaDePersonaPage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });

    permisos.cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: efectivos });

    const fixture = crearConCabeceraDeFichaFija(FichaDePersonaPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    fixture.detectChanges();

    responder(httpMock.expectOne(RESUMEN), resumen);
    await estabilizar(fixture);
    return fixture;
  }

  function responder(pedido: TestRequest, cuerpo: object): void {
    pedido.flush(cuerpo);
  }

  function enlaceA(fixture: ComponentFixture<FichaDePersonaPage>, rotulo: string) {
    const enlaces = (fixture.nativeElement as HTMLElement).querySelectorAll('a');
    return Array.from(enlaces).find((a) => a.textContent?.trim() === rotulo) ?? null;
  }

  async function estabilizar(fixture: ComponentFixture<FichaDePersonaPage>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function esBaja(url: string) {
    return (p: HttpRequest<unknown>) => p.method === 'DELETE' && p.url === url;
  }

  function escribirEn(
    fixture: ComponentFixture<FichaDePersonaPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function apretar(fixture: ComponentFixture<FichaDePersonaPage>, rotulo: string): void {
    const boton = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === rotulo);
    if (boton === undefined) {
      throw new Error(`No hay ningún botón rotulado "${rotulo}".`);
    }
    boton.click();
    fixture.detectChanges();
  }

  function rotulosDeBoton(fixture: ComponentFixture<FichaDePersonaPage>): string[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).map((boton) => (boton.textContent ?? '').trim());
  }

  /**
   * El `state` con el que navega el enlace al tocarlo: ahí viaja el origen del «Volver a …». Se
   * toca el enlace de verdad, así que sirve también para los de la banda fija, que viven aparte.
   */
  function estadoAlTocar(enlace: Element | null): unknown {
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    navegar.mockClear();
    (enlace as HTMLAnchorElement).click();
    return (navegar.mock.calls[0]?.[1] as { state?: unknown } | undefined)?.state;
  }

  function texto(fixture: ComponentFixture<FichaDePersonaPage>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  describe('en vivo', () => {
    const COBROS = (p: HttpRequest<unknown>): boolean => p.url === '/api/v1/consultorios/3/cobros';
    const TURNO = '/api/v1/consultorios/3/turnos/900';
    const PERMISOS = [PERMISO_PACIENTE_MANAGE, PERMISO_COBRO_REGISTER, PERMISO_TURNO_MANAGE];
    const conDeuda = (importe: number) => ({
      ...RESUMEN_COMPLETO,
      seccionesOmitidas: [],
      secciones: [
        {
          seccion: 'economia',
          indicadores: [{ clave: 'deuda-total', importe, moneda: 'ARS' }],
          hitos: [],
        },
      ],
    });
    const proximo = (id: number, inicio: string) => ({
      turno: { id, inicio, estado: 'CONFIRMADO', ofertaNombre: 'Kinesiología' },
    });
    const raiz = (fixture: ComponentFixture<FichaDePersonaPage>) =>
      fixture.nativeElement as HTMLElement;
    const aviso = (fixture: ComponentFixture<FichaDePersonaPage>) =>
      raiz(fixture).querySelector('app-aviso-en-vivo')?.textContent?.trim() ?? '';

    async function abrir(): Promise<ComponentFixture<FichaDePersonaPage>> {
      const fixture = await montar(conDeuda(5000), PERMISOS);
      httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
      await estabilizar(fixture);
      return fixture;
    }

    async function emitir(
      fixture: ComponentFixture<FichaDePersonaPage>,
      cambio: Parameters<CambiosEnVivoFalso['emitir']>[0],
    ): Promise<void> {
      enVivo.emitir({ personaIds: [PERSONA], ...cambio });
      await pasarLaEsperaDeEventos();
      fixture.detectChanges();
    }

    it('un cobro ajeno relee el saldo, lo marca y avisa', async () => {
      const fixture = await abrir();
      await emitir(fixture, { tema: 'cobros', ids: [91] });

      httpMock.expectOne(RESUMEN).flush(conDeuda(2000));
      httpMock.expectOne(COBROS).flush([
        {
          id: 91,
          total: 3000,
          moneda: 'ARS',
          estado: 'VIGENTE',
          cobradoEn: new Date().toISOString(),
          medios: [{ medio: 'TRANSFERENCIA', importe: 3000 }],
        },
      ]);
      await estabilizar(fixture);

      expect(raiz(fixture).querySelector('.ficha-dato__valor.recien')?.textContent).toContain(
        '2.000,00',
      );
      expect(aviso(fixture)).toContain('Cobro nuevo: $');
      expect(aviso(fixture)).toContain('Transferencia');
    });

    it('un turno nuevo entra en la tarjeta con «Nuevo» y avisa con día y hora', async () => {
      const fixture = await abrir();
      await emitir(fixture, { tema: 'turnos', ids: [900] });

      httpMock.expectOne(RESUMEN).flush(conDeuda(5000));
      httpMock
        .expectOne(PROXIMOS)
        .flush({ timezone: 'UTC', turnos: [proximo(900, '2030-03-07T15:30:00Z')] });
      httpMock.expectOne(TURNO).flush({
        id: 900,
        inicio: '2030-03-07T15:30:00Z',
        ofertaNombre: 'Kinesiología',
      });
      await estabilizar(fixture);

      const tarjeta = raiz(fixture).querySelector('.ficha-resumen__turno');
      expect(tarjeta?.classList).toContain('recien');
      expect(tarjeta?.querySelector('.marca-nuevo')?.textContent).toBe('Nuevo');
      expect(aviso(fixture)).toContain('Turno nuevo: Jueves 07/03 a las 15:30');
    });

    it('un turno que cambia se marca sin aviso, y lo de otra persona no hace nada', async () => {
      const fixture = await abrir();
      await emitir(fixture, { tema: 'turnos', ids: [900], personaIds: [PERSONA + 1] });
      await emitir(fixture, { tema: 'cobros', ids: [91], personaIds: [] });
      httpMock.expectNone(RESUMEN);

      await emitir(fixture, { tema: 'turnos', tipo: 'cambio', ids: [900] });
      httpMock.expectOne(RESUMEN).flush(conDeuda(5000));
      httpMock
        .expectOne(PROXIMOS)
        .flush({ timezone: 'UTC', turnos: [proximo(900, '2030-03-07T16:00:00Z')] });
      await estabilizar(fixture);

      expect(raiz(fixture).querySelector('.ficha-resumen__turno')?.classList).toContain('recien');
      expect(raiz(fixture).querySelector('.marca-nuevo')).toBeNull();
      expect(aviso(fixture)).toBe('');
    });

    it('al reconectar relee el resumen y los turnos', async () => {
      const fixture = await abrir();

      enVivo.reconectado.next();

      httpMock.expectOne(RESUMEN).flush(conDeuda(5000));
      httpMock.expectOne(PROXIMOS).flush({ timezone: 'UTC', turnos: [] });
      await estabilizar(fixture);
      expect(texto(fixture)).toContain('Sin turnos próximos');
    });
  });
});
