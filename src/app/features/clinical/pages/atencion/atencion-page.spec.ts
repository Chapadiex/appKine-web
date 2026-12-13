import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';

import { AtencionPage } from './atencion-page';
import { MedicionesDeSesion } from '../../components/mediciones-de-sesion/mediciones-de-sesion';
import { TratamientosDeSesion } from '../../components/tratamientos-de-sesion/tratamientos-de-sesion';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { PERMISO_TURNO_MANAGE } from '../../../../core/models/permisos';
import { FlujoDeTurnosStore } from '../../../../core/services/flujo-de-turnos.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { MigasStore } from '../../../../core/services/migas.store';

const CONSULTORIO = 3;
const TURNO = 77;
const SESION = 501;

const INICIAR = `/api/v1/consultorios/${CONSULTORIO}/sesiones/turnos/${TURNO}`;
const VER = `/api/v1/consultorios/${CONSULTORIO}/sesiones/${SESION}`;
const BORRADOR = `${VER}/borrador`;
const EVALUACION = `${VER}/evaluacion`;
const CIERRE = `${VER}/cierre`;
const TURNO_URL = `/api/v1/consultorios/${CONSULTORIO}/turnos/${TURNO}`;
const PERSONA = 9;
const DATOS_ADMIN = `/api/v1/historias-clinicas/por-persona/${PERSONA}/datos-administrativos`;

const ABIERTA = {
  id: SESION,
  turnoId: TURNO,
  consultorioId: CONSULTORIO,
  historiaClinicaId: 88,
  estado: 'BORRADOR',
  iniciadaEn: '2026-09-15T12:02:44Z',
  version: 3,
  previa: { dolorEva: 7, evolucion: 'IGUAL', iniciadaEn: '2026-09-08T12:00:00Z' },
};

const PRIMERA_SESION = { ...ABIERTA, previa: undefined };

/**
 * La misma sesion, ya cerrada.
 *
 * <p><b>`numeroSesion` es lo que la marca como cerrada</b>, no una bandera aparte: el contrato lo
 * declara ausente mientras la sesion siga abierta. Por eso el fixture lo trae y por eso la
 * pantalla lo usa para decidir el modo lectura.
 */
const CERRADA = {
  ...ABIERTA,
  version: 4,
  numeroSesion: 8,
  cerradaEn: '2026-09-15T12:48:00Z',
  cierre: { asistencia: 'AUSENTE' },
};

/**
 * Spec de la atencion clinica (M14, AKINE-06.01 y 06.02).
 *
 * <p>Cubre solo lo que decide comportamiento:
 *
 * <ol>
 *   <li><b>El conflicto de version no pierde lo tipeado.</b> Es el corazon del encargo: dos
 *       pestañas del mismo profesional son el caso normal, y la falla seria silenciosa —texto
 *       clinico perdido sin ningun sintoma—.</li>
 *   <li><b>Los cuatro errores se mapean por `problemType`.</b> Con un rechazo generico,
 *       `sesion-ajena` se leeria como falta de permiso, que es falso.</li>
 *   <li><b>La previa se muestra al lado del dolor</b>, y su ausencia se dice.</li>
 *   <li><b>Ningun campo clinico es obligatorio</b>: se guarda con todo vacio.</li>
 * </ol>
 */
describe('AtencionPage', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AtencionPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
  });

  afterEach(() => {
    // Los bloques de examen y tratamientos se vuelven a montar al pasar a lectura: sus lecturas
    // no son lo que estos tests miran.
    responderBloques();
    httpMock.verify();
  });

  // -------------------------------------------------------------------------------------
  // 1. El conflicto de version
  // -------------------------------------------------------------------------------------

  it('ante un 409 de versión NO pierde lo tipeado, y avisa que hubo conflicto', async () => {
    const fixture = await montar();

    escribirNotas(fixture, 'Paciente refiere dolor al flexionar.');
    guardarAhora(fixture);

    const guardado = httpMock.expectOne(esBorrador());
    expect((guardado.request.body as { version: number }).version).toBe(3);
    conflicto(guardado);
    await estabilizar(fixture);

    // Lo tipeado sigue en el textarea. Es lo unico que no puede fallar: el resto de la pantalla
    // se puede rehacer, un parrafo clinico que el profesional ya escribio no.
    expect(notas(fixture).value).toBe('Paciente refiere dolor al flexionar.');
    expect(texto(fixture)).toContain('Otra pestaña guardó antes que vos');
    expect(texto(fixture)).toContain('no perdimos lo que escribiste');
  });

  it('con el conflicto abierto el autosave se frena, y lo que se sigue tipeando no se manda', async () => {
    // El montaje va con relojes reales: `whenStable()` los necesita, y con relojes falsos la
    // apertura de la atencion nunca termina de estabilizarse.
    const fixture = await montar();

    escribirNotas(fixture, 'Primera linea.');
    guardarAhora(fixture);
    conflicto(httpMock.expectOne(esBorrador()));
    fixture.detectChanges();

    vi.useFakeTimers();
    try {
      // Sigue escribiendo mientras mira el cartel. Sin la pausa, cada pulsacion produciria otro
      // 409 y el cartel parpadearia sin que nada avance.
      escribirNotas(fixture, 'Primera linea. Segunda linea.');
      vi.advanceTimersByTime(10_000);

      httpMock.expectNone(esBorrador());
      expect(notas(fixture).value).toBe('Primera linea. Segunda linea.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('sin conflicto el autosave dispara solo, con la versión leida', async () => {
    const fixture = await montar();

    vi.useFakeTimers();
    try {
      escribirNotas(fixture, 'Escribiendo y me voy a servir un cafe.');

      // Antes de que termine la espera todavia no salio nada: el autosave no manda por cada tecla.
      vi.advanceTimersByTime(500);
      httpMock.expectNone(esBorrador());

      vi.advanceTimersByTime(2_000);
      const guardado = httpMock.expectOne(esBorrador());
      expect((guardado.request.body as { version: number }).version).toBe(3);
      guardado.flush({ ...ABIERTA, version: 4 });
      fixture.detectChanges();
    } finally {
      vi.useRealTimers();
    }
  });

  it('el cobro pendiente que avisa el inicio se muestra, no bloquea y no se va con un guardado', async () => {
    const fixture = await montar({
      ...ABIERTA,
      avisos: [
        {
          codigo: 'FALTA_COBRAR_PREPAGO',
          concepto: 'COSEGURO',
          importe: 3500,
          moneda: 'ARS',
          mensaje: 'Falta cobrar el coseguro (3500.00 ARS)',
        },
      ],
    });

    expect(texto(fixture)).toContain('Aviso al iniciar la atención');
    expect(texto(fixture)).toMatch(
      /Falta cobrar el coseguro de \$\s3\.500\. Avisale a recepción\./,
    );
    expect(notas(fixture).disabled).toBe(false);

    // Los guardados responden con `avisos` vacio: el aviso no se borra ni se repite.
    escribirNotas(fixture, 'Paciente refiere dolor.');
    guardarAhora(fixture);
    httpMock.expectOne(esBorrador()).flush({ ...ABIERTA, version: 4, avisos: [] });
    await estabilizar(fixture);
    expect(texto(fixture).match(/Falta cobrar el coseguro/g)).toHaveLength(1);

    apretar(fixture, 'Entendido');
    await estabilizar(fixture);
    expect(texto(fixture)).not.toContain('Falta cobrar el coseguro');
  });

  it('sin avisos al iniciar no muestra el cartel', async () => {
    const fixture = await montar();
    expect(texto(fixture)).not.toContain('Aviso al iniciar la atención');
  });

  it('al releer muestra lo del servidor AL LADO, conserva lo tipeado y guarda con la versión nueva', async () => {
    const fixture = await montar();

    escribirNotas(fixture, 'Lo mio.');
    guardarAhora(fixture);
    conflicto(httpMock.expectOne(esBorrador()));
    await estabilizar(fixture);

    apretar(fixture, 'Releer y comparar');
    httpMock
      .expectOne(esVer())
      .flush({ ...ABIERTA, version: 9, borrador: 'Lo de la otra pestaña.' });
    await estabilizar(fixture);

    // Las dos versiones conviven: la pantalla no elige por el profesional.
    expect(notas(fixture).value).toBe('Lo mio.');
    expect(texto(fixture)).toContain('Lo de la otra pestaña.');

    // Y el proximo guardado sale con la version fresca, que es lo que lo destraba.
    guardarAhora(fixture);
    const reintento = httpMock.expectOne(esBorrador());
    expect((reintento.request.body as { version: number }).version).toBe(9);
    expect((reintento.request.body as { contenido: string }).contenido).toBe(
      JSON.stringify({ notas: 'Lo mio.' }),
    );
    reintento.flush({ ...ABIERTA, version: 10, borrador: 'Lo mio.' });
    await estabilizar(fixture);
  });

  it('un guardado exitoso NO pisa lo que se tipeo mientras el request viajaba', async () => {
    const fixture = await montar();

    escribirNotas(fixture, 'Primera.');
    guardarAhora(fixture);
    const enVuelo = httpMock.expectOne(esBorrador());

    // El profesional no deja de escribir porque haya un request en el aire.
    escribirNotas(fixture, 'Primera. Segunda.');
    enVuelo.flush({ ...ABIERTA, version: 4, borrador: 'Primera.' });
    await estabilizar(fixture);

    expect(notas(fixture).value).toBe('Primera. Segunda.');
  });

  // -------------------------------------------------------------------------------------
  // 2. Los cuatro errores
  // -------------------------------------------------------------------------------------

  it('sesion-ajena habla de propiedad y NO de permiso', async () => {
    const fixture = await montar();

    guardarAhora(fixture);
    httpMock
      .expectOne(esBorrador())
      .flush(
        { type: 'https://akine.app/problems/sesion-ajena', status: 409, detail: 'Es de otro.' },
        { status: 409, statusText: 'Conflict' },
      );
    await estabilizar(fixture);

    const visible = texto(fixture);
    expect(visible).toContain('otro profesional');
    expect(visible).toContain('No es un problema de permisos');
    // Quien lee esto SI tiene `sesion:register`. Mandarlo a pedir un permiso que ya tiene es la
    // forma mas rapida de que nunca entienda lo que pasa.
    expect(visible).not.toContain('No tenés permiso');
  });

  it('turno-no-atendible muestra el motivo que dio el servidor', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    const fixture = TestBed.createComponent(AtencionPage);
    fixture.componentRef.setInput('turnoId', String(TURNO));
    fixture.detectChanges();

    responderCasos([]);
    httpMock.expectOne(esIniciar()).flush(
      {
        type: 'https://akine.app/problems/turno-no-atendible',
        status: 409,
        detail: 'Este turno no habilita una atención.',
        motivo: 'El turno esta cancelado',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('El turno esta cancelado');
  });

  it('validation-error explica la escala y la lateralidad sin zona', async () => {
    const fixture = await montar();

    guardarLaEvaluacion(fixture);
    httpMock.expectOne(esEvaluacion()).flush(
      {
        type: 'https://akine.app/problems/validation-error',
        status: 400,
        detail: 'dolorLateralidad exige dolorZona.',
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('dolorLateralidad exige dolorZona.');
  });

  // -------------------------------------------------------------------------------------
  // 3. La previa
  // -------------------------------------------------------------------------------------

  it('muestra la evaluación previa en la fila del título de la evaluación', async () => {
    const fixture = await montar();

    const previa =
      (fixture.nativeElement as HTMLElement).querySelector('.atencion__fila-titulo .previa')
        ?.textContent ?? '';
    expect(previa).toContain('La vez pasada');
    expect(previa).toContain('dolor 7/10');
    expect(previa).toContain('evolucion IGUAL');
  });

  it('sin previa dice que es la primera sesión, en vez de dejar el hueco vacío', async () => {
    const fixture = await montar(PRIMERA_SESION);

    // Va como marca en la cabecera: no ocupa lugar en el formulario, y el dolor no muestra previa.
    const marca = (fixture.nativeElement as HTMLElement).querySelector('.marca-estado--info');
    expect(marca?.textContent?.trim()).toBe('Primera sesión');
    expect(marca?.getAttribute('title')).toContain('No hay una sesión anterior');
    expect(grupoDeDolor(fixture)).not.toContain('La vez pasada');
  });

  // -------------------------------------------------------------------------------------
  // 4. Ningun campo clinico es obligatorio
  // -------------------------------------------------------------------------------------

  it('guarda la evaluación con todos los campos clínicos vacios', async () => {
    const fixture = await montar();

    guardarLaEvaluacion(fixture);
    const pedido = httpMock.expectOne(esEvaluacion());
    const cuerpo = pedido.request.body as Record<string, unknown>;

    // Solo la version y el modo. Un `''` en cada campo guardaria una cadena vacia como si fuera
    // un dato cargado, y "no lo cargué" tiene que seguir siendo distinguible.
    expect(cuerpo['version']).toBe(3);
    expect(cuerpo['modo']).toBe('RAPIDA');
    expect(cuerpo['dolorEva']).toBeUndefined();
    expect(cuerpo['dolorZona']).toBeUndefined();
    expect(cuerpo['evolucion']).toBeUndefined();

    pedido.flush({ ...ABIERTA, version: 4 });
    await estabilizar(fixture);
  });

  it('los campos de la evaluación toman la grilla de 12 con anchos por dato (UX-14)', async () => {
    const fixture = await montar();
    const raiz = fixture.nativeElement as HTMLElement;
    // Zona, lado y evolución son chips (modo táctil); los textos van en la grilla de 12.
    const objetivo = raiz.querySelector('#atencion-objetivo')?.closest('app-texto-opcional');
    expect(objetivo?.classList).toContain('campo--12');
    expect(objetivo?.parentElement?.classList).toContain('grilla-12');
    // Las notas siguen a todo el ancho: un textarea ocupa la fila entera de la grilla.
    expect(raiz.querySelector('#atencion-notas')?.closest('.campo')?.className).not.toMatch(
      /campo--\d/,
    );
  });

  it('NO_APLICA viaja como valor cargado, que no es lo mismo que dejarlo vacío', async () => {
    const fixture = await montar();

    const noAplica = Array.from(
      fixture.nativeElement.querySelectorAll(
        '#atencion-lateralidad button',
      ) as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.textContent ?? '').trim() === 'No aplica') as HTMLButtonElement;
    noAplica.click();
    // "Otra…" zona del grupo de chips: se toma al confirmar el campo.
    escribirEn(fixture, '#atencion-zona', 'Lumbar');
    fixture.nativeElement.querySelector('#atencion-zona').dispatchEvent(new Event('change'));
    fixture.detectChanges();

    guardarLaEvaluacion(fixture);
    const pedido = httpMock.expectOne(esEvaluacion());
    expect((pedido.request.body as Record<string, unknown>)['dolorLateralidad']).toBe('NO_APLICA');

    pedido.flush({ ...ABIERTA, version: 4 });
    await estabilizar(fixture);
  });

  it('cambiar a COMPLETA suma campos y NO borra lo que ya se habia cargado', async () => {
    const fixture = await montar();

    escribirEn(fixture, '#atencion-objetivo', 'Reducir dolor en flexion');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#atencion-motivo')).toBeNull();

    apretarRadio(fixture, 'COMPLETA');

    // El modo decide cuanto se muestra, no que hace falta ni que se conserva.
    expect(fixture.nativeElement.querySelector('#atencion-motivo')).not.toBeNull();
    expect(
      (fixture.nativeElement.querySelector('#atencion-objetivo') as HTMLInputElement).value,
    ).toBe('Reducir dolor en flexion');

    guardarLaEvaluacion(fixture);
    const pedido = httpMock.expectOne(esEvaluacion());
    expect((pedido.request.body as Record<string, unknown>)['modo']).toBe('COMPLETA');
    pedido.flush({ ...ABIERTA, version: 4 });
    await estabilizar(fixture);
  });

  it('volver a apretar el dolor elegido lo deja sin cargar: cargarlo no es irreversible', async () => {
    const fixture = await montar();

    apretar(fixture, '6');
    apretar(fixture, '6');

    guardarLaEvaluacion(fixture);
    const pedido = httpMock.expectOne(esEvaluacion());
    expect((pedido.request.body as Record<string, unknown>)['dolorEva']).toBeUndefined();
    pedido.flush({ ...ABIERTA, version: 4 });
    await estabilizar(fixture);
  });

  // -------------------------------------------------------------------------------------
  // Cierre de la atencion (AKINE-06.05)
  // -------------------------------------------------------------------------------------

  it('con AUSENTE cierra sin pedir nota: no se inventa el resultado de algo que no ocurrio', async () => {
    const fixture = await montar();

    apretarRadio(fixture, 'AUSENTE');
    apretar(fixture, 'Cerrar la atención');

    // Sale igual, con el campo de nota ni siquiera renderizado. Si la pantalla lo exigiera, el
    // profesional tendria que escribir algo sobre una sesion que no existio para poder cerrar.
    const pedido = httpMock.expectOne(esCierre());
    const cuerpo = pedido.request.body as Record<string, unknown>;
    expect(cuerpo['asistencia']).toBe('AUSENTE');
    expect(cuerpo['notaDeCierre']).toBeUndefined();
    expect(cuerpo['version']).toBe(3);

    pedido.flush(CERRADA);
    await estabilizar(fixture);
  });

  it('con el paciente presente y sin nota no manda nada, y dice por que', async () => {
    const fixture = await montar();

    apretarRadio(fixture, 'PRESENTE');
    apretar(fixture, 'Cerrar la atención');

    // La nota es el UNICO campo condicionalmente obligatorio: sin ella no queda registrado que se
    // hizo. Y el rechazo tiene que ser visible: un boton que no hace nada es el defecto que ya
    // dejo inejecutable una accion del padron.
    httpMock.expectNone(esCierre());
    // Validacion en el campo (UX-12): debajo de la nota, que queda marcada como invalida.
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('#cierre-nota-error')?.textContent).toContain('escribí en Notas');
  });

  it('cerrar no exige tolerancia, indicaciones ni próxima conducta', async () => {
    const fixture = await montar();

    apretarRadio(fixture, 'PRESENTE');
    escribirNotas(fixture, 'Terapia manual lumbar, 30 minutos.');
    fixture.detectChanges();
    // Con el paciente presente, «Cerrar la atención» abre el panel de lo opcional y ahí se confirma.
    apretar(fixture, 'Cerrar la atención');
    await responderResumenDeCierre(fixture);
    // Los dos bloques del panel: lo que se hizo no se cobra; se cobra la práctica del turno.
    expect(texto(fixture)).toContain('Se hizo');
    expect(texto(fixture)).toContain('Sesión de kinesiología');
    expect(texto(fixture)).toMatch(/Coseguro\s*\$\s*3\.000/);
    httpMock.expectNone(esCierre());
    apretar(fixture, 'Confirmar el cierre');

    const pedido = httpMock.expectOne(esCierre());
    const cuerpo = pedido.request.body as Record<string, unknown>;
    expect(cuerpo['notaDeCierre']).toBe('Terapia manual lumbar, 30 minutos.');
    expect(cuerpo['tolerancia']).toBeUndefined();
    expect(cuerpo['indicaciones']).toBeUndefined();
    expect(cuerpo['proximaConducta']).toBeUndefined();

    pedido.flush(CERRADA);
    await estabilizar(fixture);
  });

  it('después de cerrar la pantalla queda en LECTURA y muestra el número de sesión', async () => {
    const fixture = await montar();

    apretarRadio(fixture, 'AUSENTE');
    apretar(fixture, 'Cerrar la atención');
    httpMock.expectOne(esCierre()).flush(CERRADA);
    await estabilizar(fixture);

    // Nada editable: dejar los campos seria ofrecer un guardado que el backend rechaza siempre
    // con 409 `sesion-cerrada`.
    // En lectura las notas se ven en el mismo campo, deshabilitado.
    expect(
      (fixture.nativeElement.querySelector('#atencion-notas') as HTMLTextAreaElement).matches(
        ':disabled',
      ),
    ).toBe(true);
    expect(fixture.nativeElement.querySelector('#cierre-nota')).toBeNull();
    expect(rotulosDeBoton(fixture)).not.toContain('Guardar evaluación');
    expect(rotulosDeBoton(fixture)).not.toContain('Cerrar la atención');

    // El correlativo por historia clinica es lo que el profesional cuenta.
    expect(texto(fixture)).toContain('N.º 8');
    // Y el resultado, ademas, es un aviso global (UX-12).
    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('Atención cerrada');
    expect(aviso?.descripcion).toBe('Sesión 8 de la historia clínica.');
  });

  it('los campos opcionales del cierre viajan si se cargan, y se leen con su rotulo', async () => {
    const fixture = await montar();

    apretarRadio(fixture, 'PRESENTE');
    escribirNotas(fixture, 'Terapia manual.');
    fixture.detectChanges();
    apretar(fixture, 'Cerrar la atención');
    await responderResumenDeCierre(fixture);
    // Tolerancia y conducta son chips del panel lateral del cierre: un toque, sin menú.
    apretar(fixture, 'Regular');
    apretar(fixture, 'Alta');
    fixture.detectChanges();
    apretar(fixture, 'Confirmar el cierre');

    const pedido = httpMock.expectOne(esCierre());
    const cuerpo = pedido.request.body as Record<string, unknown>;
    expect(cuerpo['tolerancia']).toBe('REGULAR');
    expect(cuerpo['proximaConducta']).toBe('ALTA');

    pedido.flush({
      ...CERRADA,
      cierre: {
        asistencia: 'PRESENTE',
        notaDeCierre: 'Terapia manual.',
        tolerancia: 'REGULAR',
        proximaConducta: 'ALTA',
      },
    });
    await estabilizar(fixture);

    // En lectura se muestra el rotulo y no el valor crudo del enum: "ALTA" a secas no dice nada.
    expect(texto(fixture)).toContain('Regular');
    expect(texto(fixture)).toContain('Alta');
  });

  it('un solo «Guardar» guarda la evaluación y después las notas, con la versión nueva', async () => {
    const fixture = await montar();
    escribirNotas(fixture, 'Notas para guardar');
    apretar(fixture, 'Guardar');

    const evaluacion = httpMock.expectOne(esEvaluacion());
    httpMock.expectNone(esBorrador());
    evaluacion.flush({ ...ABIERTA, version: 4 });
    await estabilizar(fixture);

    const borrador = httpMock.expectOne(esBorrador());
    expect(borrador.request.body).toEqual(expect.objectContaining({ version: 4 }));
    borrador.flush({ ...ABIERTA, version: 5 });
    await estabilizar(fixture);
  });

  it('muestra todas las partes de la atención a la vez, sin pestañas', async () => {
    const fixture = await montar();
    const raiz = fixture.nativeElement as HTMLElement;

    for (const parte of ['evaluacion', 'mediciones', 'tratamiento', 'notas', 'cierre']) {
      const panel = raiz.querySelector<HTMLElement>(`#panel-${parte}`);
      expect(panel, parte).not.toBeNull();
      expect(panel?.hidden, parte).toBe(false);
    }
    expect(raiz.querySelector('[role="tab"]')).toBeNull();
  });

  it('una sesión que ya venia cerrada se abre directamente en lectura', async () => {
    const fixture = await montar(CERRADA);

    // En lectura las notas se ven en el mismo campo, deshabilitado.
    expect(
      (fixture.nativeElement.querySelector('#atencion-notas') as HTMLTextAreaElement).matches(
        ':disabled',
      ),
    ).toBe(true);
    expect(texto(fixture)).toContain('N.º 8');
  });

  it('un 409 sesion-cerrada al guardar relee y pasa a lectura, sin ofrecer reintentar', async () => {
    const fixture = await montar();

    escribirNotas(fixture, 'Sigo escribiendo sin saber que la cerraron.');
    guardarAhora(fixture);

    httpMock.expectOne(esBorrador()).flush(
      {
        type: 'https://akine.app/problems/sesion-cerrada',
        status: 409,
        detail: 'La sesión ya esta cerrada.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await estabilizar(fixture);

    // La relectura es lo que convierte el error en un estado: sin ella la pantalla se quedaria
    // con los campos abiertos y cada guardado volveria a fallar igual.
    httpMock.expectOne(esVer()).flush(CERRADA);
    await estabilizar(fixture);

    // En lectura las notas se ven en el mismo campo, deshabilitado.
    expect(
      (fixture.nativeElement.querySelector('#atencion-notas') as HTMLTextAreaElement).matches(
        ':disabled',
      ),
    ).toBe(true);
    expect(texto(fixture)).toContain('N.º 8');
    expect(rotulosDeBoton(fixture)).not.toContain('Reintentar');
  });

  it('las notas viajan como el JSON que pide el contrato, y se leen de vuelta como texto', async () => {
    const fixture = await montar({
      ...ABIERTA,
      borrador: JSON.stringify({ notas: 'Ya escrito.' }),
    });
    expect(notas(fixture).value).toBe('Ya escrito.');

    const escrito = 'Con "comillas" y saltos\nde linea.';
    escribirNotas(fixture, escrito);
    guardarAhora(fixture);
    const guardado = httpMock.expectOne(esBorrador());
    const contenido = (guardado.request.body as { contenido: string }).contenido;
    expect(JSON.parse(contenido)).toEqual({ notas: escrito });
    guardado.flush({ ...ABIERTA, version: 4 });
  });

  // -------------------------------------------------------------------------------------
  // Caso clinico (04.03): se elige ANTES de iniciar
  // -------------------------------------------------------------------------------------

  const CASO_RODILLA = { id: 31, numeroCaso: 1, estado: 'ACTIVO', ofertaId: 4 };
  const CASO_HOMBRO = { id: 32, numeroCaso: 2, estado: 'ACTIVO', ofertaId: 5 };

  it('con casos activos pregunta antes de iniciar, sugiere el de la oferta y lo manda', async () => {
    const fixture = crearSinMontar();

    responderCasos([CASO_RODILLA, CASO_HOMBRO, { id: 33, numeroCaso: 3, estado: 'CERRADO' }]);
    await estabilizar(fixture);

    // Nada se inicio todavia: el caso solo cuenta al crear la sesion.
    httpMock.expectNone(esIniciar());
    expect(texto(fixture)).toContain('Caso de esta atención');
    expect(texto(fixture)).not.toContain('Caso 3');
    const elegido = fixture.nativeElement.querySelector(
      'input[name="caso"]:checked',
    ) as HTMLInputElement;
    expect(elegido.value).toBe('31');

    apretar(fixture, 'Iniciar atención');
    const inicio = httpMock.expectOne(esIniciar());
    expect(inicio.request.params.get('casoId')).toBe('31');
    inicio.flush({ ...ABIERTA, casoId: 31 });
    await estabilizar(fixture);
    responderBloques();

    expect(texto(fixture)).toContain('Caso 1');
    expect(texto(fixture)).not.toContain('conserva el caso con el que empezó');
  });

  it('sin casos activos pregunta si se crea el diagnóstico, lo crea y empieza dentro de él', async () => {
    vi.spyOn(TestBed.inject(PermissionsStore), 'tiene').mockReturnValue(true);
    const fixture = crearSinMontar();
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === TURNO_URL)
      .flush({ id: TURNO, personaId: PERSONA, ofertaId: 4 });
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === DATOS_ADMIN)
      .flush({ personaId: PERSONA, historiaClinicaId: 70, tieneHistoriaClinica: true, casos: [] });
    for (const r of httpMock.match((p) => p.method === 'GET' && p.url.endsWith('/ofertas'))) {
      r.flush([{ id: 4, requiereCasoClinico: false }]);
    }
    await estabilizar(fixture);

    httpMock.expectNone(esIniciar());
    expect(texto(fixture)).toContain('¿Querés crear un diagnóstico?');
    apretar(fixture, 'Sí, crear diagnóstico');
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url.endsWith('/diagnosticos'))
      .flush([{ id: 1, nombre: 'Lumbalgia mecánica', propia: false }]);
    await estabilizar(fixture);

    // Sin diagnóstico no sale nada.
    apretar(fixture, 'Crear diagnóstico e iniciar');
    expect(texto(fixture)).toContain('Escribí el diagnóstico presuntivo');
    httpMock.expectNone((p) => p.method === 'POST');

    const campo = fixture.nativeElement.querySelector('#caso-diagnostico') as HTMLInputElement;
    campo.value = 'Lumbalgia mecánica';
    campo.dispatchEvent(new Event('input'));
    // Sin zona tampoco (0.239.0): es obligatoria en un caso nuevo.
    apretar(fixture, 'Crear diagnóstico e iniciar');
    expect(texto(fixture)).toContain('Elegí la zona del caso');
    httpMock.expectNone((p) => p.method === 'POST');

    const zona = fixture.nativeElement.querySelector('#caso-zona-nueva') as HTMLSelectElement;
    zona.value = 'LUMBAR';
    zona.dispatchEvent(new Event('change'));
    apretar(fixture, 'Crear diagnóstico e iniciar');
    const alta = httpMock.expectOne((p) => p.method === 'POST' && p.url.includes('/70/casos'));
    expect(alta.request.body).toEqual({
      diagnosticoPresuntivo: 'Lumbalgia mecánica',
      ofertaId: 4,
      zona: 'LUMBAR',
      lateralidad: 'NO_APLICA',
    });
    alta.flush({ id: 55, numeroCaso: 1, estado: 'ACTIVO', ofertaId: 4 });
    await estabilizar(fixture);

    const inicio = httpMock.expectOne(esIniciar());
    expect(inicio.request.params.get('casoId')).toBe('55');
    inicio.flush({ ...ABIERTA, casoId: 55 });
    await estabilizar(fixture);
    responderBloques();
  });

  it('cada caso muestra su diagnóstico, leído con el motivo de la atención', async () => {
    vi.spyOn(TestBed.inject(PermissionsStore), 'tiene').mockReturnValue(true);
    const fixture = crearSinMontar();
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === TURNO_URL)
      .flush({ id: TURNO, personaId: PERSONA, ofertaId: 4 });
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === DATOS_ADMIN)
      .flush({
        personaId: PERSONA,
        historiaClinicaId: 70,
        tieneHistoriaClinica: true,
        casos: [CASO_RODILLA, CASO_HOMBRO],
      });
    for (const r of httpMock.match((p) => p.method === 'GET' && p.url.endsWith('/ofertas'))) {
      r.flush([]);
    }
    const lectura = httpMock.expectOne((p) => p.method === 'GET' && p.url.includes('/70/casos'));
    expect(lectura.request.headers.get('X-Justificacion-Acceso')).toBe(
      'Atención del turno: elegir caso clínico',
    );
    lectura.flush([
      { id: 31, numeroCaso: 1, diagnosticoPresuntivo: 'Esguince de rodilla' },
      { id: 32, numeroCaso: 2 },
    ]);
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('Esguince de rodilla');
  });

  it('"Sin caso" inicia sin casoId', async () => {
    const fixture = crearSinMontar();
    responderCasos([CASO_RODILLA]);
    await estabilizar(fixture);

    apretarRadio(fixture, '');
    apretar(fixture, 'Iniciar atención');
    const sinCaso = httpMock.expectOne(esIniciar());
    expect(sinCaso.request.params.has('casoId')).toBe(false);
    sinCaso.flush(ABIERTA);
    await estabilizar(fixture);
    responderBloques();
    expect(texto(fixture)).toContain('Sin caso');
    expect(texto(fixture)).not.toContain('conserva el caso con el que empezó');
  });

  it('un caso que se cerro mientras se elegia vuelve a preguntar', async () => {
    const fixture = crearSinMontar();
    responderCasos([CASO_RODILLA]);
    await estabilizar(fixture);

    apretar(fixture, 'Iniciar atención');
    httpMock
      .expectOne(esIniciar())
      .flush(
        { type: 'https://akine.app/problems/caso-clinico-cerrado', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('ya no está activo');
    expect(texto(fixture)).toContain('Caso de esta atención');
  });

  it('si no se pueden leer los casos, inicia igual sin caso', async () => {
    const fixture = crearSinMontar();
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === TURNO_URL)
      .flush({}, { status: 500, statusText: 'Server Error' });
    const inicio = httpMock.expectOne(esIniciar());
    expect(inicio.request.params.has('casoId')).toBe(false);
    inicio.flush(ABIERTA);
    await estabilizar(fixture);
  });

  // -------------------------------------------------------------------------------------
  // Caso clinico con la atencion abierta (contrato 0.102.0)
  // -------------------------------------------------------------------------------------

  it('sin casos activos ni caso asociado no ofrece el selector', async () => {
    const fixture = await montar();
    expect(fixture.nativeElement.querySelector('#atencion-caso')).toBeNull();
  });

  it('una sesión cerrada no ofrece cambiar el caso', async () => {
    const fixture = await montar({ ...CERRADA, casoId: 31 });
    expect(fixture.nativeElement.querySelector('#atencion-caso')).toBeNull();
  });

  // -------------------------------------------------------------------------------------
  // Borrador rechazado por el validador (contrato 0.102.0)
  // -------------------------------------------------------------------------------------

  it('un 400 del borrador con errors.contenido dice que fueron las notas y no las pierde', async () => {
    const fixture = await montar();
    escribirNotas(fixture, 'Texto que el servidor rechaza.');
    guardarAhora(fixture);

    httpMock.expectOne(esBorrador()).flush(
      {
        type: 'https://akine.app/problems/validation-error',
        status: 400,
        detail: 'La solicitud tiene errores de validacion.',
        errors: { contenido: 'no es un JSON valido' },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('Las notas no se guardaron: no es un JSON valido');
    expect(texto(fixture)).not.toContain('El dolor va de 0 a 10');
    expect(notas(fixture).value).toBe('Texto que el servidor rechaza.');
  });

  // -------------------------------------------------------------------------------------
  // Bloques de examen y tratamientos
  // -------------------------------------------------------------------------------------

  it('la versión que devuelve un tratamiento es la que usa el próximo autosave', async () => {
    const fixture = await montar();
    const bloque = fixture.debugElement.query(By.directive(TratamientosDeSesion))
      .componentInstance as TratamientosDeSesion;

    bloque.versionCambio.emit(9);
    guardarAhora(fixture);

    const guardado = httpMock.expectOne(esBorrador());
    expect((guardado.request.body as { version: number }).version).toBe(9);
    guardado.flush({ ...ABIERTA, version: 10 });
  });

  it('con un tratamiento en vuelo el autosave espera, en vez de competir por la versión', async () => {
    const fixture = await montar();
    const bloque = fixture.debugElement.query(By.directive(TratamientosDeSesion))
      .componentInstance as TratamientosDeSesion;

    vi.useFakeTimers();
    try {
      bloque.enVuelo.emit(true);
      escribirNotas(fixture, 'Mientras se guarda un tratamiento.');
      vi.advanceTimersByTime(5_000);
      httpMock.expectNone(esBorrador());

      bloque.enVuelo.emit(false);
      vi.advanceTimersByTime(2_000);
      httpMock.expectOne(esBorrador()).flush(ABIERTA);
    } finally {
      vi.useRealTimers();
    }
  });

  it('un conflicto detectado por un bloque abre el mismo panel de releer y comparar', async () => {
    const fixture = await montar();
    const bloque = fixture.debugElement.query(By.directive(MedicionesDeSesion))
      .componentInstance as MedicionesDeSesion;

    bloque.problema.emit(
      new AkineHttpError(
        409,
        { type: 'https://akine.app/problems/concurrent-modification', status: 409 },
        false,
      ),
    );
    fixture.detectChanges();

    expect(texto(fixture)).toContain('Otra pestaña guardó antes que vos');
  });

  it('una sesión cerrada ofrece enmendar y ver las versiones', async () => {
    const fixture = await montar({ ...CERRADA, fueEnmendada: true });

    const versiones = (fixture.nativeElement as HTMLElement).querySelector(
      'a[aria-label="Versiones"]',
    );
    expect(versiones?.getAttribute('href')).toBe(`/atencion/sesiones/${SESION}/versiones`);
    // Enmendar abre el panel lateral de la enmienda, en la misma pantalla.
    expect(rotulosDeBoton(fixture)).toContain('Enmendar');
    expect(texto(fixture)).toContain('Enmendada');
  });

  // -------------------------------------------------------------------------------------
  // Lo que el turno ya sabe, y la proxima sesion (TURNO - Tecnico §39, §40 y §76)
  // -------------------------------------------------------------------------------------

  describe('lo que el turno ya sabe y la próxima sesión', () => {
    const PROXIMA = `${VER}/proxima-sesion`;
    const UN_CASO = { id: 31, numeroCaso: 1, estado: 'ACTIVO', ofertaId: 4 };

    function responderTurno(operativo: object, casos: object[] = [UN_CASO]): void {
      httpMock
        .expectOne((p) => p.method === 'GET' && p.url === TURNO_URL)
        .flush({ id: TURNO, personaId: PERSONA, ofertaId: 4, operativo });
      httpMock
        .expectOne((p) => p.method === 'GET' && p.url === DATOS_ADMIN)
        .flush({ personaId: PERSONA, tieneHistoriaClinica: true, casos });
    }

    it('si el turno ya tiene atención abre esa: no pregunta el caso ni inicia otra', async () => {
      const fixture = crearSinMontar();

      responderTurno({ sesionId: SESION });
      httpMock.expectOne((p) => p.method === 'GET' && p.url === VER).flush(ABIERTA);
      await estabilizar(fixture);
      responderBloques();
      await estabilizar(fixture);

      httpMock.expectNone(esIniciar());
      expect(texto(fixture)).not.toContain('Caso de esta atención');
    });

    it('si el turno se dio para un caso no lo vuelve a preguntar', async () => {
      const fixture = crearSinMontar();

      responderTurno({ casoId: 31 });
      await estabilizar(fixture);

      expect(texto(fixture)).not.toContain('Caso de esta atención');
      httpMock.expectOne(esIniciar()).flush({ ...ABIERTA, casoId: 31 });
      await estabilizar(fixture);
      responderBloques();
    });

    it('cerrada, "Programar próxima sesión" abre el flujo con lo que dice el backend', async () => {
      const fixture = await montar(CERRADA, [PERMISO_TURNO_MANAGE]);
      const contexto = {
        personaId: PERSONA,
        casoId: 31,
        planId: 5,
        ofertaId: 4,
        profesionalId: 8,
      };
      httpMock.expectOne(PROXIMA).flush(contexto);
      await estabilizar(fixture);

      apretar(fixture, 'Programar próxima sesión');

      expect(TestBed.inject(FlujoDeTurnosStore).solicitud()).toEqual({
        tipo: 'nuevo',
        contexto: { origen: 'SESION', ...contexto },
      });
    });

    it('si no se pudo preparar, el botón y el aviso vuelven a intentarlo y abren el flujo', async () => {
      const fixture = await montar(CERRADA, [PERMISO_TURNO_MANAGE]);
      const flujo = TestBed.inject(FlujoDeTurnosStore);
      httpMock.expectOne(PROXIMA).flush('', { status: 500, statusText: 'E' });
      await estabilizar(fixture);
      const [aviso] = TestBed.inject(AvisosStore).avisos();
      expect(aviso.titulo).toBe('No pudimos preparar la próxima sesión');

      aviso.accion?.ejecutar();
      httpMock.expectOne(PROXIMA).flush('', { status: 500, statusText: 'E' });
      await estabilizar(fixture);
      expect(flujo.solicitud()).toBeNull();

      apretar(fixture, 'Programar próxima sesión');
      httpMock.expectOne(PROXIMA).flush({ personaId: PERSONA, ofertaId: 4 });
      await estabilizar(fixture);

      expect(flujo.solicitud()).toEqual({
        tipo: 'nuevo',
        contexto: { origen: 'SESION', personaId: PERSONA, ofertaId: 4 },
      });
    });

    it('sin turno:manage ni lo pide ni lo ofrece', async () => {
      const fixture = await montar(CERRADA, []);

      httpMock.expectNone(PROXIMA);
      expect(texto(fixture)).not.toContain('Programar próxima sesión');
    });
  });

  // -------------------------------------------------------------------------------------
  // Accesibilidad
  // -------------------------------------------------------------------------------------

  it('cada paso de la escala se anuncia empezando por el número que se ve (WCAG 2.5.3)', async () => {
    const fixture = await montar();
    const pasos = Array.from(
      fixture.nativeElement.querySelectorAll(
        '.escala-tactil__paso',
      ) as NodeListOf<HTMLButtonElement>,
    );
    for (const paso of pasos) {
      const visible = (paso.textContent ?? '').trim();
      expect(paso.getAttribute('aria-label')?.startsWith(visible)).toBe(true);
    }
  });

  it(
    'la pregunta del caso no tiene violaciones de accesibilidad',
    async () => {
      const fixture = crearSinMontar();
      responderCasos([CASO_RODILLA, CASO_HOMBRO]);
      await estabilizar(fixture);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  it(
    'la vista de lectura de una sesión cerrada no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar(CERRADA);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar();
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  // -------------------------------------------------------------------------------------
  // Apoyo
  // -------------------------------------------------------------------------------------

  // -------------------------------------------------------------------------------------
  // Atencion de un participante de una clase (AKINE-08.05)
  // -------------------------------------------------------------------------------------

  describe('abierta por id, desde el panel de una clase', () => {
    const GRUPAL = {
      ...ABIERTA,
      turnoId: undefined,
      claseId: 40,
      claseTitulo: 'Rehabilitacion de rodilla',
      derivacionId: 30,
      casoId: 7,
    };

    function abrirPorId(): ComponentFixture<AtencionPage> {
      tenantContext.select({
        organizationId: 1,
        organizationName: 'Centro Belgrano',
        consultorioId: CONSULTORIO,
        consultorioName: 'Sede Centro',
      });
      const fixture = TestBed.createComponent(AtencionPage);
      fixture.componentRef.setInput('sesionId', String(SESION));
      fixture.detectChanges();
      return fixture;
    }

    it('la lee sin iniciar nada, dice de que clase viene y no ofrece cambiar el caso', async () => {
      const fixture = abrirPorId();
      // Ni el turno, ni sus casos, ni un POST de inicio: la atencion ya existe.
      httpMock.expectNone((p) => p.method === 'POST');
      httpMock.expectNone(TURNO_URL);
      const lectura = httpMock.expectOne((p) => p.method === 'GET' && p.url === VER);
      lectura.flush(GRUPAL);
      await estabilizar(fixture);
      responderBloques();
      await estabilizar(fixture);

      expect(texto(fixture)).toContain('En curso');
      expect(texto(fixture)).toContain('Participante de la clase grupal Rehabilitacion de rodilla');
      expect(texto(fixture)).not.toContain('clase 40');
      expect(fixture.nativeElement.querySelector('#atencion-caso')).toBeNull();
      // La vuelta al panel de la clase es el paso anterior de la ruta de navegacion de la barra.
      expect(TestBed.inject(MigasStore).migas()).toEqual([
        { etiqueta: 'Atención clínica de la clase', ruta: '/atencion/clases/40' },
      ]);
    });

    it('si no se puede leer, lo dice', async () => {
      const fixture = abrirPorId();
      httpMock
        .expectOne((p) => p.method === 'GET' && p.url === VER)
        .flush(
          { type: 'https://akine.app/problems/not-found', status: 404 },
          { status: 404, statusText: 'Not Found' },
        );
      await estabilizar(fixture);
      expect(texto(fixture)).toContain('no existen');
      expect(texto(fixture)).not.toContain('En curso');
    });
  });

  // -------------------------------------------------------------------------------------
  // DP-43: caso obligatorio por oferta, reemplazo del profesional y ventana de enmienda
  // -------------------------------------------------------------------------------------

  const CASO_REQUERIDO = {
    type: 'https://akine.app/problems/caso-clinico-requerido',
    status: 409,
    detail: 'La oferta exige caso clínico.',
  };

  it('el 409 caso-clinico-requerido al iniciar vuelve a preguntar, ya sin "Sin caso"', async () => {
    const fixture = crearSinMontar();
    responderCasos([CASO_RODILLA]);
    await estabilizar(fixture);

    apretarRadio(fixture, '');
    apretar(fixture, 'Iniciar atención');
    httpMock.expectOne(esIniciar()).flush(CASO_REQUERIDO, { status: 409, statusText: 'Conflict' });
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('exige un caso clínico');
    expect(texto(fixture)).toContain('Caso de esta atención');
    expect(fixture.nativeElement.querySelector('input[name="caso"][value=""]')).toBeNull();

    apretarRadio(fixture, '31');
    apretar(fixture, 'Iniciar atención');
    const reintento = httpMock.expectOne(esIniciar());
    expect(reintento.request.params.get('casoId')).toBe('31');
    reintento.flush({ ...ABIERTA, casoId: 31 });
    await estabilizar(fixture);
    responderBloques();
  });

  it('sin casos activos, el 409 caso-clinico-requerido enlaza a la historia para abrir uno', async () => {
    const fixture = crearSinMontar();
    responderCasos([]);
    httpMock.expectOne(esIniciar()).flush(CASO_REQUERIDO, { status: 409, statusText: 'Conflict' });
    await estabilizar(fixture);

    const enlace = fixture.nativeElement.querySelector(
      `a[href="/historia-clinica/personas/${PERSONA}"]`,
    );
    expect(enlace).not.toBeNull();
    expect(texto(fixture)).toContain('Abrir un caso');
  });

  it('si la oferta exige caso, la atención abierta no ofrece quitarlo', async () => {
    const fixture = crearSinMontar();
    responderCasos([CASO_RODILLA, CASO_HOMBRO]);
    await estabilizar(fixture);
    apretar(fixture, 'Iniciar atención');
    httpMock.expectOne(esIniciar()).flush({ ...ABIERTA, ofertaId: 4, casoId: 31 });
    await estabilizar(fixture);
    httpMock
      .expectOne(
        (p) => p.method === 'GET' && p.url === `/api/v1/consultorios/${CONSULTORIO}/ofertas`,
      )
      .flush([{ id: 4, requiereCasoClinico: true }]);
    responderBloques();
    await estabilizar(fixture);

    const opciones = Array.from(
      fixture.nativeElement.querySelectorAll(
        '#atencion-caso option',
      ) as NodeListOf<HTMLOptionElement>,
    ).map((o) => o.textContent?.trim());
    expect(opciones).not.toContain('Sin caso');
  });

  it('cerrar presente sin caso en una oferta que lo exige explica el 409', async () => {
    const fixture = await montar();
    apretarRadio(fixture, 'PRESENTE');
    escribirNotas(fixture, 'Se trabajo movilidad.');
    fixture.detectChanges();
    apretar(fixture, 'Cerrar la atención');
    await responderResumenDeCierre(fixture);
    apretar(fixture, 'Confirmar el cierre');
    httpMock.expectOne(esCierre()).flush(CASO_REQUERIDO, { status: 409, statusText: 'Conflict' });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('exige un caso clínico');
    expect(texto(fixture)).toContain('En curso');
  });

  it('sin sesión:reassign no se ofrece reemplazar', async () => {
    const fixture = await montar({ ...ABIERTA, ofertaId: 4, profesionalId: 7 });
    expect(rotulosDeBoton(fixture)).not.toContain('Reemplazar profesional');
  });

  it('una atención cerrada dice hasta cuando se puede enmendar', async () => {
    const fixture = await montar({ ...CERRADA, enmendableHasta: '2026-10-15T12:48:00Z' });
    const enmendar = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => b.getAttribute('aria-label') === 'Enmendar');
    expect(enmendar?.getAttribute('data-globo') ?? enmendar?.title).toContain(
      'Se puede enmendar hasta',
    );
  });

  async function montar(
    sesion: object = ABIERTA,
    permisosDeLaSede?: string[],
  ): Promise<ComponentFixture<AtencionPage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    if (permisosDeLaSede !== undefined) {
      TestBed.inject(PermissionsStore).cargar().subscribe();
      httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: permisosDeLaSede });
    }

    const fixture = TestBed.createComponent(AtencionPage);
    fixture.componentRef.setInput('turnoId', String(TURNO));
    fixture.detectChanges();

    responderCasos([]);
    httpMock.expectOne(esIniciar()).flush(sesion);
    await estabilizar(fixture);
    responderBloques();
    await estabilizar(fixture);
    return fixture;
  }

  /** Crea la pantalla con la sede elegida, sin responder ninguna lectura. */
  function crearSinMontar(): ComponentFixture<AtencionPage> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    const fixture = TestBed.createComponent(AtencionPage);
    fixture.componentRef.setInput('turnoId', String(TURNO));
    fixture.detectChanges();
    return fixture;
  }

  /** El turno y los casos activos del paciente, que la pantalla lee antes de iniciar. */
  function responderCasos(casos: object[], ofertaId = 4): void {
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === TURNO_URL)
      .flush({ id: TURNO, personaId: PERSONA, ofertaId });
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === DATOS_ADMIN)
      .flush({ personaId: PERSONA, tieneHistoriaClinica: casos.length > 0, casos });
  }

  /** Al abrir el panel de cierre se leen los tratamientos y la cuenta del turno (Se hizo / Se cobra). */
  async function responderResumenDeCierre(fixture: ComponentFixture<AtencionPage>): Promise<void> {
    httpMock.expectOne((p) => p.method === 'GET' && p.url.endsWith('/tratamientos')).flush([]);
    httpMock
      .expectOne((p) => p.method === 'GET' && p.url === TURNO_URL)
      .flush({
        id: TURNO,
        practicaNombre: 'Sesión de kinesiología',
        prepago: { obligatorio: false, importeTotal: 12000, importeCobertura: 9000, moneda: 'ARS' },
      });
    await estabilizar(fixture);
  }

  /** Responde vacias las lecturas de los bloques de examen y tratamientos. */
  function responderBloques(): void {
    for (const pedido of httpMock.match((p) => p.method === 'GET' && esDeBloque(p.url))) {
      pedido.flush(cuerpoVacio(pedido.request.url));
    }
  }

  function esDeBloque(url: string): boolean {
    // Los documentos de la obra social (0.202.0) son otro bloque que se lee solo: lista vacia.
    // Las actividades del paciente (0.239.0), de la sesion y del caso, tambien.
    return /\/(mediciones|tratamientos|practicas|espacios|ofertas|documentos-de-prestacion|actividades)(\/|$)/.test(
      url,
    );
  }

  function cuerpoVacio(url: string): object {
    if (
      url.endsWith('/ofertas') ||
      url.endsWith('/documentos-de-prestacion') ||
      url.endsWith('/actividades')
    ) {
      return [];
    }
    if (url.endsWith('/tratamientos')) {
      return [];
    }
    if (url.endsWith('/comparacion')) {
      return { medidas: [] };
    }
    if (url.endsWith('/practicas')) {
      return { practicas: [] };
    }
    if (url.endsWith('/mediciones')) {
      return { mediciones: [], definicionesCubiertas: 0, definicionesDisponibles: 0 };
    }
    return { content: [] };
  }

  async function estabilizar(fixture: ComponentFixture<AtencionPage>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function conflicto(pedido: TestRequest): void {
    pedido.flush(
      {
        type: 'https://akine.app/problems/concurrent-modification',
        status: 409,
        detail: 'La versión quedo vieja.',
      },
      { status: 409, statusText: 'Conflict' },
    );
  }

  function notas(fixture: ComponentFixture<AtencionPage>): HTMLTextAreaElement {
    return fixture.nativeElement.querySelector('#atencion-notas') as HTMLTextAreaElement;
  }

  function escribirNotas(fixture: ComponentFixture<AtencionPage>, texto: string): void {
    escribirEn(fixture, '#atencion-notas', texto);
    fixture.detectChanges();
  }

  function escribirEn(
    fixture: ComponentFixture<AtencionPage>,
    selector: string,
    valor: string,
  ): void {
    const campo = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
  }

  /** Cada guardado por separado: el botón único «Guardar» los encadena (ver su propio test). */
  function guardarAhora(fixture: ComponentFixture<AtencionPage>): void {
    fixture.componentInstance['guardarBorrador']();
    fixture.detectChanges();
  }

  function guardarLaEvaluacion(fixture: ComponentFixture<AtencionPage>): void {
    fixture.componentInstance['guardarEvaluacion']();
    fixture.detectChanges();
  }

  function apretar(fixture: ComponentFixture<AtencionPage>, rotulo: string): void {
    const boton = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(rotulo));
    if (boton === undefined) {
      throw new Error(`No hay ningún botón rotulado "${rotulo}".`);
    }
    boton.click();
    fixture.detectChanges();
  }

  function apretarRadio(fixture: ComponentFixture<AtencionPage>, valor: string): void {
    const radio = fixture.nativeElement.querySelector(
      `input[type="radio"][value="${valor}"]`,
    ) as HTMLInputElement;
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function texto(fixture: ComponentFixture<AtencionPage>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  /** El contenido del `fieldset` del dolor. La previa tiene que estar ADENTRO, no en otra parte. */
  function grupoDeDolor(fixture: ComponentFixture<AtencionPage>): string {
    const grupos = Array.from(
      fixture.nativeElement.querySelectorAll('fieldset') as NodeListOf<HTMLFieldSetElement>,
    );
    const dolor = grupos.find((g) =>
      (g.querySelector('legend')?.textContent ?? '').includes('Dolor'),
    );
    if (dolor === undefined) {
      throw new Error('No hay ningún grupo de dolor.');
    }
    return dolor.textContent ?? '';
  }

  function esIniciar() {
    return (p: HttpRequest<unknown>) => p.method === 'POST' && p.url === INICIAR;
  }

  function esVer() {
    return (p: HttpRequest<unknown>) => p.method === 'GET' && p.url === VER;
  }

  function esBorrador() {
    return (p: HttpRequest<unknown>) => p.method === 'PUT' && p.url === BORRADOR;
  }

  function esEvaluacion() {
    return (p: HttpRequest<unknown>) => p.method === 'PUT' && p.url === EVALUACION;
  }

  function esCierre() {
    return (p: HttpRequest<unknown>) => p.method === 'POST' && p.url === CIERRE;
  }

  /** Rotulos de todos los botones renderizados. Sirve para afirmar que uno YA NO esta. */
  function rotulosDeBoton(fixture: ComponentFixture<AtencionPage>): string[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).map((boton) => (boton.getAttribute('aria-label') ?? boton.textContent ?? '').trim());
  }
});
