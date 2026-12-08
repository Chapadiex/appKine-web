/** Lo que cada modelo permitido significa para quien administra, en lenguaje llano. */
export const MODELOS_DE_IA: Readonly<
  Record<string, { nombre: string; etiqueta: string; texto: string }>
> = {
  'claude-sonnet-5-5': {
    nombre: 'Sonnet 5.5',
    etiqueta: 'recomendado',
    texto: 'Responde mejor las preguntas difíciles.',
  },
  'claude-haiku-5-5': {
    nombre: 'Haiku 5.5',
    etiqueta: 'económico',
    texto: 'Más rápido y mucho más barato; puede fallar más en preguntas complejas.',
  },
};
