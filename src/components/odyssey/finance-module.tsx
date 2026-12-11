import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Bus,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { formatDateBr } from '../../lib/odyssey/excursions';
import { parsePtBrNumber } from '../../lib/odyssey/money';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  ClienteRegistro,
  ConfiguracaoSistema,
  ExcursaoRegistro,
  FinanceiroVisaoGeralResponse,
  FornecedorRegistro,
  SalvarLancamentoFinanceiroPayload,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { CurrencyInput } from '../ui/currency-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';

interface FinanceModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
}

function makeIdempKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const DEFAULT_CATEGORIAS = [
  'Transporte',
  'Hospedagem',
  'Alimentação',
  'Ingressos',
  'Guia/Receptivo',
  'Marketing',
  'Comissão',
  'Taxas',
  'Administrativo',
];

const DEFAULT_FORMAS = [
  'PIX',
  'CARTAO_CREDITO',
  'CARTAO_DEBITO',
  'BOLETO',
  'DINHEIRO',
  'TRANSFERENCIA',
];

export function FinanceModule({ user, onBackToDashboard }: FinanceModuleProps) {
  const canRead = hasPermission(user, 'financeiro:ler');
  const canWriteFin = hasPermission(user, 'financeiro:escrever');
  const canWriteDesp = hasPermission(user, 'financeiro:despesas');

  const [tab, setTab] = useState<'consolidado' | 'excursoes' | 'intermediadas' | 'lancamentos'>('consolidado');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [overview, setOverview] = useState<FinanceiroVisaoGeralResponse | null>(null);
  const [suppliers, setSuppliers] = useState<FornecedorRegistro[]>([]);
  const [clients, setClients] = useState<ClienteRegistro[]>([]);
  const [excursions, setExcursions] = useState<ExcursaoRegistro[]>([]);
  const [configs, setConfigs] = useState<ConfiguracaoSistema[]>([]);

  // Filter for geral ledger
  const [filterTipo, setFilterTipo] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Modal: Novo Lançamento Geral
  const [lancModalOpen, setLancModalOpen] = useState(false);
  const [lancForm, setLancForm] = useState<SalvarLancamentoFinanceiroPayload>({
    tipo_movimento: 'DESPESA',
    origem_tipo: 'AVULSO_AGENCIA',
    categoria: 'Administrativo',
    descricao: '',
    forma_pagamento: 'PIX',
    data_vencimento: new Date().toISOString().slice(0, 10),
    valor_previsto: 0,
    status: 'PENDENTE',
    observacoes: '',
  });
  const [savingLanc, setSavingLanc] = useState(false);

  // Modal: Liquidar Lançamento Geral
  const [liquidarTargetId, setLiquidarTargetId] = useState<string | null>(null);
  const [liquidarValor, setLiquidarValor] = useState('');
  const [liquidarForma, setLiquidarForma] = useState('PIX');
  const [savingLiquidar, setSavingLiquidar] = useState(false);

  // Modal: Receber Parcela de Excursão
  const [parcelaTarget, setParcelaTarget] = useState<{
    id: string;
    id_reserva: string;
    titulo: string;
    saldo_parcela: number;
  } | null>(null);
  const [parcelaValor, setParcelaValor] = useState('');
  const [parcelaForma, setParcelaForma] = useState('PIX');
  const [savingParcela, setSavingParcela] = useState(false);

  // Modal: Pagar Despesa de Excursão
  const [despesaPayTarget, setDespesaPayTarget] = useState<{
    id: string;
    titulo: string;
    saldo_a_pagar: number;
  } | null>(null);
  const [despesaPayValor, setDespesaPayValor] = useState('');
  const [despesaPayForma, setDespesaPayForma] = useState('PIX');
  const [savingDespesaPay, setSavingDespesaPay] = useState(false);

  // Modal: Nova Despesa de Excursão
  const [novaDespOpen, setNovaDespOpen] = useState(false);
  const [novaDespExcId, setNovaDespExcId] = useState('');
  const [novaDespFornId, setNovaDespFornId] = useState('');
  const [novaDespCat, setNovaDespCat] = useState('Transporte');
  const [novaDespDesc, setNovaDespDesc] = useState('');
  const [novaDespVenc, setNovaDespVenc] = useState(new Date().toISOString().slice(0, 10));
  const [novaDespValor, setNovaDespValor] = useState('');
  const [savingNovaDesp, setSavingNovaDesp] = useState(false);

  const loadFinance = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [visao, fornRows, cliRows, excRows, cfgRows] = await Promise.all([
        odysseyClient.obterVisaoGeralFinanceiro(),
        hasPermission(user, 'cadastros:ler') ? odysseyClient.listarFornecedores() : Promise.resolve([]),
        hasPermission(user, 'clientes:ler') ? odysseyClient.listarClientesDetalhado() : Promise.resolve([]),
        hasPermission(user, 'excursoes:ler') ? odysseyClient.listarExcursoes() : Promise.resolve([]),
        odysseyClient.listarConfiguracoes().catch(() => []),
      ]);
      setOverview(visao);
      setSuppliers(Array.isArray(fornRows) ? fornRows : []);
      setClients(Array.isArray(cliRows) ? cliRows : []);
      setExcursions(Array.isArray(excRows) ? excRows : []);
      setConfigs(Array.isArray(cfgRows) ? cfgRows : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar dados financeiros.');
    } finally {
      setLoading(false);
    }
  }, [canRead, user]);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance]);

  const categorias = useMemo(() => {
    const raw = configs.find((c) => c.chave === 'categorias_financeiras_json')?.valor;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(String);
      } catch {
        // fallback padrão
      }
    }
    return DEFAULT_CATEGORIAS;
  }, [configs]);

  const formasPagamento = useMemo(() => {
    const raw = configs.find((c) => c.chave === 'formas_pagamento_json')?.valor;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(String);
      } catch {
        // fallback padrão
      }
    }
    return DEFAULT_FORMAS;
  }, [configs]);

  const lancamentosFiltrados = useMemo(() => {
    return (overview?.lancamentos_gerais || []).filter((l) => {
      if (filterTipo && l.tipo_movimento !== filterTipo) return false;
      if (filterStatus && l.status !== filterStatus) return false;
      return true;
    });
  }, [overview?.lancamentos_gerais, filterTipo, filterStatus]);

  const lancamentosIntermediados = useMemo(() => {
    return (overview?.lancamentos_gerais || []).filter(
      (l) => l.origem_tipo === 'VENDA_INTERMEDIADA' || l.origem_tipo === 'REPASSE_FORNECEDOR'
    );
  }, [overview?.lancamentos_gerais]);

  const handleSaveLancamento = async (e: FormEvent) => {
    e.preventDefault();
    if (!canWriteFin || savingLanc) return;
    const valorPrevisto = parsePtBrNumber(lancForm.valor_previsto);
    if (!Number.isFinite(valorPrevisto) || valorPrevisto <= 0) {
      setError('Informe um valor positivo válido para o lançamento.');
      return;
    }
    setSavingLanc(true);
    setError(null);
    try {
      await odysseyClient.salvarLancamentoFinanceiro({
        ...lancForm,
        valor_previsto: valorPrevisto,
        valor_realizado: lancForm.status === 'LIQUIDADO' ? valorPrevisto : 0,
        data_liquidacao:
          lancForm.status === 'LIQUIDADO' ? new Date().toISOString().slice(0, 10) : undefined,
      });
      setLancModalOpen(false);
      setFeedback('Lançamento financeiro registrado no Cloud Firestore.');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar lançamento.');
    } finally {
      setSavingLanc(false);
    }
  };

  const handleConfirmLiquidar = async (e: FormEvent) => {
    e.preventDefault();
    if (!liquidarTargetId || savingLiquidar) return;
    const valorPago = parsePtBrNumber(liquidarValor);
    if (!Number.isFinite(valorPago) || valorPago <= 0) {
      setError('Informe um valor positivo para liquidar o lançamento.');
      return;
    }
    setSavingLiquidar(true);
    setError(null);
    try {
      await odysseyClient.liquidarLancamentoFinanceiro({
        id_lancamento: liquidarTargetId,
        valor_pago: valorPago,
        forma_pagamento: liquidarForma,
        data_liquidacao: new Date().toISOString().slice(0, 10),
      });
      setLiquidarTargetId(null);
      setFeedback('Lançamento liquidado e atualizado no fluxo de caixa.');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao liquidar lançamento.');
    } finally {
      setSavingLiquidar(false);
    }
  };

  const handleConfirmParcela = async (e: FormEvent) => {
    e.preventDefault();
    if (!parcelaTarget || savingParcela) return;
    const valor = parsePtBrNumber(parcelaValor);
    if (!Number.isFinite(valor) || valor <= 0) {
      setError('Informe um valor positivo para recebimento.');
      return;
    }
    setSavingParcela(true);
    setError(null);
    try {
      await odysseyClient.registrarPagamento({
        id_reserva: parcelaTarget.id_reserva,
        chave_idempotencia: makeIdempKey('FIN-PARC'),
        valor_recebido_bruto: valor,
        forma_pagamento: parcelaForma,
        alocar_automaticamente: false,
        alocacoes: [{ id_parcela: parcelaTarget.id, valor }],
      });
      setParcelaTarget(null);
      setFeedback('Recebimento de parcela registrado com sucesso.');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar pagamento.');
    } finally {
      setSavingParcela(false);
    }
  };

  const handleConfirmDespesaPay = async (e: FormEvent) => {
    e.preventDefault();
    if (!despesaPayTarget || savingDespesaPay) return;
    const valor = parsePtBrNumber(despesaPayValor);
    if (!Number.isFinite(valor) || valor <= 0) {
      setError('Informe um valor válido para quitação da despesa.');
      return;
    }
    setSavingDespesaPay(true);
    setError(null);
    try {
      await odysseyClient.pagarDespesa({
        id_despesa: despesaPayTarget.id,
        chave_idempotencia: makeIdempKey('FIN-DESP'),
        valor_pago: valor,
        forma_pagamento: despesaPayForma,
        data_pagamento: new Date().toISOString().slice(0, 10),
      });
      setDespesaPayTarget(null);
      setFeedback('Pagamento de despesa registrado.');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao pagar despesa.');
    } finally {
      setSavingDespesaPay(false);
    }
  };

  const handleSaveNovaDespesa = async (e: FormEvent) => {
    e.preventDefault();
    if (!novaDespExcId || !novaDespDesc.trim() || savingNovaDesp) return;
    const valor = parsePtBrNumber(novaDespValor);
    if (!Number.isFinite(valor) || valor <= 0) {
      setError('Informe um valor positivo válido para a despesa.');
      return;
    }
    setSavingNovaDesp(true);
    setError(null);
    try {
      await odysseyClient.salvarDespesa({
        id_excursao: novaDespExcId,
        id_fornecedor: novaDespFornId || undefined,
        categoria: novaDespCat,
        descricao: novaDespDesc.trim(),
        data_vencimento: novaDespVenc,
        valor_obrigacao: valor,
      });
      setNovaDespOpen(false);
      setNovaDespDesc('');
      setNovaDespValor('');
      setFeedback('Despesa de excursão lançada no Cloud Firestore.');
      await loadFinance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar despesa.');
    } finally {
      setSavingNovaDesp(false);
    }
  };

  if (!canRead) {
    return (
      <main className="page-content">
        <div className="welcome-row">
          <div>
            <div className="eyebrow">FINANCEIRO CONSOLIDADO</div>
            <h1>Financeiro</h1>
          </div>
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft />
            Voltar ao painel
          </Button>
        </div>
        <section className="content-band">
          <div className="empty-state">
            <h3>Acesso restrito ao módulo Financeiro</h3>
            <p>Seu perfil não possui permissão financeiro:ler.</p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <Wallet size={14} />
            CONTROLE FINANCEIRO INTEGRADO
          </div>
          <h1>Financeiro</h1>
          <p>
            Visão consolidada de excursões próprias, vendas intermediadas, contas a pagar e contas a receber da agência.
          </p>
        </div>
        <div className="welcome-actions flex-wrap">
          <Button variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft />
            Voltar ao painel
          </Button>
          <Button variant="outline" onClick={() => void loadFinance()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} />
            Atualizar
          </Button>
          {canWriteDesp && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setNovaDespExcId(excursions[0]?.id || '');
                setNovaDespOpen(true);
              }}
            >
              <Plus size={15} />
              Despesa de excursão
            </Button>
          )}
          {canWriteFin && (
            <Button type="button" onClick={() => setLancModalOpen(true)}>
              <Plus size={15} />
              Novo lançamento geral
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      {overview && (
        <section className="metrics" aria-label="Resumo financeiro consolidado">
          <div className="metric">
            <div className="metric-label">
              Recebido total
              <ArrowDownLeft strokeWidth={1.7} />
            </div>
            <div className="metric-value tabular-nums">
              {moneyExact(overview.consolidado.recebido_total)}
            </div>
            <div className="metric-caption">Entradas liquidadas</div>
          </div>
          <div className="metric">
            <div className="metric-label">
              A receber
              <Wallet strokeWidth={1.7} />
            </div>
            <div className="metric-value tabular-nums">
              {moneyExact(overview.consolidado.a_receber_total)}
            </div>
            <div className="metric-caption">Parcelas e vendas em aberto</div>
          </div>
          <div className="metric">
            <div className="metric-label">
              Pago total
              <ArrowUpRight strokeWidth={1.7} />
            </div>
            <div className="metric-value tabular-nums">
              {moneyExact(overview.consolidado.pago_total)}
            </div>
            <div className="metric-caption">Fornecedores e despesas</div>
          </div>
          <div className="metric">
            <div className="metric-label">
              A pagar
              <AlertTriangle strokeWidth={1.7} />
            </div>
            <div className="metric-value tabular-nums">
              {moneyExact(overview.consolidado.a_pagar_total)}
            </div>
            <div className="metric-caption">Obrigações em aberto</div>
          </div>
          <div className="metric">
            <div className="metric-label">
              Saldo caixa atual
              <Wallet strokeWidth={1.7} />
            </div>
            <div className="metric-value tabular-nums">
              {moneyExact(overview.consolidado.saldo_caixa_atual)}
            </div>
            <div className="metric-caption">Recebido menos pago</div>
          </div>
          <div className="metric">
            <div className="metric-label">
              Resultado projetado
              <CheckCircle2 strokeWidth={1.7} />
            </div>
            <div className="metric-value tabular-nums">
              {moneyExact(overview.consolidado.resultado_combinado_projetado)}
            </div>
            <div className="metric-caption">Excursões + Intermediadas + Agência</div>
          </div>
        </section>
      )}

      {feedback && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100"
        >
          <span>{feedback}</span>
          <button
            type="button"
            className="text-xs underline text-emerald-300 cursor-pointer"
            onClick={() => setFeedback(null)}
          >
            Dispensar
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200"
        >
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Abas */}
      <div className="flex flex-wrap gap-2 mb-4">
        <Button
          type="button"
          size="sm"
          variant={tab === 'consolidado' ? 'default' : 'outline'}
          onClick={() => setTab('consolidado')}
        >
          <Wallet size={14} />
          Visão Consolidada
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'excursoes' ? 'default' : 'outline'}
          onClick={() => setTab('excursoes')}
        >
          <Bus size={14} />
          Excursões Próprias ({overview?.excursoes_proprias.itens.length || 0})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'intermediadas' ? 'default' : 'outline'}
          onClick={() => setTab('intermediadas')}
        >
          <ShoppingBag size={14} />
          Vendas Intermediadas
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === 'lancamentos' ? 'default' : 'outline'}
          onClick={() => setTab('lancamentos')}
        >
          Contas & Lançamentos ({overview?.lancamentos_gerais.length || 0})
        </Button>
      </div>

      {loading ? (
        <section className="content-band">
          <div className="empty-state">
            <Loader2 size={28} className="animate-spin" />
            <h3>Carregando financeiro...</h3>
            <p>Consolidando caixa, parcelas, despesas e repasses no Cloud Firestore.</p>
          </div>
        </section>
      ) : !overview ? null : (
        <>
          {/* TAB 1: VISAO CONSOLIDADA */}
          {tab === 'consolidado' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="content-band space-y-3">
                <div className="section-heading">
                  <div>
                    <h2>
                      <Bus />
                      Excursões Próprias
                    </h2>
                    <p>Operação própria com rateio de custos e ocupação</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">Receita contratada</span>
                    <strong className="text-sm text-slate-100">
                      {moneyExact(overview.excursoes_proprias.receita_contratada)}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">Recebido líquido</span>
                    <strong className="text-sm text-emerald-300">
                      {moneyExact(overview.excursoes_proprias.recebido_liquido)}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">Despesas incorridas</span>
                    <strong className="text-sm text-slate-100">
                      {moneyExact(overview.excursoes_proprias.despesas_incorridas)}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">Resultado projetado</span>
                    <strong className="text-sm text-sky-300">
                      {moneyExact(overview.excursoes_proprias.resultado_projetado)}
                    </strong>
                  </div>
                </div>
              </section>

              <section className="content-band space-y-3">
                <div className="section-heading">
                  <div>
                    <h2>
                      <ShoppingBag />
                      Vendas Intermediadas & Pacotes
                    </h2>
                    <p>Comissões, recebimentos e repasses às operadoras</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">Valor líquido vendido</span>
                    <strong className="text-sm text-slate-100">
                      {moneyExact(overview.vendas_intermediadas.valor_liquido)}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">Comissão da agência</span>
                    <strong className="text-sm text-emerald-300">
                      {moneyExact(overview.vendas_intermediadas.comissao_agencia)} (
                      {overview.vendas_intermediadas.margem_media_percentual.toFixed(1)}%)
                    </strong>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">A receber de clientes</span>
                    <strong className="text-sm text-amber-300">
                      {moneyExact(overview.vendas_intermediadas.a_receber_clientes)}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <span className="text-slate-400 block">A pagar a operadoras</span>
                    <strong className="text-sm text-red-300">
                      {moneyExact(overview.vendas_intermediadas.a_pagar_fornecedores)}
                    </strong>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: EXCURSOES PROPRIAS */}
          {tab === 'excursoes' && (
            <div className="space-y-4">
              <section className="content-band">
                <h2 className="text-sm font-semibold text-slate-100 mb-3">
                  Resultado por excursão
                </h2>
                {overview.excursoes_proprias.itens.length === 0 ? (
                  <p className="text-xs text-slate-400">Nenhuma excursão com movimentação.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="occupancy-table">
                      <thead>
                        <tr>
                          <th>Excursão</th>
                          <th>Saída</th>
                          <th>Contratado</th>
                          <th>Recebido</th>
                          <th>A receber</th>
                          <th>Despesas</th>
                          <th>Resultado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.excursoes_proprias.itens.map((item) => (
                          <tr key={item.id_excursao}>
                            <td>
                              <strong>{item.titulo}</strong>
                              <small>{item.codigo_excursao}</small>
                            </td>
                            <td className="tabular-nums">{formatDateBr(item.data_saida)}</td>
                            <td className="tabular-nums">{moneyExact(item.receita_contratada)}</td>
                            <td className="tabular-nums text-emerald-300">
                              {moneyExact(item.recebido_liquido)}
                            </td>
                            <td className="tabular-nums">{moneyExact(item.a_receber)}</td>
                            <td className="tabular-nums">{moneyExact(item.despesas_incorridas)}</td>
                            <td className="tabular-nums font-semibold">
                              {moneyExact(item.resultado_projetado)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="content-band space-y-3">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Parcelas de clientes em aberto ({overview.parcelas_excursoes_abertas.length})
                  </h2>
                  {overview.parcelas_excursoes_abertas.length === 0 ? (
                    <p className="text-xs text-slate-400">Nenhuma parcela em aberto no momento.</p>
                  ) : (
                    <ul className="divide-y divide-white/10 text-xs">
                      {overview.parcelas_excursoes_abertas.map((p) => (
                        <li key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <strong className="text-slate-100">{p.pessoa_nome}</strong>
                            <span className="block text-[11px] text-slate-400">
                              {p.codigo_referencia} · {p.titulo} · Venc.{' '}
                              {formatDateBr(p.data_vencimento)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="tabular-nums font-semibold text-amber-300">
                              {moneyExact(p.saldo_parcela)}
                            </span>
                            {canWriteFin && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setParcelaTarget(p);
                                  setParcelaValor(String(p.saldo_parcela));
                                }}
                              >
                                Receber
                              </Button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="content-band space-y-3">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Despesas de excursões em aberto ({overview.despesas_excursoes_abertas.length})
                  </h2>
                  {overview.despesas_excursoes_abertas.length === 0 ? (
                    <p className="text-xs text-slate-400">Nenhuma despesa pendente no momento.</p>
                  ) : (
                    <ul className="divide-y divide-white/10 text-xs">
                      {overview.despesas_excursoes_abertas.map((d) => (
                        <li key={d.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <strong className="text-slate-100">{d.titulo}</strong>
                            <span className="block text-[11px] text-slate-400">
                              {d.fornecedor_nome || 'Avulso'} · {d.categoria} · Venc.{' '}
                              {formatDateBr(d.data_vencimento)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="tabular-nums font-semibold text-red-300">
                              {moneyExact(d.saldo_a_pagar)}
                            </span>
                            {canWriteDesp && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setDespesaPayTarget(d);
                                  setDespesaPayValor(String(d.saldo_a_pagar));
                                }}
                              >
                                Pagar
                              </Button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* TAB 3: VENDAS INTERMEDIADAS */}
          {tab === 'intermediadas' && (
            <section className="content-band space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">
                Recebimentos e repasses de vendas intermediadas ({lancamentosIntermediados.length})
              </h2>
              {lancamentosIntermediados.length === 0 ? (
                <div className="empty-state">
                  <ShoppingBag size={26} />
                  <h3>Nenhum lançamento de venda intermediada encontrado</h3>
                  <p>Ao criar uma venda intermediada no módulo Vendas e Reservas, os títulos são gerados aqui.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="occupancy-table">
                    <thead>
                      <tr>
                        <th>Descrição</th>
                        <th>Tipo / Origem</th>
                        <th>Vencimento</th>
                        <th>Previsto</th>
                        <th>Realizado</th>
                        <th>Status</th>
                        <th className="text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lancamentosIntermediados.map((l) => (
                        <tr key={l.id}>
                          <td>
                            <strong>{l.descricao}</strong>
                            <small>{l.cliente_nome || l.fornecedor_nome || l.categoria}</small>
                          </td>
                          <td className="text-xs text-slate-300">
                            {l.tipo_movimento} · {l.origem_tipo}
                          </td>
                          <td className="tabular-nums">{formatDateBr(l.data_vencimento || '')}</td>
                          <td className="tabular-nums">{moneyExact(l.valor_previsto)}</td>
                          <td className="tabular-nums">{moneyExact(l.valor_realizado)}</td>
                          <td>{l.status}</td>
                          <td className="text-right">
                            {canWriteFin && l.status !== 'LIQUIDADO' && l.status !== 'CANCELADO' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setLiquidarTargetId(l.id);
                                  setLiquidarValor(String(Math.max(0, l.valor_previsto - l.valor_realizado)));
                                }}
                              >
                                Liquidar
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* TAB 4: CONTAS & LANCAMENTOS GERAIS */}
          {tab === 'lancamentos' && (
            <section className="content-band space-y-4">
              <div className="flex flex-wrap gap-3 items-center justify-between">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={filterTipo}
                    onChange={(e) => setFilterTipo(e.target.value)}
                    className="min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                  >
                    <option value="">Todos os tipos</option>
                    <option value="RECEITA">Somente Receitas</option>
                    <option value="DESPESA">Somente Despesas</option>
                  </select>
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
                  >
                    <option value="">Todos os status</option>
                    <option value="PENDENTE">Pendente</option>
                    <option value="PARCIAL">Parcial</option>
                    <option value="LIQUIDADO">Liquidado</option>
                    <option value="CANCELADO">Cancelado</option>
                  </select>
                </div>
              </div>

              {lancamentosFiltrados.length === 0 ? (
                <div className="empty-state">
                  <Wallet size={26} />
                  <h3>Nenhum lançamento encontrado</h3>
                  <p>Cadastre receitas avulsas, despesas operacionais da agência ou contas fixas.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="occupancy-table">
                    <thead>
                      <tr>
                        <th>Descrição</th>
                        <th>Categoria</th>
                        <th>Tipo</th>
                        <th>Vencimento</th>
                        <th>Previsto</th>
                        <th>Realizado</th>
                        <th>Status</th>
                        <th className="text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lancamentosFiltrados.map((l) => (
                        <tr key={l.id}>
                          <td>
                            <strong>{l.descricao}</strong>
                            <small>
                              {l.cliente_nome || l.fornecedor_nome || l.origem_tipo} · {l.forma_pagamento}
                            </small>
                          </td>
                          <td>{l.categoria}</td>
                          <td className="text-xs">
                            {l.tipo_movimento === 'RECEITA' ? (
                              <span className="text-emerald-300">Receita</span>
                            ) : (
                              <span className="text-red-300">Despesa</span>
                            )}
                          </td>
                          <td className="tabular-nums">{formatDateBr(l.data_vencimento || '')}</td>
                          <td className="tabular-nums">{moneyExact(l.valor_previsto)}</td>
                          <td className="tabular-nums">{moneyExact(l.valor_realizado)}</td>
                          <td>{l.status}</td>
                          <td className="text-right">
                            {canWriteFin && l.status !== 'LIQUIDADO' && l.status !== 'CANCELADO' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setLiquidarTargetId(l.id);
                                  setLiquidarValor(String(Math.max(0, l.valor_previsto - l.valor_realizado)));
                                }}
                              >
                                Baixar / Liquidar
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Modal Novo Lançamento Geral */}
      <Dialog open={lancModalOpen} onOpenChange={setLancModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogTitle>Novo lançamento financeiro</DialogTitle>
          <DialogDescription>
            Registre uma receita ou despesa geral da agência (ex.: aluguel, sistemas, comissão extra).
          </DialogDescription>
          <form onSubmit={handleSaveLancamento} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Movimento</label>
                <select
                  value={lancForm.tipo_movimento}
                  onChange={(e) =>
                    setLancForm((f) => ({ ...f, tipo_movimento: e.target.value as 'RECEITA' | 'DESPESA' }))
                  }
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  <option value="DESPESA">Despesa</option>
                  <option value="RECEITA">Receita</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Categoria</label>
                <select
                  value={lancForm.categoria || 'Administrativo'}
                  onChange={(e) => setLancForm((f) => ({ ...f, categoria: e.target.value }))}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  {categorias.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Descrição *</label>
              <input
                type="text"
                required
                value={lancForm.descricao}
                onChange={(e) => setLancForm((f) => ({ ...f, descricao: e.target.value }))}
                placeholder="Ex.: Assinatura sistema / Comissão avulsa"
                className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Fornecedor (opcional)</label>
                <select
                  value={lancForm.id_fornecedor || ''}
                  onChange={(e) => setLancForm((f) => ({ ...f, id_fornecedor: e.target.value }))}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  <option value="">Nenhum</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nome_fantasia || s.razao_social_ou_nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Cliente (opcional)</label>
                <select
                  value={lancForm.id_cliente || ''}
                  onChange={(e) => setLancForm((f) => ({ ...f, id_cliente: e.target.value }))}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  <option value="">Nenhum</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome_completo}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Valor (R$) *</label>
                <CurrencyInput
                  allowEmpty
                  required
                  value={lancForm.valor_previsto || ''}
                  onValueChange={(reais) =>
                    setLancForm((f) => ({ ...f, valor_previsto: reais }))
                  }
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Vencimento</label>
                <input
                  type="date"
                  value={lancForm.data_vencimento || ''}
                  onChange={(e) => setLancForm((f) => ({ ...f, data_vencimento: e.target.value }))}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Situação inicial</label>
                <select
                  value={lancForm.status || 'PENDENTE'}
                  onChange={(e) =>
                    setLancForm((f) => ({
                      ...f,
                      status: e.target.value as 'PENDENTE' | 'LIQUIDADO',
                    }))
                  }
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  <option value="PENDENTE">Pendente</option>
                  <option value="LIQUIDADO">Já liquidado</option>
                </select>
              </div>
            </div>

            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setLancModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingLanc}>
                {savingLanc ? 'Salvando...' : 'Registrar lançamento'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Liquidar Lançamento Geral */}
      <Dialog open={liquidarTargetId !== null} onOpenChange={(o) => !o && setLiquidarTargetId(null)}>
        <DialogContent>
          <DialogTitle>Liquidar lançamento</DialogTitle>
          <DialogDescription>Confirme o valor efetivamente recebido ou pago.</DialogDescription>
          <form onSubmit={handleConfirmLiquidar} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Valor (R$)</label>
                <CurrencyInput
                  required
                  value={liquidarValor}
                  onRawStringChange={(s) => setLiquidarValor(s)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Forma</label>
                <select
                  value={liquidarForma}
                  onChange={(e) => setLiquidarForma(e.target.value)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  {formasPagamento.map((fp) => (
                    <option key={fp} value={fp}>
                      {fp}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setLiquidarTargetId(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingLiquidar}>
                {savingLiquidar ? 'Confirmando...' : 'Confirmar baixa'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Receber Parcela Excursão */}
      <Dialog open={parcelaTarget !== null} onOpenChange={(o) => !o && setParcelaTarget(null)}>
        <DialogContent>
          <DialogTitle>Receber parcela de excursão</DialogTitle>
          <DialogDescription>{parcelaTarget?.titulo}</DialogDescription>
          <form onSubmit={handleConfirmParcela} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Valor recebido (R$)</label>
                <CurrencyInput
                  required
                  value={parcelaValor}
                  onRawStringChange={(s) => setParcelaValor(s)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Forma de pagamento</label>
                <select
                  value={parcelaForma}
                  onChange={(e) => setParcelaForma(e.target.value)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  {formasPagamento.map((fp) => (
                    <option key={fp} value={fp}>
                      {fp}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setParcelaTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingParcela}>
                {savingParcela ? 'Registrando...' : 'Confirmar recebimento'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Pagar Despesa Excursão */}
      <Dialog open={despesaPayTarget !== null} onOpenChange={(o) => !o && setDespesaPayTarget(null)}>
        <DialogContent>
          <DialogTitle>Pagar despesa da excursão</DialogTitle>
          <DialogDescription>{despesaPayTarget?.titulo}</DialogDescription>
          <form onSubmit={handleConfirmDespesaPay} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Valor pago (R$)</label>
                <CurrencyInput
                  required
                  value={despesaPayValor}
                  onRawStringChange={(s) => setDespesaPayValor(s)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Forma de pagamento</label>
                <select
                  value={despesaPayForma}
                  onChange={(e) => setDespesaPayForma(e.target.value)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  {formasPagamento.map((fp) => (
                    <option key={fp} value={fp}>
                      {fp}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setDespesaPayTarget(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingDespesaPay}>
                {savingDespesaPay ? 'Registrando...' : 'Confirmar pagamento'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Nova Despesa Excursão */}
      <Dialog open={novaDespOpen} onOpenChange={setNovaDespOpen}>
        <DialogContent>
          <DialogTitle>Lançar despesa de excursão</DialogTitle>
          <DialogDescription>Associe uma obrigação real a uma excursão da agência.</DialogDescription>
          <form onSubmit={handleSaveNovaDespesa} className="space-y-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Excursão *</label>
              <select
                required
                value={novaDespExcId}
                onChange={(e) => setNovaDespExcId(e.target.value)}
                className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
              >
                <option value="">Selecione a excursão...</option>
                {excursions.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.titulo} ({ex.codigo_excursao})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Fornecedor</label>
                <select
                  value={novaDespFornId}
                  onChange={(e) => setNovaDespFornId(e.target.value)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  <option value="">Avulso</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nome_fantasia || s.razao_social_ou_nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Categoria</label>
                <select
                  value={novaDespCat}
                  onChange={(e) => setNovaDespCat(e.target.value)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                >
                  {categorias.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Descrição *</label>
              <input
                type="text"
                required
                value={novaDespDesc}
                onChange={(e) => setNovaDespDesc(e.target.value)}
                placeholder="Ex.: Fretamento ônibus / Hospedagem grupo"
                className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-xs text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Valor (R$) *</label>
                <CurrencyInput
                  allowEmpty
                  required
                  value={novaDespValor}
                  onRawStringChange={(s) => setNovaDespValor(s)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Vencimento</label>
                <input
                  type="date"
                  value={novaDespVenc}
                  onChange={(e) => setNovaDespVenc(e.target.value)}
                  className="w-full min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                />
              </div>
            </div>
            <div className="form-footer">
              <Button type="button" variant="outline" onClick={() => setNovaDespOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingNovaDesp}>
                {savingNovaDesp ? 'Salvando...' : 'Salvar despesa'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <footer className="page-footer">
        <span>Odyssey Tur · Financeiro consolidado</span>
        <span>Dados reais via Cloud Firestore</span>
      </footer>
    </main>
  );
}
