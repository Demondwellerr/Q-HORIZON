import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Atom, FlaskConical, Radio } from 'lucide-react'
import { Link } from 'react-router-dom'
import './landing.css'

const BlackHoleScene = lazy(() => import('./BlackHoleScene'))

const graphicsOptions = {
  antialias: false,
  alpha: true,
  failIfMajorPerformanceCaveat: true,
  powerPreference: 'high-performance',
} as const

function canRenderBlackHole() {
  const context = document.createElement('canvas').getContext('webgl2', graphicsOptions)
  if (!context || !('getExtension' in context)) return false
  const info = context.getExtension('WEBGL_debug_renderer_info')
  const renderer = info && context.getParameter(info.UNMASKED_RENDERER_WEBGL)
  const software = typeof renderer === 'string' && /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(renderer)
  context.getExtension('WEBGL_lose_context')?.loseContext()
  return !software
}

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

const pathways = [
  {
    title: 'State laboratory',
    description: 'Prepare qubits, apply gates and trace how a quantum state changes.',
    icon: Atom,
    href: '/lab?module=state',
  },
  {
    title: 'Radiation recovery',
    description: 'Scramble a message, then attempt to recover it from accessible radiation and shared entanglement.',
    icon: Radio,
    href: '/lab?module=decode',
  },
  {
    title: 'Research experiments',
    description: 'Sweep noise, circuit depth and radiation access. Inspect and export the simulated results.',
    icon: FlaskConical,
    href: '/experiments',
  },
]

export default function Landing() {
  const pointer = useRef({ x: 0, y: 0 })
  const hero = useRef<HTMLElement>(null)
  const reduceMotion = useReducedMotion()
  const [animateScene, setAnimateScene] = useState(false)
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    setAnimateScene(reduceMotion === false && canRenderBlackHole())
  }, [reduceMotion])

  useEffect(() => {
    const node = hero.current
    if (!node || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  function moveCamera(event: PointerEvent<HTMLElement>) {
    if (reduceMotion || event.pointerType === 'touch') return
    const bounds = event.currentTarget.getBoundingClientRect()
    pointer.current.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1
    pointer.current.y = 1 - ((event.clientY - bounds.top) / bounds.height) * 2
  }

  return (
    <div className="qh-landing">
      <section
        aria-labelledby="qh-landing-title"
        className="qh-hero"
        ref={hero}
        onPointerMove={moveCamera}
        onPointerLeave={() => { pointer.current = { x: 0, y: 0 } }}
      >
        <div className="qh-hero-art" aria-hidden="true">
          <div className="qh-hero-fallback" />
          {animateScene && (
            <SceneBoundary>
              <Suspense fallback={null}>
                <BlackHoleScene graphicsOptions={graphicsOptions} pointer={pointer} visible={visible} />
              </Suspense>
            </SceneBoundary>
          )}
        </div>
        <div className="qh-hero-shade" aria-hidden="true" />
        <div className="qh-hero-content">
          <motion.div
            className="qh-hero-copy"
            initial={reduceMotion ? false : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
          >
            <p className="qh-kicker">Quantum information research</p>
            <h1 id="qh-landing-title">Q<span>-</span>HORIZON</h1>
            <p className="qh-hero-subtitle">Beyond the Event Horizon</p>
            <p className="qh-hero-description">
              Can information survive a black hole? Use quantum circuits to scramble a message
              and test what can be recovered from its radiation.
            </p>
            <div className="qh-hero-actions">
              <Link className="qh-hero-launch" to="/lab">
                Launch Simulation
              </Link>
              <Link className="qh-hero-experiments" to="/experiments">
                Browse experiments
              </Link>
            </div>
          </motion.div>
          <div className="qh-hero-footer">
            <a href="#laboratory" className="qh-hero-scroll">
              Explore the lab
            </a>
            <span className="qh-hero-caption">Black hole · Illustrative view</span>
          </div>
        </div>
      </section>

      <section className="qh-lab-preview" id="laboratory" aria-labelledby="qh-lab-preview-title">
        <div className="qh-preview-header">
          <h2 id="qh-lab-preview-title">Explore the laboratory</h2>
          <p>Follow the information from a single qubit to a finite-qubit model of black hole radiation.</p>
        </div>
        <div className="qh-pathways">
          {pathways.map(({ title, description, icon: Icon, href }) => (
            <Link className="qh-pathway" to={href} key={title}>
              <Icon className="qh-pathway-icon" size={24} strokeWidth={1.6} aria-hidden="true" />
              <h3>{title}</h3>
              <p>{description}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
