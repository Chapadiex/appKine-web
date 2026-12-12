import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

import {
  AbrirCasoClinicoRequestLateralidadEnum,
  AbrirCasoClinicoRequestZonaEnum,
} from '../../../../api/generated/model/abrir-caso-clinico-request';
import { CasoClinico } from '../../../../api/generated/model/caso-clinico';
import { CasoProfesional } from '../../../../api/generated/model/caso-profesional';
import { IntegranteDelEquipoRolEnum } from '../../../../api/generated/model/integrante-del-equipo';
import { OfertaResponse } from '../../../../api/generated/model/oferta-response';
import { ProfesionalHabilitado } from '../../../../api/generated/model/profesional-habilitado';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import {
  ESTADOS_DE_CASO,
  LADOS_DEL_CASO,
  ROLES_EN_CASO,
  ZONAS_DEL_CASO,
  esVigente,
  zonaDelCaso,
  zonaTieneLado,
} from '../../models/etiquetas-de-casos';
import { filtrarPorBusqueda } from '../../../../shared/utils/busqueda-local';
import { fechaYHora, rotulo } from '../../models/etiquetas-de-historia';
import { SedeClinicaApi, ofertaElegible } from '../../services/sede-clinica-api';
import { VisitaClinica } from '../../services/visita-clinica';
import { CasosApi } from '../casos-api';
import { ErrorCaso, traducirErrorCaso } from '../casos-errors';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Icono } from '../../../../shared/components/icono/icono';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { conOrigen } from '../../../../shared/navegacion/origen';

/** Que casos muestra el listado: el filtro "Mostrar" de la toolbar. */
type FiltroDeEstado = 'TODOS' | 'ACTIVOS' | 'CERRADOS';

/**
 * Los casos de una Historia Clinica y el alta compacta (D-b, RF-M10-001/002).
 *
 * <p>HC ≠ Caso: la historia es de la persona y un caso es UN problema terapeutico dentro de ella.
 * Por eso esta seccion vive en la pantalla de la historia, pero cada caso se abre en su propia
 * pantalla. Activos primero y despues los cerrados: un caso cerrado no se borra, se sigue leyendo.
 *
 * <p>El alta pide lo minimo que el contrato exige —oferta y diagnostico presuntivo— y, opcional, el
 * objetivo y el profesional responsable. Las ofertas y los profesionales salen de la sede: nadie
 * escribe un identificador.
 */
@Component({
  selector: 'app-casos-de-la-historia',
  imports: [
    Alerta,
    Ayuda,
    ColumnaOrdenable,
    EstadoVacio,
    Filtros,
    Icono,
    PanelLateral,
    PieDeTabla,
    RouterLink,
  ],
  templateUrl: './casos-de-la-historia.html',
  styleUrl: '../../pages/historia-clinica/historia-clinica.css',
})
export class CasosDeLaHistoria {
  private readonly api = inject(CasosApi);
  private readonly avisos = inject(AvisosStore);
  private readonly sede = inject(SedeClinicaApi);
  private readonly contexto = inject(TenantContextStore);
  private readonly router = inject(Router);
  protected readonly visita = inject(VisitaClinica);
  /** Los casos abren su página con «Volver a la Historia clínica». */
  protected origen(): ReturnType<typeof conOrigen> {
    return conOrigen('Volver a la Historia clínica', this.visita.rutaHistoria());
  }

  readonly historiaClinicaId = input.required<number>();
  /** Se abrio un caso: la historia relee lo que depende de los casos (el filtro del timeline). */
  readonly cambiaron = output<void>();

  protected readonly fechaYHora = fechaYHora;
  protected readonly zonaDelCaso = zonaDelCaso;
  protected readonly zonas = Object.entries(ZONAS_DEL_CASO) as [string, string][];
  protected readonly ladosDelCaso = Object.entries(LADOS_DEL_CASO) as [string, string][];

  protected readonly casos = signal<readonly CasoClinico[]>([]);
  protected readonly cargando = signal(true);
  protected readonly error = signal<ErrorCaso | null>(null);
  private readonly ofertas = signal<readonly OfertaResponse[]>([]);
  protected readonly profesionales = signal<readonly ProfesionalHabilitado[]>([]);

  // --- Listado (UX-14) ----------------------------------------------------------------
  protected readonly busqueda = signal('');
  protected readonly filtroEstado = signal<FiltroDeEstado>('TODOS');
  /** Cuantos filtros del embudo estan fuera de su valor por defecto: el boton los cuenta. */
  protected readonly filtrosAvanzadosActivos = computed(() =>
    Number(this.filtroEstado() !== 'TODOS'),
  );

  /** Activos primero y despues los cerrados, acotados por la busqueda y el estado. */
  protected readonly visibles = computed(() => {
    const estado = this.filtroEstado();
    const porEstado = this.casos().filter(
      (caso) => estado === 'TODOS' || (estado === 'CERRADOS') === (caso.estado === 'CERRADO'),
    );
    // Busca por todo lo que muestra la fila: caso y actividad, diagnostico, equipo, fechas y estado.
    const lista = filtrarPorBusqueda(porEstado, this.busqueda(), (caso) => [
      `Caso ${caso.numeroCaso ?? ''} ${this.nombreDeOferta(caso)}`,
      zonaDelCaso(caso),
      caso.diagnosticoPresuntivo,
      caso.estado === 'CERRADO' ? '—' : this.equipoDe(caso),
      fechaYHora(caso.abiertoEn),
      caso.cerradoEn ? fechaYHora(caso.cerradoEn) : '—',
      this.estadoDe(caso),
    ]);
    return [
      ...lista.filter((c) => c.estado !== 'CERRADO'),
      ...lista.filter((c) => c.estado === 'CERRADO'),
    ];
  });

  protected readonly tabla = tablaLocal(this.visibles, {
    columnas: {
      caso: (caso) => caso.numeroCaso,
      zona: (caso) => zonaDelCaso(caso),
      diagnostico: (caso) => caso.diagnosticoPresuntivo,
      abierto: (caso) => caso.abiertoEn,
      cerrado: (caso) => caso.cerradoEn,
      estado: (caso) => this.estadoDe(caso),
    },
  });

  protected readonly elegibles = computed(() => this.ofertas().filter(ofertaElegible));

  // --- Alta ---------------------------------------------------------------------------
  /** El panel lateral del alta esta abierto. */
  protected readonly dandoDeAlta = signal(false);
  protected readonly ofertaId = signal<number | null>(null);
  protected readonly diagnostico = signal('');
  protected readonly objetivo = signal('');
  /** Zona obligatoria en un caso nuevo (D2); el lado, solo si la zona lo tiene. */
  protected readonly zona = signal('');
  protected readonly lado = signal('');
  protected readonly zonaConLado = computed(() => zonaTieneLado(this.zona()));
  protected readonly responsableId = signal<number | null>(null);
  protected readonly intento = signal(false);
  protected readonly guardando = signal(false);
  protected readonly errorDeAlta = signal<ErrorCaso | null>(null);
  /** Los casos que el backend nombro como posibles duplicados: se ofrecen para abrirlos. */
  protected readonly candidatos = signal<readonly CasoClinico[]>([]);

  protected readonly faltaOferta = computed(() => this.ofertaId() === null);
  protected readonly faltaDiagnostico = computed(() => this.diagnostico().trim() === '');
  protected readonly faltaZona = computed(() => this.zona() === '');

  private pedido: Subscription | null = null;
  private pedidoDeProfesionales: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.pedido?.unsubscribe();
      this.pedidoDeProfesionales?.unsubscribe();
    });

    effect(() => {
      const historia = this.historiaClinicaId();
      this.visita.motivo();
      this.contexto.contextEpoch();
      untracked(() => this.cargar(historia));
    });

    effect(() => {
      const consultorioId = this.contexto.consultorioId();
      untracked(() => {
        this.ofertas.set([]);
        if (consultorioId !== null) {
          this.sede.ofertas$(consultorioId).subscribe((lista) => this.ofertas.set(lista));
        }
      });
    });
  }

  /**
   * El nombre lo trae el caso desde 0.107.0 (`appKine-api` #132), resuelto contra la sede de la
   * oferta: sirve tambien para un caso de otra sede, que el listado de esta no conoce.
   */
  protected nombreDeOferta(caso: CasoClinico): string {
    if (caso.ofertaNombre) return caso.ofertaNombre;
    return caso.ofertaId === undefined ? 'Sin actividad' : `Actividad #${caso.ofertaId}`;
  }

  protected estadoDe(caso: CasoClinico): string {
    return rotulo(ESTADOS_DE_CASO, caso.estado);
  }

  protected equipoDe(caso: CasoClinico): string {
    const vigentes = (caso.equipo ?? []).filter(esVigente);
    if (vigentes.length === 0) return 'Sin equipo asignado';
    return vigentes.map((m) => `${this.nombreDe(m)} (${rotulo(ROLES_EN_CASO, m.rol)})`).join(', ');
  }

  protected elegirOferta(valor: string): void {
    const ofertaId = valor === '' ? null : Number(valor);
    this.ofertaId.set(ofertaId);
    this.responsableId.set(null);
    this.profesionales.set([]);
    const consultorioId = this.contexto.consultorioId();
    if (ofertaId === null || consultorioId === null) return;
    this.pedidoDeProfesionales?.unsubscribe();
    this.pedidoDeProfesionales = this.sede
      .profesionales$(consultorioId, ofertaId)
      .subscribe((lista) => this.profesionales.set(lista.filter((p) => !p.deletedAt)));
  }

  protected elegirZona(valor: string): void {
    this.zona.set(valor);
    if (!zonaTieneLado(valor)) this.lado.set(valor === '' ? '' : 'NO_APLICA');
    else if (this.lado() === 'NO_APLICA') this.lado.set('');
  }

  protected elegirResponsable(valor: string): void {
    this.responsableId.set(valor === '' ? null : Number(valor));
  }

  /** Cierra el panel del alta. Lo escrito queda: volver a abrirlo no obliga a cargarlo de nuevo. */
  protected cerrarAlta(): void {
    this.dandoDeAlta.set(false);
    this.errorDeAlta.set(null);
  }

  protected abrir(confirmaPosibleDuplicado: boolean): void {
    this.intento.set(true);
    const ofertaId = this.ofertaId();
    if (ofertaId === null || this.faltaDiagnostico() || this.faltaZona()) return;

    const objetivo = this.objetivo().trim();
    const responsable = this.responsableId();
    const lado = this.lado();
    this.guardando.set(true);
    this.errorDeAlta.set(null);
    this.api
      .abrir(
        this.historiaClinicaId(),
        {
          ofertaId,
          diagnosticoPresuntivo: this.diagnostico().trim(),
          zona: this.zona() as AbrirCasoClinicoRequestZonaEnum,
          ...(lado === '' ? {} : { lateralidad: lado as AbrirCasoClinicoRequestLateralidadEnum }),
          ...(objetivo === '' ? {} : { objetivoTerapeutico: objetivo }),
          ...(responsable === null
            ? {}
            : {
                equipo: [
                  {
                    profesionalMembershipId: responsable,
                    rol: IntegranteDelEquipoRolEnum.RESPONSABLE,
                  },
                ],
              }),
          ...(confirmaPosibleDuplicado ? { confirmaPosibleDuplicado: true } : {}),
        },
        this.visita.motivo(),
      )
      .subscribe({
        next: (caso) => {
          this.guardando.set(false);
          this.cambiaron.emit();
          // El aviso vive en el shell: sobrevive a la navegacion al caso (UX-12).
          this.avisos.exito('Caso abierto', {
            ...(caso.numeroCaso === undefined ? {} : { descripcion: `Caso ${caso.numeroCaso}` }),
          });
          if (caso.id !== undefined) {
            this.router.navigateByUrl(this.visita.rutaCaso(caso.id));
          }
        },
        error: (error: unknown) => {
          this.guardando.set(false);
          const traducido = traducirErrorCaso(error);
          this.errorDeAlta.set(traducido);
          this.candidatos.set(
            traducido.causa === 'posible-duplicado' ? this.candidatosDe(error) : [],
          );
        },
      });
  }

  protected reintentar(): void {
    this.cargar(this.historiaClinicaId());
  }

  protected limpiarFiltros(): void {
    this.busqueda.set('');
    this.filtroEstado.set('TODOS');
  }

  private cargar(historiaClinicaId: number): void {
    this.cargando.set(true);
    this.error.set(null);
    this.pedido?.unsubscribe();
    this.pedido = this.api.listar(historiaClinicaId, this.visita.motivo()).subscribe({
      next: (casos) => {
        this.casos.set(casos);
        this.cargando.set(false);
      },
      error: (error: unknown) => {
        this.casos.set([]);
        this.cargando.set(false);
        this.error.set(traducirErrorCaso(error));
      },
    });
  }

  /**
   * El nombre viene en el integrante desde 0.107.0, resuelto por la membership en la organizacion:
   * sirve aunque el profesional ya no este habilitado. Antes se pedian las habilitaciones de cada
   * oferta solo para esto.
   */
  private nombreDe(integrante: CasoProfesional): string {
    if (integrante.profesionalNombre) return integrante.profesionalNombre;
    const id = integrante.profesionalMembershipId;
    return id === undefined ? 'Profesional sin identificar' : `Profesional #${id}`;
  }

  private candidatosDe(error: unknown): readonly CasoClinico[] {
    const ids = error instanceof AkineHttpError ? error.extension('candidatos') : undefined;
    if (!Array.isArray(ids)) return [];
    return this.casos().filter((c) => c.id !== undefined && ids.includes(c.id));
  }
}
