// Troca de grau, aniversariantes e mensagens. Roda sem banco: node scripts/test-retornos.mjs
const R = await import('../src/lib/retornos.ts');
let fails = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails += 1; console.error(`✗ ${label}\n   veio:    ${JSON.stringify(got)}\n   esperado: ${JSON.stringify(want)}`); }
  else console.log(`✓ ${label}`);
};

const today = '2026-12-11';
const c = (id, extra = {}) => ({ id, name: `Cliente ${id}`, whatsapp: '62999990000', secondary_phone: null, birth_date: null, status: 'active', ...extra });

eq('addMonths fim de mês', R.addMonths('2026-01-31', 1), '2026-02-28');
eq('addMonths 11 meses', R.addMonths('2025-12-11', 11), '2026-11-11');

const clients = [
  c('importado', { last_purchase_date: '2025-10-01' }),
  c('recente', { last_purchase_date: '2026-11-01' }),
  c('os-antiga'),
  c('os-cancelada'),
  c('receita'),
  c('chamado', { last_purchase_date: '2025-01-10' }),
  c('chamado-velho', { last_purchase_date: '2025-01-10' }),
  c('arquivado', { last_purchase_date: '2024-01-01', status: 'archived' }),
  c('sem-nada'),
];
const orders = [
  { client_id: 'os-antiga', status: 'entregue', created_at: '2025-11-20T10:00:00Z', delivery_date: '2025-12-01' },
  { client_id: 'os-cancelada', status: 'cancelada', created_at: '2025-01-01T10:00:00Z', delivery_date: null },
  { client_id: 'importado', status: 'entregue', created_at: '2024-01-01T10:00:00Z', delivery_date: null },
];
const prescriptions = [{ client_id: 'receita', prescription_date: '2025-06-15' }];
const contacts = [
  { client_id: 'chamado', kind: 'troca_grau', contacted_at: '2026-12-01T12:00:00Z' },
  { client_id: 'chamado-velho', kind: 'troca_grau', contacted_at: '2026-08-01T12:00:00Z' },
];

const ids = R.regradeList(clients, orders, prescriptions, contacts, today).map((r) => r.client.id);
eq('lista de troca de grau', ids, ['chamado-velho', 'receita', 'importado', 'os-antiga']);
eq('última compra pega a mais nova (importação x O.S.)', R.lastPurchaseOf(clients[0], orders, prescriptions), '2025-10-01');
eq('com "mostrar já chamados" entra quem foi chamado', R.regradeList(clients, orders, prescriptions, contacts, today, true).some((r) => r.client.id === 'chamado'), true);

const bday = [
  c('a', { birth_date: '1980-12-20' }),
  c('b', { birth_date: '1990-12-03' }),
  c('c', { birth_date: '1990-11-03' }),
  c('d', { birth_date: '2001-12-25', status: 'archived' }),
];
const rows = R.birthdaysInMonth(bday, [{ client_id: 'b', kind: 'aniversario', contacted_at: '2026-12-03T10:00:00Z' }], 12, today);
eq('aniversariantes de dezembro em ordem de dia', rows.map((r) => [r.client.id, r.day, r.age, r.contactedThisYear]), [['b', 3, 36, true], ['a', 20, 46, false]]);

const pronto = R.readyMessage('Ana Kamila Ramos', 16126, 150);
eq('óculos pronto leva o nº da O.S.', pronto.includes('O.S. #16126'), true);
eq('óculos pronto leva o saldo', pronto.includes('R$') && pronto.includes('150,00'), true);
eq('óculos pronto chama pelo primeiro nome', pronto.includes('Oi, Ana!'), true);
eq('pago: não fala em saldo', R.readyMessage('Ana', 1, 0).includes('tudo pago'), true);
const all = [pronto, R.regradeMessage('Ana', 13), R.birthdayMessage('Ana')].join(' ').toLowerCase();
eq('sem datas religiosas', /natal|páscoa|pascoa|deus|aben/.test(all), false);

eq('link do WhatsApp', R.whatsappLink('(62) 99999-0000', 'oi tudo'), 'https://wa.me/5562999990000?text=oi%20tudo');
eq('telefone ruim não vira link', R.whatsappLink('1234', 'x'), null);

if (fails) { console.error(`\n${fails} falha(s).`); process.exit(1); }
console.log('\nRetornos: tudo certo.');
