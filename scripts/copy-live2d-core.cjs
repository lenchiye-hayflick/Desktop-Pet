const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const nodeModules = path.join(root, "node_modules");
const targetDir = path.join(root, "public", "vendor");
const target = path.join(targetDir, "live2dcubismcore.min.js");

function findFile(dir, fileName, depth = 0) {
  if (depth > 5 || !fs.existsSync(dir)) return null;

  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase()) {
      return fullPath;
    }

    if (entry.isDirectory()) {
      const found = findFile(fullPath, fileName, depth + 1);
      if (found) return found;
    }
  }

  return null;
}

fs.mkdirSync(targetDir, { recursive: true });

if (fs.existsSync(target)) {
  process.exit(0);
}

const source = findFile(nodeModules, "live2dcubismcore.min.js");

if (!source) {
  console.warn("live2dcubismcore.min.js was not found in node_modules.");
  process.exit(0);
}

fs.copyFileSync(source, target);
console.log(`Copied ${path.relative(root, source)} to public/vendor/.`);
