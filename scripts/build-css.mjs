import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const stylesDir = join(root, "src", "styles");

// Orden estable: base, canvas, ajustes, embed (si existe) y widgets.
const sources = [
  join(stylesDir, "base.css"),
  join(stylesDir, "canvas.css"),
  join(stylesDir, "settings.css"),
];

const embed = join(stylesDir, "embed.css");
if (existsSync(embed)) sources.push(embed);

const widgetsDir = join(stylesDir, "widgets");
if (existsSync(widgetsDir)) {
  for (const name of readdirSync(widgetsDir).sort()) {
    if (name.endsWith(".css")) sources.push(join(widgetsDir, name));
  }
}

const chunks = [];
for (const file of sources) {
  if (!existsSync(file)) continue;
  const content = readFileSync(file, "utf8").trim();
  if (content) chunks.push(content);
}

writeFileSync(join(root, "styles.css"), `${chunks.join("\n\n")}\n`);
console.log(`styles.css generado (${chunks.length} fuentes)`);
