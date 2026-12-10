import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Circle,
  Columns3,
  FileText,
  List,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  UserCheck,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  ClienteRegistro,
  CrmLeadDetalheResponse,
  CrmLeadRegistro,
  CrmTarefaRegistro,
  EtapaFunilCrm,
  ExcursaoRegistro,
  ProdutoPacoteRegistro,
  SalvarLeadCrmPayload,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import { PersonPicker } from './person-picker';

export interface QuotePrefillFromLead {
  id_cliente: string;
  id_lead: string;
  titulo: string;
  destino: string;
  data_ida?: string;
  qtd_passageiros?: number;
}

interface CrmModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
  onCreateQuoteFromLead?: (prefill: QuotePrefillFromLead) => void;
}

const STAGES: Array<{ id: EtapaFunilCrm; label: string; tone: string }> = [
  { id: 'NOVO_CONTATO', label: 'Novo contato', tone: 'border-sky-500/30 bg-sky-500/10 text-sky-300' },
  { id: 'ATENDIMENTO', label: 'Em atendimento', tone: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300' },
  { id: 'COTACAO_ENVIADA', label: 'Cotação enviada', tone: 'border-amber-500/30 bg-amber-500/10 text-amber-300' },
  { id: 'NEGOCIACAO', label: 'Negociação', tone: 'border-purple-500/30 bg-purple-500/10 text-purple-300' },
  { id: 'FECHADO_GANHO', label: 'Fechado ganho', tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' },
  { id: 'FECHADO_PERDIDO', label: 'Perdido', tone: 'border-rose-500/30 bg-rose-500/10 text-rose-300' },
];

const DEFAULT_LEAD_FORM: SalvarLeadCrmPayload = {
  id_cliente: '',
  titulo_oportunidade: '',
  tipo_interesse: 'PACOTE',
  id_produto: '',
  id_excursao: '',
  destino_interesse: '',
  data_prevista_viagem: '',
  qtd_adultos: 2,
  qtd_criancas: 0,
  valor_estimado: 0,
  origem_lead: 'WHATSAPP',
  etapa_funil: 'NOVO_CONTATO',
  prioridade: 'MEDIA',
  proximo_followup_em: '',
  observacoes: '',
};

export function CrmModule({
  user,
  onBackToDashboard,
  onCreateQuoteFromLead,
}: CrmModuleProps) {
  const canWrite = hasPermission(user, 'crm:escrever');
  const canCreateQuote = hasPermission(user, 'cotacoes:escrever');

  const [viewMode, setViewMode] = useState<'kanban' | 'lista' | 'tarefas'>('kanban');
  const [leads, setLeads] = useState<CrmLeadRegistro[]>([]);
  const [tarefas, setTarefas] = useState<CrmTarefaRegistro[]>([]);
  const [clientes, setClientes] = useState<ClienteRegistro[]>([]);
  const [produtos, setProdutos] = useState<ProdutoPacoteRegistro[]>([]);
  const [excursoes, setExcursoes] = useState<ExcursaoRegistro[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [onlyPendingTasks, setOnlyPendingTasks] = useState(true);

  // Modal Criar / Editar Lead
  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const [leadForm, setLeadForm] = useState<SalvarLeadCrmPayload>(DEFAULT_LEAD_FORM);
  const [savingLead, setSavingLead] = useState(false);
  const [leadFormErr, setLeadFormErr] = useState<string | null>(null);

  // Modal Detalhe do Lead
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<CrmLeadDetalheResponse | null>(null);
  const [detailErr, setDetailErr] = useState<string | null>(null);
  const [interactionType, setInteractionType] = useState('WHATSAPP');
  const [interactionText, setInteractionText] = useState('');
  const [lossReasonPrompt, setLossReasonPrompt] = useState('');
  const [showLossReasonBox, setShowLossReasonBox] = useState(false);

  // Inline / Modal Nova Tarefa
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskPriority, setTaskPriority] = useState('MEDIA');
  const [taskLeadId, setTaskLeadId] = useState('');
  const [savingTask, setSavingTask] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [leadRows, taskRows, cliRows, prodRows, excRows] = await Promise.all([
        odysseyClient.listarLeadsCrm(),
        odysseyClient.listarTarefasCrm({}),
        hasPermission(user, 'clientes:ler')
          ? odysseyClient.listarClientesDetalhado()
          : Promise.resolve([]),
        hasPermission(user, 'produtos:ler')
          ? odysseyClient.listarProdutos()
          : Promise.resolve([]),
        hasPermission(user, 'excursoes:ler')
          ? odysseyClient.listarExcursoes({ status: 'ATIVAS' })
          : Promise.resolve([]),
      ]);
      setLeads(Array.isArray(leadRows) ? leadRows : []);
      setTarefas(Array.isArray(taskRows) ? taskRows : []);
      setClientes(Array.isArray(cliRows) ? cliRows : []);
      setProdutos(Array.isArray(prodRows) ? prodRows : []);
      setExcursoes(Array.isArray(excRows) ? excRows : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar dados do CRM.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return leads;
    return leads.filter((l) =>
      `${l.codigo_oportunidade} ${l.titulo_oportunidade} ${l.nome_contato} ${l.cliente_nome || ''} ${l.destino_interesse || ''} ${l.telefone_whatsapp}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [leads, search]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    return tarefas.filter((t) => {
      if (onlyPendingTasks && t.concluida) return false;
      if (!q) return true;
      return `${t.titulo} ${t.lead_titulo || ''} ${t.cliente_nome || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q);
    });
  }, [tarefas, onlyPendingTasks, search]);

  const openDetail = async (idLead: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailErr(null);
    setShowLossReasonBox(false);
    setLossReasonPrompt('');
    try {
      const res = await odysseyClient.detalharLeadCrm(idLead);
      setDetailData(res);
    } catch (e) {
      setDetailErr(e instanceof Error ? e.message : 'Erro ao detalhar oportunidade.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeadFormErr(null);
    if (!leadForm.id_cliente) {
      setLeadFormErr('Selecione ou cadastre a pessoa no cadastro central.');
      return;
    }
    if (!leadForm.titulo_oportunidade.trim()) {
      setLeadFormErr('Informe o título da oportunidade.');
      return;
    }
    setSavingLead(true);
    try {
      await odysseyClient.salvarLeadCrm(leadForm);
      setLeadModalOpen(false);
      setFeedback(leadForm.id ? 'Oportunidade atualizada.' : 'Oportunidade criada no funil.');
      await loadData();
    } catch (err) {
      setLeadFormErr(err instanceof Error ? err.message : 'Erro ao salvar oportunidade.');
    } finally {
      setSavingLead(false);
    }
  };

  const handleMoveStage = async (
    idLead: string,
    novaEtapa: EtapaFunilCrm,
    motivoPerda?: string
  ) => {
    if (!canWrite) return;
    setDetailErr(null);
    try {
      await odysseyClient.moverEtapaLeadCrm({
        id_lead: idLead,
        etapa_funil: novaEtapa,
        ...(motivoPerda ? { motivo_perda: motivoPerda } : {}),
      });
      const updatedDetail = await odysseyClient.detalharLeadCrm(idLead);
      setDetailData(updatedDetail);
      setShowLossReasonBox(false);
      setLossReasonPrompt('');
      setFeedback(`Etapa alterada para ${STAGES.find((s) => s.id === novaEtapa)?.label ?? novaEtapa}.`);
      await loadData();
    } catch (err) {
      setDetailErr(err instanceof Error ? err.message : 'Erro ao mover etapa.');
    }
  };

  const handleAddInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailData || !interactionText.trim()) return;
    setDetailErr(null);
    try {
      await odysseyClient.registrarInteracaoCrm({
        id_lead: detailData.lead.id,
        tipo_interacao: interactionType,
        resumo: interactionText.trim(),
      });
      setInteractionText('');
      await openDetail(detailData.lead.id);
      await loadData();
    } catch (err) {
      setDetailErr(err instanceof Error ? err.message : 'Erro ao registrar interação.');
    }
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setSavingTask(true);
    try {
      await odysseyClient.salvarTarefaCrm({
        id_lead: taskLeadId || undefined,
        titulo: taskTitle.trim(),
        data_vencimento: taskDue || undefined,
        prioridade: taskPriority,
      });
      setTaskModalOpen(false);
      setTaskTitle('');
      setTaskDue('');
      setFeedback('Tarefa / follow-up registrado.');
      if (detailData && taskLeadId === detailData.lead.id) {
        await openDetail(detailData.lead.id);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar tarefa.');
    } finally {
      setSavingTask(false);
    }
  };

  const handleToggleTask = async (task: CrmTarefaRegistro) => {
    if (!canWrite) return;
    try {
      await odysseyClient.salvarTarefaCrm({
        id: task.id,
        toggle_concluida: true,
        concluida: !task.concluida,
      });
      if (detailData && task.id_lead === detailData.lead.id) {
        await openDetail(detailData.lead.id);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar tarefa.');
    }
  };

  const pipelineValorAtivo = useMemo(
    () =>
      leads
        .filter((l) => l.etapa_funil !== 'FECHADO_GANHO' && l.etapa_funil !== 'FECHADO_PERDIDO')
        .reduce((sum, l) => sum + Number(l.valor_estimado || 0), 0),
    [leads]
  );

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">ATENDIMENTO & FUNIL DE VENDAS</div>
          <h1>CRM e Oportunidades</h1>
          <p>
            Acompanhe cada interessado do primeiro contato ao fechamento, sem
            duplicar cadastros e com histórico completo de interações.
          </p>
        </div>

        <div className="welcome-actions flex-wrap">
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft size={15} />
            Voltar
          </Button>
          <Button variant="outline" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Atualizar
          </Button>
          {canWrite && (
            <Button
              variant="outline"
              onClick={() => {
                setTaskLeadId('');
                setTaskTitle('');
                setTaskDue('');
                setTaskModalOpen(true);
              }}
            >
              <CalendarClock size={15} />
              Nova tarefa
            </Button>
          )}
          {canWrite && (
            <Button
              onClick={() => {
                setLeadForm(DEFAULT_LEAD_FORM);
                setLeadFormErr(null);
                setLeadModalOpen(true);
              }}
            >
              <Plus size={15} />
              Nova oportunidade
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)}>Fechar</button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle size={15} />
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              viewMode === 'kanban'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Columns3 size={14} />
            Funil Kanban
          </button>
          <button
            type="button"
            onClick={() => setViewMode('lista')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              viewMode === 'lista'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <List size={14} />
            Lista ({filteredLeads.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('tarefas')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              viewMode === 'tarefas'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <CalendarClock size={14} />
            Follow-ups ({tarefas.filter((t) => !t.concluida).length})
          </button>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs text-slate-300 tabular-nums">
            Em negociação:{' '}
            <strong className="text-slate-100">{moneyExact(pipelineValorAtivo)}</strong>
          </span>
          <div className="relative w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="w-full rounded-xl border border-white/10 bg-slate-900/70 pl-9 pr-3 py-2 text-xs text-slate-100"
              placeholder="Buscar lead, destino ou contato..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <section className="content-band py-12 flex justify-center gap-2 text-xs text-slate-400">
          <Loader2 size={15} className="animate-spin" />
          Carregando funil comercial...
        </section>
      ) : viewMode === 'kanban' ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
          {STAGES.map((stage) => {
            const stageLeads = filteredLeads.filter((l) => l.etapa_funil === stage.id);
            const stageSum = stageLeads.reduce((s, l) => s + Number(l.valor_estimado || 0), 0);
            return (
              <div
                key={stage.id}
                className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex flex-col gap-2.5 min-h-[260px]"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                  <div>
                    <div className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium border ${stage.tone}`}>
                      {stage.label}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
                      {moneyExact(stageSum)}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-300 tabular-nums">
                    {stageLeads.length}
                  </span>
                </div>

                <div className="space-y-2 flex-1">
                  {stageLeads.length > 0 ? (
                    stageLeads.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => void openDetail(l.id)}
                        className="w-full text-left rounded-lg border border-white/10 bg-slate-950/60 hover:border-sky-400/40 p-2.5 space-y-1.5 transition"
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                          <span>{l.codigo_oportunidade}</span>
                          <span className="tabular-nums">{l.prioridade}</span>
                        </div>
                        <div className="text-xs font-medium text-slate-100 line-clamp-2">
                          {l.titulo_oportunidade}
                        </div>
                        <div className="text-[11px] text-slate-300 truncate">
                          {l.cliente_nome || l.nome_contato}
                        </div>
                        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/5 tabular-nums">
                          <span className="text-emerald-300 font-medium">
                            {moneyExact(l.valor_estimado)}
                          </span>
                          <span className="text-slate-400">
                            {l.qtd_adultos + l.qtd_criancas} pax
                          </span>
                        </div>
                      </button>
                    ))
                  ) : (
                    <div className="text-[11px] text-slate-500 py-6 text-center">
                      Sem oportunidades
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === 'lista' ? (
        <section className="content-band">
          {filteredLeads.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="occupancy-table">
                <thead>
                  <tr>
                    <th>Oportunidade</th>
                    <th>Contato</th>
                    <th>Interesse / Destino</th>
                    <th>Etapa</th>
                    <th>Valor estimado</th>
                    <th>Follow-up</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLeads.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <strong>{l.titulo_oportunidade}</strong>
                        <small>{l.codigo_oportunidade}</small>
                      </td>
                      <td>
                        {l.cliente_nome || l.nome_contato}
                        <small>{l.telefone_whatsapp}</small>
                      </td>
                      <td>
                        {l.destino_interesse || l.produto_titulo || l.excursao_titulo || 'Personalizado'}
                        <small>{l.qtd_adultos} adult. / {l.qtd_criancas} cri.</small>
                      </td>
                      <td>
                        {STAGES.find((s) => s.id === l.etapa_funil)?.label ?? l.etapa_funil}
                      </td>
                      <td className="tabular-nums">{moneyExact(l.valor_estimado)}</td>
                      <td className="tabular-nums">{l.proximo_followup_em || '—'}</td>
                      <td className="text-right">
                        <Button size="sm" variant="outline" onClick={() => void openDetail(l.id)}>
                          Abrir
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <h3>Nenhuma oportunidade encontrada</h3>
              <p>Cadastre uma nova oportunidade para iniciar o atendimento comercial.</p>
            </div>
          )}
        </section>
      ) : (
        <section className="content-band space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Tarefas e Follow-ups</h2>
            <label className="inline-flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={onlyPendingTasks}
                onChange={(e) => setOnlyPendingTasks(e.target.checked)}
              />
              Mostrar apenas pendentes
            </label>
          </div>
          {filteredTasks.length > 0 ? (
            <div className="space-y-2">
              {filteredTasks.map((t) => (
                <div
                  key={t.id}
                  className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => void handleToggleTask(t)}
                    disabled={!canWrite}
                    className="flex items-center gap-3 text-left min-w-0 flex-1"
                  >
                    {t.concluida ? (
                      <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                    ) : (
                      <Circle size={16} className="text-slate-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className={`text-xs font-medium ${t.concluida ? 'line-through text-slate-500' : 'text-slate-100'}`}>
                        {t.titulo}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {t.cliente_nome || 'Sem cliente'}
                        {t.lead_titulo ? ` · ${t.lead_titulo}` : ''}
                      </div>
                    </div>
                  </button>
                  <div className="text-right text-[11px] text-slate-400 shrink-0 tabular-nums">
                    <div>{t.data_vencimento || 'Sem prazo'}</div>
                    <div>{t.prioridade}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>Nenhuma tarefa listada</h3>
              <p>Todos os follow-ups filtrados foram concluídos.</p>
            </div>
          )}
        </section>
      )}

      {/* Modal Criar / Editar Oportunidade */}
      <Dialog open={leadModalOpen} onOpenChange={setLeadModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogTitle>{leadForm.id ? 'Editar oportunidade CRM' : 'Nova oportunidade no CRM'}</DialogTitle>
          <DialogDescription>
            Vincule a pessoa do cadastro central para manter todo o relacionamento unificado.
          </DialogDescription>

          <form onSubmit={handleSaveLead} className="space-y-4 mt-2">
            {leadFormErr && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                {leadFormErr}
              </div>
            )}

            <PersonPicker
              clientes={clientes}
              value={leadForm.id_cliente || ''}
              label="Pessoa interessada (Cadastro Central) *"
              onChange={(cid, cli) =>
                setLeadForm((f) => ({
                  ...f,
                  id_cliente: cid,
                  nome_contato: cli?.nome_completo,
                  telefone_whatsapp: cli?.telefone_whatsapp,
                  email: cli?.email,
                }))
              }
              onClienteCreated={(novo) => setClientes((prev) => [novo, ...prev])}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-300 space-y-1 sm:col-span-2">
                <span>Título da oportunidade *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  placeholder="Ex.: Família Silva — Gramado Julho"
                  value={leadForm.titulo_oportunidade}
                  onChange={(e) => setLeadForm((f) => ({ ...f, titulo_oportunidade: e.target.value }))}
                />
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Tipo de interesse</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.tipo_interesse}
                  onChange={(e) => setLeadForm((f) => ({ ...f, tipo_interesse: e.target.value }))}
                >
                  <option value="PACOTE">Pacote de catálogo</option>
                  <option value="EXCURSAO">Excursão própria</option>
                  <option value="PASSAGEM">Aéreo / Rodoviário</option>
                  <option value="HOSPEDAGEM">Hospedagem</option>
                  <option value="PERSONALIZADO">Roteiro personalizado</option>
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Origem do lead</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.origem_lead}
                  onChange={(e) => setLeadForm((f) => ({ ...f, origem_lead: e.target.value }))}
                >
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="INSTAGRAM">Instagram</option>
                  <option value="INDICACAO">Indicação</option>
                  <option value="SITE">Site / Formulário</option>
                  <option value="BALCAO">Atendimento presencial</option>
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Produto do catálogo (opcional)</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.id_produto || ''}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const p = produtos.find((item) => item.id === pid);
                    setLeadForm((f) => ({
                      ...f,
                      id_produto: pid,
                      destino_interesse: p ? p.destino : f.destino_interesse,
                      valor_estimado: p ? p.preco_referencia_venda : f.valor_estimado,
                    }));
                  }}
                >
                  <option value="">Nenhum</option>
                  {produtos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo_produto} — {p.titulo}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Excursão (opcional)</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.id_excursao || ''}
                  onChange={(e) => {
                    const eid = e.target.value;
                    const ex = excursoes.find((item) => item.id === eid);
                    setLeadForm((f) => ({
                      ...f,
                      id_excursao: eid,
                      destino_interesse: ex ? ex.destino : f.destino_interesse,
                      data_prevista_viagem: ex ? ex.data_saida : f.data_prevista_viagem,
                      valor_estimado: ex ? ex.preco_venda_padrao : f.valor_estimado,
                    }));
                  }}
                >
                  <option value="">Nenhuma</option>
                  {excursoes.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.codigo_excursao} — {ex.titulo}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Destino desejado</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.destino_interesse || ''}
                  onChange={(e) => setLeadForm((f) => ({ ...f, destino_interesse: e.target.value }))}
                />
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Data prevista da viagem</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.data_prevista_viagem || ''}
                  onChange={(e) => setLeadForm((f) => ({ ...f, data_prevista_viagem: e.target.value }))}
                />
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Adultos</span>
                <input
                  type="number"
                  min={0}
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.qtd_adultos ?? 2}
                  onChange={(e) => setLeadForm((f) => ({ ...f, qtd_adultos: Number(e.target.value) }))}
                />
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Crianças</span>
                <input
                  type="number"
                  min={0}
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.qtd_criancas ?? 0}
                  onChange={(e) => setLeadForm((f) => ({ ...f, qtd_criancas: Number(e.target.value) }))}
                />
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Valor estimado (R$)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.valor_estimado ?? 0}
                  onChange={(e) => setLeadForm((f) => ({ ...f, valor_estimado: Number(e.target.value) }))}
                />
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Prioridade</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.prioridade}
                  onChange={(e) => setLeadForm((f) => ({ ...f, prioridade: e.target.value }))}
                >
                  <option value="ALTA">Alta</option>
                  <option value="MEDIA">Média</option>
                  <option value="BAIXA">Baixa</option>
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1 sm:col-span-2">
                <span>Próximo follow-up</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.proximo_followup_em || ''}
                  onChange={(e) => setLeadForm((f) => ({ ...f, proximo_followup_em: e.target.value }))}
                />
              </label>

              <label className="text-xs text-slate-300 space-y-1 sm:col-span-2">
                <span>Observações comerciais</span>
                <textarea
                  rows={2}
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={leadForm.observacoes || ''}
                  onChange={(e) => setLeadForm((f) => ({ ...f, observacoes: e.target.value }))}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setLeadModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingLead}>
                {savingLead && <Loader2 size={14} className="animate-spin" />}
                Salvar oportunidade
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Detalhe Lead */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogTitle>
            {detailData ? `${detailData.lead.codigo_oportunidade} · ${detailData.lead.titulo_oportunidade}` : 'Detalhes da oportunidade'}
          </DialogTitle>
          <DialogDescription>
            Movimentação de funil, registro de contatos, tarefas e geração direta de cotação.
          </DialogDescription>

          {detailLoading ? (
            <div className="py-10 flex justify-center gap-2 text-xs text-slate-400">
              <Loader2 size={15} className="animate-spin" />
              Carregando histórico...
            </div>
          ) : detailErr ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {detailErr}
            </div>
          ) : detailData ? (
            <div className="space-y-4 mt-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs space-y-1">
                  <div className="flex items-center gap-1.5 text-slate-100 font-medium">
                    <UserCheck size={14} className="text-sky-400" />
                    {detailData.lead.cliente_nome || detailData.lead.nome_contato}
                  </div>
                  <div className="text-slate-400">
                    {detailData.lead.telefone_whatsapp} · Destino: {detailData.lead.destino_interesse || 'A definir'} · Valor estimado:{' '}
                    <strong className="text-emerald-300 tabular-nums">{moneyExact(detailData.lead.valor_estimado)}</strong>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {canWrite && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setLeadForm({
                          id: detailData.lead.id,
                          id_cliente: detailData.lead.id_cliente,
                          titulo_oportunidade: detailData.lead.titulo_oportunidade,
                          tipo_interesse: detailData.lead.tipo_interesse,
                          id_produto: detailData.lead.id_produto,
                          id_excursao: detailData.lead.id_excursao,
                          destino_interesse: detailData.lead.destino_interesse,
                          data_prevista_viagem: detailData.lead.data_prevista_viagem,
                          qtd_adultos: detailData.lead.qtd_adultos,
                          qtd_criancas: detailData.lead.qtd_criancas,
                          valor_estimado: detailData.lead.valor_estimado,
                          origem_lead: detailData.lead.origem_lead,
                          etapa_funil: detailData.lead.etapa_funil,
                          prioridade: detailData.lead.prioridade,
                          proximo_followup_em: detailData.lead.proximo_followup_em,
                          observacoes: detailData.lead.observacoes,
                        });
                        setDetailOpen(false);
                        setLeadModalOpen(true);
                      }}
                    >
                      <Pencil size={13} />
                      Editar
                    </Button>
                  )}
                  {canCreateQuote && onCreateQuoteFromLead && (
                    <Button
                      size="sm"
                      onClick={() => {
                        onCreateQuoteFromLead({
                          id_cliente: detailData.lead.id_cliente,
                          id_lead: detailData.lead.id,
                          titulo: detailData.lead.titulo_oportunidade,
                          destino: detailData.lead.destino_interesse || 'Destino a definir',
                          data_ida: detailData.lead.data_prevista_viagem,
                          qtd_passageiros: Math.max(1, detailData.lead.qtd_adultos + detailData.lead.qtd_criancas),
                        });
                        setDetailOpen(false);
                      }}
                    >
                      <FileText size={13} />
                      Gerar cotação
                    </Button>
                  )}
                </div>
              </div>

              {/* Movimentação de Etapa */}
              {canWrite && (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-slate-300">Etapa do funil</div>
                  <div className="flex flex-wrap gap-1.5">
                    {STAGES.map((st) => {
                      const active = detailData.lead.etapa_funil === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            if (st.id === 'FECHADO_PERDIDO') {
                              setShowLossReasonBox(true);
                            } else {
                              void handleMoveStage(detailData.lead.id, st.id);
                            }
                          }}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium border transition ${
                            active
                              ? `${st.tone} ring-1 ring-white/40`
                              : 'border-white/10 bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]'
                          }`}
                        >
                          {st.label}
                        </button>
                      );
                    })}
                  </div>

                  {showLossReasonBox && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        className="flex-1 rounded-lg border border-rose-500/30 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-100"
                        placeholder="Informe o motivo da perda..."
                        value={lossReasonPrompt}
                        onChange={(e) => setLossReasonPrompt(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          void handleMoveStage(
                            detailData.lead.id,
                            'FECHADO_PERDIDO',
                            lossReasonPrompt.trim() || 'Sem retorno do cliente'
                          )
                        }
                      >
                        Confirmar perda
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Interações */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-200">
                    <span>Histórico de atendimento ({detailData.interacoes.length})</span>
                  </div>
                  {canWrite && (
                    <form onSubmit={handleAddInteraction} className="space-y-2 rounded-lg border border-white/10 bg-white/[0.02] p-2.5">
                      <div className="flex gap-2">
                        <select
                          className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                          value={interactionType}
                          onChange={(e) => setInteractionType(e.target.value)}
                        >
                          <option value="WHATSAPP">WhatsApp</option>
                          <option value="LIGACAO">Ligação</option>
                          <option value="EMAIL">E-mail</option>
                          <option value="PRESENCIAL">Presencial</option>
                          <option value="OBSERVACAO">Observação</option>
                        </select>
                        <input
                          className="flex-1 rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1 text-xs text-slate-100"
                          placeholder="Resumo do contato..."
                          value={interactionText}
                          onChange={(e) => setInteractionText(e.target.value)}
                        />
                        <Button type="submit" size="sm">
                          <Send size={12} />
                        </Button>
                      </div>
                    </form>
                  )}

                  <div className="max-h-52 overflow-y-auto space-y-1.5">
                    {detailData.interacoes.length > 0 ? (
                      detailData.interacoes.map((it) => (
                        <div key={it.id} className="rounded-lg border border-white/10 bg-slate-950/50 p-2 text-xs">
                          <div className="flex justify-between text-[10px] text-slate-400">
                            <span>{it.tipo_interacao}</span>
                            <span>{it.data_hora.slice(0, 16).replace('T', ' ')}</span>
                          </div>
                          <div className="text-slate-200 mt-1">{it.resumo}</div>
                        </div>
                      ))
                    ) : (
                      <div className="text-xs text-slate-500 py-4 text-center">
                        Nenhuma interação registrada.
                      </div>
                    )}
                  </div>
                </div>

                {/* Tarefas do Lead */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-200">
                      Follow-ups ({detailData.tarefas.length})
                    </span>
                    {canWrite && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTaskLeadId(detailData.lead.id);
                          setTaskTitle('');
                          setTaskDue('');
                          setTaskModalOpen(true);
                        }}
                      >
                        <MessageSquarePlus size={12} />
                        Agendar
                      </Button>
                    )}
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-1.5">
                    {detailData.tarefas.length > 0 ? (
                      detailData.tarefas.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void handleToggleTask(t)}
                          disabled={!canWrite}
                          className="w-full text-left rounded-lg border border-white/10 bg-slate-950/50 p-2 text-xs flex items-center gap-2"
                        >
                          {t.concluida ? (
                            <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                          ) : (
                            <Circle size={14} className="text-slate-400 shrink-0" />
                          )}
                          <span className={t.concluida ? 'line-through text-slate-500 flex-1' : 'text-slate-200 flex-1'}>
                            {t.titulo}
                          </span>
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            {t.data_vencimento || '—'}
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="text-xs text-slate-500 py-4 text-center">
                        Nenhuma tarefa vinculada.
                      </div>
                    )}
                  </div>

                  {detailData.cotacoes.length > 0 && (
                    <div className="pt-2 border-t border-white/10">
                      <div className="text-xs font-medium text-slate-200 mb-1">
                        Cotações vinculadas ({detailData.cotacoes.length})
                      </div>
                      {detailData.cotacoes.map((c) => (
                        <div key={c.id} className="text-xs text-slate-300 flex justify-between py-1">
                          <span>{c.codigo_cotacao} · {c.titulo}</span>
                          <span className="text-sky-300">{c.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Modal Nova Tarefa */}
      <Dialog open={taskModalOpen} onOpenChange={setTaskModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle>Novo follow-up / tarefa</DialogTitle>
          <DialogDescription>Registre um retorno comercial para acompanhamento.</DialogDescription>
          <form onSubmit={handleSaveTask} className="space-y-3 mt-2">
            <label className="text-xs text-slate-300 space-y-1 block">
              <span>Descrição do follow-up *</span>
              <input
                required
                className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                placeholder="Ex.: Enviar opção atualizada de voo"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
              />
            </label>
            <div className="grid gap-3 grid-cols-2">
              <label className="text-xs text-slate-300 space-y-1 block">
                <span>Data prevista</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={taskDue}
                  onChange={(e) => setTaskDue(e.target.value)}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1 block">
                <span>Prioridade</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900/90 px-3 py-2 text-xs text-slate-100"
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value)}
                >
                  <option value="ALTA">Alta</option>
                  <option value="MEDIA">Média</option>
                  <option value="BAIXA">Baixa</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setTaskModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingTask}>
                {savingTask && <Loader2 size={14} className="animate-spin" />}
                Salvar tarefa
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </main>
  );
}
