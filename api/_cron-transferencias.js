// Tarea "transferencias" de api/cron.js (POST /api/cron?tarea=transferencias).
// No es una función propia por el límite de 12 funciones del plan gratis de
// Vercel: ver api/cron.js.
//
// 🏦📱💳 Lo cobrado por TRANSFERENCIA, MERCADOPAGO y TARJETA, a la Billetera, solo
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
//     MercadoPago (las tarjetas a Banco, sin la comisión de Getnet), como
//     "ingreso", con un id fijo por día y medio (`auto-AAAA-MM-DD-banco|mp|
//     tarjetas`): si se corre dos veces, no se duplica, y si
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

// Las mismas cuentas que cobros-billetera.js (el navegador): si se cambia una,
// se cambia la otra (tests/test-transferencias-billetera.js compara las dos).
// Alan (12/12) sumó las tarjetas: van a Banco sin la comisión de Getnet.
export const CB_MEDIOS = [
  { clave: 'banco',    metodos: ['Transferencia'],                    cuenta: 'banco', lbl: 'Transferencias' },
  { clave: 'mp',       metodos: ['MercadoPago'],                      cuenta: 'mp',    lbl: 'MercadoPago' },
  { clave: 'tarjetas', metodos: ['Tarjeta débito', 'Tarjeta crédito'], cuenta: 'banco', lbl: 'Tarjetas', comision: true },
];

function _cbParte(m, metodos) {
  const monto = Number(m.monto) || 0, m2 = Number(m.monto2) || 0;
  if (Array.isArray(m.pagos) && m.pagos.length) {
    return m.pagos.reduce((s, p) => s + (p && metodos.includes(p.metodo) ? (Number(p.monto) || 0) : 0), 0);
  }
  let parte = 0;
  if (metodos.includes(m.metodoPago)) parte += m.metodoPago2 ? monto - m2 : monto;
  if (metodos.includes(m.metodoPago2)) parte += m2;
  return parte;
}
export function cbNeto(movs, medio) {
  let n = 0;
  (movs || []).forEach(m => {
    if (!m) return;
    const parte = _cbParte(m, medio.metodos);
    if (!parte) return;
    if (m.tipo === 'egreso') { n -= parte; return; }
    n += parte - (medio.comision ? (Number(m.comisionTarjeta) || 0) : 0);
  });
  return n;
}
// Compatibilidad: el neto de un solo medio por su nombre
export function netoMetodo(movs, metodo) { return cbNeto(movs, { metodos: [metodo] }); }

export const idAuto = (fecha, clave) => `auto-${fecha}-${clave}`;

export function planDelDia(fecha, movsCaja, existentes) {
  return CB_MEDIOS.map(x => {
    const id = idAuto(fecha, x.clave);
    const aMano = (existentes || []).some(e => e && e.id !== id && e.origen === 'cierre-' + x.clave && !e.billetera);
    if (aMano) return { ...x, id, salta: 'ya anotado en el cierre' };
    const monto = Math.max(0, Math.round(cbNeto(movsCaja, x)));
    const antes = (existentes || []).find(e => e && e.id === id);
    const dif = monto - (antes ? Math.round(Number(antes.monto) || 0) : 0);
    if (!dif) return { ...x, id, monto, dif: 0, salta: monto ? 'ya estaba' : 'nada cobrado' };
    return { ...x, id, monto, dif };
  });
}
export function cbMovimiento(fecha, p, ahoraIso) {
  return { fecha, tipo: 'ingreso', monto: p.monto, cuenta: p.cuenta, origen: 'cierre-' + p.clave, auto: true,
    desc: `${p.lbl} del día ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}${p.comision ? ' (sin la comisión)' : ''}`, ts: ahoraIso };
}

function textoTelegram(fecha, hechos) {
  const plata = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-AR');
  const lineas = hechos.map(h => `${h.clave === 'mp' ? '📱' : h.clave === 'tarjetas' ? '💳' : '🏦'} ${h.lbl}: <b>${plata(h.monto)}</b>${h.antes ? ` (corregido, antes ${plata(h.antes)})` : ''}`);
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
          t.set(ref, cbMovimiento(fecha, p, new Date().toISOString()));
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
