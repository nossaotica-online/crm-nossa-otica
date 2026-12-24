// Busca em blocos de 1.000. Roda sem banco: node scripts/test-fetch-all.mjs
const F = await import('../src/lib/fetch-all.ts');
let fails = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails += 1; console.error(`✗ ${label}\n   veio:    ${JSON.stringify(got)}\n   esperado: ${JSON.stringify(want)}`); }
  else console.log(`✓ ${label}`);
};
const table = (n) => Array.from({ length: n }, (_, id) => ({ id }));
// Imita o Supabase: respeita o range e nunca devolve mais de 1.000.
const run = async (rows) => {
  let calls = 0;
  const result = await F.fetchAll(async (from, to) => {
    calls += 1;
    return { data: rows.slice(from, Math.min(to + 1, from + 1000)), error: null };
  });
  return { calls, ids: result.data.map((r) => r.id), error: result.error };
};

for (const [total, calls] of [[0, 1], [999, 1], [1000, 2], [1001, 2], [2500, 3]]) {
  const got = await run(table(total));
  eq(`${total} linhas: traz todas, na ordem`, got.ids.length === total && got.ids.every((id, i) => id === i), true);
  eq(`${total} linhas: ${calls} consulta(s)`, got.calls, calls);
}

const failed = await F.fetchAll(async (from) => (from === 0
  ? { data: table(1000), error: null }
  : { data: null, error: { message: 'caiu' } }));
eq('erro no segundo bloco não devolve lista pela metade', failed, { data: null, error: { message: 'caiu' } });

const shifted = await F.fetchAll(async (from, to) => ({
  // Alguém cadastrou um cliente entre o primeiro e o segundo bloco.
  data: (from === 0 ? table(1500) : [{ id: 'novo' }, ...table(1500)]).slice(from, to + 1), error: null,
}));
eq('cadastro durante a busca não repete linha', shifted.data.length, 1500);

if (fails) { console.error(`\n${fails} falha(s).`); process.exit(1); }
console.log('\nBusca em blocos: tudo certo.');
