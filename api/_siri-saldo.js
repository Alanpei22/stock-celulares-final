// GET /api/siri?k=<clave> (vercel.json → /api/cron?tarea=siri-saldo). No es una
// función propia por el límite de 12 funciones del plan gratis de Vercel.
//
// 🗣️ "Oye Siri, ¿cuánta plata tengo?" (Alan, 13/12). Un atajo del iPhone pide
// esta dirección y Siri lee la respuesta en voz alta: el total, lo del negocio
// por cuenta, lo personal y los gastos fijos que faltan pagar este mes.
//
// Autorización: el atajo no tiene la sesión de la app, así que lleva una
// clave larga al azar que el dueño crea desde la Billetera (⚙️ Ajustes →
// Siri). Acá se guarda SOLO su huella (SHA-256), en la colección de la Caja
// Dueño (caja_dueno_movimientos/billetera-siri), que las reglas dejan leer y
// escribir solo al dueño. En `config` no: ahí también escriben los empleados,
// y uno podría poner su propia clave. Crear una clave nueva anula la anterior.

import admin from 'firebase-admin';
import { createHash, timingSafeEqual } from 'crypto';

function getAdmin() {
  if (admin.apps.length) return admin;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  return admin;
}

export const huella = t => createHash('sha256').update(String(t || '')).digest('hex');
export function claveOk(clave, hashGuardado) {
  if (!clave || String(clave).length < 20 || !hashGuardado) return false;
  const a = Buffer.from(huella(clave)), b = Buffer.from(String(hashGuardado));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function todayAR(ms) {
  return new Date(ms || Date.now()).toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
}

// La misma cuenta que bilEfecto / bilDesdeInicio de billetera.js
const CUENTAS = ['efectivo', 'banco', 'mp'];
const cta = c => (CUENTAS.includes(c) ? c : 'efectivo');
function esAjusteCero(m) { return !!m && m.tipo === 'ajuste' && (m.origen === 'cero' || m.desc === 'Billetera: empecé de cero'); }
export function cuentasDe(movs, inicio, dias) {
  const sumados = Array.isArray(dias) ? dias : [];
  const c = { efectivo: 0, banco: 0, mp: 0 };
  (movs || []).forEach(m => {
    if (!m) return;
    if (inicio && (esAjusteCero(m) || !(String(m.ts || ((m.fecha || '') + 'T23:59:59')) > inicio || sumados.includes(m.fecha)))) return;
    const monto = Number(m.monto) || 0;
    if (m.tipo === 'egreso') c[cta(m.cuenta)] -= monto;
    else if (m.tipo === 'pase') { c[cta(m.cuenta)] -= monto; c[cta(m.cuentaDestino)] += monto; }
    else c[cta(m.cuenta)] += monto;   // ingreso o ajuste
  });
  return c;
}

// Los montos como se dicen: 1850000 → "1 millón 850 mil pesos"
export function plataHablada(n) {
  const v = Math.round(Math.abs(Number(n) || 0));
  const neg = (Number(n) || 0) < 0 ? 'menos ' : '';
  if (!v) return 'cero pesos';
  const mill = Math.floor(v / 1e6), miles = Math.floor((v % 1e6) / 1000), resto = v % 1000;
  const p = [];
  if (mill) p.push(mill === 1 ? '1 millón' : `${mill} millones`);
  if (miles) p.push(`${miles} mil`);
  if (resto) p.push(String(resto));
  return neg + p.join(' ') + (mill && !miles && !resto ? ' de pesos' : ' pesos');
}

// Gastos fijos (Billetera → 📌): los que no tienen pago este mes
export function fijosPendientes(items, movsMes) {
  return (items || []).filter(it => it && it.id && !(movsMes || []).some(m => m && m.fijoId === it.id));
}

export function textoSaldo({ neg, per, pendientes }) {
  const tn = neg.efectivo + neg.banco + neg.mp, tp = per.efectivo + per.banco + per.mp;
  let t = `Tenés ${plataHablada(tn + tp)} en total. ` +
    `Del negocio, ${plataHablada(tn)}: ${plataHablada(neg.efectivo)} en efectivo, ${plataHablada(neg.banco)} en el banco y ${plataHablada(neg.mp)} en Mercado Pago. ` +
    `Personal, ${plataHablada(tp)}.`;
  if (pendientes && pendientes.length) {
    const total = pendientes.reduce((s, x) => s + (Number(x.monto) || 0), 0);
    const nombres = pendientes.slice(0, 4).map(x => String(x.nombre || '').toLowerCase()).filter(Boolean);
    t += ` Este mes te falta pagar ${nombres.length > 1 ? nombres.slice(0, -1).join(', ') + ' y ' + nombres[nombres.length - 1] : nombres[0] || 'gastos fijos'}: ${plataHablada(total)}.`;
  }
  return t;
}

export default async function handler(req, res) {
  const clave = String((req.query && req.query.k) || '').trim();
  try {
    const db = getAdmin().firestore();
    const col = db.collection('caja_dueno_movimientos');
    const llave = await col.doc('billetera-siri').get();
    if (!llave.exists || !claveOk(clave, llave.data().hash)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(401).send('La clave de Siri no es válida. Creá una nueva en la Billetera: Ajustes, Siri.');
    }
    const hoy = todayAR(), mes = hoy.slice(0, 7);
    const [saldo, ini, personal, delMes, fijos] = await Promise.all([
      db.collection('config').doc('cajaDuenoSaldo').get(),
      db.collection('config').doc('billetera').get(),
      col.where('billetera', '==', 'personal').get(),
      col.where('fecha', '>=', mes + '-01').where('fecha', '<=', mes + '-31').get(),
      col.doc('billetera-fijos').get(),
    ]);
    const s = saldo.exists ? (saldo.data() || {}) : {};
    const c = s.cuentas && typeof s.cuentas === 'object' ? s.cuentas : { efectivo: Number(s.saldo) || 0, banco: 0, mp: 0 };
    const neg = { efectivo: Number(c.efectivo) || 0, banco: Number(c.banco) || 0, mp: Number(c.mp) || 0 };
    const x = ini.exists ? (ini.data() || {}) : {};
    const per = cuentasDe(personal.docs.map(d => d.data()), x.inicio || null, x.dias);
    const pendientes = fijosPendientes(fijos.exists ? fijos.data().items : [], delMes.docs.map(d => d.data()));
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(textoSaldo({ neg, per, pendientes }));
  } catch (err) {
    console.error('siri saldo:', err);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.status(500).send('No pude leer la billetera. Probá de nuevo en un rato.');
  }
}
