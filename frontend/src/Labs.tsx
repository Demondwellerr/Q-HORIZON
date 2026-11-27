import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Activity, ArrowDownToLine, ArrowRight, Atom, Binary, ChevronRight, CircuitBoard, FlaskConical, ImageIcon,
  Orbit, Radio, ScanLine, Workflow,
} from 'lucide-react'
import { BlochPlot, ProbabilityPlot, SweepPlot } from './Plots'
import './labs.css'

const labs = [
  { id: 'state', name: 'Quantum State', icon: Atom, description: 'Prepare a qubit, apply gates, and inspect its statevector, measurement probabilities, and Bloch coordinates.' },
  { id: 'teleport', name: 'Teleportation', icon: Workflow, description: 'Recover a quantum state using an entangled pair, Bell measurement, and classical feed-forward corrections.' },
  { id: 'scramble', name: 'Scrambling', icon: Orbit, description: 'Evolve a message under a finite-qubit scrambling circuit and measure how correlations move between subsystems.' },
  { id: 'decode', name: 'Radiation Decoder', icon: Radio, description: 'Recover a qubit from accessible radiation using the Yoshida–Kitaev probabilistic decoder.' },
  { id: 'text', name: 'Text Recovery', icon: Binary, description: 'Encode UTF-8 bytes as qubits and reconstruct the message from measured, post-selected outputs.' },
  { id: 'image', name: 'Image Recovery', icon: ImageIcon, description: 'Convert an image into monochrome qubits and reconstruct its encoded pixels from the radiation decoder.' },
] as const

type Lab = typeof labs[number]['id']
const standardStates = ['zero', 'one', 'plus', 'minus', 'plus-i', 'minus-i'] as const
const stateLabels: Record<string, string> = { zero: '|0⟩', one: '|1⟩', plus: '|+⟩', minus: '|−⟩', 'plus-i': '|+i⟩', 'minus-i': '|−i⟩' }
const channelModels = ['depolarizing', 'phase_damping', 'amplitude_damping'] as const
const noises = ['none', ...channelModels] as const
const architectures = ['identity', 'local', 'structured', 'random'] as const
type Noise = typeof noises[number]
type Architecture = typeof architectures[number]
type Qubit = string | { theta: number; phi: number } | { amplitudes: [[number, number], [number, number]] }
type Complex = [number, number]
type Matrix = Complex[][]
type Distribution = Record<string, number>
type Coordinates = { x: number; y: number; z: number }
type QuantumResult = {
  statevector?: Complex[]
  density_matrix?: Matrix
  output_density_matrix?: Matrix | null
  input_density_matrix?: Matrix
  bloch?: Coordinates
  tomography?: { bloch: Coordinates; method?: string; density_matrix: Matrix; measurements?: Record<string, { 0: number; 1: number; counts?: Distribution | null }>; projected_to_bloch_ball?: boolean }
  probabilities?: Distribution | null
  outcome_probabilities?: Distribution
  measurement_probabilities?: Distribution
  counts?: Distribution | null
  measurement_counts?: Distribution | null
  fidelity?: number | null
  success_probability?: number
  entanglement_fidelity?: number | null
  entangled_success_probability?: number
  success_count?: number | null
  failure_count?: number | null
  diagnostics?: Record<string, number>
  prepared_state_diagnostics?: Record<string, number>
  registers?: Record<string, (string | number | number[])[]>
  circuit?: string
  reference_circuit?: string
}
type ClassicalResult = {
  original_text?: string
  recovered_text?: string | null
  original_image?: string
  grayscale_image?: string
  encoded_image?: string
  recovered_image?: string
  original_binary: string
  recovered_binary: string
  bits: number[]
  recovered_bits: (number | null)[]
  bit_error_rate: number | null
  character_accuracy?: number | null
  pixel_accuracy?: number | null
  mean_squared_error?: number | null
  erasure_count: number
  erasure_rate: number
  recovered_bit_count: number
  attempt_count: number
  success_count: number
  failure_count: number
}

const studies = {
  noise: { name: 'Noise versus fidelity', values: '0, 0.05, 0.1, 0.2, 0.3', axis: 'Channel strength' },
  depth: { name: 'Scrambling depth versus recovery', values: '0, 1, 2, 4, 8', axis: 'Circuit depth' },
  radiation: { name: 'Radiation accessibility', values: '0, 1, 2, 3', axis: 'Accessible radiation qubits' },
  architecture: { name: 'Scrambling architecture comparison', values: 'identity, local, structured, random', axis: 'Circuit architecture' },
  input: { name: 'Input-state sensitivity', values: 'zero, one, plus, plus-i, angles(1.17/0.83)', axis: 'Input state' },
  classical: { name: 'Classical information recovery', values: '0, 0.05, 0.1, 0.2', axis: 'Channel strength' },
}
type Study = keyof typeof studies
type SweepPoint = {
  value: Qubit | number
  series: string
  mean: Record<string, number | null>
  stddev: Record<string, number | null>
  success_count: number
  failure_count: number
}
type SweepResult = {
  kind: Study
  points: SweepPoint[]
  repetitions: number
  shots?: number | null
  attempts_per_bit?: number | null
  seed: number
  success_count: number
  failure_count: number
  execution_seconds: number
  simulator?: string
  versions?: Record<string, string>
  measurement?: string
  uncertainty?: string
}
type Experiment = {
  id: string
  status: 'queued' | 'running' | 'complete' | 'failed'
  progress?: number
  result?: SweepResult | null
  error?: string | null
  config?: { kind?: Study }
  created_at?: string
}

const cleanLabel = (word: string) => word.replaceAll('_', ' ').replace(/^./, first => first.toUpperCase())
const percentage = (value: number | null | undefined) => value == null ? '—' : `${(value * 100).toFixed(2)}%`
const fixed = (value: number, digits = 4) => (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value).toFixed(digits)

async function request<T>(path: string, token?: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(path, { ...init, headers })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    if (Array.isArray(body?.detail)) {
      throw new Error(body.detail.map((error: { msg: string; loc?: (string | number)[] }) => {
        const field = error.loc?.slice(1).join('.')
        return field ? `${field}: ${error.msg}` : error.msg
      }).join(' · '))
    }
    throw new Error(typeof body?.detail === 'string' ? body.detail : `Request failed (${response.status}).`)
  }
  return response.json() as Promise<T>
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="qh-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

function NumberField({ label, value, onChange, min, max, step, hint }: {
  label: string; value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number | 'any'; hint?: string
}) {
  return <Field label={label} hint={hint}><input type="number" min={min} max={max} step={step} required
    value={Number.isNaN(value) ? '' : value} onChange={event => onChange(event.target.valueAsNumber)} /></Field>
}

function Choice<T extends string>({ label, value, options, onChange, names }: {
  label: string; value: T; options: readonly T[]; onChange: (value: T) => void; names?: Partial<Record<T, string>>
}) {
  return <Field label={label}><select value={value} onChange={event => onChange(event.target.value as T)}>
    {options.map(option => <option key={option} value={option}>{names?.[option] ?? cleanLabel(option)}</option>)}
  </select></Field>
}

function ConfigTitle({ children }: { children: ReactNode }) {
  return <h3 className="qh-config-title">{children}</h3>
}

function Notice({ error }: { error: string }) {
  return <div className="qh-error" role="alert">{error}</div>
}

function EmptyView({ experiment, busy }: { experiment?: boolean; busy?: boolean }) {
  return <section className="qh-empty">
    <div className="qh-radar" aria-hidden="true"><div /><div /><div /><i /><i /><span>{experiment ? <FlaskConical size={26} /> : <Activity size={29} />}</span></div>
    <h2>{busy ? 'Simulation in progress' : experiment ? 'Run a parameter sweep' : 'Awaiting simulation'}</h2>
    <p>{busy ? 'The simulator is processing the selected configuration.' : experiment ? 'Choose a study and run it to compare measured outcomes.' : 'Configure the protocol and run a simulation to inspect the output.'}</p>
  </section>
}

function Metric({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return <div className="qh-metric"><dt>{label}</dt><dd>{value}{note && <span>{note}</span>}</dd></div>
}

function ResultPanel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="qh-result-panel"><h3>{title}</h3>{children}</section>
}

function complex(value: Complex) {
  return `${fixed(value[0], 3)} ${value[1] < -0.0005 ? '−' : '+'} ${fixed(Math.abs(value[1]), 3)}i`
}

function Density({ matrix }: { matrix: Matrix }) {
  return <div className="qh-table-scroll"><table className="qh-table qh-matrix">
    <thead><tr><th scope="col">ρ</th>{matrix[0]?.map((_, col) => <th scope="col" key={col}>|{col}⟩</th>)}</tr></thead>
    <tbody>{matrix.map((row, index) => <tr key={index}><th scope="row">⟨{index}|</th>{row.map((value, col) => <td key={col}>{complex(value)}</td>)}</tr>)}</tbody>
  </table></div>
}

const diagnosticLabels: Record<string, string> = {
  entropy_c: 'Entropy S(C)', entropy_d: 'Entropy S(D)', entropy_r: 'Entropy S(R)',
  mutual_information_ac: 'Mutual information I(reference:C)', mutual_information_ad: 'Mutual information I(reference:D)',
  mutual_information_ar: 'Mutual information I(reference:R)', mutual_information_adr: 'Mutual information I(reference:DR)',
}

function QuantumResults({ lab, result }: { lab: Lab; result: QuantumResult }) {
  const density = result.density_matrix ?? result.output_density_matrix
  const heading = { state: 'State inspection', teleport: 'Teleportation results', scramble: 'Scrambling diagnostics', decode: 'Decoder results', text: '', image: '' }[lab]
  return <div className="qh-results">
    <h2>{heading}</h2>
    {lab === 'teleport' && <dl className="qh-metrics"><Metric label="Recovery fidelity" value={percentage(result.fidelity)} /></dl>}
    {lab === 'decode' && <dl className="qh-metrics">
      <Metric label="Conditional fidelity" value={percentage(result.fidelity)} note={result.fidelity == null ? 'No accepted Bell outcomes' : 'Evaluated after Bell post-selection'} />
      <Metric label="Success probability" value={percentage(result.success_probability)} note="Bell projection acceptance before sampling" />
      <Metric label="Entanglement fidelity" value={percentage(result.entanglement_fidelity)} note="Bell-reference benchmark after acceptance" />
      <Metric label="Bell-reference success" value={percentage(result.entangled_success_probability)} />
      {result.success_count != null && <Metric label="Accepted shots" value={result.success_count} />}
      {result.failure_count != null && <Metric label="Rejected shots" value={result.failure_count} />}
    </dl>}
    {result.registers && <ResultPanel title="Register ownership">
      {lab === 'scramble' && <><div className="qh-flow" aria-label="Scrambling register flow">
        <div><span>A</span>Message</div><div><span>B</span>Black hole</div><ArrowRight size={16} /><div><span>U</span>Scrambler</div>
        <ArrowRight size={16} /><div><span>C</span>Remaining</div><div><span>D</span>Emitted</div>
      </div>
      <p className="qh-caption">Early radiation R is initially entangled with B. The decoder can access R and D.</p></>}
      {lab === 'decode' && <p className="qh-caption">Bell projections pair each emitted qubit D with its mirror. Remaining subsystem C is traced out.</p>}
      <dl className="qh-registers">{Object.entries(result.registers).map(([register, qubits]) => <div key={register}>
        <dt>{register.length > 1 ? cleanLabel(register) : register}</dt><dd>{qubits.length ? qubits.map(qubit => Array.isArray(qubit) ? qubit.join(' ↔ ') : qubit).join(', ') : 'Empty'}</dd>
      </div>)}</dl>
    </ResultPanel>}
    {result.diagnostics && <ResultPanel title="Bell-reference information measures">
      <dl className="qh-metrics">{Object.entries(result.diagnostics).map(([key, value]) =>
        <Metric key={key} label={diagnosticLabels[key] ?? cleanLabel(key)} value={`${fixed(value)} bits`} />)}</dl>
    </ResultPanel>}
    {result.prepared_state_diagnostics && <ResultPanel title="Prepared state entropies">
      <dl className="qh-metrics">{Object.entries(result.prepared_state_diagnostics).map(([key, value]) =>
        <Metric key={key} label={diagnosticLabels[key] ?? cleanLabel(key)} value={`${fixed(value)} bits`} />)}</dl>
    </ResultPanel>}
    {(result.bloch || result.probabilities) && <div className="qh-plot-grid">
      {result.bloch && <ResultPanel title="Bloch sphere">
        <BlochPlot {...result.bloch} />
        <p className="qh-caption qh-mono">X {fixed(result.bloch.x)} · Y {fixed(result.bloch.y)} · Z {fixed(result.bloch.z)}</p>
      </ResultPanel>}
      {result.probabilities && <ResultPanel title={lab === 'decode' ? 'Conditional measurement probabilities' : 'Measurement probabilities'}>
        <ProbabilityPlot probabilities={result.probabilities} />
      </ResultPanel>}
    </div>}
    {result.measurement_probabilities && <ResultPanel title="Bell measurement probabilities">
      <ProbabilityPlot probabilities={result.measurement_probabilities} title="Bell measurement probabilities" />
    </ResultPanel>}
    {result.outcome_probabilities && <ResultPanel title="Joint decoding outcomes">
      <ProbabilityPlot probabilities={result.outcome_probabilities} title="Joint decoding outcomes" />
    </ResultPanel>}
    {result.statevector && <ResultPanel title="Statevector">
      <ul className="qh-statevector">{result.statevector.map((amplitude, index) => <li key={index}><span>|{index}⟩</span>{complex(amplitude)}</li>)}</ul>
    </ResultPanel>}
    {density && <ResultPanel title="Density matrix"><Density matrix={density} /></ResultPanel>}
    {result.tomography && <ResultPanel title="State tomography">
      <p className="qh-caption">{result.tomography.method ? cleanLabel(result.tomography.method) : 'Pauli-basis reconstruction'}</p>
      <p className="qh-caption qh-mono">X {fixed(result.tomography.bloch.x)} · Y {fixed(result.tomography.bloch.y)} · Z {fixed(result.tomography.bloch.z)}</p>
      <Density matrix={result.tomography.density_matrix} />
      {result.tomography.projected_to_bloch_ball && <p className="qh-caption">The sampled estimate was projected onto the physical Bloch ball.</p>}
      {result.tomography.measurements && <dl className="qh-registers">{Object.entries(result.tomography.measurements).map(([basis, outcomes]) =>
        <div key={basis}><dt>{basis.toUpperCase()} basis</dt><dd>{outcomes.counts
          ? `0: ${outcomes.counts['0']} · 1: ${outcomes.counts['1']} shots`
          : `0: ${percentage(outcomes[0])} · 1: ${percentage(outcomes[1])}`}</dd></div>)}</dl>}
    </ResultPanel>}
    {(result.counts || result.measurement_counts) && <ResultPanel title={lab === 'teleport' ? 'Bell measurement counts' : 'Sampled counts'}>
      <dl className="qh-registers">{Object.entries(result.counts ?? result.measurement_counts ?? {}).map(([outcome, count]) =>
        <div key={outcome}><dt>{outcome}</dt><dd>{count.toLocaleString()}</dd></div>)}</dl>
    </ResultPanel>}
    {result.circuit && <details className="qh-details"><summary>Inspect quantum circuit</summary><pre>{result.circuit}</pre></details>}
    {result.reference_circuit && <details className="qh-details"><summary>Inspect Bell-reference circuit</summary><pre>{result.reference_circuit}</pre></details>}
  </div>
}

function ClassicalResults({ lab, result }: { lab: Lab; result: ClassicalResult }) {
  const image = lab === 'image'
  return <div className="qh-results">
    <h2>{image ? 'Image recovery results' : 'Text recovery results'}</h2>
    <dl className="qh-metrics">
      <Metric label={image ? 'Pixel accuracy' : 'Character accuracy'} value={percentage(image ? result.pixel_accuracy : result.character_accuracy)} />
      <Metric label="Bit error rate" value={percentage(result.bit_error_rate)} note="Among recovered bits" />
      <Metric label="Erasure rate" value={percentage(result.erasure_rate)} note={`${result.erasure_count} unrecovered bits`} />
      {result.mean_squared_error != null && <Metric label="Mean squared error" value={fixed(result.mean_squared_error)} />}
      <Metric label="Accepted attempts" value={result.success_count} />
      <Metric label="Rejected attempts" value={result.failure_count} />
    </dl>
    {image ? <ResultPanel title="Image comparison">
      <div className="qh-images">
        {([
          ['Original', result.original_image], ['Grayscale', result.grayscale_image], ['Encoded', result.encoded_image],
          ['Recovered', result.recovered_image],
        ] as const).map(([label, src]) => src && <figure key={label}>
          <img src={src} alt={`${label} image`} className={label === 'Original' ? '' : 'qh-pixel-image'} /><figcaption>{label}</figcaption>
        </figure>)}
      </div>
      <p className="qh-caption">Resizing, grayscale conversion, and thresholding are lossy. Recovery compares the encoded monochrome pixels. Orange identifies erased pixels.</p>
    </ResultPanel> : <ResultPanel title="Message comparison">
      <div className="qh-text-comparison">
        <div><h4>Original</h4><pre>{result.original_text}</pre></div>
        <div><h4>Recovered</h4><pre>{result.recovered_text || 'No decodable text'}</pre></div>
      </div>
      <p className="qh-caption">A replacement character marks an erased byte or invalid UTF-8 sequence.</p>
    </ResultPanel>}
    <ResultPanel title="Encoding and recovery">
      <div className="qh-flow" aria-label="Classical information recovery stages">
        <div><Binary size={14} />{image ? 'Pixel bits' : 'UTF-8 bits'}</div><ArrowRight size={14} /><div><Atom size={14} />Qubits</div>
        <ArrowRight size={14} /><div><Orbit size={14} />Scrambling</div><ArrowRight size={14} /><div><Radio size={14} />Bell projection</div>
        <ArrowRight size={14} /><div><ScanLine size={14} />Measurements</div>
      </div>
      <h4>Original binary</h4><pre>{result.original_binary}</pre>
      <h4>Encoded qubits</h4><pre>{result.bits.map(bit => `|${bit}⟩`).join(' ')}</pre>
      <h4>Recovered binary</h4><pre>{result.recovered_binary}</pre>
      <p className="qh-caption">A question mark identifies an unrecovered bit.</p>
    </ResultPanel>
  </div>
}

type BaseConfig = {
  black_hole_qubits: number; radiation_qubits: number; depth: number; architecture: Architecture; noise: Noise; strength: number
}
const defaultConfig: BaseConfig = { black_hole_qubits: 2, radiation_qubits: 2, depth: 3, architecture: 'random', noise: 'none', strength: 0.05 }

function CircuitControls({ config, onChange, omit }: {
  config: BaseConfig; onChange: (config: BaseConfig) => void; omit?: Study
}) {
  const change = (key: keyof BaseConfig, value: number | string) => onChange({ ...config, [key]: value })
  return <>
    {omit !== 'architecture' && <Choice label="Scrambling architecture" value={config.architecture} options={architectures} onChange={value => change('architecture', value)} />}
    <div className="qh-fields-two">
      <NumberField label="Black hole qubits" value={config.black_hole_qubits} min={1} max={4}
        onChange={value => onChange({ ...config, black_hole_qubits: value, radiation_qubits: Number.isNaN(value) ? config.radiation_qubits : Math.min(config.radiation_qubits, value + 1) })} />
      {omit !== 'radiation' && <NumberField label="Emitted qubits" value={config.radiation_qubits} min={0} max={config.black_hole_qubits + 1} onChange={value => change('radiation_qubits', value)} />}
    </div>
    {omit !== 'depth' && <NumberField label="Circuit depth" value={config.depth} min={0} max={24} onChange={value => change('depth', value)} />}
  </>
}

function NoiseControls({ config, onChange, strength = true }: {
  config: BaseConfig; onChange: (config: BaseConfig) => void; strength?: boolean
}) {
  return <>
    <Choice label="Noise channel" value={!strength && config.noise === 'none' ? 'depolarizing' : config.noise}
      options={strength ? noises : channelModels} onChange={value => onChange({ ...config, noise: value })} />
    {strength && config.noise !== 'none' && <NumberField label="Noise strength" value={config.strength} min={0} max={1} step="any" onChange={value => onChange({ ...config, strength: value })} />}
  </>
}

function Laboratory({ token }: { token?: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const mode = labs.find(item => item.id === searchParams.get('module')) ?? labs[0]
  const lab = mode.id
  const [stateMode, setStateMode] = useState<'preset' | 'angles' | 'amplitudes'>('preset')
  const [state, setState] = useState<string>('plus-i')
  const [theta, setTheta] = useState(Math.PI / 2)
  const [phi, setPhi] = useState(Math.PI / 3)
  const [amplitudes, setAmplitudes] = useState<[number, number, number, number]>([1, 0, 0, 0])
  const [gates, setGates] = useState('')
  const [shots, setShots] = useState(1024)
  const [seed, setSeed] = useState(7)
  const [config, setConfig] = useState(defaultConfig)
  const [message, setMessage] = useState('Q-HORIZON')
  const [size, setSize] = useState<'8' | '16'>('8')
  const [threshold, setThreshold] = useState(128)
  const [sample, setSample] = useState('orbit')
  const [imageSource, setImageSource] = useState<'sample' | 'upload'>('sample')
  const [file, setFile] = useState<File | null>(null)
  const [attempts, setAttempts] = useState(8)
  const [results, setResults] = useState<Partial<Record<Lab, QuantumResult | ClassicalResult>>>({})
  const [errors, setErrors] = useState<Partial<Record<Lab, string>>>({})
  const [busy, setBusy] = useState<Lab | null>(null)
  const isClassical = lab === 'text' || lab === 'image'
  const needsCircuit = lab === 'scramble' || lab === 'decode' || isClassical

  function selectLab(next: Lab) {
    if (next !== lab) setSearchParams({ module: next }, { replace: true })
  }

  async function simulate(event: FormEvent) {
    event.preventDefault()
    setErrors(previous => ({ ...previous, [lab]: '' }))
    setBusy(lab)
    try {
      const prepared: Qubit = stateMode === 'preset' ? state : stateMode === 'angles' ? { theta, phi }
        : { amplitudes: [[amplitudes[0], amplitudes[1]], [amplitudes[2], amplitudes[3]]] }
      const gateList = gates.split(',').map(gate => gate.trim()).filter(Boolean).map(gate => {
        const rotation = gate.match(/^(r[x-z])\(([^)]+)\)$/i)
        return rotation ? { gate: rotation[1].toLowerCase(), angle: Number(rotation[2]) } : gate.toLowerCase()
      })
      const circuit = { black_hole_qubits: config.black_hole_qubits, radiation_qubits: config.radiation_qubits, depth: config.depth, architecture: config.architecture }
      const noise = { noise: config.noise, strength: config.noise === 'none' ? 0 : config.strength }
      const encodeFile = async (image: File) => {
        if (image.size > 2_000_000) throw new Error('Choose an image smaller than 2 MB.')
        const bytes = new Uint8Array(await image.arrayBuffer())
        let binary = ''
        for (const byte of bytes) binary += String.fromCharCode(byte)
        return btoa(binary)
      }
      if (lab === 'text' && new TextEncoder().encode(message).length > 48) {
        throw new Error('Use a message of 48 UTF-8 bytes or less.')
      }
      const payloads = {
        state: () => ({ state: prepared, gates: gateList, shots, seed }),
        teleport: () => ({ state: prepared, ...noise, shots, seed }),
        scramble: () => ({ state: prepared, ...circuit, seed }),
        decode: () => ({ state: prepared, ...circuit, ...noise, shots, seed }),
        text: () => ({ text: message, config: { ...circuit, ...noise }, seed, attempts_per_bit: attempts }),
        image: async () => ({
          ...(file ? { data: await encodeFile(file) } : { sample }), config: { ...circuit, ...noise },
          size: Number(size), threshold, seed, attempts_per_bit: attempts,
        }),
      }
      const result = await request<QuantumResult | ClassicalResult>(`/api/lab/${lab}`, token, {
        method: 'POST', body: JSON.stringify(await payloads[lab]()),
      })
      setResults(previous => ({ ...previous, [lab]: result }))
    } catch (error) {
      setErrors(previous => ({ ...previous, [lab]: (error as Error).message }))
    } finally {
      setBusy(null)
    }
  }

  const result = results[lab]
  return <>
    <header className="qh-lab-heading"><div><h1>Simulation Lab</h1><p>Prepare, scramble, and recover information in finite-qubit circuits.</p></div><CircuitBoard aria-hidden="true" size={30} /></header>
    <nav className="qh-modules" aria-label="Simulation modules">
      {labs.map(item => <button key={item.id} type="button" aria-pressed={lab === item.id} onClick={() => selectLab(item.id)}>
        <item.icon size={16} />{item.name}
      </button>)}
    </nav>
    <div className="qh-workbench">
      <form className="qh-config" onSubmit={simulate}>
        <div className="qh-config-header"><mode.icon size={19} /><h2>{mode.name}</h2></div>
        <p className="qh-config-desc">{mode.description}</p>
        {!isClassical && <>
          <ConfigTitle>State preparation</ConfigTitle>
          <Choice label="Preparation method" value={stateMode} options={['preset', 'angles', 'amplitudes']} onChange={setStateMode} names={{ preset: 'Standard state', angles: 'Bloch angles', amplitudes: 'Complex amplitudes' }} />
          {stateMode === 'preset' && <Choice label="Input state" value={state} options={standardStates} onChange={setState} names={stateLabels} />}
          {stateMode === 'angles' && <div className="qh-fields-two">
            <NumberField label="θ (rad)" value={theta} step="any" onChange={setTheta} />
            <NumberField label="φ (rad)" value={phi} step="any" onChange={setPhi} />
          </div>}
          {stateMode === 'amplitudes' && <div className="qh-fields-two">
            {['Re α', 'Im α', 'Re β', 'Im β'].map((label, index) => <NumberField key={label} label={label} value={amplitudes[index]}
              step="any" onChange={value => setAmplitudes(previous => previous.map((number, position) => position === index ? value : number) as typeof amplitudes)} />)}
          </div>}
        </>}
        {lab === 'state' && <Field label="Gates" hint="Comma-separated gates in application order. Rotations use radians.">
          <input value={gates} onChange={event => setGates(event.target.value)} placeholder="h, s, rz(0.5)" />
        </Field>}
        {lab === 'text' && <Field label="Secret message" hint={`${new TextEncoder().encode(message).length} of 48 UTF-8 bytes`}>
          <textarea value={message} onChange={event => setMessage(event.target.value)} maxLength={64} required rows={3} />
        </Field>}
        {lab === 'image' && <>
          <Choice label="Image source" value={imageSource} options={['sample', 'upload']} onChange={value => { setImageSource(value); setFile(null) }} />
          {imageSource === 'sample'
            ? <Choice label="Sample image" value={sample} options={['orbit', 'constellation']} onChange={setSample} />
            : <Field label="Upload a PNG or JPEG"><input type="file" accept="image/png,image/jpeg" required onChange={event => setFile(event.target.files?.[0] ?? null)} /></Field>}
          <div className="qh-fields-two">
            <Choice label="Resolution" value={size} options={['8', '16']} names={{ '8': '8 × 8', '16': '16 × 16' }} onChange={setSize} />
            <NumberField label="Threshold" value={threshold} onChange={setThreshold} min={0} max={255} />
          </div>
        </>}
        {needsCircuit && <><ConfigTitle>Scrambling circuit</ConfigTitle><CircuitControls config={config} onChange={setConfig} /></>}
        {lab !== 'state' && lab !== 'scramble' && <><ConfigTitle>Noise model</ConfigTitle><NoiseControls config={config} onChange={setConfig} /></>}
        <ConfigTitle>Simulation</ConfigTitle>
        <div className="qh-fields-two">
          <NumberField label="Seed" value={seed} onChange={setSeed} min={0} max={4294967295} />
          {!isClassical && lab !== 'scramble' && <NumberField label="Shots" value={shots} onChange={setShots} min={0} max={8192} />}
          {isClassical && <NumberField label="Attempts per bit" value={attempts} onChange={setAttempts} min={1} max={64} />}
        </div>
        {errors[lab] && <Notice error={errors[lab]} />}
        <button type="submit" className="qh-submit" disabled={busy !== null}>{busy === lab ? 'Running simulation…' : 'Run simulation'}</button>
      </form>
      <div className="qh-output" aria-busy={busy === lab}>
        {result ? isClassical ? <ClassicalResults lab={lab} result={result as ClassicalResult} /> : <QuantumResults lab={lab} result={result as QuantumResult} /> : <EmptyView busy={busy === lab} />}
      </div>
    </div>
  </>
}

const metricNames = {
  fidelity: 'Conditional fidelity',
  success_probability: 'Success probability',
  sampled_success_probability: 'Sampled success fraction',
  entanglement_fidelity: 'Entanglement fidelity',
  entangled_success_probability: 'Bell-reference success probability',
  bit_error_rate: 'Bit error rate',
  erasure_rate: 'Erasure rate',
  accuracy: 'Recovery accuracy',
}
type SweepMetric = keyof typeof metricNames

function formatSweepValue(value: SweepPoint['value']): string | number {
  if (typeof value === 'number') return value
  if (typeof value === 'string') return stateLabels[value] ?? cleanLabel(value)
  if ('theta' in value) return `θ ${fixed(value.theta, 2)}, φ ${fixed(value.phi, 2)}`
  return value.amplitudes.map(complex).join('; ')
}

function SweepResults({ result, exportRun }: { result: SweepResult; exportRun: (format: 'csv' | 'json') => void }) {
  const metrics = (Object.keys(metricNames) as SweepMetric[]).filter(metric => result.points.some(point => metric in point.mean))
  const [metric, setMetric] = useState<SweepMetric>(result.kind === 'classical' ? 'accuracy' : 'fidelity')
  const series = Array.from(new Set(result.points.map(point => point.series))).map(name => {
    const points = result.points.filter(point => point.series === name)
    return {
      name: studies[name as Study]?.name ?? cleanLabel(name),
      x: points.map(point => formatSweepValue(point.value)),
      y: points.map(point => point.mean[metric] == null ? null : point.mean[metric] * 100),
      error: points.map(point => point.stddev[metric] == null ? null : point.stddev[metric] * 100),
    }
  })
  return <div className="qh-results">
    <div className="qh-result-heading">
      <div><h2>Sweep results</h2><p>{studies[result.kind].name}</p></div>
      <div className="qh-actions" aria-label="Download results">
        {(['csv', 'json'] as const).map(format => <button key={format} className="qh-secondary" type="button" onClick={() => exportRun(format)}>
          <ArrowDownToLine size={14} />{format.toUpperCase()}</button>)}
      </div>
    </div>
    <dl className="qh-metrics">
      <Metric label="Accepted outcomes" value={result.success_count.toLocaleString()} />
      <Metric label="Rejected outcomes" value={result.failure_count.toLocaleString()} />
      <Metric label="Repetitions per point" value={result.repetitions} />
      <Metric label="Execution time" value={`${fixed(result.execution_seconds, 2)} s`} />
    </dl>
    <ResultPanel title="Response curve">
      <div className="qh-metric-select"><Choice label="Measure" value={metric} options={metrics} names={metricNames} onChange={setMetric} /></div>
      <SweepPlot series={series} xLabel={studies[result.kind].axis} yLabel={`${metricNames[metric]} (%)`} />
      {result.uncertainty && <p className="qh-caption">{result.uncertainty}</p>}
      {result.measurement && <p className="qh-caption">{result.measurement}</p>}
    </ResultPanel>
    <ResultPanel title="Point estimates">
      <div className="qh-table-scroll"><table className="qh-table qh-study-table">
        <thead><tr><th scope="col">Parameter</th><th scope="col">Series</th><th scope="col">Mean</th><th scope="col">SD</th><th scope="col">Accepted</th><th scope="col">Rejected</th></tr></thead>
        <tbody>{result.points.map((point, index) => <tr key={index}>
          <th scope="row">{formatSweepValue(point.value)}</th>
          <td>{cleanLabel(point.series)}</td>
          <td>{percentage(point.mean[metric])}</td>
          <td>{percentage(point.stddev[metric])}</td>
          <td>{point.success_count.toLocaleString()}</td>
          <td>{point.failure_count.toLocaleString()}</td>
        </tr>)}</tbody>
      </table></div>
    </ResultPanel>
    <details className="qh-details"><summary>Run metadata</summary>
      <p className="qh-caption">{result.simulator}</p>
      <dl className="qh-registers">
        <div><dt>Seed</dt><dd>{result.seed}</dd></div>
        {result.shots != null && <div><dt>Shots per repetition</dt><dd>{result.shots}</dd></div>}
        {result.attempts_per_bit != null && <div><dt>Attempts per bit</dt><dd>{result.attempts_per_bit}</dd></div>}
        {Object.entries(result.versions ?? {}).map(([library, version]) => <div key={library}><dt>{library}</dt><dd>{version}</dd></div>)}
      </dl>
    </details>
  </div>
}

function parseStudyValues(study: Study, values: string) {
  const parts = values.split(',').map(value => value.trim()).filter(Boolean)
  if (parts.length < 1 || parts.length > 12) throw new Error('Enter between 1 and 12 parameter values.')
  if (study === 'architecture') return parts.map(value => value.toLowerCase())
  if (study === 'input') return parts.map(value => {
    const angles = value.match(/^angles\(([^/]+)\/([^)]+)\)$/i)
    if (!angles) return value.toLowerCase()
    const theta = Number(angles[1])
    const phi = Number(angles[2])
    if (!Number.isFinite(theta) || !Number.isFinite(phi)) throw new Error('Enter finite angles in radians.')
    return { theta, phi }
  })
  return parts.map(value => {
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) throw new Error('Enter comma-separated numbers.')
    return parsed
  })
}

function Experiments({ signedIn, token }: { signedIn?: boolean; token?: string }) {
  const [study, setStudy] = useState<Study>('noise')
  const [values, setValues] = useState(studies.noise.values)
  const [state, setState] = useState<string>('plus-i')
  const [config, setConfig] = useState(defaultConfig)
  const [seed, setSeed] = useState(42)
  const [repetitions, setRepetitions] = useState(3)
  const [shots, setShots] = useState(128)
  const [classicalMode, setClassicalMode] = useState<'text' | 'image'>('text')
  const [message, setMessage] = useState('Q')
  const [size, setSize] = useState<'8' | '16'>('8')
  const [sample, setSample] = useState<'orbit' | 'constellation'>('orbit')
  const [threshold, setThreshold] = useState(128)
  const [attempts, setAttempts] = useState(8)
  const [run, setRun] = useState<Experiment | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const runId = searchParams.get('run')
  const [historyRuns, setHistoryRuns] = useState<Experiment[]>([])
  const [historyError, setHistoryError] = useState('')
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  const [unavailableRun, setUnavailableRun] = useState<string | null>(null)
  const activeRun = run?.id === runId ? run : null
  const running = Boolean(runId && unavailableRun !== runId && (!activeRun || activeRun.status === 'queued' || activeRun.status === 'running'))

  useEffect(() => {
    if (!runId) return
    const controller = new AbortController()
    let timer = 0
    let events: EventSource | undefined
    async function check() {
      try {
        const update = await request<Experiment>(`/api/experiments/${encodeURIComponent(runId!)}`, token, { signal: controller.signal })
        if (!controller.signal.aborted) setRun(update)
        return update.status === 'queued' || update.status === 'running'
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError((failure as Error).message)
          setRun(null)
          setUnavailableRun(runId)
        }
        return false
      }
    }
    function schedule() {
      timer = window.setTimeout(async () => {
        if (await check() && !controller.signal.aborted) schedule()
      }, 900)
    }
    void check().then(pending => {
      if (!pending || controller.signal.aborted) return
      if (token || typeof EventSource === 'undefined') {
        schedule()
        return
      }
      events = new EventSource(`/api/experiments/${encodeURIComponent(runId)}/events`)
      events.onmessage = event => {
        const update = JSON.parse(event.data) as Experiment
        setRun(update)
        if (update.status === 'complete' || update.status === 'failed') events?.close()
      }
      events.onerror = () => {
        events?.close()
        if (!controller.signal.aborted) schedule()
      }
    })
    return () => {
      controller.abort()
      events?.close()
      window.clearTimeout(timer)
    }
  }, [runId, token])

  useEffect(() => {
    if (!signedIn && !token) return
    const controller = new AbortController()
    request<{ experiments: Experiment[] }>('/api/experiments', token, { signal: controller.signal })
      .then(response => { if (!controller.signal.aborted) setHistoryRuns(response.experiments) })
      .catch(failure => { if (!controller.signal.aborted) setHistoryError((failure as Error).message) })
    return () => controller.abort()
  }, [signedIn, token, activeRun?.status])

  function selectStudy(next: Study) {
    setStudy(next)
    setValues(next === 'radiation' ? Array.from({ length: config.black_hole_qubits + 2 }, (_, index) => index).join(', ') : studies[next].values)
  }

  function openRun(id: string) {
    if (runId === id) return
    setUnavailableRun(null)
    setError('')
    setSearchParams({ run: id }, { replace: true })
  }

  async function launch(event: FormEvent) {
    event.preventDefault()
    setStarting(true)
    setError('')
    try {
      if (study === 'classical' && classicalMode === 'text' && new TextEncoder().encode(message).length > 48) {
        throw new Error('Use a message of 48 UTF-8 bytes or less.')
      }
      const extras = study === 'classical' ? {
        classical_mode: classicalMode, attempts_per_bit: attempts,
        ...(classicalMode === 'text' ? { text: message } : { sample, size: Number(size), threshold }),
      } : { state }
      const noise = study === 'classical' && config.noise === 'none' ? 'depolarizing' : config.noise
      const payload = { kind: study, values: parseStudyValues(study, values), config: { ...config, noise, ...extras }, seed, repetitions, shots }
      const started = await request<Experiment>('/api/experiments', token, { method: 'POST', body: JSON.stringify(payload) })
      openRun(started.id)
      setRun(started)
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setStarting(false)
    }
  }

  async function exportRun(format: 'csv' | 'json') {
    if (!activeRun) return
    try {
      const response = await fetch(`/api/experiments/${encodeURIComponent(activeRun.id)}/export?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      })
      if (!response.ok) throw new Error(`Download failed (${response.status}).`)
      const objectUrl = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = `q-horizon-${activeRun.id}.${format}`
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    } catch (failure) {
      setError((failure as Error).message)
    }
  }

  const progress = activeRun?.progress ?? 0
  return <>
    <header className="qh-lab-heading"><div><h1>Research Lab</h1><p>Design reproducible parameter sweeps and compare recovery outcomes.</p></div><FlaskConical aria-hidden="true" size={30} /></header>
    <div className="qh-workbench">
      <form className="qh-config" onSubmit={launch}>
        <div className="qh-config-header"><FlaskConical size={19} /><h2>Experiment design</h2></div>
        <Choice label="Study" value={study} options={Object.keys(studies) as Study[]} onChange={selectStudy}
          names={Object.fromEntries(Object.entries(studies).map(([key, definition]) => [key, definition.name]))} />
        <Field label="Parameter values" hint={study === 'input' ? 'Presets or angles(θ/φ), separated by commas. Use radians.' : `${studies[study].axis}. Separate values with commas.`}>
          <textarea value={values} onChange={event => setValues(event.target.value)} rows={2} required />
        </Field>
        {study !== 'input' && study !== 'classical' && <Choice label="Input state" value={state} options={standardStates} onChange={setState} names={stateLabels} />}
        <ConfigTitle>Scrambling circuit</ConfigTitle>
        <CircuitControls config={config} onChange={setConfig} omit={study} />
        {study !== 'noise' && <><ConfigTitle>Noise model</ConfigTitle><NoiseControls config={config} onChange={setConfig} strength={study !== 'classical'} /></>}
        {study === 'classical' && <>
          <ConfigTitle>Payload</ConfigTitle>
          <Choice label="Information type" value={classicalMode} options={['text', 'image']} onChange={setClassicalMode} />
          {classicalMode === 'text'
            ? <Field label="Message"><input value={message} onChange={event => setMessage(event.target.value)} required maxLength={48} /></Field>
            : <>
              <Choice label="Sample image" value={sample} options={['orbit', 'constellation']} onChange={setSample} />
              <div className="qh-fields-two">
                <Choice label="Resolution" value={size} options={['8', '16']} onChange={setSize} names={{ '8': '8 × 8', '16': '16 × 16' }} />
                <NumberField label="Threshold" value={threshold} onChange={setThreshold} min={0} max={255} />
              </div>
            </>}
        </>}
        <ConfigTitle>Sampling</ConfigTitle>
        <div className="qh-fields-two">
          <NumberField label="Seed" value={seed} onChange={setSeed} min={0} max={4294967295} />
          <NumberField label="Repetitions" value={repetitions} onChange={setRepetitions} min={1} max={8} />
        </div>
        {study === 'classical' ? <NumberField label="Attempts per bit" value={attempts} onChange={setAttempts} min={1} max={64} />
          : <NumberField label="Shots per repetition" value={shots} onChange={setShots} min={1} max={4096} />}
        {error && <Notice error={error} />}
        <button type="submit" className="qh-submit" disabled={starting || running}>{starting || running ? 'Running experiment…' : 'Run experiment'}</button>
      </form>
      <div className="qh-output" aria-busy={running}>
        {running ? <section className="qh-progress" aria-live="polite">
          <Activity aria-hidden="true" size={24} />
          <h2>{activeRun?.status === 'queued' ? 'Experiment queued' : 'Experiment in progress'}</h2>
          <progress value={progress} max={1} aria-label="Experiment progress" />
          <span>{Math.round(progress * 100)}%</span>
        </section> : activeRun?.status === 'failed' ? <Notice error={activeRun.error || 'The experiment failed.'} />
          : activeRun?.result ? <SweepResults key={activeRun.id} result={activeRun.result} exportRun={exportRun} />
            : <EmptyView experiment />}
      </div>
    </div>
    {(signedIn || token) && <section className="qh-history">
      <h2>Experiment history</h2>
      {historyError && <Notice error={historyError} />}
      {historyRuns.length ? <ul>{historyRuns.map(item => <li key={item.id}><button type="button" onClick={() => openRun(item.id)}>
        <span>{item.config?.kind ? studies[item.config.kind].name : 'Parameter sweep'}</span>
        {item.created_at && <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>}
        <span className="qh-run-status">{cleanLabel(item.status)}</span><ChevronRight size={16} />
      </button></li>)}</ul> : <p>Completed and active runs saved to this account appear here.</p>}
    </section>}
  </>
}

export default function Labs({ page, signedIn, token }: { page: 'lab' | 'experiments'; signedIn?: boolean; token?: string }) {
  return <section className="qh-labs">
    {page === 'lab' ? <Laboratory token={token} /> : <Experiments token={token} signedIn={signedIn} />}
  </section>
}
