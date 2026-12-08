/** El aviso de `ia-cupo-agotado`: el backend lo redacta; sin texto, este respaldo. */
export function mensajeDeCupoAgotado(detalle: string | null | undefined): string {
  return (
    detalle || 'La IA del centro llegó al cupo de este mes. Avisale a quien administra el centro.'
  );
}
