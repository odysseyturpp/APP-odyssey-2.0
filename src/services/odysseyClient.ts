import {
  firebaseConfig,
  getFirebaseAuth,
  reloadCurrentFirebaseUser,
} from '../lib/firebase';
import {
  atualizarConfiguracao,
  getAuthStatus,
  getMe,
  listarConfiguracoes,
  listarUsuarios,
  logout,
  resolveAuthUsuarioFromStore,
  revogarSessoesUsuario,
  salvarUsuario,
} from './firebase/authAndUsersService';
import {
  atualizarStatusVendaIntermediada,
  converterCotacaoEmVenda,
  criarVendaIntermediada,
  detalharCotacao,
  detalharLeadCrm,
  detalharProduto,
  detalharVendaIntermediada,
  excluirProdutoSeguro,
  gerarRelatorioConsolidado,
  listarCotacoes,
  listarLeadsCrm,
  listarProdutos,
  listarTarefasCrm,
  listarVendasIntermediadas,
  moverEtapaLeadCrm,
  obterResumoDashboard,
  registrarInteracaoCrm,
  salvarCotacao,
  salvarFornecedorTarifaProduto,
  salvarLeadCrm,
  salvarProduto,
  salvarTarefaCrm,
} from './firebase/commercialAgencyService';
import {
  excluirPasseio,
  listarPasseios,
  salvarPasseio,
} from './firebase/toursService';
import {
  atualizarExcursao,
  atualizarStatusExcursao,
  bloquearAssento,
  cancelarExcursao,
  criarExcursao,
  criarSimulacaoOcupacao,
  detalharExcursao,
  listarExcursoes,
  salvarCustoExcursao,
  salvarEmbarquesExcursao,
  salvarRoteiroExcursao,
  salvarServicosExcursao,
} from './firebase/excursionsService';
import {
  alocarPagamento,
  cancelarPagamento,
  confirmarPagamentoPendente,
  estornarPagamento,
  gerarParcelas,
  liquidarLancamentoFinanceiro,
  liquidarPagamentoOperadora,
  listarLancamentosFinanceiros,
  obterVisaoGeralFinanceiro,
  pagarDespesa,
  painelFinanceiroExcursao,
  registrarPagamento,
  salvarDespesa,
  salvarLancamentoFinanceiro,
} from './firebase/financialService';
import {
  listarFornecedores,
  listarPontosEmbarque,
  listarVeiculos,
  salvarFornecedor,
  salvarPontoEmbarque,
  salvarVeiculo,
} from './firebase/fleetAndPointsService';
import {
  anonimizarTitular,
  detalharPessoaCentral,
  excluirCliente,
  executarManutencaoLgpd,
  listarClientes,
  listarPassageiros,
  salvarCliente,
  salvarPassageiro,
  vincularOuCriarPassageiroDePessoa,
} from './firebase/peopleAndLgpdService';
import {
  adicionarListaEspera,
  atualizarListaEspera,
  cancelarReserva,
  criarPreReserva,
  detalharReserva,
  expirarPreReservasVencidas,
  gerarManifestoAnttDetalhado,
  listarListaEspera,
  listarReservas,
  marcarNoShow,
  realizarCheckin,
  trocarAssento,
} from './firebase/reservationsService';
import {
  FirestoreWebStore,
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyAuthContext,
  type OdysseyStore,
} from './firebase/storeAdapter';
import {
  executarBackup,
  importarPlanilhaLegada,
  previewImportacaoPlanilhaLegada,
  reconciliarSistema,
  recuperarOperacoesPendentes,
  restaurarBackup,
  verificarIntegridadeAuditoria,
  type LegacyImportPayload,
} from './firebase/systemAndMigrationService';
import type {
  AdicionarListaEsperaPayload,
  AlocarPagamentoPayload,
  AnonimizarTitularPayload,
  AtualizarConfiguracaoPayload,
  AtualizarExcursaoPayload,
  AtualizarListaEsperaPayload,
  AtualizarStatusExcursaoPayload,
  AtualizarStatusVendaIntermediadaPayload,
  AuthLogoutPayload,
  AuthMePayload,
  AuthUsuario,
  BloquearAssentoPayload,
  CancelarExcursaoPayload,
  CancelarPagamentoPayload,
  CancelarReservaPayload,
  CheckinPassageiroPayload,
  ConfirmarPagamentoPayload,
  ConverterCotacaoEmVendaPayload,
  CriarExcursaoPayload,
  CriarPreReservaPayload,
  CriarSimulacaoOcupacaoPayload,
  CriarVendaIntermediadaPayload,
  EstornarPagamentoPayload,
  ExcluirClientePayload,
  FirebaseHealthEnvelope,
  GerarParcelasPayload,
  LiquidarLancamentoFinanceiroPayload,
  LiquidarOperadoraPayload,
  ListarExcursoesPayload,
  ListarPassageirosPayload,
  ListarReservasPayload,
  MarcarNoShowPayload,
  MoverEtapaLeadCrmPayload,
  PagarDespesaPayload,
  PermissaoSistema,
  RegistrarInteracaoCrmPayload,
  RegistrarPagamentoPayload,
  RestaurarBackupPayload,
  RevogarSessoesUsuarioPayload,
  SalvarClientePayload,
  SalvarCotacaoPayload,
  SalvarCustoExcursaoPayload,
  SalvarDespesaPayload,
  SalvarFornecedorPayload,
  SalvarItensExcursaoPayload,
  SalvarLancamentoFinanceiroPayload,
  SalvarLeadCrmPayload,
  SalvarPassageiroPayload,
  SalvarPasseioPayload,
  SalvarPontoEmbarquePayload,
  SalvarProdutoFornecedorTarifaPayload,
  SalvarProdutoPayload,
  SalvarTarefaCrmPayload,
  SalvarUsuarioPayload,
  SalvarVeiculoPayload,
  TrocarAssentoPayload,
  VincularPassageiroDePessoaPayload,
} from '../types/odyssey';

export { OdysseyServiceError };

export function hasPermission(
  user: AuthUsuario | null | undefined,
  permission: PermissaoSistema
): boolean {
  return checkPermissionOnUser(user, permission);
}

export function hasAnyPermission(
  user: AuthUsuario | null | undefined,
  permissions: PermissaoSistema[]
): boolean {
  return permissions.some((p) => hasPermission(user, p));
}

export function requirePermission(
  user: AuthUsuario | null | undefined,
  permission: PermissaoSistema
): void {
  if (!hasPermission(user, permission)) {
    throw new OdysseyServiceError(
      'PERMISSAO_NEGADA',
      `Você não possui permissão para executar esta ação (${permission}).`
    );
  }
}

export function createWebFirebaseStore(): FirestoreWebStore {
  const store = new FirestoreWebStore(undefined, async (): Promise<OdysseyAuthContext | null> => {
    const auth = getFirebaseAuth();
    const user = auth?.currentUser ?? null;
    if (!user || !user.email) return null;
    const usuario = await resolveAuthUsuarioFromStore(
      store,
      user.uid,
      user.email,
      user.emailVerified,
      { allowMasterBootstrap: true }
    );
    return {
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      usuario,
    };
  });
  return store;
}

export class OdysseyClient {
  private store: OdysseyStore;

  constructor(store?: OdysseyStore) {
    this.store = store || createWebFirebaseStore();
  }

  setStore(store: OdysseyStore): void {
    this.store = store;
  }

  getStore(): OdysseyStore {
    return this.store;
  }

  // ==================== Saúde & Autenticação ====================

  async healthCheck(): Promise<FirebaseHealthEnvelope> {
    const res = await this.store.checkConnection();
    return {
      ok: res.ok,
      servico: 'odyssey-tur-firebase',
      versao: '2.0.0-firebase',
      schema_versao: '2026-firestore-v1',
      auth_mode: 'FIREBASE_AUTH_EMAIL_PASSWORD',
      project_id: firebaseConfig.projectId,
      database_id: firebaseConfig.firestoreDatabaseId,
      timestamp: this.store.nowIso(),
    };
  }

  async diagnoseConnection(): Promise<{
    ok: boolean;
    category: 'OK' | 'AUTH' | 'FIRESTORE' | 'CONFIG' | 'NETWORK';
    message: string;
    health?: FirebaseHealthEnvelope;
  }> {
    try {
      const auth = getFirebaseAuth();
      if (auth?.currentUser) {
        await reloadCurrentFirebaseUser();
      }
      const res = await this.store.checkConnection();
      const health = await this.healthCheck();
      if (!res.ok) {
        return {
          ok: false,
          category: 'FIRESTORE',
          message: res.message,
          health,
        };
      }
      return {
        ok: true,
        category: 'OK',
        message: res.message,
        health,
      };
    } catch (error) {
      return {
        ok: false,
        category: 'NETWORK',
        message:
          error instanceof Error
            ? error.message
            : 'Falha ao diagnosticar conexão Firebase.',
      };
    }
  }

  getAuthStatus() {
    return getAuthStatus(this.store);
  }

  getMe(payload?: AuthMePayload) {
    return getMe(this.store, payload);
  }

  logout(payload?: AuthLogoutPayload) {
    return logout(this.store, payload);
  }

  // ==================== Usuários & Configurações ====================

  listarUsuarios() {
    return listarUsuarios(this.store);
  }

  salvarUsuario(payload: SalvarUsuarioPayload) {
    return salvarUsuario(this.store, payload);
  }

  revogarSessoesUsuario(payload: RevogarSessoesUsuarioPayload) {
    return revogarSessoesUsuario(this.store, payload);
  }

  listarConfiguracoes() {
    return listarConfiguracoes(this.store);
  }

  atualizarConfiguracao(payload: AtualizarConfiguracaoPayload) {
    return atualizarConfiguracao(this.store, payload);
  }

  // ==================== Fornecedores, Veículos & Pontos ====================

  listarFornecedores() {
    return listarFornecedores(this.store);
  }

  salvarFornecedor(payload: SalvarFornecedorPayload) {
    return salvarFornecedor(this.store, payload);
  }

  listarVeiculos() {
    return listarVeiculos(this.store);
  }

  salvarVeiculo(payload: SalvarVeiculoPayload) {
    return salvarVeiculo(this.store, payload);
  }

  listarPontosEmbarque() {
    return listarPontosEmbarque(this.store);
  }

  salvarPontoEmbarque(payload: SalvarPontoEmbarquePayload) {
    return salvarPontoEmbarque(this.store, payload);
  }

  // ==================== Clientes, Passageiros & LGPD ====================

  listarClientesDetalhado() {
    return listarClientes(this.store);
  }

  listarClientes() {
    return listarClientes(this.store);
  }

  salvarCliente(payload: SalvarClientePayload) {
    return salvarCliente(this.store, payload);
  }

  excluirCliente(payload: ExcluirClientePayload) {
    return excluirCliente(this.store, payload);
  }

  listarPassageirosDetalhado(payload?: ListarPassageirosPayload) {
    return listarPassageiros(this.store, payload);
  }

  listarPassageiros(payload?: ListarPassageirosPayload) {
    return listarPassageiros(this.store, payload);
  }

  salvarPassageiro(payload: SalvarPassageiroPayload) {
    return salvarPassageiro(this.store, payload);
  }

  detalharPessoaCentral(id_cliente: string) {
    return detalharPessoaCentral(this.store, id_cliente);
  }

  vincularOuCriarPassageiroDePessoa(payload: VincularPassageiroDePessoaPayload) {
    return vincularOuCriarPassageiroDePessoa(this.store, payload);
  }

  anonimizarTitular(payload: AnonimizarTitularPayload) {
    return anonimizarTitular(this.store, payload);
  }

  executarManutencaoLgpd() {
    return executarManutencaoLgpd(this.store);
  }

  // ==================== Excursões ====================

  listarExcursoes(payload?: ListarExcursoesPayload) {
    return listarExcursoes(this.store, payload);
  }

  detalharExcursao(id_excursao: string) {
    return detalharExcursao(this.store, id_excursao);
  }

  criarExcursao(payload: CriarExcursaoPayload) {
    return criarExcursao(this.store, payload);
  }

  atualizarExcursao(payload: AtualizarExcursaoPayload) {
    return atualizarExcursao(this.store, payload);
  }

  atualizarStatusExcursao(payload: AtualizarStatusExcursaoPayload) {
    return atualizarStatusExcursao(this.store, payload);
  }

  cancelarExcursao(payload: CancelarExcursaoPayload) {
    return cancelarExcursao(this.store, payload);
  }

  salvarRoteiroExcursao(payload: SalvarItensExcursaoPayload) {
    return salvarRoteiroExcursao(this.store, payload);
  }

  salvarServicosExcursao(payload: SalvarItensExcursaoPayload) {
    return salvarServicosExcursao(this.store, payload);
  }

  salvarEmbarquesExcursao(payload: SalvarItensExcursaoPayload) {
    return salvarEmbarquesExcursao(this.store, payload);
  }

  bloquearAssento(payload: BloquearAssentoPayload) {
    return bloquearAssento(this.store, payload);
  }

  salvarCustoExcursao(payload: SalvarCustoExcursaoPayload) {
    return salvarCustoExcursao(this.store, payload);
  }

  criarSimulacaoOcupacao(payload: CriarSimulacaoOcupacaoPayload) {
    return criarSimulacaoOcupacao(this.store, payload);
  }

  // ==================== Reservas, Assentos & Manifesto ====================

  listarReservas(payload?: ListarReservasPayload) {
    return listarReservas(this.store, payload);
  }

  detalharReserva(id_reserva: string) {
    return detalharReserva(this.store, id_reserva);
  }

  criarPreReserva(payload: CriarPreReservaPayload) {
    return criarPreReserva(this.store, payload);
  }

  trocarAssento(payload: TrocarAssentoPayload) {
    return trocarAssento(this.store, payload);
  }

  realizarCheckin(payload: CheckinPassageiroPayload) {
    return realizarCheckin(this.store, payload);
  }

  gerarManifestoAnttDetalhado(id_excursao: string) {
    return gerarManifestoAnttDetalhado(this.store, id_excursao);
  }

  cancelarReserva(payload: CancelarReservaPayload) {
    return cancelarReserva(this.store, payload);
  }

  marcarNoShow(payload: MarcarNoShowPayload) {
    return marcarNoShow(this.store, payload);
  }

  expirarPreReservasVencidas() {
    return expirarPreReservasVencidas(this.store);
  }

  listarListaEspera(id_excursao?: string) {
    return listarListaEspera(this.store, id_excursao);
  }

  adicionarListaEspera(payload: AdicionarListaEsperaPayload) {
    return adicionarListaEspera(this.store, payload);
  }

  atualizarListaEspera(payload: AtualizarListaEsperaPayload) {
    return atualizarListaEspera(this.store, payload);
  }

  // ==================== Financeiro ====================

  painelFinanceiroExcursao(id_excursao: string) {
    return painelFinanceiroExcursao(this.store, id_excursao);
  }

  gerarParcelas(payload: GerarParcelasPayload) {
    return gerarParcelas(this.store, payload);
  }

  registrarPagamento(payload: RegistrarPagamentoPayload) {
    return registrarPagamento(this.store, payload);
  }

  confirmarPagamentoPendente(payload: ConfirmarPagamentoPayload) {
    return confirmarPagamentoPendente(this.store, payload);
  }

  cancelarPagamento(payload: CancelarPagamentoPayload) {
    return cancelarPagamento(this.store, payload);
  }

  liquidarOperadora(payload: LiquidarOperadoraPayload) {
    return liquidarPagamentoOperadora(this.store, payload);
  }

  alocarPagamento(payload: AlocarPagamentoPayload) {
    return alocarPagamento(this.store, payload);
  }

  estornarPagamento(payload: EstornarPagamentoPayload) {
    return estornarPagamento(this.store, payload);
  }

  salvarDespesa(payload: SalvarDespesaPayload) {
    return salvarDespesa(this.store, payload);
  }

  pagarDespesa(payload: PagarDespesaPayload) {
    return pagarDespesa(this.store, payload);
  }

  listarLancamentosFinanceiros(filtros?: {
    tipo?: string;
    origem?: string;
    tipo_movimento?: string;
    status?: string;
    id_origem?: string;
  }) {
    return listarLancamentosFinanceiros(this.store, filtros);
  }

  salvarLancamentoFinanceiro(payload: SalvarLancamentoFinanceiroPayload) {
    return salvarLancamentoFinanceiro(this.store, payload);
  }

  liquidarLancamentoFinanceiro(payload: LiquidarLancamentoFinanceiroPayload) {
    return liquidarLancamentoFinanceiro(this.store, payload);
  }

  obterVisaoGeralFinanceiro() {
    return obterVisaoGeralFinanceiro(this.store);
  }

  // ==================== Agência Comercial, Dashboard & Relatórios ====================

  listarProdutos() {
    return listarProdutos(this.store);
  }

  detalharProduto(id_produto: string) {
    return detalharProduto(this.store, id_produto);
  }

  salvarProduto(payload: SalvarProdutoPayload) {
    return salvarProduto(this.store, payload);
  }

  salvarFornecedorTarifaProduto(payload: SalvarProdutoFornecedorTarifaPayload) {
    return salvarFornecedorTarifaProduto(this.store, payload);
  }

  excluirProdutoSeguro(id_produto: string) {
    return excluirProdutoSeguro(this.store, id_produto);
  }

  listarPasseios() {
    return listarPasseios(this.store);
  }

  salvarPasseio(payload: SalvarPasseioPayload) {
    return salvarPasseio(this.store, payload);
  }

  excluirPasseio(id_passeio: string) {
    return excluirPasseio(this.store, id_passeio);
  }

  listarLeadsCrm() {
    return listarLeadsCrm(this.store);
  }

  detalharLeadCrm(id_lead: string) {
    return detalharLeadCrm(this.store, id_lead);
  }

  salvarLeadCrm(payload: SalvarLeadCrmPayload) {
    return salvarLeadCrm(this.store, payload);
  }

  moverEtapaLeadCrm(payload: MoverEtapaLeadCrmPayload) {
    return moverEtapaLeadCrm(this.store, payload);
  }

  registrarInteracaoCrm(payload: RegistrarInteracaoCrmPayload) {
    return registrarInteracaoCrm(this.store, payload);
  }

  listarTarefasCrm(_filtros?: Record<string, unknown>) {
    return listarTarefasCrm(this.store);
  }

  salvarTarefaCrm(payload: SalvarTarefaCrmPayload) {
    return salvarTarefaCrm(this.store, payload);
  }

  listarCotacoes() {
    return listarCotacoes(this.store);
  }

  detalharCotacao(id_cotacao: string) {
    return detalharCotacao(this.store, id_cotacao);
  }

  salvarCotacao(payload: SalvarCotacaoPayload) {
    return salvarCotacao(this.store, payload);
  }

  converterCotacaoEmVenda(payload: ConverterCotacaoEmVendaPayload) {
    return converterCotacaoEmVenda(this.store, payload);
  }

  listarVendasIntermediadas() {
    return listarVendasIntermediadas(this.store);
  }

  detalharVendaIntermediada(id_venda: string) {
    return detalharVendaIntermediada(this.store, id_venda);
  }

  criarVendaIntermediada(payload: CriarVendaIntermediadaPayload) {
    return criarVendaIntermediada(this.store, payload);
  }

  atualizarStatusVendaIntermediada(
    payload: AtualizarStatusVendaIntermediadaPayload
  ) {
    return atualizarStatusVendaIntermediada(this.store, payload);
  }

  obterResumoDashboard() {
    return obterResumoDashboard(this.store);
  }

  gerarRelatorioConsolidado(payload?: {
    data_inicio?: string;
    data_fim?: string;
  }) {
    return gerarRelatorioConsolidado(this.store, payload);
  }

  // ==================== Auditoria, Reconciliação, Backup & Migração ====================

  verificarIntegridadeAuditoria() {
    return verificarIntegridadeAuditoria(this.store);
  }

  reconciliarSistema() {
    return reconciliarSistema(this.store);
  }

  recuperarOperacoesPendentes() {
    return recuperarOperacoesPendentes(this.store);
  }

  executarBackup() {
    return executarBackup(this.store);
  }

  restaurarBackup(payload: RestaurarBackupPayload) {
    return restaurarBackup(this.store, payload);
  }

  previewImportacaoPlanilhaLegada(payload: LegacyImportPayload) {
    return previewImportacaoPlanilhaLegada(this.store, payload);
  }

  importarPlanilhaLegada(payload: LegacyImportPayload) {
    return importarPlanilhaLegada(this.store, payload);
  }
}

export const odysseyClient = new OdysseyClient();
export type { LegacyImportPayload };
