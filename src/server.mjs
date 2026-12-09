import { createServer } from "node:http";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { simulateScenario } from "./energy-model.mjs";

const port = Number(process.env.PORT ?? 4173);
const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_DATA_DIRECTORY = path.resolve(process.env.ECO_DATA_DIR ?? ".data");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJsonBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) throw new HttpError(413, "request body is too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "request body must be valid JSON");
  }
}

async function loadSimulations(dataDirectory) {
  await mkdir(dataDirectory, { recursive: true });
  const file = path.join(dataDirectory, "simulations.json");
  try {
    const records = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(records)) throw new Error("simulation data must be an array");
    return records;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function saveSimulations(dataDirectory, records) {
  await mkdir(dataDirectory, { recursive: true });
  const file = path.join(dataDirectory, "simulations.json");
  const temporaryFile = `${file}.tmp`;
  try {
    await writeFile(temporaryFile, JSON.stringify(records, null, 2), "utf8");
    await rename(temporaryFile, file);
  } catch (error) {
    await rm(temporaryFile, { force: true });
    throw error;
  }
}

function send(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

export function createApp({ dataDirectory = DEFAULT_DATA_DIRECTORY } = {}) {
  const directory = path.resolve(dataDirectory);
  let writeQueue = Promise.resolve();

  async function serializeWrite(operation) {
    const result = writeQueue.then(operation, operation);
    writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  return createServer(async (request, response) => {
    try {
      if (request.method === "GET" && request.url === "/health") {
        return send(response, 200, { status: "ok", service: "eco-energy-digital-twin" });
      }

      if (request.method === "GET" && request.url === "/simulations") {
        const simulations = await loadSimulations(directory);
        return send(response, 200, { simulations });
      }

      if (request.method === "POST" && request.url === "/simulations") {
        const simulation = await readJsonBody(request);
        const result = simulateScenario(simulation);
        return await serializeWrite(async () => {
          const records = await loadSimulations(directory);
          if (records.some((record) => record.id === result.id)) {
            return send(response, 409, { error: "simulation id already exists" });
          }
          records.push(result);
          await saveSimulations(directory, records);
          return send(response, 201, result);
        });
      }

      return send(response, 404, { error: "not found" });
    } catch (error) {
      if (!response.headersSent) {
        const status = error instanceof HttpError ? error.status : error instanceof TypeError || error instanceof RangeError ? 400 : 500;
        send(response, status, { error: error instanceof Error ? error.message : "request failed" });
      }
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  createApp().listen(port, "127.0.0.1", () => {
    console.log(`eco-energy-digital-twin listening on http://127.0.0.1:${port}`);
  });
}
