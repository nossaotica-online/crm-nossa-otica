// Idas e voltas ao laboratório. Roda sem banco: node scripts/test-laboratorio-historico.mjs
const L = await import('../src/lib/laboratorio.ts');
let fails = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails += 1; console.error(`✗ ${label}\n   veio:    ${JSON.stringify(got)}\n   esperado: ${JSON.stringify(want)}`); }
  else console.log(`✓ ${label}`);
};
const today = '2026-12-11';
const mv = (os, direction, moved_on, extra = {}) => ({
  service_order_id: os, laboratory: 'Vision Lab', direction, moved_on, expected_return: null, reason: 'primeiro_envio',
  created_at: `${moved_on}T10:00:00Z`, ...extra,
});
const movements = [
  mv('a', 'saida', '2026-12-01', { expected_return: '2026-12-08' }),
  mv('b', 'saida', '2026-12-01'), mv('b', 'entrada', '2026-12-05'),
  mv('c', 'saida', '2026-11-20'), mv('c', 'entrada', '2026-11-25'),
  mv('c', 'saida', '2026-11-26', { reason: 'refazer_lente', laboratory: 'Hoya', expected_return: '2026-12-20' }),
  mv('d', 'saida', '2026-12-10'),
  mv('e', 'saida', '2026-12-10', { created_at: '2026-12-10T09:00:00Z' }), mv('e', 'entrada', '2026-12-10', { created_at: '2026-12-10T15:00:00Z' }),
];
const at = (id, status = 'em_producao') => L.currentlyAtLab({ id, status }, movements, today);
eq('saiu e não voltou: no lab, atrasada 3 dias', [at('a').daysOut, at('a').overdue, at('a').daysLate], [10, true, 3]);
eq('voltou: não está no lab', at('b'), null);
eq('foi refazer: está no lab de novo, na Hoya, no prazo', [at('c').movement.laboratory, at('c').overdue], ['Hoya', false]);
eq('pronta não conta como no lab', at('d', 'pronta'), null);
eq('saiu e voltou no mesmo dia', at('e'), null);
eq('sem lançamento: não está no lab', at('zzz'), null);
eq('addDays', L.addDays('2026-12-30', 5), '2027-01-04');

const stats = L.statsByLab(movements);
eq('estatística por laboratório', stats.map((s) => [s.laboratory, s.trips, s.redoCount, s.averageDays]), [
  ['Vision Lab', 5, 0, 3], ['Hoya', 1, 1, null],
]);

if (fails) { console.error(`\n${fails} falha(s).`); process.exit(1); }
console.log('\nLaboratório: tudo certo.');
