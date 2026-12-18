// Zoekt de KV-opslag van de worker op (of maakt ze aan) en zet de id in wrangler.toml.
// Wordt gebruikt door .github/workflows/deploy-worker.yml.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const NAME = 'trot-strava-kv';
const wrangler = (...args) =>
  execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

function find() {
  const out = wrangler('kv', 'namespace', 'list');
  const start = out.search(/^\[/m); // waarschuwingen van wrangler staan soms voor de JSON
  if (start < 0) throw new Error('Onverwacht antwoord van wrangler kv namespace list');
  const list = JSON.parse(out.slice(start));
  return list.find((n) => n.title === NAME || n.title.endsWith('-' + NAME));
}

let ns = find();
if (!ns) {
  console.log('KV-opslag ' + NAME + ' bestaat nog niet, wordt aangemaakt.');
  wrangler('kv', 'namespace', 'create', NAME);
  ns = find();
}
if (!ns) throw new Error('KV-opslag ' + NAME + ' niet gevonden na aanmaken');

const file = new URL('../wrangler.toml', import.meta.url);
const toml = fs.readFileSync(file, 'utf8');
const updated = toml.replace(/(binding = "TROT_KV"\s*\nid = )"[^"]*"/, `$1"${ns.id}"`);
if (updated === toml && !toml.includes(`id = "${ns.id}"`)) throw new Error('Kon de KV-id niet in wrangler.toml zetten');
fs.writeFileSync(file, updated);
console.log('KV-opslag: ' + ns.id);
