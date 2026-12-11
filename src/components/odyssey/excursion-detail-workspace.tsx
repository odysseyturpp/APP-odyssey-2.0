import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Armchair,
  Ban,
  Bus,
  Calculator,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  ShieldAlert,
  Ticket,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { moneyExact } from '../../lib/odyssey/data';
import {
  formatCurrencyBrl,
  formatDateBr,
  formatStatusExcursao,
  getAllowedNextStatuses,
  getExcursionVisualStatus,
  MODALIDADE_LABELS,
} from '../../lib/odyssey/excursions';
import { fromCentavos, parsePtBrNumber, toCentavos } from '../../lib/odyssey/money';
import {
  calcularViabilidadeExcursao,
  type ModoPrecificacao,
} from '../../lib/odyssey/pricing';
import {
  buildExcursionWhatsAppMessage,
  buildWhatsAppShareUrl,
  type WhatsAppAudienceMode,
} from '../../lib/odyssey/whatsappMessage';
import { hasPermission, type OdysseyClient } from '../../services/odysseyClient';
import type {
  AssentoExcursaoRegistro,
  AuthUsuario,
  ClienteRegistro,
  CustoGrupoCategoria,
  ExcursaoDetalheResponse,
  ExcursaoRegistro,
  FornecedorRegistro,
  ManifestoAnttResponse,
  PasseioCatalogoRegistro,
  PontoEmbarqueRegistro,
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

export interface ExcursionDetailWorkspaceProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loading: boolean;
  error: string | null;
  detailData: ExcursaoDetalheResponse | null;
  user: AuthUsuario;
  client: OdysseyClient;
  boardingPoints: PontoEmbarqueRegistro[];
  suppliers: FornecedorRegistro[];
  onRefreshDetail: (idExcursao: string) => Promise<void>;
  onExcursionsMutated: () => Promise<void>;
  onRequestEdit: (idExcursao: string) => void;
  onRequestCancel: (excursao: ExcursaoRegistro) => void;
  onNavigateToReservations?: (excursionId: string) => void;
  onFeedback: (message: string) => void;
}

type DetailTab = 'visao' | 'roteiro' | 'assentos' | 'reservas' | 'custos';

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

export function ExcursionDetailWorkspace({
  open,
  onOpenChange,
  loading,
  error,
  detailData,
  user,
  client,
  boardingPoints,
  suppliers,
  onRefreshDetail,
  onExcursionsMutated,
  onRequestEdit,
  onRequestCancel,
  onNavigateToReservations,
  onFeedback,
}: ExcursionDetailWorkspaceProps) {
  const canWriteExc = hasPermission(user, 'excursoes:escrever');
  const canConclude = hasPermission(user, 'excursoes:concluir');
  const canReadReservas = hasPermission(user, 'reservas:ler');
  const canWriteReservas = hasPermission(user, 'reservas:escrever');
  const canReadFullDoc = hasPermission(user, 'passageiros:documento_completo');
  const canReadFin = hasPermission(user, 'financeiro:ler');
  const canWriteDesp = hasPermission(user, 'financeiro:despesas');
  const canSimulacoes = hasPermission(user, 'simulacoes:escrever');

  const [tab, setTab] = useState<DetailTab>('visao');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Roteiro form
  const [rotDia, setRotDia] = useState('1');
  const [rotHoraInicio, setRotHoraInicio] = useState('08:00');
  const [rotHoraFim, setRotHoraFim] = useState('');
  const [rotTipo, setRotTipo] = useState('PASSEIO');
  const [rotTitulo, setRotTitulo] = useState('');
  const [rotLocal, setRotLocal] = useState('');
  const [rotOrientacao, setRotOrientacao] = useState('');

  // Servico form & catalogo de passeios
  const [srvCategoria, setSrvCategoria] = useState('Transporte');
  const [srvNome, setSrvNome] = useState('');
  const [srvIncluido, setSrvIncluido] = useState(true);
  const [srvValorOpc, setSrvValorOpc] = useState('0');
  const [srvObs, setSrvObs] = useState('');
  const [catalogPasseios, setCatalogPasseios] = useState<PasseioCatalogoRegistro[]>([]);
  const [catPasseioId, setCatPasseioId] = useState('');
  const [catPasseioIncluido, setCatPasseioIncluido] = useState(true);
  const [catPasseioValor, setCatPasseioValor] = useState('');

  // Embarque add
  const [embPontoId, setEmbPontoId] = useState('');
  const [embHora, setEmbHora] = useState('06:00');
  const [embTolerancia, setEmbTolerancia] = useState('15');
  const [embInstrucoes, setEmbInstrucoes] = useState('');

  // Seat blocking panel
  const [selectedSeat, setSelectedSeat] = useState<AssentoExcursaoRegistro | null>(null);
  const [seatBlockType, setSeatBlockType] = useState('TRIPULACAO_GUIA');
  const [seatBlockReason, setSeatBlockReason] = useState('');

  // Waitlist & Manifesto
  const [waitlist, setWaitlist] = useState<Array<Record<string, unknown>>>([]);
  const [waitlistLoading, setWaitlistLoading] = useState(false);
  const [clientesCatalog, setClientesCatalog] = useState<ClienteRegistro[]>([]);
  const [waitClienteId, setWaitClienteId] = useState('');
  const [waitQtd, setWaitQtd] = useState('1');
  const [waitObs, setWaitObs] = useState('');

  const [manifestoOpen, setManifestoOpen] = useState(false);
  const [manifestoData, setManifestoData] = useState<ManifestoAnttResponse | null>(null);
  const [manifestoLoading, setManifestoLoading] = useState(false);

  // Cost & Simulation forms
  const [custoEditId, setCustoEditId] = useState<string | null>(null);
  const [custoGrupo, setCustoGrupo] = useState<CustoGrupoCategoria>('TRANSPORTE');
  const [custoCombustivelIncluso, setCustoCombustivelIncluso] = useState(false);
  const [custoPessoas, setCustoPessoas] = useState('2');
  const [custoNoites, setCustoNoites] = useState('1');
  const [custoCategoria, setCustoCategoria] = useState('Transporte');
  const [custoDescricao, setCustoDescricao] = useState('');
  const [custoTipo, setCustoTipo] = useState<'FIXO' | 'VARIAVEL_PASSAGEIRO'>('FIXO');
  const [custoFornecedorId, setCustoFornecedorId] = useState('');
  const [custoValor, setCustoValor] = useState('');
  const [custoFator, setCustoFator] = useState('1');
  const [custoValorRealizado, setCustoValorRealizado] = useState('');
  const [custoEtapa, setCustoEtapa] = useState<'PREVISTO' | 'CONTRATADO' | 'INCORRIDO'>('PREVISTO');
  const [custoValorContratado, setCustoValorContratado] = useState('');

  // Calculadora de Viabilidade e Precificacao
  const [calcOcupacao, setCalcOcupacao] = useState('30');
  const [calcMetaMinima, setCalcMetaMinima] = useState('15');
  const [calcModo, setCalcModo] = useState<ModoPrecificacao>('MARKUP');
  const [calcTaxa, setCalcTaxa] = useState('20');
  const [calcFixoReais, setCalcFixoReais] = useState(0);
  const [calcVarReais, setCalcVarReais] = useState(0);

  const [simNome, setSimNome] = useState('');
  const [simOcupacao, setSimOcupacao] = useState('30');
  const [simPreco, setSimPreco] = useState('');

  // Gerador WhatsApp
  const [wppOpen, setWppOpen] = useState(false);
  const [wppModo, setWppModo] = useState<WhatsAppAudienceMode>('GRUPO');
  const [wppText, setWppText] = useState('');
  const [wppCopied, setWppCopied] = useState(false);

  const excId = detailData?.excursao.id || null;

  useEffect(() => {
    if (!open) {
      setTab('visao');
      setActionError(null);
      setSelectedSeat(null);
      setManifestoOpen(false);
      setManifestoData(null);
      setWppOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (detailData?.excursao) {
      const cap = Number(detailData.excursao.capacidade_legal_passageiros || 40);
      const basePlan = Number(detailData.excursao.qtd_base_planejada || cap || 20);
      const minViab = Number(detailData.excursao.qtd_minima_viabilidade || basePlan || 1);
      setSimPreco(String(detailData.excursao.preco_venda_padrao || 0));
      setSimOcupacao(String(basePlan));
      setCalcOcupacao(String(basePlan));
      setCalcMetaMinima(String(Math.min(cap, Math.max(1, minViab))));
      setCalcFixoReais(Number(detailData.painel_financeiro?.custo_fixo_previsto || 0));
      setCalcVarReais(Number(detailData.painel_financeiro?.custo_variavel_unitario || 0));
    }
  }, [
    detailData?.excursao,
    detailData?.painel_financeiro?.custo_fixo_previsto,
    detailData?.painel_financeiro?.custo_variavel_unitario,
  ]);

  useEffect(() => {
    if (!open) return;
    if (!hasPermission(user, 'produtos:ler') && !hasPermission(user, 'excursoes:ler')) return;
    let active = true;
    void client
      .listarPasseios()
      .then((rows) => {
        if (!active) return;
        setCatalogPasseios(
          Array.isArray(rows) ? rows.filter((p) => p.status === 'ATIVO') : []
        );
      })
      .catch(() => {
        // Silencioso: catalogo de passeios e auxiliar nesta tela
      });
    return () => {
      active = false;
    };
  }, [open, user, client]);

  const loadWaitlist = async (id: string) => {
    if (!canReadReservas) return;
    setWaitlistLoading(true);
    try {
      const [rows, cliRows] = await Promise.all([
        client.listarListaEspera(id),
        clientesCatalog.length === 0 && hasPermission(user, 'clientes:ler')
          ? client.listarClientesDetalhado()
          : Promise.resolve(clientesCatalog),
      ]);
      setWaitlist(Array.isArray(rows) ? rows : []);
      if (Array.isArray(cliRows) && cliRows.length > 0 && clientesCatalog.length === 0) {
        setClientesCatalog(cliRows);
      }
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Erro ao carregar lista de espera.');
    } finally {
      setWaitlistLoading(false);
    }
  };

  useEffect(() => {
    if (open && excId && tab === 'reservas') {
      void loadWaitlist(excId);
    }
  }, [open, excId, tab]);

  const occupiedSeatNumbers = useMemo(() => {
    const map = new Map<string, { nome: string; codigo: string; checkin: boolean }>();
    (detailData?.passageiros || []).forEach((px) => {
      if (px.status === 'CANCELADO' || px.status === 'NO_SHOW') return;
      if (px.ocupa_assento && px.numero_assento && px.numero_assento !== 'COLO') {
        map.set(String(px.numero_assento), {
          nome: px.nome_completo || 'Passageiro',
          codigo: px.codigo_reserva,
          checkin: Boolean(px.checkin_realizado),
        });
      }
    });
    return map;
  }, [detailData?.passageiros]);

  const freeSeats = useMemo(() => {
    return (detailData?.assentos || []).filter(
      (a) =>
        a.status_configuracao !== 'BLOQUEADO' &&
        !occupiedSeatNumbers.has(String(a.numero_assento))
    );
  }, [detailData?.assentos, occupiedSeatNumbers]);

  const availableBoardingPoints = useMemo(() => {
    const usedIds = new Set(
      (detailData?.embarques || [])
        .filter((e) => e.status !== 'CANCELADO')
        .map((e) => e.id_ponto_embarque)
    );
    return boardingPoints.filter((bp) => bp.status !== 'INATIVO' && !usedIds.has(bp.id));
  }, [boardingPoints, detailData?.embarques]);

  const handleStatusChange = async (novoStatus: string) => {
    if (!detailData || !canWriteExc) return;
    setBusyAction(`status-${novoStatus}`);
    setActionError(null);
    try {
      await client.atualizarStatusExcursao({
        id_excursao: detailData.excursao.id,
        novo_status: novoStatus,
        motivo: `Atualização operacional para ${formatStatusExcursao(novoStatus)}`,
      });
      await onRefreshDetail(detailData.excursao.id);
      await onExcursionsMutated();
      onFeedback(`Status alterado para ${formatStatusExcursao(novoStatus)}.`);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Falha ao atualizar status.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddRoteiro = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailData || !canWriteExc || !rotTitulo.trim()) return;
    setBusyAction('add-roteiro');
    setActionError(null);
    try {
      await client.salvarRoteiroExcursao({
        id_excursao: detailData.excursao.id,
        itens: [
          {
            dia_numero: Math.max(1, Number(rotDia || 1)),
            hora_inicio: rotHoraInicio,
            hora_fim: rotHoraFim,
            ordem_no_dia: (detailData.roteiro?.length || 0) + 1,
            tipo_bloco: rotTipo,
            titulo_atividade: rotTitulo.trim(),
            local_ou_estabelecimento: rotLocal.trim(),
            orientacoes_passageiros: rotOrientacao.trim(),
          },
        ],
      });
      setRotTitulo('');
      setRotLocal('');
      setRotOrientacao('');
      await onRefreshDetail(detailData.excursao.id);
      onFeedback('Atividade adicionada ao roteiro.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao salvar atividade do roteiro.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteRoteiro = async (itemId: string) => {
    if (!detailData || !canWriteExc) return;
    setBusyAction(`del-rot-${itemId}`);
    setActionError(null);
    try {
      await client.salvarRoteiroExcursao({
        id_excursao: detailData.excursao.id,
        itens: [{ id: itemId, excluir: true }],
      });
      await onRefreshDetail(detailData.excursao.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao remover item do roteiro.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddServico = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailData || !canWriteExc || !srvNome.trim()) return;
    setBusyAction('add-srv');
    setActionError(null);
    try {
      await client.salvarServicosExcursao({
        id_excursao: detailData.excursao.id,
        itens: [
          {
            categoria_servico: srvCategoria,
            nome_item: srvNome.trim(),
            esta_incluido: srvIncluido,
            valor_opcional_referencia: srvIncluido ? 0 : parsePtBrNumber(srvValorOpc),
            ordem_exibicao: (detailData.servicos?.length || 0) + 1,
            observacoes: srvObs.trim(),
          },
        ],
      });
      setSrvNome('');
      setSrvValorOpc('');
      setSrvObs('');
      await onRefreshDetail(detailData.excursao.id);
      onFeedback('Serviço adicionado à excursão.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao salvar serviço.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportCatalogPasseio = async () => {
    if (!detailData || !canWriteExc || !catPasseioId) return;
    const passeio = catalogPasseios.find((p) => p.id === catPasseioId);
    if (!passeio) return;
    setBusyAction('import-passeio');
    setActionError(null);
    try {
      const obsParts = [
        passeio.destino ? `${passeio.destino}${passeio.uf ? `/${passeio.uf}` : ''}` : '',
        passeio.duracao_horas ? `${passeio.duracao_horas}h` : '',
        passeio.inclui_transporte ? 'Transporte local incluso' : '',
      ].filter(Boolean);
      await client.salvarServicosExcursao({
        id_excursao: detailData.excursao.id,
        itens: [
          {
            id_servico_catalogo: passeio.id,
            categoria_servico: passeio.categoria || 'Passeios',
            nome_item: passeio.titulo,
            esta_incluido: catPasseioIncluido,
            valor_opcional_referencia: catPasseioIncluido
              ? 0
              : parsePtBrNumber(catPasseioValor) || Number(passeio.preco_venda || 0),
            ordem_exibicao: (detailData.servicos?.length || 0) + 1,
            observacoes: obsParts.join(' · '),
          },
        ],
      });
      setCatPasseioId('');
      setCatPasseioValor('');
      await onRefreshDetail(detailData.excursao.id);
      onFeedback(`Passeio "${passeio.titulo}" vinculado à excursão.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao importar passeio.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteServico = async (srvId: string) => {
    if (!detailData || !canWriteExc) return;
    setBusyAction(`del-srv-${srvId}`);
    setActionError(null);
    try {
      await client.salvarServicosExcursao({
        id_excursao: detailData.excursao.id,
        itens: [{ id: srvId, excluir: true }],
      });
      await onRefreshDetail(detailData.excursao.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao remover serviço.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleSeatBlock = async (
    assento: AssentoExcursaoRegistro,
    statusConfig: 'LIBERADO' | 'BLOQUEADO'
  ) => {
    if (!detailData || !canWriteExc) return;
    setBusyAction(`seat-${assento.id}`);
    setActionError(null);
    try {
      await client.bloquearAssento({
        id_assento: assento.id,
        status_configuracao: statusConfig,
        tipo_bloqueio: statusConfig === 'BLOQUEADO' ? seatBlockType : undefined,
        motivo_bloqueio:
          statusConfig === 'BLOQUEADO'
            ? seatBlockReason.trim() || 'Bloqueio operacional'
            : undefined,
      });
      setSelectedSeat(null);
      setSeatBlockReason('');
      await onRefreshDetail(detailData.excursao.id);
      await onExcursionsMutated();
      onFeedback(
        statusConfig === 'BLOQUEADO'
          ? `Assento ${assento.numero_assento} bloqueado.`
          : `Assento ${assento.numero_assento} liberado para venda.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao atualizar assento.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddEmbarque = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailData || !canWriteExc || !embPontoId) return;
    setBusyAction('add-emb');
    setActionError(null);
    try {
      const nextOrdem =
        (detailData.embarques || []).reduce(
          (max, item) => Math.max(max, Number(item.ordem_parada || 0)),
          0
        ) + 1;
      await client.salvarEmbarquesExcursao({
        id_excursao: detailData.excursao.id,
        itens: [
          {
            id_ponto_embarque: embPontoId,
            ordem_parada: nextOrdem,
            horario_embarque: embHora || '06:00',
            tolerancia_minutos: Number(embTolerancia || 15),
            instrucoes_especificas: embInstrucoes.trim(),
          },
        ],
      });
      setEmbPontoId('');
      setEmbInstrucoes('');
      await onRefreshDetail(detailData.excursao.id);
      await onExcursionsMutated();
      onFeedback('Ponto de embarque vinculado à excursão.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao vincular embarque.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveEmbarque = async (ebId: string) => {
    if (!detailData || !canWriteExc) return;
    setBusyAction(`del-emb-${ebId}`);
    setActionError(null);
    try {
      await client.salvarEmbarquesExcursao({
        id_excursao: detailData.excursao.id,
        itens: [{ id: ebId, excluir: true }],
      });
      await onRefreshDetail(detailData.excursao.id);
      await onExcursionsMutated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao remover ponto de embarque.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckin = async (idReservaPassageiro: string, currentVal: boolean) => {
    if (!detailData || !canWriteReservas) return;
    setBusyAction(`checkin-${idReservaPassageiro}`);
    setActionError(null);
    try {
      await client.realizarCheckin({
        id_reserva_passageiro: idReservaPassageiro,
        realizado: !currentVal,
      });
      await onRefreshDetail(detailData.excursao.id);
      onFeedback(!currentVal ? 'Check-in registrado.' : 'Check-in desfeito.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao registrar check-in.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSwapSeat = async (idReservaPassageiro: string, idNovoAssento: string) => {
    if (!detailData || !canWriteReservas || !idNovoAssento) return;
    setBusyAction(`swap-${idReservaPassageiro}`);
    setActionError(null);
    try {
      await client.trocarAssento({
        id_reserva_passageiro: idReservaPassageiro,
        id_novo_assento: idNovoAssento,
        motivo: 'Alteração operacional no mapa de assentos',
      });
      await onRefreshDetail(detailData.excursao.id);
      onFeedback('Assento do passageiro atualizado.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao trocar assento.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenManifesto = async () => {
    if (!detailData) return;
    setManifestoLoading(true);
    setActionError(null);
    try {
      const data = await client.gerarManifestoAnttDetalhado(detailData.excursao.id);
      setManifestoData(data);
      setManifestoOpen(true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao gerar manifesto ANTT.');
    } finally {
      setManifestoLoading(false);
    }
  };

  const handleAddWaitlist = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailData || !waitClienteId) return;
    setBusyAction('add-wait');
    setActionError(null);
    try {
      await client.adicionarListaEspera({
        id_excursao: detailData.excursao.id,
        id_cliente: waitClienteId,
        qtd_vagas_desejadas: Math.max(1, Number(waitQtd || 1)),
        observacoes: waitObs.trim(),
      });
      setWaitClienteId('');
      setWaitQtd('1');
      setWaitObs('');
      await loadWaitlist(detailData.excursao.id);
      onFeedback('Cliente adicionado à lista de espera.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao adicionar à lista de espera.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleWaitStatus = async (
    idEspera: string,
    status: 'NOTIFICADO' | 'CONVERTIDA' | 'DESISTENCIA'
  ) => {
    if (!detailData) return;
    setBusyAction(`wait-${idEspera}`);
    setActionError(null);
    try {
      await client.atualizarListaEspera({
        id_lista_espera: idEspera,
        status,
        notificar: status === 'NOTIFICADO',
      });
      await loadWaitlist(detailData.excursao.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao atualizar lista de espera.');
    } finally {
      setBusyAction(null);
    }
  };

  const custosAtivos = useMemo(() => {
    return (detailData?.custos || []).filter(
      (c) => String(c.status || 'ATIVO') !== 'CANCELADO' && String(c.status || 'ATIVO') !== 'INATIVO'
    );
  }, [detailData?.custos]);

  const transporteTemCombustivelIncluso = useMemo(() => {
    return custosAtivos.some(
      (c) =>
        String(c.grupo_categoria || '') === 'TRANSPORTE' &&
        Boolean(c.combustivel_incluso) &&
        String(c.id || '') !== custoEditId
    );
  }, [custosAtivos, custoEditId]);

  const totaisCustosResumo = useMemo(() => {
    let previsto = 0;
    let realizado = 0;
    const porGrupo: Record<
      CustoGrupoCategoria,
      { previsto: number; realizado: number; itens: Array<Record<string, unknown>> }
    > = {
      TRANSPORTE: { previsto: 0, realizado: 0, itens: [] },
      MOTORISTA_EQUIPE: { previsto: 0, realizado: 0, itens: [] },
      PERNOITE_ALIMENTACAO_EQUIPE: { previsto: 0, realizado: 0, itens: [] },
      OUTROS: { previsto: 0, realizado: 0, itens: [] },
    };

    custosAtivos.forEach((c) => {
      const grpRaw = String(c.grupo_categoria || 'OUTROS').toUpperCase();
      const grp: CustoGrupoCategoria =
        grpRaw === 'TRANSPORTE' ||
        grpRaw === 'MOTORISTA_EQUIPE' ||
        grpRaw === 'PERNOITE_ALIMENTACAO_EQUIPE'
          ? grpRaw
          : 'OUTROS';
      const itemPrev =
        Number(c.valor_total_previsto ?? 0) ||
        Number(c.valor_unitario_previsto || 0) * Number(c.fator_quantidade || 1);
      const itemReal = Number(c.valor_realizado || 0);
      previsto += itemPrev;
      realizado += itemReal;
      porGrupo[grp].previsto += itemPrev;
      porGrupo[grp].realizado += itemReal;
      porGrupo[grp].itens.push(c);
    });

    return { previsto, realizado, porGrupo };
  }, [custosAtivos]);

  const calcResult = useMemo(() => {
    const cap = Number(detailData?.excursao.capacidade_legal_passageiros || 40);
    const precoCent = toCentavos(detailData?.excursao.preco_venda_padrao || 0);
    return calcularViabilidadeExcursao({
      custosFixosCent: toCentavos(calcFixoReais),
      custoVariavelUnitarioCent: toCentavos(calcVarReais),
      precoAtualCent: precoCent,
      capacidadeTotal: cap,
      metaMinima: Number(calcMetaMinima || 1),
      ocupacaoSimulada: Number(calcOcupacao || 0),
      modo: calcModo,
      taxaPercent: parsePtBrNumber(calcTaxa),
    });
  }, [
    detailData?.excursao.capacidade_legal_passageiros,
    detailData?.excursao.preco_venda_padrao,
    calcFixoReais,
    calcVarReais,
    calcMetaMinima,
    calcOcupacao,
    calcModo,
    calcTaxa,
  ]);

  const resetCustoForm = () => {
    setCustoEditId(null);
    setCustoGrupo('TRANSPORTE');
    setCustoCombustivelIncluso(false);
    setCustoPessoas('2');
    setCustoNoites('1');
    setCustoCategoria('Transporte');
    setCustoDescricao('');
    setCustoTipo('FIXO');
    setCustoFornecedorId('');
    setCustoValor('');
    setCustoFator('1');
    setCustoValorRealizado('');
    setCustoEtapa('PREVISTO');
    setCustoValorContratado('');
  };

  const handleAddCost = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailData || !canWriteDesp) return;
    const val = parsePtBrNumber(custoValor);
    if (!custoDescricao.trim() || !Number.isFinite(val) || val < 0) {
      setActionError('Informe descrição e valor unitário previsto válido.');
      return;
    }

    const pessoasInformadas = Number(custoPessoas);
    const noitesInformadas = Number(custoNoites);
    const fatorInformado = Number(custoFator);
    const realizadoInformado = custoValorRealizado.trim()
      ? parsePtBrNumber(custoValorRealizado)
      : 0;
    const contratadoInformado = custoValorContratado.trim()
      ? parsePtBrNumber(custoValorContratado)
      : undefined;

    if (
      custoGrupo === 'PERNOITE_ALIMENTACAO_EQUIPE' &&
      (!Number.isSafeInteger(pessoasInformadas) ||
        pessoasInformadas < 1 ||
        !Number.isSafeInteger(noitesInformadas) ||
        noitesInformadas < 1)
    ) {
      setActionError('Quantidade de pessoas e noites deve ser informada em números inteiros maiores que zero.');
      return;
    }
    if (
      custoGrupo !== 'PERNOITE_ALIMENTACAO_EQUIPE' &&
      (!Number.isFinite(fatorInformado) || fatorInformado <= 0)
    ) {
      setActionError('Informe um fator de quantidade válido, maior que zero.');
      return;
    }
    if (custoEtapa === 'CONTRATADO' && (!Number.isFinite(contratadoInformado) || Number(contratadoInformado) < 0)) {
      setActionError('Informe o valor contratado para avançar a etapa do custo.');
      return;
    }
    if (contratadoInformado !== undefined && (!Number.isFinite(contratadoInformado) || contratadoInformado < 0)) {
      setActionError('O valor contratado deve ser maior ou igual a zero.');
      return;
    }
    if (!Number.isFinite(realizadoInformado) || realizadoInformado < 0) {
      setActionError('O valor realizado deve ser maior ou igual a zero.');
      return;
    }
    if (
      transporteTemCombustivelIncluso &&
      custoGrupo !== 'TRANSPORTE' &&
      (custoCategoria.toLowerCase().includes('combust') ||
        custoDescricao.toLowerCase().includes('combust'))
    ) {
      setActionError(
        'O custo de Transporte já está marcado como "Combustível já incluso". Desmarque essa opção no item de transporte antes de lançar combustível separado.'
      );
      return;
    }

    const pessoasNum = pessoasInformadas;
    const noitesNum = noitesInformadas;
    const fatorFinal =
      custoGrupo === 'PERNOITE_ALIMENTACAO_EQUIPE'
        ? pessoasNum * noitesNum
        : fatorInformado;
    const realizadoNum = realizadoInformado;

    setBusyAction('add-cost');
    setActionError(null);
    try {
      await client.salvarCustoExcursao({
        ...(custoEditId ? { id: custoEditId } : {}),
        id_excursao: detailData.excursao.id,
        id_fornecedor: custoFornecedorId || undefined,
        grupo_categoria: custoGrupo,
        ...(custoGrupo === 'TRANSPORTE'
          ? { combustivel_incluso: custoCombustivelIncluso }
          : {}),
        ...(custoGrupo === 'PERNOITE_ALIMENTACAO_EQUIPE'
          ? { qtd_pessoas: pessoasNum, qtd_noites: noitesNum }
          : {}),
        categoria: custoCategoria,
        descricao: custoDescricao.trim(),
        tipo_custo: custoTipo,
        valor_unitario_previsto: val,
        fator_quantidade: fatorFinal,
        ...(custoValorRealizado.trim() ? { valor_realizado: realizadoInformado } : {}),
        etapa_custo: custoEtapa,
        ...(contratadoInformado !== undefined ? { valor_contratado: contratadoInformado } : {}),
      });
      resetCustoForm();
      await onRefreshDetail(detailData.excursao.id);
      onFeedback(
        custoEditId
          ? 'Custo operacional atualizado e ponto de equilíbrio recalculado.'
          : 'Custo previsto registrado e ponto de equilíbrio recalculado.'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao salvar custo.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInactivateCost = async (c: Record<string, unknown>) => {
    if (!detailData || !canWriteDesp || !c.id) return;
    setBusyAction(`del-cost-${String(c.id)}`);
    setActionError(null);
    try {
      await client.salvarCustoExcursao({
        id: String(c.id),
        id_excursao: detailData.excursao.id,
        id_fornecedor: c.id_fornecedor ? String(c.id_fornecedor) : undefined,
        grupo_categoria: String(c.grupo_categoria || 'OUTROS'),
        categoria: String(c.categoria || 'Outros'),
        descricao: String(c.descricao || 'Custo removido'),
        tipo_custo:
          String(c.tipo_custo) === 'VARIAVEL_PASSAGEIRO' ? 'VARIAVEL_PASSAGEIRO' : 'FIXO',
        valor_unitario_previsto: Number(c.valor_unitario_previsto || 0),
        fator_quantidade: Number(c.fator_quantidade || 1),
        valor_realizado: Number(c.valor_realizado || 0),
        status: 'CANCELADO',
        motivo: 'Remoção de custo planejado na revisão orçamentária',
      });
      if (custoEditId === String(c.id)) resetCustoForm();
      await onRefreshDetail(detailData.excursao.id);
      onFeedback('Item de custo removido do orçamento.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao remover custo.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyCalculatorPrice = async () => {
    if (!detailData || !canWriteExc || calcResult.erroCalculo) return;
    const novoPreco = fromCentavos(calcResult.precoSugeridoCent);
    const metaMin = Math.max(1, Math.round(Number(calcMetaMinima || 1)));
    setBusyAction('apply-price');
    setActionError(null);
    try {
      await client.atualizarExcursao({
        id_excursao: detailData.excursao.id,
        preco_venda_padrao: novoPreco,
        qtd_minima_viabilidade: metaMin,
        motivo: `Atualização de preço via calculadora (${calcModo} ${calcTaxa}%)`,
      });
      await onRefreshDetail(detailData.excursao.id);
      await onExcursionsMutated();
      onFeedback(`Preço padrão atualizado para ${moneyExact(novoPreco)} nesta excursão.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao aplicar preço na excursão.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCalculatorScenario = async () => {
    if (!detailData || !canSimulacoes) return;
    const pax = Number(calcOcupacao);
    const capacidade = Number(detailData.excursao.capacidade_legal_passageiros || 0);
    if (!Number.isSafeInteger(pax) || pax < 1 || pax > capacidade) {
      setActionError(`A ocupação da calculadora deve ser um número inteiro entre 1 e ${capacidade} passageiros.`);
      return;
    }
    if (calcResult.erroCalculo) {
      setActionError(calcResult.erroCalculo);
      return;
    }
    const precoUsado =
      calcResult.precoSugeridoCent > 0
        ? fromCentavos(calcResult.precoSugeridoCent)
        : Number(detailData.excursao.preco_venda_padrao || 0);
    const nomeCenario = `Viabilidade ${pax} pax (${calcModo === 'MARGEM' ? 'Margem' : 'Markup'} ${calcTaxa}%)`;
    setBusyAction('save-calc-sim');
    setActionError(null);
    try {
      await client.criarSimulacaoOcupacao({
        id_excursao: detailData.excursao.id,
        nome_cenario: nomeCenario,
        ocupacao_simulada_qtd: pax,
        preco_simulado_passageiro: precoUsado,
        custo_fixo_referencia: calcFixoReais,
        custo_variavel_unitario_referencia: calcVarReais,
        cenario_selecionado: true,
      });
      await onRefreshDetail(detailData.excursao.id);
      onFeedback(`Cenário "${nomeCenario}" salvo no histórico.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao salvar cenário.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateSimulacao = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailData || !canSimulacoes) return;
    const qtd = Number(simOcupacao);
    const preco = parsePtBrNumber(simPreco);
    if (
      !simNome.trim() ||
      !Number.isSafeInteger(qtd) ||
      qtd < 0 ||
      !Number.isFinite(preco) ||
      preco < 0
    ) {
      setActionError('Informe um nome, uma ocupação em número inteiro não negativo e um preço maior ou igual a zero.');
      return;
    }
    setBusyAction('add-sim');
    setActionError(null);
    try {
      await client.criarSimulacaoOcupacao({
        id_excursao: detailData.excursao.id,
        nome_cenario: simNome.trim(),
        ocupacao_simulada_qtd: qtd,
        preco_simulado_passageiro: preco,
      });
      setSimNome('');
      await onRefreshDetail(detailData.excursao.id);
      onFeedback('Cenário de simulação salvo no Cloud Firestore.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao criar simulação.');
    } finally {
      setBusyAction(null);
    }
  };

  const exc = detailData?.excursao;
  const nextStatuses = exc ? getAllowedNextStatuses(exc.status, canConclude) : [];
  const isTerminal = exc?.status === 'CONCLUIDA' || exc?.status === 'CANCELADA';

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogTitle>{exc?.titulo ?? 'Workspace operacional da excursão'}</DialogTitle>
          <DialogDescription>
            {exc
              ? `${exc.codigo_excursao} · ${exc.destino}${exc.uf_destino ? ` - ${exc.uf_destino}` : ''}`
              : 'Consultando informações atualizadas no Cloud Firestore.'}
          </DialogDescription>

          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-sm text-slate-400">
              <Loader2 size={24} className="animate-spin text-sky-400" />
              <span>Carregando mapa de assentos, reservas e custos...</span>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-xl border border-red-400/25 bg-red-500/10 p-3 text-xs text-red-200"
            >
              {error}
            </div>
          ) : (
            detailData &&
            exc && (
              <div className="space-y-4">
                {actionError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-400/25 bg-red-500/10 p-3 text-xs text-red-200 flex items-start gap-2"
                  >
                    <AlertTriangle size={15} className="shrink-0 mt-0.5 text-red-400" />
                    <span>{actionError}</span>
                  </div>
                )}

                {/* Abas do workspace */}
                <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3">
                  {(
                    [
                      ['visao', 'Visão Geral', Bus],
                      ['roteiro', 'Roteiro & Serviços', FileText],
                      ['assentos', 'Assentos & Embarques', Armchair],
                      ['reservas', 'Passageiros & Espera', Users],
                      ...(canReadFin ? [['custos', 'Custos & Break-Even', Calculator] as const] : []),
                    ] as const
                  ).map(([key, label, Icon]) => (
                    <Button
                      key={key}
                      type="button"
                      size="sm"
                      variant={tab === key ? 'default' : 'outline'}
                      className="whitespace-nowrap shrink-0"
                      onClick={() => {
                        setActionError(null);
                        setTab(key);
                      }}
                    >
                      <Icon size={14} />
                      {label}
                    </Button>
                  ))}
                </div>

                {/* TAB 1: VISAO GERAL */}
                {tab === 'visao' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className={`status-badge status-${getExcursionVisualStatus(exc)}`}>
                          <span />
                          {formatStatusExcursao(exc.status)}
                        </span>
                        <span className="text-xs text-slate-400">
                          {MODALIDADE_LABELS[exc.modalidade as keyof typeof MODALIDADE_LABELS] ??
                            exc.modalidade}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const nextText = buildExcursionWhatsAppMessage({
                              excursao: exc,
                              embarques: detailData.embarques,
                              servicos: detailData.servicos,
                              modo: wppModo,
                              vagasDisponiveis: detailData.ocupacao_live.vagas_disponiveis,
                            });
                            setWppText(nextText);
                            setWppCopied(false);
                            setWppOpen(true);
                          }}
                        >
                          <MessageSquare size={14} />
                          Gerar WhatsApp
                        </Button>
                        {onNavigateToReservations && !isTerminal && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              onOpenChange(false);
                              onNavigateToReservations(exc.id);
                            }}
                          >
                            <Plus size={14} />
                            Nova reserva nesta saída
                          </Button>
                        )}
                        {canWriteExc &&
                          nextStatuses.map((st) => (
                            <Button
                              key={st}
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busyAction !== null}
                              onClick={() => void handleStatusChange(st)}
                            >
                              {busyAction === `status-${st}` ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : (
                                <CheckCircle2 size={13} />
                              )}
                              Marcar {formatStatusExcursao(st)}
                            </Button>
                          ))}
                      </div>
                    </div>

                    <div className="detail-grid">
                      <div>
                        <CalendarDays />
                        <span>
                          Saída e retorno
                          <strong>
                            {formatDateBr(exc.data_saida)} a {formatDateBr(exc.data_retorno)}
                          </strong>
                        </span>
                      </div>
                      <div>
                        <Clock3 />
                        <span>
                          Horários
                          <strong>
                            {exc.hora_saida || '06:00'} às {exc.hora_retorno || '22:00'}
                          </strong>
                        </span>
                      </div>
                      <div>
                        <Users />
                        <span>
                          Vagas disponíveis
                          <strong className="tabular-nums">
                            {detailData.ocupacao_live.vagas_disponiveis} de{' '}
                            {exc.capacidade_legal_passageiros}
                          </strong>
                        </span>
                      </div>
                      <div>
                        <Ticket />
                        <span>
                          Valor por pessoa
                          <strong className="tabular-nums">
                            {formatCurrencyBrl(exc.preco_venda_padrao)}
                          </strong>
                        </span>
                      </div>
                    </div>

                    {Array.isArray(exc.cidades_roteiro) && exc.cidades_roteiro.length > 0 && (
                      <div className="detail-boarding">
                        <MapPin size={18} />
                        <div className="w-full space-y-1.5">
                          <small>
                            Cidades do roteiro ({exc.cidades_roteiro.length} parada
                            {exc.cidades_roteiro.length > 1 ? 's' : ''})
                          </small>
                          <div className="flex flex-wrap gap-2">
                            {exc.cidades_roteiro.map((parada, idx) => (
                              <div
                                key={`${parada.cidade}-${idx}`}
                                className="rounded-lg border border-sky-400/20 bg-sky-500/10 px-2.5 py-1.5 text-xs text-slate-100"
                              >
                                <span className="font-semibold">
                                  {parada.ordem ?? idx + 1}. {parada.cidade}
                                  {parada.uf ? `/${parada.uf}` : ''}
                                </span>
                                {parada.qtd_noites ? (
                                  <span className="ml-1.5 text-[11px] text-sky-200 tabular-nums">
                                    · {parada.qtd_noites} noite{parada.qtd_noites > 1 ? 's' : ''}
                                  </span>
                                ) : null}
                                {parada.observacoes ? (
                                  <span className="block text-[11px] text-slate-300 mt-0.5">
                                    {parada.observacoes}
                                  </span>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="detail-boarding">
                      <Bus size={18} />
                      <div>
                        <small>Veículo alocado e equipe</small>
                        <p>
                          {detailData.veiculo
                            ? `${detailData.veiculo.nome_identificacao} (${detailData.veiculo.capacidade_legal_passageiros} lugares)`
                            : exc.veiculo_nome || 'Não identificado'}
                          {detailData.veiculo?.fornecedor_nome
                            ? ` · ${detailData.veiculo.fornecedor_nome}`
                            : ''}
                          {exc.equipe_motorista_responsavel
                            ? ` · Motorista: ${exc.equipe_motorista_responsavel}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="detail-boarding">
                      <MapPin size={18} />
                      <div className="w-full">
                        <small>Pontos de embarque ({detailData.embarques.length})</small>
                        {detailData.embarques.length > 0 ? (
                          <ul className="mt-1 space-y-1 text-xs text-slate-200">
                            {detailData.embarques.map((eb) => (
                              <li key={eb.id}>
                                <strong className="text-slate-100">
                                  {eb.ordem_parada}. {eb.nome_ponto || 'Ponto'}
                                </strong>{' '}
                                {eb.cidade ? `(${eb.cidade}/${eb.uf})` : ''} —{' '}
                                {eb.horario_embarque || '--:--'}
                                {eb.endereco_completo ? ` · ${eb.endereco_completo}` : ''}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p>Nenhum ponto vinculado. Configure na aba Assentos & Embarques.</p>
                        )}
                      </div>
                    </div>

                    {exc.observacoes_regras_especificas && (
                      <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs">
                        <strong className="block mb-1 text-slate-100">Descrição e observações</strong>
                        <p className="text-slate-400 whitespace-pre-line">
                          {exc.observacoes_regras_especificas}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: ROTEIRO & SERVICOS */}
                {tab === 'roteiro' && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                      <h3 className="text-xs font-semibold text-slate-100">
                        Roteiro dia a dia ({detailData.roteiro.length})
                      </h3>
                      {detailData.roteiro.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          Nenhuma atividade cadastrada no roteiro desta excursão.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {detailData.roteiro.map((item) => (
                            <li
                              key={item.id}
                              className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-2.5 text-xs"
                            >
                              <div>
                                <div className="font-semibold text-slate-100">
                                  Dia {item.dia_numero} · {item.hora_inicio || '--:--'}{' '}
                                  {item.hora_fim ? `- ${item.hora_fim}` : ''} · {item.titulo_atividade}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {item.tipo_bloco}
                                  {item.local_ou_estabelecimento
                                    ? ` · ${item.local_ou_estabelecimento}`
                                    : ''}
                                </div>
                                {item.orientacoes_passageiros && (
                                  <p className="text-[11px] text-slate-300 mt-1">
                                    {item.orientacoes_passageiros}
                                  </p>
                                )}
                              </div>
                              {canWriteExc && !isTerminal && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleDeleteRoteiro(item.id)}
                                  aria-label="Remover atividade"
                                >
                                  <Trash2 size={13} className="text-red-400" />
                                </Button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}

                      {canWriteExc && !isTerminal && (
                        <form onSubmit={handleAddRoteiro} className="space-y-2 border-t border-white/10 pt-3">
                          <div className="grid grid-cols-3 gap-2">
                            <input
                              type="number"
                              min={1}
                              value={rotDia}
                              onChange={(e) => setRotDia(e.target.value)}
                              placeholder="Dia"
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            />
                            <input
                              type="time"
                              value={rotHoraInicio}
                              onChange={(e) => setRotHoraInicio(e.target.value)}
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            />
                            <select
                              value={rotTipo}
                              onChange={(e) => setRotTipo(e.target.value)}
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            >
                              <option value="PASSEIO">Passeio</option>
                              <option value="DESLOCAMENTO">Deslocamento</option>
                              <option value="HOSPEDAGEM">Check-in Hotel</option>
                              <option value="ALIMENTACAO">Alimentação</option>
                              <option value="LIVRE">Tempo livre</option>
                            </select>
                          </div>
                          <input
                            type="text"
                            required
                            value={rotTitulo}
                            onChange={(e) => setRotTitulo(e.target.value)}
                            placeholder="Título da atividade *"
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={rotLocal}
                              onChange={(e) => setRotLocal(e.target.value)}
                              placeholder="Local / estabelecimento"
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                            />
                            <input
                              type="text"
                              value={rotHoraFim}
                              onChange={(e) => setRotHoraFim(e.target.value)}
                              placeholder="Término (ex: 17:00)"
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                            />
                          </div>
                          <input
                            type="text"
                            value={rotOrientacao}
                            onChange={(e) => setRotOrientacao(e.target.value)}
                            placeholder="Orientações aos passageiros (opcional)"
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                          />
                          <Button type="submit" size="sm" disabled={busyAction !== null}>
                            <Plus size={13} />
                            Adicionar ao roteiro
                          </Button>
                        </form>
                      )}
                    </div>

                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                      <h3 className="text-xs font-semibold text-slate-100">
                        Serviços inclusos e opcionais ({detailData.servicos.length})
                      </h3>
                      {detailData.servicos.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          Nenhum serviço detalhado ainda.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {detailData.servicos.map((srv) => (
                            <li
                              key={srv.id}
                              className="flex items-start justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-2.5 text-xs"
                            >
                              <div>
                                <div className="font-semibold text-slate-100">
                                  {srv.nome_item}{' '}
                                  <span className="font-normal text-slate-400">
                                    · {srv.esta_incluido ? 'Incluso' : `Opcional (${moneyExact(Number(srv.valor_opcional_referencia || 0))})`}
                                  </span>
                                </div>
                                  <div className="text-[11px] text-slate-400">
                                    {srv.categoria_servico}
                                    {srv.id_servico_catalogo ? ' · Catálogo de Passeios' : ''}
                                    {srv.observacoes ? ` · ${srv.observacoes}` : ''}
                                  </div>
                                </div>
                                {canWriteExc && !isTerminal && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={busyAction !== null}
                                    onClick={() => void handleDeleteServico(srv.id)}
                                    aria-label="Remover serviço"
                                  >
                                    <Trash2 size={13} className="text-red-400" />
                                  </Button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}

                      {canWriteExc && !isTerminal && catalogPasseios.length > 0 && (
                        <div className="rounded-lg border border-sky-400/20 bg-sky-500/5 p-2.5 space-y-2">
                          <div className="text-[11px] font-semibold text-sky-200">
                            Importar passeio do catálogo
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              value={catPasseioId}
                              onChange={(e) => {
                                const pid = e.target.value;
                                setCatPasseioId(pid);
                                const found = catalogPasseios.find((p) => p.id === pid);
                                if (found) {
                                  setCatPasseioValor(String(found.preco_venda || 0));
                                }
                              }}
                              className="min-h-9 rounded-lg border border-white/10 bg-black/30 px-2 text-xs text-slate-100 sm:col-span-2"
                            >
                              <option value="">Selecionar passeio cadastrado...</option>
                              {catalogPasseios.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.titulo}
                                  {p.destino ? ` (${p.destino}${p.uf ? `/${p.uf}` : ''})` : ''} —{' '}
                                  {moneyExact(p.preco_venda)}
                                </option>
                              ))}
                            </select>
                            <label className="flex items-center gap-2 text-xs text-slate-200 px-1">
                              <input
                                type="checkbox"
                                checked={catPasseioIncluido}
                                onChange={(e) => setCatPasseioIncluido(e.target.checked)}
                              />
                              Incluso no pacote
                            </label>
                            {!catPasseioIncluido && (
                              <CurrencyInput
                                allowEmpty
                                value={catPasseioValor}
                                onRawStringChange={(s) => setCatPasseioValor(s)}
                                placeholder="Valor opcional (R$)"
                                className="min-h-9 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-slate-100"
                              />
                            )}
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!catPasseioId || busyAction !== null}
                            onClick={() => void handleImportCatalogPasseio()}
                          >
                            <Plus size={13} />
                            Adicionar do catálogo
                          </Button>
                        </div>
                      )}

                      {canWriteExc && !isTerminal && (
                        <form onSubmit={handleAddServico} className="space-y-2 border-t border-white/10 pt-3">
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={srvCategoria}
                              onChange={(e) => setSrvCategoria(e.target.value)}
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            >
                              <option value="Transporte">Transporte</option>
                              <option value="Hospedagem">Hospedagem</option>
                              <option value="Alimentação">Alimentação</option>
                              <option value="Ingressos">Ingressos</option>
                              <option value="Seguro/Assistência">Seguro/Assistência</option>
                              <option value="Guia">Guia</option>
                            </select>
                            <label className="flex items-center gap-2 text-xs text-slate-200 px-2">
                              <input
                                type="checkbox"
                                checked={srvIncluido}
                                onChange={(e) => setSrvIncluido(e.target.checked)}
                              />
                              Incluso no pacote
                            </label>
                          </div>
                          <input
                            type="text"
                            required
                            value={srvNome}
                            onChange={(e) => setSrvNome(e.target.value)}
                            placeholder="Descrição do serviço * (ex.: Café da manhã, Ingresso parque)"
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            {!srvIncluido && (
                              <CurrencyInput
                                allowEmpty
                                value={srvValorOpc}
                                onRawStringChange={(s) => setSrvValorOpc(s)}
                                placeholder="Valor opcional (R$)"
                                className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                              />
                            )}
                            <input
                              type="text"
                              value={srvObs}
                              onChange={(e) => setSrvObs(e.target.value)}
                              placeholder="Observações"
                              className={`${srvIncluido ? 'col-span-2' : ''} min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100`}
                            />
                          </div>
                          <Button type="submit" size="sm" disabled={busyAction !== null}>
                            <Plus size={13} />
                            Adicionar serviço
                          </Button>
                        </form>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: ASSENTOS & EMBARQUES */}
                {tab === 'assentos' && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-semibold text-slate-100">
                            Mapa visual de assentos ({detailData.assentos.length} poltronas)
                          </h3>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            Ocupados: {detailData.ocupacao_live.assentos_ocupados} · Bloqueados:{' '}
                            {detailData.ocupacao_live.assentos_bloqueados} · Disponíveis:{' '}
                            {detailData.ocupacao_live.vagas_assento_disponiveis}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-300">
                          <span>Livre</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-sky-300">Ocupado</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300">Bloqueado</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 sm:grid-cols-8 md:grid-cols-10 gap-2">
                        {detailData.assentos.map((ass) => {
                          const paxInfo = occupiedSeatNumbers.get(String(ass.numero_assento));
                          const isBlocked = ass.status_configuracao === 'BLOQUEADO';
                          const isSelected = selectedSeat?.id === ass.id;
                          return (
                            <button
                              key={ass.id}
                              type="button"
                              disabled={!canWriteExc || isTerminal || Boolean(paxInfo)}
                              onClick={() => setSelectedSeat(isSelected ? null : ass)}
                              title={
                                paxInfo
                                  ? `Ocupado por ${paxInfo.nome} (${paxInfo.codigo})`
                                  : isBlocked
                                    ? `Bloqueado (${ass.tipo_bloqueio || 'OPERACIONAL'})`
                                    : 'Clique para bloquear/liberar'
                              }
                              className={`rounded-lg border p-2 text-left transition-all cursor-pointer disabled:cursor-default ${
                                paxInfo
                                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-100'
                                  : isBlocked
                                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-100'
                                    : isSelected
                                      ? 'border-emerald-400 bg-emerald-500/20 text-white'
                                      : 'border-white/15 bg-black/25 text-slate-200 hover:border-white/30'
                              }`}
                            >
                              <div className="font-semibold text-xs tabular-nums">
                                {ass.numero_assento}
                              </div>
                              <div className="text-[10px] truncate opacity-80">
                                {paxInfo
                                  ? paxInfo.nome.split(' ')[0]
                                  : isBlocked
                                    ? ass.tipo_bloqueio === 'TRIPULACAO_GUIA'
                                      ? 'Equipe'
                                      : 'Bloq.'
                                    : 'Livre'}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {selectedSeat && canWriteExc && !isTerminal && (
                        <div className="rounded-xl border border-white/15 bg-black/30 p-3 flex flex-wrap items-end gap-2">
                          <div className="text-xs text-slate-200 mr-2">
                            Assento selecionado: <strong>#{selectedSeat.numero_assento}</strong>
                          </div>
                          {selectedSeat.status_configuracao === 'BLOQUEADO' ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={busyAction !== null}
                              onClick={() => void handleToggleSeatBlock(selectedSeat, 'LIBERADO')}
                            >
                              Liberar assento para venda
                            </Button>
                          ) : (
                            <>
                              <select
                                value={seatBlockType}
                                onChange={(e) => setSeatBlockType(e.target.value)}
                                className="min-h-9 rounded-lg border border-white/10 bg-black/35 px-2 text-xs text-slate-100"
                              >
                                <option value="TRIPULACAO_GUIA">Tripulação / Guia</option>
                                <option value="MANUTENCAO">Manutenção</option>
                                <option value="RESERVA_TECNICA">Reserva Técnica</option>
                                <option value="OUTRO">Outro motivo</option>
                              </select>
                              <input
                                type="text"
                                value={seatBlockReason}
                                onChange={(e) => setSeatBlockReason(e.target.value)}
                                placeholder="Motivo do bloqueio"
                                className="min-h-9 rounded-lg border border-white/10 bg-black/35 px-2.5 text-xs text-slate-100 flex-1 min-w-[160px]"
                              />
                              <Button
                                type="button"
                                size="sm"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  void handleToggleSeatBlock(selectedSeat, 'BLOQUEADO')
                                }
                              >
                                Bloquear assento
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Embarques */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                      <h3 className="text-xs font-semibold text-slate-100">
                        Pontos e horários de embarque ({detailData.embarques.length})
                      </h3>
                      {detailData.embarques.length > 0 ? (
                        <ul className="space-y-2">
                          {detailData.embarques.map((eb) => (
                            <li
                              key={eb.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-2.5 text-xs"
                            >
                              <div>
                                <strong className="text-slate-100">
                                  {eb.ordem_parada}. {eb.nome_ponto} ({eb.cidade}/{eb.uf})
                                </strong>
                                <span className="block text-[11px] text-slate-400">
                                  Horário: {eb.horario_embarque || '--:--'} · Tolerância:{' '}
                                  {eb.tolerancia_minutos ?? 15} min
                                  {eb.instrucoes_especificas
                                    ? ` · ${String(eb.instrucoes_especificas)}`
                                    : ''}
                                </span>
                              </div>
                              {canWriteExc && !isTerminal && detailData.embarques.length > 1 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleRemoveEmbarque(eb.id)}
                                  aria-label="Remover ponto de embarque"
                                >
                                  <Trash2 size={13} className="text-red-400" />
                                </Button>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-slate-400">
                          Nenhum embarque vinculado ainda.
                        </p>
                      )}

                      {canWriteExc && !isTerminal && availableBoardingPoints.length > 0 && (
                        <form
                          onSubmit={handleAddEmbarque}
                          className="grid grid-cols-1 sm:grid-cols-5 gap-2 border-t border-white/10 pt-3"
                        >
                          <select
                            required
                            value={embPontoId}
                            onChange={(e) => setEmbPontoId(e.target.value)}
                            className="sm:col-span-2 min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                          >
                            <option value="">Selecionar ponto...</option>
                            {availableBoardingPoints.map((bp) => (
                              <option key={bp.id} value={bp.id}>
                                {bp.nome_ponto} ({bp.cidade}/{bp.uf})
                              </option>
                            ))}
                          </select>
                          <input
                            type="time"
                            value={embHora}
                            onChange={(e) => setEmbHora(e.target.value)}
                            className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                          />
                          <input
                            type="number"
                            min={0}
                            value={embTolerancia}
                            onChange={(e) => setEmbTolerancia(e.target.value)}
                            placeholder="Tol. (min)"
                            className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100 tabular-nums"
                          />
                          <Button type="submit" size="sm" disabled={busyAction !== null}>
                            <Plus size={13} />
                            Vincular
                          </Button>
                          <input
                            type="text"
                            value={embInstrucoes}
                            onChange={(e) => setEmbInstrucoes(e.target.value)}
                            placeholder="Instruções específicas para este embarque (opcional)"
                            className="sm:col-span-5 min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                          />
                        </form>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 4: PASSAGEIROS, CHECK-IN & ESPERA */}
                {tab === 'reservas' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-100">
                        Lista de passageiros e embarque ({detailData.passageiros?.length || 0})
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {canReadReservas && canReadFullDoc && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={manifestoLoading}
                            onClick={() => void handleOpenManifesto()}
                          >
                            {manifestoLoading ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <ClipboardCheck size={13} />
                            )}
                            Manifesto ANTT
                          </Button>
                        )}
                        {onNavigateToReservations && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              onOpenChange(false);
                              onNavigateToReservations(exc.id);
                            }}
                          >
                            <Plus size={13} />
                            Abrir reservas da excursão
                          </Button>
                        )}
                      </div>
                    </div>

                    {!detailData.passageiros || detailData.passageiros.length === 0 ? (
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-400">
                        Nenhum passageiro ativo vinculado a esta excursão.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-white/10">
                        <table className="occupancy-table">
                          <thead>
                            <tr>
                              <th>Passageiro</th>
                              <th>Documento</th>
                              <th>Reserva</th>
                              <th>Embarque</th>
                              <th>Assento</th>
                              <th>Check-in</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detailData.passageiros.map((px) => (
                              <tr key={px.id_reserva_passageiro}>
                                <td>
                                  <strong>{px.nome_completo || 'Passageiro'}</strong>
                                  <small>{px.categoria_tarifa || 'ADULTO'}</small>
                                </td>
                                <td className="text-xs text-slate-300 tabular-nums">
                                  {px.documento_tipo} {px.documento_mascarado || '—'}
                                </td>
                                <td className="text-xs text-slate-300">
                                  {px.codigo_reserva}
                                  <small>{px.status_reserva}</small>
                                </td>
                                <td className="text-xs text-slate-300">
                                  {px.ponto_embarque_nome || '—'}
                                </td>
                                <td>
                                  {px.ocupa_assento && canWriteReservas && !isTerminal ? (
                                    <select
                                      aria-label={`Trocar assento de ${px.nome_completo}`}
                                      defaultValue=""
                                      disabled={busyAction !== null}
                                      onChange={(e) => {
                                        if (e.target.value) {
                                          void handleSwapSeat(px.id_reserva_passageiro, e.target.value);
                                          e.target.value = '';
                                        }
                                      }}
                                      className="min-h-8 rounded-lg border border-white/10 bg-black/30 px-2 text-xs text-slate-100 tabular-nums"
                                    >
                                      <option value="">
                                        #{px.numero_assento || '—'} (trocar...)
                                      </option>
                                      {freeSeats.map((fs) => (
                                        <option key={fs.id} value={fs.id}>
                                          Mover para #{fs.numero_assento}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <span className="tabular-nums text-xs">
                                      {px.numero_assento || 'COLO'}
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={px.checkin_realizado ? 'default' : 'outline'}
                                    disabled={!canWriteReservas || isTerminal || busyAction !== null}
                                    onClick={() =>
                                      void handleCheckin(
                                        px.id_reserva_passageiro,
                                        Boolean(px.checkin_realizado)
                                      )
                                    }
                                  >
                                    <Check size={13} />
                                    {px.checkin_realizado ? 'Embarcado' : 'Check-in'}
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Lista de Espera */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                      <h4 className="text-xs font-semibold text-slate-100">
                        Lista de espera ({waitlist.length})
                      </h4>
                      {waitlistLoading ? (
                        <div className="text-xs text-slate-400 flex items-center gap-2">
                          <Loader2 size={14} className="animate-spin" />
                          Carregando lista de espera...
                        </div>
                      ) : waitlist.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          Nenhum interessado aguardando vaga no momento.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {waitlist.map((w) => {
                            const wId = String(w.id || '');
                            const st = String(w.status || 'AGUARDANDO');
                            return (
                              <li
                                key={wId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-2.5 text-xs"
                              >
                                <div>
                                  <strong className="text-slate-100">
                                    {String(w.cliente_nome || 'Cliente')}
                                  </strong>{' '}
                                  · {Number(w.qtd_vagas_desejadas || 1)} vaga(s) ·{' '}
                                  <span className="text-slate-300">{st}</span>
                                  {w.observacoes ? (
                                    <span className="block text-[11px] text-slate-400">
                                      {String(w.observacoes)}
                                    </span>
                                  ) : null}
                                </div>
                                {canWriteReservas && st === 'AGUARDANDO' && (
                                  <div className="flex gap-1.5">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={busyAction !== null}
                                      onClick={() => void handleWaitStatus(wId, 'NOTIFICADO')}
                                    >
                                      Notificar vaga
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={busyAction !== null}
                                      onClick={() => void handleWaitStatus(wId, 'DESISTENCIA')}
                                    >
                                      Desistência
                                    </Button>
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {canWriteReservas && !isTerminal && (
                        <form onSubmit={handleAddWaitlist} className="space-y-2 border-t border-white/10 pt-3">
                          <PersonPicker
                            label="Adicionar pessoa à lista de espera"
                            clientes={clientesCatalog}
                            value={waitClienteId}
                            onChange={(id) => setWaitClienteId(id)}
                            onClienteCreated={(c) => setClientesCatalog((prev) => [c, ...prev])}
                            allowCreate={hasPermission(user, 'clientes:escrever')}
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <input
                              type="number"
                              min={1}
                              value={waitQtd}
                              onChange={(e) => setWaitQtd(e.target.value)}
                              placeholder="Vagas"
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 tabular-nums"
                            />
                            <input
                              type="text"
                              value={waitObs}
                              onChange={(e) => setWaitObs(e.target.value)}
                              placeholder="Observação (ex.: prefere janela)"
                              className="sm:col-span-2 min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                            />
                            <Button type="submit" size="sm" disabled={!waitClienteId || busyAction !== null}>
                              <Plus size={13} />
                              Incluir na espera
                            </Button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 5: CUSTOS & BREAK-EVEN */}
                {tab === 'custos' && canReadFin && (
                  <div className="space-y-4">
                    {detailData.painel_financeiro && (
                      <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2">
                        <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                          <Wallet size={14} className="text-sky-400" />
                          Painel financeiro e ponto de equilíbrio
                        </h3>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
                          <div>
                            <span className="text-[11px] text-slate-400 block">Custo fixo previsto</span>
                            <strong className="text-slate-100">
                              {formatCurrencyBrl(detailData.painel_financeiro.custo_fixo_previsto)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-400 block">Custos realizados consolidados</span>
                            <strong className="text-sky-300">
                              {formatCurrencyBrl(detailData.painel_financeiro.custos_realizados)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-400 block">Custo variável / pax</span>
                            <strong className="text-slate-100">
                              {formatCurrencyBrl(detailData.painel_financeiro.custo_variavel_unitario)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-400 block">Ponto de equilíbrio</span>
                            <strong className="text-amber-300">
                              {detailData.painel_financeiro.ponto_equilibrio_qtd === 'INVIAVEL'
                                ? 'Inviável (margem <= 0)'
                                : `${detailData.painel_financeiro.ponto_equilibrio_qtd} passageiros`}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-400 block">Resultado projetado</span>
                            <strong
                              className={
                                detailData.painel_financeiro.resultado_projetado >= 0
                                  ? 'text-emerald-300'
                                  : 'text-red-300'
                              }
                            >
                              {formatCurrencyBrl(detailData.painel_financeiro.resultado_projetado)}
                            </strong>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-white/10 pt-3 text-xs tabular-nums">
                          <div><span className="block text-[11px] text-slate-400">Passageiros com assento</span><strong className="text-slate-100">{detailData.painel_financeiro.passageiros_ocupam_assento}</strong></div>
                          <div><span className="block text-[11px] text-slate-400">Capacidade legal ocupada</span><strong className="text-slate-100">{detailData.painel_financeiro.passageiros_capacidade_legal}</strong></div>
                          <div><span className="block text-[11px] text-slate-400">Pagantes</span><strong className="text-slate-100">{detailData.painel_financeiro.passageiros_pagantes}</strong></div>
                          <div><span className="block text-[11px] text-slate-400">Cortesias / gratuitos</span><strong className="text-slate-100">{detailData.painel_financeiro.cortesias_e_gratuitos}</strong></div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-white/10 pt-3 text-xs tabular-nums">
                          <div><span className="block text-[11px] text-slate-400">Custos previstos</span><strong className="text-slate-100">{formatCurrencyBrl(detailData.painel_financeiro.custos_etapa_previsto)}</strong></div>
                          <div><span className="block text-[11px] text-slate-400">Custos contratados</span><strong className="text-amber-300">{formatCurrencyBrl(detailData.painel_financeiro.custos_etapa_contratado)}</strong></div>
                          <div><span className="block text-[11px] text-slate-400">Custos incorridos</span><strong className="text-sky-300">{formatCurrencyBrl(detailData.painel_financeiro.custos_etapa_incorridos)}</strong></div>
                          <div><span className="block text-[11px] text-slate-400">Custos pagos</span><strong className="text-emerald-300">{formatCurrencyBrl(detailData.painel_financeiro.despesas_pagas)}</strong></div>
                        </div>
                      </div>
                    )}

                    {/* Custos categorizados (Previsto vs Realizado) */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-slate-100">
                            Custos categorizados da excursão ({custosAtivos.length})
                          </h4>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            Previsto: <strong className="text-slate-200">{moneyExact(totaisCustosResumo.previsto)}</strong> · Realizado:{' '}
                            <strong className="text-sky-300">{moneyExact(totaisCustosResumo.realizado)}</strong>
                          </p>
                        </div>
                        {transporteTemCombustivelIncluso && (
                          <span className="rounded border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-200">
                            Combustível incluso no transporte
                          </span>
                        )}
                      </div>

                      {(
                        [
                          ['TRANSPORTE', 'Transporte e Fretamento'],
                          ['MOTORISTA_EQUIPE', 'Motorista / Equipe'],
                          ['PERNOITE_ALIMENTACAO_EQUIPE', 'Pernoite e Alimentação da Equipe'],
                          ['OUTROS', 'Outros Custos Operacionais'],
                        ] as Array<[CustoGrupoCategoria, string]>
                      ).map(([grpKey, grpLabel]) => {
                        const bucket = totaisCustosResumo.porGrupo[grpKey];
                        if (bucket.itens.length === 0) return null;
                        return (
                          <div key={grpKey} className="rounded-lg border border-white/10 bg-black/20 p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-white/10 pb-1.5">
                              <strong className="text-slate-200">{grpLabel}</strong>
                              <span className="tabular-nums text-slate-400">
                                Previsto <strong className="text-slate-200">{moneyExact(bucket.previsto)}</strong> · Realizado{' '}
                                <strong className="text-sky-300">{moneyExact(bucket.realizado)}</strong>
                              </span>
                            </div>
                            <ul className="divide-y divide-white/5 text-xs">
                              {bucket.itens.map((c, idx) => {
                                const prevTotal =
                                  Number(c.valor_total_previsto ?? 0) ||
                                  Number(c.valor_unitario_previsto || 0) *
                                    Number(c.fator_quantidade || 1);
                                const realVal = Number(c.valor_realizado || 0);
                                return (
                                  <li
                                    key={String(c.id || idx)}
                                    className="py-2 flex flex-wrap items-center justify-between gap-2"
                                  >
                                    <div>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <strong className="text-slate-100">
                                          {String(c.descricao || '')}
                                        </strong>
                                        {Boolean(c.combustivel_incluso) && (
                                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-200">
                                            Combustível incluso
                                          </span>
                                        )}
                                      </div>
                                      <span className="block text-[11px] text-slate-400 tabular-nums">
                                        {String(c.categoria || '')} ·{' '}
                                        {String(c.tipo_custo || '') === 'FIXO'
                                          ? 'Fixo'
                                          : 'Variável/pax'} · {String(c.etapa_custo || 'PREVISTO')}
                                        {grpKey === 'PERNOITE_ALIMENTACAO_EQUIPE' &&
                                        c.qtd_pessoas &&
                                        c.qtd_noites
                                          ? ` · ${Number(c.qtd_pessoas)} pessoa(s) × ${Number(c.qtd_noites)} noite(s) × ${moneyExact(Number(c.valor_unitario_previsto || 0))}`
                                          : ` · Fator ${Number(c.fator_quantidade || 1)}`}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <div className="text-right tabular-nums">
                                        <div className="font-medium text-slate-100">
                                          {moneyExact(prevTotal)}
                                        </div>
                                        {realVal > 0 && (
                                          <div className="text-[11px] text-sky-300">
                                            Real: {moneyExact(realVal)}
                                          </div>
                                        )}
                                      </div>
                                      {canWriteDesp && !isTerminal && (
                                        <div className="flex items-center gap-1">
                                          <Button
                                            type="button"
                                            size="icon"
                                            variant="ghost"
                                            onClick={() => {
                                              setCustoEditId(String(c.id));
                                              setCustoGrupo(grpKey);
                                              setCustoCombustivelIncluso(
                                                Boolean(c.combustivel_incluso)
                                              );
                                              setCustoPessoas(String(c.qtd_pessoas || 2));
                                              setCustoNoites(String(c.qtd_noites || 1));
                                              setCustoCategoria(String(c.categoria || 'Transporte'));
                                              setCustoDescricao(String(c.descricao || ''));
                                              setCustoTipo(
                                                String(c.tipo_custo) === 'VARIAVEL_PASSAGEIRO'
                                                  ? 'VARIAVEL_PASSAGEIRO'
                                                  : 'FIXO'
                                              );
                                              setCustoFornecedorId(String(c.id_fornecedor || ''));
                                              setCustoValor(
                                                String(Number(c.valor_unitario_previsto || 0))
                                              );
                                              setCustoFator(String(c.fator_quantidade || 1));
                                              setCustoValorRealizado(
                                                c.valor_realizado ? String(c.valor_realizado) : ''
                                              );
                                              setCustoEtapa(
                                                c.etapa_custo === 'CONTRATADO' || c.etapa_custo === 'INCORRIDO' ? c.etapa_custo : 'PREVISTO'
                                              );
                                              setCustoValorContratado(
                                                c.valor_contratado ? String(c.valor_contratado) : ''
                                              );
                                            }}
                                            aria-label="Editar custo"
                                          >
                                            <Pencil size={12} />
                                          </Button>
                                          <Button
                                            type="button"
                                            size="icon"
                                            variant="ghost"
                                            disabled={busyAction !== null}
                                            onClick={() => void handleInactivateCost(c)}
                                            aria-label="Remover custo"
                                          >
                                            <Trash2 size={12} className="text-red-400" />
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        );
                      })}

                      {canWriteDesp && !isTerminal && (
                        <form onSubmit={handleAddCost} className="space-y-2.5 border-t border-white/10 pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-200">
                              {custoEditId ? 'Editar lançamento de custo' : 'Adicionar custo planejado / realizado'}
                            </span>
                            {custoEditId && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={resetCustoForm}
                              >
                                Cancelar edição
                              </Button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <select
                              value={custoGrupo}
                              onChange={(e) => {
                                const next = e.target.value as CustoGrupoCategoria;
                                setCustoGrupo(next);
                                if (next === 'TRANSPORTE') setCustoCategoria('Transporte');
                                else if (next === 'MOTORISTA_EQUIPE') setCustoCategoria('Motorista/Equipe');
                                else if (next === 'PERNOITE_ALIMENTACAO_EQUIPE')
                                  setCustoCategoria('Hospedagem/Alimentação Equipe');
                                else setCustoCategoria('Outros');
                              }}
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            >
                              <option value="TRANSPORTE">Transporte / Fretamento</option>
                              <option value="MOTORISTA_EQUIPE">Motorista / Equipe</option>
                              <option value="PERNOITE_ALIMENTACAO_EQUIPE">
                                Pernoite e Alimentação da Equipe
                              </option>
                              <option value="OUTROS">Outros Custos</option>
                            </select>

                            <select
                              value={custoCategoria}
                              onChange={(e) => setCustoCategoria(e.target.value)}
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            >
                              <option value="Transporte">Transporte / Fretamento</option>
                              <option value="Combustível">Combustível</option>
                              <option value="Motorista/Equipe">Motorista / Guia / Equipe</option>
                              <option value="Hospedagem/Alimentação Equipe">
                                Pernoite / Alimentação Equipe
                              </option>
                              <option value="Hospedagem">Hospedagem Passageiros</option>
                              <option value="Alimentação">Alimentação Passageiros</option>
                              <option value="Ingressos">Ingressos / Passeios</option>
                              <option value="Taxas">Taxas / Pedágio / Estacionamento</option>
                              <option value="Outros">Outros</option>
                            </select>

                            <select
                              value={custoTipo}
                              onChange={(e) =>
                                setCustoTipo(e.target.value as 'FIXO' | 'VARIAVEL_PASSAGEIRO')
                              }
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            >
                              <option value="FIXO">Custo fixo da excursão</option>
                              <option value="VARIAVEL_PASSAGEIRO">Custo variável por passageiro</option>
                            </select>
                          </div>

                          {custoGrupo === 'TRANSPORTE' && (
                            <label className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-2.5 py-2 text-xs text-slate-200">
                              <input
                                type="checkbox"
                                checked={custoCombustivelIncluso}
                                onChange={(e) => setCustoCombustivelIncluso(e.target.checked)}
                              />
                              <span>
                                Combustível já incluso no transporte? (Evita lançar combustível em duplicidade)
                              </span>
                            </label>
                          )}

                          {custoGrupo === 'PERNOITE_ALIMENTACAO_EQUIPE' && (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg border border-sky-400/20 bg-sky-500/5 p-2.5">
                              <label className="text-[11px] text-slate-300 space-y-1">
                                <span>Qtd. pessoas (motorista/guia)</span>
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={custoPessoas}
                                  onChange={(e) => setCustoPessoas(e.target.value)}
                                  className="w-full min-h-8 rounded border border-white/10 bg-black/30 px-2 text-xs text-slate-100 tabular-nums"
                                />
                              </label>
                              <label className="text-[11px] text-slate-300 space-y-1">
                                <span>Qtd. noites / diárias</span>
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={custoNoites}
                                  onChange={(e) => setCustoNoites(e.target.value)}
                                  className="w-full min-h-8 rounded border border-white/10 bg-black/30 px-2 text-xs text-slate-100 tabular-nums"
                                />
                              </label>
                              <div className="flex items-end text-[11px] text-sky-200 tabular-nums pb-1">
                                Total calculado:{' '}
                                <strong className="ml-1">
                                  {moneyExact(
                                    Math.max(1, Number(custoPessoas || 1)) *
                                      Math.max(1, Number(custoNoites || 1)) *
                                      Math.max(0, parsePtBrNumber(custoValor) || 0)
                                  )}
                                </strong>
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                            <input
                              type="text"
                              required
                              value={custoDescricao}
                              onChange={(e) => setCustoDescricao(e.target.value)}
                              placeholder="Descrição do custo *"
                              className="sm:col-span-2 min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                            />
                            <CurrencyInput
                              allowEmpty
                              required
                              value={custoValor}
                              onRawStringChange={(s) => setCustoValor(s)}
                              placeholder={
                                custoGrupo === 'PERNOITE_ALIMENTACAO_EQUIPE'
                                  ? 'Valor pessoa/noite (R$)'
                                  : 'Valor unit. previsto (R$)'
                              }
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                            />
                            {custoGrupo !== 'PERNOITE_ALIMENTACAO_EQUIPE' && (
                              <input
                                type="number"
                                min={0.000001}
                                step="any"
                                value={custoFator}
                                onChange={(e) => setCustoFator(e.target.value)}
                                placeholder="Qtd / Fator"
                                className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 tabular-nums"
                              />
                            )}
                            <select
                              value={custoEtapa}
                              onChange={(e) => setCustoEtapa(e.target.value as 'PREVISTO' | 'CONTRATADO' | 'INCORRIDO')}
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            >
                              <option value="PREVISTO">Previsto</option>
                              <option value="CONTRATADO">Contratado</option>
                              <option value="INCORRIDO">Incorrido</option>
                            </select>
                            {custoEtapa === 'CONTRATADO' && (
                              <CurrencyInput allowEmpty value={custoValorContratado} onRawStringChange={setCustoValorContratado} placeholder="Valor contratado (R$)" className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100" />
                            )}
                            <CurrencyInput
                              allowEmpty
                              value={custoValorRealizado}
                              onRawStringChange={(s) => setCustoValorRealizado(s)}
                              placeholder="Valor realizado (R$)"
                              className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                            />
                            <Button
                              type="submit"
                              size="sm"
                              disabled={busyAction !== null}
                              className={
                                custoGrupo === 'PERNOITE_ALIMENTACAO_EQUIPE' ? 'sm:col-span-2' : ''
                              }
                            >
                              <Plus size={13} />
                              {custoEditId ? 'Atualizar custo' : 'Salvar custo'}
                            </Button>
                            <select
                              value={custoFornecedorId}
                              onChange={(e) => setCustoFornecedorId(e.target.value)}
                              className="sm:col-span-6 min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100"
                            >
                              <option value="">Fornecedor vinculado (opcional)</option>
                              {suppliers.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.nome_fantasia || s.razao_social_ou_nome}
                                </option>
                              ))}
                            </select>
                          </div>
                        </form>
                      )}
                    </div>

                    {/* Calculadora de Viabilidade e Precificacao */}
                    <div className="rounded-xl border border-sky-400/20 bg-sky-500/[0.04] p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                            <Calculator size={14} className="text-sky-400" />
                            Calculadora de Viabilidade e Precificação
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            O preço sugerido é calculado pela meta mínima de passageiros para manter a viabilidade; a ocupação simulada altera os resultados de receita e lucro. Compare ponto de equilíbrio, markup e margem antes de ajustar a tarifa.
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setCalcFixoReais(Number(detailData.painel_financeiro?.custo_fixo_previsto || 0));
                            setCalcVarReais(Number(detailData.painel_financeiro?.custo_variavel_unitario || 0));
                          }}
                        >
                          Sincronizar custos orçados
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                        <label className="space-y-1 text-slate-300">
                          <span>Custo fixo base (R$)</span>
                          <CurrencyInput
                            allowEmpty
                            value={calcFixoReais}
                            onValueChange={(v) => setCalcFixoReais(v)}
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-slate-100"
                          />
                        </label>
                        <label className="space-y-1 text-slate-300">
                          <span>Variável / pax (R$)</span>
                          <CurrencyInput
                            allowEmpty
                            value={calcVarReais}
                            onValueChange={(v) => setCalcVarReais(v)}
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-slate-100"
                          />
                        </label>
                        <label className="space-y-1 text-slate-300">
                          <span>Ocupação simulada (pax)</span>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, exc.capacidade_legal_passageiros)}
                            value={calcOcupacao}
                            onChange={(e) => setCalcOcupacao(e.target.value)}
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-slate-100 tabular-nums"
                          />
                        </label>
                        <label className="space-y-1 text-slate-300">
                          <span>Mínimo viável (pax)</span>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, exc.capacidade_legal_passageiros)}
                            value={calcMetaMinima}
                            onChange={(e) => setCalcMetaMinima(e.target.value)}
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-slate-100 tabular-nums"
                          />
                        </label>
                        <label className="space-y-1 text-slate-300">
                          <span>Modo de cálculo</span>
                          <select
                            value={calcModo}
                            onChange={(e) => setCalcModo(e.target.value as ModoPrecificacao)}
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/30 px-2 text-xs text-slate-100"
                          >
                            <option value="MARKUP">Markup sobre custo</option>
                            <option value="MARGEM">Margem sobre venda</option>
                          </select>
                        </label>
                        <label className="space-y-1 text-slate-300">
                          <span>Taxa desejada (%)</span>
                          <input
                            type="number"
                            step="0.5"
                            value={calcTaxa}
                            onChange={(e) => setCalcTaxa(e.target.value)}
                            className="w-full min-h-9 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-slate-100 tabular-nums"
                          />
                        </label>
                      </div>

                      {calcResult.erroCalculo && (
                        <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                          {calcResult.erroCalculo}
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs tabular-nums">
                        <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                          <span className="text-[11px] text-slate-400 block">Custo total / pax</span>
                          <strong className="text-slate-100">
                            {moneyExact(fromCentavos(calcResult.custoTotalUnitarioCent))}
                          </strong>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                          <span className="text-[11px] text-slate-400 block">Preço sugerido</span>
                          <strong className="text-sky-300">
                            {calcResult.erroCalculo
                              ? '—'
                              : moneyExact(fromCentavos(calcResult.precoSugeridoCent))}
                          </strong>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                          <span className="text-[11px] text-slate-400 block">Lucro (preço sugerido)</span>
                          <strong
                            className={
                              calcResult.lucroSugeridoNaOcupacaoCent >= 0
                                ? 'text-emerald-300'
                                : 'text-rose-300'
                            }
                          >
                            {calcResult.erroCalculo
                              ? '—'
                              : moneyExact(fromCentavos(calcResult.lucroSugeridoNaOcupacaoCent))}
                          </strong>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                          <span className="text-[11px] text-slate-400 block">Lucro / pax</span>
                          <strong className="text-slate-100">
                            {calcResult.erroCalculo
                              ? '—'
                              : moneyExact(fromCentavos(calcResult.lucroPorPassageiroSugeridoCent))}
                          </strong>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                          <span className="text-[11px] text-slate-400 block">Markup / Margem real</span>
                          <strong className="text-slate-100">
                            {calcResult.erroCalculo
                              ? '—'
                              : `${calcResult.markupRealSugeridoPercent}% / ${calcResult.margemRealSugeridoPercent}%`}
                          </strong>
                        </div>
                        <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                          <span className="text-[11px] text-slate-400 block">Break-even (sugerido)</span>
                          <strong className="text-amber-300">
                            {calcResult.pontoEquilibrioSugerido === 'INVIAVEL'
                              ? 'Inviável'
                              : `${calcResult.pontoEquilibrioSugerido} pax`}
                          </strong>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-white/10">
                        <table className="occupancy-table">
                          <thead>
                            <tr>
                              <th>Faixa de ocupação</th>
                              <th>Custo total</th>
                              <th>Receita (atual)</th>
                              <th>Lucro (atual)</th>
                              <th>Receita (sugerida)</th>
                              <th>Lucro (sugerido)</th>
                            </tr>
                          </thead>
                          <tbody className="tabular-nums">
                            {calcResult.comparativos.map((row) => (
                              <tr key={row.chave}>
                                <td>{row.label}</td>
                                <td>{moneyExact(fromCentavos(row.custoTotalCent))}</td>
                                <td>{moneyExact(fromCentavos(row.receitaAtualCent))}</td>
                                <td
                                  className={
                                    row.lucroAtualCent >= 0 ? 'text-emerald-300' : 'text-rose-300'
                                  }
                                >
                                  {moneyExact(fromCentavos(row.lucroAtualCent))}
                                </td>
                                <td>
                                  {calcResult.erroCalculo
                                    ? '—'
                                    : moneyExact(fromCentavos(row.receitaSugeridaCent))}
                                </td>
                                <td
                                  className={
                                    row.lucroSugeridoCent >= 0
                                      ? 'text-emerald-300'
                                      : 'text-rose-300'
                                  }
                                >
                                  {calcResult.erroCalculo
                                    ? '—'
                                    : `${moneyExact(fromCentavos(row.lucroSugeridoCent))} (${row.margemSugeridaPercent}%)`}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-wrap justify-end gap-2">
                        {canSimulacoes && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyAction !== null}
                            onClick={() => void handleSaveCalculatorScenario()}
                          >
                            <Calculator size={13} />
                            Salvar cenário no histórico
                          </Button>
                        )}
                        {canWriteExc && !isTerminal && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyAction !== null || Boolean(calcResult.erroCalculo)}
                            onClick={() => void handleApplyCalculatorPrice()}
                          >
                            <CheckCircle2 size={13} />
                            Aplicar preço na excursão
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Simulações de ocupação */}
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-3">
                      <h4 className="text-xs font-semibold text-slate-100">
                        Simulações de ocupação e tarifa ({detailData.simulacoes?.length || 0})
                      </h4>
                      {(detailData.simulacoes || []).length > 0 && (
                        <ul className="divide-y divide-white/5 text-xs">
                          {(detailData.simulacoes || []).map((sim, idx) => (
                            <li
                              key={String(sim.id || idx)}
                              className="py-2 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div>
                                <strong className="text-slate-100">
                                  {String(sim.nome_cenario || 'Cenário')}
                                </strong>
                                <span className="block text-[11px] text-slate-400 tabular-nums">
                                  {Number(sim.ocupacao_simulada_qtd || 0)} pax ×{' '}
                                  {moneyExact(Number(sim.preco_simulado_passageiro || 0))}
                                </span>
                              </div>
                              <div className="text-right tabular-nums">
                                <span className="text-slate-300 block">
                                  Receita:{' '}
                                  {moneyExact(
                                    Number(sim.ocupacao_simulada_qtd || 0) *
                                      Number(sim.preco_simulado_passageiro || 0)
                                  )}
                                </span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}

                      {canSimulacoes && (
                        <form onSubmit={handleCreateSimulacao} className="grid grid-cols-1 sm:grid-cols-4 gap-2 border-t border-white/10 pt-3">
                          <input
                            type="text"
                            required
                            value={simNome}
                            onChange={(e) => setSimNome(e.target.value)}
                            placeholder="Nome do cenário (ex.: 32 pax padrão)"
                            className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                          />
                          <input
                            type="number"
                            min={0}
                            required
                            value={simOcupacao}
                            onChange={(e) => setSimOcupacao(e.target.value)}
                            placeholder="Qtd passageiros"
                            className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 tabular-nums"
                          />
                          <CurrencyInput
                            allowEmpty
                            required
                            value={simPreco}
                            onRawStringChange={(s) => setSimPreco(s)}
                            placeholder="Preço/pessoa (R$)"
                            className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100"
                          />
                          <Button type="submit" size="sm" disabled={busyAction !== null}>
                            <Calculator size={13} />
                            Simular cenário
                          </Button>
                        </form>
                      )}
                    </div>
                  </div>
                )}

                <div className="form-footer">
                  <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    Fechar
                  </Button>
                  {canWriteExc && !isTerminal && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          const id = exc.id;
                          onOpenChange(false);
                          onRequestEdit(id);
                        }}
                      >
                        <Pencil size={14} />
                        Editar dados gerais
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="text-red-300 border-red-400/25 bg-red-500/10 hover:bg-red-500/20 hover:border-red-400/40 hover:text-red-200"
                        onClick={() => onRequestCancel(exc)}
                      >
                        <Ban size={14} />
                        Cancelar excursão
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Manifesto ANTT */}
      <Dialog open={manifestoOpen} onOpenChange={setManifestoOpen}>
        <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
          <DialogTitle>
            Manifesto de Passageiros (ANTT) — {manifestoData?.excursao.codigo_excursao}
          </DialogTitle>
          <DialogDescription>
            {manifestoData
              ? `${manifestoData.excursao.titulo} · Saída ${formatDateBr(manifestoData.excursao.data_saida)} · ${manifestoData.total_passageiros} passageiros listados`
              : 'Lista oficial de embarque e documentos.'}
          </DialogDescription>

          {manifestoData && (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 text-xs text-amber-100 flex items-center gap-2">
                <ShieldAlert size={15} className="shrink-0 text-amber-400" />
                <span>
                  Documento com dados completos de identificação (LGPD). Exportação auditada pelo sistema.
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="occupancy-table">
                  <thead>
                    <tr>
                      <th>Assento</th>
                      <th>Nome completo</th>
                      <th>Documento</th>
                      <th>Órgão</th>
                      <th>Embarque</th>
                      <th>Check-in</th>
                    </tr>
                  </thead>
                  <tbody>
                    {manifestoData.passageiros.map((p) => (
                      <tr key={p.id_reserva_passageiro}>
                        <td className="tabular-nums font-semibold">
                          {p.ocupa_assento ? p.numero_assento : 'COLO'}
                        </td>
                        <td>{p.nome_completo}</td>
                        <td className="tabular-nums">
                          {p.documento_tipo} {p.documento_numero}
                        </td>
                        <td>{p.orgao_emissor || '—'}</td>
                        <td>
                          {p.ponto_embarque} {p.horario_embarque ? `(${p.horario_embarque})` : ''}
                        </td>
                        <td>{p.checkin_realizado ? 'Sim' : 'Pendente'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="form-footer">
                <Button type="button" variant="outline" onClick={() => setManifestoOpen(false)}>
                  Fechar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => window.print()}
                >
                  <Printer size={14} />
                  Imprimir página
                </Button>
                <Button
                  type="button"
                  onClick={() =>
                    downloadCsvBom(
                      `manifesto-antt-${manifestoData.excursao.codigo_excursao}.csv`,
                      ['Assento', 'Nome Completo', 'Tipo Doc', 'Documento', 'Orgao', 'Nascimento', 'Embarque', 'Horario', 'Checkin'],
                      manifestoData.passageiros.map((p) => [
                        p.ocupa_assento ? p.numero_assento : 'COLO',
                        p.nome_completo,
                        p.documento_tipo,
                        p.documento_numero,
                        p.orgao_emissor,
                        p.data_nascimento,
                        p.ponto_embarque,
                        p.horario_embarque,
                        p.checkin_realizado ? 'SIM' : 'NAO',
                      ])
                    )
                  }
                >
                  <Download size={14} />
                  Exportar CSV (ANTT)
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Gerador Editável de Mensagem WhatsApp */}
      <Dialog open={wppOpen} onOpenChange={setWppOpen}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>Gerador de Mensagem WhatsApp</DialogTitle>
          <DialogDescription>
            Texto gerado exclusivamente com os dados cadastrados desta excursão. Edite livremente antes de copiar ou enviar.
          </DialogDescription>

          {exc && detailData && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-white/10 bg-slate-900/70 p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setWppModo('GRUPO');
                      setWppCopied(false);
                      setWppText(
                        buildExcursionWhatsAppMessage({
                          excursao: exc,
                          embarques: detailData.embarques,
                          servicos: detailData.servicos,
                          modo: 'GRUPO',
                          vagasDisponiveis: detailData.ocupacao_live.vagas_disponiveis,
                        })
                      );
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                      wppModo === 'GRUPO'
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Grupo / Divulgação
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWppModo('INDIVIDUAL');
                      setWppCopied(false);
                      setWppText(
                        buildExcursionWhatsAppMessage({
                          excursao: exc,
                          embarques: detailData.embarques,
                          servicos: detailData.servicos,
                          modo: 'INDIVIDUAL',
                          vagasDisponiveis: detailData.ocupacao_live.vagas_disponiveis,
                        })
                      );
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                      wppModo === 'INDIVIDUAL'
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Atendimento individual
                  </button>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setWppCopied(false);
                    setWppText(
                      buildExcursionWhatsAppMessage({
                        excursao: exc,
                        embarques: detailData.embarques,
                        servicos: detailData.servicos,
                        modo: wppModo,
                        vagasDisponiveis: detailData.ocupacao_live.vagas_disponiveis,
                      })
                    );
                  }}
                >
                  <RotateCcw size={12} />
                  Restaurar padrão
                </Button>
              </div>

              <textarea
                rows={13}
                aria-label="Mensagem editável para WhatsApp"
                value={wppText}
                onChange={(e) => {
                  setWppText(e.target.value);
                  setWppCopied(false);
                }}
                className="w-full rounded-xl border border-white/10 bg-slate-950/80 p-3 text-xs leading-relaxed text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="tabular-nums">{wppText.length} caracteres</span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setWppOpen(false)}
                  >
                    Fechar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(wppText)
                        .then(() => {
                          setWppCopied(true);
                          setTimeout(() => setWppCopied(false), 2500);
                        })
                        .catch(() => {
                          setActionError('Não foi possível copiar automaticamente; selecione o texto acima.');
                        });
                    }}
                  >
                    {wppCopied ? (
                      <>
                        <Check size={14} className="text-emerald-400" />
                        Copiado!
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        Copiar mensagem
                      </>
                    )}
                  </Button>
                  <a
                    href={buildWhatsAppShareUrl(wppText)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-500 transition-colors"
                  >
                    <ExternalLink size={14} />
                    Abrir no WhatsApp
                  </a>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
