import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, delay, firstValueFrom, of, throwError } from 'rxjs';

import { AntecedenteResponseTipoEnum } from '../../../../api/generated/model/antecedente-response';
import { FichaDeIngresoRequestActividadEnum } from '../../../../api/generated/model/ficha-de-ingreso-request';
import { PersonasService } from '../../../../api/generated/api/personas.service';
import { provideApi } from '../../../../api/generated/provide-api';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DictadoStore } from '../../../../shared/dictado/dictado.store';
import { DictadoEntendido } from '../../components/dictado-de-ficha/dictado-de-ficha';
import { FichaDictada } from '../../models/dictado-de-ficha';
import { DudaDeDictado } from '../../models/union-de-dictados';
import {
  CambioDeFicha,
  DatosDeclaradosPage,
  MOTIVO_BORRADO_POR_VOZ,
  MOTIVO_DESTILDADO,
  MOTIVO_DICTADO_DESHECHO,
  MOTIVO_NEGADO_EN_DICTADO,
  MOTIVO_QUITADO,
  MOTIVO_OBSERVACION_REEMPLAZADA,
  fichaSinElDictado,
  ordenDeLectura,
} from './datos-declarados-page';
import {
  AdjuntoDeclarado,
  AntecedenteDeclarado,
  DatosDeclaradosApi,
  DatosDeclaradosResponse,
  FichaDeIngresoRequest,
  FichaDeIngresoResponse,
  OcupacionResponse,
} from './datos-declarados.api';

const PERSONA = 25;

function ficha(datos: Record<string, unknown>): FichaDeIngresoResponse {
  return { origen: 'DECLARADO', version: 1, ...datos } as FichaDeIngresoResponse;
}

/** El cambio de ficha de un dictado que dijo estos campos. */
function cambio(datos: Partial<FichaDictada>): CambioDeFicha {
  const campos = (['ocupacion', 'pesoKg', 'alturaCm', 'actividad', 'detalle'] as const).filter(
    (campo) => datos[campo] !== undefined,
  );
  return { campos, despues: datos };
}

function dictado(datos: Partial<FichaDictada>): FichaDictada {
  return { condiciones: [], antecedentes: [], ...datos };
}

describe('fichaSinElDictado', () => {
  it('vuelve cada campo dictado a su valor anterior', () => {
    const antes = ficha({ pesoKg: 70, actividad: 'SEDENTARIO', ocupacionId: 1 });
    const actual = ficha({
      pesoKg: 80,
      alturaCm: 175,
      actividad: 'DEPORTISTA',
      ocupacionId: 2,
      ocupacionNombre: 'Programador',
      version: 3,
    });

    const restaurada = fichaSinElDictado(
      {
        ficha: cambio({
          pesoKg: 80,
          alturaCm: 175,
          actividad: FichaDeIngresoRequestActividadEnum.DEPORTISTA,
          ocupacion: 'programador',
        }),
        fichaAntes: antes,
      },
      actual,
    );

    expect(restaurada).toEqual({
      ocupacionId: 1,
      pesoKg: 70,
      alturaCm: undefined,
      actividad: 'SEDENTARIO',
      detalle: undefined,
      version: 3,
    });
  });

  it('respeta lo que se corrigió a mano después del dictado', () => {
    const actual = ficha({ pesoKg: 82, alturaCm: 175, version: 4 });

    const restaurada = fichaSinElDictado(
      { ficha: cambio({ pesoKg: 80, alturaCm: 175 }), fichaAntes: null },
      actual,
    );

    // El peso se corrigio a 82: queda. La altura sigue como se dicto: vuelve a vacia.
    expect(restaurada?.pesoKg).toBe(82);
    expect(restaurada?.alturaCm).toBeUndefined();
  });

  it('el detalle vuelve aunque el dictado no trajera las veces por semana', () => {
    const antes = ficha({ detalle: 'Camina · 2 veces por semana' });
    const actual = ficha({ detalle: 'Fútbol · 2 veces por semana' });

    const restaurada = fichaSinElDictado(
      { ficha: cambio({ detalle: 'fútbol' }), fichaAntes: antes },
      actual,
    );

    expect(restaurada?.detalle).toBe('Camina · 2 veces por semana');
  });

  it('un campo vaciado por voz vuelve solo si sigue vacío', () => {
    const antes = ficha({ pesoKg: 70, alturaCm: 170 });
    const vaciado = { campos: ['pesoKg', 'alturaCm'] as const, despues: {} };

    const restaurada = fichaSinElDictado(
      { ficha: vaciado, fichaAntes: antes },
      ficha({ alturaCm: 172, version: 5 }),
    );

    expect(restaurada).toMatchObject({ pesoKg: 70, alturaCm: 172, version: 5 });
  });

  it('sin nada que cambiar no pide guardar', () => {
    const actual = ficha({ pesoKg: 70 });
    expect(
      fichaSinElDictado({ ficha: cambio({ pesoKg: 70 }), fichaAntes: actual }, actual),
    ).toBeNull();
    expect(fichaSinElDictado({ ficha: cambio({}), fichaAntes: null }, null)).toBeNull();
  });
});

/** Un servidor en memoria con lo declarado de una persona. */
class ServidorFalso {
  antecedentes: AntecedenteDeclarado[] = [];
  ficha: FichaDeIngresoResponse | null = null;
  bajas: { id: number; motivo: string }[] = [];
  fichasGuardadas: FichaDeIngresoRequest[] = [];
  /** Ids que el servidor no deja dar de baja (revisados por un profesional). */
  revisados = new Set<number>();
  adjuntos: AdjuntoDeclarado[] = [];
  subidos: { nombre: string; categoria: string }[] = [];
  ocupacionesAgregadas: string[] = [];
  /** El error con que responde la proxima lectura, si hay. */
  fallaAlLeer: unknown = null;
  private proximoId = 100;

  readonly api: Partial<DatosDeclaradosApi> = {
    ver: () => {
      const falla = this.fallaAlLeer;
      this.fallaAlLeer = null;
      return falla ? throwError(() => falla) : of(this.datos());
    },
    agregarOcupacion: (nombre: string) => {
      this.ocupacionesAgregadas.push(nombre);
      return of({ id: 7, nombre } as OcupacionResponse);
    },
    declararAdjunto: (_persona: number, archivo: File, categoria: string) => {
      this.subidos.push({ nombre: archivo.name, categoria });
      return of({ id: this.proximoId++ } as AdjuntoDeclarado);
    },
    ocupaciones: () => of([{ id: 1, nombre: 'Docente' } as never]),
    declararAntecedente: (
      _persona: number,
      tipo: string,
      descripcion: string,
      _j,
      detalle = {},
    ) => {
      const nuevo = {
        id: this.proximoId++,
        tipo,
        descripcion,
        ...detalle,
      } as AntecedenteDeclarado;
      this.antecedentes.push(nuevo);
      return of(nuevo);
    },
    darDeBaja: (_persona: number, _tipo, id: number, motivo: string): Observable<void> => {
      if (this.revisados.has(id)) {
        return throwError(() => new Error('revisado'));
      }
      this.bajas.push({ id, motivo });
      this.antecedentes = this.antecedentes.filter((a) => a.id !== id);
      this.adjuntos = this.adjuntos.filter((a) => a.id !== id);
      return of(undefined);
    },
    declararFicha: (_persona: number, pedido: FichaDeIngresoRequest) => {
      this.fichasGuardadas.push(pedido);
      this.ficha = ficha({
        ...pedido,
        ocupacionNombre: pedido.ocupacionId === 1 ? 'Docente' : undefined,
        version: (this.ficha?.version ?? 0) + 1,
      } as Partial<FichaDeIngresoResponse>);
      return of(this.ficha);
    },
  };

  datos(): DatosDeclaradosResponse {
    return {
      antecedentes: [...this.antecedentes],
      adjuntos: [...this.adjuntos],
      historiaClinicaId: 9,
      ficha: this.ficha ?? undefined,
    } as DatosDeclaradosResponse;
  }
}

/** El micrófono disponible y quieto: la barra de dictado se muestra. */
function dictadoDisponible(): Partial<DictadoStore> {
  return {
    disponible: (() => true) as unknown as DictadoStore['disponible'],
    grabando: () => false,
    cancelar: () => undefined,
  };
}

/**
 * El deshacer del dictado de la ficha (09/12/2026): cada toque revierte el ultimo dictado, hasta
 * volver a como estaba antes del primero, sin pisar lo que se cambio a mano.
 */
describe('DatosDeclaradosPage: deshacer dictado', () => {
  let servidor: ServidorFalso;
  let fixture: ComponentFixture<DatosDeclaradosPage>;
  let page: DatosDeclaradosPage;

  beforeEach(async () => {
    servidor = new ServidorFalso();
    await TestBed.configureTestingModule({
      imports: [DatosDeclaradosPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: DatosDeclaradosApi, useValue: servidor.api },
        { provide: PersonasService, useValue: { verPersona: () => of(null) } },
        { provide: DictadoStore, useValue: dictadoDisponible() },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DatosDeclaradosPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    page = fixture.componentInstance;
    await estabilizar();
  });

  async function estabilizar(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  function botonDeshacer(): HTMLButtonElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('.barra__deshacer');
  }

  async function dictar(lo: FichaDictada): Promise<void> {
    await page['cargarDictado']({
      directo: lo,
      porConfirmar: [],
      observaciones: [],
      quitar: [],
      via: 'reglas',
      sinIa: false,
    });
    await estabilizar();
  }

  async function deshacer(): Promise<void> {
    botonDeshacer()?.click();
    await estabilizar();
  }

  it('sin dictados no muestra el botón', () => {
    expect(botonDeshacer()).toBeNull();
  });

  function raizDe(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('la barra muestra lo cargado, en el orden de la pantalla, y la ficha lo ilumina', async () => {
    const aviso = vi.spyOn(TestBed.inject(AvisosStore), 'exito');

    await dictar(
      dictado({
        ocupacion: 'Docente',
        pesoKg: 72,
        alturaCm: 175,
        actividad: FichaDeIngresoRequestActividadEnum.REGULAR,
        detalle: 'Juega al tenis 2 veces por semana',
        condiciones: ['DIABETES'],
        antecedentes: [
          { tipo: AntecedenteResponseTipoEnum.ALERGIA, descripcion: 'Penicilina' },
          { tipo: AntecedenteResponseTipoEnum.OTRO, descripcion: 'Derivado por traumatólogo' },
        ],
      }),
    );

    expect(raizDe().querySelector('.barra')?.getAttribute('data-paso')).toBe('resultado');
    expect(raizDe().querySelector('.barra strong')?.textContent).toContain('Se cargaron 9 datos');
    const chips = Array.from(raizDe().querySelectorAll('.barra__chip')).map((c) =>
      c.textContent?.trim(),
    );
    expect(chips).toEqual(['Docente', '72 kg', '175 cm', 'Regular', 'Juega al tenis', '+4']);
    // Cada chip entra después del anterior.
    expect(raizDe().querySelectorAll<HTMLElement>('.barra__chip')[2].style.animationDelay).toBe(
      '330ms',
    );

    const verCambios = Array.from(raizDe().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Ver cambios'),
    );
    verCambios?.click();
    await estabilizar();
    const filas = Array.from(raizDe().querySelectorAll('.barra__cambio')).map((f) =>
      Array.from(f.children)
        .map((parte) => parte.textContent?.trim())
        .join(' '),
    );
    expect(filas).toEqual([
      '+ Ocupación: Docente',
      '+ Peso: 72 kg',
      '+ Altura: 175 cm',
      '+ Actividad: Regular',
      '+ Qué hace: Juega al tenis',
      '+ Veces por semana: 2 veces por semana',
      '+ Condición: Diabetes',
      '+ Alergia: Penicilina',
      '+ Observaciones: Derivado por traumatólogo',
    ]);

    // Los campos se iluminan, cada uno en su turno; el aviso flotante ya no hace falta.
    const iluminados = raizDe().querySelectorAll<HTMLElement>('.recien-dictado');
    expect(iluminados.length).toBeGreaterThanOrEqual(8);
    expect(raizDe().querySelector<HTMLElement>('.declarados__obs')?.classList).toContain(
      'recien-dictado',
    );
    expect(aviso).not.toHaveBeenCalled();
  });

  it('un antecedente ya cargado (o dicho dos veces) no se duplica', async () => {
    const alergia = { tipo: AntecedenteResponseTipoEnum.ALERGIA, descripcion: 'Penicilina' };
    await dictar(dictado({ antecedentes: [alergia, { ...alergia, descripcion: 'penicilina' }] }));
    await dictar(dictado({ antecedentes: [alergia] }));

    expect(servidor.antecedentes.filter((a) => a.tipo === 'ALERGIA')).toHaveLength(1);
  });

  it('«Listo» cierra el resultado y deja el deshacer a mano', async () => {
    await dictar(dictado({ pesoKg: 80 }));
    const listo = Array.from(raizDe().querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Listo',
    );
    listo?.click();
    await estabilizar();

    expect(raizDe().querySelector('.barra')?.getAttribute('data-paso')).toBe('reposo');
    expect(raizDe().querySelectorAll('.recien-dictado')).toHaveLength(0);
    expect(botonDeshacer()).not.toBeNull();
  });

  it('un borrado por voz se muestra tachado en la barra', async () => {
    servidor.antecedentes.push({
      id: 5,
      tipo: 'MEDICO',
      descripcion: 'Diabetes',
      codigo: 'DIABETES',
    } as never);
    page['refrescar']();
    await estabilizar();

    page['recibirOrden']('sacá la diabetes');
    await estabilizar();
    expect(raizDe().querySelector('.barra .declarados__orden')).not.toBeNull();
    await page['quitarMarcadas']();
    await estabilizar();

    expect(raizDe().querySelector('.barra strong')?.textContent).toContain('Se quitó 1 dato');
    expect(raizDe().querySelector('.barra__chip--quitado')?.textContent?.trim()).toBe('Diabetes');
  });

  it('da de baja lo que cargó el dictado y vuelve la ficha atrás', async () => {
    servidor.ficha = ficha({ pesoKg: 70, version: 1 });
    page['refrescar']();
    await estabilizar();

    await dictar(
      dictado({
        pesoKg: 80,
        condiciones: ['DIABETES'],
        antecedentes: [{ tipo: AntecedenteResponseTipoEnum.ALERGIA, descripcion: 'Penicilina' }],
      }),
    );
    expect(servidor.ficha?.pesoKg).toBe(80);
    expect(servidor.antecedentes).toHaveLength(2);
    expect(botonDeshacer()?.textContent).toContain('Deshacer');

    await deshacer();

    expect(servidor.antecedentes).toHaveLength(0);
    expect(servidor.bajas.every((b) => b.motivo === MOTIVO_DICTADO_DESHECHO)).toBe(true);
    expect(servidor.ficha?.pesoKg).toBe(70);
    expect(botonDeshacer()).toBeNull();
  });

  it('deshace de a uno, del último al primero, hasta el estado inicial', async () => {
    await dictar(dictado({ condiciones: ['DIABETES'] }));
    await dictar(dictado({ condiciones: ['HIPERTENSION'] }));
    expect(botonDeshacer()?.textContent).toContain('2');

    await deshacer();
    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Diabetes']);
    expect(botonDeshacer()?.textContent).not.toContain('2');

    await deshacer();
    expect(servidor.antecedentes).toHaveLength(0);
    expect(botonDeshacer()).toBeNull();
  });

  it('vuelve las observaciones a como estaban', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'OTRO', descripcion: 'Derivado.' } as never);
    page['refrescar']();
    await estabilizar();

    await dictar(
      dictado({
        antecedentes: [{ tipo: AntecedenteResponseTipoEnum.OTRO, descripcion: '10 sesiones.' }],
      }),
    );
    expect(page['observacionActual']()).toBe('Derivado. 10 sesiones.');

    await deshacer();

    expect(page['observacionActual']()).toBe('Derivado.');
    expect(servidor.bajas.at(-1)?.motivo).toBe(MOTIVO_OBSERVACION_REEMPLAZADA);
  });

  it('lo que ya revisó un profesional queda, y lo avisa', async () => {
    const error = vi.spyOn(TestBed.inject(AvisosStore), 'error');
    await dictar(dictado({ condiciones: ['DIABETES'] }));
    servidor.revisados.add(servidor.antecedentes[0].id ?? 0);

    await deshacer();

    expect(servidor.antecedentes).toHaveLength(1);
    expect(error).toHaveBeenCalledWith('El dictado no se deshizo del todo', expect.anything());
    expect(botonDeshacer()).toBeNull();
  });

  function panel(): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('.declarados__orden');
  }

  function boton(texto: string): HTMLButtonElement {
    const encontrado = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === texto);
    if (!encontrado) {
      throw new Error(`No está el botón ${texto}`);
    }
    return encontrado;
  }

  async function ordenar(texto: string): Promise<void> {
    page['recibirOrden'](texto);
    await estabilizar();
  }

  it('borrar por voz muestra lo encontrado, quita lo confirmado y se puede deshacer', async () => {
    servidor.ficha = ficha({ pesoKg: 80, version: 1 });
    servidor.antecedentes.push({
      id: 1,
      tipo: 'MEDICO',
      descripcion: 'Diabetes',
      codigo: 'DIABETES',
    } as never);
    page['refrescar']();
    await estabilizar();

    await ordenar('Borrá la diabetes y el peso');
    expect(panel()?.textContent).toContain('Condición: Diabetes');
    expect(panel()?.textContent).toContain('Peso: 80 kg');
    expect(servidor.bajas).toEqual([]);

    boton('Quitar lo marcado').click();
    await estabilizar();

    expect(panel()).toBeNull();
    expect(servidor.bajas).toEqual([{ id: 1, motivo: MOTIVO_BORRADO_POR_VOZ }]);
    expect(servidor.ficha?.pesoKg).toBeUndefined();

    await deshacer();

    expect(servidor.antecedentes).toEqual([
      expect.objectContaining({ tipo: 'MEDICO', descripcion: 'Diabetes', codigo: 'DIABETES' }),
    ]);
    expect(servidor.ficha?.pesoKg).toBe(80);
    expect(botonDeshacer()).toBeNull();
  });

  it('dictar, borrar por voz y deshacer las dos cosas vuelve al estado inicial', async () => {
    await dictar(
      dictado({
        antecedentes: [{ tipo: AntecedenteResponseTipoEnum.ALERGIA, descripcion: 'Penicilina' }],
      }),
    );
    await ordenar('Sacá la alergia a la penicilina');
    boton('Quitar lo marcado').click();
    await estabilizar();
    expect(servidor.antecedentes).toHaveLength(0);

    await deshacer();
    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Penicilina']);

    await deshacer();
    expect(servidor.antecedentes).toHaveLength(0);
    expect(botonDeshacer()).toBeNull();
  });

  it('con dos parecidos no quita nada hasta elegir cuál', async () => {
    servidor.antecedentes.push(
      { id: 1, tipo: 'ALERGIA', descripcion: 'Penicilina' } as never,
      { id: 2, tipo: 'ALERGIA', descripcion: 'Polen' } as never,
    );
    page['refrescar']();
    await estabilizar();

    await ordenar('Sacá la alergia');
    expect(panel()?.textContent).toContain('marcá cuál quitar');
    expect(boton('Quitar lo marcado').disabled).toBe(true);

    const casillas = panel()?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [];
    casillas[1].click();
    await estabilizar();
    boton('Quitar lo marcado').click();
    await estabilizar();

    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Penicilina']);
  });

  it('cancelar no quita nada', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'MEDICO', descripcion: 'Artrosis' } as never);
    page['refrescar']();
    await estabilizar();

    await ordenar('Quitá la artrosis');
    boton('Cancelar').click();
    await estabilizar();

    expect(panel()).toBeNull();
    expect(servidor.bajas).toEqual([]);
  });

  it('borrar las observaciones por voz y deshacerlo', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'OTRO', descripcion: 'Derivado.' } as never);
    page['refrescar']();
    await estabilizar();

    await ordenar('Borrá las observaciones');
    boton('Quitar lo marcado').click();
    await estabilizar();
    expect(page['observacionActual']()).toBe('');

    await deshacer();
    expect(page['observacionActual']()).toBe('Derivado.');
  });

  it('"borrá lo último" deshace el último dictado, y sin dictados lo dice', async () => {
    const info = vi.spyOn(TestBed.inject(AvisosStore), 'info');
    await ordenar('Borrá lo último');
    expect(info).toHaveBeenCalledWith('No hay dictados para deshacer', expect.anything());

    await dictar(dictado({ condiciones: ['DIABETES'] }));
    await ordenar('Borrá lo último');
    expect(servidor.antecedentes).toHaveLength(0);
  });

  it('si no encuentra nada lo dice y no abre el panel', async () => {
    const error = vi.spyOn(TestBed.inject(AvisosStore), 'error');
    await ordenar('Sacá la hipertensión');
    expect(panel()).toBeNull();
    expect(error).toHaveBeenCalledWith('No encontré qué quitar', expect.anything());
  });
});

/** La pantalla de datos declarados: listas, altas, bajas, tildes, observaciones y archivos. */
describe('DatosDeclaradosPage', () => {
  let servidor: ServidorFalso;
  let fixture: ComponentFixture<DatosDeclaradosPage>;
  let page: DatosDeclaradosPage;

  async function montar(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [DatosDeclaradosPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: DatosDeclaradosApi, useValue: servidor.api },
        { provide: PersonasService, useValue: { verPersona: () => of(null) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DatosDeclaradosPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    page = fixture.componentInstance;
    await estabilizar();
  }

  async function estabilizar(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  function raiz(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function campo<T extends HTMLElement>(selector: string): T {
    const elemento = raiz().querySelector<T>(selector);
    if (!elemento) {
      throw new Error(`No está ${selector}`);
    }
    return elemento;
  }

  function escribir(selector: string, valor: string, evento = 'input'): void {
    const elemento = campo<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector);
    elemento.value = valor;
    elemento.dispatchEvent(new Event(evento));
  }

  function casilla(texto: string): HTMLInputElement {
    const etiqueta = Array.from(raiz().querySelectorAll('label')).find(
      (l) => l.textContent?.trim() === texto,
    );
    const entrada = etiqueta?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!entrada) {
      throw new Error(`No está la casilla ${texto}`);
    }
    return entrada;
  }

  beforeEach(() => {
    servidor = new ServidorFalso();
  });

  it('lista lo declarado con su detalle y quién lo cargó', async () => {
    servidor.antecedentes.push(
      {
        id: 1,
        tipo: 'QUIRURGICO',
        descripcion: 'Artroscopía',
        zona: 'Rodilla derecha',
        anio: 2019,
        cargadoPorNombre: 'Ana',
        registradoEn: '2026-11-14T12:00:00Z',
      } as never,
      {
        id: 2,
        tipo: 'ALERGIA',
        descripcion: 'Penicilina',
        revisadoEn: '2026-11-15T12:00:00Z',
        revisadoPorNombre: 'Dr. Pérez',
      } as never,
    );
    servidor.adjuntos.push({
      id: 3,
      categoria: 'ESTUDIO',
      nombreArchivo: 'rx.pdf',
      subidoEn: '2026-11-12T12:00:00Z',
    } as never);
    await montar();

    const texto = raiz().textContent ?? '';
    expect(texto).toContain('Artroscopía');
    expect(texto).toContain('(Rodilla derecha · 2019)');
    expect(texto).toContain('Revisado');
    expect(texto).toContain('rx.pdf');
    const fila = campo('.declarados__texto');
    expect(fila.title).toContain('Sin revisar · Ana');
    // Lo revisado no tiene "Quitar".
    expect(raiz().querySelector('[aria-label="Quitar Penicilina"]')).toBeNull();
  });

  it('sin descripción no agrega y lo dice; con descripción agrega la cirugía', async () => {
    await montar();

    campo<HTMLFormElement>('form.declarados__linea').dispatchEvent(new Event('submit'));
    await estabilizar();
    expect(raiz().textContent).toContain('Escribí lo que declara el paciente.');
    expect(servidor.antecedentes).toHaveLength(0);

    escribir('#declarados-tipo', 'QUIRURGICO', 'change');
    await estabilizar();
    escribir(
      '#declarados-zona',
      campo<HTMLSelectElement>('#declarados-zona').options[1].value,
      'change',
    );
    escribir('#declarados-descripcion', 'Menisco');
    await estabilizar();
    campo<HTMLFormElement>('form.declarados__linea').dispatchEvent(new Event('submit'));
    await estabilizar();

    expect(servidor.antecedentes).toHaveLength(1);
    expect(servidor.antecedentes[0]).toMatchObject({ tipo: 'QUIRURGICO', descripcion: 'Menisco' });
    expect(servidor.antecedentes[0].zona).toBeTruthy();
    expect(campo<HTMLInputElement>('#declarados-descripcion').value).toBe('');
  });

  it('"Quitar" da de baja con el motivo fijo', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'ALERGIA', descripcion: 'Polen' } as never);
    servidor.adjuntos.push({ id: 3, categoria: 'ESTUDIO', nombreArchivo: 'rx.pdf' } as never);
    await montar();

    campo<HTMLButtonElement>('[aria-label="Quitar Polen"]').click();
    campo<HTMLButtonElement>('[aria-label="Quitar rx.pdf"]').click();
    await estabilizar();

    expect(servidor.bajas).toEqual([
      { id: 1, motivo: MOTIVO_QUITADO },
      { id: 3, motivo: MOTIVO_QUITADO },
    ]);
    expect(raiz().textContent).toContain('Nada declarado todavía.');
  });

  it('tildar una enfermedad la declara y destildarla la da de baja', async () => {
    await montar();

    casilla('Diabetes').click();
    await estabilizar();
    expect(servidor.antecedentes[0]).toMatchObject({ tipo: 'MEDICO', codigo: 'DIABETES' });

    casilla('Diabetes').click();
    await estabilizar();
    expect(servidor.bajas).toEqual([{ id: 100, motivo: MOTIVO_DESTILDADO }]);
  });

  it('las condiciones típicas y "Otra" se cargan sin código y se destildan', async () => {
    await montar();

    casilla('Artrosis').click();
    await estabilizar();
    page['agregarOtraCondicion']('Migraña');
    page['agregarOtraCondicion']('migraña');
    await estabilizar();
    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Artrosis', 'Migraña']);

    casilla('Artrosis').click();
    await estabilizar();
    expect(servidor.bajas).toEqual([{ id: 100, motivo: MOTIVO_DESTILDADO }]);
  });

  it('las observaciones nuevas reemplazan a las anteriores al salir del campo', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'OTRO', descripcion: 'Derivado.' } as never);
    await montar();
    expect(campo<HTMLTextAreaElement>('#declarados-observaciones').value).toBe('Derivado.');

    escribir('#declarados-observaciones', 'Derivado por traumatólogo.', 'blur');
    await estabilizar();

    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Derivado por traumatólogo.']);
    expect(servidor.bajas).toEqual([{ id: 1, motivo: MOTIVO_OBSERVACION_REEMPLAZADA }]);
  });

  it('si no carga lo dice y deja reintentar', async () => {
    servidor.fallaAlLeer = new Error('caido');
    await montar();
    expect(raiz().textContent).toContain('No pudimos cargar los datos declarados');

    Array.from(raiz().querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Volver a intentar'))
      ?.click();
    await estabilizar();
    expect(raiz().textContent).toContain('Ficha de ingreso');
  });

  it('sin perfil de paciente manda a la ficha', async () => {
    servidor.fallaAlLeer = new AkineHttpError(
      409,
      { type: 'https://akine.app/problems/persona-sin-perfil-paciente', status: 409 },
      false,
    );
    await montar();
    expect(raiz().textContent).toContain('Esta persona no tiene perfil de paciente');
  });

  it('una ocupación nueva se agrega al catálogo y a la ficha', async () => {
    await montar();

    page['agregarOcupacion']('Kinesióloga');
    await estabilizar();

    expect(servidor.ocupacionesAgregadas).toEqual(['Kinesióloga']);
    expect(servidor.fichasGuardadas.at(-1)?.ocupacionId).toBe(7);
  });

  it('un archivo soltado se sube con la categoría elegida', async () => {
    await montar();
    escribir('#declarados-categoria', 'INFORME', 'change');
    const zona = campo('.declarados__soltar');

    const arrastre = new Event('dragover') as DragEvent;
    zona.dispatchEvent(arrastre);
    await estabilizar();
    expect(zona.classList).toContain('declarados__soltar--activo');

    const soltar = new Event('drop') as DragEvent & { dataTransfer: unknown };
    Object.defineProperty(soltar, 'dataTransfer', {
      value: { files: [new File(['%PDF'], 'informe.pdf', { type: 'application/pdf' })] },
    });
    zona.dispatchEvent(soltar);
    await estabilizar();

    expect(servidor.subidos).toEqual([{ nombre: 'informe.pdf', categoria: 'INFORME' }]);
    expect(zona.classList).not.toContain('declarados__soltar--activo');
  });

  it('"Ver" abre y cierra el visor del archivo', async () => {
    servidor.adjuntos.push({ id: 3, categoria: 'IMAGEN', nombreArchivo: 'foto.jpg' } as never);
    await montar();
    const ver = campo<HTMLButtonElement>('.declarados__ver');

    ver.click();
    await estabilizar();
    expect(ver.getAttribute('aria-expanded')).toBe('true');
    expect(page['descargaDe'](3)).toBeTypeOf('function');

    ver.click();
    await estabilizar();
    expect(ver.getAttribute('aria-expanded')).toBe('false');
  });

  it('un error del dictado se muestra como aviso', async () => {
    await montar();
    const error = vi.spyOn(TestBed.inject(AvisosStore), 'error');
    page['problemaDeDictado']('No se entendió');
    expect(error).toHaveBeenCalledWith('Dictado', { descripcion: 'No se entendió' });
  });
});

/**
 * Lo que el modelo y las reglas no dijeron igual (09/12/2026): no se escribe en la ficha hasta que
 * la persona lo resuelve en la barra, y resolverlo es parte del mismo dictado, así «Deshacer» lo revierte.
 */
describe('DatosDeclaradosPage: datos por confirmar', () => {
  let servidor: ServidorFalso;
  let fixture: ComponentFixture<DatosDeclaradosPage>;
  let page: DatosDeclaradosPage;

  const ACTIVIDAD: DudaDeDictado = {
    clave: 'actividad',
    campo: 'actividad',
    texto: 'Actividad física: Regular',
    valor: FichaDeIngresoRequestActividadEnum.REGULAR,
    origen: 'reglas',
  };
  const HIPERTENSION: DudaDeDictado = {
    clave: 'condicion:HIPERTENSION',
    campo: 'condicion',
    texto: 'Condición: Hipertensión',
    valor: 'HIPERTENSION',
    origen: 'reglas',
  };

  function entendido(parte: Partial<DictadoEntendido>): DictadoEntendido {
    return {
      directo: dictado({}),
      porConfirmar: [],
      observaciones: [],
      quitar: [],
      via: 'ia',
      sinIa: false,
      ...parte,
    };
  }

  beforeEach(async () => {
    servidor = new ServidorFalso();
    await TestBed.configureTestingModule({
      imports: [DatosDeclaradosPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: DatosDeclaradosApi, useValue: servidor.api },
        { provide: PersonasService, useValue: { verPersona: () => of(null) } },
        { provide: DictadoStore, useValue: dictadoDisponible() },
      ],
    }).compileComponents();
    // El guardado de la ficha tarda un poco, como el de verdad: la ficha ve «guardando» y después «listo».
    const guardar = servidor.api.declararFicha!;
    servidor.api.declararFicha = (...args: Parameters<typeof guardar>) =>
      guardar(...args).pipe(delay(1));
    fixture = TestBed.createComponent(DatosDeclaradosPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    page = fixture.componentInstance;
    await estabilizar();
  });

  async function estabilizar(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((listo) => setTimeout(listo, 5));
    }
  }

  function raiz(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  async function dictar(parte: Partial<DictadoEntendido>): Promise<void> {
    await page['cargarDictado'](entendido(parte));
    await estabilizar();
  }

  async function resolver(clave: string, eleccion: 'aceptar' | 'descartar') {
    await page['resolverDuda']({ clave, eleccion });
    await estabilizar();
  }

  const chips = () =>
    Array.from(raiz().querySelectorAll('.barra__chip')).map((c) => c.textContent?.trim());
  const marcas = () => raiz().querySelectorAll('.ficha__marca').length;
  const ultimaFicha = () => servidor.fichasGuardadas.at(-1);

  it('carga directo lo que coincide y suma las observaciones del modelo al cuadro', async () => {
    await dictar({
      directo: dictado({ pesoKg: 70, condiciones: ['DIABETES'] }),
      observaciones: ['Le duele la rodilla al subir escaleras'],
    });

    expect(ultimaFicha()?.pesoKg).toBe(70);
    expect(servidor.antecedentes.map((a) => [a.tipo, a.descripcion, a.codigo])).toEqual([
      ['MEDICO', 'Diabetes', 'DIABETES'],
      ['OTRO', 'Le duele la rodilla al subir escaleras', undefined],
    ]);
    expect(chips()).toContain('70 kg');
    expect(raiz().querySelector('.barra__pendientes')).toBeNull();
  });

  it('lo por confirmar no se escribe: queda un chip, un panel y una marca en cada campo', async () => {
    await dictar({
      directo: dictado({ pesoKg: 70 }),
      porConfirmar: [ACTIVIDAD, HIPERTENSION],
    });

    expect(ultimaFicha()?.actividad).toBeUndefined();
    expect(servidor.antecedentes).toEqual([]);
    expect(chips()).toEqual(['70 kg', '2 por confirmar']);
    expect(raiz().querySelectorAll('.barra__pendiente')).toHaveLength(2);
    expect(marcas()).toBe(2);
    expect(raiz().querySelector('.barra__deshacer')).not.toBeNull();
  });

  it('aceptar una duda la carga como parte del dictado y actualiza chips y marcas', async () => {
    await dictar({ directo: dictado({ pesoKg: 70 }), porConfirmar: [ACTIVIDAD, HIPERTENSION] });

    await resolver('actividad', 'aceptar');

    expect(ultimaFicha()?.actividad).toBe('REGULAR');
    expect(ultimaFicha()?.pesoKg).toBe(70);
    expect(chips()).toEqual(['70 kg', 'Regular', '1 por confirmar']);
    expect(marcas()).toBe(1);
    expect(page['dictadosDeshacibles']()).toBe(1);
  });

  it('aceptar carga la condición con su código y descartar no carga nada', async () => {
    await dictar({ porConfirmar: [HIPERTENSION] });
    await resolver('condicion:HIPERTENSION', 'aceptar');
    expect(servidor.antecedentes.map((a) => [a.descripcion, a.codigo])).toEqual([
      ['Hipertensión', 'HIPERTENSION'],
    ]);
    expect(raiz().querySelector('.barra__pendientes')).toBeNull();

    await dictar({ porConfirmar: [ACTIVIDAD] });
    await resolver('actividad', 'descartar');
    expect(ultimaFicha()?.actividad).toBeUndefined();
    expect(servidor.antecedentes).toHaveLength(1);
  });

  it('si todo lo dudoso se descarta y no había nada más, la barra vuelve a reposo sin nada que deshacer', async () => {
    await dictar({ porConfirmar: [HIPERTENSION] });
    expect(raiz().querySelector('.barra')?.getAttribute('data-paso')).toBe('resultado');
    expect(page['dictadosDeshacibles']()).toBe(1);

    await resolver('condicion:HIPERTENSION', 'descartar');

    expect(raiz().querySelector('.barra')?.getAttribute('data-paso')).toBe('reposo');
    expect(page['dictadosDeshacibles']()).toBe(0);
    expect(raiz().querySelector('.barra__deshacer')).toBeNull();
  });

  it('«Listo» con pendientes los descarta y lo avisa en una línea', async () => {
    const aviso = vi.spyOn(TestBed.inject(AvisosStore), 'info');
    await dictar({ directo: dictado({ pesoKg: 70 }), porConfirmar: [ACTIVIDAD, HIPERTENSION] });

    page['cerrarResultado']();
    await estabilizar();

    expect(aviso).toHaveBeenCalledWith('Quedaron 2 datos sin cargar', expect.anything());
    expect(raiz().querySelector('.barra__pendientes')).toBeNull();
    expect(marcas()).toBe(0);
    expect(ultimaFicha()?.actividad).toBeUndefined();
    expect(servidor.antecedentes).toEqual([]);
  });

  it('«Listo» sin pendientes no avisa nada', async () => {
    const aviso = vi.spyOn(TestBed.inject(AvisosStore), 'info');
    await dictar({ directo: dictado({ pesoKg: 70 }) });
    page['cerrarResultado']();
    expect(aviso).not.toHaveBeenCalled();
  });

  it('«Deshacer» deshace todo el dictado, lo ya resuelto y lo pendiente', async () => {
    await dictar({ directo: dictado({ pesoKg: 70 }), porConfirmar: [ACTIVIDAD, HIPERTENSION] });
    await resolver('condicion:HIPERTENSION', 'aceptar');
    const creado = servidor.antecedentes[0].id;

    await page['deshacerDictado']();
    await estabilizar();

    expect(servidor.bajas.map((b) => b.id)).toEqual([creado]);
    expect(ultimaFicha()?.pesoKg).toBeUndefined();
    expect(page['pendientes']()).toEqual([]);
    expect(raiz().querySelector('.barra__pendientes')).toBeNull();
    expect(page['dictadosDeshacibles']()).toBe(0);
  });

  it('un dictado nuevo deja atrás las dudas del anterior sin cargarlas', async () => {
    await dictar({ porConfirmar: [HIPERTENSION] });
    await dictar({ directo: dictado({ pesoKg: 80 }) });

    expect(servidor.antecedentes).toEqual([]);
    expect(chips()).toEqual(['80 kg']);
    // El paso vacío del primero no queda en la pila.
    expect(page['dictadosDeshacibles']()).toBe(1);
  });

  describe('condiciones negadas («no es hipertenso»)', () => {
    async function marcar(codigo: string, nombre: string): Promise<number> {
      const marcada = await firstValueFrom(
        servidor.api.declararAntecedente!(PERSONA, 'MEDICO', nombre, null, { codigo }),
      );
      page['refrescar']();
      await estabilizar();
      return marcada.id!;
    }

    it('la marcada se desmarca sin preguntar y aparece en la barra como quitada', async () => {
      const id = await marcar('HIPERTENSION', 'Hipertensión');

      await dictar({ directo: dictado({ pesoKg: 70 }), quitar: ['HIPERTENSION'] });

      expect(servidor.bajas).toEqual([{ id, motivo: MOTIVO_NEGADO_EN_DICTADO }]);
      expect(servidor.antecedentes).toEqual([]);
      expect(raiz().querySelector('.barra__titulo')?.textContent?.trim()).toBe(
        'Se cargó 1 dato y se quitó 1 dato',
      );
      expect(raiz().querySelector('.barra__chip--quitado')?.textContent).toContain('Hipertensión');
      expect(raiz().querySelector('.barra__pendientes')).toBeNull();
    });

    it('solo lo negado también se muestra: «Se quitó 1 dato»', async () => {
      await marcar('HIPERTENSION', 'Hipertensión');

      await dictar({ quitar: ['HIPERTENSION'] });

      expect(raiz().querySelector('.barra__titulo')?.textContent?.trim()).toBe('Se quitó 1 dato');
      expect(page['dictadosDeshacibles']()).toBe(1);
    });

    it('si no estaba marcada no pasa nada: ni observación, ni aviso, ni paso para deshacer', async () => {
      const error = vi.spyOn(TestBed.inject(AvisosStore), 'error');
      const info = vi.spyOn(TestBed.inject(AvisosStore), 'info');

      await dictar({ quitar: ['HIPERTENSION'] });

      expect(servidor.bajas).toEqual([]);
      expect(servidor.antecedentes).toEqual([]);
      expect(error).not.toHaveBeenCalled();
      expect(info).not.toHaveBeenCalled();
      expect(page['dictadosDeshacibles']()).toBe(0);
      expect(raiz().querySelector('.barra')?.getAttribute('data-paso')).toBe('reposo');
    });

    it('«Deshacer» la vuelve a marcar, con su código', async () => {
      await marcar('HIPERTENSION', 'Hipertensión');
      await dictar({ directo: dictado({ pesoKg: 70 }), quitar: ['HIPERTENSION'] });

      await page['deshacerDictado']();
      await estabilizar();

      expect(servidor.antecedentes.map((a) => [a.descripcion, a.codigo])).toEqual([
        ['Hipertensión', 'HIPERTENSION'],
      ]);
      expect(ultimaFicha()?.pesoKg).toBeUndefined();
      expect(page['dictadosDeshacibles']()).toBe(0);
    });

    it('la revisada por un profesional no se toca', async () => {
      const id = await marcar('HIPERTENSION', 'Hipertensión');
      servidor.antecedentes = servidor.antecedentes.map((a) =>
        a.id === id ? { ...a, revisadoEn: '2026-12-01T12:00:00Z' } : a,
      );
      page['refrescar']();
      await estabilizar();

      await dictar({ quitar: ['HIPERTENSION'] });

      expect(servidor.bajas).toEqual([]);
    });
  });

  it('la caída a solo reglas se avisa en una línea neutra, y nada más', async () => {
    await dictar({ directo: dictado({ pesoKg: 70 }), via: 'reglas', sinIa: true });
    expect(raiz().querySelector('.barra__aviso')?.textContent).toContain('sin la IA');

    await dictar({ directo: dictado({ pesoKg: 71 }), via: 'reglas', sinIa: false });
    expect(raiz().querySelector('.barra__aviso')).toBeNull();
  });
});

describe('ordenDeLectura', () => {
  it('ordena por filas de arriba hacia abajo y en cada fila de izquierda a derecha', () => {
    expect(
      ordenDeLectura([
        { clave: 'peso', arriba: 240, izquierda: 20 },
        { clave: 'cond:DIABETES', arriba: 200, izquierda: 600 },
        { clave: 'ocupacion', arriba: 180, izquierda: 20 },
        { clave: 'altura', arriba: 242, izquierda: 180 },
        { clave: 'cond:ARTROSIS', arriba: 236, izquierda: 760 },
        { clave: 'obs', arriba: 640, izquierda: 20 },
      ]),
    ).toEqual(['ocupacion', 'cond:DIABETES', 'peso', 'altura', 'cond:ARTROSIS', 'obs']);
  });
});
