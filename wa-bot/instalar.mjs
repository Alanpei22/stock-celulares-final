// Lo que hace el instalador en la compu del local, después de bajar Node
// (wa-avisos.js arma el .bat que llama a esto). Va acá y no en el .bat porque
// así se puede probar (tests/test-wa-bot.js) y el .bat queda en diez renglones.
//   node instalar.mjs instalar CLAVE TELEFONO   → baja el bot y lo deja arrancando solo
//   node instalar.mjs quitar                    → lo saca (desinstalar.bat)
import fs from 'fs';
import net from 'net';
import path from 'path';
import { spawnSync } from 'child_process';
import { pathToFileURL } from 'url';

const SITIO = 'https://stock-celulares-final.vercel.app', PUERTO = 47615;
const ARCHIVOS = ['bot.mjs', 'vigia.mjs', 'package.json', 'package-lock.json'];
const crlf = l => l.join('\r\n') + '\r\n';
// Sin la ruta escrita: con un usuario con tilde (José) Windows la leería mal
const INICIO = crlf(['@start "WhatsApp de TechPoint" /min "%LOCALAPPDATA%\\TechPointWhatsApp\\arrancar.bat"']);
const ARRANCAR = crlf(['@echo off', 'title WhatsApp de TechPoint - NO CERRAR', 'cd /d "%~dp0"', 'node\\node.exe vigia.mjs', 'exit']);
const QUITAR = crlf(['@echo off', 'cd /d "%~dp0"', 'node\\node.exe instalar.mjs quitar', 'pause', 'exit']);

// Frena el que esté andando: el vigía mira este archivo. Se espera a que suelte
// el puerto, que es la señal de que terminó.
async function frenar(dir, puerto, max = 25e3) {
  fs.writeFileSync(path.join(dir, 'parar.txt'), 'x');
  for (const fin = Date.now() + max; Date.now() < fin;) {
    const libre = await new Promise(ok => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(puerto, '127.0.0.1', () => s.close(() => ok(true))); });
    if (libre) return true;
    await new Promise(r => setTimeout(r, 700));
  }
  return false;
}

export async function instalar({ dir, inicio, clave, tel, bajar = fetch, npm, decir = console.log, puerto = PUERTO }) {
  if (!/^[0-9a-f]{64}$/.test(clave) || !/^549\d{10}$/.test(tel)) throw new Error('el instalador esta incompleto: bajalo de nuevo desde la app');
  if (!await frenar(dir, puerto)) throw new Error('hay otro abierto: cerra la ventana "WhatsApp de TechPoint" y proba de nuevo');
  decir(' 2 de 3: el bot...');
  for (const f of ARCHIVOS) {
    const r = await bajar(`${SITIO}/wa-bot/${f}`);
    if (!r.ok) throw new Error(`no se pudo bajar ${f} (${r.status})`);
    fs.writeFileSync(path.join(dir, f), Buffer.from(await r.arrayBuffer()));
  }
  decir(' 3 de 3: lo que necesita para hablar con WhatsApp...');
  await npm(dir);
  // Una instalación nueva arranca de cero: la sesión y la memoria de antes, afuera
  for (const f of ['sesion', 'memoria.json']) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ sitio: SITIO, clave, tel }));
  fs.writeFileSync(path.join(dir, 'arrancar.bat'), ARRANCAR);
  fs.writeFileSync(path.join(dir, 'desinstalar.bat'), QUITAR);
  fs.mkdirSync(inicio, { recursive: true });
  fs.writeFileSync(path.join(inicio, 'TechPoint WhatsApp.bat'), INICIO);
  fs.rmSync(path.join(dir, 'parar.txt'), { force: true });
}

export async function quitar({ dir, inicio, decir = console.log, puerto = PUERTO }) {
  await frenar(dir, puerto);
  fs.rmSync(path.join(inicio, 'TechPoint WhatsApp.bat'), { force: true });
  for (const f of ['sesion', 'memoria.json', 'config.json']) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  decir('Listo: ya no arranca mas. En el celular del chip, sacalo de Dispositivos vinculados.');
}

// npm viene adentro del Node que se bajó. --ignore-scripts: ninguna librería
// ejecuta nada al instalarse. "ci": exactamente las versiones del lock.
export function npmDe(nodeExe) {
  return dir => {
    const cli = path.join(path.dirname(nodeExe), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const r = spawnSync(nodeExe, [cli, 'ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit' });
    if (r.status !== 0) throw new Error('no se pudieron bajar las librerias');
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = path.dirname(process.argv[1]), inicio = path.join(process.env.APPDATA || dir, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
  const [que, clave, tel] = process.argv.slice(2);
  (que === 'quitar' ? quitar({ dir, inicio }) : instalar({ dir, inicio, clave, tel, npm: npmDe(process.execPath) }))
    .catch(e => { console.log('\n ' + e.message); process.exit(1); });
}
