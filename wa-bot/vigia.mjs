// El vigía: mantiene andando el bot (bot.mjs) en la compu del local.
// Cada vez que arranca baja la última versión; si el bot se cae, lo levanta a
// los 15 segundos; si aparece parar.txt (lo crea el instalador o el
// desinstalador), lo frena y se va.
import fs from 'fs';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { pathToFileURL } from 'url';

const espera = ms => new Promise(r => setTimeout(r, ms));

export async function actualizar(dir, sitio, bajar = fetch) {
  const nuevo = path.join(dir, 'nuevo.mjs');
  try {
    const r = await bajar(sitio + '/wa-bot/bot.mjs', { signal: AbortSignal.timeout(20e3), cache: 'no-store' });
    if (!r.ok) return false;
    fs.writeFileSync(nuevo, Buffer.from(await r.arrayBuffer()));
    // Una página de error no es el bot: si no es un programa que se pueda leer, queda el de antes
    if (!/crearBot/.test(fs.readFileSync(nuevo, 'utf8')) || spawnSync(process.execPath, ['--check', nuevo]).status !== 0) return false;
    fs.renameSync(nuevo, path.join(dir, 'bot.mjs'));
    return true;
  } catch { return false; } finally { fs.rmSync(nuevo, { force: true }); }
}

export async function vigilar(dir, { pausa = 15e3, mirar = 2e3, bajar } = {}) {
  const parar = () => fs.existsSync(path.join(dir, 'parar.txt'));
  const sitio = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).sitio;
  while (!parar()) {
    await actualizar(dir, sitio, bajar);
    const hijo = spawn(process.execPath, [path.join(dir, 'bot.mjs')], { cwd: dir, stdio: 'inherit' });
    const reloj = setInterval(() => { if (parar()) hijo.kill(); }, mirar);
    const cod = await new Promise(ok => { hijo.once('exit', ok); hijo.once('error', () => ok(1)); });
    clearInterval(reloj);
    if (cod === 7) return 'ya hay otro';
    for (let t = 0; t < pausa && !parar(); t += mirar) await espera(Math.min(mirar, pausa));
  }
  return 'frenado';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) vigilar(path.dirname(process.argv[1])).catch(e => { console.log(e.message); process.exit(1); });
