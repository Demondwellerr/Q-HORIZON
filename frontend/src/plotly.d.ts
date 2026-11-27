declare module 'plotly.js-basic-dist-min' {
  type PlotOptions = Record<string, unknown>

  const Plotly: {
    react(
      element: HTMLElement,
      data: PlotOptions[],
      layout: PlotOptions,
      config: PlotOptions,
    ): Promise<HTMLElement>
    purge(element: HTMLElement): void
    Plots: { resize(element: HTMLElement): Promise<unknown> }
  }

  export default Plotly
}

declare module 'plotly.js-gl3d-dist-min' {
  export { default } from 'plotly.js-basic-dist-min'
}
