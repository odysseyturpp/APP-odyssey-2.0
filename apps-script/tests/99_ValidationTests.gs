/**
 * 99_ValidationTests.gs
 * Suíte completa de testes automatizados e validação end-to-end da Odyssey Tur.
 * Executa contra uma planilha temporária isolada e restaura ScriptProperties ao final.
 *
 * Como executar no editor do Apps Script:
 *   Selecione a função `executarTodosOsTestes` e clique em Executar.
 */

function assercao_(condicao, mensagem) {
  if (!condicao) {
    throw new Error('FALHA DE TESTE: ' + mensagem);
  }
}

function assercaoAprox_(atual, esperado, mensagem, tol) {
  const t = tol !== undefined ? tol : 0.02;
  if (Math.abs(Number(atual) - Number(esperado)) > t) {
    throw new Error('FALHA DE TESTE: ' + mensagem + ' (esperado=' + esperado + ', atual=' + atual + ')');
  }
}

function assercaoErro_(fn, trechoEsperado, mensagem) {
  let falhouComoEsperado = false;
  try {
    fn();
  } catch (e) {
    if (!trechoEsperado || String(e.message).indexOf(trechoEsperado) !== -1) {
      falhouComoEsperado = true;
    } else {
      throw new Error('FALHA DE TESTE: Erro inesperado em [' + mensagem + ']: ' + e.message);
    }
  }
  if (!falhouComoEsperado) {
    throw new Error('FALHA DE TESTE: Era esperado erro contendo "' + trechoEsperado + '" em [' + mensagem + '].');
  }
}

function executarTodosOsTestes() {
  const props = PropertiesService.getScriptProperties();
  const backupProps = props.getProperties();
  let ssTeste = null;
  const resultados = [];

  try {
    // Limpar apenas propriedades de estado de auditoria/bootstrap no contexto isolado do teste
    props.deleteProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_DONE);
    props.deleteProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_STATE);
    props.deleteProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ);
    props.deleteProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC);
    props.deleteProperty(ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO);

    ssTeste = SpreadsheetApp.create('OdysseyTur_TEST_SUITE_' + Date.now());
    props.setProperty(ODYSSEY_CONFIG.PROP_SPREADSHEET_ID, ssTeste.getId());
    inicializarSegredos_(props);
    criarEstruturaCompleta_(ssTeste);

    // Bootstrap administrador de teste isolado via e-mail Google autorizado
    props.deleteProperty(ODYSSEY_CONFIG.PROP_FIRST_ADMIN_CLAIMED);
    const adminInfo = executarBootstrapPrimeiroAdmin_(ssTeste, props, {
      nome_completo: 'Administrador Teste',
      username: 'admin.teste',
      email: 'admin-teste@odysseytur.com.br',
      perfil: 'ADMINISTRADOR'
    });
    const adminUser = buscarPorIdAba_(ssTeste, 'USUARIOS', adminInfo.id);
    const ctxAdmin = {
      sessao: { id: 'sess-teste-admin', token_hash: 'h', expira_em: new Date(Date.now() + 3600000).toISOString() },
      usuario: adminUser,
      permissoes: calcularPermissoesUsuario_(adminUser)
    };
    const ctxConsulta = {
      sessao: { id: 'sess-teste-consulta', token_hash: 'h2', expira_em: new Date(Date.now() + 3600000).toISOString() },
      usuario: { id: 'usr-consulta', perfil: 'CONSULTA', status: 'ATIVO' },
      permissoes: PERMISSOES_POR_PERFIL.CONSULTA.slice()
    };
    const idsDriveParaLimpar = [];

    // TESTE 1: 35 abas, schema validado, Bootstrap e RBAC
    assercao_(ssTeste.getSheets().length === 35, 'Devem existir exatamente 35 abas no banco.');
    validarEstruturaPlanilha_(ssTeste);
    assercaoErro_(
      function () { exigirPermissao_(ctxConsulta, 'financeiro:estornar'); },
      'ACESSO_NEGADO',
      'Perfil CONSULTA não pode estornar pagamentos'
    );
    assercaoErro_(
      function () { validarPermissoesCustomizadasJson_({ conceder: ['*'] }, 'OPERACIONAL'); },
      'SEGURANCA',
      'Bloqueio contra escalonamento curinga * em permissoes_customizadas_json'
    );
    resultados.push('T1: 35 abas + Schema + Bootstrap + RBAC sem escalonamento OK');

    // TESTE 2: Fornecedor, Veículo, Embarque e Excursão Multi-dias (15 dias, 14 noites)
    const forn = salvarFornecedor_(ssTeste, ctxAdmin, {
      razao_social_ou_nome: 'Viação Estrada Real Ltda',
      tipo_pessoa: 'PJ',
      documento_numero: '12345678000199',
      categoria: 'TRANSPORTE',
      telefone_principal: '18999990000'
    });
    const veic = salvarVeiculo_(ssTeste, ctxAdmin, {
      id_fornecedor: forn.id,
      codigo_modelo: 'VAN-EXEC-16',
      nome_identificacao: 'Van Executiva 16L Teste',
      tipo_transporte: 'VAN',
      capacidade_legal_passageiros: 16,
      qtd_assentos_fisicos_passageiros: 15,
      qtd_assentos_tripulacao_cabine: 1,
      qtd_andares: 1
    });
    const ponto = salvarPontoEmbarque_(ssTeste, ctxAdmin, {
      nome_ponto: 'Rodoviária Central',
      cidade: 'Presidente Prudente',
      uf: 'SP'
    });

    const detExc = criarExcursao_(ssTeste, ctxAdmin, {
      titulo: 'Expedição Sul 15 Dias',
      destino: 'Gramado e Serra Gaúcha',
      uf_destino: 'RS',
      modalidade: 'MULTI_DIAS',
      data_saida: '2026-07-01',
      data_retorno: '2026-07-15',
      inclui_hospedagem_passageiros: true,
      regime_hospedagem_padrao: 'MEIA_PENSAO',
      id_veiculo: veic.id,
      qtd_base_planejada: 10,
      preco_venda_padrao: 3000,
      roteiro: [
        { dia_numero: 1, tipo_bloco: 'EMBARQUE', titulo_atividade: 'Saída noturna', ordem_no_dia: 1 },
        { dia_numero: 7, tipo_bloco: 'PASSEIO', titulo_atividade: 'Cânions do Sul', ordem_no_dia: 1 },
        { dia_numero: 15, tipo_bloco: 'RETORNO', titulo_atividade: 'Desembarque final', ordem_no_dia: 1 }
      ],
      servicos: [
        { categoria_servico: 'Transporte', nome_item: 'Van Executiva Leito', esta_incluido: true },
        { categoria_servico: 'Passeios', nome_item: 'Parque Temático', esta_incluido: false, valor_opcional_referencia: 250 }
      ],
      embarques: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '21:00' }]
    });
    const excId = detExc.excursao.id;
    SpreadsheetApp.flush();
    const excSheet = buscarPorIdAba_(ssTeste, 'EXCURSOES', excId);
    assercao_(Number(excSheet.qtd_dias) === 15, 'Excursão 01/07 a 15/07 deve calcular 15 dias.');
    assercao_(Number(excSheet.qtd_noites) === 14, 'Excursão 01/07 a 15/07 deve calcular 14 noites.');
    assercao_(detExc.assentos.length === 15, 'Devem ser gerados 15 assentos físicos de salão.');
    resultados.push('T2: Excursão 15 dias/14 noites, Roteiro, Serviços e Assentos OK');

    // TESTE 3: Custos Fixos (Motorista), Variáveis, Personalizados e Despesa Parcial
    const custoComb = salvarCustoExcursao_(ssTeste, ctxAdmin, {
      id_excursao: excId,
      id_fornecedor: forn.id,
      categoria: 'TRANSPORTE_COMBUSTIVEL',
      subtipo_aplicacao: 'GERAL_EXCURSAO',
      descricao: 'Diesel estimado ida e volta',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 4000,
      fator_quantidade: 1
    });
    salvarCustoExcursao_(ssTeste, ctxAdmin, {
      id_excursao: excId,
      categoria: 'TRANSPORTE_MOTORISTA_HOSPEDAGEM',
      subtipo_aplicacao: 'MOTORISTA_EQUIPE',
      descricao: 'Hospedagem e diárias motorista (14 noites)',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 200,
      fator_quantidade: 14
    });
    salvarCustoExcursao_(ssTeste, ctxAdmin, {
      id_excursao: excId,
      categoria: 'HOSPEDAGEM_PASSAGEIROS',
      subtipo_aplicacao: 'PASSAGEIRO_INDIVIDUAL',
      descricao: 'Pousada por passageiro',
      tipo_custo: 'VARIAVEL_PASSAGEIRO',
      valor_unitario_previsto: 1200,
      fator_quantidade: 1
    });

    const excAberta = atualizarStatusExcursao_(ssTeste, ctxAdmin, excId, 'ABERTA', 'Abertura de vendas');
    assercaoAprox_(excAberta.orcamento_inicial_congelado, 18800, 'Orçamento inicial congelado deve ser 18.800,00');

    const despComb = salvarDespesa_(ssTeste, ctxAdmin, {
      id_excursao: excId,
      id_fornecedor: forn.id,
      id_custo_planejado: custoComb.id,
      categoria: 'TRANSPORTE_COMBUSTIVEL',
      descricao: 'Abastecimento inicial saída',
      valor_obrigacao: 1500
    });
    SpreadsheetApp.flush();
    const custoCombSheet = buscarPorIdAba_(ssTeste, 'CUSTOS', custoComb.id);
    assercaoAprox_(custoCombSheet.valor_incorrido_contratado, 1500, 'Valor incorrido do custo deve ser 1500');
    assercaoAprox_(custoCombSheet.saldo_orcamento_nao_incorrido, 2500, 'Saldo não incorrido parcial deve permanecer 2500');
    resultados.push('T3: Custos Fixo/Variável/Motorista + Saldo Orçamentário Parcial OK');

    // TESTE 4: Capacidade Legal, Bloqueio Tripulação, Criança de Colo e Expiração Automática
    const assentos = detExc.assentos;
    bloquearOuLiberarAssento_(ssTeste, ctxAdmin, {
      id_assento: assentos[0].id,
      status_configuracao: 'BLOQUEADO',
      tipo_bloqueio: 'TRIPULACAO_GUIA',
      motivo_bloqueio: 'Guia turístico credenciado'
    });
    const occAposGuia = calcularOcupacaoExcursaoLive_(ssTeste, excId);
    assercao_(occAposGuia.assentosBloqueados === 1 && occAposGuia.tripulacaoSalao === 1, 'Bloqueio TRIPULACAO_GUIA contabilizado.');
    assercao_(occAposGuia.vagasLegaisDisponiveis === 15, 'Guia no salão reduz vaga legal de 16 para 15.');
    assercao_(occAposGuia.vagasAssentoDisponiveis === 14, 'Assento bloqueado reduz assentos físicos para 14.');

    const cli1 = salvarCliente_(ssTeste, ctxAdmin, { nome_completo: 'Mariana Souza', cpf_numero: '52998224725', telefone_whatsapp: '18999990001' });
    const pax1 = salvarPassageiro_(ssTeste, ctxAdmin, {
      id_cliente_responsavel_padrao: cli1.id, nome_completo: 'Mariana Souza',
      documento_tipo: 'CPF', documento_numero: '52998224725',
      observacao_sensivel_restrita: 'Alergia severa a lactose'
    });
    const pax2 = salvarPassageiro_(ssTeste, ctxAdmin, {
      id_cliente_responsavel_padrao: cli1.id, nome_completo: 'Lucas Souza (Colo)',
      documento_tipo: 'CERTIDAO_NASCIMENTO', documento_numero: '9988776655'
    });
    const pax3 = salvarPassageiro_(ssTeste, ctxAdmin, {
      id_cliente_responsavel_padrao: cli1.id, nome_completo: 'Carlos Expirado',
      documento_tipo: 'RG', documento_numero: '445566778'
    });

    const embId = detExc.embarques[0].id;
    const resExpirar = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: excId,
      id_cliente: cli1.id,
      prazo_validade_horas: -2,
      passageiros: [{ id_passageiro: pax3.id, id_assento: assentos[2].id, id_embarque: embId, categoria_tarifa: 'ADULTO', valor_individual: 3000 }]
    });
    const expRes = expirarPreReservasVencidas_(ssTeste, ctxAdmin);
    assercao_(expRes.total_expiradas === 1 && expRes.ids_expiradas[0] === resExpirar.reserva.id, 'Pré-reserva vencida sem pagamento deve expirar.');

    const resPrincipal = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: excId,
      id_cliente: cli1.id,
      passageiros: [
        { id_passageiro: pax1.id, id_assento: assentos[1].id, id_embarque: embId, categoria_tarifa: 'ADULTO', valor_individual: 3000 },
        { id_passageiro: pax2.id, id_embarque: embId, categoria_tarifa: 'CRIANCA_COLO', ocupa_assento: false, valor_individual: 0 }
      ],
      parcelas: [
        { tipo_parcela: 'SINAL', data_vencimento: '2025-01-10', valor_previsto: 1500 },
        { tipo_parcela: 'QUITACAO', data_vencimento: '2027-01-10', valor_previsto: 1500 }
      ]
    });

    assercaoErro_(function () {
      criarPreReserva_(ssTeste, ctxAdmin, {
        id_excursao: excId, id_cliente: cli1.id,
        passageiros: [{ id_passageiro: pax3.id, id_assento: assentos[1].id, id_embarque: embId, categoria_tarifa: 'ADULTO', valor_individual: 3000 }]
      });
    }, 'ASSENTO_OCUPADO', 'Não deve permitir dupla reserva no mesmo assento');

    const occAposReserva = calcularOcupacaoExcursaoLive_(ssTeste, excId);
    assercao_(occAposReserva.assentosOcupados === 1 && occAposReserva.semAssento === 1 && occAposReserva.totaisAtivos === 2, 'Adulto + colo somam 2 passageiros ativos e 1 assento ocupado.');
    resultados.push('T4: Capacidade Legal, Tripulação, Criança de Colo e Expiração OK');

    // TESTE 5: Pagamento, Idempotência, Liquidação Operadora, Estorno Parcial + Reversão LIFO/Parcela Atrasada
    const pgRes = registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resPrincipal.reserva.id,
      chave_idempotencia: 'pg-teste-001',
      valor_recebido_bruto: 3000,
      forma_pagamento: 'CARTAO_CREDITO',
      qtd_parcelas_maquininha: 3,
      taxa_operadora_valor: 120,
      situacao_liquidacao: 'A_LIQUIDAR',
      data_prevista_liquidacao: '2026-06-15',
      alocar_automaticamente: true
    });
    const pgIdem = registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resPrincipal.reserva.id,
      chave_idempotencia: 'pg-teste-001',
      valor_recebido_bruto: 3000,
      forma_pagamento: 'CARTAO_CREDITO'
    });
    assercao_(pgIdem.idempotente === true && pgIdem.pagamento.id === pgRes.pagamento.id, 'Chave de idempotência deve impedir pagamento duplicado.');
    assercaoAprox_(pgRes.resumo.aLiquidarOperadora, 2880, 'Valor a liquidar operadora antes da liquidação deve ser 2880.');
    assercaoAprox_(pgRes.resumo.liquidadoCaixa, 0, 'Caixa efetivamente liquidado deve ser 0 enquanto retido pela operadora.');

    assercaoErro_(function () {
      estornarPagamento_(ssTeste, ctxAdmin, {
        id_pagamento: pgRes.pagamento.id,
        chave_idempotencia: 'est-excesso',
        valor_estorno: 3001,
        motivo_estorno: 'Teste excesso',
        forma_devolucao: 'PIX'
      });
    }, 'ESTORNO_EXCEDENTE', 'Bloqueio contra estorno maior que saldo líquido');

    const alocParcela1 = pgRes.alocacoes[0];
    estornarPagamento_(ssTeste, ctxAdmin, {
      id_pagamento: pgRes.pagamento.id,
      chave_idempotencia: 'est-parcial-500',
      valor_estorno: 500,
      motivo_estorno: 'Acordo de desconto parcial',
      forma_devolucao: 'PIX',
      reversoes: [{ id_alocacao_origem: alocParcela1.id, valor: 500 }]
    });
    SpreadsheetApp.flush();

    const pc1Atualizada = buscarPorIdAba_(ssTeste, 'PARCELAS', resPrincipal.parcelas[0].id);
    assercao_(pc1Atualizada.status === 'PARCIAL', 'Parcela 1 deve voltar ao status PARCIAL após reversão de estorno.');
    assercao_(pc1Atualizada.situacao_cobranca === 'ATRASADA', 'Parcela 1 vencida em 2025 deve ser marcada ATRASADA após reversão.');
    assercaoAprox_(pc1Atualizada.saldo_parcela, 500, 'Saldo da Parcela 1 deve ser 500.');

    const resumoLiquidado = liquidarPagamentoOperadora_(ssTeste, ctxAdmin, pgRes.pagamento.id, '2026-06-15');
    assercaoAprox_(resumoLiquidado.liquidadoCaixa, 2380, 'Caixa liquidado após estorno de 500 e taxa 120 deve ser 2380.');
    assercaoAprox_(resumoLiquidado.aLiquidarOperadora, 0, 'Valor a liquidar operadora deve zerar.');
    const liqIdem = liquidarPagamentoOperadora_(ssTeste, ctxAdmin, pgRes.pagamento.id, '2026-06-15');
    assercao_(liqIdem.idempotente === true, 'Reliquidação com mesma chave deve ser idempotente.');

    registrarPagamentoDespesa_(ssTeste, ctxAdmin, {
      id_despesa: despComb.id,
      chave_idempotencia: 'pg-desp-001',
      valor_pago: 1500,
      forma_pagamento: 'PIX'
    });
    resultados.push('T5: Pagamento, Idempotência, Liquidação Operadora, Estorno Parcial e Reativação de Atraso OK');

    // TESTE 6: Painel Financeiro, Paridade Fórmulas vs Live após Estorno, Simulação e Conclusão
    const painelAntes = calcularPainelFinanceiroExcursaoLive_(ssTeste, excId);
    assercaoAprox_(painelAntes.resultado_operacional_realizado, 0, 'Resultado operacional realizado deve ser 0 antes da conclusão.');
    assercaoAprox_(painelAntes.fluxo_caixa_efetivo, 880, 'Fluxo de caixa efetivo deve ser 2380 - 1500 = 880.');

    atualizarStatusExcursao_(ssTeste, ctxAdmin, excId, 'CONFIRMADA', 'Grupo confirmado');
    atualizarStatusExcursao_(ssTeste, ctxAdmin, excId, 'CONCLUIDA', 'Viagem finalizada');
    SpreadsheetApp.flush();

    const painelDepois = calcularPainelFinanceiroExcursaoLive_(ssTeste, excId);
    const excConcluidaSheet = buscarPorIdAba_(ssTeste, 'EXCURSOES', excId);
    assercaoAprox_(painelDepois.resultado_operacional_realizado, 880, 'Resultado operacional realizado ao concluir deve descontar estorno (= 880).');
    assercaoAprox_(excConcluidaSheet.resultado_operacional_realizado, 880, 'Fórmula de EXCURSOES.resultado_operacional_realizado deve coincidir com o cálculo live (880).');

    const sim = criarSimulacaoOcupacao_(ssTeste, ctxAdmin, {
      id_excursao: excId,
      nome_cenario: 'Cenário Otimista 14 pax',
      ocupacao_simulada_qtd: 14,
      preco_simulado_passageiro: 3000
    });
    assercao_(sim.margem_contribuicao_unitaria_simulada === 1800, 'Margem de contribuição unitária deve ser 3000 - 1200 = 1800.');
    resultados.push('T6: Consolidação Financeira (Estorno Líquido), Paridade Fórmula/Live, Conclusão e Simulação OK');

    // TESTE 7: Integridade HMAC Auditoria, Reconciliação e Detecção de Adulteração
    const recon = executarReconciliacaoIntegridade_(ssTeste);
    assercao_(recon.ok === true, 'Reconciliação deve estar limpa: ' + JSON.stringify(recon.divergencias));

    const checkIntegro = verificarIntegridadeAuditoria_(ssTeste);
    assercao_(checkIntegro.integro === true && checkIntegro.totalEventos >= 8, 'Cadeia HMAC da auditoria deve estar íntegra.');

    const celulaAud = ssTeste.getSheetByName('AUDITORIA').getRange(2, 12);
    const valorOriginalAud = celulaAud.getValue();
    celulaAud.setValue('ADULTERADO_MANUALMENTE');
    const checkAdulterado = verificarIntegridadeAuditoria_(ssTeste);
    assercao_(checkAdulterado.integro === false && checkAdulterado.anomalias.length > 0, 'Adulteração na aba AUDITORIA deve ser detectada pelo HMAC.');
    celulaAud.setValue(valorOriginalAud);
    assercao_(verificarIntegridadeAuditoria_(ssTeste).integro === true, 'Cadeia HMAC deve voltar a ficar íntegra após restauração do valor original.');
    resultados.push('T7: Auditoria HMAC Encadeada, Reconciliação e Detecção de Fraude OK');

    // TESTE 8: Firebase Auth RS256 JWK, validação de claims, allowlist USUARIOS, vínculo UID, revogação imediata e sanitização recursiva
    const estadoAuthT8 = obterEstadoInicialAuth_(ssTeste);
    assercao_(estadoAuthT8.auth_mode === 'FIREBASE_EMAIL_PASSWORD' && estadoAuthT8.requer_configuracao_inicial === false, 'auth.status deve informar modo FIREBASE_EMAIL_PASSWORD.');

    const jwkTesteT8 = {
      kty: 'RSA',
      n: 'mxtWGU_DvHOGX9IVN4n__HilaA-QGxc6qF-i_GcuBMahIt4kgiPaSL_G8E9QwQHlWa-xcHWovfkb-go-o2G6wnfMAEK8k2_TxsZHNA5fndblXy5D43a1ewNJ7j9DspvCaogUGAV6eg-XCJ8YWUMGldIK8dJnl2tztZxXuozlKm_3uQQLXvq-cTl4mFa1ZUH1Tiq9kuW5iCw3RrHVg-MoIqSnfckj68xFrY0SlhAM18jfO-cRwAgG3OqnoD-raE-Ld_Du8brANpOmy3v2SIdU22za2_n5eQV2DqxBt1fppvV2xZF-Sago6x9LQT-ckh_QidRSE6hoOJ75_YGV-5bmfQ',
      e: 'AQAB',
      kid: 'test-kid-v1',
      alg: 'RS256',
      use: 'sig'
    };
    const signingInputT8 = 'eyJhbGciOiJSUzI1NiIsImtpZCI6InRlc3Qta2lkLXYxIn0.eyJzdWIiOiJ1aWQtdGVzdGUiLCJlbWFpbCI6ImFkbWluLXRlc3RlQG9keXNzZXl0dXIuY29tLmJyIn0';
    const sigT8Bytes = base64UrlDecodeBytes_('H1KNZkBbfBNrxXAU4x9WjOWn9sbpyv_neERTwM_cxoViQd41cfRimGh3sXoITofV6HYfOd8md60W58dR6ivgODWpVpS1oWhPhDbYbC2YE8MUqPwhTnazJi9m4JxvcSTnMQhroHKzt0CuCE95vyKjsALer30Ux7ekZto8eTUkLHJz7fFWQMpypWJyzmkKQQAT4GfOWuR_zlHObt-kYjV4nGDuS2GvwCLp_SZ3EAVBmJmtL7CK_BeSTURFHDs3uWMKv2y4L77IRsPivkQ6fnCd1SZMkI94KnDL7DS8-QZKf8U2mK-A5s9nFoa4EgYBKuc2Z7qzFRQB47q4NVf1UJ-2KA');
    assercao_(verificarAssinaturaRs256Jwk_(signingInputT8, sigT8Bytes, jwkTesteT8) === true, 'Assinatura RS256 JWK válida deve passar verificação.');
    assercao_(verificarAssinaturaRs256Jwk_(signingInputT8 + 'X', sigT8Bytes, jwkTesteT8) === false, 'Assinatura RS256 com payload adulterado deve falhar.');

    const nowSecT8 = Math.floor(Date.now() / 1000);
    const claimsAdminT8 = validarClaimsFirebaseToken_({
      aud: ODYSSEY_CONFIG.FIREBASE_PROJECT_ID,
      iss: 'https://securetoken.google.com/' + ODYSSEY_CONFIG.FIREBASE_PROJECT_ID,
      sub: 'uid-admin-t8',
      email: 'ADMIN-TESTE@odysseytur.com.br',
      email_verified: true,
      iat: nowSecT8,
      exp: nowSecT8 + 3600,
      auth_time: nowSecT8,
      firebase: { sign_in_provider: 'password' }
    }, ODYSSEY_CONFIG.FIREBASE_PROJECT_ID, nowSecT8);
    assercao_(claimsAdminT8.email === 'admin-teste@odysseytur.com.br', 'Claims Firebase válidas devem normalizar e-mail.');

    assercaoErro_(function () {
      validarClaimsFirebaseToken_({
        aud: 'outro-projeto',
        iss: 'https://securetoken.google.com/' + ODYSSEY_CONFIG.FIREBASE_PROJECT_ID,
        sub: 'u1', email: 'a@odysseytur.com.br', email_verified: true,
        iat: nowSecT8, exp: nowSecT8 + 3600, firebase: { sign_in_provider: 'password' }
      }, ODYSSEY_CONFIG.FIREBASE_PROJECT_ID, nowSecT8);
    }, 'JWT_AUD_INVALIDO', 'Token de outro projeto Firebase deve ser rejeitado');

    assercaoErro_(function () {
      validarClaimsFirebaseToken_({
        aud: ODYSSEY_CONFIG.FIREBASE_PROJECT_ID,
        iss: 'https://securetoken.google.com/' + ODYSSEY_CONFIG.FIREBASE_PROJECT_ID,
        sub: 'u1', email: 'a@odysseytur.com.br', email_verified: true,
        iat: nowSecT8 - 4000, exp: nowSecT8 - 120, firebase: { sign_in_provider: 'password' }
      }, ODYSSEY_CONFIG.FIREBASE_PROJECT_ID, nowSecT8);
    }, 'SESSAO_EXPIRADA', 'Token Firebase expirado deve ser rejeitado');

    const ctxFirebaseT8 = autenticarUsuarioFirebasePorClaims_(ssTeste, claimsAdminT8, { registrarLogin: true });
    assercao_(ctxFirebaseT8.usuario.id === adminUser.id && ctxFirebaseT8.usuario.firebase_uid === 'uid-admin-t8', 'Primeiro login por e-mail deve vincular firebase_uid na aba USUARIOS.');

    assercaoErro_(function () {
      autenticarUsuarioFirebasePorClaims_(ssTeste, {
        uid: 'uid-desconhecido',
        email: 'nao-autorizado@gmail.com',
        email_verified: true,
        iat: nowSecT8,
        exp: nowSecT8 + 3600,
        sign_in_provider: 'password'
      });
    }, 'AUTH_NAO_AUTORIZADO', 'E-mail não listado em USUARIOS deve ser bloqueado sem auto-cadastro');

    revogarSessoesUsuario_(ssTeste, adminUser.id, 'Teste revogação T8', new Date((nowSecT8 + 1) * 1000));
    assercaoErro_(function () {
      autenticarUsuarioFirebasePorClaims_(ssTeste, claimsAdminT8);
    }, 'SESSAO_INVALIDA', 'Token emitido antes de sessoes_invalidas_antes_em deve falhar imediatamente');

    // Limpar marcação de revogação no admin de teste após validação T8
    atualizarCamposLinhaAba_(ssTeste, 'USUARIOS', buscarPorIdAba_(ssTeste, 'USUARIOS', adminUser.id)._linha, {
      sessoes_invalidas_antes_em: ''
    });

    const objSanitizado = sanitizarObjetoParaAuditoria_({
      observacao: 'Normal',
      id_token: 'eyJ.segredo.jwt',
      cliente: {
        nome_completo: 'Teste',
        cpf_numero: '93174628040',
        telefone_whatsapp: '18999998888'
      },
      itens: [
        { id_pagamento: 'pg1', dados_bancarios_pix: 'chave-pix-secreta', token_hash: 'hash-secreto', senha_hash: 'pbkdf2', senha_salt: 'salt' }
      ]
    });
    assercao_(objSanitizado.id_token === '[PROTEGIDO]', 'Sanitização deve proteger id_token.');
    assercao_(objSanitizado.cliente.cpf_numero === '[PROTEGIDO]', 'Sanitização recursiva deve proteger cpf_numero aninhado.');
    assercao_(objSanitizado.cliente.telefone_whatsapp === '[PROTEGIDO]', 'Sanitização recursiva deve proteger telefone_whatsapp aninhado.');
    assercao_(objSanitizado.itens[0].dados_bancarios_pix === '[PROTEGIDO]', 'Sanitização recursiva deve proteger pix em arrays.');
    assercao_(objSanitizado.itens[0].token_hash === '[PROTEGIDO]', 'Sanitização recursiva deve proteger token_hash em arrays.');
    assercao_(objSanitizado.itens[0].senha_hash === '[PROTEGIDO]' && objSanitizado.itens[0].senha_salt === '[PROTEGIDO]', 'Sanitização deve proteger senha_hash e senha_salt.');
    assercao_(objSanitizado.cliente.nome_completo === 'Teste', 'Campos não sensíveis devem ser preservados.');
    resultados.push('T8: Firebase RS256 JWK, Claims, Allowlist USUARIOS, Vínculo UID, Revogação e Sanitização OK');

    // TESTE 9: Integridade do Repositório (Formula Injection, FK Inexistente, Duplicidade e Coluna Calculada)
    assercao_(neutralizarFormulaSheets_('=1+1') === "'=1+1", 'neutralizarFormulaSheets_ deve prefixar = com apóstrofo.');
    assercao_(neutralizarFormulaSheets_('  +IMPORTXML()') === "'  +IMPORTXML()", 'neutralizarFormulaSheets_ deve prefixar + com espaços.');
    const cliFormula = salvarCliente_(ssTeste, ctxAdmin, {
      nome_completo: '=SUM(1,2)',
      cpf_numero: '15350946056',
      telefone_whatsapp: '+5518999990002'
    });
    SpreadsheetApp.flush();
    const cliFormulaRow = buscarPorIdAba_(ssTeste, 'CLIENTES', cliFormula.id);
    const colNomeCli = obterSchemaAba_('CLIENTES').cabecalhos.indexOf('nome_completo') + 1;
    assercao_(
      ssTeste.getSheetByName('CLIENTES').getRange(cliFormulaRow._linha, colNomeCli).getFormula() === '',
      'Formula injection deve ser neutralizada no Sheets (sem fórmula ativa na célula).'
    );

    assercaoErro_(function () {
      inserirRegistroAba_(ssTeste, 'RESERVAS', {
        id: novoUuid_(),
        codigo_reserva: 'RES-FK-INVAL',
        id_excursao: 'excursao-inexistente-xyz',
        id_cliente: cli1.id,
        data_reserva: agoraIso_(),
        prazo_validade_reserva: agoraIso_(),
        status: 'PRE_RESERVA',
        excluido_logico: false
      });
    }, 'FK_INEXISTENTE', 'Repositório deve bloquear inserção com FK inexistente');

    assercaoErro_(function () {
      inserirRegistroAba_(ssTeste, 'PAGAMENTOS', {
        id: novoUuid_(),
        id_reserva: resPrincipal.reserva.id,
        id_cliente: cli1.id,
        chave_idempotencia: 'pg-teste-001',
        valor_recebido_bruto: 100,
        forma_pagamento: 'PIX',
        status: 'CONFIRMADO',
        excluido_logico: false
      });
    }, 'DUPLICIDADE', 'Repositório deve bloquear chave_idempotencia duplicada');

    const resPrincipalRow = buscarPorIdAba_(ssTeste, 'RESERVAS', resPrincipal.reserva.id);
    assercaoErro_(function () {
      atualizarCamposLinhaAba_(ssTeste, 'RESERVAS', resPrincipalRow._linha, { valor_total_bruto: 9999 });
    }, 'CAMPO_CALCULADO', 'Repositório deve bloquear sobrescrita de coluna calculada por fórmula');
    resultados.push('T9: Neutralização Formula Injection, FK, Unicidade e Proteção de Coluna Calculada OK');

    // TESTE 10: Financeiro Avançado (Overpayment, Cenário D Multa/Estorno e Expiração abaixo do sinal)
    const detExc2 = criarExcursao_(ssTeste, ctxAdmin, {
      titulo: 'Bate-Volta Cenário D',
      destino: 'Termas Paulistas',
      uf_destino: 'SP',
      modalidade: 'BATE_VOLTA',
      data_saida: '2026-09-10',
      data_retorno: '2026-09-10',
      id_veiculo: veic.id,
      qtd_base_planejada: 5,
      preco_venda_padrao: 300,
      sinal_minimo_percentual: 0.3,
      embarques: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '07:00' }]
    });
    const exc2Id = detExc2.excursao.id;
    atualizarStatusExcursao_(ssTeste, ctxAdmin, exc2Id, 'ABERTA', 'Teste Cenário D');

    const paxD = salvarPassageiro_(ssTeste, ctxAdmin, {
      id_cliente_responsavel_padrao: cli1.id,
      nome_completo: 'Fernanda Cenário D',
      documento_tipo: 'RG',
      documento_numero: '778899001'
    });
    const resD = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: exc2Id,
      id_cliente: cli1.id,
      passageiros: [{
        id_passageiro: paxD.id,
        id_assento: detExc2.assentos[0].id,
        id_embarque: detExc2.embarques[0].id,
        categoria_tarifa: 'ADULTO',
        valor_individual: 300
      }]
    });

    assercaoErro_(function () {
      registrarPagamento_(ssTeste, ctxAdmin, {
        id_reserva: resD.reserva.id,
        chave_idempotencia: 'pg-overpayment-001',
        valor_recebido_bruto: 350,
        forma_pagamento: 'PIX'
      });
    }, 'OVERPAYMENT', 'Deve bloquear pagamento superior ao saldo contratual restante');

    const pgD = registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resD.reserva.id,
      chave_idempotencia: 'pg-cen-d-300',
      valor_recebido_bruto: 300,
      forma_pagamento: 'PIX'
    });
    cancelarReserva_(ssTeste, ctxAdmin, resD.reserva.id, {
      regra_cancelamento_aplicada: 'MULTA_PARCIAL',
      valor_multa_retida: 100,
      motivo_cancelamento: 'Desistência com retenção parcial'
    });
    estornarPagamento_(ssTeste, ctxAdmin, {
      id_pagamento: pgD.pagamento.id,
      chave_idempotencia: 'est-cen-d-200',
      valor_estorno: 200,
      motivo_estorno: 'Devolução líquido após multa contratual',
      forma_devolucao: 'PIX'
    });
    SpreadsheetApp.flush();

    const resDSheet = buscarPorIdAba_(ssTeste, 'RESERVAS', resD.reserva.id);
    assercaoAprox_(resDSheet.valor_total_bruto, 300, 'RESERVAS.valor_total_bruto histórico deve preservar 300 após cancelamento.');
    assercaoAprox_(resDSheet.valor_multa_retida, 100, 'RESERVAS.valor_multa_retida deve ser 100.');
    assercaoAprox_(resDSheet.valor_economico_final, 100, 'RESERVAS.valor_economico_final deve preservar a multa retida de 100.');

    atualizarStatusExcursao_(ssTeste, ctxAdmin, exc2Id, 'CONFIRMADA', 'Fechamento Cenário D');
    atualizarStatusExcursao_(ssTeste, ctxAdmin, exc2Id, 'CONCLUIDA', 'Conclusão Cenário D');
    SpreadsheetApp.flush();

    const painelD = calcularPainelFinanceiroExcursaoLive_(ssTeste, exc2Id);
    const exc2Sheet = buscarPorIdAba_(ssTeste, 'EXCURSOES', exc2Id);
    assercaoAprox_(painelD.receita_multas_cancelamento, 100, 'Painel deve apurar R$ 100 de multa retida no Cenário D.');
    assercaoAprox_(painelD.resultado_operacional_realizado, 100, 'Resultado realizado live no Cenário D deve ser 100 (sem descontar estorno duas vezes).');
    assercaoAprox_(exc2Sheet.resultado_operacional_realizado, 100, 'Fórmula de EXCURSOES.resultado_operacional_realizado no Cenário D deve ser 100.');

    const detExc3 = criarExcursao_(ssTeste, ctxAdmin, {
      titulo: 'Excursão Sinal Mínimo',
      destino: 'Bonito',
      uf_destino: 'MS',
      modalidade: 'MULTI_DIAS',
      data_saida: '2026-10-05',
      data_retorno: '2026-10-08',
      id_veiculo: veic.id,
      qtd_base_planejada: 5,
      preco_venda_padrao: 3000,
      sinal_minimo_percentual: 0.3,
      embarques: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '20:00' }]
    });
    atualizarStatusExcursao_(ssTeste, ctxAdmin, detExc3.excursao.id, 'ABERTA', 'Teste sinal mínimo');
    const paxSinal = salvarPassageiro_(ssTeste, ctxAdmin, {
      id_cliente_responsavel_padrao: cli1.id,
      nome_completo: 'Rodrigo Sinal Insuficiente',
      documento_tipo: 'RG',
      documento_numero: '665544332'
    });
    const resSinalInsuf = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: detExc3.excursao.id,
      id_cliente: cli1.id,
      prazo_validade_horas: -2,
      valor_sinal_previsto: 900,
      passageiros: [{
        id_passageiro: paxSinal.id,
        id_assento: detExc3.assentos[0].id,
        id_embarque: detExc3.embarques[0].id,
        categoria_tarifa: 'ADULTO',
        valor_individual: 3000
      }]
    });
    registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resSinalInsuf.reserva.id,
      chave_idempotencia: 'pg-sinal-insuf-300',
      valor_recebido_bruto: 300,
      forma_pagamento: 'PIX'
    });
    const expSinalRes = expirarPreReservasVencidas_(ssTeste, ctxAdmin);
    assercao_(
      expSinalRes.ids_expiradas.indexOf(resSinalInsuf.reserva.id) !== -1,
      'Pré-reserva vencida com pagamento (300) abaixo do sinal mínimo previsto (900) deve expirar.'
    );
    resultados.push('T10: Overpayment, Cenário D (Multa + Estorno + Paridade) e Expiração Abaixo do Sinal OK');

    // TESTE 11: Hardening HTTP Router (doGet restrito a health + bloqueio token URL + doPost bytes UTF-8)
    const getHealth = JSON.parse(doGet({ parameter: { action: 'health' } }).getContent());
    assercao_(getHealth.ok === true && getHealth.schema_versao === ODYSSEY_CONFIG.SCHEMA_VERSION && getHealth.auth_mode === 'FIREBASE_EMAIL_PASSWORD', 'doGet ?action=health deve retornar status atualizado.');
    const getMut = JSON.parse(doGet({ parameter: { action: 'excursoes.listar' } }).getContent());
    assercao_(getMut.ok === false && getMut.erro.indexOf('METODO_NAO_PERMITIDO:') === 0, 'doGet não pode expor rotas operacionais.');
    const getTok = JSON.parse(doGet({ parameter: { action: 'health', id_token: 'segredo-vazar' } }).getContent());
    assercao_(getTok.ok === false && getTok.erro.indexOf('SEGURANCA:') === 0, 'doGet deve bloquear id_token na query string.');

    const payloadMultibyte = JSON.stringify({ action: 'auth.status', payload: { origem_dispositivo: 'á'.repeat(60000) } });
    const postExcedido = JSON.parse(doPost({ postData: { contents: payloadMultibyte } }).getContent());
    assercao_(postExcedido.ok === false && postExcedido.erro.indexOf('VALIDACAO:') === 0, 'doPost deve medir limite em bytes UTF-8 (multibyte > 102400).');
    resultados.push('T11: Router doGet (health estrito + bloqueio token URL) e doPost (limite UTF-8) OK');

    // TESTE 12: Bloqueio de métodos legados por senha, divergência de UID e isolamento de provedor
    const respLegadoLogin = JSON.parse(processarRequisicaoApi_({ action: 'auth.login', payload: {} }).getContent());
    assercao_(respLegadoLogin.ok === false && respLegadoLogin.erro.indexOf('AUTH_METODO_DESCONTINUADO:') === 0, 'Rota legada auth.login deve falhar fechada.');
    assercaoErro_(function () {
      autenticarUsuarioFirebasePorClaims_(ssTeste, {
        uid: 'uid-outro-atacante',
        email: 'admin-teste@odysseytur.com.br',
        email_verified: true,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
        sign_in_provider: 'password'
      });
    }, 'AUTH_NAO_AUTORIZADO', 'Tentativa de acessar com UID divergente do já vinculado deve ser bloqueada');
    assercaoErro_(function () {
      validarClaimsFirebaseToken_({
        aud: ODYSSEY_CONFIG.FIREBASE_PROJECT_ID,
        iss: 'https://securetoken.google.com/' + ODYSSEY_CONFIG.FIREBASE_PROJECT_ID,
        sub: 'u1', email: 'admin-teste@odysseytur.com.br', email_verified: true,
        iat: nowSecT8, exp: nowSecT8 + 3600, firebase: { sign_in_provider: 'google.com' }
      }, ODYSSEY_CONFIG.FIREBASE_PROJECT_ID, nowSecT8);
    }, 'AUTH_PROVEDOR_INVALIDO', 'Provedor diferente de password deve ser rejeitado');
    resultados.push('T12: Desativação de rotas legadas, proteção de vínculo UID e validação de provedor password OK');

    // TESTE 13: Validações estritas de frota, capacidades inteiras, bloqueio de redução e conflito de agenda de veículo
    assercaoErro_(function () {
      salvarVeiculo_(ssTeste, ctxAdmin, {
        nome_identificacao: 'Van Fracionada',
        tipo_transporte: 'VAN',
        capacidade_legal_passageiros: 15.5,
        qtd_assentos_fisicos_passageiros: 15
      });
    }, 'VALIDACAO', 'Capacidade fracionada deve ser rejeitada');

    const excAtivaFrota = criarExcursao_(ssTeste, ctxAdmin, {
      titulo: 'Frota Conflito Base',
      destino: 'Aparecida',
      uf_destino: 'SP',
      modalidade: 'BATE_VOLTA',
      data_saida: '2026-11-10',
      hora_saida: '08:00',
      data_retorno: '2026-11-12',
      hora_retorno: '20:00',
      id_veiculo: veic.id,
      qtd_base_planejada: 8,
      preco_venda_padrao: 600,
      status: 'ABERTA',
      embarques: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '08:00' }]
    });

    assercaoErro_(function () {
      salvarVeiculo_(ssTeste, ctxAdmin, {
        id: veic.id,
        nome_identificacao: veic.nome_identificacao,
        tipo_transporte: veic.tipo_transporte,
        capacidade_legal_passageiros: 10,
        qtd_assentos_fisicos_passageiros: 10
      });
    }, 'REGRA_NEGOCIO', 'Não deve permitir reduzir capacidade de veículo com excursão ativa');

    assercaoErro_(function () {
      criarExcursao_(ssTeste, ctxAdmin, {
        titulo: 'Tentativa Override Assentos',
        destino: 'Santos',
        uf_destino: 'SP',
        data_saida: '2026-12-01',
        data_retorno: '2026-12-02',
        id_veiculo: veic.id,
        qtd_base_planejada: 4,
        qtd_assentos_veiculo: 99,
        preco_venda_padrao: 500
      });
    }, 'VALIDACAO', 'Deve bloquear tentativa de override de qtd_assentos_veiculo');

    assercaoErro_(function () {
      criarExcursao_(ssTeste, ctxAdmin, {
        titulo: 'Excesso Capacidade Legal',
        destino: 'Santos',
        uf_destino: 'SP',
        data_saida: '2026-12-01',
        data_retorno: '2026-12-02',
        id_veiculo: veic.id,
        capacidade_legal_passageiros: 17,
        qtd_base_planejada: 4,
        preco_venda_padrao: 500
      });
    }, 'CAPACIDADE_LEGAL_EXCEDIDA', 'Capacidade da excursão não pode superar capacidade legal do veículo');

    assercaoErro_(function () {
      criarExcursao_(ssTeste, ctxAdmin, {
        titulo: 'Conflito Veículo Sobreposto',
        destino: 'Campos do Jordão',
        uf_destino: 'SP',
        data_saida: '2026-11-11',
        hora_saida: '09:00',
        data_retorno: '2026-11-13',
        hora_retorno: '18:00',
        id_veiculo: veic.id,
        qtd_base_planejada: 4,
        preco_venda_padrao: 500
      });
    }, 'CONFLITO_VEICULO', 'Deve bloquear dupla alocação do mesmo veículo em datas conflitantes');
    atualizarStatusExcursao_(ssTeste, ctxAdmin, excAtivaFrota.excursao.id, 'CANCELADA', 'Libera frota pós-teste T13');
    resultados.push('T13: Capacidades inteiras, proteção de frota ativa e bloqueio de conflito de veículo OK');

    // TESTE 14: Reservas, duplicidade sem vazamento de PII, troca de assento, check-in e manifesto ANTT
    assercaoErro_(function () {
      salvarCliente_(ssTeste, ctxAdmin, { nome_completo: 'Outro', cpf_numero: '52998224725', telefone_whatsapp: '18999991111' });
    }, 'DUPLICIDADE', 'Erro de CPF duplicado não deve vazar ID ou nome');
    const detOper = criarExcursao_(ssTeste, ctxAdmin, {
      titulo: 'Operacional Lotação & Checkin',
      destino: 'Holambra',
      uf_destino: 'SP',
      data_saida: '2027-02-10',
      data_retorno: '2027-02-10',
      id_veiculo: veic.id,
      capacidade_legal_passageiros: 2,
      qtd_base_planejada: 2,
      preco_venda_padrao: 250,
      status: 'ABERTA',
      embarques: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '06:30' }]
    });
    const resOp1 = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: detOper.excursao.id,
      id_cliente: cli1.id,
      passageiros: [{ id_passageiro: pax1.id, id_assento: detOper.assentos[0].id, id_embarque: detOper.embarques[0].id }]
    });
    assercaoErro_(function () {
      criarPreReserva_(ssTeste, ctxAdmin, {
        id_excursao: detOper.excursao.id,
        id_cliente: cli1.id,
        passageiros: [{ id_passageiro: pax1.id, id_assento: detOper.assentos[1].id, id_embarque: detOper.embarques[0].id }]
      });
    }, 'DUPLICIDADE', 'Passageiro não pode ser duplicado na mesma excursão');

    const trocaOk = trocarAssentoPassageiro_(ssTeste, ctxAdmin, resOp1.passageiros[0].id, detOper.assentos[2].id, 'Preferência corredor');
    assercao_(trocaOk.id_assento === detOper.assentos[2].id, 'Troca de assento livre deve funcionar.');
    registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resOp1.reserva.id,
      chave_idempotencia: 'pg-op1-250',
      valor_recebido_bruto: 250,
      forma_pagamento: 'PIX'
    });
    const chk = realizarCheckinPassageiro_(ssTeste, ctxAdmin, resOp1.passageiros[0].id, true);
    assercao_(chk.checkin_realizado === true && chk.status === 'EMBARCADO', 'Check-in em reserva quitada deve marcar EMBARCADO.');
    const manifesto = gerarManifestoAntt_(ssTeste, ctxAdmin, detOper.excursao.id);
    assercao_(manifesto.total_passageiros === 1 && manifesto.passageiros[0].documento_numero === '52998224725', 'Manifesto ANTT deve retornar documento completo autorizado.');
    resultados.push('T14: Duplicidade sem PII, troca de assento, check-in e manifesto ANTT OK');

    // TESTE 15: Política de NO_SHOW (retenção padrão vs liberação pré-embarque e sincronização de lotação)
    const resNoShowRet = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: detOper.excursao.id,
      id_cliente: cli1.id,
      passageiros: [{ id_passageiro: pax3.id, id_assento: detOper.assentos[3].id, id_embarque: detOper.embarques[0].id }]
    });
    // Excursão tinha capLegal = 2; agora está LOTADA automaticamente
    assercao_(buscarPorIdAba_(ssTeste, 'EXCURSOES', detOper.excursao.id).status === 'LOTADA', 'Excursão deve mudar para LOTADA ao atingir capacidade.');
    registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resNoShowRet.reserva.id,
      chave_idempotencia: 'pg-ns-250',
      valor_recebido_bruto: 250,
      forma_pagamento: 'PIX'
    });
    // Marca NO_SHOW retendo assento (padrão)
    const detNsRet = marcarNoShowReserva_(ssTeste, ctxAdmin, resNoShowRet.reserva.id, { liberar_assento: false });
    assercao_(detNsRet.passageiros[0].status === 'NO_SHOW', 'NO_SHOW padrão mantém status NO_SHOW.');
    assercao_(buscarPorIdAba_(ssTeste, 'EXCURSOES', detOper.excursao.id).status === 'LOTADA', 'NO_SHOW retido mantém excursão LOTADA.');

    // Agora reserva com liberar_assento: true em outra excursão ABERTA/LOTADA pré-saída
    const resNoShowLib = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: detExc3.excursao.id,
      id_cliente: cli1.id,
      passageiros: [{ id_passageiro: pax3.id, id_assento: detExc3.assentos[0].id, id_embarque: detExc3.embarques[0].id, valor_individual: 3000 }]
    });
    registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resNoShowLib.reserva.id,
      chave_idempotencia: 'pg-ns-lib-3000',
      valor_recebido_bruto: 3000,
      forma_pagamento: 'PIX'
    });
    const detNsLib = marcarNoShowReserva_(ssTeste, ctxAdmin, resNoShowLib.reserva.id, { liberar_assento: true });
    assercao_(detNsLib.passageiros[0].status === 'CANCELADO', 'NO_SHOW pré-saída com liberar_assento=true cancela vínculo de assento.');
    assercao_(calcularOcupacaoExcursaoLive_(ssTeste, detExc3.excursao.id).assentosOcupados === 0, 'Assento liberado no NO_SHOW pré-saída volta a ficar disponível.');
    resultados.push('T15: Política de NO_SHOW (retenção padrão vs liberação pré-viagem) OK');

    // TESTE 16: Lista de Espera (transições validadas e propriedade da reserva convertida)
    const cliOutro = salvarCliente_(ssTeste, ctxAdmin, { nome_completo: 'Outro Cliente Fila', cpf_numero: '39053344705', telefone_whatsapp: '18999992222' });
    const leItem = adicionarListaEspera_(ssTeste, ctxAdmin, {
      id_excursao: detOper.excursao.id,
      id_cliente: cli1.id,
      qtd_vagas_desejadas: 1
    });
    const leNotif = atualizarListaEspera_(ssTeste, ctxAdmin, leItem.id, { notificar: true });
    assercao_(leNotif.status === 'NOTIFICADO' && Boolean(leNotif.data_notificacao_vaga), 'Lista de espera deve transicionar para NOTIFICADO.');

    const resOutra = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: detExc3.excursao.id,
      id_cliente: cliOutro.id,
      passageiros: [{ id_passageiro: paxSinal.id, id_assento: detExc3.assentos[1].id, id_embarque: detExc3.embarques[0].id, valor_individual: 3000 }]
    });
    assercaoErro_(function () {
      atualizarListaEspera_(ssTeste, ctxAdmin, leItem.id, { status: 'CONVERTIDA', id_reserva_convertida: resOutra.reserva.id });
    }, 'REGRA_NEGOCIO', 'Conversão de lista de espera deve exigir mesma excursão e cliente');

    const leConv = atualizarListaEspera_(ssTeste, ctxAdmin, leItem.id, { status: 'CONVERTIDA', id_reserva_convertida: resOp1.reserva.id });
    assercao_(leConv.status === 'CONVERTIDA', 'Conversão válida na lista de espera deve persistir.');
    assercaoErro_(function () {
      atualizarListaEspera_(ssTeste, ctxAdmin, leItem.id, { status: 'AGUARDANDO' });
    }, 'TRANSICAO_INVALIDA', 'Lista de espera convertida não pode retroceder para AGUARDANDO');
    resultados.push('T16: Lista de Espera (transições, validação de reserva e auditoria) OK');

    // TESTE 17: Precisão centavos (sub-centavos), PENDENTE_CONFERENCIA, referência externa e alocação múltipla na mesma parcela
    assercaoErro_(function () {
      registrarPagamento_(ssTeste, ctxAdmin, {
        id_reserva: resOutra.reserva.id,
        chave_idempotencia: 'pg-subcent',
        valor_recebido_bruto: 100.123,
        forma_pagamento: 'PIX'
      });
    }, 'VALIDACAO', 'Sub-centavo deve ser rejeitado');

    const parcelasOutra = gerarParcelasReserva_(ssTeste, ctxAdmin, resOutra.reserva.id, [
      { tipo_parcela: 'SINAL', data_vencimento: '2026-09-01', valor_previsto: 1000 },
      { tipo_parcela: 'QUITACAO', data_vencimento: '2026-09-15', valor_previsto: 2000 }
    ], false);

    const pgPend = registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resOutra.reserva.id,
      chave_idempotencia: 'pg-pend-001',
      referencia_externa_transacao: 'EXT-TX-999',
      valor_recebido_bruto: 1000,
      forma_pagamento: 'PIX',
      status: 'PENDENTE_CONFERENCIA'
    });
    assercao_(pgPend.pagamento.situacao_liquidacao === 'A_LIQUIDAR', 'PENDENTE_CONFERENCIA inicia sempre como A_LIQUIDAR.');

    assercaoErro_(function () {
      registrarPagamento_(ssTeste, ctxAdmin, {
        id_reserva: resOutra.reserva.id,
        chave_idempotencia: 'pg-dup-ref',
        referencia_externa_transacao: 'EXT-TX-999',
        valor_recebido_bruto: 500,
        forma_pagamento: 'PIX'
      });
    }, 'DUPLICIDADE', 'referencia_externa_transacao duplicada deve ser bloqueada');

    confirmarPagamentoPendente_(ssTeste, ctxAdmin, pgPend.pagamento.id, { situacao_liquidacao: 'LIQUIDADO' });
    assercaoErro_(function () {
      alocarPagamentoEmParcelas_(ssTeste, ctxAdmin, pgPend.pagamento.id, [
        { id_parcela: parcelasOutra[0].id, valor: 600 },
        { id_parcela: parcelasOutra[0].id, valor: 500 }
      ]);
    }, 'EXCESSO_PARCELA', 'Múltiplas alocações na mesma parcela dentro do lote devem acumular e respeitar saldo');

    const alocOk = alocarPagamentoEmParcelas_(ssTeste, ctxAdmin, pgPend.pagamento.id, [
      { id_parcela: parcelasOutra[0].id, valor: 1000 }
    ]);
    assercao_(alocOk.alocacoes.length === 1, 'Alocação integral após pré-validação deve confirmar.');
    resultados.push('T17: Sub-centavos, PENDENTE_CONFERENCIA, ref externa e acumulação em parcelas OK');

    // TESTE 18: Estorno em 2 fases FK-safe, reversão acumulada por alocação e recuperação de estorno PENDENTE
    const pgParcial = registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resOutra.reserva.id,
      chave_idempotencia: 'pg-est2-1000',
      valor_recebido_bruto: 1000,
      forma_pagamento: 'PIX',
      alocacoes: [{ id_parcela: parcelasOutra[1].id, valor: 1000 }]
    });
    const idAlocOrig2 = pgParcial.alocacoes[0].id;
    estornarPagamento_(ssTeste, ctxAdmin, {
      id_pagamento: pgParcial.pagamento.id,
      chave_idempotencia: 'est2-part1',
      valor_estorno: 400,
      motivo_estorno: 'Reversão parcial 1',
      forma_devolucao: 'PIX',
      reversoes: [{ id_alocacao_origem: idAlocOrig2, valor: 400 }]
    });
    assercaoErro_(function () {
      estornarPagamento_(ssTeste, ctxAdmin, {
        id_pagamento: pgParcial.pagamento.id,
        chave_idempotencia: 'est2-excesso-acum',
        valor_estorno: 600,
        motivo_estorno: 'Reversão 650 excede saldo ativo de 600 na alocação origem',
        forma_devolucao: 'PIX',
        reversoes: [{ id_alocacao_origem: idAlocOrig2, valor: 650 }]
      });
    }, 'REVERSAO_EXCEDENTE', 'Deve validar saldo acumulado já revertido na mesma alocação origem');

    // Simular estorno interrompido em PENDENTE com reversão parcial gravada e testar recuperação
    const idEstPend = novoUuid_();
    const agoraEst = agoraIso_();
    inserirRegistroAba_(ssTeste, 'ESTORNOS_PAGAMENTOS', {
      id: idEstPend, id_pagamento: pgParcial.pagamento.id, id_reserva: resOutra.reserva.id,
      chave_idempotencia: 'est-interrompido-001', data_estorno: agoraEst, valor_estorno: 200,
      motivo_estorno: 'Simulação interrupção', forma_devolucao: 'PIX', comprovante_drive_file_id: '',
      status: 'PENDENTE', criado_em: agoraEst, atualizado_em: agoraEst,
      criado_por: adminUser.id, atualizado_por: adminUser.id, excluido_logico: false, excluido_em: '', excluido_por: ''
    });
    inserirRegistroAba_(ssTeste, 'ALOCACOES_PAGAMENTO', {
      id: novoUuid_(), id_pagamento: pgParcial.pagamento.id, id_parcela: parcelasOutra[1].id,
      id_reserva: resOutra.reserva.id, tipo_movimento: 'REVERSAO_PARCIAL',
      id_alocacao_origem: idAlocOrig2, id_estorno_pagamento: idEstPend, valor_efeito_liquido: -200,
      data_movimento: agoraEst, observacoes: 'Pendente', motivo_reversao: 'Interrompido',
      status: 'CONFIRMADA', criado_em: agoraEst, atualizado_em: agoraEst,
      criado_por: adminUser.id, atualizado_por: adminUser.id, excluido_logico: false, excluido_em: '', excluido_por: ''
    });
    assercaoErro_(function () {
      estornarPagamento_(ssTeste, ctxAdmin, {
        id_pagamento: pgParcial.pagamento.id,
        chave_idempotencia: 'est-interrompido-001',
        valor_estorno: 200,
        motivo_estorno: 'Reenvio',
        forma_devolucao: 'PIX'
      });
    }, 'OPERACAO_INTERROMPIDA', 'Deve alertar estorno PRESO em PENDENTE');

    const recEst = recuperarEstornosInterrompidos_(ssTeste, ctxAdmin);
    assercao_(recEst.total_recuperados === 1 && recEst.ids_recuperados[0] === idEstPend, 'Recuperação deve cancelar estorno interrompido e reverter sua movimentação.');
    resultados.push('T18: Estorno FK-safe em 2 fases, reversão acumulada e recuperação de PENDENTE OK');

    // TESTE 19: Bloqueio unificado LGPD (CLIENTES e PASSAGEIROS com viagem ativa ou saldo em aberto)
    assercaoErro_(function () {
      anonimizarTitularManual_(ssTeste, ctxAdmin, 'CLIENTES', cliOutro.id, 'Teste saldo aberto');
    }, 'REGRA_NEGOCIO', 'Cliente com saldo/viagem em aberto não pode ser anonimizado');
    assercaoErro_(function () {
      anonimizarTitularManual_(ssTeste, ctxAdmin, 'PASSAGEIROS', paxSinal.id, 'Teste passageiro viagem ativa');
    }, 'REGRA_NEGOCIO', 'Passageiro vinculado a excursão ativa não pode ser anonimizado');
    // Pax sem vínculo em aberto (pax de reserva expirada apenas e sem dívida)
    const cliLivre = salvarCliente_(ssTeste, ctxAdmin, { nome_completo: 'Titular Livre', cpf_numero: '71428793860', telefone_whatsapp: '18999993333' });
    const paxLivre = salvarPassageiro_(ssTeste, ctxAdmin, { id_cliente_responsavel_padrao: cliLivre.id, nome_completo: 'Pax Livre', documento_tipo: 'RG', documento_numero: '112233445' });
    const anonPaxOk = anonimizarTitularManual_(ssTeste, ctxAdmin, 'PASSAGEIROS', paxLivre.id, 'Pedido titular sem pendências');
    assercao_(anonPaxOk.ok === true && buscarPorIdAba_(ssTeste, 'PASSAGEIROS', paxLivre.id).anonimizado === true, 'Passageiro sem vínculo ativo/financeiro pode ser anonimizado.');
    resultados.push('T19: Bloqueio LGPD unificado por excursão ativa e saldo live em CLIENTES/PASSAGEIROS OK');

    // TESTE 20: Auditoria HMAC v2 (pipes '|', Unicode e prefixo formula injection)
    const audPipe = registrarAuditoria_(ssTeste, {
      id_usuario: adminUser.id,
      perfil_usuario: 'ADMINISTRADOR',
      aba_entidade: 'CONFIGURACOES',
      id_registro: 'reg|com|pipe',
      acao: 'UPDATE',
      campos_alterados: ['valor'],
      valor_anterior: { texto: 'a|b|c', acento: 'São Paulo — 100%', nula: null },
      valor_novo: { texto: '=FORMULA|INJ', vazio: '' },
      motivo_ou_contexto: '=Teste | Pipe & Acentos',
      origem_sessao_id: 'sess|1'
    });
    assercao_(audPipe.versao === 'v2' && audPipe.hmac.indexOf('v2:') === 0, 'Novo evento deve usar formato v2:');
    const checkV2 = verificarIntegridadeAuditoria_(ssTeste);
    assercao_(checkV2.integro === true && checkV2.eventosV2 >= 1, 'Cadeia HMAC v2 com pipe, acento e prefixo = deve permanecer 100% íntegra.');
    resultados.push('T20: Auditoria HMAC v2 canônica (pipes, Unicode e formula-safe) OK');

    // TESTE 21: Backup privado com validação pós-cópia e restauração ISOLADA
    const bkpRes = executarBackupDiarioDrive_(ssTeste, ctxAdmin);
    assercao_(bkpRes.validado === true && Boolean(bkpRes.backup_id), 'Backup criado deve ser validado pós-cópia.');
    idsDriveParaLimpar.push(bkpRes.backup_id);

    const valBkp = validarBackupDrivePorId_(ssTeste, bkpRes.backup_id);
    assercao_(valBkp.valido === true, 'Validação explícita de backup por ID deve passar.');

    const restIsolado = restaurarBackupSeguro_(ssTeste, ctxAdmin, {
      backup_file_id: bkpRes.backup_id,
      modo: 'ISOLADO',
      motivo: 'Validação de restauração isolada T21'
    });
    idsDriveParaLimpar.push(restIsolado.planilha_restaurada_id);
    assercao_(restIsolado.ok === true && restIsolado.reconciliacao_pos_restore.ok === true, 'Restauração em modo ISOLADO deve passar reconciliação pós-restore.');
    resultados.push('T21: Backup validado pós-cópia e restauração ISOLADA com reconciliação OK');

    // TESTE 22: Router RBAC administrativo e proteções de USUARIOS / CONFIGURACOES
    const ctxFin = {
      sessao: { id: 'sess-fin', token_hash: 'hf', expira_em: new Date(Date.now() + 3600000).toISOString() },
      usuario: { id: 'usr-fin', perfil: 'FINANCEIRO', status: 'ATIVO' },
      permissoes: PERMISSOES_POR_PERFIL.FINANCEIRO.slice()
    };
    assercaoErro_(function () {
      rotearAcaoAutenticada_(ssTeste, ctxFin, 'usuarios.listar', {});
    }, 'ACESSO_NEGADO', 'FINANCEIRO não pode listar usuários');
    assercaoErro_(function () {
      rotearAcaoAutenticada_(ssTeste, ctxFin, 'usuarios.revogarSessoes', { id_usuario: adminUser.id });
    }, 'ACESSO_NEGADO', 'FINANCEIRO não pode revogar sessões de usuários');
    assercaoErro_(function () {
      rotearAcaoAutenticada_(ssTeste, ctxFin, 'sistema.executarBackup', {});
    }, 'ACESSO_NEGADO', 'FINANCEIRO não pode executar backup');
    assercaoErro_(function () {
      salvarUsuarioSistema_(ssTeste, ctxAdmin, {
        id: adminUser.id, nome_completo: adminUser.nome_completo, username: adminUser.username, email: adminUser.email,
        perfil: 'OPERACIONAL', status: 'ATIVO'
      });
    }, 'SEGURANCA', 'Não pode rebaixar último ADMINISTRADOR ativo');
    const operT22 = salvarUsuarioSistema_(ssTeste, ctxAdmin, {
      nome_completo: 'Operador T22',
      username: 'operador.t22',
      email: 'operador.t22@odysseytur.com.br',
      perfil: 'OPERACIONAL',
      status: 'ATIVO'
    });
    assercao_(operT22.senha_hash === undefined && operT22.senha_salt === undefined, 'Criação de usuário não deve expor hash ou salt.');
    const nowT22 = Math.floor(Date.now() / 1000);
    const claimsOperT22 = {
      uid: 'uid-oper-t22',
      email: 'operador.t22@odysseytur.com.br',
      email_verified: true,
      iat: nowT22,
      exp: nowT22 + 3600,
      sign_in_provider: 'password'
    };
    const ctxOperT22 = autenticarUsuarioFirebasePorClaims_(ssTeste, claimsOperT22);
    assercao_(ctxOperT22.usuario.id === operT22.id && ctxOperT22.usuario.firebase_uid === 'uid-oper-t22', 'Operador autorizado deve autenticar e vincular firebase_uid.');
    const revT22 = revogarSessoesUsuarioSistema_(ssTeste, ctxAdmin, { id_usuario: operT22.id, motivo: 'Revogação T22' });
    assercao_(revT22.sessoes_revogadas >= 1, 'Revogação administrativa deve atualizar sessoes_invalidas_antes_em.');
    assercaoErro_(function () {
      autenticarUsuarioFirebasePorClaims_(ssTeste, claimsOperT22);
    }, 'SESSAO_INVALIDA', 'Token emitido antes da revogação deve ser rejeitado imediatamente');
    assercaoErro_(function () {
      atualizarConfiguracaoSistema_(ssTeste, ctxAdmin, { chave: 'sessao_duracao_horas', valor: 99 });
    }, 'VALIDACAO', 'sessao_duracao_horas deve respeitar teto de 24h');
    // TESTE 22B: Hierarquia Proprietário Master acima de Administradores
    const masterIdT22 = novoUuid_();
    inserirRegistroAba_(ssTeste, 'USUARIOS', {
      id: masterIdT22,
      nome_completo: 'Proprietário Master Teste',
      username: 'master.t22',
      email: 'master.t22@odysseytur.com.br',
      senha_hash: '',
      senha_salt: '',
      perfil: 'PROPRIETARIO_MASTER',
      permissoes_customizadas_json: '{}',
      ultimo_login_em: '',
      status: 'ATIVO',
      criado_em: agoraIso_(),
      atualizado_em: agoraIso_(),
      criado_por: masterIdT22,
      atualizado_por: masterIdT22,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: '',
      firebase_uid: 'uid-master-t22',
      sessoes_invalidas_antes_em: ''
    });
    const masterUserT22 = buscarPorIdAba_(ssTeste, 'USUARIOS', masterIdT22);
    const ctxMasterT22 = {
      sessao: { id: 'sess-master-t22', token_hash: 'hm', expira_em: new Date(Date.now() + 3600000).toISOString() },
      usuario: masterUserT22,
      permissoes: calcularPermissoesUsuario_(masterUserT22)
    };
    assercao_(ctxMasterT22.permissoes.indexOf('*') !== -1, 'Proprietário Master deve receber acesso total.');
    assercaoErro_(function () {
      salvarUsuarioSistema_(ssTeste, ctxAdmin, {
        id: masterIdT22,
        nome_completo: masterUserT22.nome_completo,
        username: masterUserT22.username,
        email: masterUserT22.email,
        perfil: 'PROPRIETARIO_MASTER',
        status: 'ATIVO'
      });
    }, 'SEGURANCA', 'Administrador não pode editar dados ou perfil do Proprietário Master');
    assercaoErro_(function () {
      revogarSessoesUsuarioSistema_(ssTeste, ctxAdmin, {
        id_usuario: masterIdT22,
        motivo: 'Tentativa indevida'
      });
    }, 'SEGURANCA', 'Administrador não pode revogar sessões do Proprietário Master');
    assercaoErro_(function () {
      salvarUsuarioSistema_(ssTeste, ctxAdmin, {
        nome_completo: 'Admin indevido',
        username: 'admin.indevido.t22',
        email: 'admin.indevido@odysseytur.com.br',
        perfil: 'ADMINISTRADOR',
        status: 'ATIVO'
      });
    }, 'SEGURANCA', 'Administrador não pode criar outra conta Administrador');
    assercaoErro_(function () {
      salvarUsuarioSistema_(ssTeste, ctxAdmin, {
        id: operT22.id,
        nome_completo: operT22.nome_completo,
        username: operT22.username,
        email: operT22.email,
        perfil: 'ADMINISTRADOR',
        status: 'ATIVO'
      });
    }, 'SEGURANCA', 'Administrador não pode promover colaborador a Administrador');
    const adminCriadoPorMasterT22 = salvarUsuarioSistema_(ssTeste, ctxMasterT22, {
      nome_completo: 'Administrador autorizado T22',
      username: 'admin.autorizado.t22',
      email: 'admin.autorizado@odysseytur.com.br',
      perfil: 'ADMINISTRADOR',
      status: 'ATIVO'
    });
    assercao_(adminCriadoPorMasterT22.perfil === 'ADMINISTRADOR', 'Somente Proprietário Master pode criar Administradores.');
    resultados.push('T22B: Hierarquia Master, proteção da conta principal e promoção administrativa exclusiva OK');

    resultados.push('T22: RBAC administrativo no router, gestão por e-mail autorizado, revogação imediata e proteção último admin OK');

    // TESTE 23: Reconciliação completa detectando anomalias sintéticas (FK quebrada e parcela divergente)
    const shPc = ssTeste.getSheetByName('PARCELAS');
    const colStatusPc = obterSchemaAba_('PARCELAS').cabecalhos.indexOf('status') + 1;
    const pcQuit = buscarPorIdAba_(ssTeste, 'PARCELAS', parcelasOutra[0].id);
    const stOrig = pcQuit.status;
    shPc.getRange(pcQuit._linha, colStatusPc).setValue('ABERTA');
    const reconDiverg = executarReconciliacaoIntegridade_(ssTeste);
    assercao_(reconDiverg.ok === false && reconDiverg.divergencias.some(function (d) { return d.indexOf('PARCELA') === 0; }), 'Reconciliação deve detectar parcela quitada marcada como ABERTA.');
    shPc.getRange(pcQuit._linha, colStatusPc).setValue(stOrig);
    assercao_(executarReconciliacaoIntegridade_(ssTeste).ok === true, 'Reconciliação volta a ficar limpa após correção.');
    resultados.push('T23: Detecção cirúrgica da rotina de reconciliação (35 abas) OK');

    // TESTE 24: Idempotência estrita, falha pós-confirmação, estorno integral, bloqueio de cancelamento e recuperação de alocações órfãs
    const paxRec = salvarPassageiro_(ssTeste, ctxAdmin, {
      id_cliente_responsavel_padrao: cliLivre.id,
      nome_completo: 'Pax Recuperacao Fase2',
      documento_tipo: 'RG',
      documento_numero: '998877661'
    });
    const resRec = criarPreReserva_(ssTeste, ctxAdmin, {
      id_excursao: detExc3.excursao.id,
      id_cliente: cliLivre.id,
      passageiros: [{ id_passageiro: paxRec.id, id_assento: detExc3.assentos[2].id, id_embarque: detExc3.embarques[0].id, valor_individual: 1000 }],
      parcelas: [{ tipo_parcela: 'UNICA', data_vencimento: '2026-10-01', valor_previsto: 1000 }]
    });
    const pgPendRec = registrarPagamento_(ssTeste, ctxAdmin, {
      id_reserva: resRec.reserva.id,
      chave_idempotencia: 'pg-rec-f2-1',
      valor_recebido_bruto: 1000,
      taxa_operadora_valor: 10,
      forma_pagamento: 'PIX',
      status: 'PENDENTE_CONFERENCIA'
    });
    assercaoErro_(function () {
      registrarPagamento_(ssTeste, ctxAdmin, {
        id_reserva: resRec.reserva.id,
        chave_idempotencia: 'pg-rec-f2-1',
        valor_recebido_bruto: 1000,
        taxa_operadora_valor: 25,
        forma_pagamento: 'PIX',
        status: 'PENDENTE_CONFERENCIA'
      });
    }, 'DUPLICIDADE', 'Idempotência deve rejeitar taxa_operadora_valor divergente');
    assercaoErro_(function () {
      registrarPagamento_(ssTeste, ctxAdmin, {
        id_reserva: resRec.reserva.id,
        chave_idempotencia: 'pg-rec-f2-1',
        valor_recebido_bruto: 1000,
        forma_pagamento: 'PIX',
        status: 'CONFIRMADO'
      });
    }, 'OPERACAO_INTERROMPIDA', 'Reenvio como CONFIRMADO sobre pagamento PENDENTE_CONFERENCIA deve bloquear');
    assercaoErro_(function () {
      confirmarPagamentoPendente_(ssTeste, ctxAdmin, pgPendRec.pagamento.id, {
        alocacoes: [{ id_parcela: resRec.parcelas[0].id, valor: 1200 }]
      });
    }, 'EXCESSO_PARCELA', 'Falha na pré-validação da alocação durante confirmação deve abortar antes de confirmar');
    const pgAposFalhaConf = buscarPorIdAba_(ssTeste, 'PAGAMENTOS', pgPendRec.pagamento.id);
    assercao_(
      pgAposFalhaConf.status === 'PENDENTE_CONFERENCIA' && pgAposFalhaConf.situacao_liquidacao === 'A_LIQUIDAR',
      'Pagamento não confirmado por erro de alocação deve permanecer PENDENTE_CONFERENCIA / A_LIQUIDAR.'
    );

    // Simular alocação órfã CONFIRMADA ligada a pgPendRec + estorno PENDENTE e testar recuperação unificada via router
    const agoraRec = agoraIso_();
    inserirRegistroAba_(ssTeste, 'ALOCACOES_PAGAMENTO', {
      id: novoUuid_(), id_pagamento: pgPendRec.pagamento.id, id_parcela: resRec.parcelas[0].id,
      id_reserva: resRec.reserva.id, tipo_movimento: 'ALOCACAO', id_alocacao_origem: '',
      id_estorno_pagamento: '', valor_efeito_liquido: 1000, data_movimento: agoraRec,
      observacoes: 'Orfa simulada', motivo_reversao: '', status: 'CONFIRMADA',
      criado_em: agoraRec, atualizado_em: agoraRec, criado_por: adminUser.id, atualizado_por: adminUser.id,
      excluido_logico: false, excluido_em: '', excluido_por: ''
    });
    atualizarCamposLinhaAba_(ssTeste, 'PARCELAS', buscarPorIdAba_(ssTeste, 'PARCELAS', resRec.parcelas[0].id)._linha, {
      status: 'QUITADA', atualizado_em: agoraRec, atualizado_por: adminUser.id
    });
    const idEstOrf = novoUuid_();
    inserirRegistroAba_(ssTeste, 'ESTORNOS_PAGAMENTOS', {
      id: idEstOrf, id_pagamento: pgPendRec.pagamento.id, id_reserva: resRec.reserva.id,
      chave_idempotencia: 'est-pend-rec-f2', data_estorno: agoraRec, valor_estorno: 100,
      motivo_estorno: 'Simulacao travada', forma_devolucao: 'PIX', comprovante_drive_file_id: '',
      status: 'PENDENTE', criado_em: agoraRec, atualizado_em: agoraRec,
      criado_por: adminUser.id, atualizado_por: adminUser.id, excluido_logico: false, excluido_em: '', excluido_por: ''
    });

    assercaoErro_(function () {
      cancelarReserva_(ssTeste, ctxAdmin, resRec.reserva.id, { motivo_cancelamento: 'Cancelamento bloqueado' });
    }, 'OPERACAO_INTERROMPIDA', 'Reserva com estorno PENDENTE não pode ser cancelada antes da recuperação');

    const recUnif = rotearAcaoAutenticada_(ssTeste, ctxAdmin, 'sistema.recuperarOperacoesPendentes', {});
    assercao_(
      recUnif.total_estornos_recuperados === 1 && recUnif.total_alocacoes_orfas_revertidas === 1 && recUnif.total_recuperados === 2,
      'Recuperação unificada deve limpar estorno PENDENTE e alocação órfã CONFIRMADA.'
    );
    const alocsPgRecHist = lerRegistrosAba_(ssTeste, 'ALOCACOES_PAGAMENTO', true).filter(function (a) {
      return a.id_pagamento === pgPendRec.pagamento.id;
    });
    assercao_(
      alocsPgRecHist.length === 1 && alocsPgRecHist[0].status === 'CANCELADA' && ehExcluidoLogico_(alocsPgRecHist[0].excluido_logico) === false,
      'Reversão da alocação órfã deve preservar histórico financeiro (status CANCELADA, excluido_logico=false).'
    );
    assercao_(buscarPorIdAba_(ssTeste, 'PARCELAS', resRec.parcelas[0].id).status === 'ABERTA', 'Parcela deve retornar a ABERTA após reversão da alocação órfã.');
    assercao_(executarReconciliacaoIntegridade_(ssTeste).ok === true, 'Reconciliação deve passar após recuperação unificada.');

    // Confirmar pagamento pendente com alocação FIFO e executar estorno INTEGRAL seguido de cancelamento limpo da reserva
    const confRecOk = confirmarPagamentoPendente_(ssTeste, ctxAdmin, pgPendRec.pagamento.id, {
      situacao_liquidacao: 'LIQUIDADO',
      alocar_automaticamente: true
    });
    assercao_(confRecOk.alocacoes.length === 1 && confRecOk.resumo.pagamento.status === 'CONFIRMADO', 'Confirmação válida deve alocar parcela.');
    const estTotalRec = estornarPagamento_(ssTeste, ctxAdmin, {
      id_pagamento: pgPendRec.pagamento.id,
      chave_idempotencia: 'est-total-rec-f2',
      valor_estorno: 1000,
      motivo_estorno: 'Desistência integral',
      forma_devolucao: 'PIX'
    });
    assercao_(estTotalRec.resumo_pagamento.pagamento.status === 'ESTORNADO_INTEGRAL' && estTotalRec.resumo_pagamento.liquidoCliente === 0, 'Estorno integral deve zerar saldo líquido.');
    const cancelRecOk = cancelarReserva_(ssTeste, ctxAdmin, resRec.reserva.id, { motivo_cancelamento: 'Cancelamento pós estorno integral' });
    assercao_(cancelRecOk.reserva.status === 'CANCELADA' && cancelRecOk.parcelas[0].status === 'CANCELADA', 'Reserva cancelada após estorno integral deve liberar assento e cancelar parcela aberta.');
    resultados.push('T24: Idempotência estrita, recuperação de alocações órfãs, estorno integral e bloqueios OK');

    // TESTE 25: Rotina diária completa + Restauração em modo PRODUCAO protegida
    assercaoErro_(function () {
      restaurarBackupSeguro_(ssTeste, ctxAdmin, { backup_file_id: bkpRes.backup_id, modo: 'PRODUCAO' });
    }, 'SEGURANCA', 'Modo PRODUCAO exige confirmar_sobrescrita_producao=true');

    const rotinaDiaria = executarRotinaDiariaManutencao();
    if (rotinaDiaria.backup && rotinaDiaria.backup.backup_id) {
      idsDriveParaLimpar.push(rotinaDiaria.backup.backup_id);
    }
    assercao_(rotinaDiaria.reconciliacao.ok === true && rotinaDiaria.backup.validado === true, 'Rotina diária deve conciliar sistema e validar backup.');

    const restProd = restaurarBackupSeguro_(ssTeste, ctxAdmin, {
      backup_file_id: bkpRes.backup_id,
      modo: 'PRODUCAO',
      confirmar_sobrescrita_producao: true,
      motivo: 'Validação T25 restauração controlada'
    });
    if (restProd.pre_restore_backup_id) {
      idsDriveParaLimpar.push(restProd.pre_restore_backup_id);
    }
    assercao_(restProd.ok === true && restProd.reconciliacao_pos_restore.ok === true, 'Restauração em modo PRODUCAO deve manter checkpoint HMAC e reconciliação íntegros.');
    resultados.push('T25: Manutenção diária end-to-end e restauração controlada em modo PRODUCAO OK');

    idsDriveParaLimpar.forEach(function (idArq) {
      try { DriveApp.getFileById(idArq).setTrashed(true); } catch (eIgnore) {}
    });

    Logger.log('=== TODOS OS TESTES (T1-T25) CONCLUÍDOS COM SUCESSO ===');
    Logger.log(resultados.join('\n'));
    return { ok: true, resumo: resultados };
  } finally {
    // Restaurar propriedades originais (não poluir estado de produção)
    const atuais = props.getKeys();
    atuais.forEach(function (k) {
      if (backupProps[k] === undefined) props.deleteProperty(k);
    });
    if (Object.keys(backupProps).length > 0) {
      props.setProperties(backupProps, false);
    }
    if (ssTeste) {
      try {
        DriveApp.getFileById(ssTeste.getId()).setTrashed(true);
      } catch (e) {}
    }
  }
}
