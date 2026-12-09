# eco-energy-digital-twin

A deterministic, bounded energy-system simulator. It models how a fixed demand and generation profile interacts with a battery, then records per-step state of charge, grid imports, and exports. It is a planning/demo model—not a live grid controller.

## What it does

- Simulates up to 96 ordered energy intervals per scenario.
- Applies battery capacity, charge/discharge limits, and round-trip efficiency.
- Returns deterministic interval and aggregate energy balances.
- Stores named results as local JSON records with atomic file replacement.
- Exposes a small HTTP API and static project documentation.

No random inputs, external telemetry, control commands, or third-party services are used.

## Run locally

Requires Node.js 22 or newer; there are no runtime dependencies.

```powershell
npm ci
npm run lint
npm test
npm run build
npm start
```

The service binds to `127.0.0.1:4173` by default. Set `PORT` to change the port and `ECO_DATA_DIR` to choose the local data directory.

## API

- `GET /health` — service status.
- `GET /simulations` — saved simulation results.
- `POST /simulations` — validate, simulate, and save one scenario.

Example request:

```json
{
  "id": "microgrid-day-1",
  "demandKwh": [2, 6, 1],
  "generationKwh": [5, 1, 1],
  "batteryCapacityKwh": 2,
  "initialSocKwh": 0,
  "maxChargeKwh": 2,
  "maxDischargeKwh": 1,
  "roundTripEfficiency": 1
}
```

Send it to `http://127.0.0.1:4173/simulations` with `Content-Type: application/json`. IDs are unique. Profiles must have the same 1–96 entries; each energy value is finite and between 0 and 1,000,000 kWh. Initial charge cannot exceed capacity, and efficiency must be greater than zero and at most one. Requests are limited to 64 KiB.

## Architecture

- `src/energy-model.mjs` validates scenario inputs and performs the pure simulation.
- `src/server.mjs` provides HTTP handling, bounded JSON input, serialized writes, and local persistence.
- `test/server.test.mjs` covers energy balances, validation limits, persistence, duplicate submissions, and malformed/oversized requests.
- `docs/architecture.md` explains the model and its boundaries; `docs/index.html` is the project-specific Pages landing page.

See [docs/architecture.md](docs/architecture.md) for calculation details.

## Safety and scope

This is a deterministic educational/planning model. It does not represent a complete electrical network, battery degradation, ramp constraints, tariffs, forecast uncertainty, or protection systems. It must not be used to control equipment or replace engineering review. The API has no authentication and is intended for local development only.
