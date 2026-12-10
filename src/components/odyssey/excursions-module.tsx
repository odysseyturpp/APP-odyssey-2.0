import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  Bus,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Filter,
  Loader2,
  Lock,
  LogIn,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Ticket,
  Trash2,
  Users,
} from 'lucide-react';
import {
  buildAtualizarExcursaoPayload,
  buildCriarExcursaoPayload,
  calculateAvailableSpots,
  calcularDuracaoDiasNoites,
  createDefaultExcursionFormState,
  EXCURSAO_STATUS_LABELS,
  formatCurrencyBrl,
  formatDateBr,
  formatStatusExcursao,
  formStateFromExcursionDetail,
  generateExcursionIdempotencyKey,
  getActiveOccupiedCount,
  getAllowedNextStatuses,
  getExcursionVisualStatus,
  MODALIDADE_LABELS,
  REGIME_HOSPEDAGEM_LABELS,
  validateExcursionForm,
  type ExcursionFormErrors,
  type ExcursionFormState,
} from '../../lib/odyssey/excursions';
import {
  odysseyClient,
  hasPermission,
  type OdysseyClient,
} from '../../services/odysseyClient';
import { mapExcursaoRegistroToCalendarEvent } from '../../lib/odyssey/excursions';
import { formatPerfil } from '../../lib/odyssey/users';
import type {
  AuthUsuario,
  ExcursaoDetalheResponse,
  ExcursaoRegistro,
  FornecedorRegistro,
  PontoEmbarqueRegistro,
  StatusExcursao,
  VeiculoRegistro,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import { CityAutocomplete } from '../ui/city-autocomplete';
import { CurrencyInput } from '../ui/currency-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import { ExcursionCalendar } from './excursion-calendar';
import { ExcursionDetailWorkspace } from './excursion-detail-workspace';

export interface ExcursionsModuleProps {
  user: AuthUsuario | null;
  client?: OdysseyClient;
  onBackToDashboard: () => void;
  onRequestLogin?: () => void;
  onExcursionsChanged?: () => void;
  onNavigateToReservations?: (excursionId: string) => void;
  autoOpenCreate?: boolean;
  initialCreateDate?: string | null;
  onAutoOpenConsumed?: () => void;
  initialDetailExcursionId?: string | null;
  onDetailContextConsumed?: () => void;
  initialExcursions?: ExcursaoRegistro[];
  initialError?: string | null;
}

interface FilterState {
  busca: string;
  destino: string;
  status: string;
  data_inicio: string;
  data_fim: string;
}

const DEFAULT_FILTERS: FilterState = {
  busca: '',
  destino: '',
  status: '',
  data_inicio: '',
  data_fim: '',
};

const QUICK_VEHICLE_DEFAULT = {
  nome_identificacao: '',
  tipo_transporte: 'ONIBUS_EXECUTIVO',
  capacidade_legal_passageiros: '44',
  qtd_assentos_fisicos_passageiros: '44',
};

const QUICK_BOARDING_DEFAULT = {
  nome_ponto: '',
  cidade: '',
  uf: 'SP',
  endereco_completo: '',
};

export function ExcursionsModule({
  user,
  client = odysseyClient,
  onBackToDashboard,
  onRequestLogin,
  onExcursionsChanged,
  onNavigateToReservations,
  autoOpenCreate = false,
  initialCreateDate = null,
  onAutoOpenConsumed,
  initialDetailExcursionId = null,
  onDetailContextConsumed,
  initialExcursions,
  initialError = null,
}: ExcursionsModuleProps) {
  const canRead = hasPermission(user, 'excursoes:ler');
  const canWrite = hasPermission(user, 'excursoes:escrever');
  const canConclude = hasPermission(user, 'excursoes:concluir');
  const canManageCadastros = hasPermission(user, 'cadastros:escrever');
  const canReadCadastros = hasPermission(user, 'cadastros:ler');

  const [viewMode, setViewMode] = useState<'lista' | 'calendario'>('lista');
  const [excursions, setExcursions] = useState<ExcursaoRegistro[]>(
    initialExcursions ?? []
  );
  const [vehicles, setVehicles] = useState<VeiculoRegistro[]>([]);
  const [boardingPoints, setBoardingPoints] = useState<PontoEmbarqueRegistro[]>(
    []
  );
  const [suppliers, setSuppliers] = useState<FornecedorRegistro[]>([]);

  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [appliedFilters, setAppliedFilters] =
    useState<FilterState>(DEFAULT_FILTERS);

  const [isLoading, setIsLoading] = useState(
    Boolean(user && canRead && initialExcursions === undefined)
  );
  const [listError, setListError] = useState<string | null>(initialError);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingDetail, setEditingDetail] =
    useState<ExcursaoDetalheResponse | null>(null);
  const [formState, setFormState] = useState<ExcursionFormState>(() =>
    createDefaultExcursionFormState()
  );
  const [formErrors, setFormErrors] = useState<ExcursionFormErrors>({});
  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);
  const [isLoadingFormDeps, setIsLoadingFormDeps] = useState(false);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const idempotencyKeyRef = useRef<string>(generateExcursionIdempotencyKey());

  // Inline quick creation inside Excursão form
  const [showQuickVehicle, setShowQuickVehicle] = useState(false);
  const [quickVehicle, setQuickVehicle] = useState(QUICK_VEHICLE_DEFAULT);
  const [quickVehicleError, setQuickVehicleError] = useState<string | null>(
    null
  );
  const [isSavingQuickVehicle, setIsSavingQuickVehicle] = useState(false);

  const [showQuickBoarding, setShowQuickBoarding] = useState(false);
  const [quickBoarding, setQuickBoarding] = useState(QUICK_BOARDING_DEFAULT);
  const [quickBoardingError, setQuickBoardingError] = useState<string | null>(
    null
  );
  const [isSavingQuickBoarding, setIsSavingQuickBoarding] = useState(false);

  // Detail modal state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailData, setDetailData] =
    useState<ExcursaoDetalheResponse | null>(null);

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState<ExcursaoRegistro | null>(
    null
  );
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const loadExcursions = useCallback(
    async (activeFilters: FilterState) => {
      if (!user || !canRead) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setListError(null);
      try {
        const payload = {
          ...(activeFilters.busca.trim()
            ? { busca: activeFilters.busca.trim() }
            : {}),
          ...(activeFilters.destino.trim()
            ? { destino: activeFilters.destino.trim() }
            : {}),
          ...(activeFilters.status ? { status: activeFilters.status } : {}),
          ...(activeFilters.data_inicio
            ? { data_inicio: activeFilters.data_inicio }
            : {}),
          ...(activeFilters.data_fim
            ? { data_fim: activeFilters.data_fim }
            : {}),
        };
        const rows = await client.listarExcursoes(payload);
        setExcursions(Array.isArray(rows) ? rows : []);
      } catch (err) {
        setListError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar as excursões no Cloud Firestore.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [user, canRead, client]
  );

  const loadFormDependencies = useCallback(async (): Promise<{
    loadedVehicles: VeiculoRegistro[];
    loadedPoints: PontoEmbarqueRegistro[];
  }> => {
    if (!user || !canReadCadastros) {
      return { loadedVehicles: vehicles, loadedPoints: boardingPoints };
    }
    setIsLoadingFormDeps(true);
    try {
      const [veicRows, ptRows] = await Promise.all([
        client.listarVeiculos(),
        client.listarPontosEmbarque(),
      ]);
      const activeVehicles = (Array.isArray(veicRows) ? veicRows : []).filter(
        (v) => v.status === 'ATIVO'
      );
      const activePoints = (Array.isArray(ptRows) ? ptRows : []).filter(
        (p) => p.status !== 'INATIVO'
      );
      setVehicles(activeVehicles);
      setBoardingPoints(activePoints);
      return { loadedVehicles: activeVehicles, loadedPoints: activePoints };
    } catch (err) {
      setFormSubmitError(
        err instanceof Error
          ? err.message
          : 'Falha ao carregar veículos e pontos de embarque.'
      );
      return { loadedVehicles: vehicles, loadedPoints: boardingPoints };
    } finally {
      setIsLoadingFormDeps(false);
    }
  }, [user, canReadCadastros, client, vehicles, boardingPoints]);

  useEffect(() => {
    if (!user || !canRead) {
      setIsLoading(false);
      return;
    }
    if (
      initialExcursions !== undefined &&
      appliedFilters === DEFAULT_FILTERS
    ) {
      return;
    }
    void loadExcursions(appliedFilters);
  }, [user, canRead, appliedFilters, loadExcursions, initialExcursions]);

  const openCreateModal = useCallback(async (prefillDateIso?: string) => {
    if (!canWrite) return;
    setEditingDetail(null);
    setFormErrors({});
    setFormSubmitError(null);
    setShowQuickVehicle(false);
    setShowQuickBoarding(false);
    setQuickVehicleError(null);
    setQuickBoardingError(null);
    idempotencyKeyRef.current = generateExcursionIdempotencyKey();

    setFormState(() => {
      const base = createDefaultExcursionFormState();
      if (!prefillDateIso) return base;
      return {
        ...base,
        data_saida: prefillDateIso,
        data_retorno: prefillDateIso,
        data_limite_quitacao: prefillDateIso,
      };
    });
    setFormOpen(true);

    const { loadedVehicles, loadedPoints } = await loadFormDependencies();
    setFormState((prev) =>
      createDefaultExcursionFormState({
        defaultVehicle: loadedVehicles[0] ?? null,
        defaultBoardingId: loadedPoints[0]?.id ?? prev.id_ponto_embarque,
      })
    );
    if (prefillDateIso) {
      setFormState((prev) => ({
        ...prev,
        data_saida: prefillDateIso,
        data_retorno: prev.data_retorno < prefillDateIso ? prefillDateIso : prev.data_retorno,
        data_limite_quitacao: prefillDateIso,
      }));
    }
  }, [canWrite, loadFormDependencies]);

  const openEditModal = useCallback(
    async (idExcursao: string) => {
      if (!canWrite) return;
      setFormErrors({});
      setFormSubmitError(null);
      setShowQuickVehicle(false);
      setShowQuickBoarding(false);
      setFormOpen(true);
      setIsLoadingFormDeps(true);
      try {
        const [detalhe] = await Promise.all([
          client.detalharExcursao(idExcursao),
          loadFormDependencies(),
        ]);
        setEditingDetail(detalhe);
        setFormState(formStateFromExcursionDetail(detalhe));
      } catch (err) {
        setFormSubmitError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar os dados da excursão para edição.'
        );
      } finally {
        setIsLoadingFormDeps(false);
      }
    },
    [canWrite, client, loadFormDependencies]
  );

  const openDetailModal = useCallback(
    async (idExcursao: string) => {
      setDetailOpen(true);
      setDetailLoading(true);
      setDetailError(null);
      setDetailData(null);
      try {
        const [detail, ptRows, fornRows] = await Promise.all([
          client.detalharExcursao(idExcursao),
          boardingPoints.length === 0 && canReadCadastros
            ? client.listarPontosEmbarque()
            : Promise.resolve(boardingPoints),
          suppliers.length === 0 && canReadCadastros
            ? client.listarFornecedores()
            : Promise.resolve(suppliers),
        ]);
        setDetailData(detail);
        if (Array.isArray(ptRows) && boardingPoints.length === 0) {
          setBoardingPoints(ptRows);
        }
        if (Array.isArray(fornRows) && suppliers.length === 0) {
          setSuppliers(fornRows);
        }
      } catch (err) {
        setDetailError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar os detalhes da excursão.'
        );
      } finally {
        setDetailLoading(false);
      }
    },
    [client, boardingPoints, suppliers, canReadCadastros]
  );

  const refreshDetailSilently = useCallback(
    async (idExcursao: string) => {
      const detail = await client.detalharExcursao(idExcursao);
      setDetailData(detail);
    },
    [client]
  );

  useEffect(() => {
    if (autoOpenCreate && user && canWrite) {
      void openCreateModal(initialCreateDate || undefined);
      onAutoOpenConsumed?.();
    }
  }, [autoOpenCreate, initialCreateDate, user, canWrite, openCreateModal, onAutoOpenConsumed]);

  useEffect(() => {
    if (initialDetailExcursionId && user && canRead) {
      void openDetailModal(initialDetailExcursionId);
      onDetailContextConsumed?.();
    }
  }, [initialDetailExcursionId, user, canRead, openDetailModal, onDetailContextConsumed]);

  const updateFormField = <K extends keyof ExcursionFormState>(
    field: K,
    value: ExcursionFormState[K]
  ) => {
    if (!editingDetail) {
      idempotencyKeyRef.current = generateExcursionIdempotencyKey();
    }
    setFormState((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'id_veiculo' && !editingDetail) {
        const selected = vehicles.find((v) => v.id === value);
        if (selected) {
          next.capacidade_legal_passageiros = String(
            selected.capacidade_legal_passageiros
          );
          const capNum = Number(selected.capacidade_legal_passageiros || 1);
          const curBase = Number(prev.qtd_base_planejada || 1);
          if (!Number.isFinite(curBase) || curBase > capNum) {
            next.qtd_base_planejada = String(Math.max(1, Math.round(capNum * 0.7)));
          }
        }
      }
      return next;
    });
    setFormErrors((prev) => {
      if (!prev[field]) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
    setFormSubmitError(null);
  };

  const handleQuickVehicleSave = async () => {
    if (!canManageCadastros) return;
    const nome = quickVehicle.nome_identificacao.trim();
    const cap = Number(quickVehicle.capacidade_legal_passageiros);
    const assentos = Number(quickVehicle.qtd_assentos_fisicos_passageiros);

    if (nome.length < 3) {
      setQuickVehicleError('Informe a identificação do veículo (ex.: Ônibus Marcopolo G8).');
      return;
    }
    if (!Number.isInteger(cap) || cap < 1 || !Number.isInteger(assentos) || assentos < 1) {
      setQuickVehicleError('Capacidade e assentos físicos devem ser inteiros maiores que zero.');
      return;
    }
    if (cap > assentos) {
      setQuickVehicleError('A capacidade legal não pode superar a quantidade física de assentos.');
      return;
    }

    setIsSavingQuickVehicle(true);
    setQuickVehicleError(null);
    try {
      const created = await client.salvarVeiculo({
        nome_identificacao: nome,
        tipo_transporte: quickVehicle.tipo_transporte,
        capacidade_legal_passageiros: cap,
        qtd_assentos_fisicos_passageiros: assentos,
        status: 'ATIVO',
      });
      setVehicles((prev) => [...prev, created]);
      updateFormField('id_veiculo', created.id);
      setFormState((prev) => ({
        ...prev,
        id_veiculo: created.id,
        capacidade_legal_passageiros: String(created.capacidade_legal_passageiros),
        qtd_base_planejada: String(
          Math.min(
            Number(prev.qtd_base_planejada || 1) || cap,
            created.capacidade_legal_passageiros
          )
        ),
      }));
      setQuickVehicle(QUICK_VEHICLE_DEFAULT);
      setShowQuickVehicle(false);
    } catch (err) {
      setQuickVehicleError(
        err instanceof Error ? err.message : 'Erro ao cadastrar veículo.'
      );
    } finally {
      setIsSavingQuickVehicle(false);
    }
  };

  const handleQuickBoardingSave = async () => {
    if (!canManageCadastros) return;
    const nome = quickBoarding.nome_ponto.trim();
    const cidade = quickBoarding.cidade.trim();
    const uf = quickBoarding.uf.trim().toUpperCase();

    if (nome.length < 2 || cidade.length < 2 || !/^[A-Z]{2}$/.test(uf)) {
      setQuickBoardingError(
        'Informe nome do ponto, cidade e UF válida (2 letras).'
      );
      return;
    }

    setIsSavingQuickBoarding(true);
    setQuickBoardingError(null);
    try {
      const created = await client.salvarPontoEmbarque({
        nome_ponto: nome,
        cidade,
        uf,
        endereco_completo: quickBoarding.endereco_completo.trim(),
        status: 'ATIVO',
      });
      setBoardingPoints((prev) => [...prev, created]);
      updateFormField('id_ponto_embarque', created.id);
      setQuickBoarding(QUICK_BOARDING_DEFAULT);
      setShowQuickBoarding(false);
    } catch (err) {
      setQuickBoardingError(
        err instanceof Error ? err.message : 'Erro ao cadastrar ponto de embarque.'
      );
    } finally {
      setIsSavingQuickBoarding(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingForm || !canWrite) return;

    const occupiedCount = editingDetail
      ? getActiveOccupiedCount(editingDetail.excursao)
      : 0;

    const validation = validateExcursionForm(formState, {
      vehicles,
      occupiedCount,
      isEdit: Boolean(editingDetail),
    });

    if (!validation.valid) {
      setFormErrors(validation.errors);
      setFormSubmitError(validation.firstError);
      return;
    }

    setIsSubmittingForm(true);
    setFormSubmitError(null);

    try {
      if (editingDetail) {
        const payload = buildAtualizarExcursaoPayload(
          editingDetail.excursao.id,
          formState,
          validation,
          editingDetail
        );
        const updated = await client.atualizarExcursao(payload);
        setFeedbackMessage(
          `Excursão "${updated.excursao.titulo}" atualizada e registrada no Cloud Firestore.`
        );
      } else {
        const payload = buildCriarExcursaoPayload(
          formState,
          validation,
          idempotencyKeyRef.current
        );
        const created = await client.criarExcursao(payload);
        setFeedbackMessage(
          created.idempotente
            ? `Excursão "${created.excursao.titulo}" recuperada via proteção contra duplicidade.`
            : `Excursão "${created.excursao.titulo}" criada com sucesso no Cloud Firestore.`
        );
      }

      setFormOpen(false);
      setEditingDetail(null);
      await loadExcursions(appliedFilters);
      onExcursionsChanged?.();
    } catch (err) {
      setFormSubmitError(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar excursão no Cloud Firestore.'
      );
    } finally {
      setIsSubmittingForm(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || isCancelling || !canWrite) return;

    const reasonTrimmed = cancelReason.trim();
    if (reasonTrimmed.length < 3) {
      setCancelError('Informe o motivo do cancelamento (mínimo 3 caracteres).');
      return;
    }

    setIsCancelling(true);
    setCancelError(null);
    try {
      const res = await client.cancelarExcursao({
        id_excursao: cancelTarget.id,
        motivo: reasonTrimmed,
      });
      setFeedbackMessage(
        `Excursão "${res.excursao.titulo}" cancelada logicamente (status CANCELADA). Histórico preservado (${res.reservas_vinculadas} reservas e ${res.movimentacoes_vinculadas} registros financeiros mantidos).`
      );
      setCancelTarget(null);
      setCancelReason('');
      if (detailData?.excursao.id === res.excursao.id) {
        setDetailOpen(false);
        setDetailData(null);
      }
      await loadExcursions(appliedFilters);
      onExcursionsChanged?.();
    } catch (err) {
      setCancelError(
        err instanceof Error
          ? err.message
          : 'Não foi possível cancelar a excursão.'
      );
    } finally {
      setIsCancelling(false);
    }
  };

  const summary = useMemo(() => {
    const ativas = excursions.filter(
      (e) => e.status !== 'CANCELADA' && e.status !== 'CONCLUIDA'
    );
    const totalVagasDisponiveis = ativas.reduce(
      (acc, e) => acc + calculateAvailableSpots(e),
      0
    );
    const totalPassageirosAtivos = ativas.reduce(
      (acc, e) => acc + Number(e.qtd_passageiros_totais_ativos || 0),
      0
    );
    return {
      total: excursions.length,
      ativas: ativas.length,
      vagas: totalVagasDisponiveis,
      passageiros: totalPassageirosAtivos,
    };
  }, [excursions]);

  const hasFiltersApplied = Boolean(
    appliedFilters.busca ||
      appliedFilters.destino ||
      appliedFilters.status ||
      appliedFilters.data_inicio ||
      appliedFilters.data_fim
  );

  // Tela quando usuário está apenas no modo visualização sem login Google
  if (!user) {
    return (
      <main className="page-content">
        <div className="welcome-row">
          <div>
            <div className="eyebrow">
              <Bus size={14} />
              GESTÃO OPERACIONAL DE EXCURSÕES
            </div>
            <h1>Excursões</h1>
            <p>
              Crie, acompanhe vagas em tempo real, edite e gerencie todas as
              saídas da Odyssey Tur diretamente no Cloud Firestore.
            </p>
          </div>
          <div className="welcome-actions flex-wrap">
            <Button type="button" variant="outline" onClick={onBackToDashboard}>
              <ArrowLeft />
              Voltar ao painel
            </Button>
          </div>
        </div>

        <section className="content-band" aria-label="Autenticação necessária">
          <div className="empty-state">
            <Lock size={28} />
            <h3>Autenticação necessária para operar Excursões</h3>
            <p>
              Para consultar, criar, editar ou cancelar excursões reais com
              auditoria e persistência no Cloud Firestore, entre com seu usuário e
              senha autorizados.
            </p>
            {onRequestLogin && (
              <Button type="button" onClick={onRequestLogin}>
                <LogIn size={16} />
                Entrar no sistema
              </Button>
            )}
          </div>
        </section>
      </main>
    );
  }

  // Bloqueio RBAC se usuário autenticado não tem excursoes:ler
  if (!canRead) {
    return (
      <main className="page-content">
        <div className="welcome-row">
          <div>
            <div className="eyebrow">
              <Lock size={14} />
              CONTROLE DE ACESSO RBAC
            </div>
            <h1>Excursões</h1>
            <p>Módulo operacional protegido por perfil de acesso.</p>
          </div>
          <div className="welcome-actions flex-wrap">
            <Button type="button" variant="outline" onClick={onBackToDashboard}>
              <ArrowLeft />
              Voltar ao painel
            </Button>
          </div>
        </div>

        <section className="content-band">
          <div className="empty-state">
            <Lock size={28} />
            <h3>Acesso restrito pelo perfil {user.perfil}</h3>
            <p>
              Seu usuário não possui a permissão <code>excursoes:ler</code> para
              consultar o módulo de Excursões.
            </p>
          </div>
        </section>
      </main>
    );
  }

  const editOccupied = editingDetail
    ? getActiveOccupiedCount(editingDetail.excursao)
    : 0;
  const editNextStatuses = editingDetail
    ? getAllowedNextStatuses(editingDetail.excursao.status, canConclude)
    : [];

  return (
    <main className="page-content">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <Bus size={14} />
            OPERAÇÃO INTEGRADA AO CLOUD FIRESTORE
          </div>
          <h1>Excursões</h1>
          <p>
            Cadastre viagens, acompanhe vagas disponíveis, consulte detalhes de
            embarque e mantenha o histórico protegido por auditoria.
          </p>
        </div>

        <div className="welcome-actions flex-wrap">
          <div className="inline-flex rounded-xl border border-white/10 bg-black/25 p-1">
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'lista' ? 'default' : 'ghost'}
              onClick={() => setViewMode('lista')}
            >
              <Bus size={14} />
              Lista operacional
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'calendario' ? 'default' : 'ghost'}
              onClick={() => setViewMode('calendario')}
            >
              <CalendarDays size={14} />
              Calendário de saídas
            </Button>
          </div>
          <Button type="button" variant="outline" onClick={onBackToDashboard}>
            <ArrowLeft />
            Voltar ao painel
          </Button>
          {canWrite && (
            <Button type="button" onClick={() => void openCreateModal()}>
              <Plus />
              Nova excursão
            </Button>
          )}
        </div>
      </div>

      {/* Resumo rápido */}
      <section className="metrics" aria-label="Resumo das excursões listadas">
        <div className="metric">
          <div className="metric-label">
            Total listado
            <Bus strokeWidth={1.7} />
          </div>
          <div className="metric-value">{summary.total}</div>
          <div className="metric-caption">Excursões no filtro atual</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Saídas ativas
            <CalendarDays strokeWidth={1.7} />
          </div>
          <div className="metric-value">{summary.ativas}</div>
          <div className="metric-caption">Exceto concluídas/canceladas</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Passageiros ativos
            <Users strokeWidth={1.7} />
          </div>
          <div className="metric-value">{summary.passageiros}</div>
          <div className="metric-caption">Reservas não canceladas</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Vagas disponíveis
            <Ticket strokeWidth={1.7} />
          </div>
          <div className="metric-value">{summary.vagas}</div>
          <div className="metric-caption">Capacidade restante nas ativas</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Perfil operacional
            <CheckCircle2 strokeWidth={1.7} />
          </div>
          <div className="metric-value metric-text">{formatPerfil(user.perfil)}</div>
          <div className="metric-caption">
            {canWrite ? 'Edição habilitada' : 'Somente leitura'}
          </div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Origem dos dados
            <RefreshCw strokeWidth={1.7} />
          </div>
          <div className="metric-value metric-text">Cloud Firestore</div>
          <div className="metric-caption">Sincronização em tempo real</div>
        </div>
      </section>

      {feedbackMessage && (
        <div
          role="status"
          className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 backdrop-blur-md px-4 py-3 text-sm text-emerald-100"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-400" />
            <span>{feedbackMessage}</span>
          </div>
          <button
            type="button"
            className="text-xs font-medium text-emerald-300 hover:text-emerald-100 underline min-h-8 px-2 cursor-pointer"
            onClick={() => setFeedbackMessage(null)}
          >
            Dispensar
          </button>
        </div>
      )}

      {listError && (
        <div
          role="alert"
          className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-500/10 backdrop-blur-md px-4 py-3 text-sm text-red-100"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-400" />
            <span>{listError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadExcursions(appliedFilters)}
          >
            <RefreshCw size={14} />
            Tentar novamente
          </Button>
        </div>
      )}

      {/* Barra de busca e filtros */}
      <section className="content-band mb-5" aria-label="Filtros de excursões">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedFilters({ ...filters });
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div className="lg:col-span-2">
            <label
              htmlFor="exc-filter-busca"
              className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Buscar por nome ou código
            </label>
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                id="exc-filter-busca"
                type="text"
                value={filters.busca}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, busca: e.target.value }))
                }
                placeholder="Ex.: Aparecida, Campos, ODY-..."
                className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 pl-9 pr-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="exc-filter-destino"
              className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Destino
            </label>
            <input
              id="exc-filter-destino"
              type="text"
              value={filters.destino}
              onChange={(e) =>
                setFilters((f) => ({ ...f, destino: e.target.value }))
              }
              placeholder="Cidade ou UF"
              className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
            />
          </div>

          <div>
            <label
              htmlFor="exc-filter-status"
              className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Status
            </label>
            <select
              id="exc-filter-status"
              value={filters.status}
              onChange={(e) => {
                const next = { ...filters, status: e.target.value };
                setFilters(next);
                setAppliedFilters(next);
              }}
              className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
            >
              <option value="">Todos os status</option>
              <option value="ATIVAS">Somente ativas</option>
              {Object.entries(EXCURSAO_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2 lg:col-span-1">
            <div>
              <label
                htmlFor="exc-filter-inicio"
                className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
              >
                Saída de
              </label>
              <input
                id="exc-filter-inicio"
                type="date"
                value={filters.data_inicio}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, data_inicio: e.target.value }))
                }
                className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
              />
            </div>
            <div>
              <label
                htmlFor="exc-filter-fim"
                className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
              >
                Até
              </label>
              <input
                id="exc-filter-fim"
                type="date"
                value={filters.data_fim}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, data_fim: e.target.value }))
                }
                className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              size="sm"
              className="min-h-11 sm:min-h-9 flex-1 sm:flex-none"
              disabled={isLoading}
            >
              <Filter size={14} />
              Filtrar
            </Button>
            {hasFiltersApplied && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 sm:min-h-9"
                onClick={() => {
                  setFilters(DEFAULT_FILTERS);
                  setAppliedFilters(DEFAULT_FILTERS);
                }}
              >
                Limpar
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Atualizar lista de excursões"
              className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9"
              disabled={isLoading}
              onClick={() => void loadExcursions(appliedFilters)}
            >
              <RefreshCw
                size={15}
                className={isLoading ? 'animate-spin' : undefined}
              />
            </Button>
          </div>
        </form>
      </section>

      {viewMode === 'calendario' ? (
        <ExcursionCalendar
          standalone
          events={excursions.map((item, idx) =>
            mapExcursaoRegistroToCalendarEvent(item, idx)
          )}
          onViewDetails={(ev) => {
            if (ev.excursaoId) void openDetailModal(ev.excursaoId);
          }}
          onEditEvent={
            canWrite
              ? (ev) => {
                  if (ev.excursaoId) void openEditModal(ev.excursaoId);
                }
              : undefined
          }
          onReserveEvent={
            onNavigateToReservations
              ? (ev) => {
                  if (ev.excursaoId) onNavigateToReservations(ev.excursaoId);
                }
              : undefined
          }
          onCreateExcursion={
            canWrite ? (dateIso) => void openCreateModal(dateIso) : undefined
          }
        />
      ) : (
      <>
      {/* Lista de excursões */}
      <section className="content-band" aria-label="Lista de excursões">
        <div className="section-heading mb-4">
          <div>
            <h2>
              <Bus />
              Excursões cadastradas
            </h2>
            <p>
              {isLoading
                ? 'Sincronizando registros do Cloud Firestore...'
                : `${excursions.length} ${excursions.length === 1 ? 'excursão encontrada' : 'excursões encontradas'}`}
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="empty-state">
            <Loader2 size={28} className="animate-spin" />
            <h3>Carregando excursões...</h3>
            <p>Consultando registros no Cloud Firestore.</p>
          </div>
        ) : excursions.length === 0 ? (
          <div className="empty-state">
            <Bus size={28} />
            <h3>
              {hasFiltersApplied
                ? 'Nenhuma excursão encontrada para os filtros informados.'
                : 'Nenhuma excursão cadastrada.'}
            </h3>
            <p>
              {hasFiltersApplied
                ? 'Ajuste a busca, período ou status para visualizar outras viagens.'
                : 'Cadastre a primeira excursão da Odyssey Tur para liberar reservas e mapa de assentos.'}
            </p>
            <div className="flex flex-wrap gap-2 justify-center">
              {hasFiltersApplied && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setFilters(DEFAULT_FILTERS);
                    setAppliedFilters(DEFAULT_FILTERS);
                  }}
                >
                  Limpar filtros
                </Button>
              )}
              {canWrite && (
                <Button type="button" onClick={() => void openCreateModal()}>
                  <Plus size={15} />
                  Nova excursão
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Visão Desktop */}
            <table className="occupancy-table">
              <thead>
                <tr>
                  <th>Excursão / Destino</th>
                  <th>Saída</th>
                  <th>Embarque e Veículo</th>
                  <th>Vagas / Ocupação</th>
                  <th>Valor</th>
                  <th>Status</th>
                  <th className="text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {excursions.map((exc) => {
                  const cap = Number(exc.capacidade_legal_passageiros || 0);
                  const ocupados = Number(
                    exc.qtd_passageiros_totais_ativos || 0
                  );
                  const vagas = calculateAvailableSpots(exc);
                  const pct =
                    cap > 0 ? Math.min(100, Math.round((ocupados / cap) * 100)) : 0;
                  const tone = getExcursionVisualStatus(exc);
                  const isTerminal =
                    exc.status === 'CONCLUIDA' || exc.status === 'CANCELADA';

                  return (
                    <tr key={exc.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => void openDetailModal(exc.id)}
                          className="text-left font-semibold text-slate-100 hover:text-sky-400 transition-colors cursor-pointer bg-transparent border-0 p-0"
                        >
                          {exc.titulo}
                        </button>
                        <small>
                          {exc.destino}
                          {exc.uf_destino ? ` - ${exc.uf_destino}` : ''} ·{' '}
                          {exc.codigo_excursao}
                        </small>
                      </td>
                      <td className="tabular-nums">
                        <div className="font-medium text-slate-100">
                          {formatDateBr(exc.data_saida)}
                        </div>
                        <small>
                          {exc.hora_saida || '06:00'} · Ret.{' '}
                          {formatDateBr(exc.data_retorno)}
                        </small>
                      </td>
                      <td>
                        <div className="text-slate-200">
                          {exc.veiculo_nome || 'Veículo vinculado'}
                        </div>
                        <small>
                          {exc.local_embarque_resumo || 'Embarque a definir'}
                        </small>
                      </td>
                      <td>
                        <div className="text-xs font-medium text-slate-200 tabular-nums">
                          {exc.status === 'CANCELADA'
                            ? `0 vagas (${cap} cap.)`
                            : `${vagas} vagas de ${cap}`}
                        </div>
                        <div className="occupancy-cell mt-1">
                          <progress
                            className={`progress-${tone}`}
                            max={100}
                            value={pct}
                          />
                          <strong>{pct}%</strong>
                        </div>
                      </td>
                      <td className="font-medium whitespace-nowrap text-slate-100 tabular-nums">
                        {formatCurrencyBrl(exc.preco_venda_padrao)}
                      </td>
                      <td>
                        <span className={`status-badge status-${tone}`}>
                          <span />
                          {formatStatusExcursao(exc.status)}
                        </span>
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Detalhar ${exc.titulo}`}
                            onClick={() => void openDetailModal(exc.id)}
                          >
                            <Eye size={13} />
                            Detalhes
                          </Button>
                          {canWrite && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isTerminal}
                                aria-label={`Editar ${exc.titulo}`}
                                onClick={() => void openEditModal(exc.id)}
                              >
                                <Pencil size={13} />
                                Editar
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isTerminal}
                                aria-label={`Cancelar ${exc.titulo}`}
                                className="text-red-300 border-red-400/25 bg-red-500/10 hover:bg-red-500/20 hover:border-red-400/40 hover:text-red-200"
                                onClick={() => {
                                  setCancelTarget(exc);
                                  setCancelReason('');
                                  setCancelError(null);
                                }}
                              >
                                <Ban size={13} />
                                Cancelar
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Visão Mobile (cards empilhados, área de toque >= 44px) */}
            <div className="occupancy-mobile-list">
              {excursions.map((exc) => {
                const cap = Number(exc.capacidade_legal_passageiros || 0);
                const ocupados = Number(
                  exc.qtd_passageiros_totais_ativos || 0
                );
                const vagas = calculateAvailableSpots(exc);
                const pct =
                  cap > 0 ? Math.min(100, Math.round((ocupados / cap) * 100)) : 0;
                const tone = getExcursionVisualStatus(exc);
                const isTerminal =
                  exc.status === 'CONCLUIDA' || exc.status === 'CANCELADA';

                return (
                  <div
                    key={exc.id}
                    className="occupancy-mobile-card space-y-3 cursor-default"
                  >
                    <div className="occupancy-mobile-top">
                      <div>
                        <strong>{exc.titulo}</strong>
                        <span>
                          {exc.destino}
                          {exc.uf_destino ? ` - ${exc.uf_destino}` : ''} ·{' '}
                          {formatDateBr(exc.data_saida)} às{' '}
                          {exc.hora_saida || '06:00'}
                        </span>
                      </div>
                      <span className={`status-badge status-${tone}`}>
                        <span />
                        {formatStatusExcursao(exc.status)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-400">
                      <div>
                        <span className="block text-[11px]">Vagas</span>
                        <strong className="text-slate-100 tabular-nums">
                          {exc.status === 'CANCELADA'
                            ? 'Cancelada'
                            : `${vagas} / ${cap} disponíveis`}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[11px]">Valor/pessoa</span>
                        <strong className="text-slate-100 tabular-nums">
                          {formatCurrencyBrl(exc.preco_venda_padrao)}
                        </strong>
                      </div>
                    </div>

                    <div className="occupancy-mobile-bottom">
                      <span>
                        {exc.local_embarque_resumo ||
                          exc.veiculo_nome ||
                          exc.codigo_excursao}
                      </span>
                      <div className="occupancy-cell">
                        <progress
                          className={`progress-${tone}`}
                          max={100}
                          value={pct}
                        />
                        <strong>{pct}%</strong>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 flex-1"
                        onClick={() => void openDetailModal(exc.id)}
                      >
                        <Eye size={15} />
                        Detalhes
                      </Button>
                      {canWrite && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isTerminal}
                            className="min-h-11 flex-1"
                            onClick={() => void openEditModal(exc.id)}
                          >
                            <Pencil size={15} />
                            Editar
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isTerminal}
                            className="min-h-11 text-red-300 border-red-400/25 bg-red-500/10 hover:bg-red-500/20 hover:border-red-400/40 hover:text-red-200"
                            onClick={() => {
                              setCancelTarget(exc);
                              setCancelReason('');
                              setCancelError(null);
                            }}
                          >
                            <Ban size={15} />
                            Cancelar
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
      </>
      )}

      {/* Modal Criar / Editar Excursão */}
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open && !isSubmittingForm) {
            setFormOpen(false);
            setEditingDetail(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogTitle>
            {editingDetail ? 'Editar excursão' : 'Nova excursão'}
          </DialogTitle>
          <DialogDescription>
            {editingDetail
              ? `Atualize os dados operacionais de ${editingDetail.excursao.codigo_excursao}. A auditoria registra todas as alterações.`
              : 'Preencha os dados da viagem. Os assentos serão gerados automaticamente com base no veículo selecionado.'}
          </DialogDescription>

          {isLoadingFormDeps ? (
            <div className="py-10 flex flex-col items-center gap-2 text-sm text-slate-400">
              <Loader2 size={24} className="animate-spin text-sky-400" />
              <span>Carregando dados no Cloud Firestore...</span>
            </div>
          ) : (
            <form onSubmit={handleFormSubmit} className="space-y-4">
              {formSubmitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 p-3 text-xs text-red-200"
                >
                  <AlertTriangle size={16} className="shrink-0 mt-0.5 text-red-400" />
                  <span>{formSubmitError}</span>
                </div>
              )}

              <fieldset className="fieldset-card space-y-3">
                <legend>Informações gerais e destino</legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="exc-form-titulo"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      Nome da excursão *
                    </label>
                    <input
                      id="exc-form-titulo"
                      type="text"
                      value={formState.titulo}
                      onChange={(e) => updateFormField('titulo', e.target.value)}
                      placeholder="Ex.: Aparecida do Norte — Feriado"
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                    {formErrors.titulo && (
                      <p className="text-[11px] text-red-400 mt-1">
                        {formErrors.titulo}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="exc-form-modalidade"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      Modalidade
                    </label>
                    <select
                      id="exc-form-modalidade"
                      value={formState.modalidade}
                      onChange={(e) =>
                        updateFormField('modalidade', e.target.value)
                      }
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    >
                      {Object.entries(MODALIDADE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="exc-form-destino"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      Destino *
                    </label>
                    <CityAutocomplete
                      id="exc-form-destino"
                      value={formState.destino}
                      ufValue={formState.uf_destino}
                      onChange={(val) => updateFormField('destino', val)}
                      onSelectCity={(city) => {
                        updateFormField('destino', city.nome);
                        updateFormField('uf_destino', city.uf);
                      }}
                      placeholder="Ex.: Aparecida"
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                    {formErrors.destino && (
                      <p className="text-[11px] text-red-400 mt-1">
                        {formErrors.destino}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="exc-form-uf"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      UF
                    </label>
                    <input
                      id="exc-form-uf"
                      type="text"
                      maxLength={2}
                      value={formState.uf_destino}
                      onChange={(e) =>
                        updateFormField(
                          'uf_destino',
                          e.target.value.toUpperCase()
                        )
                      }
                      placeholder="SP"
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 uppercase focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                      {formErrors.uf_destino && (
                        <p className="text-[11px] text-red-400 mt-1">
                          {formErrors.uf_destino}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Cidades do roteiro (múltiplas paradas opcionais) */}
                  <div className="rounded-xl border border-white/10 bg-black/20 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-medium text-slate-200 block">
                          Cidades do roteiro (paradas opcionais)
                        </span>
                        <span className="text-[11px] text-slate-400">
                          Opcional: adicione escalas intermediárias ou múltiplos destinos em ordem de visita.
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          updateFormField('cidades_roteiro', [
                            ...formState.cidades_roteiro,
                            {
                              cidade: '',
                              uf: formState.uf_destino || '',
                              ordem: formState.cidades_roteiro.length + 1,
                              qtd_noites: 0,
                              observacoes: '',
                            },
                          ])
                        }
                      >
                        <Plus size={13} />
                        Adicionar parada
                      </Button>
                    </div>

                    {formState.cidades_roteiro.length > 0 && (
                      <div className="space-y-2">
                        {formState.cidades_roteiro.map((parada, idx) => (
                          <div
                            key={`parada-${idx}`}
                            className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-lg border border-white/10 bg-slate-950/60 p-2"
                          >
                            <span className="sm:col-span-1 text-[11px] font-semibold text-sky-300 tabular-nums">
                              #{idx + 1}
                            </span>
                            <div className="sm:col-span-4">
                              <CityAutocomplete
                                placeholder="Cidade *"
                                value={parada.cidade}
                                ufValue={parada.uf || ''}
                                onChange={(val) => {
                                  const next = formState.cidades_roteiro.map((it, i) =>
                                    i === idx ? { ...it, cidade: val } : it
                                  );
                                  updateFormField('cidades_roteiro', next);
                                }}
                                onSelectCity={(city) => {
                                  const next = formState.cidades_roteiro.map((it, i) =>
                                    i === idx ? { ...it, cidade: city.nome, uf: city.uf } : it
                                  );
                                  updateFormField('cidades_roteiro', next);
                                }}
                                className="w-full min-h-9 rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-slate-100"
                              />
                            </div>
                            <input
                              type="text"
                              maxLength={2}
                              placeholder="UF"
                              value={parada.uf || ''}
                              onChange={(e) => {
                                const next = formState.cidades_roteiro.map((it, i) =>
                                  i === idx
                                    ? { ...it, uf: e.target.value.toUpperCase() }
                                    : it
                                );
                                updateFormField('cidades_roteiro', next);
                              }}
                              className="sm:col-span-1 min-h-9 rounded-lg border border-white/10 bg-black/30 px-2 text-xs text-slate-100 uppercase"
                            />
                            <input
                              type="number"
                              min={0}
                              placeholder="Noites"
                              title="Quantidade de noites"
                              value={parada.qtd_noites ?? 0}
                              onChange={(e) => {
                                const next = formState.cidades_roteiro.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        qtd_noites: Math.max(0, Number(e.target.value || 0)),
                                      }
                                    : it
                                );
                                updateFormField('cidades_roteiro', next);
                              }}
                              className="sm:col-span-2 min-h-9 rounded-lg border border-white/10 bg-black/30 px-2 text-xs text-slate-100 tabular-nums"
                            />
                            <input
                              type="text"
                              placeholder="Observação"
                              value={parada.observacoes || ''}
                              onChange={(e) => {
                                const next = formState.cidades_roteiro.map((it, i) =>
                                  i === idx ? { ...it, observacoes: e.target.value } : it
                                );
                                updateFormField('cidades_roteiro', next);
                              }}
                              className="sm:col-span-2 min-h-9 rounded-lg border border-white/10 bg-black/30 px-2 text-xs text-slate-100"
                            />
                            <div className="sm:col-span-2 flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                disabled={idx === 0}
                                aria-label="Mover parada para cima"
                                onClick={() => {
                                  const next = [...formState.cidades_roteiro];
                                  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                  updateFormField(
                                    'cidades_roteiro',
                                    next.map((it, i) => ({ ...it, ordem: i + 1 }))
                                  );
                                }}
                              >
                                <ArrowUp size={12} />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                disabled={idx === formState.cidades_roteiro.length - 1}
                                aria-label="Mover parada para baixo"
                                onClick={() => {
                                  const next = [...formState.cidades_roteiro];
                                  [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                  updateFormField(
                                    'cidades_roteiro',
                                    next.map((it, i) => ({ ...it, ordem: i + 1 }))
                                  );
                                }}
                              >
                                <ArrowDown size={12} />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                aria-label="Remover parada"
                                onClick={() => {
                                  const next = formState.cidades_roteiro
                                    .filter((_, i) => i !== idx)
                                    .map((it, i) => ({ ...it, ordem: i + 1 }));
                                  updateFormField('cidades_roteiro', next);
                                }}
                              >
                                <Trash2 size={12} className="text-red-400" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </fieldset>

                <fieldset className="fieldset-card">
                  <legend>Datas e horários</legend>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label
                        htmlFor="exc-form-data-saida"
                        className="block text-xs font-medium text-slate-200 mb-1.5"
                      >
                        Data de saída *
                      </label>
                      <input
                        id="exc-form-data-saida"
                        type="date"
                        value={formState.data_saida}
                        onChange={(e) =>
                          updateFormField('data_saida', e.target.value)
                        }
                        className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                      {formErrors.data_saida && (
                        <p className="text-[11px] text-red-400 mt-1">
                          {formErrors.data_saida}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="exc-form-hora-saida"
                        className="block text-xs font-medium text-slate-200 mb-1.5"
                      >
                        Hora saída
                      </label>
                      <input
                        id="exc-form-hora-saida"
                        type="time"
                        value={formState.hora_saida}
                        onChange={(e) =>
                          updateFormField('hora_saida', e.target.value)
                        }
                        className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="exc-form-data-retorno"
                        className="block text-xs font-medium text-slate-200 mb-1.5"
                      >
                        Data de retorno *
                      </label>
                      <input
                        id="exc-form-data-retorno"
                        type="date"
                        value={formState.data_retorno}
                        onChange={(e) =>
                          updateFormField('data_retorno', e.target.value)
                        }
                        className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                      {formErrors.data_retorno && (
                        <p className="text-[11px] text-red-400 mt-1">
                          {formErrors.data_retorno}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="exc-form-hora-retorno"
                        className="block text-xs font-medium text-slate-200 mb-1.5"
                      >
                        Hora retorno
                      </label>
                      <input
                        id="exc-form-hora-retorno"
                        type="time"
                        value={formState.hora_retorno}
                        onChange={(e) =>
                          updateFormField('hora_retorno', e.target.value)
                        }
                        className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                      {formErrors.hora_retorno && (
                        <p className="text-[11px] text-red-400 mt-1">
                          {formErrors.hora_retorno}
                        </p>
                      )}
                    </div>
                  </div>
                  {(() => {
                    const dur = calcularDuracaoDiasNoites(
                      formState.data_saida,
                      formState.data_retorno
                    );
                    if (dur) {
                      return (
                        <p className="mt-2 text-xs text-sky-300 font-medium tabular-nums">
                          Duração calculada: {dur.dias} {dur.dias === 1 ? 'dia' : 'dias'} / {dur.noites} {dur.noites === 1 ? 'noite' : 'noites'}
                        </p>
                      );
                    }
                    if (
                      formState.data_saida &&
                      formState.data_retorno &&
                      formState.data_retorno < formState.data_saida
                    ) {
                      return (
                        <p className="mt-2 text-xs text-amber-300">
                          Ajuste a data de retorno para ser igual ou posterior à data de saída.
                        </p>
                      );
                    }
                    return null;
                  })()}
                </fieldset>

              {/* Veículo + Capacidade */}
              <fieldset className="fieldset-card space-y-3">
                <legend>Veículo e lotação *</legend>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="exc-form-veiculo"
                    className="text-xs font-semibold text-slate-100"
                  >
                    Veículo e lotação *
                  </label>
                  {canManageCadastros && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline cursor-pointer min-h-8 px-1"
                      onClick={() => setShowQuickVehicle((v) => !v)}
                    >
                      {showQuickVehicle ? (
                        <ChevronUp size={13} />
                      ) : (
                        <ChevronDown size={13} />
                      )}
                      Cadastrar novo veículo
                    </button>
                  )}
                </div>

                {showQuickVehicle && canManageCadastros && (
                  <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-2.5">
                    <p className="text-[11px] font-medium text-slate-400">
                      Cadastro rápido de veículo ativo no Cloud Firestore
                    </p>
                    {quickVehicleError && (
                      <p className="text-[11px] text-red-400">
                        {quickVehicleError}
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        placeholder="Nome/Identificação *"
                        value={quickVehicle.nome_identificacao}
                        onChange={(e) =>
                          setQuickVehicle((q) => ({
                            ...q,
                            nome_identificacao: e.target.value,
                          }))
                        }
                        className="sm:col-span-2 min-h-10 sm:min-h-8 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                      <select
                        value={quickVehicle.tipo_transporte}
                        onChange={(e) =>
                          setQuickVehicle((q) => ({
                            ...q,
                            tipo_transporte: e.target.value,
                          }))
                        }
                        className="min-h-10 sm:min-h-8 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      >
                        <option value="ONIBUS_EXECUTIVO">Ônibus Executivo</option>
                        <option value="ONIBUS_SEMI_LEITO">Semi-leito</option>
                        <option value="ONIBUS_LEITO">Leito</option>
                        <option value="MICRO_ONIBUS">Micro-ônibus</option>
                        <option value="VAN">Van</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        placeholder="Capacidade"
                        value={quickVehicle.capacidade_legal_passageiros}
                        onChange={(e) =>
                          setQuickVehicle((q) => ({
                            ...q,
                            capacidade_legal_passageiros: e.target.value,
                            qtd_assentos_fisicos_passageiros: e.target.value,
                          }))
                        }
                        className="min-h-10 sm:min-h-8 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowQuickVehicle(false)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSavingQuickVehicle}
                        onClick={() => void handleQuickVehicleSave()}
                      >
                        {isSavingQuickVehicle
                          ? 'Salvando...'
                          : 'Salvar veículo'}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <select
                      id="exc-form-veiculo"
                      value={formState.id_veiculo}
                      onChange={(e) =>
                        updateFormField('id_veiculo', e.target.value)
                      }
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    >
                      <option value="">
                        {vehicles.length === 0
                          ? 'Nenhum veículo ativo — cadastre acima'
                          : 'Selecione o veículo...'}
                      </option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.nome_identificacao} ({v.capacidade_legal_passageiros}{' '}
                          lug.)
                        </option>
                      ))}
                    </select>
                    {formErrors.id_veiculo && (
                      <p className="text-[11px] text-red-400 mt-1">
                        {formErrors.id_veiculo}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="exc-form-capacidade"
                      className="block text-[11px] text-slate-400 mb-1"
                    >
                      Capacidade total *
                    </label>
                    <input
                      id="exc-form-capacidade"
                      type="number"
                      min={1}
                      step={1}
                      value={formState.capacidade_legal_passageiros}
                      onChange={(e) =>
                        updateFormField(
                          'capacidade_legal_passageiros',
                          e.target.value
                        )
                      }
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 tabular-nums focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                    {formErrors.capacidade_legal_passageiros && (
                      <p className="text-[11px] text-red-400 mt-1">
                        {formErrors.capacidade_legal_passageiros}
                      </p>
                    )}
                    {editingDetail && editOccupied > 0 && (
                      <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                        Ocupação atual: {editOccupied}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="exc-form-meta"
                      className="block text-[11px] text-slate-400 mb-1"
                    >
                      Meta mínima *
                    </label>
                    <input
                      id="exc-form-meta"
                      type="number"
                      min={1}
                      step={1}
                      value={formState.qtd_base_planejada}
                      onChange={(e) =>
                        updateFormField('qtd_base_planejada', e.target.value)
                      }
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 tabular-nums focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                    {formErrors.qtd_base_planejada && (
                      <p className="text-[11px] text-red-400 mt-1">
                        {formErrors.qtd_base_planejada}
                      </p>
                    )}
                  </div>
                </div>
              </fieldset>

              {/* Local de embarque */}
              <fieldset className="fieldset-card space-y-3">
                <legend>Local de embarque principal</legend>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="exc-form-embarque"
                    className="text-xs font-semibold text-slate-100"
                  >
                    Local de embarque principal
                  </label>
                  {canManageCadastros && (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 hover:underline cursor-pointer min-h-8 px-1"
                      onClick={() => setShowQuickBoarding((v) => !v)}
                    >
                      {showQuickBoarding ? (
                        <ChevronUp size={13} />
                      ) : (
                        <ChevronDown size={13} />
                      )}
                      Novo ponto de embarque
                    </button>
                  )}
                </div>

                {showQuickBoarding && canManageCadastros && (
                  <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 space-y-2.5">
                    <p className="text-[11px] font-medium text-slate-400">
                      Cadastro rápido de ponto de embarque no Cloud Firestore
                    </p>
                    {quickBoardingError && (
                      <p className="text-[11px] text-red-400">
                        {quickBoardingError}
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        placeholder="Nome do ponto *"
                        value={quickBoarding.nome_ponto}
                        onChange={(e) =>
                          setQuickBoarding((q) => ({
                            ...q,
                            nome_ponto: e.target.value,
                          }))
                        }
                        className="sm:col-span-2 min-h-10 sm:min-h-8 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                      <CityAutocomplete
                        placeholder="Cidade *"
                        value={quickBoarding.cidade}
                        ufValue={quickBoarding.uf}
                        onChange={(val) =>
                          setQuickBoarding((q) => ({
                            ...q,
                            cidade: val,
                          }))
                        }
                        onSelectCity={(city) =>
                          setQuickBoarding((q) => ({
                            ...q,
                            cidade: city.nome,
                            uf: city.uf,
                          }))
                        }
                        className="w-full min-h-10 sm:min-h-8 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                      <input
                        type="text"
                        maxLength={2}
                        placeholder="UF *"
                        value={quickBoarding.uf}
                        onChange={(e) =>
                          setQuickBoarding((q) => ({
                            ...q,
                            uf: e.target.value.toUpperCase(),
                          }))
                        }
                        className="min-h-10 sm:min-h-8 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 uppercase focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Endereço ou ponto de referência (opcional)"
                      value={quickBoarding.endereco_completo}
                      onChange={(e) =>
                        setQuickBoarding((q) => ({
                          ...q,
                          endereco_completo: e.target.value,
                        }))
                      }
                      className="w-full min-h-10 sm:min-h-8 rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setShowQuickBoarding(false)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSavingQuickBoarding}
                        onClick={() => void handleQuickBoardingSave()}
                      >
                        {isSavingQuickBoarding
                          ? 'Salvando...'
                          : 'Salvar ponto'}
                      </Button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <select
                      id="exc-form-embarque"
                      value={formState.id_ponto_embarque}
                      onChange={(e) =>
                        updateFormField('id_ponto_embarque', e.target.value)
                      }
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    >
                      <option value="">
                        {boardingPoints.length === 0
                          ? 'Nenhum ponto cadastrado (opcional)'
                          : 'Selecione o ponto de embarque...'}
                      </option>
                      {boardingPoints.map((pt) => (
                        <option key={pt.id} value={pt.id}>
                          {pt.nome_ponto} — {pt.cidade}/{pt.uf}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <input
                      id="exc-form-hora-embarque"
                      type="time"
                      aria-label="Horário do embarque"
                      value={formState.horario_embarque}
                      onChange={(e) =>
                        updateFormField('horario_embarque', e.target.value)
                      }
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                  </div>
                </div>
              </fieldset>

              {/* Valores e status */}
              <fieldset className="fieldset-card">
                <legend>Valores e regras</legend>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label
                      htmlFor="exc-form-preco"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      Valor por pessoa (R$) *
                    </label>
                    <CurrencyInput
                      id="exc-form-preco"
                      allowEmpty
                      value={formState.preco_venda_padrao}
                      onRawStringChange={(raw) =>
                        updateFormField('preco_venda_padrao', raw)
                      }
                      placeholder="R$ 0,00"
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                    {formErrors.preco_venda_padrao && (
                      <p className="text-[11px] text-red-400 mt-1">
                        {formErrors.preco_venda_padrao}
                      </p>
                    )}
                  </div>

                <div>
                  <label
                    htmlFor="exc-form-sinal"
                    className="block text-xs font-medium text-slate-200 mb-1.5"
                  >
                    Sinal mínimo (%)
                  </label>
                  <input
                    id="exc-form-sinal"
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    value={formState.sinal_minimo_percentual}
                    onChange={(e) =>
                      updateFormField('sinal_minimo_percentual', e.target.value)
                    }
                    className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 tabular-nums focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                  />
                  {formErrors.sinal_minimo_percentual && (
                    <p className="text-[11px] text-red-400 mt-1">
                      {formErrors.sinal_minimo_percentual}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="exc-form-quitacao"
                    className="block text-xs font-medium text-slate-200 mb-1.5"
                  >
                    Limite quitação
                  </label>
                  <input
                    id="exc-form-quitacao"
                    type="date"
                    value={formState.data_limite_quitacao}
                    onChange={(e) =>
                      updateFormField('data_limite_quitacao', e.target.value)
                    }
                    className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                  />
                </div>

                <div>
                  <label
                    htmlFor="exc-form-status"
                    className="block text-xs font-medium text-slate-200 mb-1.5"
                  >
                    Status
                  </label>
                  <select
                    id="exc-form-status"
                    value={formState.status}
                    onChange={(e) =>
                      updateFormField(
                        'status',
                        e.target.value as StatusExcursao
                      )
                    }
                    className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                  >
                    {editingDetail ? (
                      <>
                        <option value={editingDetail.excursao.status}>
                          {formatStatusExcursao(editingDetail.excursao.status)}
                        </option>
                        {editNextStatuses.map((st) => (
                          <option key={st} value={st}>
                            {formatStatusExcursao(st)}
                          </option>
                        ))}
                      </>
                    ) : (
                      <>
                        <option value="ABERTA">Aberta para vendas</option>
                        <option value="PLANEJAMENTO">Planejamento</option>
                      </>
                    )}
                  </select>
                </div>
                </div>
              </fieldset>

              <fieldset className="fieldset-card space-y-3">
                <legend>Hospedagem, equipe e observações</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="exc-form-motorista"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      Motorista responsável
                    </label>
                    <input
                      id="exc-form-motorista"
                      type="text"
                      value={formState.equipe_motorista_responsavel}
                      onChange={(e) =>
                        updateFormField(
                          'equipe_motorista_responsavel',
                          e.target.value
                        )
                      }
                      placeholder="Nome do motorista (opcional)"
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="exc-form-hospedagem"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      Regime de hospedagem
                    </label>
                    <select
                      id="exc-form-hospedagem"
                      value={formState.regime_hospedagem_padrao}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateFormField('regime_hospedagem_padrao', val);
                        updateFormField(
                          'inclui_hospedagem_passageiros',
                          val !== 'NAO_APLICA'
                        );
                      }}
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    >
                      {Object.entries(REGIME_HOSPEDAGEM_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="exc-form-descricao"
                    className="block text-xs font-medium text-slate-200 mb-1.5"
                  >
                    Descrição, regras e observações
                  </label>
                  <textarea
                    id="exc-form-descricao"
                    rows={3}
                    value={formState.observacoes_regras_especificas}
                    onChange={(e) =>
                      updateFormField(
                        'observacoes_regras_especificas',
                        e.target.value
                      )
                    }
                    placeholder="Inclui transporte ida e volta, regras de embarque, tolerância, documentos..."
                    className="w-full rounded-xl border border-white/10 bg-black/25 p-2.5 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                  />
                </div>

                {editingDetail && (
                  <div>
                    <label
                      htmlFor="exc-form-motivo"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      Motivo da alteração (opcional para auditoria)
                    </label>
                    <input
                      id="exc-form-motivo"
                      type="text"
                      value={formState.motivo_edicao}
                      onChange={(e) =>
                        updateFormField('motivo_edicao', e.target.value)
                      }
                      placeholder="Ex.: Ajuste de tarifa ou atualização de embarque"
                      className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                    />
                  </div>
                )}
              </fieldset>

              <div className="form-footer">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmittingForm}
                  onClick={() => {
                    setFormOpen(false);
                    setEditingDetail(null);
                  }}
                >
                  Fechar
                </Button>
                <Button type="submit" disabled={isSubmittingForm}>
                  {isSubmittingForm ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      Salvando no Cloud Firestore...
                    </>
                  ) : editingDetail ? (
                    'Salvar alterações'
                  ) : (
                    'Criar excursão'
                  )}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Workspace Detalhes / Operação da Excursão */}
      <ExcursionDetailWorkspace
        open={detailOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDetailOpen(false);
            setDetailData(null);
          }
        }}
        loading={detailLoading}
        error={detailError}
        detailData={detailData}
        user={user}
        client={client}
        boardingPoints={boardingPoints}
        suppliers={suppliers}
        onRefreshDetail={refreshDetailSilently}
        onExcursionsMutated={async () => {
          await loadExcursions(appliedFilters);
          onExcursionsChanged?.();
        }}
        onRequestEdit={(id) => void openEditModal(id)}
        onRequestCancel={(exc) => {
          setCancelTarget(exc);
          setCancelReason('');
          setCancelError(null);
        }}
        onNavigateToReservations={onNavigateToReservations}
        onFeedback={(msg) => setFeedbackMessage(msg)}
      />

      {/* Modal Confirmação Segura de Cancelamento Lógico */}
      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(open) => {
          if (!open && !isCancelling) {
            setCancelTarget(null);
            setCancelError(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>Confirmar cancelamento de excursão</DialogTitle>
          <DialogDescription>
            {cancelTarget
              ? `${cancelTarget.titulo} (${cancelTarget.codigo_excursao})`
              : 'Cancelamento lógico com preservação do histórico'}
          </DialogDescription>

          <form onSubmit={handleConfirmCancel} className="space-y-4">
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-100 flex items-start gap-2">
              <AlertTriangle
                size={16}
                className="shrink-0 mt-0.5 text-amber-400"
              />
              <span>
                Esta ação altera o status da excursão para{' '}
                <strong>CANCELADA</strong>. Reservas, pagamentos e registros
                financeiros existentes não serão excluídos fisicamente e
                permanecem auditáveis.
              </span>
            </div>

            {cancelError && (
              <div
                role="alert"
                className="rounded-xl border border-red-400/25 bg-red-500/10 p-3 text-xs text-red-200"
              >
                {cancelError}
              </div>
            )}

            <div>
              <label
                htmlFor="exc-cancel-motivo"
                className="block text-xs font-medium text-slate-200 mb-1.5"
              >
                Motivo do cancelamento *
              </label>
              <textarea
                id="exc-cancel-motivo"
                rows={3}
                value={cancelReason}
                onChange={(e) => {
                  setCancelReason(e.target.value);
                  setCancelError(null);
                }}
                placeholder="Informe o motivo operacional (mínimo 3 caracteres)..."
                className="w-full rounded-xl border border-white/10 bg-black/25 p-2.5 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
              />
            </div>

            <div className="form-footer">
              <Button
                type="button"
                variant="outline"
                disabled={isCancelling}
                onClick={() => setCancelTarget(null)}
              >
                Manter excursão
              </Button>
              <Button
                type="submit"
                disabled={isCancelling}
                className="bg-red-600/90 text-white border border-red-400/30 hover:bg-red-500 shadow-[0_0_20px_rgba(239,68,68,0.28)]"
              >
                {isCancelling ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    Cancelando...
                  </>
                ) : (
                  'Confirmar cancelamento'
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <footer className="page-footer">
        <span>Odyssey Tur · Módulo operacional de Excursões</span>
        <span>Persistência em tempo real via Cloud Firestore</span>
      </footer>
    </main>
  );
}
