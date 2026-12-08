/** El aviso de `ia-cupo-agotado`: el backend lo redacta; sin texto, este respaldo. */
export function mensajeDeCupoAgotado(detalle: string | null | undefined): string {
  return (
    detalle || 'La IA del centro llegó al cupo de este mes. Avisale a quien administra el centro.'
  );
}

/** El aviso de `asistente-sin-servicio` (el centro no tiene IA o su credencial no sirve). */
export function mensajeDeSinServicio(detalle: string | null | undefined): string {
  return (
    detalle ||
    'La función de IA no está disponible en este momento. Avisale a quien administra el centro.'
  );
}
