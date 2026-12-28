// ⚠️ Registro de incidentes (incidentes.js)
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..') + '/';
let fails = 0;
const ok = (c, l, x) => { console.log((c ? '  OK  ' : '  FAIL') + ' · ' + l + (c ? '' : '  → ' + JSON.stringify(x))); if (!c) fails++; };
const { incDoc, incResumen, incConstanciaHtml, INC_TIPOS } = require('../incidentes.js');
const leer = f => fs.readFileSync(DIR + f, 'utf8');
const f = { fecha: '2026-12-28', quien: ' Persona A ', clase: INC_TIPOS[1], que: 'Se cayó una pantalla <b>', perdida: '45.000', medida: 'Lo hablamos' };

console.log('1) Lo que se guarda');
const r = incDoc(f, '2026-12-28T15:00:00Z');
ok(r.doc && r.doc.billetera === 'incidente' && r.doc.quien === 'Persona A' && r.doc.perdida === 45000 && !r.doc.foto, 'persona, qué pasó, cuánto y la marca que lo separa de la plata', r);
ok(!('monto' in r.doc) && !('cuenta' in r.doc), 'no lleva "monto" ni "cuenta": no puede sumar en ninguna caja');
ok(/quién/i.test(incDoc({ ...f, quien: '' }, 'x').error) && /qué pasó/.test(incDoc({ ...f, que: ' ' }, 'x').error) && /fecha/.test(incDoc({ ...f, fecha: '' }, 'x').error), 'avisa qué falta');
ok(incDoc({ ...f, ts: 'antes' }, 'ahora').doc.ts === 'antes' && incDoc({ ...f, ts: 'antes' }, 'ahora').doc.editado === 'ahora', 'al editar queda cuándo se cargó y cuándo se cambió');
const res = incResumen([r.doc, r.doc, { quien: 'Persona B', perdida: 0 }]);
ok(res[0].quien === 'Persona A' && res[0].n === 2 && res[0].perdida === 90000, 'resumen por persona', res);

console.log('2) La constancia');
const h = incConstanciaHtml(r.doc);
ok(/28\/12\/2026/.test(h) && /\$45\.000/.test(h) && /Versión de la persona/.test(h), 'fecha, importe y lugar para su versión');
ok(/No significa que esté de acuerdo[\s\S]*ni autoriza descuentos/.test(h), 'firmar es haberla leído, no aceptar la culpa ni un descuento');
ok(h.includes('&lt;b&gt;') && !h.includes('pantalla <b>'), 'lo escrito no se mete como código');

console.log('3) Solo el dueño, y sin tocar la plata');
const src = leer('incidentes.js');
ok(/requireOwnerPin\(\(\) => _incCargar\(\)/.test(src) && /tpEsDueno/.test(src), 'pide el PIN aunque la compu esté con la cuenta del dueño');
ok(/match \/caja_dueno_movimientos\/\{doc\} \{ allow read, write: if esDueno\(\); \}/.test(leer('firestore.rules')), 'va en una colección que ya es solo del dueño');
ok(/filter\(m => m && !m\.billetera\)/.test(leer('caja_extra.js')) && /if \(m\.billetera\) return false/.test(leer('finanzas-report.js')) && /: !m\.billetera\)/.test(leer('billetera.js')), 'la Caja Dueño, el informe y la billetera lo saltean');
ok((leer('app.js').match(/incAbrir\(\)/g) || []).length === 2 && /src="incidentes\.js"/.test(leer('index.html')), 'está en el menú → 👥 Empleados');
console.log(fails ? `\n❌ ${fails} fallas` : '\n✅ todo bien');
process.exit(fails ? 1 : 0);
