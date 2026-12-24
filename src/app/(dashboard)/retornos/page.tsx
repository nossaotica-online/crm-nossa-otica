'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fetchAll } from '@/lib/fetch-all';
import type { ClientContact, ClientPrescription, ClientRecord, ContactKind, ServiceOrder } from '@/types/clients';
import { getTodayISO } from '@/lib/utils';
import { MONTH_LABELS } from '@/lib/constants';
import {
  REGRADE_AFTER_MONTHS, CONTACT_COOLDOWN_DAYS,
  regradeList, birthdaysInMonth, regradeMessage, birthdayMessage, whatsappLink,
} from '@/lib/retornos';
import styles from '../clientes/clientes.module.css';

type Tab = 'troca' | 'aniversario';

const onlyDigits = (value: string) => value.replace(/\D/g, '');
const formatPhone = (value: string | null) => {
  const digits = onlyDigits(value || '');
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return value || '—';
};
const formatDate = (value: string | null) => value
  ? new Intl.DateTimeFormat('pt-BR').format(new Date(`${value.slice(0, 10)}T12:00:00`))
  : '—';
const phoneOf = (client: { whatsapp: string | null; secondary_phone: string | null }) => client.whatsapp || client.secondary_phone;

const tabStyle = (active: boolean): React.CSSProperties => ({
  padding: '10px 16px', borderRadius: 10, fontSize: 13, fontWeight: 800,
  border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--glass-border-strong)'}`,
  color: active ? '#111' : 'var(--text-secondary)',
  background: active ? 'var(--accent-primary)' : 'var(--bg-card)',
});

const pill = (text: string, color: string, bg: string) => (
  <span style={{ color, background: bg, padding: '4px 9px', borderRadius: 999, fontSize: 10, fontWeight: 800, whiteSpace: 'nowrap' }}>{text}</span>
);

export default function RetornosPage() {
  const supabase = useMemo(() => createClient(), []);
  const today = getTodayISO();
  const [tab, setTab] = useState<Tab>('troca');
  const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const [showContacted, setShowContacted] = useState(false);
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [prescriptions, setPrescriptions] = useState<ClientPrescription[]>([]);
  const [contacts, setContacts] = useState<ClientContact[]>([]);
  const [contactsMissing, setContactsMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    const [clientsRes, ordersRes, prescriptionsRes, contactsRes] = await Promise.all([
      fetchAll((from, to) => supabase.from('clients').select('*').eq('status', 'active').order('name').order('id').range(from, to)),
      fetchAll((from, to) => supabase.from('service_orders').select('id, client_id, status, created_at, delivery_date').order('id').range(from, to)),
      fetchAll((from, to) => supabase.from('client_prescriptions').select('id, client_id, prescription_date').order('id').range(from, to)),
      fetchAll((from, to) => supabase.from('client_contacts').select('*').order('contacted_at', { ascending: false }).order('id').range(from, to)),
    ]);
    if (clientsRes.error) setError(`Não foi possível carregar os clientes: ${clientsRes.error.message}`);
    setClients((clientsRes.data || []) as ClientRecord[]);
    setOrders((ordersRes.data || []) as ServiceOrder[]);
    setPrescriptions((prescriptionsRes.data || []) as ClientPrescription[]);
    setContacts((contactsRes.data || []) as ClientContact[]);
    setContactsMissing(Boolean(contactsRes.error));
    setLoading(false);
  };

  useEffect(() => { void loadData(); }, []);

  const regrade = useMemo(
    () => regradeList(clients, orders, prescriptions, contacts, today, showContacted),
    [clients, orders, prescriptions, contacts, today, showContacted],
  );
  const birthdays = useMemo(
    () => birthdaysInMonth(clients, contacts, month, today),
    [clients, contacts, month, today],
  );

  // Abre o WhatsApp com o texto pronto e já marca "já chamei" — a pessoa só
  // aperta enviar lá. Janela aberta antes da gravação para o navegador não
  // tratar como pop-up bloqueado.
  const callClient = async (client: ClientRecord, kind: ContactKind, message: string) => {
    const link = whatsappLink(phoneOf(client), message);
    if (!link) { setError(`${client.name} não tem um telefone com DDD válido. Corrija na ficha em Clientes.`); return; }
    window.open(link, '_blank', 'noopener,noreferrer');
    if (contactsMissing) {
      setNotice('Mensagem aberta no WhatsApp. (Para marcar "já chamei", falta rodar a migration 033 no Supabase.)');
      return;
    }
    const { error: err } = await supabase.from('client_contacts').insert({ client_id: client.id, kind });
    if (err) { setError(`WhatsApp aberto, mas não deu para marcar como chamado: ${err.message}`); return; }
    setNotice(`${client.name} marcado(a) como chamado(a).`);
    await loadData();
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Nossa Ótica CRM</span>
          <h1>Retornos</h1>
          <p>Quem chamar hoje: clientes na hora de trocar o grau e aniversariantes. O botão abre o WhatsApp com a mensagem pronta — é só enviar.</p>
        </div>
      </header>

      {error && <div className={styles.errorBanner}>{error}<button onClick={() => setError('')}>×</button></div>}
      {notice && <div className={styles.noticeBanner}>{notice}<button onClick={() => setNotice('')}>×</button></div>}
      {contactsMissing && !loading && (
        <div className={styles.errorBanner}>Falta rodar a migration 033 no Supabase: as listas funcionam, mas o “já chamei” não fica guardado.</div>
      )}

      <nav style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button style={tabStyle(tab === 'troca')} onClick={() => setTab('troca')}>👓 Troca de grau ({regradeList(clients, orders, prescriptions, contacts, today).length})</button>
        <button style={tabStyle(tab === 'aniversario')} onClick={() => setTab('aniversario')}>🎉 Aniversariantes</button>
      </nav>

      {tab === 'troca' ? (
        <>
          <section className={styles.toolbar} style={{ gridTemplateColumns: '1fr auto auto' }}>
            <p className={styles.helper} style={{ margin: 0 }}>
              Aparece quem comprou há <strong>{REGRADE_AFTER_MONTHS} meses ou mais</strong> (O.S., receita na ficha ou a “última compra” trazida na importação).
              Quem você chamou some da lista por {CONTACT_COOLDOWN_DAYS} dias.
            </p>
            <label className={styles.archiveToggle}>
              <input type="checkbox" checked={showContacted} onChange={(event) => setShowContacted(event.target.checked)} /> Mostrar já chamados
            </label>
            <div className={styles.totalCard}><strong>{regrade.length}</strong><span>clientes</span></div>
          </section>
          <section className={styles.tableCard}>
            {loading ? <div className={styles.emptyState}>Carregando...</div> : regrade.length === 0 ? (
              <div className={styles.emptyState}><strong>Ninguém para chamar agora</strong><span>Quando um cliente completar {REGRADE_AFTER_MONTHS} meses da última compra, ele aparece aqui.</span></div>
            ) : (
              <div className={styles.tableWrap}>
                <table style={{ minWidth: 820 }}>
                  <thead><tr><th>Cliente</th><th>Telefone</th><th>Última compra</th><th>Tempo</th><th>Situação</th><th>Ação</th></tr></thead>
                  <tbody>
                    {regrade.map((row) => (
                      <tr key={row.client.id} style={{ cursor: 'default' }}>
                        <td data-label="Cliente"><strong>{row.client.name}</strong></td>
                        <td data-label="Telefone">{formatPhone(phoneOf(row.client))}</td>
                        <td data-label="Última compra">{formatDate(row.lastPurchase)}</td>
                        <td data-label="Tempo">{row.monthsSince} meses</td>
                        <td data-label="Situação">{row.contactedRecently
                          ? pill(`Chamado em ${formatDate(row.lastContact)}`, '#38bdf8', 'rgba(56,189,248,.15)')
                          : pill('Chamar', '#f59e0b', 'rgba(245,158,11,.15)')}</td>
                        <td data-label="Ação">
                          <button className="btn btn-primary" style={{ padding: '7px 12px', fontSize: 12 }}
                            onClick={() => void callClient(row.client as ClientRecord, 'troca_grau', regradeMessage(row.client.name, row.monthsSince))}>
                            💬 Chamar no WhatsApp
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <>
          <section className={styles.toolbar} style={{ gridTemplateColumns: 'auto 1fr auto' }}>
            <label className={styles.archiveToggle}>
              Mês:
              <select value={month} onChange={(event) => setMonth(Number(event.target.value))}
                style={{ background: 'transparent', color: 'var(--text-primary)', border: 0, font: 'inherit', fontWeight: 800 }}>
                {MONTH_LABELS.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
              </select>
            </label>
            <p className={styles.helper} style={{ margin: 0 }}>Só aparece quem tem a data de nascimento na ficha.</p>
            <div className={styles.totalCard}><strong>{birthdays.length}</strong><span>aniversariantes</span></div>
          </section>
          <section className={styles.tableCard}>
            {loading ? <div className={styles.emptyState}>Carregando...</div> : birthdays.length === 0 ? (
              <div className={styles.emptyState}><strong>Nenhum aniversariante em {MONTH_LABELS[month - 1]}</strong><span>Complete a data de nascimento na ficha dos clientes.</span></div>
            ) : (
              <div className={styles.tableWrap}>
                <table style={{ minWidth: 760 }}>
                  <thead><tr><th>Dia</th><th>Cliente</th><th>Idade</th><th>Telefone</th><th>Situação</th><th>Ação</th></tr></thead>
                  <tbody>
                    {birthdays.map((row) => {
                      const isToday = Number(today.slice(5, 7)) === month && Number(today.slice(8, 10)) === row.day;
                      return (
                        <tr key={row.client.id} style={{ cursor: 'default' }}>
                          <td data-label="Dia"><strong>{String(row.day).padStart(2, '0')}/{String(month).padStart(2, '0')}</strong>{isToday ? <div style={{ fontSize: 11, color: '#f59e0b', fontWeight: 800 }}>HOJE</div> : null}</td>
                          <td data-label="Cliente"><strong>{row.client.name}</strong></td>
                          <td data-label="Idade">{row.age !== null ? `${row.age} anos` : '—'}</td>
                          <td data-label="Telefone">{formatPhone(phoneOf(row.client))}</td>
                          <td data-label="Situação">{row.contactedThisYear
                            ? pill('Já parabenizado', '#38bdf8', 'rgba(56,189,248,.15)')
                            : pill('Parabenizar', '#22c55e', 'rgba(34,197,94,.15)')}</td>
                          <td data-label="Ação">
                            <button className="btn btn-primary" style={{ padding: '7px 12px', fontSize: 12 }}
                              onClick={() => void callClient(row.client as ClientRecord, 'aniversario', birthdayMessage(row.client.name))}>
                              💬 Parabenizar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
