/**
 * Contratos TypeScript oficiais da arquitetura Odyssey Tur em Firebase (Auth + Cloud Firestore).
 * Os campos numéricos de DTO mantêm compatibilidade em reais para a UI, enquanto a camada de
 * persistência Firestore armazena e calcula todos os valores monetários em centavos inteiros (`*_centavos`).
 */

export type PerfilUsuario =
  | 'PROPRIETARIO_MASTER'
  | 'ADMINISTRADOR'
  | 'SOCIO'
  | 'FINANCEIRO'
  | 'OPERACIONAL'
  | 'CONSULTA';

export type PermissaoSistema =
  | '*'
  | 'excursoes:ler'
  | 'excursoes:escrever'
  | 'excursoes:concluir'
  | 'reservas:ler'
  | 'reservas:escrever'
  | 'reservas:cancelar'
  | 'clientes:ler'
  | 'clientes:escrever'
  | 'clientes:documento_completo'
  | 'passageiros:ler'
  | 'passageiros:escrever'
  | 'passageiros:documento_completo'
  | 'passageiros:sensivel'
  | 'financeiro:ler'
  | 'financeiro:escrever'
  | 'financeiro:estornar'
  | 'financeiro:despesas'
  | 'cadastros:ler'
  | 'cadastros:escrever'
  | 'auditoria:ler'
  | 'simulacoes:ler'
  | 'simulacoes:escrever'
  | 'produtos:ler'
  | 'produtos:escrever'
  | 'crm:ler'
  | 'crm:escrever'
  | 'cotacoes:ler'
  | 'cotacoes:escrever'
  | 'vendas:ler'
  | 'vendas:escrever'
  | 'vendas:cancelar';

export interface FirebaseHealthEnvelope {
  ok: boolean;
  servico: string;
  versao: string;
  schema_versao?: string;
  auth_mode: 'FIREBASE_AUTH_EMAIL_PASSWORD';
  project_id: string;
  database_id: string;
  timestamp: string;
}

// ==================== Autenticação Firebase & RBAC ====================

export interface AuthStatusResponse {
  auth_mode: 'FIREBASE_EMAIL_PASSWORD';
  firebase_project_id: string;
  firestore_database_id: string;
  possui_admin_ativo: boolean;
  requer_configuracao_inicial: boolean;
}

export interface AuthMePayload {
  registrar_login?: boolean;
  origem_dispositivo?: string;
}

export interface AuthUsuario {
  id: string;
  nome_completo: string;
  username: string;
  email?: string;
  perfil: PerfilUsuario;
  permissoes: PermissaoSistema[];
}

export interface AuthMeResponse {
  usuario: AuthUsuario;
  sessao: {
    expira_em: string;
    provedor?: string;
    firebase_uid?: string;
  };
}

export interface AuthLogoutPayload {
  motivo?: string;
}

export interface AuthLogoutResponse {
  ok: boolean;
}

// ==================== Administração & Cadastros ====================

export interface UsuarioSistema {
  id: string;
  nome_completo: string;
  username: string;
  email: string;
  perfil: PerfilUsuario;
  permissoes_customizadas_json: string;
  ultimo_login_em: string;
  firebase_vinculado?: boolean;
  sessoes_invalidas_antes_em?: string;
  status: 'ATIVO' | 'INATIVO';
  criado_em: string;
  atualizado_em: string;
  criado_por: string;
  atualizado_por: string;
  excluido_logico: boolean;
  excluido_em: string;
  excluido_por: string;
}

export interface SalvarUsuarioPayload {
  id?: string;
  nome_completo: string;
  username?: string;
  email: string;
  perfil: PerfilUsuario;
  permissoes_customizadas_json?: string;
  status?: 'ATIVO' | 'INATIVO';
}

export interface RevogarSessoesUsuarioPayload {
  id_usuario: string;
  motivo?: string;
}

export interface RevogarSessoesUsuarioResponse {
  usuario: UsuarioSistema;
  sessoes_revogadas: number;
}

export interface ConfiguracaoSistema {
  id: string;
  chave: string;
  valor: string;
  tipo_valor: string;
  categoria: string;
  descricao: string;
  editavel_ui: boolean;
  status: string;
  criado_em: string;
  atualizado_em: string;
  atualizado_por: string;
}

export interface AtualizarConfiguracaoPayload {
  chave: string;
  valor: string | number | boolean;
  motivo?: string;
}

export interface SalvarFornecedorPayload {
  id?: string;
  razao_social_ou_nome: string;
  nome_fantasia?: string;
  tipo_pessoa: 'PJ' | 'PF';
  documento_numero?: string;
  categoria?: string;
  telefone_principal?: string;
  email?: string;
  cidade_uf?: string;
  dados_bancarios_pix?: string;
  observacoes?: string;
  status?: 'ATIVO' | 'INATIVO';
}

export interface SalvarVeiculoPayload {
  id?: string;
  id_fornecedor?: string;
  codigo_modelo?: string;
  nome_identificacao: string;
  tipo_transporte: string;
  capacidade_legal_passageiros: number;
  qtd_assentos_fisicos_passageiros: number;
  qtd_assentos_tripulacao_cabine?: number;
  qtd_andares?: number;
  layout_mapa_json?: string | Array<Record<string, unknown>>;
  possui_ar_condicionado?: boolean;
  possui_sanitario?: boolean;
  possui_wifi?: boolean;
  status?: 'ATIVO' | 'EM_MANUTENCAO' | 'INATIVO';
}

export interface SalvarPontoEmbarquePayload {
  id?: string;
  nome_ponto: string;
  cidade: string;
  uf: string;
  endereco_completo?: string;
  ponto_referencia?: string;
  link_mapa?: string;
  status?: 'ATIVO' | 'INATIVO';
}

// ==================== Excursões, Clientes, Passageiros e Reservas ====================

export type StatusExcursao =
  | 'PLANEJAMENTO'
  | 'ABERTA'
  | 'LOTADA'
  | 'CONFIRMADA'
  | 'EM_ANDAMENTO'
  | 'CONCLUIDA'
  | 'CANCELADA';

export type ModalidadeExcursao =
  | 'BATE_VOLTA'
  | 'PERNOITE_CURTA'
  | 'MULTI_DIAS'
  | 'PACOTE_SEMANAL'
  | 'PERSONALIZADA';

export type RegimeHospedagem =
  | 'NAO_APLICA'
  | 'SOMENTE_CAFE'
  | 'MEIA_PENSAO'
  | 'PENSAO_COMPLETA'
  | 'ALL_INCLUSIVE'
  | 'PERSONALIZADO';

export type TipoTransporteVeiculo =
  | 'ONIBUS_CONVENCIONAL'
  | 'ONIBUS_EXECUTIVO'
  | 'ONIBUS_SEMI_LEITO'
  | 'ONIBUS_LEITO'
  | 'DOUBLE_DECKER'
  | 'MICRO_ONIBUS'
  | 'VAN'
  | 'OUTRO';

export interface FornecedorRegistro {
  id: string;
  razao_social_ou_nome: string;
  nome_fantasia?: string;
  tipo_pessoa: 'PJ' | 'PF';
  documento_mascarado?: string;
  categoria?: string;
  telefone_principal?: string;
  email?: string;
  cidade_uf?: string;
  observacoes?: string;
  status: 'ATIVO' | 'INATIVO' | 'BLOQUEADO' | string;
  [key: string]: unknown;
}

export interface VeiculoRegistro {
  id: string;
  id_fornecedor?: string;
  codigo_modelo?: string;
  nome_identificacao: string;
  tipo_transporte: TipoTransporteVeiculo | string;
  capacidade_legal_passageiros: number;
  qtd_assentos_fisicos_passageiros: number;
  qtd_assentos_tripulacao_cabine?: number;
  qtd_andares?: number;
  layout_mapa_json?: string;
  possui_ar_condicionado?: boolean;
  possui_sanitario?: boolean;
  possui_wifi?: boolean;
  fornecedor_nome?: string;
  status: 'ATIVO' | 'EM_MANUTENCAO' | 'INATIVO' | string;
  [key: string]: unknown;
}

export interface PontoEmbarqueRegistro {
  id: string;
  nome_ponto: string;
  cidade: string;
  uf: string;
  endereco_completo?: string;
  ponto_referencia?: string;
  link_mapa?: string;
  status: 'ATIVO' | 'INATIVO' | string;
  [key: string]: unknown;
}

export interface EmbarqueExcursaoRegistro {
  id: string;
  id_excursao?: string;
  id_ponto_embarque: string;
  ordem_parada: number;
  horario_embarque: string;
  tolerancia_minutos?: number;
  orientacao_local?: string;
  status?: string;
  nome_ponto?: string;
  cidade?: string;
  uf?: string;
  endereco_completo?: string;
  ponto_referencia?: string;
  [key: string]: unknown;
}

export interface RoteiroItemExcursaoRegistro {
  id: string;
  id_excursao?: string;
  dia_numero: number;
  data_atividade?: string;
  hora_inicio?: string;
  hora_fim?: string;
  ordem_no_dia?: number;
  tipo_bloco?: string;
  titulo_atividade: string;
  local_ou_estabelecimento?: string;
  descricao_detalhada?: string;
  orientacoes_passageiros?: string;
  status?: string;
  [key: string]: unknown;
}

export interface ExcursaoCidadeRoteiro {
  cidade: string;
  uf?: string;
  ordem: number;
  qtd_noites?: number;
  observacoes?: string;
}

export interface PasseioInclusoRef {
  id: string;
  titulo: string;
}

export interface PasseioCatalogoRegistro {
  id: string;
  titulo: string;
  categoria: string;
  destino?: string;
  uf?: string;
  duracao_horas?: number;
  inclui_transporte?: boolean;
  id_fornecedor?: string;
  fornecedor_nome?: string;
  preco_venda: number;
  custo_neto?: number;
  descricao?: string;
  observacoes?: string;
  status: 'ATIVO' | 'INATIVO';
  criado_em?: string;
  atualizado_em?: string;
}

export interface SalvarPasseioPayload {
  id?: string;
  titulo: string;
  categoria?: string;
  destino?: string;
  uf?: string;
  duracao_horas?: number;
  inclui_transporte?: boolean;
  id_fornecedor?: string;
  preco_venda: number;
  custo_neto?: number;
  descricao?: string;
  observacoes?: string;
  status?: 'ATIVO' | 'INATIVO';
}

export interface ServicoExcursaoRegistro {
  id: string;
  id_excursao?: string;
  id_servico_catalogo?: string;
  categoria_servico?: string;
  nome_item: string;
  esta_incluido?: boolean;
  valor_opcional_referencia?: number;
  ordem_exibicao?: number;
  observacoes?: string;
  status?: string;
  [key: string]: unknown;
}

export interface AssentoExcursaoRegistro {
  id: string;
  id_excursao?: string;
  numero_assento: string;
  andar?: number;
  fileira?: number;
  posicao?: string;
  tipo_assento?: string;
  status_configuracao?: 'LIBERADO' | 'BLOQUEADO' | string;
  status_ocupacao?: string;
  id_reserva_atual?: string;
  id_passageiro_atual?: string;
  tipo_bloqueio?: string;
  motivo_bloqueio?: string;
  [key: string]: unknown;
}

export interface OcupacaoLiveExcursao {
  assentos_ocupados: number;
  passageiros_sem_assento: number;
  passageiros_no_show?: number;
  passageiros_totais_ativos: number;
  passageiros_confirmados: number;
  assentos_bloqueados: number;
  tripulacao_salao: number;
  vagas_assento_disponiveis: number;
  vagas_legais_disponiveis: number;
  vagas_disponiveis: number;
  taxa_ocupacao: number;
}

export interface ReservaResumoExcursao {
  id: string;
  codigo_reserva: string;
  id_cliente: string;
  cliente_nome: string;
  status: string;
  canal_venda?: string;
  qtd_passageiros: number;
  valor_total_liquido: number;
  valor_liquido_recebido?: number;
  saldo_devedor?: number;
  data_reserva?: string;
}

export interface PassageiroVinculadoExcursao {
  id_reserva_passageiro: string;
  id_passageiro: string;
  id_reserva: string;
  codigo_reserva: string;
  status_reserva: string;
  nome_completo: string;
  documento_tipo?: string;
  documento_mascarado?: string;
  categoria_tarifa?: string;
  ocupa_assento: boolean;
  numero_assento: string;
  ponto_embarque_nome?: string;
  checkin_realizado: boolean;
  status: string;
}

export interface ExcursaoRegistro {
  id: string;
  codigo_excursao: string;
  titulo: string;
  destino: string;
  uf_destino?: string;
  modalidade: ModalidadeExcursao | string;
  data_saida: string;
  hora_saida?: string;
  data_retorno: string;
  hora_retorno?: string;
  qtd_dias?: number;
  qtd_noites?: number;
  inclui_hospedagem_passageiros?: boolean;
  regime_hospedagem_padrao?: RegimeHospedagem | string;
  id_veiculo: string;
  tipo_transporte_snapshot?: string;
  equipe_motorista_responsavel?: string;
  equipe_demais_integrantes?: string;
  observacoes_regras_especificas?: string;
  capacidade_legal_passageiros: number;
  qtd_assentos_veiculo?: number;
  qtd_base_planejada: number;
  qtd_minima_viabilidade?: number;
  cidades_roteiro?: ExcursaoCidadeRoteiro[];
  preco_venda_padrao: number;
  sinal_minimo_percentual?: number;
  data_limite_quitacao?: string;
  status: StatusExcursao | string;
  qtd_assentos_ocupados?: number;
  qtd_passageiros_sem_assento?: number;
  qtd_passageiros_totais_ativos?: number;
  qtd_passageiros_confirmados?: number;
  qtd_assentos_bloqueados?: number;
  qtd_pessoas_tripulacao_salao?: number;
  vagas_assento_disponiveis?: number;
  vagas_legais_disponiveis?: number;
  vagas_disponiveis?: number;
  taxa_ocupacao?: number;
  total_reservas_ativas?: number;
  veiculo_nome?: string;
  fornecedor_nome?: string;
  local_embarque_resumo?: string;
  qtd_pontos_embarque?: number;
  criado_em?: string;
  atualizado_em?: string;
  [key: string]: unknown;
}

export interface ExcursaoDetalheResponse {
  idempotente?: boolean;
  excursao: ExcursaoRegistro;
  veiculo: VeiculoRegistro | null;
  ocupacao_live: OcupacaoLiveExcursao;
  roteiro: RoteiroItemExcursaoRegistro[];
  servicos: ServicoExcursaoRegistro[];
  embarques: EmbarqueExcursaoRegistro[];
  assentos: AssentoExcursaoRegistro[];
  reservas?: ReservaResumoExcursao[];
  passageiros?: PassageiroVinculadoExcursao[];
  painel_financeiro?: PainelFinanceiroExcursaoResponse;
  custos?: Array<Record<string, unknown>>;
  despesas?: Array<Record<string, unknown>>;
  simulacoes?: Array<Record<string, unknown>>;
}

export interface CancelarExcursaoPayload {
  id_excursao: string;
  motivo: string;
}

export interface ExcursaoCancelamentoResponse {
  excursao: ExcursaoRegistro;
  reservas_vinculadas: number;
  reservas_ativas_vinculadas: number;
  movimentacoes_vinculadas: number;
  exclusao_fisica: false | boolean;
}

export interface ListarExcursoesPayload {
  status?: StatusExcursao | 'ATIVAS' | string;
  modalidade?: ModalidadeExcursao | string;
  destino?: string;
  data_inicio?: string;
  data_fim?: string;
  busca?: string;
}

export interface CriarExcursaoPayload {
  codigo_excursao?: string;
  chave_idempotencia?: string;
  titulo: string;
  destino: string;
  uf_destino?: string;
  modalidade?: ModalidadeExcursao | string;
  data_saida: string;
  hora_saida?: string;
  data_retorno: string;
  hora_retorno?: string;
  inclui_hospedagem_passageiros?: boolean;
  regime_hospedagem_padrao?: RegimeHospedagem | string;
  id_veiculo: string;
  equipe_motorista_responsavel?: string;
  equipe_demais_integrantes?: string;
  observacoes_regras_especificas?: string;
  capacidade_legal_passageiros?: number;
  qtd_base_planejada: number;
  qtd_minima_viabilidade?: number;
  cidades_roteiro?: ExcursaoCidadeRoteiro[];
  orcamento_inicial_congelado?: number;
  preco_venda_padrao: number;
  sinal_minimo_percentual?: number;
  data_limite_quitacao?: string;
  status?: 'PLANEJAMENTO' | 'ABERTA';
  roteiro?: Array<Record<string, unknown>>;
  servicos?: Array<Record<string, unknown>>;
  embarques?: Array<{
    id?: string;
    id_ponto_embarque: string;
    ordem_parada?: number;
    horario_embarque?: string;
    tolerancia_minutos?: number;
    orientacao_local?: string;
    status?: string;
    excluir?: boolean;
  }>;
}

export interface AtualizarExcursaoPayload {
  id_excursao: string;
  titulo?: string;
  destino?: string;
  uf_destino?: string;
  modalidade?: ModalidadeExcursao | string;
  data_saida?: string;
  hora_saida?: string;
  data_retorno?: string;
  hora_retorno?: string;
  inclui_hospedagem_passageiros?: boolean;
  regime_hospedagem_padrao?: RegimeHospedagem | string;
  id_veiculo?: string;
  equipe_motorista_responsavel?: string;
  equipe_demais_integrantes?: string;
  observacoes_regras_especificas?: string;
  capacidade_legal_passageiros?: number;
  qtd_base_planejada?: number;
  qtd_minima_viabilidade?: number;
  cidades_roteiro?: ExcursaoCidadeRoteiro[];
  preco_venda_padrao?: number;
  sinal_minimo_percentual?: number;
  data_limite_quitacao?: string;
  status?: StatusExcursao;
  embarques?: Array<{
    id?: string;
    id_ponto_embarque?: string;
    ordem_parada?: number;
    horario_embarque?: string;
    tolerancia_minutos?: number;
    orientacao_local?: string;
    status?: string;
    excluir?: boolean;
  }>;
  motivo?: string;
}

export interface AtualizarStatusExcursaoPayload {
  id_excursao: string;
  novo_status: StatusExcursao | string;
  motivo?: string;
}

export interface SalvarItensExcursaoPayload {
  id_excursao: string;
  itens: Array<Record<string, unknown>>;
}

export interface BloquearAssentoPayload {
  id_assento: string;
  status_configuracao: 'LIBERADO' | 'BLOQUEADO';
  tipo_bloqueio?: string;
  motivo_bloqueio?: string;
}

export type CustoGrupoCategoria =
  | 'TRANSPORTE'
  | 'MOTORISTA_EQUIPE'
  | 'PERNOITE_ALIMENTACAO_EQUIPE'
  | 'OUTROS';

export interface SalvarCustoExcursaoPayload {
  id?: string;
  id_excursao: string;
  id_fornecedor?: string;
  grupo_categoria?: CustoGrupoCategoria | string;
  combustivel_incluso?: boolean;
  qtd_pessoas?: number;
  qtd_noites?: number;
  categoria: string;
  subtipo_aplicacao?: string;
  descricao: string;
  tipo_custo: 'FIXO' | 'VARIAVEL_PASSAGEIRO';
  unidade_medida?: string;
  valor_unitario_previsto: number;
  fator_quantidade?: number;
  valor_realizado?: number;
  valor_contratado?: number;
  etapa_custo?: 'PREVISTO' | 'CONTRATADO' | 'INCORRIDO';
  data_contratacao?: string;
  data_contratacao_prevista?: string;
  data_vencimento_prevista?: string;
  observacoes?: string;
  status?: string;
  motivo?: string;
}

export interface CriarSimulacaoOcupacaoPayload {
  id_excursao: string;
  nome_cenario: string;
  ocupacao_simulada_qtd: number;
  preco_simulado_passageiro: number;
  custo_fixo_referencia?: number;
  custo_variavel_unitario_referencia?: number;
  cenario_selecionado?: boolean;
  status?: string;
}

export interface SalvarClientePayload {
  id?: string;
  nome_completo: string;
  cpf_numero?: string;
  data_nascimento?: string;
  telefone_whatsapp: string;
  email?: string;
  cidade_uf?: string;
  origem_contato?: string;
  base_legal_tratamento?: string;
  finalidade_tratamento?: string;
  consentimento_marketing?: boolean;
  observacoes?: string;
  status?: 'ATIVO' | 'INATIVO' | 'BLOQUEADO';
}

export interface ExcluirClientePayload {
  id_cliente?: string;
  id?: string;
  motivo?: string;
}

export interface ExcluirClienteResponse {
  ok: boolean;
  id: string;
  excluido_logico: boolean;
  excluido_em: string;
}

export interface ListarPassageirosPayload {
  id_excursao?: string;
  id_cliente?: string;
}

export interface SalvarPassageiroPayload {
  id?: string;
  id_cliente_pessoa?: string;
  id_cliente_responsavel_padrao?: string;
  nome_completo: string;
  documento_tipo: string;
  documento_numero?: string;
  orgao_emissor?: string;
  data_nascimento?: string;
  telefone_contato?: string;
  contato_emergencia_nome?: string;
  contato_emergencia_telefone?: string;
  observacao_sensivel_restrita?: string;
  base_legal_tratamento?: string;
  finalidade_tratamento?: string;
  consentimento_marketing?: boolean;
  status?: 'ATIVO' | 'INATIVO';
}

export interface ListarReservasPayload {
  id_excursao?: string;
  id_cliente?: string;
  status?: string;
}

export interface CriarPreReservaPayload {
  codigo_reserva?: string;
  id_excursao: string;
  id_cliente: string;
  prazo_validade_horas?: number;
  canal_venda?: string;
  desconto_valor?: number;
  motivo_desconto?: string;
  valor_sinal_previsto?: number;
  observacoes_internas?: string;
  passeios_adicionais?: Array<{
    id: string;
    titulo: string;
    valor_referencia?: number;
  }>;
  status_inicial?: 'PRE_RESERVA' | 'AGUARDANDO_SINAL';
  passageiros: Array<{
    id_passageiro: string;
    id_assento?: string;
    id_embarque: string;
    categoria_tarifa?: string;
    ocupa_assento?: boolean;
    conta_capacidade_legal?: boolean;
    gera_custo_variavel?: boolean;
    valor_individual?: number;
  }>;
  parcelas?: Array<{
    tipo_parcela?: string;
    data_vencimento: string;
    valor_previsto: number;
    observacoes?: string;
  }>;
}

export interface TrocarAssentoPayload {
  id_reserva_passageiro: string;
  id_novo_assento: string;
  motivo?: string;
}

export interface CheckinPassageiroPayload {
  id_reserva_passageiro: string;
  realizado?: boolean;
}

export interface CancelarReservaPayload {
  id_reserva: string;
  regra_cancelamento_aplicada?: string;
  valor_multa_retida?: number;
  motivo_cancelamento?: string;
}

export interface MarcarNoShowPayload {
  id_reserva: string;
  liberar_assento?: boolean;
  regra_cancelamento_aplicada?: string;
  valor_multa_retida?: number;
  motivo_cancelamento?: string;
}

export interface AdicionarListaEsperaPayload {
  id_excursao: string;
  id_cliente: string;
  qtd_vagas_desejadas?: number;
  observacoes?: string;
}

export interface AtualizarListaEsperaPayload {
  id_lista_espera: string;
  status?: 'AGUARDANDO' | 'NOTIFICADO' | 'CONVERTIDA' | 'DESISTENCIA' | 'EXPIRADA';
  notificar?: boolean;
  data_notificacao_vaga?: string;
  expira_oferta_em?: string;
  id_reserva_convertida?: string;
  observacoes?: string;
}

// ==================== Financeiro, Auditoria, Backup e LGPD ====================

export interface GerarParcelasPayload {
  id_reserva: string;
  renegociar_abertas?: boolean;
  parcelas: Array<{
    tipo_parcela?: string;
    data_vencimento: string;
    valor_previsto: number;
    observacoes?: string;
  }>;
}

export interface RegistrarPagamentoPayload {
  id_reserva: string;
  chave_idempotencia: string;
  referencia_externa_transacao?: string;
  data_pagamento?: string;
  valor_recebido_bruto: number;
  forma_pagamento: string;
  qtd_parcelas_maquininha?: number;
  taxa_operadora_valor?: number;
  situacao_liquidacao?: 'LIQUIDADO' | 'A_LIQUIDAR';
  data_prevista_liquidacao?: string;
  comprovante_drive_file_id?: string;
  status?: 'CONFIRMADO' | 'PENDENTE_CONFERENCIA';
  alocar_automaticamente?: boolean;
  alocacoes?: Array<{
    id_parcela: string;
    valor: number;
    observacoes?: string;
  }>;
}

export interface ConfirmarPagamentoPayload {
  id_pagamento: string;
  situacao_liquidacao?: 'LIQUIDADO' | 'A_LIQUIDAR';
  alocar_automaticamente?: boolean;
  alocacoes?: Array<{
    id_parcela: string;
    valor: number;
    observacoes?: string;
  }>;
  motivo?: string;
}

export interface CancelarPagamentoPayload {
  id_pagamento: string;
  motivo?: string;
}

export interface LiquidarOperadoraPayload {
  id_pagamento: string;
  data_liquidacao_efetiva?: string;
}

export interface AlocarPagamentoPayload {
  id_pagamento: string;
  alocacoes: Array<{
    id_parcela: string;
    valor: number;
    observacoes?: string;
  }>;
}

export interface EstornarPagamentoPayload {
  id_pagamento: string;
  chave_idempotencia: string;
  valor_estorno: number;
  motivo_estorno: string;
  forma_devolucao: string;
  data_estorno?: string;
  comprovante_drive_file_id?: string;
  reversoes?: Array<{
    id_alocacao_origem: string;
    valor: number;
  }>;
}

export interface SalvarDespesaPayload {
  id?: string;
  id_excursao: string;
  id_fornecedor?: string;
  id_custo_planejado?: string;
  categoria: string;
  descricao: string;
  fornecedor_avulso_nome?: string;
  numero_documento_fiscal?: string;
  data_contratacao?: string;
  data_competencia?: string;
  data_vencimento?: string;
  valor_obrigacao: number;
  observacoes?: string;
  status?: string;
}

export interface PagarDespesaPayload {
  id_despesa: string;
  chave_idempotencia: string;
  data_pagamento?: string;
  valor_pago: number;
  forma_pagamento: string;
  conta_origem?: string;
  comprovante_drive_file_id?: string;
  comprovante_nome_arquivo?: string;
  observacoes?: string;
}

export interface PainelFinanceiroExcursaoResponse {
  passageiros_ocupam_assento: number;
  passageiros_capacidade_legal: number;
  passageiros_com_custo_variavel: number;
  passageiros_pagantes: number;
  cortesias_e_gratuitos: number;
  custos_etapa_previsto: number;
  custos_etapa_contratado: number;
  custos_etapa_incorridos: number;
  custo_fixo_previsto: number;
  custo_variavel_unitario: number;
  orcamento_atualizado_meta: number;
  orcamento_atualizado_ocupacao: number;
  orcamento_nao_incorrido: number;
  despesas_incorridas: number;
  custos_realizados: number;
  despesas_pagas: number;
  despesas_pendentes: number;
  custo_final_projetado: number;
  custo_por_passageiro_efetivo: number;
  margem_contribuicao_unitaria: number;
  ponto_equilibrio_qtd: number | 'INVIAVEL';
  receita_contratada_confirmada: number;
  receita_multas_cancelamento: number;
  receita_em_pre_reserva: number;
  valor_bruto_reservas_canceladas: number;
  receita_bruta_paga_clientes: number;
  total_estornado: number;
  receita_liquida_estornos: number;
  total_taxas_operadora: number;
  valor_efetivamente_liquidado_caixa: number;
  valor_a_liquidar_operadora: number;
  total_a_receber_clientes: number;
  resultado_projetado: number;
  resultado_economico_contratado: number;
  resultado_operacional_realizado: number;
  fluxo_caixa_efetivo: number;
  fluxo_caixa_projetado_com_aliquidar: number;
}

export interface RestaurarBackupPayload {
  backup_file_id?: string;
  backup_json?: Record<string, unknown>;
  modo?: 'ISOLADO' | 'PRODUCAO';
  confirmar_sobrescrita_producao?: boolean;
  motivo?: string;
}

export interface AnonimizarTitularPayload {
  tipo_entidade: 'CLIENTES' | 'PASSAGEIROS';
  id_registro: string;
  motivo?: string;
}

// ==================== Agência Integrada (Pessoa 360, Produtos, CRM, Cotações, Vendas, Financeiro & Relatórios) ====================

export interface ClienteRegistro {
  id: string;
  nome_completo: string;
  cpf_mascarado?: string;
  cpf_numero?: string;
  data_nascimento?: string;
  telefone_whatsapp: string;
  email?: string;
  cidade_uf?: string;
  origem_contato?: string;
  base_legal_tratamento?: string;
  finalidade_tratamento?: string;
  consentimento_marketing?: boolean;
  anonimizado?: boolean;
  observacoes?: string;
  status: string;
  criado_em?: string;
  atualizado_em?: string;
  [key: string]: unknown;
}

export interface PassageiroRegistro {
  id: string;
  id_cliente_pessoa?: string;
  id_cliente_responsavel_padrao?: string;
  papel_vinculo?: 'PROPRIO' | 'DEPENDENTE' | string;
  nome_completo: string;
  documento_tipo: string;
  documento_mascarado?: string;
  documento_numero?: string;
  orgao_emissor?: string;
  data_nascimento?: string;
  telefone_contato?: string;
  contato_emergencia_nome?: string;
  contato_emergencia_telefone?: string;
  possui_observacao_embarque?: boolean;
  observacao_sensivel_restrita?: string;
  status: string;
  [key: string]: unknown;
}

export interface PessoaCentralDetalheResponse {
  pessoa: ClienteRegistro;
  passageiro_proprio: PassageiroRegistro | null;
  dependentes_vinculados: PassageiroRegistro[];
  passageiros_vinculados: PassageiroRegistro[];
  reservas: Array<{
    id: string;
    codigo_reserva: string;
    id_excursao: string;
    excursao_titulo: string;
    destino: string;
    data_saida: string;
    papel: 'COMPRADOR' | 'PASSAGEIRO' | 'COMPRADOR_E_PASSAGEIRO' | string;
    responsavel_financeiro?: boolean;
    inclui_dependentes?: boolean;
    valor_total_liquido: number;
    valor_liquido_recebido?: number;
    saldo_devedor?: number;
    status: string;
    data_reserva?: string;
  }>;
  vendas_intermediadas: Array<{
    id: string;
    codigo_venda: string;
    titulo_pacote: string;
    destino: string;
    data_ida: string;
    papel: string;
    valor_venda_liquido: number;
    valor_recebido?: number;
    saldo_receber_cliente?: number;
    status: string;
  }>;
  leads: CrmLeadRegistro[];
  cotacoes: CotacaoRegistro[];
  resumo: {
    pode_ver_financeiro?: boolean;
    total_compras: number;
    total_gasto: number | null;
    saldo_pendente: number | null;
    total_leads: number;
    total_cotacoes: number;
  };
}

export interface VincularPassageiroDePessoaPayload {
  id_cliente: string;
  id_cliente_responsavel_padrao?: string;
  documento_tipo?: string;
  documento_numero?: string;
  orgao_emissor?: string;
  contato_emergencia_nome?: string;
  contato_emergencia_telefone?: string;
  observacao_sensivel_restrita?: string;
}

export interface ProdutoFornecedorTarifaRegistro {
  id: string;
  id_produto: string;
  id_fornecedor: string;
  fornecedor_nome?: string;
  titulo_tarifa: string;
  custo_neto?: number;
  preco_sugerido: number;
  comissao_percentual?: number;
  prazo_confirmacao?: string;
  condicoes_pagamento?: string;
  observacoes?: string;
  eh_principal: boolean;
  status: string;
}

export interface ProdutoPacoteRegistro {
  id: string;
  codigo_produto: string;
  titulo: string;
  categoria: string;
  destino: string;
  uf_destino?: string;
  pais_destino?: string;
  duracao_dias: number;
  duracao_noites: number;
  regime_hospedagem?: string;
  descricao_resumida?: string;
  inclusos_texto?: string;
  nao_inclusos_texto?: string;
  texto_divulgacao_whatsapp?: string;
  preco_referencia_venda: number;
  custo_referencia_fornecedor?: number;
  margem_referencia_percentual?: number;
  id_fornecedor_principal?: string;
  fornecedor_principal_nome?: string;
  passeios_inclusos?: PasseioInclusoRef[];
  tarifas_fornecedores?: ProdutoFornecedorTarifaRegistro[];
  status: string;
}

export interface SalvarProdutoPayload {
  id?: string;
  codigo_produto?: string;
  titulo: string;
  categoria?: string;
  destino: string;
  uf_destino?: string;
  pais_destino?: string;
  duracao_dias?: number;
  duracao_noites?: number;
  regime_hospedagem?: string;
  descricao_resumida?: string;
  inclusos_texto?: string;
  nao_inclusos_texto?: string;
  texto_divulgacao_whatsapp?: string;
  preco_referencia_venda?: number;
  custo_referencia_fornecedor?: number;
  id_fornecedor_principal?: string;
  passeios_inclusos?: PasseioInclusoRef[];
  status?: 'ATIVO' | 'INATIVO';
}

export interface ExcluirProdutoResult {
  ok: boolean;
  excluido: boolean;
  id: string;
  motivo_bloqueio?: string;
  dependencias?: {
    vendas: number;
    tarifas: number;
    cotacoes: number;
    leads: number;
  };
}

export interface SalvarProdutoFornecedorTarifaPayload {
  id?: string;
  id_produto: string;
  id_fornecedor: string;
  titulo_tarifa: string;
  custo_neto?: number;
  preco_sugerido: number;
  comissao_percentual?: number;
  prazo_confirmacao?: string;
  condicoes_pagamento?: string;
  observacoes?: string;
  eh_principal?: boolean;
  status?: 'ATIVO' | 'INATIVO';
}

export type EtapaFunilCrm =
  | 'NOVO_CONTATO'
  | 'ATENDIMENTO'
  | 'COTACAO_ENVIADA'
  | 'NEGOCIACAO'
  | 'FECHADO_GANHO'
  | 'FECHADO_PERDIDO';

export interface CrmLeadRegistro {
  id: string;
  codigo_oportunidade: string;
  id_cliente: string;
  cliente_nome?: string;
  nome_contato: string;
  telefone_whatsapp: string;
  email?: string;
  titulo_oportunidade: string;
  tipo_interesse: string;
  id_produto?: string;
  produto_titulo?: string;
  id_excursao?: string;
  excursao_titulo?: string;
  destino_interesse?: string;
  data_prevista_viagem?: string;
  qtd_adultos: number;
  qtd_criancas: number;
  valor_estimado: number;
  origem_lead: string;
  etapa_funil: EtapaFunilCrm | string;
  prioridade: string;
  responsavel_id?: string;
  proximo_followup_em?: string;
  observacoes?: string;
  motivo_perda?: string;
  status: string;
  qtd_interacoes?: number;
  qtd_tarefas_pendentes?: number;
  criado_em?: string;
  atualizado_em?: string;
}

export interface CrmInteracaoRegistro {
  id: string;
  id_lead: string;
  id_cliente?: string;
  tipo_interacao: string;
  resumo: string;
  data_hora: string;
  autor_id?: string;
}

export interface CrmTarefaRegistro {
  id: string;
  id_lead?: string;
  lead_titulo?: string;
  id_cliente?: string;
  cliente_nome?: string;
  titulo: string;
  descricao?: string;
  data_vencimento?: string;
  prioridade: string;
  concluida: boolean;
  concluida_em?: string;
}

export interface CrmLeadDetalheResponse {
  lead: CrmLeadRegistro;
  interacoes: CrmInteracaoRegistro[];
  tarefas: CrmTarefaRegistro[];
  cotacoes: CotacaoRegistro[];
}

export interface SalvarLeadCrmPayload {
  id?: string;
  id_cliente?: string;
  nome_contato?: string;
  telefone_whatsapp?: string;
  email?: string;
  titulo_oportunidade: string;
  tipo_interesse?: string;
  id_produto?: string;
  id_excursao?: string;
  destino_interesse?: string;
  data_prevista_viagem?: string;
  qtd_adultos?: number;
  qtd_criancas?: number;
  valor_estimado?: number;
  origem_lead?: string;
  etapa_funil?: EtapaFunilCrm | string;
  prioridade?: string;
  proximo_followup_em?: string;
  observacoes?: string;
  motivo_perda?: string;
}

export interface MoverEtapaLeadCrmPayload {
  id_lead: string;
  etapa_funil: EtapaFunilCrm | string;
  motivo_perda?: string;
}

export interface RegistrarInteracaoCrmPayload {
  id_lead: string;
  tipo_interacao?: string;
  resumo: string;
}

export interface SalvarTarefaCrmPayload {
  id?: string;
  id_lead?: string;
  id_cliente?: string;
  titulo?: string;
  descricao?: string;
  data_vencimento?: string;
  prioridade?: string;
  concluida?: boolean;
  toggle_concluida?: boolean;
}

export interface CotacaoOpcaoRegistro {
  id?: string;
  id_cotacao?: string;
  ordem?: number;
  titulo_opcao: string;
  id_produto?: string;
  id_fornecedor?: string;
  fornecedor_nome?: string;
  hospedagem_nome?: string;
  regime_hospedagem?: string;
  transporte_descricao?: string;
  custo_fornecedor?: number;
  taxa_adicional?: number;
  valor_venda_total: number;
  comissao_agencia?: number;
  margem_percentual?: number;
  observacoes?: string;
  selecionada?: boolean;
}

export interface CotacaoRegistro {
  id: string;
  codigo_cotacao: string;
  id_cliente: string;
  cliente_nome?: string;
  cliente_whatsapp?: string;
  id_lead?: string;
  titulo: string;
  destino: string;
  data_ida?: string;
  data_volta?: string;
  qtd_passageiros: number;
  observacoes_comerciais?: string;
  validade_ate?: string;
  id_opcao_escolhida?: string;
  id_venda_convertida?: string;
  chave_idempotencia_conversao?: string;
  status:
    | 'RASCUNHO'
    | 'ENVIADA'
    | 'APROVADA'
    | 'EM_CONVERSAO'
    | 'CONVERTIDA'
    | 'RECUSADA'
    | 'EXPIRADA'
    | string;
  opcoes: CotacaoOpcaoRegistro[];
  criado_em?: string;
  atualizado_em?: string;
}

export interface SalvarCotacaoPayload {
  id?: string;
  id_cliente: string;
  id_lead?: string;
  titulo: string;
  destino: string;
  data_ida?: string;
  data_volta?: string;
  qtd_passageiros?: number;
  observacoes_comerciais?: string;
  validade_ate?: string;
  status?: string;
  opcoes?: CotacaoOpcaoRegistro[];
}

export interface ConverterCotacaoEmVendaPayload {
  id_cotacao: string;
  id_opcao: string;
  chave_idempotencia?: string;
  id_fornecedor_operadora?: string;
  localizador_fornecedor?: string;
  desconto_valor?: number;
  forma_recebimento_padrao?: string;
  passageiros_ids?: string[];
  observacoes?: string;
}

export interface VendaIntermediadaRegistro {
  id: string;
  codigo_venda: string;
  id_cliente_comprador: string;
  comprador_nome?: string;
  comprador_whatsapp?: string;
  id_fornecedor_operadora?: string;
  fornecedor_nome?: string;
  id_produto?: string;
  id_cotacao_origem?: string;
  id_lead_origem?: string;
  titulo_pacote: string;
  destino: string;
  data_ida?: string;
  data_volta?: string;
  localizador_fornecedor?: string;
  qtd_passageiros: number;
  valor_venda_bruto: number;
  desconto_valor: number;
  valor_venda_liquido: number;
  custo_fornecedor?: number;
  comissao_agencia_valor?: number;
  margem_percentual?: number;
  forma_recebimento_padrao: string;
  valor_recebido?: number;
  saldo_receber_cliente?: number;
  valor_pago_fornecedor?: number;
  saldo_pagar_fornecedor?: number;
  observacoes?: string;
  status: string;
  passageiros?: Array<{
    id: string;
    id_venda: string;
    id_cliente_pessoa: string;
    nome_completo: string;
    documento_mascarado?: string;
    papel: string;
  }>;
  criado_em?: string;
  atualizado_em?: string;
}

export interface VendaIntermediadaDetalheResponse {
  venda: VendaIntermediadaRegistro;
  lancamentos: LancamentoFinanceiroRegistro[];
}

export interface CriarVendaIntermediadaPayload {
  codigo_venda?: string;
  chave_idempotencia?: string;
  id_cliente_comprador: string;
  id_fornecedor_operadora?: string;
  id_produto?: string;
  id_cotacao_origem?: string;
  id_lead_origem?: string;
  titulo_pacote: string;
  destino: string;
  data_ida?: string;
  data_volta?: string;
  localizador_fornecedor?: string;
  qtd_passageiros?: number;
  valor_venda_bruto: number;
  desconto_valor?: number;
  custo_fornecedor?: number;
  forma_recebimento_padrao?: string;
  valor_entrada_recebido?: number;
  passageiros_ids?: string[];
  observacoes?: string;
  status?: string;
}

export interface AtualizarStatusVendaIntermediadaPayload {
  id_venda: string;
  novo_status: string;
  localizador_fornecedor?: string;
  motivo?: string;
}

export interface LancamentoFinanceiroRegistro {
  id: string;
  tipo_movimento: 'RECEITA' | 'DESPESA' | string;
  origem_tipo: 'AVULSO_AGENCIA' | 'VENDA_INTERMEDIADA' | 'REPASSE_FORNECEDOR' | string;
  id_origem?: string;
  id_cliente?: string;
  cliente_nome?: string;
  id_fornecedor?: string;
  fornecedor_nome?: string;
  categoria: string;
  descricao: string;
  forma_pagamento: string;
  data_vencimento?: string;
  data_competencia?: string;
  data_liquidacao?: string;
  valor_previsto: number;
  valor_realizado: number;
  status: 'PENDENTE' | 'PARCIAL' | 'LIQUIDADO' | 'CANCELADO' | string;
  comprovante_referencia?: string;
  observacoes?: string;
}

export interface SalvarLancamentoFinanceiroPayload {
  id?: string;
  tipo_movimento: 'RECEITA' | 'DESPESA';
  origem_tipo?: 'AVULSO_AGENCIA' | 'VENDA_INTERMEDIADA' | 'REPASSE_FORNECEDOR';
  id_origem?: string;
  id_cliente?: string;
  id_fornecedor?: string;
  categoria?: string;
  descricao: string;
  forma_pagamento?: string;
  data_vencimento?: string;
  data_competencia?: string;
  data_liquidacao?: string;
  valor_previsto: number;
  valor_realizado?: number;
  status?: 'PENDENTE' | 'PARCIAL' | 'LIQUIDADO' | 'CANCELADO';
  comprovante_referencia?: string;
  observacoes?: string;
}

export interface LiquidarLancamentoFinanceiroPayload {
  id_lancamento: string;
  valor_pago?: number;
  forma_pagamento?: string;
  data_liquidacao?: string;
  comprovante_referencia?: string;
}

export interface FinanceiroVisaoGeralResponse {
  consolidado: {
    recebido_total: number;
    a_receber_total: number;
    pago_total: number;
    a_pagar_total: number;
    saldo_caixa_atual: number;
    resultado_combinado_projetado: number;
  };
  excursoes_proprias: {
    receita_contratada: number;
    recebido_liquido: number;
    a_receber: number;
    despesas_incorridas: number;
    despesas_pagas: number;
    despesas_pendentes: number;
    resultado_projetado: number;
    itens: Array<{
      id_excursao: string;
      codigo_excursao: string;
      titulo: string;
      data_saida: string;
      status: string;
      receita_contratada: number;
      recebido_liquido: number;
      a_receber: number;
      despesas_incorridas: number;
      despesas_pagas: number;
      despesas_pendentes: number;
      resultado_projetado: number;
    }>;
  };
  vendas_intermediadas: {
    valor_bruto: number;
    valor_liquido: number;
    custo_fornecedores: number;
    comissao_agencia: number;
    margem_media_percentual: number;
    recebido_clientes: number;
    a_receber_clientes: number;
    pago_fornecedores: number;
    a_pagar_fornecedores: number;
  };
  lancamentos_gerais: LancamentoFinanceiroRegistro[];
  parcelas_excursoes_abertas: Array<{
    id: string;
    origem: string;
    id_reserva: string;
    codigo_referencia: string;
    titulo: string;
    pessoa_nome: string;
    data_vencimento: string;
    valor_previsto: number;
    valor_pago: number;
    saldo_parcela: number;
    status: string;
  }>;
  despesas_excursoes_abertas: Array<{
    id: string;
    origem: string;
    id_excursao: string;
    titulo: string;
    fornecedor_nome: string;
    categoria: string;
    data_vencimento: string;
    valor_obrigacao: number;
    valor_pago_acumulado: number;
    saldo_a_pagar: number;
    status: string;
  }>;
}

export interface AlertaOperacional {
  id: string;
  tipo: string;
  severidade: 'alta' | 'media' | 'baixa' | string;
  titulo: string;
  destino_rota: string;
}

export interface DashboardResumoResponse {
  kpis: {
    excursoes_ativas: number;
    reservas_ativas: number;
    vendas_intermediadas: number;
    passageiros_ativos: number;
    ocupacao_media: number;
    leads_ativos: number;
    cotacoes_abertas: number;
    valores_recebidos: number | null;
    valores_a_receber: number | null;
    valores_a_pagar: number | null;
    resultado_projetado: number | null;
  };
  comparativo_financeiro: {
    excursoes_receita: number;
    excursoes_recebido: number;
    excursoes_despesas: number;
    excursoes_resultado: number;
    intermediadas_bruto: number;
    intermediadas_custo: number;
    intermediadas_comissao: number;
    intermediadas_recebido: number;
  } | null;
  alertas_operacionais: AlertaOperacional[];
  atividades_recentes: Array<{
    id: string;
    data_hora: string;
    aba_entidade: string;
    acao: string;
    motivo: string;
  }>;
}

export interface RelatorioConsolidadoResponse {
  pode_ver_financeiro?: boolean;
  periodo: {
    data_inicio: string;
    data_fim: string;
  };
  excursoes: Array<{
    id: string;
    codigo: string;
    titulo: string;
    destino: string;
    data_saida: string;
    ocupacao_pct: number;
    passageiros: number;
    capacidade: number;
    receita_contratada?: number | null;
    despesas_incorridas?: number | null;
    resultado_projetado?: number | null;
    status: string;
  }>;
  vendas_intermediadas: VendaIntermediadaRegistro[];
  funil_crm: {
    total_leads: number;
    ganhos: number;
    perdidos: number;
    taxa_conversao_pct: number;
    por_etapa: Record<string, number>;
    total_cotacoes: number;
    cotacoes_convertidas: number;
  };
  ranking_clientes: Array<{
    id_cliente: string;
    nome: string;
    valor_total: number;
  }>;
  ranking_fornecedores: Array<{
    id_fornecedor: string;
    nome: string;
    volume_compras: number;
  }>;
}

export interface ManifestoAnttResponse {
  excursao: {
    id: string;
    codigo_excursao: string;
    titulo: string;
    destino: string;
    data_saida: string;
    data_retorno: string;
    tipo_transporte: string;
    capacidade_legal: number;
  };
  gerado_em: string;
  total_passageiros: number;
  passageiros: Array<{
    id_reserva_passageiro: string;
    nome_completo: string;
    documento_tipo: string;
    documento_numero: string;
    orgao_emissor: string;
    data_nascimento: string;
    categoria_tarifa: string;
    ocupa_assento: boolean;
    numero_assento: string;
    ponto_embarque: string;
    horario_embarque: string;
    checkin_realizado: boolean;
  }>;
}

// ==================== Importador Legado (Google Sheets Export JSON / CSV) ====================

export type LegacySheetTabName =
  | 'USUARIOS'
  | 'CONFIGURACOES'
  | 'FORNECEDORES'
  | 'VEICULOS'
  | 'PONTOS_EMBARQUE'
  | 'CLIENTES'
  | 'PASSAGEIROS'
  | 'EXCURSOES'
  | 'ASSENTOS'
  | 'RESERVAS'
  | 'RESERVA_PASSAGEIROS'
  | 'PAGAMENTOS'
  | 'PARCELAS'
  | 'DESPESAS'
  | 'PRODUTOS'
  | 'CRM_LEADS'
  | 'COTACOES'
  | 'VENDAS_INTERMEDIADAS'
  | 'LANCAMENTOS_FINANCEIROS';

export interface LegacyImportSummaryItem {
  aba: LegacySheetTabName | string;
  colecao_destino: string;
  total_linhas: number;
  novos: number;
  existentes_atualizados: number;
  ignorados: number;
}

export interface LegacyImportIssue {
  aba: string;
  linha: number;
  campo?: string;
  severidade: 'ERRO' | 'AVISO';
  mensagem: string;
}

export interface LegacyImportReport {
  modo: 'DRY_RUN' | 'IMPORTACAO_REAL';
  executado_em: string;
  total_registros_lidos: number;
  total_gravados: number;
  erros: LegacyImportIssue[];
  avisos: LegacyImportIssue[];
  resumo_por_aba: LegacyImportSummaryItem[];
}
