// Importação de clientes por planilha. Roda sem banco: node scripts/test-importacao.mjs
const I = await import('../src/lib/importacao.ts');
let fails = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails += 1; console.error(`✗ ${label}\n   veio:    ${JSON.stringify(got)}\n   esperado: ${JSON.stringify(want)}`); }
  else console.log(`✓ ${label}`);
};

const csv = '﻿Código;NOME;Celular;Telefone Fixo;CPF;Data Nascimento;Última Compra;Cidade\r\n'
  + '1;MARIA DA SILVA;(62) 99876-5432;6235141234;075.896.361-00;05/03/1980;10/01/2025;Inhumas\r\n'
  + '2;"JOSÉ ""ZÉ"" SOUZA";;(62) 3514-1111;;;;\r\n'
  + '3;Sem Telefone;;;;;;\r\n'
  + '4;Repetido Na Planilha;62998765432;;;;;\r\n'
  + '5;Já Existe;+55 62 91111-2222;;;;;\r\n'
  + '6;CPF Já Existe;62933334444;;111.222.333-44;31/02/1990;;\r\n'
  + '7;Sem DDD;99876-5432;;;;;\r\n'
  + '8;Sem Fone CPF Repetido;;;075.896.361-00;;;\r\n'
  + ';;;;;;;\r\n';

const rows = I.parseCsv(csv);
eq('lê as linhas e ignora linha vazia', rows.length, 9);
eq('aspas duplas dentro do campo', rows[2][1], 'JOSÉ "ZÉ" SOUZA');

const preview = I.buildImportPreview(rows, [
  { name: 'Já Existe', whatsapp: '62911112222', secondary_phone: null, cpf: null },
  { name: 'Outro', whatsapp: '62900000000', secondary_phone: null, cpf: '11122233344' },
]);
eq('quantos entram', preview.toInsert.map((c) => c.name), ['Maria da Silva', 'José "Zé" Souza', 'Sem Telefone', 'Sem DDD']);
eq('maria completa', preview.toInsert[0], {
  line: 2, name: 'Maria da Silva', whatsapp: '62998765432', secondary_phone: '6235141234',
  cpf: '075.896.361-00', rg: null, email: null, birth_date: '1980-03-05', last_purchase_date: '2025-01-10', notes: 'Cidade: Inhumas',
});
eq('só fixo vira o telefone principal', preview.toInsert[1].whatsapp, '6235141111');
eq('sem telefone entra com o campo vazio', [preview.toInsert[2].whatsapp, preview.toInsert[2].secondary_phone, preview.toInsert[2].notes], [null, null, null]);
eq('telefone sem DDD vai para a observação', [preview.toInsert[3].whatsapp, preview.toInsert[3].notes], [null, 'Telefone incompleto na planilha: 99876-5432']);
eq('quem fica de fora e por quê', preview.skipped.map((s) => [s.line, s.reason]), [
  [5, 'telefone já cadastrado'], [6, 'telefone já cadastrado'], [7, 'CPF já cadastrado'], [9, 'CPF já cadastrado'],
]);
eq('coluna desconhecida é avisada', preview.unknownColumns, ['Código']);

eq('separador vírgula', I.parseCsv('nome,celular\nAna,62999990000\n'), [['nome', 'celular'], ['Ana', '62999990000']]);
eq('data inválida vira vazio', I.parseDateBR('31/02/1990'), null);
eq('ano com 2 dígitos', I.parseDateBR('5/3/80'), '1980-03-05');
eq('data ISO', I.parseDateBR('2024-07-01 00:00:00'), '2024-07-01');
eq('telefone com 0 na frente', I.parsePhoneBR('062 99999-0000'), '62999990000');
eq('sem coluna de nome', I.buildImportPreview([['fone'], ['62999990000']], []).skipped[0].line, 1);

if (fails) { console.error(`\n${fails} falha(s).`); process.exit(1); }
console.log('\nImportação: tudo certo.');
