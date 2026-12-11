// Onde está cada O.S. em relação ao laboratório. Sem import nenhum: o teste
// (scripts/test-laboratorio-historico.mjs) roda este arquivo direto no Node.

export interface MovementLike {
  service_order_id: string;
  laboratory: string;
  direction: 'saida' | 'entrada';
  moved_on: string;
  expected_return: string | null;
  reason: string;
  created_at: string;
}

export interface OrderLike {
  id: string;
  status: string;
}

export const REASON_LABELS: Record<string, string> = {
  primeiro_envio: 'Primeiro envio',
  refazer_lente: 'Refazer lente',
  ajuste: 'Ajuste',
  montagem: 'Montagem',
  garantia: 'Garantia',
  outro: 'Outro',
};

const toUtc = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const daysBetween = (fromIso: string, toIso: string) => Math.round((toUtc(toIso) - toUtc(fromIso)) / 86400000);

export const addDays = (iso: string, days: number) =>
  new Date(toUtc(iso) + days * 86400000).toISOString().slice(0, 10);

/** Ordem do mais antigo para o mais novo (mesmo dia: pela hora em que foi lançado). */
export const sortMovements = <T extends MovementLike>(movements: T[]) =>
  [...movements].sort((a, b) => (a.moved_on === b.moved_on
    ? (a.created_at < b.created_at ? -1 : 1)
    : (a.moved_on < b.moved_on ? -1 : 1)));

export interface OutAtLab<T extends MovementLike> {
  movement: T;
  daysOut: number;
  overdue: boolean;
  daysLate: number;
}

/**
 * A O.S. está no laboratório agora? Está quando o último lançamento dela é
 * uma saída e ela ainda não foi dada como pronta, entregue ou cancelada.
 */
export const currentlyAtLab = <T extends MovementLike>(
  order: OrderLike,
  movements: T[],
  today: string,
): OutAtLab<T> | null => {
  if (['pronta', 'entregue', 'cancelada'].includes(order.status)) return null;
  const mine = sortMovements(movements.filter((m) => m.service_order_id === order.id));
  const last = mine[mine.length - 1];
  if (!last || last.direction !== 'saida') return null;
  const daysOut = Math.max(0, daysBetween(last.moved_on, today));
  const daysLate = last.expected_return ? daysBetween(last.expected_return, today) : 0;
  return { movement: last, daysOut, overdue: daysLate > 0, daysLate: Math.max(0, daysLate) };
};

export interface LabStats {
  laboratory: string;
  trips: number;
  redoCount: number;
  averageDays: number | null;
}

/**
 * Por laboratório: quantas idas, quantas foram para refazer e quantos dias em
 * média cada pedido ficou lá (saída até a entrada seguinte da mesma O.S.).
 */
export const statsByLab = (movements: MovementLike[]): LabStats[] => {
  const byOrder = new Map<string, MovementLike[]>();
  for (const m of movements) {
    byOrder.set(m.service_order_id, [...(byOrder.get(m.service_order_id) || []), m]);
  }
  const acc = new Map<string, { trips: number; redo: number; durations: number[] }>();
  const bucket = (lab: string) => {
    const key = lab.trim();
    if (!acc.has(key)) acc.set(key, { trips: 0, redo: 0, durations: [] });
    return acc.get(key)!;
  };
  for (const list of byOrder.values()) {
    const sorted = sortMovements(list);
    sorted.forEach((m, i) => {
      if (m.direction !== 'saida') return;
      const b = bucket(m.laboratory);
      b.trips += 1;
      if (m.reason === 'refazer_lente' || m.reason === 'garantia') b.redo += 1;
      const back = sorted.slice(i + 1).find((n) => n.direction === 'entrada');
      if (back) b.durations.push(Math.max(0, daysBetween(m.moved_on, back.moved_on)));
    });
  }
  return [...acc.entries()]
    .map(([laboratory, b]) => ({
      laboratory,
      trips: b.trips,
      redoCount: b.redo,
      averageDays: b.durations.length
        ? Math.round((b.durations.reduce((s, d) => s + d, 0) / b.durations.length) * 10) / 10
        : null,
    }))
    .sort((a, b) => b.trips - a.trips);
};
