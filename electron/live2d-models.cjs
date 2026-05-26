const fs = require("node:fs");
const path = require("node:path");

const FALLBACK_MODELS = [
  {
    id: "penguin",
    label: "Penguin",
    path: "__builtin__penguin__",
  },
  {
    id: "hiyori",
    label: "Hiyori",
    path: "/models/hiyori/Hiyori.model3.json",
  },
];

function listLive2DModels(modelsRoot) {
  try {
    const entries = fs.readdirSync(modelsRoot, { withFileTypes: true });
    const models = entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const id = sanitizeModelId(entry.name);
        if (!id) return null;

        const modelDir = path.join(modelsRoot, entry.name);
        const modelFile = findModelFile(modelDir);
        if (!modelFile) return null;

        return {
          id,
          label: getModelLabel(entry.name),
          path: `/models/${entry.name}/${modelFile}`,
        };
      })
      .filter(Boolean);

    const penguinEntry = {
      id: "penguin",
      label: "Penguin",
      path: "__builtin__penguin__",
    };

    return models.length > 0 ? [penguinEntry, ...models] : FALLBACK_MODELS;
  } catch {
    return FALLBACK_MODELS;
  }
}

function findModelFile(modelDir) {
  const files = fs.readdirSync(modelDir, { withFileTypes: true });
  const directModel = files.find((file) => file.isFile() && file.name.endsWith(".model3.json"));

  return directModel?.name ?? null;
}

function getModelLabel(name) {
  if (name.toLowerCase() === "hiyori") return "Hiyori";

  return name
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function sanitizeModelId(value) {
  const normalized = value.trim().toLowerCase();

  if (!/^[a-z0-9_-]+$/.test(normalized)) return null;

  return normalized;
}

module.exports = {
  FALLBACK_MODELS,
  listLive2DModels,
};
