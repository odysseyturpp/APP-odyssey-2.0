import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bus,
  ChartNoAxesCombined,
  Download,
  Handshake,
  Loader2,
  RefreshCw,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { formatDateBr } from '../../lib/odyssey/excursions';
import {
  hasAnyPermission,
  hasPermission,
  odysseyClient,
} from '../../services/odysseyClient';
import type { AuthUsuario, RelatorioConsolidadoResponse } from '../../types/odyssey';
import { Button } from '../ui/button';

interface ReportsModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
  initialReport?: RelatorioConsolidadoResponse | null;
}

function downloadCsvBom(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => {
    const s = String(v ?? '');
    if (/[",;\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = ['\uFEFF' + headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ReportsModule({
  user,
  onBackToDashboard,
  initialReport,
}: ReportsModuleProps) {
  const canView = hasAnyPermission(user, [
    'excursoes:ler',
    'reservas:ler',
    'vendas:ler',
    'crm:ler',
    'cotacoes:ler',
    'financeiro:ler',
    'simulacoes:ler',
    'auditoria:ler',
  ]);
  const canViewVendas = hasAnyPermission(user, ['vendas:ler', 'financeiro:ler']);
  const canViewCrm = hasAnyPermission(user, ['crm:ler', 'cotacoes:ler', 'financeiro:ler']);

  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [loading, setLoading] = useState(initialReport === undefined);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<RelatorioConsolidadoResponse | null>(
    initialReport ?? null
  );
  const [tab, setTab] = useState<'excursoes' | 'vendas' | 'crm_rankings'>('excursoes');

  const loadReport = useCallback(
    async (inicio?: string, fim?: string) => {
      if (!canView) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await odysseyClient.gerarRelatorioConsolidado({
          ...(inicio ? { data_inicio: inicio } : {}),
          ...(fim ? { data_fim: fim } : {}),
        });
        setReport(res);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Erro ao gerar relatório consolidado.');
      } finally {
        setLoading(false);
      }
    },
    [canView]
  );

  useEffect(() => {
    if (initialReport !== undefined) return;
    void loadReport();
  }, [loadReport, initialReport]);

  const handleFilterSubmit = (e: FormEvent) => {
    e.preventDefault();
    void loadReport(dataInicio, dataFim);
  };

  if (!canView) {
    return (
      <main className="page-content">
        <div className="welcome-row">
          <div>
            <div className="eyebrow">RELATÓRIOS GERENCIAIS</div>
            <h1>Relatórios</h1>
          </div>
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft />
            Voltar ao painel
          </Button>
        </div>
        <section className="content-band">
          <div className="empty-state">
            <h3>Acesso restrito a relatórios</h3>
            <p>Seu perfil atual não possui permissão de leitura gerencial.</p>
          </div>
        </section>
      </main>
    );
  }

  const canViewFin =
    hasPermission(user, 'financeiro:ler') && report?.pode_ver_financeiro !== false;

  const avgOccupancy =
    report && report.excursoes.length > 0
      ? report.excursoes.reduce((sum, e) => sum + Number(e.ocupacao_pct || 0), 0) /
        report.excursoes.length
      : 0;

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <ChartNoAxesCombined size={14} />
            {canViewFin
              ? 'INTELIGÊNCIA OPERACIONAL E FINANCEIRA'
              : 'RELATÓRIO OPERACIONAL'}
          </div>
          <h1>Relatórios Gerenciais</h1>
          <p>
            {canViewFin
              ? 'Rentabilidade por excursão, desempenho de vendas intermediadas, conversão do funil CRM e rankings financeiros.'
              : 'Ocupação das excursões, acompanhamento operacional de vendas e conversão do funil comercial.'}
          </p>
        </div>
        <div className="welcome-actions flex-wrap">
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft />
            Voltar ao painel
          </Button>
          <Button
            variant="outline"
            onClick={() => void loadReport(dataInicio, dataFim)}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} />
            Atualizar
          </Button>
        </div>
      </div>

      {/* Filtro de período */}
      <section className="content-band mb-5">
        <form onSubmit={handleFilterSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
              Data inicial
            </label>
            <input
              type="date"
              value={dataInicio}
              onChange={(e) => setDataInicio(e.target.value)}
              className="w-full min-h-10 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
              Data final
            </label>
            <input
              type="date"
              value={dataFim}
              onChange={(e) => setDataFim(e.target.value)}
              className="w-full min-h-10 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={loading}>
              Aplicar período
            </Button>
            {(dataInicio || dataFim) && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDataInicio('');
                  setDataFim('');
                  void loadReport('', '');
                }}
              >
                Limpar
              </Button>
            )}
          </div>
        </form>
      </section>

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200"
        >
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {report && (
        <section className="metrics" aria-label="Resumo gerencial">
          <div className="metric">
            <div className="metric-label">
              Excursões no período
              <Bus strokeWidth={1.7} />
            </div>
            <div className="metric-value tabular-nums">{report.excursoes.length}</div>
            <div className="metric-caption">Ocupação média {avgOccupancy.toFixed(1)}%</div>
          </div>
          {canViewVendas && (
            <div className="metric">
              <div className="metric-label">
                Vendas intermediadas
                <ShoppingBag strokeWidth={1.7} />
              </div>
              <div className="metric-value tabular-nums">
                {report.vendas_intermediadas.length}
              </div>
              <div className="metric-caption">Pacotes de terceiros e aéreos</div>
            </div>
          )}
          {canViewCrm && (
            <>
              <div className="metric">
                <div className="metric-label">
                  Leads no CRM
                  <Handshake strokeWidth={1.7} />
                </div>
                <div className="metric-value tabular-nums">{report.funil_crm.total_leads}</div>
                <div className="metric-caption">
                  Taxa conversão: {Number(report.funil_crm.taxa_conversao_pct || 0).toFixed(1)}%
                </div>
              </div>
              <div className="metric">
                <div className="metric-label">
                  Cotações convertidas
                  <ChartNoAxesCombined strokeWidth={1.7} />
                </div>
                <div className="metric-value tabular-nums">
                  {report.funil_crm.cotacoes_convertidas} / {report.funil_crm.total_cotacoes}
                </div>
                <div className="metric-caption">Aprovação comercial</div>
              </div>
            </>
          )}
        </section>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        <Button
          type="button"
          size="sm"
          variant={tab === 'excursoes' ? 'default' : 'outline'}
          onClick={() => setTab('excursoes')}
        >
          <Bus size={14} />
          {canViewFin
            ? 'Ocupação & Rentabilidade de Excursões'
            : 'Ocupação de Excursões'}
        </Button>
        {canViewVendas && (
          <Button
            type="button"
            size="sm"
            variant={tab === 'vendas' ? 'default' : 'outline'}
            onClick={() => setTab('vendas')}
          >
            <ShoppingBag size={14} />
            Vendas Intermediadas
          </Button>
        )}
        {(canViewCrm || canViewFin) && (
          <Button
            type="button"
            size="sm"
            variant={tab === 'crm_rankings' ? 'default' : 'outline'}
            onClick={() => setTab('crm_rankings')}
          >
            <Users size={14} />
            {canViewFin ? 'Funil CRM & Rankings' : 'Funil Comercial (CRM)'}
          </Button>
        )}
      </div>

      {loading ? (
        <section className="content-band">
          <div className="empty-state">
            <Loader2 size={28} className="animate-spin" />
            <h3>Consolidando relatório...</h3>
            <p>Processando indicadores em tempo real no Cloud Firestore.</p>
          </div>
        </section>
      ) : !report ? null : (
        <>
          {tab === 'excursoes' && (
            <section className="content-band space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  Desempenho por excursão ({report.excursoes.length})
                </h2>
                {report.excursoes.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadCsvBom(
                        'relatorio-excursoes-odyssey.csv',
                        canViewFin
                          ? ['Codigo', 'Titulo', 'Destino', 'Data Saida', 'Passageiros', 'Capacidade', 'Ocupacao %', 'Receita Contratada', 'Despesas Incorridas', 'Resultado Projetado', 'Status']
                          : ['Codigo', 'Titulo', 'Destino', 'Data Saida', 'Passageiros', 'Capacidade', 'Ocupacao %', 'Status'],
                        report.excursoes.map((e) =>
                          canViewFin
                            ? [
                                e.codigo,
                                e.titulo,
                                e.destino,
                                e.data_saida,
                                e.passageiros,
                                e.capacidade,
                                Number(e.ocupacao_pct || 0).toFixed(1),
                                Number(e.receita_contratada ?? 0).toFixed(2),
                                Number(e.despesas_incorridas ?? 0).toFixed(2),
                                Number(e.resultado_projetado ?? 0).toFixed(2),
                                e.status,
                              ]
                            : [
                                e.codigo,
                                e.titulo,
                                e.destino,
                                e.data_saida,
                                e.passageiros,
                                e.capacidade,
                                Number(e.ocupacao_pct || 0).toFixed(1),
                                e.status,
                              ]
                        )
                      )
                    }
                  >
                    <Download size={14} />
                    Exportar CSV
                  </Button>
                )}
              </div>

              {report.excursoes.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma excursão no período filtrado.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="occupancy-table">
                    <thead>
                      <tr>
                        <th>Excursão / Destino</th>
                        <th>Saída</th>
                        <th>Ocupação</th>
                        {canViewFin && (
                          <>
                            <th>Receita</th>
                            <th>Despesas</th>
                            <th>Resultado</th>
                          </>
                        )}
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.excursoes.map((e) => (
                        <tr key={e.id}>
                          <td>
                            <strong>{e.titulo}</strong>
                            <small>
                              {e.codigo} · {e.destino}
                            </small>
                          </td>
                          <td className="tabular-nums">{formatDateBr(e.data_saida)}</td>
                          <td className="tabular-nums">
                            {e.passageiros}/{e.capacidade} ({Number(e.ocupacao_pct || 0).toFixed(0)}%)
                          </td>
                          {canViewFin && (
                            <>
                              <td className="tabular-nums">
                                {moneyExact(Number(e.receita_contratada ?? 0))}
                              </td>
                              <td className="tabular-nums">
                                {moneyExact(Number(e.despesas_incorridas ?? 0))}
                              </td>
                              <td className="tabular-nums font-semibold">
                                {moneyExact(Number(e.resultado_projetado ?? 0))}
                              </td>
                            </>
                          )}
                          <td>{e.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === 'vendas' && canViewVendas && (
            <section className="content-band space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  Vendas intermediadas ({report.vendas_intermediadas.length})
                </h2>
                {report.vendas_intermediadas.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadCsvBom(
                        'relatorio-vendas-intermediadas.csv',
                        canViewFin
                          ? ['Codigo', 'Pacote', 'Destino', 'Cliente', 'Fornecedor', 'Valor Liquido', 'Custo Fornecedor', 'Comissao Agencia', 'Margem %', 'Status']
                          : ['Codigo', 'Pacote', 'Destino', 'Cliente', 'Fornecedor', 'Valor Liquido', 'Status'],
                        report.vendas_intermediadas.map((v) =>
                          canViewFin
                            ? [
                                v.codigo_venda,
                                v.titulo_pacote,
                                v.destino,
                                v.comprador_nome || '',
                                v.fornecedor_nome || '',
                                Number(v.valor_venda_liquido || 0).toFixed(2),
                                Number(v.custo_fornecedor ?? 0).toFixed(2),
                                Number(v.comissao_agencia_valor ?? 0).toFixed(2),
                                (Number(v.margem_percentual || 0) * 100).toFixed(1),
                                v.status,
                              ]
                            : [
                                v.codigo_venda,
                                v.titulo_pacote,
                                v.destino,
                                v.comprador_nome || '',
                                v.fornecedor_nome || '',
                                Number(v.valor_venda_liquido || 0).toFixed(2),
                                v.status,
                              ]
                        )
                      )
                    }
                  >
                    <Download size={14} />
                    Exportar CSV
                  </Button>
                )}
              </div>

              {report.vendas_intermediadas.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma venda intermediada no período.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="occupancy-table">
                    <thead>
                      <tr>
                        <th>Venda / Pacote</th>
                        <th>Comprador / Operadora</th>
                        <th>Líquido</th>
                        {canViewFin && (
                          <>
                            <th>Custo</th>
                            <th>Comissão</th>
                          </>
                        )}
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.vendas_intermediadas.map((v) => (
                        <tr key={v.id}>
                          <td>
                            <strong>{v.titulo_pacote}</strong>
                            <small>
                              {v.codigo_venda} · {v.destino}
                            </small>
                          </td>
                          <td>
                            {v.comprador_nome || '—'}
                            <small>{v.fornecedor_nome || 'Operadora não vinculada'}</small>
                          </td>
                          <td className="tabular-nums">
                            {moneyExact(Number(v.valor_venda_liquido || 0))}
                          </td>
                          {canViewFin && (
                            <>
                              <td className="tabular-nums">
                                {moneyExact(Number(v.custo_fornecedor ?? 0))}
                              </td>
                              <td className="tabular-nums text-emerald-300">
                                {moneyExact(Number(v.comissao_agencia_valor ?? 0))} ({(Number(v.margem_percentual || 0) * 100).toFixed(1)}%)
                              </td>
                            </>
                          )}
                          <td>{v.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === 'crm_rankings' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {canViewCrm && (
                <section className="content-band space-y-3">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Funil Comercial (CRM)
                  </h2>
                  <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                    <div className="rounded-lg border border-white/10 bg-black/20 p-2.5">
                      <span className="text-slate-400 block">Ganhos</span>
                      <strong className="text-emerald-300 text-sm">
                        {report.funil_crm.ganhos}
                      </strong>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/20 p-2.5">
                      <span className="text-slate-400 block">Perdidos</span>
                      <strong className="text-red-300 text-sm">
                        {report.funil_crm.perdidos}
                      </strong>
                    </div>
                  </div>
                  <ul className="divide-y divide-white/10 text-xs">
                    {Object.entries(report.funil_crm.por_etapa).map(([etapa, qtd]) => (
                      <li key={etapa} className="py-2 flex items-center justify-between">
                        <span className="text-slate-300">{etapa}</span>
                        <strong className="tabular-nums text-slate-100">{qtd}</strong>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {canViewFin ? (
                <>
                  <section className="content-band space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-100">Ranking de Clientes</h2>
                      {report.ranking_clientes.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            downloadCsvBom(
                              'ranking-clientes.csv',
                              ['Cliente', 'Volume Comprado'],
                              report.ranking_clientes.map((c) => [c.nome, c.valor_total.toFixed(2)])
                            )
                          }
                        >
                          <Download size={13} />
                          CSV
                        </Button>
                      )}
                    </div>
                    {report.ranking_clientes.length === 0 ? (
                      <p className="text-xs text-slate-400">Sem histórico de compras no período.</p>
                    ) : (
                      <ul className="divide-y divide-white/10 text-xs">
                        {report.ranking_clientes.map((c, idx) => (
                          <li key={c.id_cliente} className="py-2 flex items-center justify-between gap-2">
                            <span className="text-slate-200 truncate">
                              {idx + 1}. {c.nome}
                            </span>
                            <strong className="tabular-nums text-emerald-300 shrink-0">
                              {moneyExact(c.valor_total)}
                            </strong>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="content-band space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-100">Ranking de Fornecedores</h2>
                      {report.ranking_fornecedores.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            downloadCsvBom(
                              'ranking-fornecedores.csv',
                              ['Fornecedor', 'Volume Comprado'],
                              report.ranking_fornecedores.map((f) => [f.nome, f.volume_compras.toFixed(2)])
                            )
                          }
                        >
                          <Download size={13} />
                          CSV
                        </Button>
                      )}
                    </div>
                    {report.ranking_fornecedores.length === 0 ? (
                      <p className="text-xs text-slate-400">Sem despesas ou repasses no período.</p>
                    ) : (
                      <ul className="divide-y divide-white/10 text-xs">
                        {report.ranking_fornecedores.map((f, idx) => (
                          <li key={f.id_fornecedor} className="py-2 flex items-center justify-between gap-2">
                            <span className="text-slate-200 truncate">
                              {idx + 1}. {f.nome}
                            </span>
                            <strong className="tabular-nums text-slate-100 shrink-0">
                              {moneyExact(f.volume_compras)}
                            </strong>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </>
              ) : (
                <section className="content-band space-y-2 lg:col-span-2">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Rankings financeiros restritos
                  </h2>
                  <p className="text-xs text-slate-400">
                    Os rankings de faturamento por cliente e volume financeiro de fornecedores ficam disponíveis apenas para perfis com acesso financeiro (<code>financeiro:ler</code>).
                  </p>
                </section>
              )}
            </div>
          )}
        </>
      )}

      <footer className="page-footer">
        <span>Odyssey Tur · Relatórios gerenciais</span>
        <span>Exportação compatível com Excel (CSV UTF-8 BOM)</span>
      </footer>
    </main>
  );
}
