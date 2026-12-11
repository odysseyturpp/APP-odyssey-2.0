/**
 * 01_Schema.gs
 * Definição definitiva das 35 abas do Google Sheets na ordem exata de dependência.
 */

const SCHEMA_ABAS = [
  {
    nome: 'CONFIGURACOES',
    cabecalhos: [
      'id', 'chave', 'valor', 'tipo_valor', 'categoria', 'descricao',
      'editavel_ui', 'status', 'criado_em', 'atualizado_em', 'atualizado_por'
    ],
    formatos: { 7: 'BOOLEAN', 9: 'DATETIME', 10: 'DATETIME' },
    validacoes: {
      4: { lista: ['TEXTO', 'NUMERO', 'BOOLEANO', 'JSON', 'DATA'], estrita: true },
      5: { lista: ['FINANCEIRO', 'OPERACIONAL', 'LGPD', 'SISTEMA'], estrita: true },
      7: { booleano: true },
      8: { lista: ['ATIVO', 'INATIVO'], estrita: true }
    }
  },
  {
    nome: 'USUARIOS',
    cabecalhos: [
      'id', 'nome_completo', 'username', 'email', 'senha_hash', 'senha_salt',
      'perfil', 'permissoes_customizadas_json', 'ultimo_login_em', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por',
      'firebase_uid', 'sessoes_invalidas_antes_em'
    ],
    formatos: { 9: 'DATETIME', 11: 'DATETIME', 12: 'DATETIME', 15: 'BOOLEAN', 16: 'DATETIME', 19: 'DATETIME' },
    validacoes: {
      7: { lista: ['PROPRIETARIO_MASTER', 'ADMINISTRADOR', 'SOCIO', 'FINANCEIRO', 'OPERACIONAL', 'CONSULTA'], estrita: true },
      10: { lista: ['ATIVO', 'INATIVO'], estrita: true },
      15: { booleano: true }
    }
  },
  {
    nome: 'SESSOES',
    cabecalhos: [
      'id', 'id_usuario', 'nonce_hash', 'token_hash', 'jti_hash_origem',
      'origem_dispositivo', 'emitida_em', 'expira_em', 'ultimo_acesso_em',
      'revogada_em', 'motivo_revogacao', 'status'
    ],
    formatos: { 7: 'DATETIME', 8: 'DATETIME', 9: 'DATETIME', 10: 'DATETIME' },
    validacoes: {
      12: { lista: ['CHALLENGE_PENDENTE', 'ATIVA', 'EXPIRADA', 'REVOGADA'], estrita: true }
    }
  },
  {
    nome: 'FORNECEDORES',
    cabecalhos: [
      'id', 'razao_social_ou_nome', 'nome_fantasia', 'tipo_pessoa', 'documento_hash',
      'documento_mascarado', 'documento_numero', 'categoria', 'telefone_principal',
      'email', 'cidade_uf', 'dados_bancarios_pix', 'observacoes', 'status',
      'arquivado', 'arquivado_em', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 15: 'BOOLEAN', 16: 'DATETIME', 17: 'DATETIME', 18: 'DATETIME', 21: 'BOOLEAN', 22: 'DATETIME' },
    validacoes: {
      4: { lista: ['PJ', 'PF'], estrita: true },
      8: { lista: ['TRANSPORTE', 'HOSPEDAGEM', 'ALIMENTACAO', 'INGRESSO', 'GUIA', 'SEGURO', 'MARKETING', 'ADMINISTRATIVO', 'OUTRO'], estrita: false },
      14: { lista: ['ATIVO', 'INATIVO', 'BLOQUEADO'], estrita: true },
      15: { booleano: true },
      21: { booleano: true }
    }
  },
  {
    nome: 'VEICULOS',
    cabecalhos: [
      'id', 'id_fornecedor', 'codigo_modelo', 'nome_identificacao', 'tipo_transporte',
      'capacidade_legal_passageiros', 'qtd_assentos_fisicos_passageiros',
      'qtd_assentos_tripulacao_cabine', 'qtd_andares', 'layout_mapa_json',
      'possui_ar_condicionado', 'possui_sanitario', 'possui_wifi', 'status',
      'arquivado', 'arquivado_em', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      6: 'INT', 7: 'INT', 8: 'INT', 9: 'INT',
      11: 'BOOLEAN', 12: 'BOOLEAN', 13: 'BOOLEAN', 15: 'BOOLEAN',
      16: 'DATETIME', 17: 'DATETIME', 18: 'DATETIME', 21: 'BOOLEAN', 22: 'DATETIME'
    },
    validacoes: {
      5: { lista: ['ONIBUS_CONVENCIONAL', 'ONIBUS_EXECUTIVO', 'ONIBUS_SEMI_LEITO', 'ONIBUS_LEITO', 'DOUBLE_DECKER', 'MICRO_ONIBUS', 'VAN', 'OUTRO'], estrita: true },
      6: { inteiroMin: 1 },
      7: { inteiroMin: 1 },
      8: { inteiroMin: 0 },
      14: { lista: ['ATIVO', 'INATIVO', 'EM_MANUTENCAO'], estrita: true }
    }
  },
  {
    nome: 'PONTOS_EMBARQUE',
    cabecalhos: [
      'id', 'nome_ponto', 'cidade', 'uf', 'endereco_completo', 'ponto_referencia',
      'link_mapa', 'status', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 9: 'DATETIME', 10: 'DATETIME', 13: 'BOOLEAN', 14: 'DATETIME' },
    validacoes: {
      8: { lista: ['ATIVO', 'INATIVO'], estrita: true },
      13: { booleano: true }
    }
  },
  {
    nome: 'CLIENTES',
    cabecalhos: [
      'id', 'nome_completo', 'cpf_hash', 'cpf_mascarado', 'cpf_numero',
      'data_nascimento', 'telefone_whatsapp', 'email', 'cidade_uf', 'origem_contato',
      'base_legal_tratamento', 'finalidade_tratamento', 'data_registro_base_legal',
      'consentimento_marketing', 'data_consentimento_marketing', 'prazo_retencao_ate',
      'total_reservas_ativas', 'total_pago_historico', 'saldo_devedor_atual',
      'anonimizado', 'data_anonimizacao', 'observacoes', 'status', 'arquivado',
      'arquivado_em', 'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      6: 'DATE', 13: 'DATETIME', 14: 'BOOLEAN', 15: 'DATETIME', 16: 'DATE',
      17: 'INT', 18: 'CURRENCY', 19: 'CURRENCY', 20: 'BOOLEAN', 21: 'DATETIME',
      24: 'BOOLEAN', 25: 'DATETIME', 26: 'DATETIME', 27: 'DATETIME',
      30: 'BOOLEAN', 31: 'DATETIME'
    },
    validacoes: {
      10: { lista: ['INSTAGRAM', 'WHATSAPP', 'INDICACAO', 'SITE', 'PRESENCIAL', 'OUTRO'], estrita: false },
      11: { lista: ['EXECUCAO_CONTRATO', 'OBRIGACAO_LEGAL_REGULATORIA', 'EXERCICIO_DIREITOS', 'CONSENTIMENTO', 'LEGITIMO_INTERESSE'], estrita: true },
      23: { lista: ['ATIVO', 'INATIVO', 'BLOQUEADO', 'INADIMPLENTE'], estrita: true }
    },
    formulas: {
      17: '=IF(A{r}="","",COUNTIFS(RESERVAS!D$2:D,A{r},RESERVAS!AE$2:AE,"<>CANCELADA",RESERVAS!AE$2:AE,"<>EXPIRADA",RESERVAS!AL$2:AL,FALSE))',
      18: '=IF(A{r}="","",SUMIFS(RESERVAS!S$2:S,RESERVAS!D$2:D,A{r},RESERVAS!AL$2:AL,FALSE))',
      19: '=IF(A{r}="","",SUMIFS(RESERVAS!Y$2:Y,RESERVAS!D$2:D,A{r},RESERVAS!AL$2:AL,FALSE))'
    }
  },
  {
    nome: 'PASSAGEIROS',
    cabecalhos: [
      'id', 'id_cliente_responsavel_padrao', 'nome_completo', 'documento_tipo',
      'documento_hash', 'documento_mascarado', 'documento_numero', 'orgao_emissor',
      'data_nascimento', 'telefone_contato', 'contato_emergencia_nome',
      'contato_emergencia_telefone', 'possui_observacao_embarque',
      'observacao_sensivel_restrita', 'base_legal_tratamento', 'finalidade_tratamento',
      'data_registro_base_legal', 'consentimento_marketing', 'data_consentimento_marketing',
      'prazo_retencao_ate', 'anonimizado', 'data_anonimizacao', 'status',
      'arquivado', 'arquivado_em', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por',
      'id_cliente_pessoa'
    ],
    formatos: {
      9: 'DATE', 13: 'BOOLEAN', 17: 'DATETIME', 18: 'BOOLEAN', 19: 'DATETIME',
      20: 'DATE', 21: 'BOOLEAN', 22: 'DATETIME', 24: 'BOOLEAN', 25: 'DATETIME',
      26: 'DATETIME', 27: 'DATETIME', 30: 'BOOLEAN', 31: 'DATETIME'
    },
    validacoes: {
      4: { lista: ['CPF', 'RG', 'PASSAPORTE', 'CERTIDAO_NASCIMENTO', 'SEM_DOCUMENTO'], estrita: true },
      15: { lista: ['EXECUCAO_CONTRATO', 'OBRIGACAO_LEGAL_REGULATORIA', 'EXERCICIO_DIREITOS', 'CONSENTIMENTO', 'LEGITIMO_INTERESSE'], estrita: true },
      23: { lista: ['ATIVO', 'INATIVO', 'RESTRITO'], estrita: true }
    }
  },
  {
    nome: 'EXCURSOES',
    cabecalhos: [
      'id', 'codigo_excursao', 'titulo', 'destino', 'uf_destino', 'modalidade',
      'data_saida', 'hora_saida', 'data_retorno', 'hora_retorno', 'qtd_dias', 'qtd_noites',
      'inclui_hospedagem_passageiros', 'regime_hospedagem_padrao', 'id_veiculo',
      'tipo_transporte_snapshot', 'equipe_motorista_responsavel', 'equipe_demais_integrantes',
      'observacoes_regras_especificas', 'capacidade_legal_passageiros', 'qtd_assentos_veiculo',
      'qtd_base_planejada', 'orcamento_inicial_congelado', 'preco_venda_padrao',
      'sinal_minimo_percentual', 'data_limite_quitacao',
      'qtd_assentos_ocupados', 'qtd_passageiros_sem_assento', 'qtd_passageiros_totais_ativos',
      'qtd_passageiros_confirmados', 'qtd_assentos_bloqueados', 'qtd_pessoas_tripulacao_salao',
      'vagas_assento_disponiveis', 'vagas_legais_disponiveis', 'vagas_disponiveis', 'taxa_ocupacao',
      'custo_fixo_previsto', 'custo_variavel_estimado_passageiro', 'orcamento_atualizado_meta',
      'orcamento_atualizado_ocupacao', 'orcamento_nao_incorrido', 'despesas_incorridas',
      'despesas_pagas', 'despesas_pendentes', 'custo_final_projetado', 'custo_por_passageiro_efetivo',
      'margem_contribuicao_unitaria', 'ponto_equilibrio_qtd',
      'receita_contratada_confirmada', 'receita_multas_cancelamento', 'receita_em_pre_reserva',
      'valor_bruto_reservas_canceladas', 'receita_bruta_paga_clientes', 'total_estornado',
      'receita_liquida_estornos', 'total_taxas_operadora', 'valor_efetivamente_liquidado_caixa',
      'valor_a_liquidar_operadora', 'total_a_receber_clientes',
      'resultado_projetado', 'resultado_economico_contratado', 'resultado_operacional_realizado',
      'fluxo_caixa_efetivo', 'fluxo_caixa_projetado_com_aliquidar',
      'status', 'arquivado', 'arquivado_em', 'criado_em', 'atualizado_em',
      'criado_por', 'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      7: 'DATE', 8: 'TIME', 9: 'DATE', 10: 'TIME', 11: 'INT', 12: 'INT', 13: 'BOOLEAN',
      20: 'INT', 21: 'INT', 22: 'INT', 23: 'CURRENCY', 24: 'CURRENCY', 25: 'PERCENT', 26: 'DATE',
      27: 'INT', 28: 'INT', 29: 'INT', 30: 'INT', 31: 'INT', 32: 'INT',
      33: 'INT', 34: 'INT', 35: 'INT', 36: 'PERCENT',
      37: 'CURRENCY', 38: 'CURRENCY', 39: 'CURRENCY', 40: 'CURRENCY', 41: 'CURRENCY',
      42: 'CURRENCY', 43: 'CURRENCY', 44: 'CURRENCY', 45: 'CURRENCY', 46: 'CURRENCY',
      47: 'CURRENCY', 48: 'INT',
      49: 'CURRENCY', 50: 'CURRENCY', 51: 'CURRENCY', 52: 'CURRENCY', 53: 'CURRENCY',
      54: 'CURRENCY', 55: 'CURRENCY', 56: 'CURRENCY', 57: 'CURRENCY', 58: 'CURRENCY',
      59: 'CURRENCY', 60: 'CURRENCY', 61: 'CURRENCY', 62: 'CURRENCY', 63: 'CURRENCY', 64: 'CURRENCY',
      66: 'BOOLEAN', 67: 'DATETIME', 68: 'DATETIME', 69: 'DATETIME', 72: 'BOOLEAN', 73: 'DATETIME'
    },
    validacoes: {
      6: { lista: ['BATE_VOLTA', 'PERNOITE_CURTA', 'MULTI_DIAS', 'PACOTE_SEMANAL', 'PERSONALIZADA'], estrita: true },
      14: { lista: ['NAO_APLICA', 'SOMENTE_CAFE', 'MEIA_PENSAO', 'PENSAO_COMPLETA', 'ALL_INCLUSIVE', 'PERSONALIZADO'], estrita: true },
      65: { lista: ['PLANEJAMENTO', 'ABERTA', 'LOTADA', 'CONFIRMADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'], estrita: true }
    },
    formulas: {
      11: '=IF(A{r}="","",MAX(1,(I{r}-G{r})+1))',
      12: '=IF(A{r}="","",MAX(0,I{r}-G{r}))',
      27: '=IF(A{r}="","",COUNTIFS(RESERVA_PASSAGEIROS!C$2:C,A{r},RESERVA_PASSAGEIROS!H$2:H,TRUE,RESERVA_PASSAGEIROS!V$2:V,TRUE))',
      28: '=IF(A{r}="","",COUNTIFS(RESERVA_PASSAGEIROS!C$2:C,A{r},RESERVA_PASSAGEIROS!H$2:H,FALSE,RESERVA_PASSAGEIROS!V$2:V,TRUE))',
      29: '=IF(A{r}="","",AA{r}+AB{r})',
      30: '=IF(A{r}="","",COUNTIFS(RESERVA_PASSAGEIROS!C$2:C,A{r},RESERVA_PASSAGEIROS!V$2:V,TRUE,RESERVA_PASSAGEIROS!U$2:U,"CONFIRMADA_PARCIAL")+COUNTIFS(RESERVA_PASSAGEIROS!C$2:C,A{r},RESERVA_PASSAGEIROS!V$2:V,TRUE,RESERVA_PASSAGEIROS!U$2:U,"QUITADA"))',
      31: '=IF(A{r}="","",COUNTIFS(ASSENTOS!B$2:B,A{r},ASSENTOS!I$2:I,"BLOQUEADO",ASSENTOS!Q$2:Q,FALSE))',
      32: '=IF(A{r}="","",COUNTIFS(ASSENTOS!B$2:B,A{r},ASSENTOS!I$2:I,"BLOQUEADO",ASSENTOS!J$2:J,"TRIPULACAO_GUIA",ASSENTOS!Q$2:Q,FALSE))',
      33: '=IF(A{r}="","",MAX(0,U{r}-AA{r}-AE{r}))',
      34: '=IF(A{r}="","",MAX(0,T{r}-AC{r}-AF{r}))',
      35: '=IF(A{r}="","",MIN(AG{r},AH{r}))',
      36: '=IF(A{r}="","",IF(T{r}=0,0,(AC{r}+AF{r})/T{r}))',
      37: '=IF(A{r}="","",SUMIFS(CUSTOS!M$2:M,CUSTOS!B$2:B,A{r},CUSTOS!U$2:U,"ATIVO",CUSTOS!AC$2:AC,FALSE)+SUMIFS(CUSTOS!M$2:M,CUSTOS!B$2:B,A{r},CUSTOS!U$2:U,"ENCERRADO",CUSTOS!AC$2:AC,FALSE))',
      38: '=IF(A{r}="","",SUMIFS(CUSTOS!N$2:N,CUSTOS!B$2:B,A{r},CUSTOS!U$2:U,"ATIVO",CUSTOS!AC$2:AC,FALSE)+SUMIFS(CUSTOS!N$2:N,CUSTOS!B$2:B,A{r},CUSTOS!U$2:U,"ENCERRADO",CUSTOS!AC$2:AC,FALSE))',
      39: '=IF(A{r}="","",AK{r}+(AL{r}*V{r}))',
      40: '=IF(A{r}="","",AK{r}+(AL{r}*AC{r}))',
      41: '=IF(A{r}="","",SUMIFS(CUSTOS!T$2:T,CUSTOS!B$2:B,A{r},CUSTOS!AC$2:AC,FALSE))',
      42: '=IF(A{r}="","",SUMIFS(DESPESAS!L$2:L,DESPESAS!B$2:B,A{r},DESPESAS!R$2:R,"<>CANCELADA",DESPESAS!Y$2:Y,FALSE))',
      43: '=IF(A{r}="","",SUMIFS(DESPESAS!M$2:M,DESPESAS!B$2:B,A{r},DESPESAS!R$2:R,"<>CANCELADA",DESPESAS!Y$2:Y,FALSE))',
      44: '=IF(A{r}="","",SUMIFS(DESPESAS!N$2:N,DESPESAS!B$2:B,A{r},DESPESAS!R$2:R,"<>CANCELADA",DESPESAS!Y$2:Y,FALSE))',
      45: '=IF(A{r}="","",IF(BM{r}="CONCLUIDA",AP{r},AP{r}+AO{r}))',
      46: '=IF(A{r}="","",IF(AD{r}=0,0,AS{r}/AD{r}))',
      47: '=IF(A{r}="","",X{r}-AL{r})',
      48: '=IF(A{r}="","",IF(AU{r}<=0,"INVIAVEL",ROUNDUP(AK{r}/AU{r},0)))',
      49: '=IF(A{r}="","",SUMIFS(RESERVAS!P$2:P,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"CONFIRMADA_PARCIAL",RESERVAS!AL$2:AL,FALSE)+SUMIFS(RESERVAS!P$2:P,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"QUITADA",RESERVAS!AL$2:AL,FALSE)+SUMIFS(RESERVAS!P$2:P,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"NO_SHOW",RESERVAS!AL$2:AL,FALSE))',
      50: '=IF(A{r}="","",SUMIFS(RESERVAS!P$2:P,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"CANCELADA",RESERVAS!AL$2:AL,FALSE)+SUMIFS(RESERVAS!P$2:P,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"EXPIRADA",RESERVAS!AL$2:AL,FALSE))',
      51: '=IF(A{r}="","",SUMIFS(RESERVAS!L$2:L,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"PRE_RESERVA",RESERVAS!AL$2:AL,FALSE)+SUMIFS(RESERVAS!L$2:L,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"AGUARDANDO_SINAL",RESERVAS!AL$2:AL,FALSE))',
      52: '=IF(A{r}="","",SUMIFS(RESERVAS!L$2:L,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"CANCELADA",RESERVAS!AL$2:AL,FALSE)+SUMIFS(RESERVAS!L$2:L,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"EXPIRADA",RESERVAS!AL$2:AL,FALSE))',
      53: '=IF(A{r}="","",SUMIFS(RESERVAS!Q$2:Q,RESERVAS!C$2:C,A{r},RESERVAS!AL$2:AL,FALSE))',
      54: '=IF(A{r}="","",SUMIFS(RESERVAS!R$2:R,RESERVAS!C$2:C,A{r},RESERVAS!AL$2:AL,FALSE))',
      55: '=IF(A{r}="","",SUMIFS(RESERVAS!S$2:S,RESERVAS!C$2:C,A{r},RESERVAS!AL$2:AL,FALSE))',
      56: '=IF(A{r}="","",SUMIFS(RESERVAS!T$2:T,RESERVAS!C$2:C,A{r},RESERVAS!AL$2:AL,FALSE))',
      57: '=IF(A{r}="","",SUMIFS(RESERVAS!U$2:U,RESERVAS!C$2:C,A{r},RESERVAS!AL$2:AL,FALSE))',
      58: '=IF(A{r}="","",SUMIFS(RESERVAS!V$2:V,RESERVAS!C$2:C,A{r},RESERVAS!AL$2:AL,FALSE))',
      59: '=IF(A{r}="","",SUMIFS(RESERVAS!Y$2:Y,RESERVAS!C$2:C,A{r},RESERVAS!AL$2:AL,FALSE))',
      60: '=IF(A{r}="","",(AW{r}+AX{r})-AS{r}-BD{r})',
      61: '=IF(A{r}="","",(AW{r}+AX{r})-AP{r}-BD{r})',
      62: '=IF(A{r}="","",IF(BM{r}="CONCLUIDA",(AW{r}+AX{r}-SUMIFS(RESERVAS!R$2:R,RESERVAS!C$2:C,A{r},RESERVAS!AE$2:AE,"<>CANCELADA",RESERVAS!AE$2:AE,"<>EXPIRADA",RESERVAS!AL$2:AL,FALSE))-AP{r}-BD{r},IF(BM{r}="CANCELADA",AX{r}-AP{r}-BD{r},0)))',
      63: '=IF(A{r}="","",BE{r}-AQ{r})',
      64: '=IF(A{r}="","",(BE{r}+BF{r})-AQ{r})'
    }
  },
  {
    nome: 'EXCURSAO_ROTEIRO',
    cabecalhos: [
      'id', 'id_excursao', 'dia_numero', 'data_atividade', 'hora_inicio', 'hora_fim',
      'ordem_no_dia', 'tipo_bloco', 'titulo_atividade', 'local_ou_estabelecimento',
      'descricao_detalhada', 'orientacoes_passageiros', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 3: 'INT', 4: 'DATE', 5: 'TIME', 6: 'TIME', 7: 'INT', 14: 'DATETIME', 15: 'DATETIME', 18: 'BOOLEAN', 19: 'DATETIME' },
    validacoes: {
      3: { inteiroMin: 1 },
      7: { inteiroMin: 1 },
      8: { lista: ['EMBARQUE', 'DESLOCAMENTO', 'PASSEIO', 'VISITACAO', 'HOSPEDAGEM_CHECKIN', 'HOSPEDAGEM_CHECKOUT', 'REFEICAO', 'TEMPO_LIVRE', 'RETORNO', 'OUTRO'], estrita: true },
      13: { lista: ['ATIVO', 'ALTERADO', 'CANCELADO'], estrita: true }
    }
  },
  {
    nome: 'EXCURSAO_SERVICOS',
    cabecalhos: [
      'id', 'id_excursao', 'categoria_servico', 'nome_item', 'esta_incluido',
      'valor_opcional_referencia', 'ordem_exibicao', 'observacoes', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 5: 'BOOLEAN', 6: 'CURRENCY', 7: 'INT', 10: 'DATETIME', 11: 'DATETIME', 14: 'BOOLEAN', 15: 'DATETIME' },
    validacoes: {
      3: { lista: ['Transporte', 'Hospedagem Passageiros', 'Alimentação', 'Ingressos', 'Passeios', 'Guia Turístico', 'Seguro Viagem', 'Água/Lanche', 'Personalizado'], estrita: false },
      5: { booleano: true },
      9: { lista: ['ATIVO', 'INATIVO'], estrita: true }
    }
  },
  {
    nome: 'EMBARQUES',
    cabecalhos: [
      'id', 'id_excursao', 'id_ponto_embarque', 'ordem_parada', 'horario_embarque',
      'tolerancia_minutos', 'instrucoes_especificas', 'qtd_passageiros_embarque',
      'status', 'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 4: 'INT', 5: 'TIME', 6: 'INT', 8: 'INT', 10: 'DATETIME', 11: 'DATETIME', 14: 'BOOLEAN', 15: 'DATETIME' },
    validacoes: { 9: { lista: ['ATIVO', 'ALTERADO', 'CANCELADO'], estrita: true } },
    formulas: {
      8: '=IF(A{r}="","",COUNTIFS(RESERVA_PASSAGEIROS!F$2:F,A{r},RESERVA_PASSAGEIROS!V$2:V,TRUE))'
    }
  },
  {
    nome: 'ASSENTOS',
    cabecalhos: [
      'id', 'id_excursao', 'numero_assento', 'andar', 'fileira', 'posicao',
      'tipo_assento', 'motivo_bloqueio', 'status_configuracao', 'tipo_bloqueio',
      'id_reserva_passageiro_atual', 'status_ocupacao',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 4: 'INT', 5: 'INT', 13: 'DATETIME', 14: 'DATETIME', 17: 'BOOLEAN', 18: 'DATETIME' },
    validacoes: {
      6: { lista: ['JANELA', 'CORREDOR', 'MEIO'], estrita: true },
      7: { lista: ['PADRAO', 'PREFERENCIAL', 'SEMI_LEITO', 'LEITO', 'GUIA'], estrita: true },
      9: { lista: ['LIBERADO', 'BLOQUEADO'], estrita: true },
      10: { lista: ['NENHUM', 'TRIPULACAO_GUIA', 'MANUTENCAO', 'RESERVA_OPERACIONAL'], estrita: true }
    },
    formulas: {
      11: '=IF(A{r}="","",IFERROR(INDEX(FILTER(RESERVA_PASSAGEIROS!A$2:A,RESERVA_PASSAGEIROS!E$2:E=A{r},RESERVA_PASSAGEIROS!V$2:V=TRUE),1),""))',
      12: '=IF(A{r}="","",IF(Q{r}=TRUE,"EXCLUIDO",IF(I{r}="BLOQUEADO","BLOQUEADO",IF(K{r}<>"","OCUPADO","DISPONIVEL"))))'
    }
  },
  {
    nome: 'RESERVAS',
    cabecalhos: [
      'id', 'codigo_reserva', 'id_excursao', 'id_cliente', 'data_reserva',
      'prazo_validade_reserva', 'canal_venda', 'qtd_passageiros_ativos',
      'valor_total_bruto', 'desconto_valor', 'motivo_desconto', 'valor_total_liquido',
      'valor_sinal_previsto', 'regra_cancelamento_aplicada', 'valor_multa_retida',
      'valor_economico_final', 'valor_recebido_bruto', 'valor_estornado',
      'valor_liquido_recebido', 'total_taxas_operadora', 'valor_efetivamente_liquidado',
      'valor_a_liquidar_operadora', 'valor_alocado_parcelas', 'credito_nao_alocado',
      'saldo_devedor', 'percentual_quitacao', 'possui_parcela_atrasada',
      'observacoes_internas', 'motivo_cancelamento', 'data_cancelamento', 'status',
      'arquivado', 'arquivado_em', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      5: 'DATETIME', 6: 'DATETIME', 8: 'INT', 9: 'CURRENCY', 10: 'CURRENCY',
      12: 'CURRENCY', 13: 'CURRENCY', 15: 'CURRENCY', 16: 'CURRENCY', 17: 'CURRENCY',
      18: 'CURRENCY', 19: 'CURRENCY', 20: 'CURRENCY', 21: 'CURRENCY', 22: 'CURRENCY',
      23: 'CURRENCY', 24: 'CURRENCY', 25: 'CURRENCY', 26: 'PERCENT', 27: 'BOOLEAN',
      30: 'DATETIME', 32: 'BOOLEAN', 33: 'DATETIME', 34: 'DATETIME', 35: 'DATETIME',
      38: 'BOOLEAN', 39: 'DATETIME'
    },
    validacoes: {
      7: { lista: ['WHATSAPP', 'INSTAGRAM', 'SITE', 'BALCAO', 'INDICACAO'], estrita: true },
      14: { lista: ['NENHUMA', 'REEMBOLSO_INTEGRAL', 'RETENCAO_PARCIAL_MULTA', 'RETENCAO_INTEGRAL_NO_SHOW', 'CREDITO_FUTURO'], estrita: true },
      31: { lista: ['PRE_RESERVA', 'AGUARDANDO_SINAL', 'CONFIRMADA_PARCIAL', 'QUITADA', 'EXPIRADA', 'CANCELADA', 'NO_SHOW'], estrita: true }
    },
    formulas: {
      8: '=IF(A{r}="","",COUNTIFS(RESERVA_PASSAGEIROS!B$2:B,A{r},RESERVA_PASSAGEIROS!V$2:V,TRUE))',
      9: '=IF(A{r}="","",IF(OR(AE{r}="CANCELADA",AE{r}="EXPIRADA",AE{r}="NO_SHOW"),SUMIFS(RESERVA_PASSAGEIROS!I$2:I,RESERVA_PASSAGEIROS!B$2:B,A{r},RESERVA_PASSAGEIROS!R$2:R,FALSE),SUMIFS(RESERVA_PASSAGEIROS!I$2:I,RESERVA_PASSAGEIROS!B$2:B,A{r},RESERVA_PASSAGEIROS!M$2:M,"<>CANCELADO",RESERVA_PASSAGEIROS!R$2:R,FALSE)))',
      12: '=IF(A{r}="","",MAX(0,I{r}-J{r}))',
      16: '=IF(A{r}="","",IF(AL{r}=TRUE,0,IF(OR(AE{r}="CANCELADA",AE{r}="EXPIRADA"),MIN(L{r},O{r}),IF(AE{r}="NO_SHOW",IF(O{r}>0,MIN(L{r},O{r}),L{r}),L{r}))))',
      17: '=IF(A{r}="","",SUMIFS(PAGAMENTOS!G$2:G,PAGAMENTOS!B$2:B,A{r},PAGAMENTOS!W$2:W,"<>PENDENTE_CONFERENCIA",PAGAMENTOS!W$2:W,"<>CANCELADO",PAGAMENTOS!AB$2:AB,FALSE))',
      18: '=IF(A{r}="","",SUMIFS(PAGAMENTOS!L$2:L,PAGAMENTOS!B$2:B,A{r},PAGAMENTOS!AB$2:AB,FALSE))',
      19: '=IF(A{r}="","",SUMIFS(PAGAMENTOS!M$2:M,PAGAMENTOS!B$2:B,A{r},PAGAMENTOS!AB$2:AB,FALSE))',
      20: '=IF(A{r}="","",SUMIFS(PAGAMENTOS!J$2:J,PAGAMENTOS!B$2:B,A{r},PAGAMENTOS!W$2:W,"<>PENDENTE_CONFERENCIA",PAGAMENTOS!W$2:W,"<>CANCELADO",PAGAMENTOS!AB$2:AB,FALSE))',
      21: '=IF(A{r}="","",SUMIFS(PAGAMENTOS!T$2:T,PAGAMENTOS!B$2:B,A{r},PAGAMENTOS!AB$2:AB,FALSE))',
      22: '=IF(A{r}="","",SUMIFS(PAGAMENTOS!U$2:U,PAGAMENTOS!B$2:B,A{r},PAGAMENTOS!AB$2:AB,FALSE))',
      23: '=IF(A{r}="","",SUMIFS(ALOCACOES_PAGAMENTO!H$2:H,ALOCACOES_PAGAMENTO!D$2:D,A{r},ALOCACOES_PAGAMENTO!M$2:M,"CONFIRMADA",ALOCACOES_PAGAMENTO!R$2:R,FALSE))',
      24: '=IF(A{r}="","",MAX(0,S{r}-W{r}))',
      25: '=IF(A{r}="","",IF(AL{r}=TRUE,0,MAX(0,P{r}-S{r})))',
      26: '=IF(A{r}="","",IF(P{r}=0,1,MIN(1,S{r}/P{r})))',
      27: '=IF(A{r}="","",COUNTIFS(PARCELAS!B$2:B,A{r},PARCELAS!J$2:J,"ATRASADA",PARCELAS!Q$2:Q,FALSE)>0)'
    }
  },
  {
    nome: 'RESERVA_PASSAGEIROS',
    cabecalhos: [
      'id', 'id_reserva', 'id_excursao', 'id_passageiro', 'id_assento', 'id_embarque',
      'categoria_tarifa', 'ocupa_assento', 'valor_individual', 'checkin_realizado',
      'checkin_em', 'checkin_por', 'status', 'criado_em', 'atualizado_em',
      'criado_por', 'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por',
      'status_reserva_atual', 'ocupacao_valida'
    ],
    formatos: {
      8: 'BOOLEAN', 9: 'CURRENCY', 10: 'BOOLEAN', 11: 'DATETIME',
      14: 'DATETIME', 15: 'DATETIME', 18: 'BOOLEAN', 19: 'DATETIME', 22: 'BOOLEAN'
    },
    validacoes: {
      7: { lista: ['ADULTO', 'CRIANCA_PAGANTE', 'CRIANCA_COLO', 'CORTESIA'], estrita: true },
      13: { lista: ['ATIVO', 'EMBARCADO', 'NO_SHOW', 'CANCELADO'], estrita: true }
    },
    formulas: {
      21: '=IF(A{r}="","",IFERROR(IF(XLOOKUP(B{r},RESERVAS!A$2:A,RESERVAS!AL$2:AL)=TRUE,"EXCLUIDA",XLOOKUP(B{r},RESERVAS!A$2:A,RESERVAS!AE$2:AE)),"INEXISTENTE"))',
      22: '=IF(A{r}="","",AND(R{r}=FALSE,M{r}<>"CANCELADO",U{r}<>"CANCELADA",U{r}<>"EXPIRADA",U{r}<>"EXCLUIDA",U{r}<>"INEXISTENTE"))'
    }
  },
  {
    nome: 'LISTA_ESPERA',
    cabecalhos: [
      'id', 'id_excursao', 'id_cliente', 'qtd_vagas_desejadas', 'ordem_fila',
      'data_entrada_fila', 'data_notificacao_vaga', 'expira_oferta_em',
      'id_reserva_convertida', 'observacoes', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 4: 'INT', 5: 'INT', 6: 'DATETIME', 7: 'DATETIME', 8: 'DATETIME', 12: 'DATETIME', 13: 'DATETIME', 16: 'BOOLEAN', 17: 'DATETIME' },
    validacoes: { 11: { lista: ['AGUARDANDO', 'NOTIFICADO', 'CONVERTIDA', 'EXPIRADA', 'DESISTENTE', 'CANCELADA'], estrita: true } }
  },
  {
    nome: 'PARCELAS',
    cabecalhos: [
      'id', 'id_reserva', 'numero_parcela', 'tipo_parcela', 'data_vencimento',
      'valor_previsto', 'valor_pago_alocado', 'saldo_parcela', 'dias_atraso',
      'situacao_cobranca', 'observacoes', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      3: 'INT', 5: 'DATE', 6: 'CURRENCY', 7: 'CURRENCY', 8: 'CURRENCY', 9: 'INT',
      13: 'DATETIME', 14: 'DATETIME', 17: 'BOOLEAN', 18: 'DATETIME'
    },
    validacoes: {
      4: { lista: ['SINAL', 'PARCELA', 'QUITACAO', 'TAXA_EXTRA'], estrita: true },
      12: { lista: ['ABERTA', 'PARCIAL', 'QUITADA', 'CANCELADA', 'RENEGOCIADA'], estrita: true }
    },
    formulas: {
      7: '=IF(A{r}="","",SUMIFS(ALOCACOES_PAGAMENTO!H$2:H,ALOCACOES_PAGAMENTO!C$2:C,A{r},ALOCACOES_PAGAMENTO!M$2:M,"CONFIRMADA",ALOCACOES_PAGAMENTO!R$2:R,FALSE))',
      8: '=IF(A{r}="","",IF(OR(L{r}="CANCELADA",L{r}="RENEGOCIADA",Q{r}=TRUE),0,MAX(0,F{r}-G{r})))',
      9: '=IF(A{r}="","",IF(AND(H{r}>0,L{r}<>"CANCELADA",L{r}<>"RENEGOCIADA",Q{r}=FALSE,TODAY()>E{r}),TODAY()-E{r},0))',
      10: '=IF(A{r}="","",IFS(Q{r}=TRUE,"EXCLUIDA",OR(L{r}="CANCELADA",L{r}="RENEGOCIADA"),"CANCELADA",H{r}=0,"QUITADA",I{r}>0,"ATRASADA",G{r}>0,"PARCIAL_EM_DIA",TRUE,"A_VENCER"))'
    }
  },
  {
    nome: 'PAGAMENTOS',
    cabecalhos: [
      'id', 'id_reserva', 'id_cliente', 'chave_idempotencia', 'referencia_externa_transacao',
      'data_pagamento', 'valor_recebido_bruto', 'forma_pagamento', 'qtd_parcelas_maquininha',
      'taxa_operadora_valor', 'valor_liquido_operadora_inicial', 'valor_estornado',
      'valor_liquido_cliente', 'valor_disponivel_alocacao', 'valor_alocado_parcelas',
      'credito_nao_alocado', 'situacao_liquidacao', 'data_prevista_liquidacao',
      'data_liquidacao_efetiva', 'valor_efetivamente_liquidado', 'valor_a_liquidar_operadora',
      'comprovante_drive_file_id', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      6: 'DATETIME', 7: 'CURRENCY', 9: 'INT', 10: 'CURRENCY', 11: 'CURRENCY',
      12: 'CURRENCY', 13: 'CURRENCY', 14: 'CURRENCY', 15: 'CURRENCY', 16: 'CURRENCY',
      18: 'DATE', 19: 'DATE', 20: 'CURRENCY', 21: 'CURRENCY',
      24: 'DATETIME', 25: 'DATETIME', 28: 'BOOLEAN', 29: 'DATETIME'
    },
    validacoes: {
      8: { lista: ['PIX', 'DINHEIRO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'BOLETO', 'TRANSFERENCIA', 'CREDITO_INTERNO'], estrita: true },
      17: { lista: ['LIQUIDADO', 'A_LIQUIDAR', 'CANCELADO'], estrita: true },
      23: { lista: ['PENDENTE_CONFERENCIA', 'CONFIRMADO', 'PARCIALMENTE_ESTORNADO', 'ESTORNADO_INTEGRAL', 'CANCELADO'], estrita: true }
    },
    formulas: {
      11: '=IF(A{r}="","",MAX(0,G{r}-J{r}))',
      12: '=IF(A{r}="","",SUMIFS(ESTORNOS_PAGAMENTOS!F$2:F,ESTORNOS_PAGAMENTOS!B$2:B,A{r},ESTORNOS_PAGAMENTOS!J$2:J,"CONFIRMADO",ESTORNOS_PAGAMENTOS!O$2:O,FALSE))',
      13: '=IF(A{r}="","",IF(OR(W{r}="PENDENTE_CONFERENCIA",W{r}="CANCELADO",AB{r}=TRUE),0,MAX(0,G{r}-L{r})))',
      14: '=IF(A{r}="","",M{r})',
      15: '=IF(A{r}="","",SUMIFS(ALOCACOES_PAGAMENTO!H$2:H,ALOCACOES_PAGAMENTO!B$2:B,A{r},ALOCACOES_PAGAMENTO!M$2:M,"CONFIRMADA",ALOCACOES_PAGAMENTO!R$2:R,FALSE))',
      16: '=IF(A{r}="","",MAX(0,N{r}-O{r}))',
      20: '=IF(A{r}="","",IF(OR(W{r}="PENDENTE_CONFERENCIA",W{r}="CANCELADO",AB{r}=TRUE,Q{r}<>"LIQUIDADO"),0,MAX(0,G{r}-J{r}-L{r})))',
      21: '=IF(A{r}="","",IF(OR(W{r}="PENDENTE_CONFERENCIA",W{r}="CANCELADO",AB{r}=TRUE,Q{r}<>"A_LIQUIDAR"),0,MAX(0,G{r}-J{r}-L{r})))'
    }
  },
  {
    nome: 'ESTORNOS_PAGAMENTOS',
    cabecalhos: [
      'id', 'id_pagamento', 'id_reserva', 'chave_idempotencia', 'data_estorno',
      'valor_estorno', 'motivo_estorno', 'forma_devolucao', 'comprovante_drive_file_id',
      'status', 'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 5: 'DATETIME', 6: 'CURRENCY', 11: 'DATETIME', 12: 'DATETIME', 15: 'BOOLEAN', 16: 'DATETIME' },
    validacoes: {
      8: { lista: ['PIX', 'TRANSFERENCIA', 'ESTORNO_CARTAO', 'DINHEIRO', 'CREDITO_INTERNO'], estrita: true },
      10: { lista: ['PENDENTE', 'CONFIRMADO', 'CANCELADO'], estrita: true }
    }
  },
  {
    nome: 'ALOCACOES_PAGAMENTO',
    cabecalhos: [
      'id', 'id_pagamento', 'id_parcela', 'id_reserva', 'tipo_movimento',
      'id_alocacao_origem', 'id_estorno_pagamento', 'valor_efeito_liquido',
      'data_movimento', 'observacoes', 'motivo_reversao', 'saldo_ativo_alocacao',
      'status', 'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 8: 'CURRENCY', 9: 'DATETIME', 12: 'CURRENCY', 14: 'DATETIME', 15: 'DATETIME', 18: 'BOOLEAN', 19: 'DATETIME' },
    validacoes: {
      5: { lista: ['ALOCACAO', 'REVERSAO_PARCIAL', 'REVERSAO_TOTAL'], estrita: true },
      13: { lista: ['CONFIRMADA', 'CANCELADA'], estrita: true }
    },
    formulas: {
      12: '=IF(A{r}="","",IF(E{r}<>"ALOCACAO",0,MAX(0,H{r}+SUMIFS(ALOCACOES_PAGAMENTO!H$2:H,ALOCACOES_PAGAMENTO!F$2:F,A{r},ALOCACOES_PAGAMENTO!M$2:M,"CONFIRMADA",ALOCACOES_PAGAMENTO!R$2:R,FALSE))))'
    }
  },
  {
    nome: 'CUSTOS',
    cabecalhos: [
      'id', 'id_excursao', 'id_fornecedor', 'categoria', 'subtipo_aplicacao',
      'descricao', 'tipo_custo', 'unidade_medida', 'valor_unitario_previsto',
      'fator_quantidade', 'data_contratacao_prevista', 'data_vencimento_prevista',
      'custo_fixo_item', 'custo_variavel_unitario_item', 'qtd_passageiros_ativos_excursao',
      'valor_previsto_total_atual', 'valor_incorrido_contratado', 'valor_pago',
      'saldo_pendente_pagamento', 'saldo_orcamento_nao_incorrido', 'status',
      'observacoes', 'arquivado', 'arquivado_em', 'criado_em', 'atualizado_em',
      'criado_por', 'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      9: 'CURRENCY', 10: 'DECIMAL', 11: 'DATE', 12: 'DATE',
      13: 'CURRENCY', 14: 'CURRENCY', 15: 'INT', 16: 'CURRENCY', 17: 'CURRENCY',
      18: 'CURRENCY', 19: 'CURRENCY', 20: 'CURRENCY',
      23: 'BOOLEAN', 24: 'DATETIME', 25: 'DATETIME', 26: 'DATETIME', 29: 'BOOLEAN', 30: 'DATETIME'
    },
    validacoes: {
      4: {
        lista: [
          'TRANSPORTE_FRETAMENTO', 'TRANSPORTE_COMBUSTIVEL', 'TRANSPORTE_PEDAGIO',
          'TRANSPORTE_ESTACIONAMENTO', 'TRANSPORTE_MOTORISTA_DIARIA',
          'TRANSPORTE_MOTORISTA_ALIMENTACAO', 'TRANSPORTE_MOTORISTA_HOSPEDAGEM',
          'HOSPEDAGEM_PASSAGEIROS', 'ALIMENTACAO_PASSAGEIROS', 'GUIA_TURISTICO',
          'INGRESSOS_PASSEIOS', 'SEGURO_VIAGEM', 'AGUA_LANCHES',
          'TAXAS_OPERACIONAIS', 'PERSONALIZADO'
        ],
        estrita: false
      },
      5: { lista: ['GERAL_EXCURSAO', 'MOTORISTA_EQUIPE', 'PASSAGEIRO_INDIVIDUAL', 'ADICIONAL_EXTRA'], estrita: true },
      7: { lista: ['FIXO', 'VARIAVEL_PASSAGEIRO'], estrita: true },
      21: { lista: ['ATIVO', 'ENCERRADO', 'INATIVO', 'SUBSTITUIDO'], estrita: true }
    },
    formulas: {
      13: '=IF(A{r}="","",IF(G{r}="FIXO",I{r}*J{r},0))',
      14: '=IF(A{r}="","",IF(G{r}="VARIAVEL_PASSAGEIRO",I{r}*J{r},0))',
      15: '=IF(A{r}="","",COUNTIFS(RESERVA_PASSAGEIROS!C$2:C,B{r},RESERVA_PASSAGEIROS!V$2:V,TRUE))',
      16: '=IF(A{r}="","",IF(OR(U{r}="INATIVO",U{r}="SUBSTITUIDO",AC{r}=TRUE),0,M{r}+(N{r}*O{r})))',
      17: '=IF(A{r}="","",SUMIFS(DESPESAS!L$2:L,DESPESAS!D$2:D,A{r},DESPESAS!R$2:R,"<>CANCELADA",DESPESAS!Y$2:Y,FALSE))',
      18: '=IF(A{r}="","",SUMIFS(DESPESAS!M$2:M,DESPESAS!D$2:D,A{r},DESPESAS!R$2:R,"<>CANCELADA",DESPESAS!Y$2:Y,FALSE))',
      19: '=IF(A{r}="","",MAX(0,Q{r}-R{r}))',
      20: '=IF(A{r}="","",IF(OR(U{r}<>"ATIVO",AC{r}=TRUE),0,MAX(0,P{r}-Q{r})))'
    }
  },
  {
    nome: 'DESPESAS',
    cabecalhos: [
      'id', 'id_excursao', 'id_fornecedor', 'id_custo_planejado', 'categoria',
      'descricao', 'fornecedor_avulso_nome', 'numero_documento_fiscal',
      'data_contratacao', 'data_competencia', 'data_vencimento',
      'valor_obrigacao', 'valor_pago_acumulado', 'saldo_a_pagar', 'dias_atraso',
      'situacao_pagamento', 'observacoes', 'status', 'arquivado', 'arquivado_em',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
      'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      9: 'DATE', 10: 'DATE', 11: 'DATE', 12: 'CURRENCY', 13: 'CURRENCY', 14: 'CURRENCY',
      15: 'INT', 19: 'BOOLEAN', 20: 'DATETIME', 21: 'DATETIME', 22: 'DATETIME', 25: 'BOOLEAN', 26: 'DATETIME'
    },
    validacoes: {
      5: {
        lista: [
          'TRANSPORTE_FRETAMENTO', 'TRANSPORTE_COMBUSTIVEL', 'TRANSPORTE_PEDAGIO',
          'TRANSPORTE_ESTACIONAMENTO', 'TRANSPORTE_MOTORISTA_DIARIA',
          'TRANSPORTE_MOTORISTA_ALIMENTACAO', 'TRANSPORTE_MOTORISTA_HOSPEDAGEM',
          'HOSPEDAGEM_PASSAGEIROS', 'ALIMENTACAO_PASSAGEIROS', 'GUIA_TURISTICO',
          'INGRESSOS_PASSEIOS', 'SEGURO_VIAGEM', 'ADMINISTRATIVO', 'IMPOSTO', 'PERSONALIZADO'
        ],
        estrita: false
      },
      18: { lista: ['ABERTA', 'APROVADA', 'QUITADA', 'CANCELADA'], estrita: true }
    },
    formulas: {
      13: '=IF(A{r}="","",SUMIFS(PAGAMENTOS_DESPESAS!E$2:E,PAGAMENTOS_DESPESAS!B$2:B,A{r},PAGAMENTOS_DESPESAS!N$2:N,"CONFIRMADO",PAGAMENTOS_DESPESAS!S$2:S,FALSE))',
      14: '=IF(A{r}="","",IF(OR(R{r}="CANCELADA",Y{r}=TRUE),0,MAX(0,L{r}-M{r})))',
      15: '=IF(A{r}="","",IF(AND(N{r}>0,R{r}<>"CANCELADA",Y{r}=FALSE,TODAY()>K{r}),TODAY()-K{r},0))',
      16: '=IF(A{r}="","",IFS(Y{r}=TRUE,"EXCLUIDA",R{r}="CANCELADA","CANCELADA",N{r}=0,"QUITADA",O{r}>0,"ATRASADA",M{r}>0,"PARCIAL",TRUE,"PENDENTE"))'
    }
  },
  {
    nome: 'PAGAMENTOS_DESPESAS',
    cabecalhos: [
      'id', 'id_despesa', 'chave_idempotencia', 'data_pagamento', 'valor_pago',
      'forma_pagamento', 'conta_origem', 'comprovante_drive_file_id',
      'comprovante_nome_arquivo', 'observacoes', 'data_estorno', 'motivo_estorno',
      'estornado_por', 'status', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: { 4: 'DATE', 5: 'CURRENCY', 11: 'DATETIME', 15: 'DATETIME', 16: 'DATETIME', 19: 'BOOLEAN', 20: 'DATETIME' },
    validacoes: {
      6: { lista: ['PIX', 'TRANSFERENCIA', 'BOLETO', 'CARTAO', 'DINHEIRO', 'DEBITO_AUTOMATICO'], estrita: true },
      14: { lista: ['CONFIRMADO', 'ESTORNADO', 'CANCELADO'], estrita: true }
    }
  },
  {
    nome: 'SIMULACOES_OCUPACAO',
    cabecalhos: [
      'id', 'id_excursao', 'nome_cenario', 'ocupacao_simulada_qtd', 'preco_simulado_passageiro',
      'custo_fixo_referencia', 'custo_variavel_unitario_referencia',
      'custo_variavel_total_simulado', 'custo_total_simulado', 'custo_por_passageiro_simulado',
      'receita_bruta_simulada', 'margem_contribuicao_unitaria_simulada',
      'lucro_liquido_simulado', 'margem_lucro_percentual', 'ponto_equilibrio_cenario',
      'cenario_selecionado', 'status', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      4: 'INT', 5: 'CURRENCY', 6: 'CURRENCY', 7: 'CURRENCY', 8: 'CURRENCY',
      9: 'CURRENCY', 10: 'CURRENCY', 11: 'CURRENCY', 12: 'CURRENCY', 13: 'CURRENCY',
      14: 'PERCENT', 15: 'INT', 16: 'BOOLEAN', 18: 'DATETIME', 19: 'DATETIME', 22: 'BOOLEAN', 23: 'DATETIME'
    },
    validacoes: { 17: { lista: ['RASCUNHO', 'ATIVO', 'ARQUIVADO'], estrita: true } },
    formulas: {
      8: '=IF(A{r}="","",D{r}*G{r})',
      9: '=IF(A{r}="","",F{r}+H{r})',
      10: '=IF(A{r}="","",IF(D{r}=0,0,I{r}/D{r}))',
      11: '=IF(A{r}="","",D{r}*E{r})',
      12: '=IF(A{r}="","",E{r}-G{r})',
      13: '=IF(A{r}="","",K{r}-I{r})',
      14: '=IF(A{r}="","",IF(K{r}=0,0,M{r}/K{r}))',
      15: '=IF(A{r}="","",IF(L{r}<=0,"INVIAVEL",ROUNDUP(F{r}/L{r},0)))'
    }
  },
  {
    nome: 'AUDITORIA',
    cabecalhos: [
      'id', 'seq_evento', 'data_hora', 'id_usuario', 'perfil_usuario', 'aba_entidade',
      'id_registro', 'acao', 'campos_alterados', 'valor_anterior_sanitizado',
      'valor_novo_sanitizado', 'motivo_ou_contexto', 'origem_sessao_id',
      'hash_anterior', 'hmac_evento'
    ],
    formatos: { 2: 'INT', 3: 'DATETIME' },
    validacoes: {
      8: {
        lista: [
          'BOOTSTRAP', 'CREATE', 'UPDATE', 'SOFT_DELETE', 'ARCHIVE', 'CANCEL',
          'EXPIRE', 'LOGIN', 'LOGIN_NEGADO', 'LOGOUT', 'ACESSO_DADO_SENSIVEL',
          'ANONIMIZACAO_LGPD', 'ALOCACAO', 'ESTORNO', 'RECONCILIACAO',
          'BACKUP', 'RESTORE'
        ],
        estrita: true
      }
    }
  },
  {
    nome: 'PRODUTOS_PACOTES',
    cabecalhos: [
      'id', 'codigo_produto', 'titulo', 'categoria', 'destino', 'uf_destino',
      'pais_destino', 'duracao_dias', 'duracao_noites', 'regime_hospedagem',
      'descricao_resumida', 'inclusos_texto', 'nao_inclusos_texto',
      'texto_divulgacao_whatsapp', 'preco_referencia_venda',
      'custo_referencia_fornecedor', 'margem_referencia_percentual',
      'id_fornecedor_principal', 'status', 'criado_em', 'atualizado_em',
      'criado_por', 'atualizado_por', 'excluido_logico', 'excluido_em', 'excluido_por'
    ],
    formatos: {
      8: 'INT', 9: 'INT', 15: 'CURRENCY', 16: 'CURRENCY', 17: 'PERCENT',
      20: 'DATETIME', 21: 'DATETIME', 24: 'BOOLEAN', 25: 'DATETIME'
    },
    validacoes: {
      4: { lista: ['PACOTE_NACIONAL', 'PACOTE_INTERNACIONAL', 'RESORT', 'CRUZEIRO', 'AEREO_HOTEL', 'PASSEIO_RECEPTIVO', 'EXCURSAO_PROPRIA', 'SEGURO_SERVICO', 'OUTRO'], estrita: false },
      19: { lista: ['ATIVO', 'INATIVO', 'ARQUIVADO'], estrita: true },
      24: { booleano: true }
    }
  },
  {
    nome: 'PRODUTO_FORNECEDORES',
    cabecalhos: [
      'id', 'id_produto', 'id_fornecedor', 'titulo_tarifa', 'custo_neto',
      'preco_sugerido', 'comissao_percentual', 'prazo_confirmacao',
      'condicoes_pagamento', 'observacoes', 'eh_principal', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por', 'excluido_logico'
    ],
    formatos: {
      5: 'CURRENCY', 6: 'CURRENCY', 7: 'PERCENT', 11: 'BOOLEAN',
      13: 'DATETIME', 14: 'DATETIME', 17: 'BOOLEAN'
    },
    validacoes: {
      11: { booleano: true },
      12: { lista: ['ATIVO', 'INATIVO'], estrita: true },
      17: { booleano: true }
    }
  },
  {
    nome: 'CRM_LEADS',
    cabecalhos: [
      'id', 'codigo_oportunidade', 'id_cliente', 'nome_contato',
      'telefone_whatsapp', 'email', 'titulo_oportunidade', 'tipo_interesse',
      'id_produto', 'id_excursao', 'destino_interesse', 'data_prevista_viagem',
      'qtd_adultos', 'qtd_criancas', 'valor_estimado', 'origem_lead',
      'etapa_funil', 'prioridade', 'responsavel_id', 'proximo_followup_em',
      'observacoes', 'motivo_perda', 'status', 'criado_em', 'atualizado_em',
      'criado_por', 'atualizado_por', 'excluido_logico'
    ],
    formatos: {
      12: 'DATE', 13: 'INT', 14: 'INT', 15: 'CURRENCY', 20: 'DATE',
      24: 'DATETIME', 25: 'DATETIME', 28: 'BOOLEAN'
    },
    validacoes: {
      17: { lista: ['NOVO_CONTATO', 'ATENDIMENTO', 'COTACAO_ENVIADA', 'NEGOCIACAO', 'FECHADO_GANHO', 'FECHADO_PERDIDO'], estrita: true },
      18: { lista: ['BAIXA', 'MEDIA', 'ALTA', 'URGENTE'], estrita: true },
      23: { lista: ['ATIVO', 'ARQUIVADO'], estrita: true },
      28: { booleano: true }
    }
  },
  {
    nome: 'CRM_INTERACOES',
    cabecalhos: [
      'id', 'id_lead', 'id_cliente', 'tipo_interacao', 'resumo', 'data_hora',
      'autor_id', 'criado_em', 'excluido_logico'
    ],
    formatos: { 6: 'DATETIME', 8: 'DATETIME', 9: 'BOOLEAN' },
    validacoes: {
      4: { lista: ['WHATSAPP', 'LIGACAO', 'EMAIL', 'REUNIAO', 'COTACAO', 'OBSERVACAO'], estrita: false },
      9: { booleano: true }
    }
  },
  {
    nome: 'CRM_TAREFAS',
    cabecalhos: [
      'id', 'id_lead', 'id_cliente', 'titulo', 'descricao', 'data_vencimento',
      'prioridade', 'responsavel_id', 'concluida', 'concluida_em',
      'criado_em', 'atualizado_em', 'criado_por', 'excluido_logico'
    ],
    formatos: {
      6: 'DATE', 9: 'BOOLEAN', 10: 'DATETIME', 11: 'DATETIME', 12: 'DATETIME', 14: 'BOOLEAN'
    },
    validacoes: {
      7: { lista: ['BAIXA', 'MEDIA', 'ALTA', 'URGENTE'], estrita: true },
      9: { booleano: true },
      14: { booleano: true }
    }
  },
  {
    nome: 'COTACOES',
    cabecalhos: [
      'id', 'codigo_cotacao', 'id_cliente', 'id_lead', 'titulo', 'destino',
      'data_ida', 'data_volta', 'qtd_passageiros', 'observacoes_comerciais',
      'validade_ate', 'id_opcao_escolhida', 'id_venda_convertida', 'status',
      'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por', 'excluido_logico',
      'chave_idempotencia_conversao'
    ],
    formatos: {
      7: 'DATE', 8: 'DATE', 9: 'INT', 11: 'DATE',
      15: 'DATETIME', 16: 'DATETIME', 19: 'BOOLEAN'
    },
    validacoes: {
      14: { lista: ['RASCUNHO', 'ENVIADA', 'APROVADA', 'EM_CONVERSAO', 'CONVERTIDA', 'EXPIRADA', 'RECUSADA'], estrita: true },
      19: { booleano: true }
    }
  },
  {
    nome: 'COTACAO_OPCOES',
    cabecalhos: [
      'id', 'id_cotacao', 'ordem', 'titulo_opcao', 'id_produto', 'id_fornecedor',
      'hospedagem_nome', 'regime_hospedagem', 'transporte_descricao',
      'custo_fornecedor', 'taxa_adicional', 'valor_venda_total',
      'comissao_agencia', 'margem_percentual', 'observacoes', 'selecionada',
      'criado_em', 'atualizado_em', 'excluido_logico'
    ],
    formatos: {
      3: 'INT', 10: 'CURRENCY', 11: 'CURRENCY', 12: 'CURRENCY',
      13: 'CURRENCY', 14: 'PERCENT', 16: 'BOOLEAN', 17: 'DATETIME',
      18: 'DATETIME', 19: 'BOOLEAN'
    },
    validacoes: {
      16: { booleano: true },
      19: { booleano: true }
    }
  },
  {
    nome: 'VENDAS_INTERMEDIADAS',
    cabecalhos: [
      'id', 'codigo_venda', 'id_cliente_comprador', 'id_fornecedor_operadora',
      'id_produto', 'id_cotacao_origem', 'id_lead_origem', 'titulo_pacote',
      'destino', 'data_ida', 'data_volta', 'localizador_fornecedor',
      'qtd_passageiros', 'valor_venda_bruto', 'desconto_valor',
      'valor_venda_liquido', 'custo_fornecedor', 'comissao_agencia_valor',
      'margem_percentual', 'forma_recebimento_padrao', 'valor_recebido',
      'saldo_receber_cliente', 'valor_pago_fornecedor',
      'saldo_pagar_fornecedor', 'observacoes', 'status', 'criado_em',
      'atualizado_em', 'criado_por', 'atualizado_por', 'excluido_logico',
      'chave_idempotencia'
    ],
    formatos: {
      10: 'DATE', 11: 'DATE', 13: 'INT', 14: 'CURRENCY', 15: 'CURRENCY',
      16: 'CURRENCY', 17: 'CURRENCY', 18: 'CURRENCY', 19: 'PERCENT',
      21: 'CURRENCY', 22: 'CURRENCY', 23: 'CURRENCY', 24: 'CURRENCY',
      27: 'DATETIME', 28: 'DATETIME', 31: 'BOOLEAN'
    },
    validacoes: {
      26: { lista: ['ABERTA', 'CONFIRMADA', 'EM_PAGAMENTO', 'QUITADA', 'EMBARCADA', 'CONCLUIDA', 'CANCELADA'], estrita: true },
      31: { booleano: true }
    }
  },
  {
    nome: 'VENDA_PASSAGEIROS',
    cabecalhos: [
      'id', 'id_venda', 'id_cliente_pessoa', 'nome_completo',
      'documento_mascarado', 'papel', 'observacoes', 'criado_em', 'excluido_logico'
    ],
    formatos: { 8: 'DATETIME', 9: 'BOOLEAN' },
    validacoes: {
      6: { lista: ['PASSAGEIRO', 'COMPRADOR_E_PASSAGEIRO', 'CRIANCA_COLO'], estrita: false },
      9: { booleano: true }
    }
  },
  {
    nome: 'LANCAMENTOS_FINANCEIROS',
    cabecalhos: [
      'id', 'tipo_movimento', 'origem_tipo', 'id_origem', 'id_cliente',
      'id_fornecedor', 'categoria', 'descricao', 'forma_pagamento',
      'data_vencimento', 'data_competencia', 'data_liquidacao',
      'valor_previsto', 'valor_realizado', 'status', 'comprovante_referencia',
      'observacoes', 'criado_em', 'atualizado_em', 'criado_por',
      'atualizado_por', 'excluido_logico'
    ],
    formatos: {
      10: 'DATE', 11: 'DATE', 12: 'DATE', 13: 'CURRENCY', 14: 'CURRENCY',
      18: 'DATETIME', 19: 'DATETIME', 22: 'BOOLEAN'
    },
    validacoes: {
      2: { lista: ['RECEITA', 'DESPESA'], estrita: true },
      3: { lista: ['VENDA_INTERMEDIADA', 'COMISSAO', 'REPASSE_FORNECEDOR', 'AVULSO_AGENCIA'], estrita: true },
      15: { lista: ['PENDENTE', 'PARCIAL', 'LIQUIDADO', 'VENCIDO', 'CANCELADO'], estrita: true },
      22: { booleano: true }
    }
  }
];

function obterSchemaAba_(nomeAba) {
  for (var i = 0; i < SCHEMA_ABAS.length; i++) {
    if (SCHEMA_ABAS[i].nome === nomeAba) return SCHEMA_ABAS[i];
  }
  throw new Error('Schema não encontrado para aba: ' + nomeAba);
}
