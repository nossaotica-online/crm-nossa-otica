// Importar clientes de uma planilha (CSV salvo pelo Excel ou exportado do
// SIGA3). Sem import nenhum: o teste (scripts/test-importacao.mjs) roda este
// arquivo direto no Node.

export interface ImportedClient {
  line: number;
  name: string;
  whatsapp: string | null;
  secondary_phone: string | null;
  cpf: string | null;
  rg: string | null;
  email: string | null;
  birth_date: string | null;
  last_purchase_date: string | null;
  notes: string | null;
}

export interface SkippedRow {
  line: number;
  name: string;
  reason: string;
}

export interface ImportPreview {
  toInsert: ImportedClient[];
  skipped: SkippedRow[];
  unknownColumns: string[];
}

export interface ExistingClient {
  name: string;
  whatsapp: string | null;
  secondary_phone: string | null;
  cpf: string | null;
}

/** Lê o CSV respeitando aspas. Descobre sozinho se o separador é ";", "," ou tab. */
export const parseCsv = (raw: string): string[][] => {
  const text = raw.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const sep = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
};

const norm = (value: string) => value
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type Field = 'name' | 'whatsapp' | 'secondary_phone' | 'cpf' | 'rg' | 'email' | 'birth_date' | 'last_purchase_date' | 'city' | 'address' | 'notes';

// Nomes de coluna que cada campo aceita (sem acento, minúsculo).
const HEADER_ALIASES: Record<Field, string[]> = {
  name: ['nome', 'nome cliente', 'cliente', 'nome completo', 'razao social'],
  whatsapp: ['whatsapp', 'celular', 'telefone celular', 'fone celular', 'cel', 'zap', 'telefone', 'fone', 'tel'],
  secondary_phone: ['telefone 2', 'fone 2', 'telefone fixo', 'fone fixo', 'fixo', 'telefone recado', 'recado', 'telefone residencial', 'fone residencial'],
  cpf: ['cpf', 'cpf cnpj', 'cnpj cpf', 'documento'],
  rg: ['rg', 'identidade'],
  email: ['email', 'e mail'],
  birth_date: ['nascimento', 'data nascimento', 'data de nascimento', 'aniversario', 'dt nascimento', 'dt nasc', 'data nasc'],
  last_purchase_date: ['ultima compra', 'data ultima compra', 'dt ultima compra', 'ultima venda', 'data da ultima compra', 'ultimo atendimento'],
  city: ['cidade', 'municipio'],
  address: ['endereco', 'logradouro', 'rua'],
  notes: ['observacao', 'observacoes', 'obs'],
};

export const mapHeaders = (headers: string[]) => {
  const map: Partial<Record<Field, number>> = {};
  const unknown: string[] = [];
  headers.forEach((header, index) => {
    const key = norm(header);
    const field = (Object.keys(HEADER_ALIASES) as Field[])
      .find((f) => map[f] === undefined && HEADER_ALIASES[f].includes(key));
    if (field) map[field] = index;
    else if (key) unknown.push(header.trim());
  });
  return { map, unknown };
};

/** "05/03/1980", "5/3/80", "1980-03-05" → "1980-03-05". Inválida → null. */
export const parseDateBR = (raw: string): string | null => {
  const value = raw.trim().split(/\s+/)[0] || '';
  let y: number; let m: number; let d: number;
  let match = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) { y = +match[1]; m = +match[2]; d = +match[3]; }
  else {
    match = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (!match) return null;
    d = +match[1]; m = +match[2]; y = +match[3];
    if (y < 100) y += y > 30 ? 1900 : 2000;
  }
  if (m < 1 || m > 12 || d < 1 || y < 1900 || y > 2100) return null;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > lastDay) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Telefone brasileiro com DDD (10 ou 11 números), sem o 55. Senão null. */
export const parsePhoneBR = (raw: string): string | null => {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  if (digits.startsWith('0') && (digits.length === 11 || digits.length === 12)) digits = digits.slice(1);
  return digits.length === 10 || digits.length === 11 ? digits : null;
};

const titleCase = (name: string) => name
  .toLocaleLowerCase('pt-BR')
  .replace(/(^|[\s"'(])(\p{L})/gu, (_, space, letter) => space + letter.toLocaleUpperCase('pt-BR'))
  .replace(/\s(D[aeo]s?|E)\s/g, (word) => word.toLocaleLowerCase('pt-BR'));

const cleanName = (raw: string) => {
  const name = raw.replace(/\s+/g, ' ').trim();
  // Sistema antigo costuma exportar tudo em MAIÚSCULA.
  return name === name.toLocaleUpperCase('pt-BR') ? titleCase(name) : name;
};

const digitsOf = (value: string | null | undefined) => (value || '').replace(/\D/g, '');

/**
 * Transforma as linhas do CSV no que vai ser gravado, e diz quem fica de fora
 * e por quê. Não grava nada — a tela mostra a prévia antes.
 */
export const buildImportPreview = (rows: string[][], existing: ExistingClient[]): ImportPreview => {
  const [headers = [], ...data] = rows;
  const { map, unknown } = mapHeaders(headers);
  const skipped: SkippedRow[] = [];
  const toInsert: ImportedClient[] = [];

  if (map.name === undefined) {
    return { toInsert, skipped: [{ line: 1, name: '', reason: 'Não achei a coluna do nome (ex: "Nome" ou "Cliente").' }], unknownColumns: unknown };
  }

  const phonesTaken = new Set<string>();
  const cpfsTaken = new Set<string>();
  for (const client of existing) {
    if (client.whatsapp) phonesTaken.add(client.whatsapp);
    if (client.secondary_phone) phonesTaken.add(client.secondary_phone);
    const cpf = digitsOf(client.cpf);
    if (cpf.length === 11) cpfsTaken.add(cpf);
  }

  const cell = (row: string[], field: Field) => {
    const index = map[field];
    return index === undefined ? '' : (row[index] || '').trim();
  };

  data.forEach((row, i) => {
    const line = i + 2;
    const name = cleanName(cell(row, 'name'));
    if (name.length < 2) { skipped.push({ line, name, reason: 'sem nome' }); return; }

    let whatsapp = parsePhoneBR(cell(row, 'whatsapp'));
    let secondary = parsePhoneBR(cell(row, 'secondary_phone'));
    if (!whatsapp && secondary) { whatsapp = secondary; secondary = null; }
    if (secondary === whatsapp) secondary = null;
    // Telefone é opcional. Número sem DDD não cabe no campo: vai para a
    // observação, para não se perder.
    const incompletePhones = whatsapp ? [] : [cell(row, 'whatsapp'), cell(row, 'secondary_phone')].filter((raw) => /[0-9]/.test(raw));

    const cpfDigits = digitsOf(cell(row, 'cpf'));
    const cpf = cpfDigits.length === 11
      ? `${cpfDigits.slice(0, 3)}.${cpfDigits.slice(3, 6)}.${cpfDigits.slice(6, 9)}-${cpfDigits.slice(9)}`
      : null;

    if (whatsapp && phonesTaken.has(whatsapp)) { skipped.push({ line, name, reason: 'telefone já cadastrado' }); return; }
    if (cpfDigits.length === 11 && cpfsTaken.has(cpfDigits)) { skipped.push({ line, name, reason: 'CPF já cadastrado' }); return; }

    if (whatsapp) phonesTaken.add(whatsapp);
    if (secondary) phonesTaken.add(secondary);
    if (cpfDigits.length === 11) cpfsTaken.add(cpfDigits);

    const email = cell(row, 'email').toLowerCase();
    const notes = [
      incompletePhones.length ? `Telefone incompleto na planilha: ${incompletePhones.join(', ')}` : null,
      cell(row, 'address') ? `Endereço: ${cell(row, 'address')}` : null,
      cell(row, 'city') ? `Cidade: ${cell(row, 'city')}` : null,
      cell(row, 'notes') || null,
    ].filter(Boolean).join(' · ');

    toInsert.push({
      line,
      name: name.slice(0, 160),
      whatsapp,
      secondary_phone: secondary,
      cpf,
      rg: cell(row, 'rg').slice(0, 30) || null,
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email.slice(0, 160) : null,
      birth_date: parseDateBR(cell(row, 'birth_date')),
      last_purchase_date: parseDateBR(cell(row, 'last_purchase_date')),
      notes: notes ? notes.slice(0, 1000) : null,
    });
  });

  return { toInsert, skipped, unknownColumns: unknown };
};
