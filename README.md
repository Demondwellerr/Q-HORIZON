# Q-HORIZON · Beyond the Event Horizon

Q-HORIZON is a computational research platform for studying whether a scrambled qubit can be recovered from accessible radiation in a finite quantum circuit. It combines a React simulation interface, a Qiskit and Qiskit Aer engine, and a FastAPI research service backed by PostgreSQL.

## Run locally

Docker with Compose v2 is the simplest setup. Copy the example environment file and generate two independent secrets.

```sh
cp .env.example .env
openssl rand -hex 32
openssl rand -hex 32
```

Enter the generated values as `POSTGRES_PASSWORD` and `JWT_SECRET` in `.env`, then run:

```sh
docker compose up --build
```

Open <http://localhost:8080>. The API container runs the Alembic migration on startup. The Compose web port is bound to loopback. Under HTTPS, set `COOKIE_SECURE=true`. Keep `.env` out of version control.

For development outside Docker, use **Python 3.12**, **Node.js 22.12 or later**, and **PostgreSQL 16**. Python dependencies are pinned in `backend/requirements.txt` and npm resolves pinned versions from `frontend/package-lock.json`.

```sh
cd backend
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
export DATABASE_URL='postgresql+psycopg://USER:PASSWORD@localhost:5432/qhorizon'
export JWT_SECRET="$(openssl rand -hex 32)"
export COOKIE_SECURE=false
alembic upgrade head
uvicorn qhorizon.api:app --port 8000
```

In a second terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>. Set `API_TARGET` before starting Vite if FastAPI uses a different address. Run a single FastAPI process because it owns the experiment worker. PostgreSQL preserves completed runs and queued jobs. If the process restarts during a run, that run is marked failed and can be submitted again. The API schema is available at port 8000 on `/docs` in this development setup.

## Use the laboratory

| Module | Measurements and controls |
| --- | --- |
| Quantum state | Prepare named, angular, or complex-amplitude states. Apply gates and inspect the Bloch vector, density matrix, measurement probabilities, and sampled tomography. |
| Teleportation | Prepare an entangled pair, sample the four Bell outcomes, apply classical corrections, and measure recovered-state fidelity with optional noise. |
| Scrambling | Split the output of a configurable, seeded scrambler between inaccessible and emitted qubits. Inspect entropies and reference correlations for each subsystem. |
| Radiation decoder | Apply the conjugate scrambler on the decoder's inputs, post-select Bell outcomes, and measure conditional pure-state and entanglement fidelity alongside success probability. |
| Text recovery | Encode up to 48 UTF-8 bytes, sample accepted measurements, and compare recovered bits and characters. A question mark denotes an unrecovered bit. |
| Image recovery | Upload a PNG or JPEG up to 5 MiB or choose a sample. The pipeline converts the image to 8×8 or 16×16 thresholded pixels. Orange denotes unrecovered pixels. |

The image demonstration recovers the thresholded representation. Resizing, grayscale conversion, and thresholding discard some of the original file's information.

## Reproduce a study

Open **Experiments** to sweep channel noise, scrambler depth, accessible radiation, circuit architecture, input state, or classical recovery. The three supported noise channels are tested as separate series in the noise study. The experiments retain the requested configuration, per-repetition configuration and seeds, raw outcomes, simulator versions, execution times, counts, means, and sample standard deviations. Plots use completed simulation results. Error bars represent sample standard deviation across repetitions where at least two repeated measurements are available.

A useful starting control is an **Identity** architecture with one black-hole qubit and ideal noise. Sweep accessible radiation from zero through two qubits. With zero radiation, the Bell post-selection succeeds vacuously and conditional fidelity is 0.5. With full radiation, fidelity rises to 1 and post-selection succeeds with probability 0.25.

Download complete runs as CSV or JSON. Sign in before submitting a study to save it in your private history. Anonymous runs can be revisited using their run ID and do not appear in account history. The simulations and downloads are available without signing in. Accounts use Argon2 password hashing and short-lived JWTs in HttpOnly, SameSite cookies.

See [the protocol derivation and validation limits](docs/protocol.md) for the register definitions, Bell projection, noise placement, sampling method, and papers. The model assumes access to early radiation and a known scrambler. Its cinematic visualization illustrates the setting, and the model contains no physical black hole or gravitational dynamics.

The web laboratory accepts one to four black-hole qubits, plus a one-qubit message. Direct Python calls support up to five black-hole qubits.

## Verify

```sh
cd backend
pytest
```

```sh
cd frontend
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Playwright needs the running API, frontend, and PostgreSQL. Its default base URL is the Compose port. Set `PLAYWRIGHT_BASE_URL` to test a Vite development server. GitHub Actions runs the Python tests, TypeScript build, Vitest, and Playwright.
