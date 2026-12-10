import {
  calcPercentCentavos,
  fromCentavos,
  parsePtBrNumber,
  splitCentavos,
  toCentavos,
} from '../src/lib/odyssey/money';
import { InMemoryFirestoreStore } from '../src/services/firebase/storeAdapter';
import {
  OdysseyClient,
  OdysseyServiceError,
} from '../src/services/odysseyClient';
import { parseCsvRows } from '../src/services/firebase/systemAndMigrationService';
import type { AuthUsuario } from '../src/types/odyssey';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`FALHA DE ASSERÇÃO: ${msg}`);
  }
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(
      `FALHA DE IGUALDADE (${msg}): esperado=${JSON.stringify(expected)}, obtido=${JSON.stringify(actual)}`
    );
  }
}

async function expectErrorCode(
  fn: () => Promise<unknown>,
  expectedCode: string,
  context: string
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof OdysseyServiceError && err.code === expectedCode) {
      return;
    }
    throw new Error(
      `Erro inesperado em "${context}": esperado código "${expectedCode}", recebido: ${
        err instanceof Error ? `${err.name}(${(err as { code?: string }).code || ''}): ${err.message}` : String(err)
      }`
    );
  }
  throw new Error(`Esperava erro "${expectedCode}" em "${context}", mas resolveu com sucesso.`);
}

async function runTests(): Promise<void> {
  const passed: string[] = [];
  const test = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed.push(name);
    console.log(`  ✓ ${name}`);
  };

  console.log('=== Suíte de Domínio Firebase · Odyssey Tur ===');

  await test('Matemática financeira exata em centavos inteiros', async () => {
    assertEqual(toCentavos(100.1) + toCentavos(200.2), 30030, '0.1 + 0.2 sem erro de ponto flutuante');
    assertEqual(fromCentavos(30030), 300.3, 'conversão reversa para reais');
    assertEqual(parsePtBrNumber('1.250,50'), 1250.5, 'parse pt-BR com milhar e vírgula');
    assertEqual(toCentavos(parsePtBrNumber('R$ 3.490,99')), 349099, 'parse R$ pt-BR');
    const split = splitCentavos(10000, 3);
    assertEqual(split.reduce((a, b) => a + b, 0), 10000, 'soma exata do parcelamento');
    assertEqual(split[0], 3334, 'primeira parcela absorve resto');
    assertEqual(calcPercentCentavos(10000, 30), 3000, 'percentual exato em centavos');
  });

  await test('Bootstrap exclusivo Master Owner, imutabilidade e RBAC granular', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'vinyalonso3@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);

    const me = await client.getMe();
    assert(me.usuario && me.sessao?.provedor === 'firebase', 'Master Owner autenticado via bootstrap');
    assertEqual(me.usuario.perfil, 'PROPRIETARIO_MASTER', 'Perfil Master Owner');
    assertEqual(me.usuario.permissoes.includes('*'), true, 'Permissão curinga *');

    // Imutabilidade do Master Owner
    await expectErrorCode(
      () =>
        client.salvarUsuario({
          id: me.usuario!.id,
          username: me.usuario!.username,
          nome_completo: me.usuario!.nome_completo,
          email: 'vinyalonso3@gmail.com',
          perfil: 'OPERACIONAL',
          status: 'INATIVO',
        }),
      'MASTER_PROTEGIDO',
      'Tentativa de rebaixar/desativar Master Owner'
    );

    // Criar operador de atendimento e financeiro
    const opUser = await client.salvarUsuario({
      username: 'atendente_op',
      nome_completo: 'Atendente Operacional',
      email: 'operacional@odysseytur.com.br',
      perfil: 'OPERACIONAL',
      status: 'ATIVO',
    });
    const finUser = await client.salvarUsuario({
      username: 'analista_fin',
      nome_completo: 'Analista Financeiro',
      email: 'financeiro@odysseytur.com.br',
      perfil: 'FINANCEIRO',
      status: 'ATIVO',
    });
    assertEqual(opUser.perfil, 'OPERACIONAL', 'Operador criado');
    assertEqual(finUser.perfil, 'FINANCEIRO', 'Financeiro criado');

    // Troca contexto para OPERACIONAL e valida bloqueio estrito de financeiro/auditoria
    store.setAuthContext({
      uid: 'uid-op-1',
      email: 'operacional@odysseytur.com.br',
      emailVerified: true,
    });
    const meOp = await client.getMe();
    assertEqual(meOp.usuario?.perfil, 'OPERACIONAL', 'Sessão operacional resolvida');

    await expectErrorCode(
      () => client.verificarIntegridadeAuditoria(),
      'PERMISSAO_NEGADA',
      'Operacional não acessa auditoria'
    );
    await expectErrorCode(
      () => client.obterVisaoGeralFinanceiro(),
      'PERMISSAO_NEGADA',
      'Operacional não acessa visão financeira'
    );
  });

  await test('Conflito de veículo em excursões, geração de assentos e concorrência transacional de reserva', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'vinyalonso3@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();

    const forn = await client.salvarFornecedor({
      razao_social_ou_nome: 'Viação Serra Azul Ltda',
      tipo_pessoa: 'PJ',
      documento_numero: '12345678000199',
      categoria: 'TRANSPORTE',
      telefone_principal: '11999990001',
    });

    const veic = await client.salvarVeiculo({
      id_fornecedor: forn.id,
      nome_identificacao: 'Ônibus DD 46',
      tipo_transporte: 'ONIBUS_EXECUTIVO',
      capacidade_legal_passageiros: 10,
      qtd_assentos_fisicos_passageiros: 10,
    });

    const ponto = await client.salvarPontoEmbarque({
      nome_ponto: 'Terminal Barra Funda',
      cidade: 'São Paulo',
      uf: 'SP',
    });

    const exc1 = await client.criarExcursao({
      titulo: 'Campos do Jordão Bate-Volta',
      destino: 'Campos do Jordão',
      uf_destino: 'SP',
      modalidade: 'BATE_VOLTA',
      data_saida: '2026-08-15',
      hora_saida: '06:00',
      data_retorno: '2026-08-15',
      hora_retorno: '21:00',
      id_veiculo: veic.id,
      capacidade_legal_passageiros: 10,
      qtd_base_planejada: 10,
      preco_venda_padrao: 250,
      status: 'ABERTA',
    });
    const exc1Id = exc1.excursao.id;

    // Conflito de veículo no mesmo período
    await expectErrorCode(
      () =>
        client.criarExcursao({
          titulo: 'Aparecida Sobreposta',
          destino: 'Aparecida',
          modalidade: 'BATE_VOLTA',
          data_saida: '2026-08-15',
          data_retorno: '2026-08-15',
          id_veiculo: veic.id,
          capacidade_legal_passageiros: 10,
          qtd_base_planejada: 10,
          preco_venda_padrao: 180,
          status: 'ABERTA',
        }),
      'CONFLITO_VEICULO',
      'Veículo alocado na mesma data'
    );

    const detExc = await client.detalharExcursao(exc1Id);
    assertEqual(detExc.assentos.length, 10, '10 assentos gerados automaticamente');

    // Bloqueio administrativo do assento 10
    await client.bloquearAssento({
      id_assento: detExc.assentos[9].id,
      status_configuracao: 'BLOQUEADO',
      motivo_bloqueio: 'Assento do guia',
    });

    // Clientes e passageiros
    const cli1 = await client.salvarCliente({
      nome_completo: 'Maria Titular Um',
      cpf_numero: '11122233344',
      telefone_whatsapp: '11988881111',
      email: 'maria1@teste.com',
    });
    const cli2 = await client.salvarCliente({
      nome_completo: 'João Titular Dois',
      cpf_numero: '55566677788',
      telefone_whatsapp: '11988882222',
      email: 'joao2@teste.com',
    });

    const pax1 = await client.salvarPassageiro({
      id_cliente_pessoa: cli1.id,
      nome_completo: 'Maria Titular Um',
      documento_tipo: 'RG',
      documento_numero: '123456789',
      data_nascimento: '1990-05-10',
    });
    const pax2 = await client.salvarPassageiro({
      id_cliente_pessoa: cli2.id,
      nome_completo: 'João Titular Dois',
      documento_tipo: 'RG',
      documento_numero: '987654321',
      data_nascimento: '1988-03-22',
    });

    const embarquesSaved = await client.salvarEmbarquesExcursao({
      id_excursao: exc1Id,
      itens: [
        {
          id_ponto_embarque: ponto.id,
          ordem_parada: 1,
          horario_previsto: '06:00',
        },
      ],
    });
    const idEmbarque = String((embarquesSaved.itens as Array<{ id: string }>)[0].id);
    const seat1Id = detExc.assentos[0].id;
    const seat2Id = detExc.assentos[1].id;

    // Disputa concorrente pelo MESMO assento via Promise.all
    const [rA, rB] = await Promise.allSettled([
      client.criarPreReserva({
        id_excursao: exc1Id,
        id_cliente: cli1.id,
        passageiros: [
          {
            id_passageiro: pax1.id,
            id_assento: seat1Id,
            id_embarque: idEmbarque,
          },
        ],
      }),
      client.criarPreReserva({
        id_excursao: exc1Id,
        id_cliente: cli2.id,
        passageiros: [
          {
            id_passageiro: pax2.id,
            id_assento: seat1Id,
            id_embarque: idEmbarque,
          },
        ],
      }),
    ]);

    const okCount = [rA, rB].filter((r) => r.status === 'fulfilled').length;
    const errCount = [rA, rB].filter((r) => r.status === 'rejected').length;
    assertEqual(okCount, 1, 'Exatamente 1 reserva concorrente vence o assento');
    assertEqual(errCount, 1, 'Segunda reserva concorrente é bloqueada');

    const winner =
      rA.status === 'fulfilled'
        ? (rA.value as { reserva: { id: string } })
        : (rB as PromiseFulfilledResult<{ reserva: { id: string } }>).value;

    // Reserva duplicada para o mesmo passageiro na mesma excursão deve falhar
    await expectErrorCode(
      () =>
        client.criarPreReserva({
          id_excursao: exc1Id,
          id_cliente: cli1.id,
          passageiros: [
            {
              id_passageiro: pax1.id,
              id_assento: seat2Id,
              id_embarque: idEmbarque,
            },
          ],
        }),
      'PASSAGEIRO_DUPLICADO',
      'Mesmo passageiro não pode ser reservado duas vezes na mesma excursão'
    );

    // Detalha reserva vencedora, troca de assento e check-in
    const detRes = await client.detalharReserva(winner.reserva.id);
    const rpId = String((detRes.passageiros as Array<{ id: string }>)[0].id);
    await client.trocarAssento({
      id_reserva_passageiro: rpId,
      id_novo_assento: seat2Id,
      motivo: 'Solicitação janela',
    });
    const detExcAfterSwap = await client.detalharExcursao(exc1Id);
    assertEqual(detExcAfterSwap.assentos[0].status_ocupacao, 'LIVRE', 'Assento 1 liberado após troca');
    assertEqual(
      detExcAfterSwap.assentos[1].status_ocupacao,
      'PRE_RESERVADO',
      'Assento 2 ocupado após troca'
    );

    await client.realizarCheckin({ id_reserva_passageiro: rpId, realizado: true });

    // Pagamento idempotente + estorno parcial + despesa + painel financeiro
    await client.gerarParcelas({
      id_reserva: winner.reserva.id,
      parcelas: [
        { data_vencimento: '2026-07-01', valor_previsto: 100 },
        { data_vencimento: '2026-08-01', valor_previsto: 150 },
      ],
    });

    const pag1 = await client.registrarPagamento({
      id_reserva: winner.reserva.id,
      chave_idempotencia: 'pg-idemp-1',
      valor_recebido_bruto: 250,
      forma_pagamento: 'PIX',
      alocar_automaticamente: true,
    });
    const pag1Dup = await client.registrarPagamento({
      id_reserva: winner.reserva.id,
      chave_idempotencia: 'pg-idemp-1',
      valor_recebido_bruto: 250,
      forma_pagamento: 'PIX',
    });
    assertEqual(
      Boolean((pag1Dup as { idempotente?: boolean }).idempotente),
      true,
      'Idempotência de pagamento evita duplicidade'
    );

    // Tentativa de pagamento acima do saldo deve falhar
    await expectErrorCode(
      () =>
        client.registrarPagamento({
          id_reserva: winner.reserva.id,
          chave_idempotencia: 'pg-excesso-1',
          valor_recebido_bruto: 10,
          forma_pagamento: 'PIX',
        }),
      'PAGAMENTO_EXCEDE_SALDO',
      'Bloqueia recebimento acima do saldo pendente'
    );

    // Estorno parcial de R$ 50,00
    const pagId = String((pag1.pagamento as { id: string }).id);
    await client.estornarPagamento({
      id_pagamento: pagId,
      chave_idempotencia: 'est-1',
      valor_estorno: 50,
      motivo_estorno: 'Ajuste promocional',
      forma_devolucao: 'PIX',
    });

    const desp = await client.salvarDespesa({
      id_excursao: exc1Id,
      id_fornecedor: forn.id,
      categoria: 'FRETAMENTO',
      descricao: 'Ônibus fretado Campos do Jordão',
      valor_obrigacao: 120,
    });
    await client.pagarDespesa({
      id_despesa: String((desp.despesa as { id: string }).id),
      chave_idempotencia: 'pdesp-1',
      valor_pago: 120,
      forma_pagamento: 'PIX',
    });

    const painel = await client.painelFinanceiroExcursao(exc1Id);
    assertEqual(painel.receita_bruta_paga_clientes, 250, 'Receita bruta paga conferida');
    assertEqual(painel.total_estornado, 50, 'Estorno conferido');
    assertEqual(painel.receita_liquida_estornos, 200, 'Receita líquida de estornos conferida');
    assertEqual(painel.despesas_pagas, 120, 'Despesa paga conferida');
    assertEqual(painel.fluxo_caixa_efetivo, 80, 'Fluxo de caixa efetivo = 200 - 120');

    // Mascaramento LGPD para perfil operacional vs completo para Master
    const cliMasterView = await client.listarClientes();
    assertEqual(
      cliMasterView.find((c) => c.id === cli1.id)?.cpf_numero,
      '11122233344',
      'Master Owner vê CPF completo autorizado'
    );
    store.setAuthContext({
      uid: 'uid-op-1',
      email: 'operacional@odysseytur.com.br',
      emailVerified: true,
    });
    await client.salvarUsuario; // apenas referência de tipo
    // Para testar listagem operacional criamos usuário operacional antes ou reaproveitamos
    const opStore = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'vinyalonso3@gmail.com',
      emailVerified: true,
    });
    const opClient = new OdysseyClient(opStore);
    await opClient.getMe();
    await opClient.salvarUsuario({
      username: 'op_lgpd',
      nome_completo: 'Operador LGPD',
      email: 'oplgpd@odysseytur.com.br',
      perfil: 'OPERACIONAL',
      status: 'ATIVO',
    });
    const cliOpCreated = await opClient.salvarCliente({
      nome_completo: 'Cliente Sigilo',
      cpf_numero: '99988877766',
      telefone_whatsapp: '11977776666',
    });
    opStore.setAuthContext({
      uid: 'uid-op-lgpd',
      email: 'oplgpd@odysseytur.com.br',
      emailVerified: true,
    });
    const cliListOp = await opClient.listarClientes();
    const sig = cliListOp.find((c) => c.id === cliOpCreated.id);
    assert(sig && !sig.cpf_numero, 'OPERACIONAL não recebe cpf_numero completo');
    assert(String(sig?.cpf_mascarado || '').includes('***'), 'OPERACIONAL vê apenas CPF mascarado');

    // Volta para Master e testa anonimização LGPD
    store.setAuthContext({
      uid: 'uid-master-1',
      email: 'vinyalonso3@gmail.com',
      emailVerified: true,
    });
    await client.anonimizarTitular({
      tipo_entidade: 'CLIENTES',
      id_registro: cli2.id,
      motivo: 'Solicitação titular LGPD #01',
    });
    const cli2After = await store.getDoc<{ nome_completo: string; anonimizado: boolean }>(
      'clientes',
      cli2.id
    );
    assertEqual(cli2After?.anonimizado, true, 'Titular marcado como anonimizado');
    assert(
      cli2After?.nome_completo.startsWith('TITULAR ANONIMIZADO'),
      'Nome substituído por identificador anônimo'
    );
  });

  await test('Conversão atômica de Cotação para Venda Intermediada (CRM + Financeiro)', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'vinyalonso3@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();

    const cli = await client.salvarCliente({
      nome_completo: 'Carlos Corporativo',
      cpf_numero: '32165498700',
      telefone_whatsapp: '11966665555',
    });
    const forn = await client.salvarFornecedor({
      razao_social_ou_nome: 'Operadora Atlântico',
      tipo_pessoa: 'PJ',
      categoria: 'OPERADORA',
      telefone_principal: '1133334444',
    });
    const prod = await client.salvarProduto({
      titulo: 'Pacote Maceió 5 Noites',
      destino: 'Maceió - AL',
      categoria: 'PACOTE_NACIONAL',
      preco_referencia_venda: 3200,
      custo_referencia_fornecedor: 2600,
    });
    const lead = await client.salvarLeadCrm({
      id_cliente: cli.id,
      titulo_oportunidade: 'Viagem Maceió Família',
      destino_interesse: 'Maceió',
      valor_estimado: 6400,
    });
    const cot = await client.salvarCotacao({
      id_cliente: cli.id,
      id_lead: lead.id,
      titulo: 'Proposta Maceió Outubro',
      destino: 'Maceió - AL',
      qtd_passageiros: 2,
      opcoes: [
        {
          titulo_opcao: 'Hotel Pajuçara Café',
          id_produto: prod.id,
          id_fornecedor: forn.id,
          custo_fornecedor: 5000,
          valor_venda_total: 6200,
        },
      ],
    });

    const opcaoId = cot.opcoes[0].id!;
    const venda1 = await client.converterCotacaoEmVenda({
      id_cotacao: cot.id,
      id_opcao: opcaoId,
      chave_idempotencia: 'conv-cot-1',
      desconto_valor: 200,
      passageiros_ids: [cli.id],
    });
    assertEqual(venda1.valor_venda_liquido, 6000, 'Valor líquido após desconto');
    assertEqual(venda1.comissao_agencia_valor, 1000, 'Comissão da agência calculada');

    // Repetição com mesma chave é idempotente
    const vendaDup = await client.converterCotacaoEmVenda({
      id_cotacao: cot.id,
      id_opcao: opcaoId,
      chave_idempotencia: 'conv-cot-1',
    });
    assertEqual(vendaDup.id, venda1.id, 'Mesma chave retorna mesma venda');

    // Chave diferente em cotação já convertida é bloqueada
    await expectErrorCode(
      () =>
        client.converterCotacaoEmVenda({
          id_cotacao: cot.id,
          id_opcao: opcaoId,
          chave_idempotencia: 'conv-cot-outra',
        }),
      'COTACAO_JA_CONVERTIDA',
      'Não permite converter mesma cotação duas vezes'
    );

    const lancs = await client.listarLancamentosFinanceiros({ id_origem: venda1.id });
    assertEqual(lancs.length, 2, 'Gera lançamento RECEBER cliente e PAGAR fornecedor');
  });

  await test('Integridade da cadeia SHA-256 de auditoria, detecção de fraude, reconciliação e Backup/Restore', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'vinyalonso3@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();
    await client.salvarCliente({
      nome_completo: 'Auditado Um',
      telefone_whatsapp: '11911112222',
    });

    const auditOk = await client.verificarIntegridadeAuditoria();
    assertEqual(auditOk.ok, true, 'Cadeia de auditoria íntegra');
    assert(auditOk.total_registros >= 1, 'Registros de auditoria criados');

    const backup = await client.executarBackup();
    assert(backup.total_documentos >= 2, 'Snapshot inclui coleções persistidas');

    // Dry-run de restauração válida
    const dryRestore = await client.restaurarBackup({
      backup_json: backup as unknown as Record<string, unknown>,
      modo: 'ISOLADO',
    });
    assertEqual(dryRestore.valido, true, 'Snapshot válido no modo isolado');
    assertEqual(dryRestore.restaurados, 0, 'Modo isolado não sobrescreve documentos');

    // Adulteração no backup deve falhar por checksum
    const badBackup = structuredClone(backup) as unknown as {
      checksum_sha256: string;
      colecoes: Record<string, Array<Record<string, unknown>>>;
    };
    badBackup.colecoes.clientes[0].nome_completo = 'ADULTERADO';
    await expectErrorCode(
      () =>
        client.restaurarBackup({
          backup_json: badBackup,
          modo: 'PRODUCAO',
          confirmar_sobrescrita_producao: true,
        }),
      'CHECKSUM_INVALIDO',
      'Backup adulterado rejeitado'
    );

    // Simula adulteração direta na coleção auditoria e confirma detecção
    const logs = await store.listDocs<{ id: string }>('auditoria');
    await store.updateDoc('auditoria', logs[0].id, { motivo: 'FRAUDE_MANUAL' });
    const auditBroken = await client.verificarIntegridadeAuditoria();
    assertEqual(auditBroken.ok, false, 'Detecta adulteração na trilha de auditoria');
    assert(auditBroken.inconsistencias.length >= 1, 'Lista inconsistência detectada');
  });

  await test('Importador Legado de Planilhas (JSON & CSV com Dry-Run e Idempotência)', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'vinyalonso3@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();

    const csvParsed = parseCsvRows(
      '\uFEFFid;nome_completo;cpf;telefone_whatsapp\ncli_leg_1;"Souza, Ana";123.456.789-00;(11) 95555-4444'
    );
    assertEqual(csvParsed.length, 1, 'CSV com BOM, ; e aspas parseado corretamente');
    assertEqual(csvParsed[0].nome_completo, 'Souza, Ana', 'Preserva vírgula interna entre aspas');

    // Payload com erro de validação (excursão sem data_saida)
    const badDryRun = await client.previewImportacaoPlanilhaLegada({
      jsonData: {
        abas: {
          EXCURSOES: [{ id: 'exc_bad', titulo: 'Sem Data', destino: 'RJ' }],
        },
      },
    });
    assertEqual(badDryRun.modo, 'DRY_RUN', 'Executa em modo dry-run');
    assert(badDryRun.erros.length === 1, 'Detecta erro de data_saida ausente');
    assertEqual(badDryRun.total_gravados, 0, 'Dry-run nunca grava no banco');

    // Importação real JSON + verificação de centavos e idempotência
    const validPayload = {
      jsonData: {
        abas: {
          CLIENTES: [
            {
              id: 'cli_leg_10',
              nome_completo: 'Roberto Legado',
              cpf: '444.555.666-77',
              telefone_whatsapp: '11944443333',
            },
          ],
          EXCURSOES: [
            {
              id: 'exc_leg_10',
              codigo_excursao: 'EXC-9001',
              titulo: 'Ilhabela Legado',
              destino: 'Ilhabela',
              data_saida: '20/09/2026',
              data_retorno: '21/09/2026',
              preco_venda_padrao: '1.250,50',
              capacidade_legal_passageiros: 44,
            },
          ],
          RESERVAS: [
            {
              id: 'res_leg_10',
              codigo_reserva: 'RES-9001',
              id_excursao: 'exc_leg_10',
              id_cliente_titular: 'cli_leg_10',
              valor_total: '1.250,50',
              valor_pago: '500,00',
            },
          ],
        },
      },
    };

    const previewOk = await client.previewImportacaoPlanilhaLegada(validPayload);
    assertEqual(previewOk.erros.length, 0, 'Dry-run sem erros para lote válido');
    assertEqual(previewOk.total_gravados, 0, 'Dry-run não persiste dados');

    const imported1 = await client.importarPlanilhaLegada(validPayload);
    assertEqual(imported1.modo, 'IMPORTACAO_REAL', 'Execução real confirmada');
    assert(imported1.total_gravados >= 3, 'Grava clientes, excursões e reservas');

    const excDoc = await store.getDoc<{ preco_venda_padrao_centavos: number; data_saida: string }>(
      'excursoes',
      'exc_leg_10'
    );
    assertEqual(excDoc?.preco_venda_padrao_centavos, 125050, 'Converte R$ pt-BR para centavos inteiros');
    assertEqual(excDoc?.data_saida, '2026-09-20', 'Normaliza data DD/MM/YYYY para ISO YYYY-MM-DD');

    // Reimportação idempotente
    const imported2 = await client.importarPlanilhaLegada(validPayload);
    const cliSummary = imported2.resumo_por_aba.find((r) => r.aba === 'CLIENTES');
    assertEqual(cliSummary?.novos, 0, 'Reimportação não duplica cliente existente');
    assertEqual(cliSummary?.existentes_atualizados, 1, 'Reimportação atualiza registro existente');
  });

  // Garante export de AuthUsuario usado sem aviso TS unused
  const _typeCheck: AuthUsuario | null = null;
  void _typeCheck;

  console.log(`\n${passed.length} testes de domínio Firebase concluídos com sucesso.`);
}

runTests().catch((err) => {
  console.error('\nERRO NA SUÍTE DE DOMÍNIO FIREBASE:', err);
  process.exit(1);
});
