// Tarea "transferencias" de api/cron.js (POST /api/cron?tarea=transferencias).
// No es una función propia por el límite de 12 funciones del plan gratis de
// Vercel: ver api/cron.js.
//
// 🏦📱 Lo cobrado por TRANSFERENCIA y por MERCADOPAGO, a la Billetera, solo
// (Alan, 12/12: "necesito que automáticamente en la billetera se ponga el
// total de las transferencias todos los días a las 8 de la noche.
// Transferencia a Mercado Pago"). Antes había que tildarlo en el cartel del
// cierre de caja, y si no se tildaba (o no se cerraba) quedaba afuera.
//
// GitHub Actions la dispara a las 20:00 (hora argentina) todos los días, y
// otra vez a las 23:30 por si entró algo después del cierre. Por cada medio:
//   · neto del día en la caja (lo cobrado menos lo pagado con ese medio,
//     la misma cuenta que cdNetoMetodo en caja_extra.js);
//   · va a la Caja Dueño = Billetera → Negocio, a la cuenta Banco o
//     MercadoPago, como "ingreso", con un id fijo por día y cuenta
//     (`auto-AAAA-MM-DD-banco`): si se corre dos veces, no se duplica, y si
//     cambió el número (una venta después de las 20), se corrige la diferencia;
//   · si ese día ya se anotó a mano en el cartel del cierre (origen
//     'cierre-banco' / 'cierre-mp' con otro id), no se toca: ya está.
// Usa el mismo `origen` que el cierre, así el cartel del cierre después de las
// 20 lo muestra como "ya anotado hoy" y no se cuenta dos veces.

import admin from 'firebase-admin';

function getAdmin() {
  if (admin.apps.length) return admin;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  return admin;
}

export function todayAR(ms) {
  return new Date(ms || Date.now()).toLocaleString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).slice(0, 10);
}

export const CUENTAS_AUTO = [
  { metodo: 'Transferencia', cuenta: 'banco', lbl: 'Transferencias' },
  { metodo: 'MercadoPago',   cuenta: 'mp',    lbl: 'MercadoPago' },
];

// Lo cobrado (menos lo pagado) con un medio en los movimientos de la caja del
// mostrador. Con pago dividido, solo la parte de ese medio. (= cdNetoMetodo)
export function netoMetodo(movs, metodo) {
  let n = 0;
  (movs || []).forEach(m => {
    if (!m) return;
    const monto = Number(m.monto) || 0, m2 = Number(m.monto2) || 0;
    let parte = 0;
    if (Array.isArray(m.pagos) && m.pagos.length) {
      parte = m.pagos.reduce((s, p) => s + (p && p.metodo === metodo ? (Number(p.monto) || 0) : 0), 0);
    } else {
      if (m.metodoPago === metodo) parte += m.metodoPago2 ? monto - m2 : monto;
      if (m.metodoPago2 === metodo) parte += m2;
    }
    n += m.tipo === 'egreso' ? -parte : parte;
  });
  return n;
}

export const idAuto = (fecha, cuenta) => `auto-${fecha}-${cuenta}`;

// Qué hay que hacer hoy. `existentes`: los movimientos de la Caja Dueño de esa
// fecha, con su id. Devuelve, por cuenta, el monto que tiene que quedar
// (`monto`) y lo que cambia en el saldo (`dif`); o `salta` con el motivo.
export function planDelDia(fecha, movsCaja, existentes) {
  return CUENTAS_AUTO.map(x => {
    const id = idAuto(fecha, x.cuenta);
    const aMano = (existentes || []).some(e => e && e.id !== id && e.origen === 'cierre-' + x.cuenta && !e.billetera);
    if (aMano) return { ...x, id, salta: 'ya anotado en el cierre' };
    const monto = Math.max(0, Math.round(netoMetodo(movsCaja, x.metodo)));
    const antes = (existentes || []).find(e => e && e.id === id);
    const dif = monto - (antes ? Math.round(Number(antes.monto) || 0) : 0);
    if (!dif) return { ...x, id, monto, dif: 0, salta: monto ? 'ya estaba' : 'nada cobrado' };
    return { ...x, id, monto, dif };
  });
}

function textoTelegram(fecha, hechos) {
  const plata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
  const lineas = hechos.map(h => `${h.cuenta === 'mp' ? '📱' : '🏦'} ${h.lbl}: <b>${plata(h.monto)}</b>${h.antes ? ` (corregido, antes ${plata(h.antes)})` : ''}`);
  return `👛 <b>A la Billetera (negocio)</b> · ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}\n` + lineas.join('\n');
}

export default async function handler(req, res) {
  if ((req.headers.authorization || '') !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  try {
    const db = getAdmin().firestore();
    const fv = admin.firestore.FieldValue;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.fecha || '')) ? String(body.fecha) : todayAR();

    const [caja, dueno] = await Promise.all([
      db.collection('caja_movimientos').where('fecha', '==', fecha).get(),
      db.collection('caja_dueno_movimientos').where('fecha', '==', fecha).get(),
    ]);
    const plan = planDelDia(fecha, caja.docs.map(d => d.data()), dueno.docs.map(d => ({ id: d.id, ...d.data() })));

    const hechos = [];
    for (const p of plan) {
      if (p.salta) continue;
      const ref = db.collection('caja_dueno_movimientos').doc(p.id);
      const saldoRef = db.collection('config').doc('cajaDuenoSaldo');
      // En una transacción: el documento del día y el saldo se mueven juntos,
      // y si se corre dos veces a la vez no se suma dos veces.
      const r = await db.runTransaction(async t => {
        const doc = await t.get(ref);
        const antes = doc.exists ? Math.round(Number(doc.data().monto) || 0) : 0;
        const dif = p.monto - antes;
        if (!dif) return null;
        if (p.monto > 0) {
          t.set(ref, {
            fecha, tipo: 'ingreso', monto: p.monto, cuenta: p.cuenta, origen: 'cierre-' + p.cuenta, auto: true,
            desc: `${p.lbl} del día ${fecha.slice(8, 10)}/${fecha.slice(5, 7)} (automático)`,
            ts: new Date().toISOString(),
          });
        } else {
          t.delete(ref);
        }
        t.set(saldoRef, {
          saldo: fv.increment(dif), ingresos: fv.increment(dif),
          cuentas: { [p.cuenta]: fv.increment(dif) },
          updatedAt: new Date().toISOString(),
        }, { merge: true });
        return { antes, dif };
      });
      if (r) hechos.push({ ...p, antes: r.antes });
    }

    // Aviso por Telegram de lo que entró (si está configurado)
    const token = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID;
    if (hechos.length && token && chatId) {
      try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: textoTelegram(fecha, hechos), parse_mode: 'HTML', disable_web_page_preview: true }),
        });
      } catch (e) { /* el aviso no es lo importante */ }
    }
    return res.status(200).json({ ok: true, fecha, plan: plan.map(p => ({ cuenta: p.cuenta, monto: p.monto, salta: p.salta || null })), hechos: hechos.length });
  } catch (err) {
    console.error('cron transferencias:', err);
    return res.status(500).json({ error: err.message });
  }
}
