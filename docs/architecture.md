# Digital twin simulation architecture

## Purpose and data flow

The service accepts one bounded scenario, validates it, runs a pure interval-by-interval energy balance, and persists the resulting report. A scenario contains a stable ID, equally sized demand and generation profiles, battery limits, initial state of charge, and round-trip efficiency. Profiles are ordered intervals and are limited to 96 entries.

```text
JSON request -> strict validation -> deterministic battery model
                                      -> interval results + totals
                                      -> serialized atomic JSON write
```

## Energy model

For each interval, generation first serves demand. A surplus charges the battery up to the configured per-interval limit and remaining capacity; any remainder is exported. A deficit draws from the battery up to the discharge limit and available energy; any remainder is imported. The round-trip efficiency is split evenly between charging and discharging using its square root, so a full charge/discharge cycle has the requested combined efficiency. State of charge is clamped to `[0, batteryCapacityKwh]`.

The result includes the demand, generation, charge/discharge, grid import/export, and ending state of charge for every interval, plus totals. Numeric output is rounded to six decimal places. The same valid input always yields the same output; there is no clock, random number, network feed, or external state in the model.

## Service and persistence

`src/server.mjs` limits JSON request bodies to 64 KiB, accepts only the simulation routes listed in the README, serializes writes to protect unique IDs from concurrent submissions in one process, and stores records under `ECO_DATA_DIR` (default `.data`). Writes use a temporary sibling file and rename it atomically. Keep this local starter on loopback; the API does not authenticate callers or coordinate multiple server processes.

## Explicit omissions

The model is not a network power-flow solver and has no voltage/frequency model, reserve scheduling, battery health, tariffs, forecast uncertainty, or equipment-control interface. Results are illustrative and are not operating instructions.
