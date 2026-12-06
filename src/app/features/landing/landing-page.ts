import { DOCUMENT } from '@angular/common';
import { HttpContext } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { PagosService } from '../../api/generated/api/pagos.service';
import { PreciosVigentesResponse } from '../../api/generated/model/precios-vigentes-response';
import { SIN_AVISO_DE_SERVICIO } from '../../core/interceptors/error.interceptor';
import { RUTA_LOGIN } from '../../core/models/rutas';
import { Icono, NombreDeIcono } from '../../shared/components/icono/icono';
import {
  CantidadDeSedes,
  CodigoDePlan,
  ConIa,
  PLANES,
  ServiciosElegidos,
} from './models/armador-de-plan';
import { RUTA_COMPRAR, seleccionEnLaDireccion } from './models/compra-directa';
import { publicarMetadatosDeLanding } from './models/metadatos-de-landing';
import {
  MESES_DEL_ARMADOR,
  cotizar,
  formatearDolares,
  formatearPesos,
} from './models/precios-del-armador';
import { RUTA_PRUEBA } from './models/rutas-de-landing';
import { RUTA_PRIVACIDAD, RUTA_TERMINOS } from './models/rutas-legales';

/** Qué significa cada nivel de IA, en una línea debajo del selector. */
const AYUDA_DE_IA: Record<ConIa, string> = {
  no: 'Sin IA. La podés sumar más adelante desde tu centro.',
  propia:
    'Usás la API key de tu proveedor (Anthropic u OpenAI compatible); el consumo lo pagás vos.',
  integrada: 'Usás la IA de AKINE, sin configurar nada.',
};

/** Correo de contacto de la landing. */
const CONTACTO = 'administracion@akine.com';

interface Enlace {
  readonly ancla: string;
  readonly texto: string;
}

interface Dato {
  readonly icono: NombreDeIcono;
  readonly titulo: string;
  readonly texto: string;
}

/** Estado de un turno del mock: color + texto + icono, nunca sólo color. */
type EstadoDeTurno = 'confirmado' | 'espera' | 'reservado' | 'bloqueado' | 'clase';

interface TurnoDeMuestra {
  readonly desde: number;
  readonly hasta: number;
  readonly hora: string;
  readonly quien: string;
  readonly detalle?: string;
  readonly estado: EstadoDeTurno;
}

interface ColumnaDeMuestra {
  readonly nombre: string;
  readonly rol: string;
  readonly turnos: readonly TurnoDeMuestra[];
}

/** Celdas del bento: `forma` decide el tamaño y `mini` qué mini-pantalla dibuja la plantilla. */
interface Modulo {
  readonly clave: 'agenda' | 'recepcion' | 'historia' | 'obras' | 'clases' | 'caja';
  readonly icono: NombreDeIcono;
  readonly titulo: string;
  readonly texto: string;
}

interface Paso {
  readonly icono: NombreDeIcono;
  readonly titulo: string;
  readonly texto: string;
}

interface Servicio {
  readonly icono: NombreDeIcono;
  readonly titulo: string;
  readonly para: string;
  readonly puntos: readonly string[];
}

interface Pregunta {
  readonly pregunta: string;
  readonly respuesta: string;
}

interface OpcionDeServicios {
  readonly valor: ServiciosElegidos;
  readonly etiqueta: string;
}

/** Con cuántas sedes se pide la prueba de cada plan (lo que espera `/prueba`). */
const SEDES_DEL_PLAN: Record<CodigoDePlan, CantidadDeSedes> = {
  base: 'una',
  crecimiento: 'hasta-tres',
  red: 'mas-de-tres',
};

const PLAN_DESTACADO: CodigoDePlan = 'crecimiento';

/**
 * Landing pública de AKINE, en `/` (rediseño del 29/11/2026). Quien tiene sesión no la ve: lo manda
 * a su inicio `landingGuard`. Todo el texto vive acá, en listas tipadas; los precios se leen una vez
 * de `/public/precios` y, si no llegan, los planes se ven sin montos. Los mocks de producto son
 * HTML y CSS con datos inventados: no hay testimonios, logos ni cifras de uso.
 */
@Component({
  selector: 'app-landing-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icono],
  templateUrl: './landing-page.html',
  styleUrls: [
    './landing-page.css',
    './landing-mock.css',
    './landing-secciones.css',
    './landing-cierre.css',
  ],
})
export class LandingPage {
  private readonly documento = inject(DOCUMENT);

  protected readonly rutaLogin = RUTA_LOGIN;
  protected readonly rutaPrueba = RUTA_PRUEBA;
  protected readonly rutaComprar = RUTA_COMPRAR;
  protected readonly rutaTerminos = RUTA_TERMINOS;
  protected readonly rutaPrivacidad = RUTA_PRIVACIDAD;
  protected readonly contacto = CONTACTO;
  protected readonly correoDeContacto = `mailto:${CONTACTO}?subject=Quiero%20saber%20m%C3%A1s%20de%20AKINE`;
  protected readonly anio = new Date().getFullYear();

  // --- Estado ---------------------------------------------------------------------------

  protected readonly menuAbierto = signal(false);
  /** La cabecera gana fondo y borde cuando la página ya se desplazó. */
  protected readonly desplazada = signal(false);
  protected readonly preguntaAbierta = signal<number | null>(0);
  protected readonly servicios = signal<ServiciosElegidos>('kinesiologia');
  protected readonly meses = signal(1);
  protected readonly ia = signal<ConIa>('no');
  private readonly precios = signal<PreciosVigentesResponse | null>(null);

  // --- Contenido ------------------------------------------------------------------------

  protected readonly enlaces: readonly Enlace[] = [
    { ancla: 'producto', texto: 'Producto' },
    { ancla: 'ia', texto: 'IA' },
    { ancla: 'planes', texto: 'Planes' },
    { ancla: 'faq', texto: 'Preguntas' },
  ];

  protected readonly confianza: readonly string[] = [
    'Sin tarjeta',
    'Configuración guiada',
    'Soporte en español',
  ];

  /** Agenda de muestra del hero: filas de media hora desde las 08:00 (fila 1). */
  protected readonly horas: readonly string[] = ['08:00', '09:00', '10:00', '11:00'];
  protected readonly columnas: readonly ColumnaDeMuestra[] = [
    {
      nombre: 'Lic. Sofía Paz',
      rol: 'Kinesiología',
      turnos: [
        { desde: 1, hasta: 2, hora: '08:00', quien: 'Marta Gómez', estado: 'confirmado' },
        {
          desde: 2,
          hasta: 4,
          hora: '08:30',
          quien: 'Lucía Benítez',
          detalle: 'Esguince de tobillo · sesión 4',
          estado: 'confirmado',
        },
        { desde: 4, hasta: 5, hora: '09:30', quien: 'Julián Ríos', estado: 'espera' },
        { desde: 6, hasta: 7, hora: '10:30', quien: 'Raúl Medina', estado: 'reservado' },
      ],
    },
    {
      nombre: 'Lic. Tomás Vera',
      rol: 'Kinesiología',
      turnos: [
        {
          desde: 1,
          hasta: 3,
          hora: '08:00',
          quien: 'Reunión de equipo',
          detalle: 'Agenda cerrada',
          estado: 'bloqueado',
        },
        { desde: 3, hasta: 4, hora: '09:00', quien: 'Ana Ferreyra', estado: 'confirmado' },
        {
          desde: 5,
          hasta: 7,
          hora: '10:00',
          quien: 'Carlos Núñez',
          detalle: 'Hombro, posquirúrgico',
          estado: 'reservado',
        },
      ],
    },
    {
      nombre: 'Sala 1',
      rol: 'Actividades',
      turnos: [
        {
          desde: 2,
          hasta: 4,
          hora: '08:30',
          quien: 'Pilates reformer',
          detalle: '8 de 10 lugares',
          estado: 'clase',
        },
        {
          desde: 6,
          hasta: 8,
          hora: '10:30',
          quien: 'Yoga',
          detalle: '12 de 15 lugares',
          estado: 'clase',
        },
      ],
    },
  ];
  protected readonly etiquetaDeEstado: Record<EstadoDeTurno, string> = {
    confirmado: 'Confirmado',
    espera: 'En espera',
    reservado: 'Reservado',
    bloqueado: 'Bloqueado',
    clase: 'Clase',
  };
  protected readonly iconoDeEstado: Record<EstadoDeTurno, NombreDeIcono> = {
    confirmado: 'tilde',
    espera: 'perfil',
    reservado: 'horarios',
    bloqueado: 'candado',
    clase: 'actividades',
  };

  protected readonly credenciales: readonly Dato[] = [
    {
      icono: 'contratacion',
      titulo: '31 obras sociales precargadas',
      texto: 'Con sus 102 planes, listas para asignar.',
    },
    {
      icono: 'sede',
      titulo: 'Una o varias sedes',
      texto: 'Cada una con su agenda, su horario y su caja.',
    },
    {
      icono: 'candado',
      titulo: 'Roles por usuario',
      texto: 'Recepción, profesionales y administración.',
    },
    {
      icono: 'operacion',
      titulo: 'PC, notebook o tablet',
      texto: 'Se usa desde el navegador, sin instalar nada.',
    },
  ];

  protected readonly modulos: readonly Modulo[] = [
    {
      clave: 'agenda',
      icono: 'calendario',
      titulo: 'Agenda por profesional y por sede',
      texto:
        'Turnos sueltos o en serie, sobreturnos con tope y bloqueos de agenda. Si alguien falta, sus turnos pasan a otro profesional en un paso.',
    },
    {
      clave: 'recepcion',
      icono: 'exito',
      titulo: 'Recepción y sala de espera',
      texto: 'Llegada, espera y llamado. Avisa si a la cobertura le falta la orden.',
    },
    {
      clave: 'historia',
      icono: 'documento',
      titulo: 'Historia clínica y evolución',
      texto: 'Casos, plan de tratamiento y evolución sesión a sesión, desde la tablet.',
    },
    {
      clave: 'obras',
      icono: 'contratacion',
      titulo: 'Obras sociales y convenios',
      texto: 'Aranceles, coseguros, autorizaciones y la liquidación de cada financiador.',
    },
    {
      clave: 'clases',
      icono: 'actividades',
      titulo: 'Clases y actividades con cupo',
      texto: 'Inscripciones, lista de espera, pases y abonos que se renuevan solos.',
    },
    {
      clave: 'caja',
      icono: 'economia',
      titulo: 'Caja y cobros',
      texto: 'La deuda nace de la atención y el cobro la salda. Caja diaria con arqueo.',
    },
  ];

  protected readonly pasos: readonly Paso[] = [
    {
      icono: 'calendario',
      titulo: 'Reserva',
      texto: 'El turno se da en la agenda, con la cobertura que corresponde.',
    },
    {
      icono: 'exito',
      titulo: 'Recepción',
      texto: 'Llega la persona, se valida la orden y pasa a la espera.',
    },
    {
      icono: 'documento',
      titulo: 'Sesión y evolución',
      texto: 'El profesional atiende y registra en la historia clínica.',
    },
    {
      icono: 'economia',
      titulo: 'Cobro u obra social',
      texto: 'Al cerrar la sesión nace la deuda del paciente y la del financiador.',
    },
    {
      icono: 'capas',
      titulo: 'Reportes',
      texto: 'Asistencia, ingresos y liquidaciones salen de lo que ya se cargó.',
    },
  ];

  protected readonly preguntasDeIa: readonly string[] = [
    '¿Qué pacientes no volvieron en 30 días?',
    '¿Cuánto facturé por obra social este mes?',
  ];
  /** Filas inventadas de la respuesta de muestra del chat. */
  protected readonly respuestaDeIa: readonly {
    readonly paciente: string;
    readonly dato: string;
  }[] = [
    { paciente: 'Marta Gómez', dato: 'Hace 34 días · sesión 6 de 10' },
    { paciente: 'Raúl Medina', dato: 'Hace 41 días · sesión 3 de 10' },
    { paciente: 'Ana Ferreyra', dato: 'Hace 52 días · sesión 4 de 10' },
  ];
  protected readonly capacidades: readonly Dato[] = [
    {
      icono: 'buscar',
      titulo: 'Consultas sobre tu agenda y tu caja',
      texto: 'Preguntás en tus palabras y responde con los datos del centro.',
    },
    {
      icono: 'advertencia',
      titulo: 'Avisos sobre la evolución',
      texto: 'Marca los casos que conviene revisar y muestra de dónde sale cada aviso.',
    },
    {
      icono: 'microfono',
      titulo: 'Dictado por voz',
      texto: 'Dictás la evaluación y propone cómo repartirla en la ficha.',
    },
    {
      icono: 'candado',
      titulo: 'Respeta los permisos',
      texto: 'Sólo ve lo que puede ver el rol de quien pregunta. Vos decidís.',
    },
  ];

  protected readonly serviciosDelCentro: readonly Servicio[] = [
    {
      icono: 'pacientes',
      titulo: 'Kinesiología y rehabilitación',
      para: 'Para el consultorio y el centro de rehabilitación.',
      puntos: [
        'Historia clínica, casos y plan de tratamiento',
        'Evaluación con examen y mediciones',
        'Obras sociales, órdenes y autorizaciones',
        'Liquidaciones a financiadores',
      ],
    },
    {
      icono: 'actividades',
      titulo: 'Actividades y clases',
      para: 'Para el estudio de pilates, yoga o el gimnasio.',
      puntos: [
        'Clases semanales con cupo y lista de espera',
        'Asistencia de toda la clase en una pantalla',
        'Pases y abonos con vencimiento',
        'Honorarios por clase',
      ],
    },
  ];

  protected readonly opcionesDeServicios: readonly OpcionDeServicios[] = [
    { valor: 'kinesiologia', etiqueta: 'Kinesiología' },
    { valor: 'actividades', etiqueta: 'Clases' },
    { valor: 'ambos', etiqueta: 'Los dos' },
  ];

  protected readonly seguridad: readonly Dato[] = [
    {
      icono: 'organizacion',
      titulo: 'Datos aislados por centro',
      texto: 'Cada centro ve sólo lo suyo. Nada se comparte entre organizaciones.',
    },
    {
      icono: 'candado',
      titulo: 'Roles y permisos por sede',
      texto: 'Cada persona entra con su cuenta y ve lo que su rol le permite.',
    },
    {
      icono: 'ojo',
      titulo: 'Accesos registrados',
      texto: 'Cada lectura de una historia clínica queda en la auditoría del centro.',
    },
    {
      icono: 'descargar',
      titulo: 'Tus datos son tuyos',
      texto: 'La información histórica no se borra y la podés exportar cuando quieras.',
    },
  ];

  protected readonly preguntas: readonly Pregunta[] = [
    {
      pregunta: '¿Cómo funciona la prueba gratis?',
      respuesta:
        'Pedís la prueba, armamos tu centro y te llega una invitación por correo para poner tu ' +
        'contraseña. Son 30 días con todo lo que elegiste, sin cargar una tarjeta.',
    },
    {
      pregunta: '¿Qué pasa cuando terminan los 30 días?',
      respuesta:
        'Elegís qué plan y qué servicios contratar. Si no elegís, el centro pasa a sólo lectura: ' +
        'entrás, ves tus datos y los podés exportar. Nunca se borra nada.',
    },
    {
      pregunta: '¿Sirve para obras sociales y prepagas?',
      respuesta:
        'Sí. Coberturas por paciente, convenios y aranceles, órdenes y autorizaciones con su ' +
        'consumo, y liquidaciones con débitos y reparos. Vienen precargadas 31 obras sociales.',
    },
    {
      pregunta: '¿Puedo tener más de una sede?',
      respuesta:
        'Sí. Cada sede tiene su agenda, su horario y su caja, y las personas se comparten: quien ' +
        'se atiende en una sede puede tomar una clase en otra con la misma ficha.',
    },
    {
      pregunta: '¿Cómo se paga?',
      respuesta:
        'Los precios están en dólares y se cobra en pesos con Mercado Pago, al tipo de cambio ' +
        'vigente al momento del pago. Pagás por mes o por varios meses con descuento, en una cuota.',
    },
    {
      pregunta: '¿Puedo cambiar de plan o darme de baja?',
      respuesta:
        'Sí. Pedís el cambio de plan desde tu centro cuando lo necesites. Si dejás de pagar, el ' +
        'centro queda en sólo lectura y tus datos siguen ahí.',
    },
    {
      pregunta: '¿La IA decide por mí? ¿Qué pasa con mis datos?',
      respuesta:
        'No decide: responde, propone y avisa, y el profesional elige. Sólo ve lo que puede ver ' +
        'el rol de quien pregunta, y los datos de tu centro no se comparten con otros centros. ' +
        'Antes de usarla, el administrador del centro acepta sus condiciones de uso. Podés usar ' +
        'la IA de AKINE o cargar la API key de tu proveedor y pagar vos el consumo.',
    },
    {
      pregunta: '¿Necesito instalar algo?',
      respuesta:
        'No. Se usa desde el navegador, en la PC de la recepción, en una notebook o en la tablet ' +
        'del consultorio.',
    },
  ];

  // --- Planes ---------------------------------------------------------------------------

  /** Los meses con su descuento, para el selector: "3 meses · −5 %". */
  protected readonly opcionesDeMeses = computed(() => {
    const precios = this.precios();
    return MESES_DEL_ARMADOR.map((m) => {
      const c = precios ? cotizar(precios, 'base', 'kinesiologia', 'no', m) : null;
      return {
        valor: m,
        etiqueta: m === 1 ? 'Mensual' : `${m} meses`,
        descuento: c && c.porcentajeDescuento > 0 ? `−${c.porcentajeDescuento} %` : null,
      };
    });
  });

  /** Los tres niveles de IA con lo que suma cada uno por mes ("Tu key +US$ 5"); sin precios, sin monto. */
  protected readonly opcionesDeIa = computed(() => {
    const precios = this.precios();
    const sin = precios ? cotizar(precios, 'base', 'kinesiologia', 'no', 1) : null;
    const suma = (ia: ConIa): string | null => {
      const con = precios ? cotizar(precios, 'base', 'kinesiologia', ia, 1) : null;
      return sin && con && con.mensual > sin.mensual
        ? formatearDolares(con.mensual - sin.mensual)
        : null;
    };
    return [
      { valor: 'no' as ConIa, etiqueta: 'Sin IA', suma: null },
      { valor: 'propia' as ConIa, etiqueta: 'Tu key', suma: suma('propia') },
      { valor: 'integrada' as ConIa, etiqueta: 'Integrada', suma: suma('integrada') },
    ];
  });

  /** Una línea debajo del selector de IA: qué significa el nivel elegido. */
  protected readonly ayudaDeIa = computed(() => AYUDA_DE_IA[this.ia()]);

  /** Filas de la lista de cada plan: las mismas para los tres, alineadas. */
  protected readonly incluye = computed(() => {
    const s = this.servicios();
    const filas = ['Agenda, turnos y recepción', 'Caja, cobros y reportes'];
    if (s !== 'actividades') filas.push('Historia clínica y obras sociales');
    if (s !== 'kinesiologia') filas.push('Clases, pases y abonos');
    filas.push('Permisos por sede y marca propia');
    if (this.ia() === 'integrada') filas.push('Asistente de IA y dictado por voz');
    if (this.ia() === 'propia') filas.push('Asistente de IA y dictado, con tu key');
    return filas;
  });

  protected readonly planes = computed(() => {
    const precios = this.precios();
    const servicios = this.servicios();
    const ia = this.ia();
    const meses = this.meses();
    return PLANES.map((plan) => {
      const c = cotizar(precios, plan.codigo, servicios, ia, meses);
      return {
        codigo: plan.codigo,
        nombre: plan.nombre,
        paraQuien: plan.paraQuien,
        topes: [plan.sedes, plan.profesionales, plan.pacientes],
        destacado: plan.codigo === PLAN_DESTACADO,
        mensual: c ? formatearDolares(c.mensual) : null,
        total: c && meses > 1 ? formatearDolares(c.total) : null,
        descuento: c && c.porcentajeDescuento > 0 ? c.porcentajeDescuento : null,
        enPesos: c?.totalArs != null ? formatearPesos(c.totalArs) : null,
        prueba: { sedes: SEDES_DEL_PLAN[plan.codigo], servicios, ia },
        // "Comprar" sólo si el servidor admite el pago en línea y hay tipo de cambio.
        compra:
          precios?.pagoEnLinea === true && c?.totalArs != null
            ? seleccionEnLaDireccion({ plan: plan.codigo, servicios, ia, meses })
            : null,
      };
    });
  });

  /**
   * Algún plan tiene precio publicado. Sin precios el plazo no cambia nada a la vista ("Consultanos"
   * en los tres), así que el selector no se ofrece (auditoría UX del 04/12/2026).
   */
  protected readonly hayPrecios = computed(() => this.planes().some((p) => p.mensual !== null));

  /** Hay pago en línea: los planes muestran "Comprar ahora" y el cierre invita a comprar. */
  protected readonly compraEnLinea = computed(() => this.planes().some((p) => p.compra !== null));

  constructor() {
    publicarMetadatosDeLanding(inject(Meta), this.documento, inject(DestroyRef));

    inject(PagosService)
      // Un 503 no levanta el aviso global en la landing: los planes se ven sin montos y listo.
      .getPreciosPublicos('body', false, {
        context: new HttpContext().set(SIN_AVISO_DE_SERVICIO, true),
      })
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (p) => this.precios.set(p), error: () => this.precios.set(null) });

    // Se llega con un ancla desde otra página (/prueba → 'Cambiar el plan' → /#planes): el router no
    // desplaza solo, así que se va a la sección después de la primera pintura.
    const ancla = inject(ActivatedRoute).snapshot.fragment;
    if (ancla) {
      afterNextRender(() => this.documento.getElementById(ancla)?.scrollIntoView());
    }
  }

  @HostListener('window:scroll')
  protected alDesplazar(): void {
    this.desplazada.set((this.documento.defaultView?.scrollY ?? 0) > 8);
  }

  @HostListener('document:keydown.escape')
  protected cerrarMenu(): void {
    this.menuAbierto.set(false);
  }

  protected alternarMenu(): void {
    this.menuAbierto.update((abierto) => !abierto);
  }

  /**
   * Lleva a una sección con desplazamiento suave (o directo, si la persona pidió menos
   * movimiento) y deja el foco en su título: quien navega con teclado ve el anillo ahí y sigue
   * desde ese punto. El enlace conserva su `href` real: sin JavaScript sigue navegando al ancla.
   */
  protected irA(ancla: string, evento: Event): void {
    const destino = this.documento.getElementById(ancla);
    if (!destino) return;
    evento.preventDefault();
    this.menuAbierto.set(false);
    const ventana = this.documento.defaultView;
    const sinMovimiento =
      ventana?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    destino.scrollIntoView({ behavior: sinMovimiento ? 'auto' : 'smooth', block: 'start' });
    this.documento.getElementById(`${ancla}-titulo`)?.focus({ preventScroll: true });
  }

  protected alternarPregunta(indice: number): void {
    this.preguntaAbierta.update((abierta) => (abierta === indice ? null : indice));
  }

  protected elegirServicios(valor: ServiciosElegidos): void {
    this.servicios.set(valor);
  }

  protected elegirMeses(meses: number): void {
    this.meses.set(meses);
  }

  protected elegirIa(ia: ConIa): void {
    this.ia.set(ia);
  }
}
