'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { fetchAll } from '@/lib/fetch-all';
import type { LabMovement, Laboratory, ServiceOrder } from '@/types/clients';
import { getTodayISO } from '@/lib/utils';
import { REASON_LABELS, currentlyAtLab, sortMovements, statsByLab, type OutAtLab } from '@/lib/laboratorio';
import { useConfirm } from '@/components/ConfirmDialog';
import styles from '../clientes/clientes.module.css';

type Tab = 'agora' | 'historico' | 'cadastro';

interface LabForm { name: string; phone: string; contact_name: string; avg_days: string; notes: string; active: boolean }
const EMPTY_LAB: LabForm = { name: '', phone: '', contact_name: '', avg_days: '', notes: '', active: true };

const formatDate = (value: string | null) => value
  ? new Intl.DateTimeFormat('pt-BR').format(new Date(`${value.slice(0, 10)}T12:00:00`))
  : '—';

const tabStyle = (active: boolean): React.CSSProperties => ({
  padding: '10px 16px', borderRadius: 10, fontSize: 13, fontWeight: 800,
  border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--glass-border-strong)'}`,
  color: active ? '#111' : 'var(--text-secondary)',
  background: active ? 'var(--accent-primary)' : 'var(--bg-card)',
});
const pill = (text: string, color: string, bg: string) => (
  <span style={{ color, background: bg, padding: '4px 9px', borderRadius: 999, fontSize: 10, fontWeight: 800, whiteSpace: 'nowrap' }}>{text}</span>
);
const LAB_BADGE: React.CSSProperties = {
  color: '#c084fc', background: 'rgba(192,132,252,.18)', display: 'inline-block', padding: '5px 11px',
  borderRadius: 999, fontSize: 12, fontWeight: 800, whiteSpace: 'nowrap',
};

export default function LaboratoriosPage() {
  const supabase = useMemo(() => createClient(), []);
  const { confirm, confirmDialog } = useConfirm();
  const today = getTodayISO();
  const [tab, setTab] = useState<Tab>('agora');
  const [labs, setLabs] = useState<Laboratory[]>([]);
  const [movements, setMovements] = useState<LabMovement[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [labFilter, setLabFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<LabForm>(EMPTY_LAB);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    const [labsRes, movRes, ordersRes] = await Promise.all([
      supabase.from('laboratories').select('*').order('name'),
      fetchAll((from, to) => supabase.from('lab_movements').select('*').order('moved_on', { ascending: false }).order('id').range(from, to)),
      fetchAll((from, to) => supabase.from('service_orders').select('*').order('created_at', { ascending: false }).order('id').range(from, to)),
    ]);
    const missingTables = Boolean(labsRes.error || movRes.error);
    setMissing(missingTables);
    if (ordersRes.error) setError(`Não foi possível carregar as ordens: ${ordersRes.error.message}`);
    setLabs((labsRes.data || []) as Laboratory[]);
    setMovements((movRes.data || []) as LabMovement[]);
    setOrders((ordersRes.data || []) as ServiceOrder[]);
    setLoading(false);
  };

  useEffect(() => { void loadData(); }, []);

  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const labByName = useMemo(() => new Map(labs.map((l) => [l.name.trim().toLowerCase(), l])), [labs]);

  const atLab = useMemo(() => orders
    .map((order) => ({ order, info: currentlyAtLab(order, movements, today) }))
    .filter((row): row is { order: ServiceOrder; info: OutAtLab<LabMovement> } => row.info !== null)
    .filter((row) => !labFilter || row.info.movement.laboratory.trim().toLowerCase() === labFilter)
    .sort((a, b) => (b.info.daysLate - a.info.daysLate) || (b.info.daysOut - a.info.daysOut)),
  [orders, movements, today, labFilter]);

  const history = useMemo(() => sortMovements(movements).reverse()
    .filter((m) => !labFilter || m.laboratory.trim().toLowerCase() === labFilter), [movements, labFilter]);
  const stats = useMemo(() => statsByLab(movements), [movements]);
  const overdueCount = atLab.filter((row) => row.info.overdue).length;

  const labNames = useMemo(() => {
    const names = new Set<string>(labs.map((l) => l.name));
    movements.forEach((m) => names.add(m.laboratory));
    return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [labs, movements]);

  const openNew = () => { setEditingId(null); setForm(EMPTY_LAB); setError(''); setFormOpen(true); };
  const openEdit = (lab: Laboratory) => {
    setEditingId(lab.id);
    setForm({
      name: lab.name, phone: lab.phone || '', contact_name: lab.contact_name || '',
      avg_days: lab.avg_days === null ? '' : String(lab.avg_days), notes: lab.notes || '', active: lab.active,
    });
    setError('');
    setFormOpen(true);
  };

  const saveLab = async (event: React.FormEvent) => {
    event.preventDefault();
    const name = form.name.trim();
    if (name.length < 2) return setError('Informe o nome do laboratório.');
    const days = form.avg_days.trim() === '' ? null : Number(form.avg_days);
    if (days !== null && (!Number.isInteger(days) || days < 0 || days > 120)) return setError('Prazo médio: um número de dias entre 0 e 120.');
    const clash = labs.find((l) => l.name.trim().toLowerCase() === name.toLowerCase() && l.id !== editingId);
    if (clash) return setError(`Já existe o laboratório “${clash.name}”.`);
    setSaving(true);
    const payload = {
      name, phone: form.phone.trim() || null, contact_name: form.contact_name.trim() || null,
      avg_days: days, notes: form.notes.trim() || null, active: form.active,
    };
    const { error: err } = editingId
      ? await supabase.from('laboratories').update(payload).eq('id', editingId)
      : await supabase.from('laboratories').insert(payload);
    setSaving(false);
    if (err) return setError(`Não foi possível salvar: ${err.message}`);
    setFormOpen(false);
    setNotice(editingId ? 'Laboratório atualizado.' : `Laboratório ${name} cadastrado.`);
    await loadData();
  };

  const removeLab = async (lab: Laboratory) => {
    const ok = await confirm({
      title: 'Excluir este laboratório?',
      message: `${lab.name} sai do cadastro. O histórico de idas e voltas das O.S. continua guardado. Se só parou de usar, prefira “Desativar”.`,
      confirmLabel: 'Sim, excluir',
    });
    if (!ok) return;
    const { error: err } = await supabase.from('laboratories').delete().eq('id', lab.id);
    if (err) return setError(`Não foi possível excluir: ${err.message}`);
    setNotice('Laboratório excluído.');
    await loadData();
  };

  const removeMovement = async (movement: LabMovement) => {
    const order = orderById.get(movement.service_order_id);
    const ok = await confirm({
      title: 'Apagar este lançamento?',
      message: `${movement.direction === 'saida' ? 'Saída para' : 'Volta de'} ${movement.laboratory} em ${formatDate(movement.moved_on)}${order ? ` (O.S. #${order.os_number})` : ''}. Use só para corrigir lançamento errado.`,
      confirmLabel: 'Sim, apagar',
    });
    if (!ok) return;
    const { error: err } = await supabase.from('lab_movements').delete().eq('id', movement.id);
    if (err) return setError(`Não foi possível apagar: ${err.message}`);
    setNotice('Lançamento apagado.');
    await loadData();
  };

  const whatsLab = (lab: Laboratory | undefined) => {
    const digits = (lab?.phone || '').replace(/\D/g, '');
    if (digits.length < 10) return null;
    return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}`;
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Nossa Ótica CRM</span>
          <h1>Laboratórios</h1>
          <p>Cadastro dos laboratórios, o que está fora da loja agora e o histórico de cada ida e volta. A saída e a volta são lançadas dentro da O.S. (botões “Saiu para o lab” e “Voltou do lab”).</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={openNew} disabled={missing}>+ Novo laboratório</button>
        </div>
      </header>

      {error && !formOpen && <div className={styles.errorBanner}>{error}<button onClick={() => setError('')}>×</button></div>}
      {notice && <div className={styles.noticeBanner}>{notice}<button onClick={() => setNotice('')}>×</button></div>}
      {missing && !loading && (
        <div className={styles.errorBanner}>Falta rodar a migration 033 no Supabase para o cadastro e o histórico de laboratórios funcionarem.</div>
      )}

      <nav style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button style={tabStyle(tab === 'agora')} onClick={() => setTab('agora')}>🧪 No laboratório agora ({atLab.length}){overdueCount ? ` · ${overdueCount} atrasada(s)` : ''}</button>
        <button style={tabStyle(tab === 'historico')} onClick={() => setTab('historico')}>↔ Histórico de ida e volta</button>
        <button style={tabStyle(tab === 'cadastro')} onClick={() => setTab('cadastro')}>🏷 Cadastro ({labs.length})</button>
        {tab !== 'cadastro' && (
          <select value={labFilter} onChange={(event) => setLabFilter(event.target.value)}
            style={{ marginLeft: 'auto', padding: '10px 12px', borderRadius: 10, background: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--glass-border-strong)', font: 'inherit', fontSize: 13 }}>
            <option value="">Todos os laboratórios</option>
            {labNames.map((name) => <option key={name} value={name.trim().toLowerCase()}>{name}</option>)}
          </select>
        )}
      </nav>

      {tab === 'agora' && (
        <section className={styles.tableCard}>
          {loading ? <div className={styles.emptyState}>Carregando...</div> : atLab.length === 0 ? (
            <div className={styles.emptyState}><strong>Nenhuma O.S. no laboratório agora</strong><span>Quando você lançar “Saiu para o lab” numa O.S., ela aparece aqui até voltar.</span></div>
          ) : (
            <div className={styles.tableWrap}>
              <table style={{ minWidth: 900 }}>
                <thead><tr><th>O.S.</th><th>Cliente</th><th>Laboratório</th><th>Motivo</th><th>Saiu em</th><th>Dias fora</th><th>Previsão de volta</th><th>Situação</th></tr></thead>
                <tbody>
                  {atLab.map(({ order, info }) => {
                    const lab = labByName.get(info.movement.laboratory.trim().toLowerCase());
                    const link = whatsLab(lab);
                    return (
                      <tr key={order.id} style={{ cursor: 'default' }}>
                        <td data-label="O.S."><strong>#{order.os_number}</strong></td>
                        <td data-label="Cliente"><strong>{order.client_name}</strong></td>
                        <td data-label="Laboratório">
                          <span style={LAB_BADGE}>{info.movement.laboratory}</span>
                          {link ? <div><a href={link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11, color: 'var(--accent-primary)', fontWeight: 800 }}>💬 cobrar o lab</a></div> : null}
                        </td>
                        <td data-label="Motivo">{REASON_LABELS[info.movement.reason] || info.movement.reason}</td>
                        <td data-label="Saiu em">{formatDate(info.movement.moved_on)}</td>
                        <td data-label="Dias fora"><strong>{info.daysOut} {info.daysOut === 1 ? 'dia' : 'dias'}</strong></td>
                        <td data-label="Previsão de volta">{formatDate(info.movement.expected_return)}</td>
                        <td data-label="Situação">{info.overdue
                          ? pill(`Atrasada ${info.daysLate} ${info.daysLate === 1 ? 'dia' : 'dias'}`, '#f87171', 'rgba(239,68,68,.15)')
                          : info.movement.expected_return
                            ? pill('No prazo', '#22c55e', 'rgba(34,197,94,.15)')
                            : pill('Sem previsão', '#cbd5e1', 'rgba(148,163,184,.15)')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'historico' && (
        <>
          {stats.length > 0 && (
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12 }}>
              {stats.filter((s) => !labFilter || s.laboratory.toLowerCase() === labFilter).map((s) => (
                <div key={s.laboratory} className={styles.profileGrid} style={{ gridTemplateColumns: '1fr', gap: 6 }}>
                  <span style={LAB_BADGE}>{s.laboratory}</span>
                  <strong>{s.trips} {s.trips === 1 ? 'envio' : 'envios'}</strong>
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
                    Média: {s.averageDays === null ? '—' : `${s.averageDays} dias`} · Refazer/garantia: {s.redoCount}
                  </p>
                </div>
              ))}
            </section>
          )}
          <section className={styles.tableCard}>
            {loading ? <div className={styles.emptyState}>Carregando...</div> : history.length === 0 ? (
              <div className={styles.emptyState}><strong>Nenhuma ida ou volta lançada ainda</strong><span>Os lançamentos são feitos dentro de cada O.S.</span></div>
            ) : (
              <div className={styles.tableWrap}>
                <table style={{ minWidth: 900 }}>
                  <thead><tr><th>Data</th><th>Movimento</th><th>O.S.</th><th>Cliente</th><th>Laboratório</th><th>Motivo</th><th>Observação</th><th></th></tr></thead>
                  <tbody>
                    {history.map((m) => {
                      const order = orderById.get(m.service_order_id);
                      return (
                        <tr key={m.id} style={{ cursor: 'default' }}>
                          <td data-label="Data">{formatDate(m.moved_on)}</td>
                          <td data-label="Movimento">{m.direction === 'saida'
                            ? pill('→ Saiu da loja', '#f59e0b', 'rgba(245,158,11,.15)')
                            : pill('← Voltou p/ loja', '#22c55e', 'rgba(34,197,94,.15)')}</td>
                          <td data-label="O.S."><strong>{order ? `#${order.os_number}` : '—'}</strong></td>
                          <td data-label="Cliente">{order?.client_name || '—'}</td>
                          <td data-label="Laboratório"><span style={LAB_BADGE}>{m.laboratory}</span></td>
                          <td data-label="Motivo">{REASON_LABELS[m.reason] || m.reason}</td>
                          <td data-label="Observação" className={styles.noteCell}>{m.notes || '—'}</td>
                          <td data-label="" onClick={(event) => event.stopPropagation()}>
                            <div className={styles.actions}><button className={styles.dangerAction} onClick={() => void removeMovement(m)}>Apagar</button></div>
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

      {tab === 'cadastro' && (
        <section className={styles.tableCard}>
          {loading ? <div className={styles.emptyState}>Carregando...</div> : labs.length === 0 ? (
            <div className={styles.emptyState}><strong>Nenhum laboratório cadastrado</strong><span>Use “+ Novo laboratório”.</span></div>
          ) : (
            <div className={styles.tableWrap}>
              <table style={{ minWidth: 860 }}>
                <thead><tr><th>Laboratório</th><th>Telefone / WhatsApp</th><th>Contato</th><th>Prazo médio</th><th>Observação</th><th>Situação</th><th>Ações</th></tr></thead>
                <tbody>
                  {labs.map((lab) => (
                    <tr key={lab.id} onClick={() => openEdit(lab)} className={lab.active ? '' : styles.archivedRow}>
                      <td data-label="Laboratório"><span style={LAB_BADGE}>{lab.name}</span></td>
                      <td data-label="Telefone">{lab.phone || '—'}</td>
                      <td data-label="Contato">{lab.contact_name || '—'}</td>
                      <td data-label="Prazo médio">{lab.avg_days === null ? '—' : `${lab.avg_days} dias`}</td>
                      <td data-label="Observação" className={styles.noteCell}>{lab.notes || '—'}</td>
                      <td data-label="Situação">{lab.active ? pill('Ativo', '#22c55e', 'rgba(34,197,94,.15)') : pill('Desativado', '#cbd5e1', 'rgba(148,163,184,.15)')}</td>
                      <td data-label="Ações" onClick={(event) => event.stopPropagation()}>
                        <div className={styles.actions}>
                          <button onClick={() => openEdit(lab)}>Editar</button>
                          <button className={styles.dangerAction} onClick={() => void removeLab(lab)}>Excluir</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {formOpen && (
        <div className={styles.overlay} onMouseDown={() => !saving && setFormOpen(false)}>
          <form className={styles.modal} onSubmit={saveLab} onMouseDown={(event) => event.stopPropagation()} style={{ width: 'min(620px, 100%)' }}>
            <div className={styles.modalHeader}><div><span className={styles.eyebrow}>Laboratório</span><h2>{editingId ? 'Editar laboratório' : 'Novo laboratório'}</h2></div><button type="button" onClick={() => setFormOpen(false)}>×</button></div>
            {error && <div className={styles.errorBanner}>{error}<button type="button" onClick={() => setError('')}>×</button></div>}
            <section className={styles.formSection}>
              <div className={styles.formGrid}>
                <label className={styles.fullField}>Nome *<input required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Ex: Vision Lab" /></label>
                <label>Telefone / WhatsApp<input maxLength={40} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="(62) 99999-9999" /></label>
                <label>Pessoa de contato<input maxLength={120} value={form.contact_name} onChange={(event) => setForm({ ...form, contact_name: event.target.value })} /></label>
                <label>Prazo médio (dias)<input inputMode="numeric" maxLength={3} value={form.avg_days} onChange={(event) => setForm({ ...form, avg_days: event.target.value.replace(/\D/g, '') })} placeholder="Ex: 7" /></label>
                <label>Situação<select value={form.active ? 'sim' : 'nao'} onChange={(event) => setForm({ ...form, active: event.target.value === 'sim' })}><option value="sim">Ativo</option><option value="nao">Desativado (não aparece na O.S.)</option></select></label>
                <label className={styles.fullField}>Observação<textarea rows={3} maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Ex: só pega pedido até 16h; trabalha com Hoya e Zeiss" /></label>
              </div>
              <p className={styles.helper} style={{ marginTop: 10 }}>O prazo médio vira a previsão de volta sugerida quando você lança a saída na O.S.</p>
            </section>
            <div className={styles.modalFooter}><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>Cancelar</button><button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Salvando...' : 'Salvar'}</button></div>
          </form>
        </div>
      )}

      {confirmDialog}
    </div>
  );
}
