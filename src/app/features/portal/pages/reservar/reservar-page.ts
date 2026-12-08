import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { PortalDelPacienteService } from '../../../../api/generated/api/portal-del-paciente.service';
import { PortalHorarioResponse } from '../../../../api/generated/model/portal-horario-response';
import { PortalOfertaResponse } from '../../../../api/generated/model/portal-oferta-response';
import { PortalTurnoResponse } from '../../../../api/generated/model/portal-turno-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { Icono } from '../../../../shared/components/icono/icono';
import { TarjetaDeTurno } from '../../components/tarjeta-de-turno/tarjeta-de-turno';
import { diaDeLaSede, fechaCorta, fechaLarga, hora } from '../../models/fechas';
import { mensajeDelPortal } from '../../models/portal-errors';
import { PortalStore } from '../../portal.store';

type Franja = 'TODAS' | 'MANANA' | 'TARDE';

const DIAS_POR_PAGINA = 5;

/** Con esta cantidad de prácticas o más aparece el buscador. */
const PRACTICAS_PARA_BUSCAR = 5;

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Mañana hasta las 13 h de la sede; el resto, tarde. `hora` viene como "HH:mm". */
function franjaDe(hora: string): Franja {
  return Number(hora.slice(0, 2)) < 13 ? 'MANANA' : 'TARDE';
}

interface Dia {
  readonly dia: string;
  readonly etiqueta: string;
  readonly semana: string;
  readonly numero: string;
  readonly horarios: readonly PortalHorarioResponse[];
}

/**
 * Reservar en una pantalla y tres pasos: práctica, día y horario. Los horarios vienen del mismo
 * motor que usa recepción, ya recortados a la ventana del centro.
 */
@Component({
  selector: 'app-portal-reservar',
  imports: [RouterLink, Icono, TarjetaDeTurno],
  templateUrl: './reservar-page.html',
  styleUrls: ['../portal-pagina.css', './reservar-page.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReservarPage implements OnInit {
  private readonly api = inject(PortalDelPacienteService);
  private readonly store = inject(PortalStore);

  protected readonly ofertas = signal<PortalOfertaResponse[]>([]);
  protected readonly oferta = signal<PortalOfertaResponse | null>(null);

  /** Filtros del paso de práctica: sede (`null` = todas) y texto de la práctica. */
  protected readonly sede = signal<number | null>(null);
  protected readonly busqueda = signal('');
  protected readonly sedes = computed(() => {
    const vistas = new Map<number, string>();
    for (const o of this.ofertas()) {
      if (o.consultorioId != null) vistas.set(o.consultorioId, o.consultorioNombre ?? '');
    }
    return [...vistas.entries()].map(([id, nombre]) => ({ id, nombre }));
  });
  protected readonly ofertasFiltradas = computed(() => {
    const sede = this.sede();
    const texto = sinTildes(this.busqueda().trim());
    return this.ofertas().filter(
      (o) =>
        (sede === null || o.consultorioId === sede) &&
        (texto === '' || sinTildes(o.nombre ?? '').includes(texto)),
    );
  });
  protected readonly horarios = signal<PortalHorarioResponse[]>([]);
  protected readonly dia = signal<string | null>(null);
  protected readonly horario = signal<PortalHorarioResponse | null>(null);
  protected readonly reservado = signal<PortalTurnoResponse | null>(null);

  protected readonly cargando = signal(true);
  protected readonly buscando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Una clave por intento de confirmación: el reintento por red devuelve el mismo turno. */
  private clave: string | null = null;

  /** Filtros del paso de horario: franja del día y profesional (`null` = cualquiera). */
  protected readonly franja = signal<Franja>('TODAS');
  protected readonly profesional = signal<number | null>(null);
  /** Página de la grilla de días: se ven {@link DIAS_POR_PAGINA} a la vez, sin desplazamiento. */
  protected readonly pagina = signal(0);

  /** Los profesionales que atienden esta práctica en la ventana, para el filtro. */
  protected readonly profesionales = computed(() => {
    const vistos = new Map<number, string>();
    for (const h of this.horarios()) {
      if (h.profesionalId != null && h.profesionalNombre) {
        vistos.set(h.profesionalId, h.profesionalNombre);
      }
    }
    return [...vistos.entries()].map(([id, nombre]) => ({ id, nombre }));
  });

  private readonly filtrados = computed(() => {
    const franja = this.franja();
    const profesional = this.profesional();
    return this.horarios().filter(
      (h) =>
        (profesional === null || h.profesionalId === profesional) &&
        (franja === 'TODAS' || franjaDe(this.hora(h)) === franja),
    );
  });

  protected readonly dias = computed<Dia[]>(() => {
    const zona = this.oferta()?.timezone ?? 'America/Argentina/Cordoba';
    const porDia = new Map<string, PortalHorarioResponse[]>();
    for (const h of this.filtrados()) {
      if (!h.desde) continue;
      const d = diaDeLaSede(h.desde, zona);
      porDia.set(d, [...(porDia.get(d) ?? []), h]);
    }
    return [...porDia.entries()].map(([dia, horarios]) => ({
      dia,
      etiqueta: fechaLarga(dia),
      ...fechaCorta(dia),
      horarios,
    }));
  });
  protected readonly paginas = computed(() =>
    Math.max(1, Math.ceil(this.dias().length / DIAS_POR_PAGINA)),
  );
  protected readonly diasVisibles = computed(() =>
    this.dias().slice(this.pagina() * DIAS_POR_PAGINA, (this.pagina() + 1) * DIAS_POR_PAGINA),
  );
  protected readonly horariosDelDia = computed(
    () => this.dias().find((d) => d.dia === this.dia())?.horarios ?? [],
  );

  protected readonly conBuscador = computed(() => this.ofertas().length >= PRACTICAS_PARA_BUSCAR);

  protected elegirSede(sede: number | null): void {
    this.sede.set(sede);
  }

  protected elegirFranja(franja: Franja): void {
    this.franja.set(franja);
    this.reubicarDia();
  }

  protected elegirProfesional(valor: string): void {
    this.profesional.set(valor === '' ? null : Number(valor));
    this.reubicarDia();
  }

  protected moverPagina(delta: number): void {
    this.pagina.set(Math.min(this.paginas() - 1, Math.max(0, this.pagina() + delta)));
  }

  /** Tras filtrar: si el día elegido quedó sin horarios, pasa al primero que tenga. */
  private reubicarDia(): void {
    this.horario.set(null);
    const dias = this.dias();
    if (!dias.some((d) => d.dia === this.dia())) {
      this.dia.set(dias[0]?.dia ?? null);
    }
    const indice = Math.max(
      0,
      dias.findIndex((d) => d.dia === this.dia()),
    );
    this.pagina.set(Math.floor(indice / DIAS_POR_PAGINA));
  }

  ngOnInit(): void {
    this.cargarOfertas();
  }

  protected hora(h: PortalHorarioResponse): string {
    return hora(h.desde, this.oferta()?.timezone);
  }

  protected async elegirOferta(oferta: PortalOfertaResponse): Promise<void> {
    this.oferta.set(oferta);
    this.dia.set(null);
    this.horario.set(null);
    this.profesional.set(null);
    this.franja.set('TODAS');
    this.pagina.set(0);
    await this.buscarHorarios();
  }

  protected elegirDia(dia: string): void {
    this.dia.set(dia);
    this.horario.set(null);
  }

  protected elegirHorario(h: PortalHorarioResponse): void {
    this.horario.set(h);
    this.clave = null;
  }

  protected async confirmar(): Promise<void> {
    const oferta = this.oferta();
    const h = this.horario();
    if (!oferta?.ofertaId || !h?.desde || this.enviando()) {
      return;
    }
    this.enviando.set(true);
    this.error.set(null);
    this.clave ??= crypto.randomUUID();
    try {
      const turno = await firstValueFrom(
        this.api.reservarTurnoDelPortal({
          idempotencyKey: this.clave,
          portalReservaRequest: {
            ofertaId: oferta.ofertaId,
            inicio: h.desde,
            profesionalId: h.profesionalId,
          },
        }),
      );
      this.reservado.set(turno);
      this.store.cargar();
    } catch (error) {
      this.error.set(mensajeDelPortal(error));
      if (
        error instanceof AkineHttpError &&
        ['slot-no-disponible', 'slot-completo', 'recurso-ocupado'].includes(error.problemType ?? '')
      ) {
        this.horario.set(null);
        this.clave = null;
        await this.buscarHorarios();
      }
    } finally {
      this.enviando.set(false);
    }
  }

  private async cargarOfertas(): Promise<void> {
    try {
      const ofertas = await firstValueFrom(this.api.listarOfertasDelPortal());
      this.ofertas.set(ofertas);
      if (ofertas.length === 1) {
        await this.elegirOferta(ofertas[0]);
      }
    } catch (error) {
      this.error.set(mensajeDelPortal(error));
    } finally {
      this.cargando.set(false);
    }
  }

  private async buscarHorarios(): Promise<void> {
    const oferta = this.oferta();
    if (!oferta?.ofertaId) return;
    this.buscando.set(true);
    try {
      this.horarios.set(
        await firstValueFrom(
          this.api.buscarDisponibilidadDelPortal({
            portalDisponibilidadRequest: { ofertaId: oferta.ofertaId },
          }),
        ),
      );
      const primero = this.dias()[0]?.dia ?? null;
      if (!this.dia() || !this.dias().some((d) => d.dia === this.dia())) {
        this.dia.set(primero);
      }
    } catch (error) {
      this.error.set(mensajeDelPortal(error));
    } finally {
      this.buscando.set(false);
    }
  }
}
