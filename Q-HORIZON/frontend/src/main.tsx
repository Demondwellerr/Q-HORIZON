import { lazy, StrictMode, Suspense, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Menu, X } from 'lucide-react'
import '@fontsource/space-grotesk/latin-400.css'
import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-600.css'
import '@fontsource/space-grotesk/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './global.css'
import { apiDetail } from './session'

const Landing = lazy(() => import('./Landing'))
const Labs = lazy(() => import('./Labs'))
type User = { id: string; email: string }

function Header({ user }: { user: User | null }) {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  useEffect(() => setOpen(false), [location.pathname])
  return (
    <header className="site-header">
      <Link className="brand" to="/" aria-label="Q-Horizon home">
        <img src="/horizon-icon.svg" alt="" width="34" height="34" />
        <span>Q<span className="brand-dash">–</span>HORIZON</span>
      </Link>
      <button className="menu-toggle" aria-label={open ? 'Close navigation' : 'Open navigation'}
        aria-expanded={open} aria-controls="site-links" onClick={() => setOpen(!open)}>
        {open ? <X size={22} /> : <Menu size={22} />}
      </button>
      <nav className={open ? 'site-links is-open' : 'site-links'} id="site-links" aria-label="Main navigation">
        <NavLink to="/lab">Simulation</NavLink>
        <NavLink to="/experiments">Experiments</NavLink>
        <NavLink to="/method">Method</NavLink>
        <NavLink to="/account" className="site-account">{user ? 'Account' : 'Sign in'}</NavLink>
      </nav>
    </header>
  )
}

function Account({ user, setUser }: { user: User | null; setUser: (user: User | null) => void }) {
  const [register, setRegister] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/auth/' + (register ? 'register' : 'login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fields.get('email'), password: fields.get('password') }),
      })
      const data: unknown = await response.json()
      if (!response.ok) throw new Error(apiDetail(data, 'Authentication failed'))
      setUser(data as User)
      navigate('/experiments')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' })
      if (!response.ok) throw new Error('The session could not be closed')
      setUser(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The session could not be closed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="reading-layout account-layout">
      <p className="section-caption">Research account</p>
      <h1>{user ? 'Your account' : register ? 'Create an account' : 'Sign in'}</h1>
      {user ? (
        <>
          <p>Signed in as {user.email}.</p>
          <div className="account-actions">
            <Link className="button-primary" to="/experiments">Experiment history</Link>
            <button className="button-outline" type="button" onClick={logout} disabled={busy}>Sign out</button>
          </div>
        </>
      ) : (
        <>
          <p>Save experiments to your private history. You can run simulations and export results without an account.</p>
          <form onSubmit={submit} className="account-form">
            <label>Email<input required name="email" type="email" autoComplete="email" maxLength={254} /></label>
            <label>Password<input required name="password" type="password"
              autoComplete={register ? 'new-password' : 'current-password'} minLength={12} maxLength={128}
              aria-describedby={register ? 'password-length' : undefined} /></label>
            {register && <span id="password-length">Use at least 12 characters.</span>}
            <button className="button-primary" disabled={busy} type="submit">
              {busy ? 'Working…' : register ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <button type="button" className="text-action" onClick={() => { setRegister(!register); setError('') }}>
            {register ? 'Already have an account? Sign in' : 'Create an account'}
          </button>
        </>
      )}
      {error && <p className="account-error" role="alert">{error}</p>}
    </section>
  )
}

function Method() {
  return (
    <article className="reading-layout">
      <p className="section-caption">Research method</p>
      <h1>Reconstructing a quantum state</h1>
      <p>Q-HORIZON uses Qiskit state evolution to study information recovery in a finite-qubit model of an old black hole. Its early radiation is initially Bell-paired with the black-hole register.</p>
      <h2>Encode, scramble, emit</h2>
      <p>A known unitary scrambles the message and black-hole registers. The output is split between accessible radiation and an inaccessible remainder. The experiments vary the accessible fraction and measure how much correlation the radiation carries with a reference.</p>
      <h2>Decode using accessible radiation</h2>
      <p>The decoder prepares an auxiliary Bell pair, applies the conjugate scrambler to its own registers, and Bell-measures the corresponding emitted outputs. Only the selected outcome contributes to the reconstructed state. The inaccessible subsystem is traced out.</p>
      <h2>Interpret the measurements</h2>
      <dl>
        <dt>Conditional fidelity</dt><dd>Overlap between the recovered state and the input, given successful post-selection.</dd>
        <dt>Success probability</dt><dd>Probability of obtaining the required set of Bell measurement outcomes.</dd>
        <dt>Sampled counts</dt><dd>Seeded draws from the simulated Born probabilities. Research plots can show the sample standard deviation across repeated circuit seeds.</dd>
      </dl>
      <h2>References</h2>
      <ul className="method-links">
        <li><a href="https://arxiv.org/abs/0708.4025">Hayden and Preskill · Black Holes as Mirrors</a></li>
        <li><a href="https://arxiv.org/abs/1710.03363">Yoshida and Kitaev · Efficient Decoding</a></li>
        <li><a href="https://doi.org/10.1038/s41586-019-0951-6">Landsman et al. · Verified Quantum Information Scrambling</a></li>
      </ul>
    </article>
  )
}

function App() {
  const [user, setUser] = useState<User | null>(null)
  const { pathname } = useLocation()
  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/auth/me', { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(session => { if (!controller.signal.aborted) setUser(session) })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Header user={user} />
      <main id="main-content">
        <Suspense fallback={<p className="page-loading" role="status">Loading Q-Horizon…</p>}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/lab" element={<Labs page="lab" signedIn={Boolean(user)} />} />
            <Route path="/experiments" element={<Labs page="experiments" signedIn={Boolean(user)} />} />
            <Route path="/method" element={<Method />} />
            <Route path="/account" element={<Account user={user} setUser={setUser} />} />
            <Route path="*" element={<section className="reading-layout"><h1>Page not found</h1><Link to="/">Return home</Link></section>} />
          </Routes>
        </Suspense>
      </main>
      <footer className="site-footer"><span>Q-HORIZON</span><span>Quantum information research platform</span></footer>
    </>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
)
