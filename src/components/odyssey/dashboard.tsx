import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BriefcaseBusiness,
  Bus,
  ChartNoAxesCombined,
  Clock3,
  FileSpreadsheet,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Tickets,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  dateLabel,
  moneyExact,
  occupancy,
  upcomingEvents,
  type Excursion,
  type SectionPath,
} from '../../lib/odyssey/data';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AlertaOperacional,
  AuthUsuario,
  DashboardResumoResponse,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { EventDetails, StatusBadge } from './event-details';
import { ExcursionCalendar } from './excursion-calendar';

interface DashboardProps {
  user?: AuthUsuario | null;
  events?: Excursion[];
  onNavigateSection: (path: SectionPath) => void;
  onCreateExcursion?: (dateIso?: string) => void;
  onViewExcursionDetails?: (excursionId: string) => void;
  onReserveExcursion?: (excursionId: string) => void;
  onAlertsLoaded?: (alerts: AlertaOperacional[]) => void;
}

export function Dashboard({
  user = null,
  events = [],
  onNavigateSection,
  onCreateExcursion,
  onViewExcursionDetails,
  onReserveExcursion,
  onAlertsLoaded,
}: DashboardProps) {
  const [event, setEvent] = useState<Excursion | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const [resumo, setResumo] = useState<DashboardResumoResponse | null>(null);
  const [loading, setLoading] = useState(Boolean(user));
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchResumo = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await odysseyClient.obterResumoDashboard();
      setResumo(data);
      onAlertsLoaded?.(data.alertas_operacionais ?? []);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os indicadores do painel.'
      );
    } finally {
      setLoading(false);
    }
  }, [user, onAlertsLoaded]);

  useEffect(() => {
    setNow(new Date());
    void fetchResumo();
  }, [fetchResumo]);

  const hour = Number(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(now)
  );
  const greeting =
    hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const displayName = user?.nome_completo
    ? user.nome_completo.trim().split(/\s+/)[0]
    : 'Odyssey Tur';

  const upcoming = upcomingEvents(events, now);
  const kpis = resumo?.kpis;
  const podeFin = hasPermission(user, 'financeiro:ler');

  const metrics = [
    {
      label: 'Excursões ativas',
      value: kpis ? String(kpis.excursoes_ativas) : String(upcoming.length),
      icon: Bus,
      caption: `${kpis?.passageiros_ativos ?? 0} passageiros ativos · ${kpis?.ocupacao_media ?? 0}% ocupação`,
      isMoney: false,
      route: '/excursoes' as SectionPath,
    },
    {
      label: 'Reservas e vendas',
      value: kpis
        ? String(kpis.reservas_ativas + kpis.vendas_intermediadas)
        : '—',
      icon: Tickets,
      caption: kpis
        ? `${kpis.reservas_ativas} reservas · ${kpis.vendas_intermediadas} intermediadas`
        : 'Carregando operação...',
      isMoney: false,
      route: '/vendas' as SectionPath,
    },
    {
      label: 'Pipeline CRM & cotações',
      value: kpis ? String(kpis.leads_ativos) : '—',
      icon: BriefcaseBusiness,
      caption: kpis
        ? `${kpis.cotacoes_abertas} cotação(ões) aguardando fechamento`
        : 'Carregando funil comercial...',
      isMoney: false,
      route: '/crm' as SectionPath,
    },
    {
      label: 'Valores recebidos',
      value:
        podeFin && kpis && kpis.valores_recebidos !== null
          ? moneyExact(kpis.valores_recebidos)
          : podeFin
            ? '—'
            : 'Restrito',
      icon: Wallet,
      caption: 'Total efetivado (excursões + intermediadas)',
      isMoney: Boolean(podeFin && kpis && kpis.valores_recebidos !== null),
      route: '/financeiro' as SectionPath,
    },
    {
      label: 'Contas a receber',
      value:
        podeFin && kpis && kpis.valores_a_receber !== null
          ? moneyExact(kpis.valores_a_receber)
          : podeFin
            ? '—'
            : 'Restrito',
      icon: Clock3,
      caption: 'Saldos pendentes de clientes',
      isMoney: Boolean(podeFin && kpis && kpis.valores_a_receber !== null),
      route: '/financeiro' as SectionPath,
    },
    {
      label: 'Resultado projetado',
      value:
        podeFin && kpis && kpis.resultado_projetado !== null
          ? moneyExact(kpis.resultado_projetado)
          : podeFin
            ? '—'
            : 'Restrito',
      icon: ChartNoAxesCombined,
      caption:
        podeFin && kpis && kpis.valores_a_pagar !== null
          ? `A pagar: ${moneyExact(kpis.valores_a_pagar)}`
          : 'Excursões + comissões líquidas',
      isMoney: Boolean(podeFin && kpis && kpis.resultado_projetado !== null),
      route: '/financeiro' as SectionPath,
    },
  ];

  const comp = resumo?.comparativo_financeiro;
  const alertas = resumo?.alertas_operacionais ?? [];
  const atividades = resumo?.atividades_recentes ?? [];

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">
            {hour >= 18 ? <Moon size={14} /> : <Sun size={14} />}
            <span>{dateLabel(now, "EEEE, dd 'de' MMMM 'de' yyyy")}</span>
          </div>
          <h1>
            <span>{greeting},</span> {displayName}
            <span>.</span>
          </h1>
          <p>
            Visão executiva integrada de excursões, comercial, CRM e financeiro
            da Odyssey Tur.
          </p>
        </div>

        <div className="welcome-actions dashboard-desktop-actions flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchResumo()}
            disabled={loading}
            className="whitespace-nowrap shrink-0"
          >
            {loading ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            Atualizar
          </Button>
          {hasPermission(user ?? null, 'cotacoes:escrever') && (
            <Button
              variant="outline"
              onClick={() => onNavigateSection('/cotacoes')}
              className="whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet size={15} />
              Nova cotação
            </Button>
          )}
          {hasPermission(user ?? null, 'excursoes:escrever') && (
            <Button
              onClick={() =>
                onCreateExcursion
                  ? onCreateExcursion()
                  : onNavigateSection('/excursoes')
              }
              className="whitespace-nowrap shrink-0"
            >
              <Plus size={15} />
              Nova excursão
            </Button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertTriangle size={16} />
            {loadError}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void fetchResumo()}
          >
            Tentar novamente
          </Button>
        </div>
      )}

      <section
        className="mobile-quick-actions"
        aria-label="Ações rápidas prioritárias"
      >
        <Button
          onClick={() =>
            onCreateExcursion
              ? onCreateExcursion()
              : onNavigateSection('/excursoes')
          }
        >
          <Plus size={18} />
          <span>Nova excursão</span>
        </Button>
        <Button variant="outline" onClick={() => onNavigateSection('/vendas')}>
          <Tickets size={18} />
          <span>Vendas e reservas</span>
        </Button>
        <Button variant="outline" onClick={() => onNavigateSection('/clientes')}>
          <UserPlus size={18} />
          <span>Clientes</span>
        </Button>
        <Button variant="outline" onClick={() => onNavigateSection('/crm')}>
          <BriefcaseBusiness size={18} />
          <span>CRM</span>
        </Button>
      </section>

      <section
        className="metrics"
        aria-label="Indicadores operacionais da agência"
      >
        {metrics.map((metric) => (
          <button
            type="button"
            className="metric text-left transition hover:border-sky-400/40"
            key={metric.label}
            onClick={() => onNavigateSection(metric.route)}
          >
            <div className="metric-label">
              {metric.label}
              <metric.icon strokeWidth={1.7} />
            </div>
            <div
              className={`metric-value tabular-nums${metric.isMoney ? ' money-value' : ''}`}
            >
              {loading && !resumo ? '...' : metric.value}
            </div>
            <div className="metric-caption">{metric.caption}</div>
          </button>
        ))}
      </section>

      <ExcursionCalendar
        events={events}
        onNavigateSection={onNavigateSection}
        onViewDetails={
          onViewExcursionDetails
            ? (ev) => {
                if (ev.excursaoId) onViewExcursionDetails(ev.excursaoId);
              }
            : undefined
        }
        onReserveEvent={
          onReserveExcursion
            ? (ev) => {
                if (ev.excursaoId) onReserveExcursion(ev.excursaoId);
              }
            : undefined
        }
        onCreateExcursion={
          hasPermission(user ?? null, 'excursoes:escrever')
            ? (dateIso) =>
                onCreateExcursion
                  ? onCreateExcursion(dateIso)
                  : onNavigateSection('/excursoes')
            : undefined
        }
      />

      <div className="lower-grid">
        <section className="content-band">
          <div className="section-heading">
            <div>
              <h2>
                <Users />
                Ocupação das excursões
              </h2>
              <p>Acompanhamento de vagas e embarques nas próximas saídas</p>
            </div>
            <button
              type="button"
              className="section-link"
              onClick={() => onNavigateSection('/excursoes')}
            >
              Ver todas
              <ArrowUpRight />
            </button>
          </div>

          {upcoming.length > 0 ? (
            <>
              <table className="occupancy-table">
                <thead>
                  <tr>
                    <th>Excursão</th>
                    <th>Passageiros</th>
                    <th>Ocupação</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {upcoming.slice(0, 5).map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Button
                          variant="ghost"
                          className="h-auto p-0 text-xs font-semibold text-slate-100 hover:bg-transparent hover:text-sky-400"
                          onClick={() => setEvent(item)}
                        >
                          {item.name}
                        </Button>
                        <small>
                          {dateLabel(new Date(`${item.date}T12:00:00`), 'dd MMM')}{' '}
                          · {item.destination}
                        </small>
                      </td>
                      <td className="tabular-nums">
                        {item.passengers} / {item.capacity}
                      </td>
                      <td>
                        <div className="occupancy-cell">
                          <progress
                            className={`progress-${item.status}`}
                            max={100}
                            value={occupancy(item)}
                          />
                          <strong className="tabular-nums">
                            {occupancy(item)}%
                          </strong>
                        </div>
                      </td>
                      <td>
                        <StatusBadge event={item} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="occupancy-mobile-list">
                {upcoming.slice(0, 5).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="occupancy-mobile-card"
                    onClick={() => setEvent(item)}
                  >
                    <div className="occupancy-mobile-top">
                      <div>
                        <strong>{item.name}</strong>
                        <span>
                          {dateLabel(new Date(`${item.date}T12:00:00`), 'dd MMM')}{' '}
                          · {item.destination}
                        </span>
                      </div>
                      <StatusBadge event={item} />
                    </div>
                    <div className="occupancy-mobile-bottom">
                      <span className="tabular-nums">
                        {item.passengers} / {item.capacity} passageiros
                      </span>
                      <div className="occupancy-cell">
                        <progress
                          className={`progress-${item.status}`}
                          max={100}
                          value={occupancy(item)}
                        />
                        <strong className="tabular-nums">
                          {occupancy(item)}%
                        </strong>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="empty-state">
              <Bus />
              <h3>Nenhuma excursão futura ativa.</h3>
              <p>Crie uma nova excursão para acompanhar as vagas em tempo real.</p>
            </div>
          )}
        </section>

        <section className="content-band">
          <div className="section-heading">
            <div>
              <h2>
                <Wallet />
                Excursões próprias vs Intermediadas
              </h2>
              <p>Comparativo financeiro por linha de receita da agência</p>
            </div>
            <button
              type="button"
              className="section-link"
              onClick={() => onNavigateSection('/financeiro')}
            >
              Financeiro
              <ArrowUpRight />
            </button>
          </div>

          {podeFin && comp ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-2">
                <div className="text-xs font-medium text-sky-300">
                  Excursões próprias
                </div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Receita contratada</span>
                  <strong className="tabular-nums text-slate-100">
                    {moneyExact(comp.excursoes_receita)}
                  </strong>
                </div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Recebido líquido</span>
                  <strong className="tabular-nums text-emerald-300">
                    {moneyExact(comp.excursoes_recebido)}
                  </strong>
                </div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Despesas incorridas</span>
                  <strong className="tabular-nums text-rose-300">
                    {moneyExact(comp.excursoes_despesas)}
                  </strong>
                </div>
                <div className="pt-2 border-t border-white/10 flex justify-between text-xs">
                  <span className="text-slate-400">Resultado projetado</span>
                  <strong className="tabular-nums text-slate-100">
                    {moneyExact(comp.excursoes_resultado)}
                  </strong>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4 space-y-2">
                <div className="text-xs font-medium text-amber-300">
                  Vendas intermediadas
                </div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Volume líquido vendido</span>
                  <strong className="tabular-nums text-slate-100">
                    {moneyExact(comp.intermediadas_bruto)}
                  </strong>
                </div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Custo operadoras</span>
                  <strong className="tabular-nums text-rose-300">
                    {moneyExact(comp.intermediadas_custo)}
                  </strong>
                </div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Recebido de clientes</span>
                  <strong className="tabular-nums text-sky-300">
                    {moneyExact(comp.intermediadas_recebido)}
                  </strong>
                </div>
                <div className="pt-2 border-t border-white/10 flex justify-between text-xs">
                  <span className="text-slate-400">Comissão da agência</span>
                  <strong className="tabular-nums text-emerald-300">
                    {moneyExact(comp.intermediadas_comissao)}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <Wallet />
              <h3>
                {podeFin
                  ? 'Nenhum dado financeiro consolidado.'
                  : 'Indicadores financeiros restritos ao seu perfil.'}
              </h3>
              <p>
                {podeFin
                  ? 'As receitas de excursões e comissões intermediadas serão consolidadas aqui.'
                  : 'Solicite permissão financeiro:ler para visualizar margens e fluxos de caixa.'}
              </p>
            </div>
          )}
        </section>

        <section className="content-band">
          <div className="section-heading">
            <h2>
              <Clock3 />
              Atividades recentes
            </h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {atividades.length} registro(s)
            </span>
          </div>

          {atividades.length > 0 ? (
            <div className="divide-y divide-white/10">
              {atividades.slice(0, 6).map((act) => (
                <div
                  key={act.id}
                  className="py-2.5 flex items-start justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-medium text-slate-100">
                      {act.motivo || `${act.acao} em ${act.aba_entidade}`}
                    </p>
                    <p className="text-slate-400 mt-0.5">
                      {act.aba_entidade} · {act.acao}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400 whitespace-nowrap tabular-nums">
                    {act.data_hora
                      ? new Date(act.data_hora).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <Clock3 />
              <h3>Nenhuma atividade auditada ainda.</h3>
              <p>As alterações operacionais aparecerão aqui em ordem cronológica.</p>
            </div>
          )}
        </section>

        <section className="content-band">
          <div className="section-heading">
            <h2>
              <Bell />
              Alertas operacionais
            </h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {alertas.length} ativo(s)
            </span>
          </div>

          {alertas.length > 0 ? (
            <div className="space-y-2">
              {alertas.map((alerta) => (
                <button
                  key={alerta.id}
                  type="button"
                  onClick={() => {
                    const rota = alerta.destino_rota as SectionPath;
                    onNavigateSection(rota);
                  }}
                  className="w-full text-left rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 flex items-center justify-between gap-3 hover:border-amber-400/40 transition"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-100">
                      {alerta.titulo}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {alerta.tipo} · Prioridade {alerta.severidade}
                    </p>
                  </div>
                  <ArrowUpRight size={15} className="text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <Bell />
              <h3>Nenhum alerta pendente.</h3>
              <p>
                Pré-reservas vencendo, parcelas atrasadas e follow-ups do CRM
                aparecerão aqui.
              </p>
            </div>
          )}
        </section>
      </div>

      <section className="quick-actions" aria-label="Ações rápidas">
        <span>Ações rápidas</span>
        <Button
          variant="outline"
          onClick={() =>
            onCreateExcursion
              ? onCreateExcursion()
              : onNavigateSection('/excursoes')
          }
        >
          <Bus />
          Nova excursão
        </Button>
        <Button variant="outline" onClick={() => onNavigateSection('/crm')}>
          <BriefcaseBusiness />
          Novo lead CRM
        </Button>
        <Button variant="outline" onClick={() => onNavigateSection('/cotacoes')}>
          <FileSpreadsheet />
          Nova cotação
        </Button>
        <Button variant="outline" onClick={() => onNavigateSection('/vendas')}>
          <Tickets />
          Vendas e reservas
        </Button>
        <Button variant="outline" onClick={() => onNavigateSection('/clientes')}>
          <UserPlus />
          Cadastrar pessoa
        </Button>
      </section>

      <footer className="page-footer">
        <span>© 2026 Odyssey Tur · Gestão integrada de agência e excursões.</span>
        <span>Painel operacional</span>
      </footer>

      <EventDetails
        event={event}
        onClose={() => setEvent(null)}
        onViewDetails={
          onViewExcursionDetails
            ? (ev) => {
                if (ev.excursaoId) onViewExcursionDetails(ev.excursaoId);
              }
            : undefined
        }
        onReserve={
          onReserveExcursion
            ? (ev) => {
                if (ev.excursaoId) onReserveExcursion(ev.excursaoId);
              }
            : undefined
        }
      />
    </main>
  );
}
