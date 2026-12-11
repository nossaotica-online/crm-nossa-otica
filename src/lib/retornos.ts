// Regras de "chamar o cliente de volta": troca de grau, aniversário e óculos
// pronto. Sem import nenhum de propósito: o teste (scripts/test-retornos.mjs)
// roda este arquivo direto no Node, sem banco e sem navegador.

// Dados da loja que vão nas mensagens. Endereço e horário em branco não
// aparecem no texto — preencha aqui quando quiser que apareçam.
export const STORE_INFO = {
  name: 'Nossa Ótica',
  address: '',
  hours: '',
};

/** Depois de quantos meses da última compra o cliente entra na lista de troca de grau. */
export const REGRADE_AFTER_MONTHS = 11;

/** Quantos dias um "já chamei" vale antes de o cliente voltar para a lista. */
export const CONTACT_COOLDOWN_DAYS = 60;

export interface RetornoClient {
  id: string;
  name: string;
  whatsapp: string | null;
  secondary_phone: string | null;
  birth_date: string | null;
  status: string;
  last_purchase_date?: string | null;
}

export interface RetornoOrder {
  client_id: string | null;
  status: string;
  created_at: string;
  delivery_date: string | null;
}

export interface RetornoPrescription {
  client_id: string;
  prescription_date: string;
}

export interface RetornoContact {
  client_id: string;
  kind: string;
  contacted_at: string;
}

const day = (value: string | null | undefined) => (value ? value.slice(0, 10) : null);
const maxDate = (dates: (string | null)[]) =>
  dates.filter((d): d is string => Boolean(d)).sort().pop() || null;

const toUtc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

export const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((toUtc(toIso) - toUtc(fromIso)) / 86400000);

/** Mesma data N meses depois (31/01 + 1 mês = 28 ou 29/02). */
export const addMonths = (iso: string, months: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
};

/**
 * A última vez que o cliente comprou: a mais recente entre a data trazida da
 * importação, as O.S. dele (que não foram canceladas) e as receitas da ficha.
 */
export const lastPurchaseOf = (
  client: RetornoClient,
  orders: RetornoOrder[],
  prescriptions: RetornoPrescription[],
) => maxDate([
  day(client.last_purchase_date),
  ...orders
    .filter((order) => order.client_id === client.id && order.status !== 'cancelada')
    .map((order) => day(order.delivery_date) || day(order.created_at)),
  ...prescriptions
    .filter((item) => item.client_id === client.id)
    .map((item) => day(item.prescription_date)),
]);

export const lastContactOf = (clientId: string, kind: string, contacts: RetornoContact[]) =>
  maxDate(contacts.filter((c) => c.client_id === clientId && c.kind === kind).map((c) => day(c.contacted_at)));

export interface RegradeRow {
  client: RetornoClient;
  lastPurchase: string;
  dueOn: string;
  monthsSince: number;
  lastContact: string | null;
  contactedRecently: boolean;
}

/**
 * Quem já passou do tempo de trocar o grau. Fica fora quem foi chamado há
 * menos de CONTACT_COOLDOWN_DAYS — a não ser que `includeContacted` peça.
 */
export const regradeList = (
  clients: RetornoClient[],
  orders: RetornoOrder[],
  prescriptions: RetornoPrescription[],
  contacts: RetornoContact[],
  today: string,
  includeContacted = false,
): RegradeRow[] => clients
  .filter((client) => client.status !== 'archived')
  .map((client) => {
    const lastPurchase = lastPurchaseOf(client, orders, prescriptions);
    if (!lastPurchase) return null;
    const dueOn = addMonths(lastPurchase, REGRADE_AFTER_MONTHS);
    if (dueOn > today) return null;
    const lastContact = lastContactOf(client.id, 'troca_grau', contacts);
    // Chamado depois da última compra e há pouco tempo: já está resolvido por ora.
    const contactedRecently = Boolean(
      lastContact && lastContact >= lastPurchase && daysBetween(lastContact, today) < CONTACT_COOLDOWN_DAYS,
    );
    if (contactedRecently && !includeContacted) return null;
    const monthsSince = Math.floor(daysBetween(lastPurchase, today) / 30.44);
    return { client, lastPurchase, dueOn, monthsSince, lastContact, contactedRecently };
  })
  .filter((row): row is RegradeRow => row !== null)
  .sort((a, b) => (a.lastPurchase < b.lastPurchase ? -1 : 1));

export interface BirthdayRow {
  client: RetornoClient;
  day: number;
  age: number | null;
  contactedThisYear: boolean;
}

/** Aniversariantes de um mês (1 a 12), em ordem de dia. */
export const birthdaysInMonth = (
  clients: RetornoClient[],
  contacts: RetornoContact[],
  month: number,
  today: string,
): BirthdayRow[] => {
  const year = Number(today.slice(0, 4));
  return clients
    .filter((client) => client.status !== 'archived' && client.birth_date)
    .map((client) => {
      const [y, m, d] = (client.birth_date as string).slice(0, 10).split('-').map(Number);
      if (m !== month) return null;
      const last = lastContactOf(client.id, 'aniversario', contacts);
      return {
        client,
        day: d,
        age: y > 1900 ? year - y : null,
        contactedThisYear: Boolean(last && last.slice(0, 4) === String(year)),
      };
    })
    .filter((row): row is BirthdayRow => row !== null)
    .sort((a, b) => a.day - b.day);
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

const storeLine = () => [
  STORE_INFO.address ? `📍 ${STORE_INFO.address}` : null,
  STORE_INFO.hours ? `🕘 ${STORE_INFO.hours}` : null,
].filter(Boolean).join('\n');

const withStore = (lines: (string | null)[]) => {
  const extra = storeLine();
  return [...lines, extra || null].filter(Boolean).join('\n\n');
};

export const regradeMessage = (name: string, monthsSince: number) => withStore([
  `Oi, ${firstName(name)}! Tudo bem? Aqui é da ${STORE_INFO.name} 👓`,
  `Já faz ${monthsSince >= 12 ? `mais de ${Math.floor(monthsSince / 12) === 1 ? 'um ano' : `${Math.floor(monthsSince / 12)} anos`}` : 'quase um ano'} desde a sua última compra com a gente. O ideal é revisar o grau uma vez por ano, para enxergar bem e sem dor de cabeça.`,
  'Quer que eu separe um horário para você passar aqui na loja?',
]);

export const birthdayMessage = (name: string) => withStore([
  `Feliz aniversário, ${firstName(name)}! 🎉`,
  `Toda a equipe da ${STORE_INFO.name} deseja um novo ano de vida cheio de saúde e alegria.`,
  'Passando na loja este mês, tem um mimo especial esperando por você!',
]);

export const readyMessage = (name: string, osNumber: number, balance: number) => {
  const saldo = balance > 0
    ? `Fica faltando ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(balance)} para acertar na retirada.`
    : 'Está tudo pago, é só vir buscar.';
  return withStore([
    `Oi, ${firstName(name)}! Aqui é da ${STORE_INFO.name} 👓`,
    `Seu pedido (O.S. #${osNumber}) já está pronto para retirar! ${saldo}`,
  ]);
};

/** Link do WhatsApp com a mensagem pronta, ou null se o telefone não serve. */
export const whatsappLink = (phone: string | null | undefined, message: string) => {
  let digits = (phone || '').replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  if (digits.length < 10 || digits.length > 11) return null;
  return `https://wa.me/55${digits}?text=${encodeURIComponent(message)}`;
};
