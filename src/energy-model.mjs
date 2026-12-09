const MAX_STEPS = 96;
const MAX_ENERGY_KWH = 1_000_000;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const SCENARIO_FIELDS = new Set([
  "id",
  "demandKwh",
  "generationKwh",
  "batteryCapacityKwh",
  "initialSocKwh",
  "maxChargeKwh",
  "maxDischargeKwh",
  "roundTripEfficiency",
]);

function requireEnergy(value, field) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_ENERGY_KWH) {
    throw new TypeError(`${field} must be a finite number from 0 to ${MAX_ENERGY_KWH}`);
  }
  return value;
}

function round(value) {
  return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000;
}

export function validateScenario(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("scenario must be an object");
  }
  for (const field of Object.keys(input)) {
    if (!SCENARIO_FIELDS.has(field)) throw new TypeError(`unexpected scenario field: ${field}`);
  }
  if (typeof input.id !== "string" || !ID_PATTERN.test(input.id)) {
    throw new TypeError("id must be 1-80 safe characters");
  }
  if (!Array.isArray(input.demandKwh) || !Array.isArray(input.generationKwh)) {
    throw new TypeError("demandKwh and generationKwh must be arrays");
  }
  if (input.demandKwh.length < 1 || input.demandKwh.length > MAX_STEPS) {
    throw new RangeError(`profiles must contain 1 to ${MAX_STEPS} steps`);
  }
  if (input.generationKwh.length !== input.demandKwh.length) {
    throw new RangeError("demand and generation profiles must have equal lengths");
  }
  const demandKwh = input.demandKwh.map((value, index) => requireEnergy(value, `demandKwh[${index}]`));
  const generationKwh = input.generationKwh.map((value, index) => requireEnergy(value, `generationKwh[${index}]`));
  const batteryCapacityKwh = requireEnergy(input.batteryCapacityKwh, "batteryCapacityKwh");
  const initialSocKwh = requireEnergy(input.initialSocKwh, "initialSocKwh");
  const maxChargeKwh = requireEnergy(input.maxChargeKwh, "maxChargeKwh");
  const maxDischargeKwh = requireEnergy(input.maxDischargeKwh, "maxDischargeKwh");
  if (initialSocKwh > batteryCapacityKwh) {
    throw new RangeError("initialSocKwh cannot exceed batteryCapacityKwh");
  }
  if (typeof input.roundTripEfficiency !== "number" || !Number.isFinite(input.roundTripEfficiency)
    || input.roundTripEfficiency <= 0 || input.roundTripEfficiency > 1) {
    throw new RangeError("roundTripEfficiency must be greater than 0 and at most 1");
  }
  return {
    id: input.id,
    demandKwh,
    generationKwh,
    batteryCapacityKwh,
    initialSocKwh,
    maxChargeKwh,
    maxDischargeKwh,
    roundTripEfficiency: input.roundTripEfficiency,
  };
}

export function simulateScenario(input) {
  const scenario = validateScenario(input);
  const directionalEfficiency = Math.sqrt(scenario.roundTripEfficiency);
  let stateOfChargeKwh = scenario.initialSocKwh;
  let totalImportKwh = 0;
  let totalExportKwh = 0;
  const steps = scenario.demandKwh.map((demandKwh, index) => {
    const generationKwh = scenario.generationKwh[index];
    const balanceKwh = generationKwh - demandKwh;
    let chargeKwh = 0;
    let dischargeKwh = 0;
    let gridImportKwh = 0;
    let gridExportKwh = 0;

    if (balanceKwh > 0) {
      chargeKwh = Math.min(
        balanceKwh,
        scenario.maxChargeKwh,
        (scenario.batteryCapacityKwh - stateOfChargeKwh) / directionalEfficiency,
      );
      stateOfChargeKwh += chargeKwh * directionalEfficiency;
      gridExportKwh = balanceKwh - chargeKwh;
    } else if (balanceKwh < 0) {
      const deficitKwh = -balanceKwh;
      dischargeKwh = Math.min(
        deficitKwh,
        scenario.maxDischargeKwh,
        stateOfChargeKwh * directionalEfficiency,
      );
      stateOfChargeKwh -= dischargeKwh / directionalEfficiency;
      gridImportKwh = deficitKwh - dischargeKwh;
    }

    stateOfChargeKwh = Math.min(scenario.batteryCapacityKwh, Math.max(0, stateOfChargeKwh));
    totalImportKwh += gridImportKwh;
    totalExportKwh += gridExportKwh;
    return {
      step: index + 1,
      demandKwh: round(demandKwh),
      generationKwh: round(generationKwh),
      chargeKwh: round(chargeKwh),
      dischargeKwh: round(dischargeKwh),
      gridImportKwh: round(gridImportKwh),
      gridExportKwh: round(gridExportKwh),
      stateOfChargeKwh: round(stateOfChargeKwh),
    };
  });

  return {
    id: scenario.id,
    stepCount: steps.length,
    summary: {
      totalDemandKwh: round(scenario.demandKwh.reduce((sum, value) => sum + value, 0)),
      totalGenerationKwh: round(scenario.generationKwh.reduce((sum, value) => sum + value, 0)),
      totalImportKwh: round(totalImportKwh),
      totalExportKwh: round(totalExportKwh),
      finalStateOfChargeKwh: round(stateOfChargeKwh),
    },
    steps,
  };
}
