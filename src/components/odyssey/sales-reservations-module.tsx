import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bus,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import { odysseyClient, hasPermission } from '../../services/odysseyClient';
import type {
  AuthUsuario,
  ClienteRegistro,
  CriarVendaIntermediadaPayload,
  ExcursaoDetalheResponse,
  ExcursaoRegistro,
  FornecedorRegistro,
  PassageiroRegistro,
  PasseioCatalogoRegistro,
  ProdutoPacoteRegistro,
  VendaIntermediadaDetalheResponse,
  VendaIntermediadaRegistro,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { CurrencyInput } from '../ui/currency-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import { PersonPicker } from './person-picker';

interface SalesReservationsModuleProps {
  user: AuthUsuario | null;
  onBackToDashboard: () => void;
  initialTab?: 'vendas' | 'reservas';
  initialExcursionId?: string | null;
  onContextConsumed?: () => void;
  onExcursionsChanged?: () => void;
}

interface WizardTravelerRow {
  cliente: ClienteRegistro;
  passageiroId: string | null;
  documentoFaltando: boolean;
  documentoTipo: string;
  documentoNumero: string;
  categoriaTarifa: string;
  ocupaAssento: boolean;
  contaCapacidadeLegal: boolean;
  geraCustoVariavel: boolean;
  idAssento: string;
  idEmbarque: string;
  valorIndividual: number;
}

export function SalesReservationsModule({
  user,
  onBackToDashboard,
  initialTab = 'vendas',
  initialExcursionId = null,
  onContextConsumed,
  onExcursionsChanged,
}: SalesReservationsModuleProps) {
  const canReadVendas = hasPermission(user, 'vendas:ler');
  const canWriteVendas = hasPermission(user, 'vendas:escrever');
  const canCancelVendas = hasPermission(user, 'vendas:cancelar');
  const canReadReservas = hasPermission(user, 'reservas:ler');
  const canWriteReservas = hasPermission(user, 'reservas:escrever');
  const canCancelReservas = hasPermission(user, 'reservas:cancelar');
  const canViewFin = hasPermission(user, 'financeiro:ler');
  const canWriteFin = hasPermission(user, 'financeiro:escrever');

  const defaultTab = canReadVendas ? initialTab : 'reservas';
  const [tab, setTab] = useState<'vendas' | 'reservas'>(defaultTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Shared catalogs
  const [clientes, setClientes] = useState<ClienteRegistro[]>([]);
  const [passageiros, setPassageiros] = useState<PassageiroRegistro[]>([]);
  const [fornecedores, setFornecedores] = useState<FornecedorRegistro[]>([]);
  const [produtos, setProdutos] = useState<ProdutoPacoteRegistro[]>([]);
  const [passeiosCatalogo, setPasseiosCatalogo] = useState<PasseioCatalogoRegistro[]>([]);
  const [excursoes, setExcursoes] = useState<ExcursaoRegistro[]>([]);

  // Tab A: Vendas Intermediadas
  const [vendas, setVendas] = useState<VendaIntermediadaRegistro[]>([]);
  const [vendaModalOpen, setVendaModalOpen] = useState(false);
  const [vendaForm, setVendaForm] = useState<CriarVendaIntermediadaPayload>({
    id_cliente_comprador: '',
    id_fornecedor_operadora: '',
    id_produto: '',
    titulo_pacote: '',
    destino: '',
    data_ida: '',
    data_volta: '',
    localizador_fornecedor: '',
    qtd_passageiros: 1,
    valor_venda_bruto: 0,
    desconto_valor: 0,
    custo_fornecedor: 0,
    forma_recebimento_padrao: 'PIX',
    valor_entrada_recebido: 0,
    passageiros_ids: [],
    observacoes: '',
  });
  const [vendaPaxPicker, setVendaPaxPicker] = useState('');
  const [savingVenda, setSavingVenda] = useState(false);
  const [vendaErr, setVendaErr] = useState<string | null>(null);
  const [vendaDetail, setVendaDetail] = useState<VendaIntermediadaDetalheResponse | null>(null);
  const [vendaDetailOpen, setVendaDetailOpen] = useState(false);

  // Tab B: Reservas de Excursões & Lista de Espera
  const [reservas, setReservas] = useState<Array<Record<string, unknown>>>([]);
  const [filterExcursionId, setFilterExcursionId] = useState(initialExcursionId || '');
  const [reservaDetail, setReservaDetail] = useState<Record<string, unknown> | null>(null);
  const [reservaDetailOpen, setReservaDetailOpen] = useState(false);
  const [waitlist, setWaitlist] = useState<Array<Record<string, unknown>>>([]);
  const [waitlistClienteId, setWaitlistClienteId] = useState('');
  const [waitlistVagas, setWaitlistVagas] = useState(1);

  // Pre-Reserva Wizard
  const [resModalOpen, setResModalOpen] = useState(false);
  const [resExcursionId, setResExcursionId] = useState('');
  const [resExcursionDetail, setResExcursionDetail] = useState<ExcursaoDetalheResponse | null>(null);
  const [resBuyerId, setResBuyerId] = useState('');
  const [resTravelers, setResTravelers] = useState<WizardTravelerRow[]>([]);
  const [resPickTravelerId, setResPickTravelerId] = useState('');
  const [resDesconto, setResDesconto] = useState(0);
  const [resCanal, setResCanal] = useState('WHATSAPP');
  const [resSinalDue, setResSinalDue] = useState('');
  const [resSinalValor, setResSinalValor] = useState(0);
  const [resPasseiosAdicionais, setResPasseiosAdicionais] = useState<
    Array<{ id: string; titulo: string; valor_referencia?: number }>
  >([]);
  const [resSaving, setResSaving] = useState(false);
  const [resErr, setResErr] = useState<string | null>(null);

  // Quick Payment on Reserva
  const [payResId, setPayResId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payForma, setPayForma] = useState('PIX');

  useEffect(() => {
    if (initialExcursionId) {
      setTab('reservas');
      setFilterExcursionId(initialExcursionId);
      onContextConsumed?.();
    }
  }, [initialExcursionId, onContextConsumed]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        vendaRows,
        resRows,
        cliRows,
        paxRows,
        fornRows,
        prodRows,
        excRows,
        passeioRows,
      ] = await Promise.all([
        canReadVendas ? odysseyClient.listarVendasIntermediadas() : Promise.resolve([]),
        canReadReservas
          ? odysseyClient.listarReservas(
              filterExcursionId ? { id_excursao: filterExcursionId } : {}
            )
          : Promise.resolve([]),
        hasPermission(user, 'clientes:ler')
          ? odysseyClient.listarClientesDetalhado()
          : Promise.resolve([]),
        hasPermission(user, 'passageiros:ler')
          ? odysseyClient.listarPassageirosDetalhado()
          : Promise.resolve([]),
        hasPermission(user, 'cadastros:ler')
          ? odysseyClient.listarFornecedores()
          : Promise.resolve([]),
        hasPermission(user, 'produtos:ler')
          ? odysseyClient.listarProdutos()
          : Promise.resolve([]),
        hasPermission(user, 'excursoes:ler')
          ? odysseyClient.listarExcursoes({})
          : Promise.resolve([]),
        hasPermission(user, 'produtos:ler') || hasPermission(user, 'excursoes:ler')
          ? odysseyClient.listarPasseios().catch(() => [])
          : Promise.resolve([]),
      ]);

      setVendas(Array.isArray(vendaRows) ? vendaRows : []);
      setReservas(Array.isArray(resRows) ? resRows : []);
      setClientes(Array.isArray(cliRows) ? cliRows : []);
      setPassageiros(Array.isArray(paxRows) ? paxRows : []);
      setFornecedores(Array.isArray(fornRows) ? fornRows : []);
      setProdutos(Array.isArray(prodRows) ? prodRows : []);
      setExcursoes(Array.isArray(excRows) ? excRows : []);
      setPasseiosCatalogo(
        Array.isArray(passeioRows) ? passeioRows.filter((p) => p.status === 'ATIVO') : []
      );

      if (filterExcursionId && canReadReservas) {
        const wl = await odysseyClient.listarListaEspera(filterExcursionId);
        setWaitlist(Array.isArray(wl) ? wl : []);
      } else {
        setWaitlist([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar vendas e reservas.');
    } finally {
      setLoading(false);
    }
  }, [user, canReadVendas, canReadReservas, filterExcursionId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadExcursionForWizard = async (idExc: string) => {
    setResExcursionId(idExc);
    setResPasseiosAdicionais([]);
    setResErr(null);
    if (!idExc) {
      setResExcursionDetail(null);
      return;
    }
    try {
      const det = await odysseyClient.detalharExcursao(idExc);
      setResExcursionDetail(det);
      const defaultEmb = det.embarques.find((eb) => eb.status !== 'CANCELADO')?.id || '';
      setResTravelers((prev) =>
        prev.map((row) => ({
          ...row,
          idEmbarque: row.idEmbarque || defaultEmb,
          valorIndividual:
            row.categoriaTarifa === 'CRIANCA_COLO' || row.categoriaTarifa === 'CORTESIA'
              ? 0
              : det.excursao.preco_venda_padrao,
        }))
      );
    } catch (e) {
      setResErr(e instanceof Error ? e.message : 'Erro ao carregar assentos da excursão.');
    }
  };

  const occupiedSeatNumbers = useMemo(() => {
    const set = new Set<string>();
    (resExcursionDetail?.passageiros || []).forEach((p) => {
      if (p.ocupa_assento && p.status !== 'CANCELADO' && p.numero_assento) {
        set.add(String(p.numero_assento));
      }
    });
    return set;
  }, [resExcursionDetail]);

  const availableSeats = useMemo(() => {
    return (resExcursionDetail?.assentos || []).filter(
      (a) =>
        a.status_configuracao !== 'BLOQUEADO' &&
        !occupiedSeatNumbers.has(String(a.numero_assento))
    );
  }, [resExcursionDetail, occupiedSeatNumbers]);

  const addPersonToReservationWizard = (clienteId: string) => {
    const cli = clientes.find((c) => c.id === clienteId);
    if (!cli) return;
    if (resTravelers.some((t) => t.cliente.id === cli.id)) return;

    const linkedPax = passageiros.find(
      (p) =>
        p.id_cliente_pessoa === cli.id ||
        (!p.id_cliente_pessoa &&
          p.id_cliente_responsavel_padrao === cli.id &&
          String(p.nome_completo || '').trim().toLocaleLowerCase('pt-BR') ===
            String(cli.nome_completo || '').trim().toLocaleLowerCase('pt-BR'))
    );
    const defaultEmb =
      resExcursionDetail?.embarques.find((eb) => eb.status !== 'CANCELADO')?.id || '';
    const usedSeats = new Set(resTravelers.map((t) => t.idAssento).filter(Boolean));
    const firstFreeSeat = availableSeats.find((a) => !usedSeats.has(a.id))?.id || '';

    setResTravelers((prev) => [
      ...prev,
      {
        cliente: cli,
        passageiroId: linkedPax?.id || null,
        documentoFaltando: !linkedPax && !cli.cpf_mascarado && !cli.cpf_numero,
        documentoTipo: linkedPax?.documento_tipo || (cli.cpf_numero ? 'CPF' : 'RG'),
        documentoNumero: cli.cpf_numero || '',
        categoriaTarifa: 'ADULTO',
        ocupaAssento: true,
        contaCapacidadeLegal: true,
        geraCustoVariavel: true,
        idAssento: firstFreeSeat,
        idEmbarque: defaultEmb,
        valorIndividual: resExcursionDetail?.excursao.preco_venda_padrao || 0,
      },
    ]);
    setResPickTravelerId('');
  };

  const handleSubmitPreReserva = async (e: React.FormEvent) => {
    e.preventDefault();
    setResErr(null);
    if (!resExcursionId || !resBuyerId || resTravelers.length === 0) {
      setResErr('Selecione excursão, comprador e pelo menos 1 passageiro.');
      return;
    }
    setResSaving(true);
    try {
      // 1. Garante que cada pessoa do cadastro central possua vínculo em PASSAGEIROS sem duplicar
      const resolvedTravelers: Array<{
        id_passageiro: string;
        id_assento?: string;
        id_embarque: string;
        categoria_tarifa: string;
        ocupa_assento: boolean;
        conta_capacidade_legal: boolean;
        gera_custo_variavel: boolean;
        valor_individual: number;
      }> = [];

      for (const row of resTravelers) {
        let paxId = row.passageiroId;
        if (!paxId) {
          const pax = await odysseyClient.vincularOuCriarPassageiroDePessoa({
            id_cliente: row.cliente.id,
            documento_tipo: row.documentoTipo,
            documento_numero: row.documentoNumero.trim() || undefined,
          });
          paxId = pax.id;
        }
        resolvedTravelers.push({
          id_passageiro: paxId,
          ...(row.ocupaAssento && row.idAssento ? { id_assento: row.idAssento } : {}),
          id_embarque: row.idEmbarque,
          categoria_tarifa: row.categoriaTarifa,
          ocupa_assento: row.ocupaAssento,
          conta_capacidade_legal: row.contaCapacidadeLegal,
          gera_custo_variavel: row.geraCustoVariavel,
          valor_individual: Number(row.valorIndividual || 0),
        });
      }

      await odysseyClient.criarPreReserva({
        id_excursao: resExcursionId,
        id_cliente: resBuyerId,
        canal_venda: resCanal,
        desconto_valor: resDesconto || 0,
        ...(resPasseiosAdicionais.length > 0 ? { passeios_adicionais: resPasseiosAdicionais } : {}),
        passageiros: resolvedTravelers,
        ...(resSinalValor > 0 && resSinalDue
          ? {
              parcelas: [
                {
                  tipo_parcela: 'SINAL',
                  data_vencimento: resSinalDue,
                  valor_previsto: resSinalValor,
                },
              ],
            }
          : {}),
      });

      setResModalOpen(false);
      setFeedback('Pré-reserva criada com bloqueio atômico de assentos!');
      await loadData();
      onExcursionsChanged?.();
    } catch (err) {
      setResErr(err instanceof Error ? err.message : 'Erro ao criar pré-reserva.');
    } finally {
      setResSaving(false);
    }
  };

  const handleSaveVenda = async (e: React.FormEvent) => {
    e.preventDefault();
    setVendaErr(null);
    if (!vendaForm.id_cliente_comprador || !vendaForm.titulo_pacote.trim() || !vendaForm.destino.trim()) {
      setVendaErr('Selecione o comprador e preencha pacote e destino.');
      return;
    }
    setSavingVenda(true);
    try {
      const paxIds =
        vendaForm.passageiros_ids && vendaForm.passageiros_ids.length > 0
          ? vendaForm.passageiros_ids
          : [vendaForm.id_cliente_comprador];
      await odysseyClient.criarVendaIntermediada({
        ...vendaForm,
        passageiros_ids: paxIds,
      });
      setVendaModalOpen(false);
      setFeedback('Venda intermediada registrada e títulos financeiros gerados.');
      await loadData();
    } catch (err) {
      setVendaErr(err instanceof Error ? err.message : 'Erro ao registrar venda.');
    } finally {
      setSavingVenda(false);
    }
  };

  const openVendaDetail = async (idVenda: string) => {
    setVendaDetailOpen(true);
    try {
      const det = await odysseyClient.detalharVendaIntermediada(idVenda);
      setVendaDetail(det);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar detalhes da venda.');
    }
  };

  const openReservaDetail = async (idReserva: string) => {
    setReservaDetailOpen(true);
    try {
      const det = await odysseyClient.detalharReserva(idReserva);
      setReservaDetail(det);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar detalhes da reserva.');
    }
  };

  const handleLiquidarTituloVenda = async (idLancamento: string) => {
    if (!vendaDetail) return;
    try {
      await odysseyClient.liquidarLancamentoFinanceiro({ id_lancamento: idLancamento });
      await openVendaDetail(vendaDetail.venda.id);
      await loadData();
      setFeedback('Título financeiro liquidado e saldo da venda atualizado.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao liquidar título.');
    }
  };

  const handleRegistrarPagamentoReserva = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payResId || payAmount <= 0) return;
    try {
      await odysseyClient.registrarPagamento({
        id_reserva: payResId,
        chave_idempotencia: `PG-${payResId}-${Date.now()}`,
        valor_recebido_bruto: payAmount,
        forma_pagamento: payForma,
        alocar_automaticamente: true,
      });
      setPayResId(null);
      setPayAmount(0);
      setFeedback('Pagamento registrado e alocado na reserva.');
      await openReservaDetail(payResId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar pagamento.');
    }
  };

  const clienteNameById = useMemo(() => {
    const map = new Map<string, string>();
    clientes.forEach((c) => map.set(c.id, c.nome_completo));
    return map;
  }, [clientes]);

  const excursionTitleById = useMemo(() => {
    const map = new Map<string, string>();
    excursoes.forEach((e) => map.set(e.id, e.titulo));
    return map;
  }, [excursoes]);

  const filteredVendas = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return vendas;
    return vendas.filter((v) =>
      `${v.codigo_venda} ${v.titulo_pacote} ${v.destino} ${v.comprador_nome || ''} ${v.localizador_fornecedor || ''}`
        .toLocaleLowerCase('pt-BR')
        .includes(q)
    );
  }, [vendas, search]);

  const filteredReservas = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('pt-BR');
    if (!q) return reservas;
    return reservas.filter((r) => {
      const cli = clienteNameById.get(String(r.id_cliente || '')) || '';
      const exc = excursionTitleById.get(String(r.id_excursao || '')) || '';
      return `${String(r.codigo_reserva || '')} ${cli} ${exc} ${String(r.status || '')}`
        .toLocaleLowerCase('pt-BR')
        .includes(q);
    });
  }, [reservas, search, clienteNameById, excursionTitleById]);

  const vendaLiqPreview = Math.max(
    0,
    Number(vendaForm.valor_venda_bruto || 0) - Number(vendaForm.desconto_valor || 0)
  );
  const vendaComissaoPreview = vendaLiqPreview - Number(vendaForm.custo_fornecedor || 0);

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div className="welcome-intro">
          <div className="eyebrow">OPERAÇÃO COMERCIAL</div>
          <h1>Vendas e Reservas</h1>
          <p>
            Controle vendas de pacotes intermediados, emissão de reservas em
            excursões próprias, assentos e lista de espera.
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
          {tab === 'vendas' && canWriteVendas && (
            <Button
              onClick={() => {
                setVendaForm({
                  id_cliente_comprador: '',
                  id_fornecedor_operadora: '',
                  id_produto: '',
                  titulo_pacote: '',
                  destino: '',
                  data_ida: '',
                  data_volta: '',
                  localizador_fornecedor: '',
                  qtd_passageiros: 1,
                  valor_venda_bruto: 0,
                  desconto_valor: 0,
                  custo_fornecedor: 0,
                  forma_recebimento_padrao: 'PIX',
                  valor_entrada_recebido: 0,
                  passageiros_ids: [],
                  observacoes: '',
                });
                setVendaErr(null);
                setVendaModalOpen(true);
              }}
            >
              <Plus size={15} />
              Nova venda intermediada
            </Button>
          )}
          {tab === 'reservas' && canWriteReservas && (
            <Button
              onClick={() => {
                const activeExc =
                  filterExcursionId ||
                  excursoes.find((e) => e.status === 'ABERTA' || e.status === 'CONFIRMADA')?.id ||
                  '';
                setResBuyerId('');
                setResTravelers([]);
                setResDesconto(0);
                setResSinalDue('');
                setResSinalValor(0);
                setResPasseiosAdicionais([]);
                setResErr(null);
                setResModalOpen(true);
                if (activeExc) void loadExcursionForWizard(activeExc);
              }}
            >
              <Plus size={15} />
              Nova pré-reserva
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
          {canReadVendas && (
            <button
              type="button"
              onClick={() => setTab('vendas')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'vendas'
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ShoppingBag size={14} />
              Vendas Intermediadas ({vendas.length})
            </button>
          )}
          {canReadReservas && (
            <button
              type="button"
              onClick={() => setTab('reservas')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                tab === 'reservas'
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Bus size={14} />
              Reservas de Excursões ({reservas.length})
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {tab === 'reservas' && (
            <>
              <select
                className="rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2 text-xs text-slate-100"
                value={filterExcursionId}
                onChange={(e) => setFilterExcursionId(e.target.value)}
              >
                <option value="">Todas as excursões</option>
                {excursoes.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.codigo_excursao} · {ex.titulo}
                  </option>
                ))}
              </select>
              {canWriteReservas && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    try {
                      const res = await odysseyClient.expirarPreReservasVencidas();
                      setFeedback(
                        `Verificação concluída: ${String((res as { total_expiradas?: number }).total_expiradas ?? 0)} pré-reserva(s) expirada(s).`
                      );
                      await loadData();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Erro ao expirar pré-reservas.');
                    }
                  }}
                >
                  <Clock size={13} />
                  Expirar vencidas
                </Button>
              )}
            </>
          )}

          <div className="relative w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="w-full rounded-xl border border-white/10 bg-slate-900/70 pl-9 pr-3 py-2 text-xs text-slate-100"
              placeholder="Buscar código, cliente ou destino..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <section className="content-band py-12 flex justify-center gap-2 text-xs text-slate-400">
          <Loader2 size={15} className="animate-spin" />
          Carregando registros comerciais...
        </section>
      ) : tab === 'vendas' ? (
        <section className="content-band">
          {filteredVendas.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="occupancy-table">
                <thead>
                  <tr>
                    <th>Venda / Pacote</th>
                    <th>Comprador</th>
                    <th>Operadora / Localizador</th>
                    <th>Líquido</th>
                    {canViewFin && <th>Comissão</th>}
                    {canViewFin && <th>A receber</th>}
                    <th>Status</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredVendas.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>{v.titulo_pacote}</strong>
                        <small>{v.codigo_venda} · {v.destino}</small>
                      </td>
                      <td>
                        {v.comprador_nome || 'Cliente'}
                        <small>{v.qtd_passageiros} viajante(s)</small>
                      </td>
                      <td>
                        {v.fornecedor_nome || '—'}
                        <small>{v.localizador_fornecedor || 'Sem localizador'}</small>
                      </td>
                      <td className="tabular-nums">{moneyExact(v.valor_venda_liquido)}</td>
                      {canViewFin && (
                        <td className="tabular-nums text-emerald-300">
                          {moneyExact(Number(v.comissao_agencia_valor ?? 0))}
                        </td>
                      )}
                      {canViewFin && (
                        <td className="tabular-nums">{moneyExact(Number(v.saldo_receber_cliente ?? 0))}</td>
                      )}
                      <td>{v.status}</td>
                      <td className="text-right">
                        <Button size="sm" variant="outline" onClick={() => void openVendaDetail(v.id)}>
                          Gerenciar
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state">
              <h3>Nenhuma venda intermediada</h3>
              <p>Registre pacotes aéreos, terrestres ou de operadoras parceiras.</p>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          <section className="content-band">
            {filteredReservas.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="occupancy-table">
                  <thead>
                    <tr>
                      <th>Reserva</th>
                      <th>Excursão</th>
                      <th>Comprador</th>
                      <th>Valor líquido</th>
                      {canViewFin && <th>Pago</th>}
                      {canViewFin && <th>Saldo pendente</th>}
                      <th>Status</th>
                      <th className="text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReservas.map((r) => {
                      const id = String(r.id);
                      const status = String(r.status || '');
                      return (
                        <tr key={id}>
                          <td>
                            <strong>{String(r.codigo_reserva || id)}</strong>
                            <small>{String(r.canal_venda || 'DIRETO')}</small>
                          </td>
                          <td>{excursionTitleById.get(String(r.id_excursao || '')) || 'Excursão'}</td>
                          <td>{clienteNameById.get(String(r.id_cliente || '')) || 'Cliente'}</td>
                          <td className="tabular-nums">{moneyExact(Number(r.valor_total_liquido || 0))}</td>
                          {canViewFin && (
                            <td className="tabular-nums text-emerald-300">
                              {moneyExact(Number(r.valor_liquido_recebido || 0))}
                            </td>
                          )}
                          {canViewFin && (
                            <td className="tabular-nums">{moneyExact(Number(r.saldo_devedor || 0))}</td>
                          )}
                          <td>{status}</td>
                          <td className="text-right">
                            <Button size="sm" variant="outline" onClick={() => void openReservaDetail(id)}>
                              Detalhes
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state">
                <h3>Nenhuma reserva localizada</h3>
                <p>Emita uma nova pré-reserva escolhendo passageiros diretamente do cadastro central.</p>
              </div>
            )}
          </section>

          {filterExcursionId && (
            <section className="content-band space-y-3">
              <div className="section-heading">
                <div>
                  <h2>Lista de espera da excursão selecionada</h2>
                  <p>Clientes interessados caso haja liberação de assentos.</p>
                </div>
              </div>
              {canWriteReservas && (
                <div className="grid gap-3 md:grid-cols-[1fr_140px_auto] items-end">
                  <PersonPicker
                    clientes={clientes}
                    value={waitlistClienteId}
                    label="Adicionar interessado à fila de espera"
                    onChange={(cid) => setWaitlistClienteId(cid)}
                    onClienteCreated={(novo) => setClientes((prev) => [novo, ...prev])}
                  />
                  <label className="text-xs text-slate-300 space-y-1">
                    <span>Qtd. vagas</span>
                    <input
                      type="number"
                      min={1}
                      className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                      value={waitlistVagas}
                      onChange={(e) => setWaitlistVagas(Number(e.target.value))}
                    />
                  </label>
                  <Button
                    disabled={!waitlistClienteId}
                    onClick={async () => {
                      await odysseyClient.adicionarListaEspera({
                        id_excursao: filterExcursionId,
                        id_cliente: waitlistClienteId,
                        qtd_vagas_desejadas: waitlistVagas,
                      });
                      setWaitlistClienteId('');
                      await loadData();
                    }}
                  >
                    <UserPlus size={14} />
                    Entrar na fila
                  </Button>
                </div>
              )}

              {waitlist.length > 0 ? (
                <div className="space-y-1.5">
                  {waitlist.map((w) => (
                    <div
                      key={String(w.id)}
                      className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs flex items-center justify-between gap-2"
                    >
                      <span>
                        <strong>{clienteNameById.get(String(w.id_cliente || '')) || 'Cliente'}</strong> ·{' '}
                        {String(w.qtd_vagas_desejadas || 1)} vaga(s) · Status: {String(w.status || '')}
                      </span>
                      {canWriteReservas && String(w.status) === 'AGUARDANDO' && (
                        <div className="flex gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await odysseyClient.atualizarListaEspera({
                                id_lista_espera: String(w.id),
                                status: 'NOTIFICADO',
                                notificar: true,
                              });
                              await loadData();
                            }}
                          >
                            Notificar vaga
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await odysseyClient.atualizarListaEspera({
                                id_lista_espera: String(w.id),
                                status: 'DESISTENCIA',
                              });
                              await loadData();
                            }}
                          >
                            Desistência
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">Nenhum interessado na fila de espera.</p>
              )}
            </section>
          )}
        </div>
      )}

      {/* Modal Nova Venda Intermediada */}
      <Dialog open={vendaModalOpen} onOpenChange={setVendaModalOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogTitle>Nova venda intermediada</DialogTitle>
          <DialogDescription>
            Venda de pacotes, aéreos, cruzeiros ou hospedagens de operadoras com geração financeira automática.
          </DialogDescription>
          <form onSubmit={handleSaveVenda} className="space-y-4 mt-2">
            {vendaErr && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                {vendaErr}
              </div>
            )}

            <PersonPicker
              clientes={clientes}
              value={vendaForm.id_cliente_comprador}
              label="Comprador (Cadastro Central) *"
              onChange={(cid) =>
                setVendaForm((f) => ({
                  ...f,
                  id_cliente_comprador: cid,
                  passageiros_ids:
                    cid && !(f.passageiros_ids || []).includes(cid)
                      ? [cid, ...(f.passageiros_ids || [])]
                      : f.passageiros_ids,
                }))
              }
              onClienteCreated={(novo) => setClientes((prev) => [novo, ...prev])}
            />

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-300 space-y-1">
                <span>Preencher de Produto do Catálogo</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.id_produto || ''}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const prod = produtos.find((p) => p.id === pid);
                    setVendaForm((f) => ({
                      ...f,
                      id_produto: pid,
                      ...(prod
                        ? {
                            titulo_pacote: prod.titulo,
                            destino: prod.destino,
                            id_fornecedor_operadora: prod.id_fornecedor_principal || f.id_fornecedor_operadora,
                            valor_venda_bruto: prod.preco_referencia_venda,
                            ...(canViewFin
                              ? { custo_fornecedor: prod.custo_referencia_fornecedor ?? 0 }
                              : {}),
                          }
                        : {}),
                    }));
                  }}
                >
                  <option value="">Venda avulsa / personalizada</option>
                  {produtos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo_produto} — {p.titulo}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Operadora / Fornecedor</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.id_fornecedor_operadora || ''}
                  onChange={(e) =>
                    setVendaForm((f) => ({ ...f, id_fornecedor_operadora: e.target.value }))
                  }
                >
                  <option value="">Selecionar operadora...</option>
                  {fornecedores.map((fn) => (
                    <option key={fn.id} value={fn.id}>
                      {fn.nome_fantasia || fn.razao_social_ou_nome}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Título do pacote / serviço *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.titulo_pacote}
                  onChange={(e) => setVendaForm((f) => ({ ...f, titulo_pacote: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Destino *</span>
                <input
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.destino}
                  onChange={(e) => setVendaForm((f) => ({ ...f, destino: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Data ida</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.data_ida || ''}
                  onChange={(e) => setVendaForm((f) => ({ ...f, data_ida: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Data volta</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.data_volta || ''}
                  onChange={(e) => setVendaForm((f) => ({ ...f, data_volta: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Localizador / Reserva operadora</span>
                <input
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.localizador_fornecedor || ''}
                  onChange={(e) => setVendaForm((f) => ({ ...f, localizador_fornecedor: e.target.value }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Forma de recebimento</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.forma_recebimento_padrao}
                  onChange={(e) => setVendaForm((f) => ({ ...f, forma_recebimento_padrao: e.target.value }))}
                >
                  <option value="PIX">PIX</option>
                  <option value="CARTAO_CREDITO">Cartão de Crédito</option>
                  <option value="BOLETO">Boleto</option>
                  <option value="TRANSFERENCIA">Transferência</option>
                </select>
              </label>

              <label className="text-xs text-slate-300 space-y-1">
                <span>Valor bruto (R$) *</span>
                <CurrencyInput
                  allowEmpty
                  required
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.valor_venda_bruto || ''}
                  onValueChange={(reais) => setVendaForm((f) => ({ ...f, valor_venda_bruto: reais }))}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Desconto (R$)</span>
                <CurrencyInput
                  allowEmpty
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.desconto_valor || ''}
                  onValueChange={(reais) => setVendaForm((f) => ({ ...f, desconto_valor: reais }))}
                />
              </label>
              {canViewFin && (
                <label className="text-xs text-slate-300 space-y-1">
                  <span>Custo fornecedor NET (R$)</span>
                  <CurrencyInput
                    allowEmpty
                    className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                    value={vendaForm.custo_fornecedor || ''}
                    onValueChange={(reais) => setVendaForm((f) => ({ ...f, custo_fornecedor: reais }))}
                  />
                </label>
              )}
              <label className="text-xs text-slate-300 space-y-1">
                <span>Entrada já recebida (R$)</span>
                <CurrencyInput
                  allowEmpty
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                  value={vendaForm.valor_entrada_recebido || ''}
                  onValueChange={(reais) => setVendaForm((f) => ({ ...f, valor_entrada_recebido: reais }))}
                />
              </label>
            </div>

            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs flex justify-between tabular-nums">
              <span>Venda líquida: <strong>{moneyExact(vendaLiqPreview)}</strong></span>
              {canViewFin && (
                <span className="text-emerald-300">
                  Comissão estimada: <strong>{moneyExact(vendaComissaoPreview)}</strong>
                </span>
              )}
            </div>

            <div className="space-y-2 border-t border-white/10 pt-2">
              <div className="flex flex-wrap gap-1.5">
                {(vendaForm.passageiros_ids || []).map((pid) => (
                  <span key={pid} className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[11px]">
                    {clienteNameById.get(pid) || pid}
                    <button
                      type="button"
                      className="text-rose-300 ml-1"
                      onClick={() =>
                        setVendaForm((f) => ({
                          ...f,
                          passageiros_ids: (f.passageiros_ids || []).filter((id) => id !== pid),
                        }))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <PersonPicker
                clientes={clientes}
                value={vendaPaxPicker}
                label="Adicionar viajantes desta venda (Cadastro Central)"
                onChange={(cid) => {
                  if (cid) {
                    setVendaForm((f) => ({
                      ...f,
                      passageiros_ids: (f.passageiros_ids || []).includes(cid)
                        ? f.passageiros_ids
                        : [...(f.passageiros_ids || []), cid],
                      qtd_passageiros: Math.max(
                        1,
                        ((f.passageiros_ids || []).includes(cid)
                          ? (f.passageiros_ids || []).length
                          : (f.passageiros_ids || []).length + 1)
                      ),
                    }));
                  }
                  setVendaPaxPicker('');
                }}
                onClienteCreated={(novo) => setClientes((prev) => [novo, ...prev])}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setVendaModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={savingVenda}>
                {savingVenda && <Loader2 size={14} className="animate-spin" />}
                Registrar venda
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Detalhe Venda Intermediada */}
      <Dialog open={vendaDetailOpen} onOpenChange={setVendaDetailOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogTitle>
            {vendaDetail ? `${vendaDetail.venda.codigo_venda} · ${vendaDetail.venda.titulo_pacote}` : 'Detalhes da venda'}
          </DialogTitle>
          <DialogDescription>
            Status, viajantes vinculados e títulos financeiros de recebimento e repasse.
          </DialogDescription>
          {vendaDetail && (
            <div className="space-y-4 mt-2">
              <div className={`grid ${canViewFin ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1'} gap-2 text-xs`}>
                <div className="rounded-lg border border-white/10 p-2.5">
                  <div className="text-slate-400">Líquido venda</div>
                  <strong className="tabular-nums">{moneyExact(vendaDetail.venda.valor_venda_liquido)}</strong>
                </div>
                {canViewFin && (
                  <div className="rounded-lg border border-white/10 p-2.5">
                    <div className="text-slate-400">Comissão</div>
                    <strong className="text-emerald-300 tabular-nums">
                      {moneyExact(Number(vendaDetail.venda.comissao_agencia_valor ?? 0))}
                    </strong>
                  </div>
                )}
                {canViewFin && (
                  <div className="rounded-lg border border-white/10 p-2.5">
                    <div className="text-slate-400">A receber cliente</div>
                    <strong className="tabular-nums">
                      {moneyExact(Number(vendaDetail.venda.saldo_receber_cliente ?? 0))}
                    </strong>
                  </div>
                )}
                {canViewFin && (
                  <div className="rounded-lg border border-white/10 p-2.5">
                    <div className="text-slate-400">A pagar operadora</div>
                    <strong className="tabular-nums">
                      {moneyExact(Number(vendaDetail.venda.saldo_pagar_fornecedor ?? 0))}
                    </strong>
                  </div>
                )}
              </div>

              {canWriteVendas && vendaDetail.venda.status !== 'CANCELADA' && (
                <div className="flex flex-wrap gap-1.5">
                  {(['CONFIRMADA', 'EMBARCADA', 'CONCLUIDA'] as const).map((st) => (
                    <Button
                      key={st}
                      size="sm"
                      variant={vendaDetail.venda.status === st ? 'default' : 'outline'}
                      onClick={async () => {
                        await odysseyClient.atualizarStatusVendaIntermediada({
                          id_venda: vendaDetail.venda.id,
                          novo_status: st,
                        });
                        setVendaDetail(
                          await odysseyClient.detalharVendaIntermediada(vendaDetail.venda.id)
                        );
                        await loadData();
                      }}
                    >
                      {st}
                    </Button>
                  ))}
                  {canCancelVendas && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={async () => {
                        await odysseyClient.atualizarStatusVendaIntermediada({
                          id_venda: vendaDetail.venda.id,
                          novo_status: 'CANCELADA',
                          motivo: 'Cancelamento via painel comercial',
                        });
                        setVendaDetail(
                          await odysseyClient.detalharVendaIntermediada(vendaDetail.venda.id)
                        );
                        await loadData();
                      }}
                    >
                      Cancelar venda
                    </Button>
                  )}
                </div>
              )}

              {canViewFin && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-200">Títulos financeiros vinculados</div>
                  {vendaDetail.lancamentos.map((l) => (
                    <div key={l.id} className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5 text-xs flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-100">{l.descricao}</div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {l.tipo_movimento} · Previsto {moneyExact(l.valor_previsto)} · Realizado {moneyExact(l.valor_realizado)} · {l.status}
                        </div>
                      </div>
                      {canWriteFin && l.status !== 'LIQUIDADO' && l.status !== 'CANCELADO' && (
                        <Button size="sm" onClick={() => void handleLiquidarTituloVenda(l.id)}>
                          <CheckCircle2 size={13} />
                          Liquidar
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Nova Pré-Reserva de Excursão */}
      <Dialog open={resModalOpen} onOpenChange={setResModalOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogTitle>Nova pré-reserva de excursão</DialogTitle>
          <DialogDescription>
            Reutilize pessoas do cadastro central para selecionar comprador, viajantes, assentos e pontos de embarque.
          </DialogDescription>
          <form onSubmit={handleSubmitPreReserva} className="space-y-4 mt-2">
            {resErr && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                {resErr}
              </div>
            )}

            <label className="text-xs text-slate-300 space-y-1 block">
              <span>Excursão *</span>
              <select
                required
                className="w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                value={resExcursionId}
                onChange={(e) => void loadExcursionForWizard(e.target.value)}
              >
                <option value="">Selecionar excursão...</option>
                {excursoes
                  .filter((e) => e.status !== 'CANCELADA' && e.status !== 'CONCLUIDA')
                  .map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.codigo_excursao} · {ex.titulo} ({ex.data_saida}) — {moneyExact(ex.preco_venda_padrao)}
                    </option>
                  ))}
              </select>
            </label>

            <PersonPicker
              clientes={clientes}
              value={resBuyerId}
              label="Comprador responsável (Cadastro Central) *"
              onChange={(cid) => {
                setResBuyerId(cid);
                if (cid && resTravelers.length === 0) {
                  addPersonToReservationWizard(cid);
                }
              }}
              onClienteCreated={(novo) => setClientes((prev) => [novo, ...prev])}
            />

            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="text-xs font-semibold text-slate-200">
                Passageiros e Assentos ({resTravelers.length})
              </div>
              <PersonPicker
                clientes={clientes}
                value={resPickTravelerId}
                label="Adicionar passageiro do Cadastro Central"
                onChange={(cid) => {
                  if (cid) addPersonToReservationWizard(cid);
                }}
                onClienteCreated={(novo) => {
                  setClientes((prev) => [novo, ...prev]);
                  addPersonToReservationWizard(novo.id);
                }}
              />

              {resTravelers.map((row, idx) => (
                <div
                  key={row.cliente.id}
                  className="rounded-xl border border-white/10 bg-white/[0.02] p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong>{row.cliente.nome_completo}</strong>
                    <button
                      type="button"
                      className="text-rose-300 inline-flex items-center gap-1 text-[11px]"
                      onClick={() =>
                        setResTravelers((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 size={12} />
                      Remover
                    </button>
                  </div>

                  {row.documentoFaltando && (
                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2">
                      <select
                        className="rounded border border-white/10 bg-slate-900 px-2 py-1 text-xs"
                        value={row.documentoTipo}
                        onChange={(e) =>
                          setResTravelers((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, documentoTipo: e.target.value } : it))
                          )
                        }
                      >
                        <option value="CPF">CPF</option>
                        <option value="RG">RG</option>
                        <option value="PASSAPORTE">Passaporte</option>
                        <option value="CERTIDAO_NASCIMENTO">Certidão de Nascimento</option>
                        <option value="SEM_DOCUMENTO">Sem documento</option>
                      </select>
                      <input
                        required={
                          row.documentoTipo !== 'SEM_DOCUMENTO' &&
                          row.documentoTipo !== 'CERTIDAO_NASCIMENTO'
                        }
                        className="col-span-2 rounded border border-white/10 bg-slate-900 px-2 py-1 text-xs"
                        placeholder={
                          row.documentoTipo === 'SEM_DOCUMENTO' ||
                          row.documentoTipo === 'CERTIDAO_NASCIMENTO'
                            ? 'Documento opcional'
                            : 'Documento para manifesto ANTT *'
                        }
                        value={row.documentoNumero}
                        onChange={(e) =>
                          setResTravelers((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, documentoNumero: e.target.value } : it))
                          )
                        }
                      />
                    </div>
                  )}

                  <div className="grid gap-2 sm:grid-cols-4">
                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">Tarifa</span>
                      <select
                        className="w-full rounded border border-white/10 bg-slate-900 px-2 py-1.5 text-xs"
                        value={row.categoriaTarifa}
                        onChange={(e) => {
                          const cat = e.target.value;
                          const ocupa = cat !== 'CRIANCA_COLO';
                          setResTravelers((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? {
                                    ...it,
                                    categoriaTarifa: cat,
                                    ocupaAssento: ocupa,
                                    geraCustoVariavel: cat !== 'CRIANCA_COLO',
                                    valorIndividual:
                                      cat === 'CRIANCA_COLO' || cat === 'CORTESIA'
                                        ? 0
                                        : resExcursionDetail?.excursao.preco_venda_padrao || it.valorIndividual,
                                  }
                                : it
                            )
                          );
                        }}
                      >
                        <option value="ADULTO">Adulto</option>
                        <option value="CRIANCA_PAGANTE">Criança pagante</option>
                        <option value="CRIANCA_COLO">Criança colo</option>
                        <option value="CORTESIA">Cortesia</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">Assento</span>
                      <select
                        disabled={!row.ocupaAssento}
                        className="w-full rounded border border-white/10 bg-slate-900 px-2 py-1.5 text-xs"
                        value={row.idAssento}
                        onChange={(e) =>
                          setResTravelers((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, idAssento: e.target.value } : it))
                          )
                        }
                      >
                        <option value="">{row.ocupaAssento ? 'Selecionar...' : 'Colo'}</option>
                        {availableSeats.map((a) => (
                          <option key={a.id} value={a.id}>
                            Assento {a.numero_assento}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">Embarque</span>
                      <select
                        required
                        className="w-full rounded border border-white/10 bg-slate-900 px-2 py-1.5 text-xs"
                        value={row.idEmbarque}
                        onChange={(e) =>
                          setResTravelers((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, idEmbarque: e.target.value } : it))
                          )
                        }
                      >
                        <option value="">Selecionar...</option>
                        {(resExcursionDetail?.embarques || [])
                          .filter((eb) => eb.status !== 'CANCELADO')
                          .map((eb) => (
                            <option key={eb.id} value={eb.id}>
                              {eb.nome_ponto} ({eb.horario_embarque})
                            </option>
                          ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[11px] text-slate-400">Valor (R$)</span>
                      <CurrencyInput
                        allowEmpty
                        className="w-full rounded border border-white/10 bg-slate-900 px-2 py-1.5 text-xs"
                        value={row.valorIndividual}
                        onValueChange={(reais) =>
                          setResTravelers((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, valorIndividual: reais } : it
                            )
                          )
                        }
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                      <input type="checkbox" checked={row.contaCapacidadeLegal} onChange={(e) => setResTravelers((prev) => prev.map((it, i) => i === idx ? { ...it, contaCapacidadeLegal: e.target.checked } : it))} />
                      Conta na capacidade legal
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                      <input type="checkbox" checked={row.geraCustoVariavel} onChange={(e) => setResTravelers((prev) => prev.map((it, i) => i === idx ? { ...it, geraCustoVariavel: e.target.checked } : it))} />
                      Gera custo variável
                    </label>
                  </div>
                </div>
              ))}
            </div>

            {(() => {
              const seenKeys = new Set<string>();
              const opcoesPasseios: Array<{ id: string; titulo: string; valor_referencia?: number; origem: string }> = [];
              (resExcursionDetail?.servicos || [])
                .filter((s) => s.esta_incluido === false || Boolean(s.id_servico_catalogo))
                .forEach((s) => {
                  if (s.esta_incluido === true) return;
                  const key = String(s.id_servico_catalogo || s.nome_item).trim().toLowerCase();
                  if (!key || seenKeys.has(key)) return;
                  seenKeys.add(key);
                  opcoesPasseios.push({
                    id: String(s.id_servico_catalogo || s.id),
                    titulo: s.nome_item,
                    valor_referencia: Number(s.valor_opcional_referencia || 0) || undefined,
                    origem: 'Excursão',
                  });
                });
              passeiosCatalogo.forEach((p) => {
                const key = p.id.trim().toLowerCase();
                const titleKey = p.titulo.trim().toLowerCase();
                if (seenKeys.has(key) || seenKeys.has(titleKey)) return;
                seenKeys.add(key);
                opcoesPasseios.push({
                  id: p.id,
                  titulo: p.titulo,
                  valor_referencia: p.preco_venda > 0 ? p.preco_venda : undefined,
                  origem: 'Catálogo',
                });
              });
              if (opcoesPasseios.length === 0) return null;
              return (
                <div className="space-y-1.5 border-t border-white/10 pt-3">
                  <div className="text-xs font-semibold text-slate-200">
                    Passeios adicionais opcionais (informativo / referência)
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Registrados nas observações da reserva para consulta; não alteram o valor das parcelas automaticamente.
                  </p>
                  <div className="grid gap-1.5 sm:grid-cols-2 max-h-32 overflow-y-auto rounded-lg border border-white/10 bg-slate-900/60 p-2">
                    {opcoesPasseios.map((op) => {
                      const checked = resPasseiosAdicionais.some((item) => item.id === op.id);
                      return (
                        <label
                          key={op.id}
                          className="flex items-center justify-between gap-2 rounded px-1.5 py-1 hover:bg-white/5 cursor-pointer text-[11px] text-slate-200"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setResPasseiosAdicionais((prev) =>
                                  e.target.checked
                                    ? [
                                        ...prev.filter((item) => item.id !== op.id),
                                        {
                                          id: op.id,
                                          titulo: op.titulo,
                                          ...(op.valor_referencia ? { valor_referencia: op.valor_referencia } : {}),
                                        },
                                      ]
                                    : prev.filter((item) => item.id !== op.id)
                                );
                              }}
                            />
                            <span className="truncate">{op.titulo}</span>
                          </span>
                          {op.valor_referencia ? (
                            <span className="shrink-0 tabular-nums text-sky-300">
                              {moneyExact(op.valor_referencia)}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="grid gap-3 sm:grid-cols-4 border-t border-white/10 pt-3">
              <label className="text-xs text-slate-300 space-y-1">
                <span>Canal</span>
                <select
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
                  value={resCanal}
                  onChange={(e) => setResCanal(e.target.value)}
                >
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="BALCAO">Presencial</option>
                  <option value="INSTAGRAM">Instagram</option>
                </select>
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Desconto (R$)</span>
                <CurrencyInput
                  allowEmpty
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
                  value={resDesconto || ''}
                  onValueChange={(reais) => setResDesconto(reais)}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Sinal previsto (R$)</span>
                <CurrencyInput
                  allowEmpty
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
                  value={resSinalValor || ''}
                  onValueChange={(reais) => setResSinalValor(reais)}
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Vencimento sinal</span>
                <input
                  type="date"
                  className="w-full rounded-lg border border-white/10 bg-slate-900 px-2.5 py-2 text-xs text-slate-100"
                  value={resSinalDue}
                  onChange={(e) => setResSinalDue(e.target.value)}
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setResModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={resSaving}>
                {resSaving && <Loader2 size={14} className="animate-spin" />}
                Confirmar pré-reserva
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Detalhe Reserva Excursão */}
      <Dialog open={reservaDetailOpen} onOpenChange={setReservaDetailOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogTitle>Detalhes da reserva</DialogTitle>
          <DialogDescription>
            Passageiros vinculados, pagamentos, check-in e cancelamento controlado.
          </DialogDescription>
          {reservaDetail && (
            <div className="space-y-4 mt-2 text-xs">
              {(() => {
                const res = (reservaDetail.reserva || {}) as Record<string, unknown>;
                const paxList = (reservaDetail.passageiros || []) as Array<Record<string, unknown>>;
                const idRes = String(res.id || '');
                const statusRes = String(res.status || '');
                return (
                  <>
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 flex flex-wrap justify-between gap-2">
                      <div>
                        <strong className="text-sm text-slate-100">{String(res.codigo_reserva || idRes)}</strong>
                        <div className="text-slate-400">
                          Status: <strong className="text-sky-300">{statusRes}</strong>
                          {canViewFin && (
                            <>
                              {' '}
                              · Saldo pendente:{' '}
                              <strong className="tabular-nums">{moneyExact(Number(res.saldo_devedor || 0))}</strong>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {canWriteFin && statusRes !== 'CANCELADA' && statusRes !== 'EXPIRADA' && (
                          <Button
                            size="sm"
                            onClick={() => {
                              setPayResId(idRes);
                              setPayAmount(Number(res.saldo_devedor || 0));
                            }}
                          >
                            Registrar pagamento
                          </Button>
                        )}
                        {canCancelReservas && statusRes !== 'CANCELADA' && statusRes !== 'EXPIRADA' && (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={async () => {
                              await odysseyClient.cancelarReserva({
                                id_reserva: idRes,
                                regra_cancelamento_aplicada: 'REEMBOLSO_INTEGRAL',
                                motivo_cancelamento: 'Cancelamento operacional',
                              });
                              await openReservaDetail(idRes);
                              await loadData();
                              onExcursionsChanged?.();
                            }}
                          >
                            Cancelar reserva
                          </Button>
                        )}
                      </div>
                    </div>

                    {payResId === idRes && (
                      <form onSubmit={handleRegistrarPagamentoReserva} className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 flex flex-wrap gap-2 items-end">
                        <label className="space-y-1">
                          <span>Valor recebido (R$)</span>
                          <CurrencyInput
                            required
                            className="rounded border border-white/10 bg-slate-900 px-2.5 py-1.5"
                            value={payAmount}
                            onValueChange={(reais) => setPayAmount(reais)}
                          />
                        </label>
                        <label className="space-y-1">
                          <span>Forma</span>
                          <select
                            className="rounded border border-white/10 bg-slate-900 px-2.5 py-1.5"
                            value={payForma}
                            onChange={(e) => setPayForma(e.target.value)}
                          >
                            <option value="PIX">PIX</option>
                            <option value="CARTAO_CREDITO">Cartão de Crédito</option>
                            <option value="BOLETO">Boleto</option>
                            <option value="DINHEIRO">Dinheiro</option>
                          </select>
                        </label>
                        <Button type="submit" size="sm">Confirmar recebimento</Button>
                      </form>
                    )}

                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-200">Passageiros da reserva ({paxList.length})</div>
                      {paxList.map((rp) => {
                        const rpId = String(rp.id);
                        const paxObj = passageiros.find((p) => p.id === rp.id_passageiro);
                        return (
                          <div key={rpId} className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 flex items-center justify-between">
                            <span>
                              <strong>{paxObj?.nome_completo || String(rp.id_passageiro)}</strong> ·{' '}
                              {String(rp.categoria_tarifa || 'ADULTO')} · Status: {String(rp.status || '')}
                            </span>
                            <span className="tabular-nums">{moneyExact(Number(rp.valor_individual || 0))}</span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
