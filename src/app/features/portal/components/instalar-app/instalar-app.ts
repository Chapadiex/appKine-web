import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';

/** El evento que Chrome y Edge disparan cuando la app se puede instalar. No está en los tipos del DOM. */
interface PedidoDeInstalacion extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * "Instalar la app": con el pedido del navegador donde existe (Android, escritorio) y con los dos
 * pasos de Compartir → Agregar a inicio en iPhone, que no lo tiene. Ya instalada, no se muestra.
 * El pedido se guarda en memoria, nunca en el almacenamiento del navegador (ADR-0001).
 */
@Component({
  selector: 'app-instalar-app',
  templateUrl: './instalar-app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstalarApp implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  protected readonly instalada = signal(false);
  protected readonly pedido = signal<PedidoDeInstalacion | null>(null);
  protected readonly esIos = signal(false);

  ngOnInit(): void {
    if (typeof window === 'undefined') {
      return;
    }
    this.instalada.set(window.matchMedia?.('(display-mode: standalone)').matches ?? false);
    this.esIos.set(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const alPedir = (evento: Event) => {
      evento.preventDefault();
      this.pedido.set(evento as PedidoDeInstalacion);
    };
    const alInstalar = () => {
      this.instalada.set(true);
      this.pedido.set(null);
    };
    window.addEventListener('beforeinstallprompt', alPedir);
    window.addEventListener('appinstalled', alInstalar);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('beforeinstallprompt', alPedir);
      window.removeEventListener('appinstalled', alInstalar);
    });
  }

  protected async instalar(): Promise<void> {
    const pedido = this.pedido();
    if (!pedido) {
      return;
    }
    await pedido.prompt();
    const eleccion = await pedido.userChoice;
    this.pedido.set(null);
    if (eleccion.outcome === 'accepted') {
      this.instalada.set(true);
    }
  }
}
