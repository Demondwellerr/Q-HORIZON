import { useEffect, useMemo, useRef, useState } from 'react'
import type Plotly from 'plotly.js-basic-dist-min'

type Trace = Parameters<typeof Plotly.react>[1][number]
type Layout = Parameters<typeof Plotly.react>[2]

const cyan = '#4DEBFF'
const violet = '#A98AFB'
const copper = '#FFAC64'
const grid = '#233447'
const text = '#BBCADE'
const font = { color: text, family: 'IBM Plex Mono, ui-monospace, monospace', size: 11 }

const baseLayout = {
  autosize: true,
  paper_bgcolor: 'transparent',
  plot_bgcolor: 'transparent',
  font,
  hoverlabel: { bgcolor: '#101E32', bordercolor: '#31465E', font: { color: '#E8EDF5' } },
}

const config = {
  displaylogo: false,
  displayModeBar: false,
  showTips: false,
  scrollZoom: false,
  responsive: true,
}

const axis = { gridcolor: grid, linecolor: grid, zerolinecolor: grid, tickfont: font, automargin: true }

function Figure({ data, layout, label, height = '18rem', spatial = false }: {
  data: Trace[]
  layout: Layout
  label: string
  height?: string
  spatial?: boolean
}) {
  const element = useRef<HTMLDivElement>(null)
  const api = useRef<typeof Plotly | null>(null)
  const pending = useRef(Promise.resolve())
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const node = element.current
    if (!node) return

    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0 && api.current) {
        void api.current.Plots.resize(node).catch(() => undefined)
      }
    })
    observer?.observe(node)

    return () => {
      observer?.disconnect()
      // Wait for any pending redraw before releasing the Plotly canvas and its WebGL context.
      pending.current = pending.current.then(() => {
        api.current?.purge(node)
        api.current = null
      })
    }
  }, [])

  useEffect(() => {
    const node = element.current
    if (!node) return
    let active = true

    pending.current = pending.current.then(async () => {
      try {
        const { default: plotly } = spatial
          ? await import('plotly.js-gl3d-dist-min')
          : await import('plotly.js-basic-dist-min')
        if (!active) return
        api.current = plotly
        await plotly.react(node, data, layout, config)
        if (active) setFailed(false)
      } catch {
        if (active) setFailed(true)
      }
    })

    return () => { active = false }
  }, [data, layout, spatial])

  return (
    <figure style={{ margin: 0, minWidth: 0 }} aria-label={label}>
      <div ref={element} style={{ width: '100%', height, minWidth: 0, visibility: failed ? 'hidden' : undefined }} />
      {failed && <p role="status">The chart could not be rendered. {label}</p>}
    </figure>
  )
}

function sphereGrid(): Trace {
  const x: (number | null)[] = []
  const y: (number | null)[] = []
  const z: (number | null)[] = []

  function addCurve(pointAt: (angle: number) => [number, number, number]) {
    for (let step = 0; step <= 64; step += 1) {
      const coordinate = pointAt(step * Math.PI / 32)
      x.push(coordinate[0])
      y.push(coordinate[1])
      z.push(coordinate[2])
    }
    x.push(null)
    y.push(null)
    z.push(null)
  }

  for (let step = -2; step <= 2; step += 1) {
    const latitude = step * Math.PI / 6
    addCurve((angle) => [Math.cos(latitude) * Math.cos(angle), Math.cos(latitude) * Math.sin(angle), Math.sin(latitude)])
  }
  for (let step = 0; step < 6; step += 1) {
    const longitude = step * Math.PI / 6
    addCurve((angle) => [Math.sin(angle) * Math.cos(longitude), Math.sin(angle) * Math.sin(longitude), Math.cos(angle)])
  }

  return { type: 'scatter3d', mode: 'lines', x, y, z, line: { color: '#35556B', width: 2 }, hoverinfo: 'skip' }
}

const wireframe = sphereGrid()
const blochAxes: Trace = {
  type: 'scatter3d',
  mode: 'lines',
  x: [-1, 1, null, 0, 0, null, 0, 0],
  y: [0, 0, null, -1, 1, null, 0, 0],
  z: [0, 0, null, 0, 0, null, -1, 1],
  line: { color: '#7894AA', width: 2, dash: 'dot' },
  hoverinfo: 'skip',
}

const blochLabels: Trace = {
  type: 'scatter3d',
  mode: 'text',
  x: [1.18, 0, 0, 0],
  y: [0, 1.18, 0, 0],
  z: [0, 0, 1.18, -1.18],
  text: ['X', 'Y', 'Z · |0⟩', '−Z · |1⟩'],
  textfont: font,
  hoverinfo: 'skip',
}

const blochAxis = { range: [-1.45, 1.45], visible: false }
const blochLayout = {
  ...baseLayout,
  margin: { l: 0, r: 0, t: 0, b: 0 },
  showlegend: false,
  uirevision: 'bloch',
  scene: {
    bgcolor: 'transparent',
    aspectmode: 'cube',
    xaxis: blochAxis,
    yaxis: blochAxis,
    zaxis: blochAxis,
    camera: { eye: { x: 1.2, y: 1.4, z: 0.55 }, projection: { type: 'orthographic' } },
  },
}

export function BlochPlot({ x, y, z }: { x: number; y: number; z: number }) {
  const data = useMemo(() => [wireframe, blochAxes, blochLabels, {
    type: 'scatter3d',
    mode: 'lines+markers',
    x: [0, x],
    y: [0, y],
    z: [0, z],
    line: { color: cyan, width: 5 },
    marker: { color: cyan, size: [2, 6] },
    hovertemplate: 'X %{x:.4f}<br>Y %{y:.4f}<br>Z %{z:.4f}<extra></extra>',
  }], [x, y, z])

  return <Figure data={data} layout={blochLayout} height="21rem" spatial label={`Bloch vector X ${x.toFixed(4)}, Y ${y.toFixed(4)}, Z ${z.toFixed(4)}`} />
}

const probabilityLayout = {
  ...baseLayout,
  margin: { l: 50, r: 18, t: 12, b: 45 },
  xaxis: { ...axis, type: 'category', title: { text: 'Measured outcome', standoff: 10 }, showgrid: false },
  yaxis: { ...axis, range: [0, 1.02], tickformat: '.0%', dtick: 0.25 },
  bargap: 0.48,
}

export function ProbabilityPlot({ probabilities, title = 'Measurement probabilities' }: {
  probabilities: Record<string, number>
  title?: string
}) {
  const entries = useMemo(() => Object.entries(probabilities), [probabilities])
  const data = useMemo(() => [{
    type: 'bar',
    x: entries.map(([outcome]) => outcome),
    y: entries.map(([, probability]) => probability),
    marker: { color: entries.map((_, index) => [cyan, violet, copper][index % 3]) },
    hovertemplate: '|%{x}⟩: %{y:.4%}<extra></extra>',
  }], [entries])
  const label = `${title}. ${entries.map(([outcome, probability]) => `${outcome} ${(100 * probability).toFixed(2)} percent`).join(', ')}`

  return <Figure data={data} layout={probabilityLayout} label={label} height="15rem" />
}

export type SweepSeries = {
  name: string
  x: (string | number)[]
  y: (number | null)[]
  error?: (number | null)[]
}

const sweepColors = [cyan, copper, violet, '#79DE97', '#D991DA', '#CAD6E5']

export function SweepPlot({ series, xLabel = 'Parameter', yLabel = 'Value' }: {
  series: SweepSeries[]
  xLabel?: string
  yLabel?: string
}) {
  const numericX = series.every(({ x }) => x.every((value) => typeof value === 'number'))
  const data = useMemo(() => series.map(({ name, x, y, error }, index) => {
    const color = sweepColors[index % sweepColors.length]
    return {
      name,
      x,
      y,
      type: 'scatter',
      mode: numericX ? 'lines+markers' : 'markers',
      line: { color, width: 2 },
      marker: { color, size: 7 },
      connectgaps: false,
      error_y: error && { type: 'data', array: error, visible: true, color, thickness: 1.3, width: 4 },
      hovertemplate: '%{x}<br>%{y:.5f}<extra>%{fullData.name}</extra>',
    }
  }), [series, numericX])
  const layout = useMemo(() => ({
    ...baseLayout,
    margin: { l: 64, r: 24, t: 50, b: 60 },
    legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom' },
    showlegend: series.length > 1,
    hovermode: 'closest',
    xaxis: { ...axis, type: numericX ? 'linear' : 'category', title: { text: xLabel, standoff: 10 } },
    yaxis: { ...axis, title: { text: yLabel, standoff: 10 } },
  }), [numericX, series.length, xLabel, yLabel])
  const labels = series.map(({ name, x, y, error }) => {
    const points = x.map((value, index) => {
      const deviation = error?.[index]
      const suffix = deviation == null ? '' : ` ±${deviation.toFixed(4)}`
      return `${value}: ${y[index]?.toFixed(4) ?? 'unavailable'}${suffix}`
    })
    return `${name}. ${points.join(', ')}`
  })

  return <Figure data={data} layout={layout} label={`${yLabel} by ${xLabel}. ${labels.join('. ')}`} height="20rem" />
}
