import {
  calcularDuracaoDiasNoites,
  normalizeCidadesRoteiro,
} from '../src/lib/odyssey/excursions';
import {
  calcPercentCentavos,
  fromCentavos,
  parsePtBrNumber,
  splitCentavos,
  toCentavos,
} from '../src/lib/odyssey/money';
import { calcularViabilidadeExcursao } from '../src/lib/odyssey/pricing';
import {
  buildExcursionWhatsAppMessage,
  buildWhatsAppShareUrl,
} from '../src/lib/odyssey/whatsappMessage';
import { InMemoryFirestoreStore, type OdysseyStoreTransaction } from '../src/services/firebase/storeAdapter';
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

class FailingAuxiliaryWriteStore extends InMemoryFirestoreStore {
  async runTransaction<T>(
    fn: (tx: OdysseyStoreTransaction) => Promise<T>
  ): Promise<T> {
    return super.runTransaction((tx) =>
      fn({
        ...tx,
        setDoc: async (collectionName, id, data) => {
          if (collectionName === 'excursao_servicos') {
            throw new Error('Falha simulada ao gravar serviço auxiliar.');
          }
          await tx.setDoc(collectionName, id, data);
        },
      })
    );
  }
}

async function runTests(): Promise<void> {
  const passed: string[] = [];
  const test = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed.push(name);
    console.log(`  ✓ ${name}`);
  };

  console.log('=== Suíte de Domínio Firebase · Odyssey Tur ===');

  await test('Validação de datas, sinal e itens auxiliares da excursão', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-excursion-validation',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();
    const base = {
      titulo: 'Excursão de validação',
      destino: 'Destino de Teste',
      data_saida: '2026-10-10',
      data_retorno: '2026-10-11',
      id_veiculo: 'veiculo-nao-consultado',
      qtd_base_planejada: 10,
      preco_venda_padrao: 100,
    };

    await expectErrorCode(
      () => client.criarExcursao({ ...base, data_saida: '2026-02-30' }),
      'VALIDACAO_DATA',
      'Data inexistente é rejeitada'
    );
    await expectErrorCode(
      () => client.criarExcursao({ ...base, sinal_minimo_percentual: 101 }),
      'VALIDACAO_SINAL',
      'Percentual de sinal acima de 100 é rejeitado'
    );
    await expectErrorCode(
      () => client.criarExcursao({
        ...base,
        servicos: [{ nome_item: 'Serviço inválido', valor_opcional_referencia: -1 }],
      }),
      'VALIDACAO_SERVICO',
      'Valor negativo de serviço auxiliar é rejeitado'
    );
  });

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

  await test('Paginação completa de consultas acima do limite de 500 registros', async () => {
    const store = new InMemoryFirestoreStore();
    for (let i = 0; i < 1125; i++) {
      await store.setDoc('registros_paginados', 'registro_' + String(i).padStart(4, '0'), {
        grupo: i % 2 === 0 ? 'EXCURSAO_A' : 'EXCURSAO_B',
        indice: i,
      });
    }
    const rows = await store.listDocsAll<{ id: string; grupo: string }>('registros_paginados', {
      filters: [{ field: 'grupo', op: '==', value: 'EXCURSAO_A' }],
    });
    assertEqual(rows.length, 563, 'Todas as páginas filtradas são recuperadas sem truncamento');
  });

  await test('Bootstrap técnico e acesso integral aos sócios autorizados', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);

    const me = await client.getMe();
    assert(me.usuario && me.sessao?.provedor === 'firebase', 'Master Owner autenticado via bootstrap');
    assertEqual(me.usuario.perfil, 'ADMINISTRADOR', 'Perfil único de acesso completo');
    assertEqual(me.usuario.permissoes.includes('*'), true, 'Permissão curinga *');

    // O perfil legado Master é normalizado para o nível único de acesso completo.
    const normalizedOwner = await client.salvarUsuario({
      id: me.usuario!.id,
      username: me.usuario!.username,
      nome_completo: me.usuario!.nome_completo,
      email: 'odysseyturpp@gmail.com',
      perfil: 'OPERACIONAL',
      status: 'ATIVO',
    });
    assertEqual(normalizedOwner.perfil, 'ADMINISTRADOR', 'UI apresenta acesso integral ao proprietário');
    const ownerStored = await store.getDoc<{ perfil: string }>('usuarios', me.usuario!.id);
    assertEqual(ownerStored?.perfil, 'PROPRIETARIO_MASTER', 'Banco preserva identidade proprietária');

    // Criar sócios com acesso integral
    const opUser = await client.salvarUsuario({
      username: 'atendente_op',
      nome_completo: 'Atendente Operacional',
      email: 'operacional@odysseytur.com.br',
      perfil: 'SOCIO',
      status: 'ATIVO',
    });
    const finUser = await client.salvarUsuario({
      username: 'analista_fin',
      nome_completo: 'Analista Financeiro',
      email: 'financeiro@odysseytur.com.br',
      perfil: 'SOCIO',
      status: 'ATIVO',
    });
    assertEqual(opUser.perfil, 'ADMINISTRADOR', 'UI apresenta acesso integral ao sócio');
    assertEqual(finUser.perfil, 'ADMINISTRADOR', 'UI apresenta acesso integral ao segundo sócio');
    const partnerStored = await store.getDoc<{ perfil: string }>('usuarios', opUser.id);
    assertEqual(partnerStored?.perfil, 'SOCIO', 'Banco registra sócio sem perfil operacional legado');

    // Troca contexto para usuário legado OPERACIONAL e valida acesso completo
    store.setAuthContext({
      uid: 'uid-op-1',
      email: 'operacional@odysseytur.com.br',
      emailVerified: true,
    });
    const meOp = await client.getMe();
    assertEqual(meOp.usuario?.perfil, 'ADMINISTRADOR', 'Sessão recebe perfil único');

    await client.verificarIntegridadeAuditoria();
    await client.obterVisaoGeralFinanceiro();
  });

  await test('Trava sistema_bootstrap/master_lock, anti-duplicidade, anti-escalação e logout/relogin', async () => {
    const store = new InMemoryFirestoreStore(null);
    const client = new OdysseyClient(store);

    // 1. E-mail não verificado bloqueado
    store.setAuthContext({
      uid: 'uid-master-unverified',
      email: 'odysseyturpp@gmail.com',
      emailVerified: false,
    });
    await expectErrorCode(
      () => client.getMe(),
      'AUTH_EMAIL_NAO_VERIFICADO',
      'E-mail master não verificado não pode fazer bootstrap'
    );

    // 2. Outro e-mail não autorizado não pode reivindicar bootstrap master
    store.setAuthContext({
      uid: 'uid-intruso',
      email: 'intruso@gmail.com',
      emailVerified: true,
    });
    await expectErrorCode(
      () => client.getMe(),
      'AUTH_NAO_AUTORIZADO',
      'Outro e-mail não pode reivindicar perfil master'
    );
    assertEqual(
      await store.getDoc('sistema_bootstrap', 'master_lock'),
      null,
      'Trava master_lock não é criada por e-mail intruso'
    );

    // 3. Disputa concorrente inicial: master oficial odysseyturpp@gmail.com vs segundo UID falso
    store.setAuthContext({
      uid: 'uid-master-real',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    const me1 = await client.getMe({ registrar_login: true });
    assertEqual(me1.usuario?.perfil, 'ADMINISTRADOR', 'Primeiro acesso recebe acesso completo');

    const lockDoc = await store.getDoc<{ master_uid: string; master_email: string; master_user_id: string }>(
      'sistema_bootstrap',
      'master_lock'
    );
    assert(lockDoc !== null, 'Documento sistema_bootstrap/master_lock criado');
    assertEqual(lockDoc?.master_uid, 'uid-master-real', 'Trava vinculada ao UID real');
    assertEqual(lockDoc?.master_email, 'odysseyturpp@gmail.com', 'Trava vinculada ao e-mail oficial');

    // 4. Segundo UID tentando usar o mesmo e-mail após trava criada é bloqueado
    store.setAuthContext({
      uid: 'uid-master-impostor-2',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    await expectErrorCode(
      () => client.getMe(),
      'MASTER_JA_INICIALIZADO',
      'Segundo UID não pode sequestrar perfil master após lock'
    );

    // 5. Tentativas concorrentes com Promise.allSettled após trava já criada
    const [c1, c2] = await Promise.allSettled([client.getMe(), client.getMe()]);
    assertEqual(c1.status, 'rejected', 'Concorrente UID impostor 1 rejeitado');
    assertEqual(c2.status, 'rejected', 'Concorrente UID impostor 2 rejeitado');

    // 6. Logout e novo login com a conta oficial autorizada persistem normalmente
    store.setAuthContext({
      uid: 'uid-master-real',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
      usuario: me1.usuario,
    });
    const out = await client.logout({ motivo: 'Teste logout' });
    assertEqual(out.ok, true, 'Logout executado');

    store.setAuthContext({
      uid: 'uid-master-real',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    const relogin = await client.getMe({ registrar_login: true });
    assertEqual(relogin.usuario?.id, me1.usuario?.id, 'Re-login resolve o mesmo usuário master');
    assertEqual(relogin.usuario?.perfil, 'ADMINISTRADOR', 'Re-login mantém acesso completo');

    // 7. Só a conta proprietária administra a lista de sócios.
    // Os sócios ativos mantêm acesso integral aos módulos, mas não podem
    // promover a própria conta nem cadastrar terceiros.
    const opUser = await client.salvarUsuario({
      username: 'op_padrao',
      nome_completo: 'Sócio Operacional',
      email: 'op2@odysseytur.com.br',
      perfil: 'SOCIO',
      status: 'ATIVO',
    });

    store.setAuthContext({
      uid: 'uid-op-padrao',
      email: 'op2@odysseytur.com.br',
      emailVerified: true,
    });
    await client.getMe();
    await expectErrorCode(
      () => client.salvarUsuario({
        id: opUser.id,
        username: opUser.username,
        nome_completo: opUser.nome_completo,
        email: opUser.email,
        perfil: 'PROPRIETARIO_MASTER',
        status: 'ATIVO',
      }),
      'ACESSO_RESTRITO',
      'Sócio não pode conceder acesso nem se promover a proprietário'
    );
  });

  await test('Atualizações parciais sem sobrescrever createdAt e fluxo OPERACIONAL criar/cancelar reserva', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-crud',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();

    await client.salvarUsuario({
      username: 'op_reservas',
      nome_completo: 'Operador Reservas',
      email: 'opreservas@odysseytur.com.br',
      perfil: 'OPERACIONAL',
      status: 'ATIVO',
    });

    const cli = await client.salvarCliente({
      nome_completo: 'Luciana Atualiza',
      cpf_numero: '12312312300',
      telefone_whatsapp: '18999990000',
    });
    const cliBefore = await store.getDoc<{ createdAt: string }>('clientes', cli.id);
    const cliUpdated = await client.salvarCliente({
      id: cli.id,
      nome_completo: 'Luciana Atualizada',
      telefone_whatsapp: '18999991111',
    });
    const cliAfter = await store.getDoc<{ createdAt: string }>('clientes', cliUpdated.id);
    assertEqual(cliAfter?.createdAt, cliBefore?.createdAt, 'Update de cliente preserva createdAt');

    const prod = await client.salvarProduto({
      titulo: 'Pacote Bonito',
      destino: 'Bonito',
      uf_destino: 'MS',
      categoria: 'PACOTE_NACIONAL',
      preco_referencia_venda: 2200,
    });
    const prodBefore = await store.getDoc<{ createdAt: string }>('produtos', prod.id);
    await client.salvarProduto({
      id: prod.id,
      titulo: 'Pacote Bonito Premium',
      destino: 'Bonito',
      uf_destino: 'MS',
      categoria: 'PACOTE_NACIONAL',
      preco_referencia_venda: 2400,
    });
    const prodAfter = await store.getDoc<{ createdAt: string }>('produtos', prod.id);
    assertEqual(prodAfter?.createdAt, prodBefore?.createdAt, 'Update de produto preserva createdAt');

    const lead = await client.salvarLeadCrm({
      id_cliente: cli.id,
      titulo_oportunidade: 'Bonito Julho',
      destino_interesse: 'Bonito - MS',
      valor_estimado: 4800,
    });
    const leadBefore = await store.getDoc<{ createdAt: string }>('crm_leads', lead.id);
    await client.salvarLeadCrm({
      id: lead.id,
      id_cliente: cli.id,
      titulo_oportunidade: 'Bonito Julho VIP',
      etapa_funil: 'QUALIFICADO',
    });
    const leadAfter = await store.getDoc<{ createdAt: string }>('crm_leads', lead.id);
    assertEqual(leadAfter?.createdAt, leadBefore?.createdAt, 'Update de lead preserva createdAt');

    const forn = await client.salvarFornecedor({
      razao_social_ou_nome: 'Viação Pantanal',
      tipo_pessoa: 'PJ',
      categoria: 'TRANSPORTE',
      telefone_principal: '1832221111',
    });
    const veic = await client.salvarVeiculo({
      id_fornecedor: forn.id,
      nome_identificacao: 'Micro 24',
      tipo_transporte: 'MICRO_ONIBUS',
      capacidade_legal_passageiros: 24,
      qtd_assentos_fisicos_passageiros: 24,
    });
    const ponto = await client.salvarPontoEmbarque({
      nome_ponto: 'Parque do Povo',
      cidade: 'Presidente Prudente',
      uf: 'SP',
    });
    const exc = await client.criarExcursao({
      titulo: 'Bonito Feriado',
      destino: 'Bonito',
      uf_destino: 'MS',
      modalidade: 'PERSONALIZADA',
      data_saida: '2026-09-04',
      data_retorno: '2026-09-08',
      id_veiculo: veic.id,
      capacidade_legal_passageiros: 24,
      qtd_base_planejada: 20,
      preco_venda_padrao: 1800,
      status: 'ABERTA',
      embarques: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '06:00' }],
      roteiro: [{ dia_numero: 1, titulo_atividade: 'Chegada', descricao_detalhada: 'Roteiro inicial' }],
      servicos: [{ categoria_servico: 'INGRESSO', nome_item: 'Ingresso do parque', esta_incluido: true, valor_opcional_referencia: 0 }],
      chave_idempotencia: 'odyssey-atomic-excursion-test',
    });
    const atomicDetail = await client.detalharExcursao(exc.excursao.id);
    assertEqual(atomicDetail.embarques.length, 1, 'Criação grava embarques na transação principal');
    assertEqual(atomicDetail.roteiro.length, 1, 'Criação grava roteiro na transação principal');
    assertEqual(atomicDetail.servicos.length, 1, 'Criação grava serviços na transação principal');
    const retryPayload = {
      titulo: 'Bonito Feriado',
      destino: 'Bonito',
      uf_destino: 'MS',
      modalidade: 'PERSONALIZADA',
      data_saida: '2026-09-04',
      data_retorno: '2026-09-08',
      id_veiculo: veic.id,
      capacidade_legal_passageiros: 24,
      qtd_base_planejada: 20,
      preco_venda_padrao: 1800,
      status: 'ABERTA' as const,
      embarques: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '06:00' }],
      roteiro: [{ dia_numero: 1, titulo_atividade: 'Chegada', descricao_detalhada: 'Roteiro inicial' }],
      servicos: [{ categoria_servico: 'INGRESSO', nome_item: 'Ingresso do parque', esta_incluido: true, valor_opcional_referencia: 0 }],
      chave_idempotencia: 'odyssey-atomic-excursion-test',
    };
    const retryExc = await client.criarExcursao(retryPayload);
    assertEqual(retryExc.excursao.id, exc.excursao.id, 'Chave idempotente reutiliza a mesma excursão');
    assertEqual(Boolean((retryExc as unknown as { idempotente?: boolean }).idempotente), true, 'Retentativa de criação é identificada como idempotente');
    await expectErrorCode(
      () => client.criarExcursao({ ...retryPayload, titulo: 'Payload diferente' }),
      'IDEMPOTENCIA_CONFLITO',
      'Reutilização da chave com dados diferentes é rejeitada'
    );
    const embSaved = await client.salvarEmbarquesExcursao({
      id_excursao: exc.excursao.id,
      itens: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_previsto: '06:00' }],
    });
    const embId = String((embSaved.itens as Array<{ id: string }>)[0].id);
    const det = await client.detalharExcursao(exc.excursao.id);
    const pax = await client.salvarPassageiro({
      id_cliente_pessoa: cli.id,
      nome_completo: 'Luciana Atualizada',
      documento_tipo: 'RG',
      documento_numero: '445556667',
      data_nascimento: '1991-01-10',
    });

    // Troca para perfil OPERACIONAL e cria + cancela pré-reserva
    store.setAuthContext({
      uid: 'uid-op-reservas',
      email: 'opreservas@odysseytur.com.br',
      emailVerified: true,
    });
    await client.getMe();
    const res = await client.criarPreReserva({
      id_excursao: exc.excursao.id,
      id_cliente: cli.id,
      passageiros: [{ id_passageiro: pax.id, id_assento: det.assentos[0].id, id_embarque: embId }],
    });
    const resId = String((res.reserva as { id: string }).id);
    const cancelled = await client.cancelarReserva({
      id_reserva: resId,
      motivo_cancelamento: 'Desistência do cliente',
      regra_cancelamento_aplicada: 'ISENTO_TOTAL',
    });
    assertEqual(
      (cancelled.reserva as { status_reserva: string }).status_reserva,
      'CANCELADA',
      'OPERACIONAL cancela pré-reserva sem bloqueio'
    );
  });

  await test('Conflito de veículo em excursões, geração de assentos e concorrência transacional de reserva', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'odysseyturpp@gmail.com',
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

    await expectErrorCode(
      () => client.criarExcursao({
        titulo: 'Capacidade acima dos assentos',
        destino: 'Aparecida',
        modalidade: 'BATE_VOLTA',
        data_saida: '2026-08-17',
        data_retorno: '2026-08-17',
        id_veiculo: veic.id,
        capacidade_legal_passageiros: 11,
        qtd_base_planejada: 11,
        preco_venda_padrao: 180,
        status: 'ABERTA',
      }),
      'VALIDACAO_CAPACIDADE',
      'Impede capacidade econômica acima dos assentos físicos'
    );
    await expectErrorCode(
      () => client.atualizarExcursao({
        id_excursao: exc1Id,
        id_veiculo: 'veiculo-diferente',
      }),
      'TROCA_VEICULO_NAO_SUPORTADA',
      'Impede trocar veículo sem reconstruir o mapa de assentos'
    );
    await expectErrorCode(
      () => client.atualizarExcursao({
        id_excursao: exc1Id,
        data_saida: '2026-02-30',
        data_retorno: '2026-03-01',
      }),
      'VALIDACAO_DATA',
      'Impede editar excursão com data de saída inexistente'
    );
    await expectErrorCode(
      () => client.atualizarExcursao({
        id_excursao: exc1Id,
        data_saida: '2026-08-14',
        data_retorno: '2026-02-30',
      }),
      'VALIDACAO_DATA',
      'Impede editar excursão com data de retorno inexistente'
    );
    await expectErrorCode(
      () => client.atualizarExcursao({
        id_excursao: exc1Id,
        data_limite_quitacao: '2026-02-30',
      }),
      'VALIDACAO_DATA',
      'Impede editar excursão com data limite de quitação inexistente'
    );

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

    const vehicleRace = await Promise.allSettled([
      client.criarExcursao({
        titulo: 'Disputa veículo A', destino: 'Ubatuba', modalidade: 'BATE_VOLTA',
        data_saida: '2026-08-20', data_retorno: '2026-08-20', id_veiculo: veic.id,
        capacidade_legal_passageiros: 10, qtd_base_planejada: 10, preco_venda_padrao: 120, status: 'ABERTA',
      }),
      client.criarExcursao({
        titulo: 'Disputa veículo B', destino: 'Ubatuba', modalidade: 'BATE_VOLTA',
        data_saida: '2026-08-20', data_retorno: '2026-08-20', id_veiculo: veic.id,
        capacidade_legal_passageiros: 10, qtd_base_planejada: 10, preco_venda_padrao: 120, status: 'ABERTA',
      }),
    ]);
    assertEqual(vehicleRace.filter((r) => r.status === 'fulfilled').length, 1, 'Apenas uma criação concorrente aloca o mesmo veículo no período');
    assertEqual(vehicleRace.filter((r) => r.status === 'rejected').length, 1, 'A segunda criação concorrente detecta a alocação já gravada no veículo');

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

    // Duas vendas em assentos diferentes disputam a última vaga legal.
    const capacityExc = await client.criarExcursao({
      titulo: 'Teste concorrência capacidade legal',
      destino: 'Santos',
      modalidade: 'BATE_VOLTA',
      data_saida: '2026-08-18',
      data_retorno: '2026-08-18',
      id_veiculo: veic.id,
      capacidade_legal_passageiros: 1,
      qtd_base_planejada: 1,
      preco_venda_padrao: 100,
      status: 'ABERTA',
    });
    const capacityDetail = await client.detalharExcursao(capacityExc.excursao.id);
    const capacityBoarding = await client.salvarEmbarquesExcursao({
      id_excursao: capacityExc.excursao.id,
      itens: [{ id_ponto_embarque: ponto.id, ordem_parada: 1, horario_previsto: '06:00' }],
    });
    const capacityBoardingId = String((capacityBoarding.itens as Array<{ id: string }>)[0].id);
    const capacityAttempts = await Promise.allSettled([
      client.criarPreReserva({
        id_excursao: capacityExc.excursao.id,
        id_cliente: cli1.id,
        passageiros: [{ id_passageiro: pax1.id, id_assento: capacityDetail.assentos[0].id, id_embarque: capacityBoardingId }],
      }),
      client.criarPreReserva({
        id_excursao: capacityExc.excursao.id,
        id_cliente: cli2.id,
        passageiros: [{ id_passageiro: pax2.id, id_assento: capacityDetail.assentos[1].id, id_embarque: capacityBoardingId }],
      }),
    ]);
    assertEqual(capacityAttempts.filter((r) => r.status === 'fulfilled').length, 1, 'Só uma reserva vence a última vaga legal mesmo com assentos distintos');
    assertEqual(capacityAttempts.filter((r) => r.status === 'rejected').length, 1, 'A segunda reserva concorrente respeita o contador atômico de capacidade');

    const cliColo = await client.salvarCliente({
      nome_completo: 'Criança de colo',
      cpf_numero: '77788899900',
      telefone_whatsapp: '11988883333',
    });
    const paxColo = await client.salvarPassageiro({
      id_cliente_pessoa: cliColo.id,
      nome_completo: 'Criança de colo',
      documento_tipo: 'CERTIDAO_NASCIMENTO',
      data_nascimento: '2025-01-01',
    });
    const lapChildReservation = await client.criarPreReserva({
      id_excursao: capacityExc.excursao.id,
      id_cliente: cliColo.id,
      passageiros: [{
        id_passageiro: paxColo.id,
        id_embarque: capacityBoardingId,
        categoria_tarifa: 'CRIANCA_COLO',
        ocupa_assento: false,
        conta_capacidade_legal: false,
        gera_custo_variavel: false,
        valor_individual: 0,
      }],
    });
    assert(Boolean((lapChildReservation as { reserva?: { id?: string } }).reserva?.id), 'Criança de colo sem assento pode ser registrada sem consumir capacidade legal quando marcada como isenta');

    const capacityWinnerIndex = capacityAttempts.findIndex((r) => r.status === 'fulfilled');
    const capacityWinner = (capacityAttempts[capacityWinnerIndex] as PromiseFulfilledResult<{ reserva: { id: string } }>).value;
    await client.cancelarReserva({
      id_reserva: capacityWinner.reserva.id,
      motivo_cancelamento: 'Teste de liberação da capacidade legal',
      regra_cancelamento_aplicada: 'ISENTO_TOTAL',
    });
    const remainingPassenger = capacityWinnerIndex === 0 ? pax2 : pax1;
    const remainingClient = capacityWinnerIndex === 0 ? cli2 : cli1;
    const remainingSeat = capacityWinnerIndex === 0 ? capacityDetail.assentos[1].id : capacityDetail.assentos[0].id;
    const afterCancelReservation = await client.criarPreReserva({
      id_excursao: capacityExc.excursao.id,
      id_cliente: remainingClient.id,
      passageiros: [{ id_passageiro: remainingPassenger.id, id_assento: remainingSeat, id_embarque: capacityBoardingId }],
    });
    assert(Boolean((afterCancelReservation as { reserva?: { id?: string } }).reserva?.id), 'Cancelar reserva libera contador atômico de capacidade legal');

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
    await expectErrorCode(
      () => client.registrarPagamento({
        id_reserva: winner.reserva.id,
        chave_idempotencia: 'pg-idemp-1',
        valor_recebido_bruto: 249,
        forma_pagamento: 'PIX',
      }),
      'CHAVE_IDEMPOTENCIA_REUTILIZADA',
      'Rejeita reutilizar chave de pagamento com valor diferente'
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
    const estornoPayload = {
      id_pagamento: pagId,
      chave_idempotencia: 'est-1',
      valor_estorno: 50,
      motivo_estorno: 'Ajuste promocional',
      forma_devolucao: 'PIX',
    };
    await client.estornarPagamento(estornoPayload);
    const estornoDuplicado = await client.estornarPagamento(estornoPayload);
    assertEqual(
      Boolean((estornoDuplicado as { idempotente?: boolean }).idempotente),
      true,
      'Repetição do mesmo estorno não duplica devolução'
    );
    await expectErrorCode(
      () => client.estornarPagamento({ ...estornoPayload, valor_estorno: 51 }),
      'CHAVE_IDEMPOTENCIA_REUTILIZADA',
      'Reutilização da chave de estorno com valor diferente é rejeitada'
    );
    await expectErrorCode(
      () => client.estornarPagamento({
        id_pagamento: pagId,
        chave_idempotencia: 'est-excesso-1',
        valor_estorno: 201,
        motivo_estorno: 'Tentativa acima do saldo estornável',
        forma_devolucao: 'PIX',
      }),
      'ESTORNO_EXCEDE_PAGAMENTO',
      'Estorno acumulado não pode exceder o pagamento'
    );

    const concorrentesEstorno = await Promise.allSettled([
      client.estornarPagamento({
        id_pagamento: pagId,
        chave_idempotencia: 'est-concorrente-a',
        valor_estorno: 125,
        motivo_estorno: 'Estorno concorrente A',
        forma_devolucao: 'PIX',
      }),
      client.estornarPagamento({
        id_pagamento: pagId,
        chave_idempotencia: 'est-concorrente-b',
        valor_estorno: 125,
        motivo_estorno: 'Estorno concorrente B',
        forma_devolucao: 'PIX',
      }),
    ]);
    assertEqual(
      concorrentesEstorno.filter((result) => result.status === 'fulfilled').length,
      1,
      'Somente um estorno concorrente que excederia o saldo pode ser concluído'
    );
    const estornoRejeitado = concorrentesEstorno.find((result) => result.status === 'rejected');
    assert(estornoRejeitado?.status === 'rejected', 'A segunda tentativa concorrente é rejeitada');
    assertEqual(
      (estornoRejeitado.reason as { code?: string }).code,
      'ESTORNO_EXCEDE_PAGAMENTO',
      'A tentativa concorrente rejeitada recebe o código de limite acumulado'
    );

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
    const pagamentoDespDup = await client.pagarDespesa({
      id_despesa: String((desp.despesa as { id: string }).id),
      chave_idempotencia: 'pdesp-1',
      valor_pago: 120,
      forma_pagamento: 'PIX',
    });
    assertEqual(
      Boolean((pagamentoDespDup as { idempotente?: boolean }).idempotente),
      true,
      'Idempotência de pagamento de despesa evita duplicidade'
    );
    await expectErrorCode(
      () => client.pagarDespesa({
        id_despesa: String((desp.despesa as { id: string }).id),
        chave_idempotencia: 'pdesp-1',
        valor_pago: 119,
        forma_pagamento: 'PIX',
      }),
      'CHAVE_IDEMPOTENCIA_REUTILIZADA',
      'Rejeita reutilizar chave de despesa com valor diferente'
    );
    await expectErrorCode(
      () => client.salvarDespesa({
        id: String((desp.despesa as { id: string }).id),
        id_excursao: exc1Id,
        id_fornecedor: forn.id,
        categoria: 'FRETAMENTO',
        descricao: 'Redução inválida após pagamento',
        valor_obrigacao: 100,
      }),
      'VALOR_INFERIOR_AO_PAGO',
      'Impede reduzir obrigação abaixo do total já pago'
    );

    const custoPlanejado = await client.salvarCustoExcursao({
      id_excursao: exc1Id,
      categoria: 'TRANSPORTE',
      grupo_categoria: 'TRANSPORTE',
      descricao: 'Fretamento planejado',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 500,
      valor_realizado: 450,
    });
    await client.salvarCustoExcursao({
      id_excursao: exc1Id,
      categoria: 'EQUIPE',
      grupo_categoria: 'MOTORISTA_EQUIPE',
      descricao: 'Alimentação da equipe',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 200,
      valor_realizado: 180,
    });
    await client.salvarDespesa({
      id_excursao: exc1Id,
      id_custo_planejado: String((custoPlanejado.custo as { id: string }).id),
      categoria: 'TRANSPORTE',
      descricao: 'Valor final do fretamento',
      valor_obrigacao: 470,
    });

    const painel = await client.painelFinanceiroExcursao(exc1Id);
    assertEqual(painel.receita_bruta_paga_clientes, 250, 'Receita bruta paga conferida');
    assertEqual(painel.total_estornado, 175, 'Estornos parciais e concorrentes são conciliados');
    assertEqual(painel.receita_liquida_estornos, 75, 'Receita líquida após estornos parciais e concorrentes');
    assertEqual(painel.despesas_pagas, 120, 'Despesa paga conferida');
    assertEqual(painel.despesas_incorridas, 590, 'Despesas registradas incluem itens vinculados e avulsos');
    assertEqual(painel.custos_realizados, 770, 'Custo realizado soma despesas e custos sem despesa vinculada, sem duplicar vínculo');
    assertEqual(painel.custo_final_projetado, 770, 'Custo final projetado considera o realizado consolidado');
    assertEqual(painel.fluxo_caixa_efetivo, -45, 'Fluxo de caixa efetivo = 75 - 120');

    const reservaCancelada = await client.cancelarReserva({
      id_reserva: winner.reserva.id,
      motivo_cancelamento: 'Cancelamento após pagamento parcial e estornos',
      regra_cancelamento_aplicada: 'MULTA_FIXA',
      valor_multa_retida: 50,
    });
    const reservaCanceladaDoc = reservaCancelada.reserva as {
      valor_pago_centavos: number;
      saldo_pendente_centavos: number;
      valor_devolucao_pendente_centavos: number;
      status_financeiro: string;
    };
    assertEqual(reservaCanceladaDoc.valor_pago_centavos, 7500, 'Cancelamento preserva o valor líquido já pago');
    assertEqual(reservaCanceladaDoc.saldo_pendente_centavos, 0, 'Multa já está coberta pelo valor recebido');
    assertEqual(reservaCanceladaDoc.valor_devolucao_pendente_centavos, 2500, 'Diferença acima da multa vira devolução pendente');
    assertEqual(reservaCanceladaDoc.status_financeiro, 'DEVOLUCAO_PENDENTE', 'Reserva sinaliza devolução pendente');
    const parcelasCanceladas = await store.listDocsAll<{ status_parcela: string }>('parcelas', { filters: [{ field: 'id_origem', op: '==', value: winner.reserva.id }] });
    assertEqual(parcelasCanceladas.every((parcela) => parcela.status_parcela === 'CANCELADA'), true, 'Parcelas antigas são encerradas junto da reserva');

    await client.estornarPagamento({
      id_pagamento: pagId,
      chave_idempotencia: 'est-cancel-refund',
      valor_estorno: 25,
      motivo_estorno: 'Devolução do excedente após cancelamento',
      forma_devolucao: 'PIX',
    });
    const reservaAposDevolucao = await client.detalharReserva(winner.reserva.id);
    const reservaAposDevolucaoDoc = reservaAposDevolucao.reserva as {
      valor_pago_centavos: number;
      saldo_pendente_centavos: number;
      valor_devolucao_pendente_centavos: number;
      status_financeiro: string;
    };
    assertEqual(reservaAposDevolucaoDoc.valor_pago_centavos, 5000, 'Devolução preserva somente o valor da multa');
    assertEqual(reservaAposDevolucaoDoc.valor_devolucao_pendente_centavos, 0, 'Devolução pendente é liquidada');
    assertEqual(reservaAposDevolucaoDoc.status_financeiro, 'QUITADA', 'Multa retida fica financeiramente quitada');
    await expectErrorCode(
      () => client.estornarPagamento({
        id_pagamento: pagId,
        chave_idempotencia: 'est-cancel-excess',
        valor_estorno: 1,
        motivo_estorno: 'Tentativa de devolver multa retida',
        forma_devolucao: 'PIX',
      }),
      'ESTORNO_EXCEDE_DEVOLUCAO_PENDENTE',
      'Não permite devolver o valor retido como multa'
    );

    const stagedCost = await client.salvarCustoExcursao({
      id_excursao: exc1Id,
      categoria: 'HOSPEDAGEM',
      grupo_categoria: 'PERNOITE_ALIMENTACAO_EQUIPE',
      descricao: 'Hospedagem prevista da equipe',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 50,
      etapa_custo: 'PREVISTO',
    });
    const stagedCostId = String((stagedCost.custo as { id: string }).id);
    const contractedCost = await client.salvarCustoExcursao({
      id: stagedCostId,
      id_excursao: exc1Id,
      categoria: 'HOSPEDAGEM',
      grupo_categoria: 'PERNOITE_ALIMENTACAO_EQUIPE',
      descricao: 'Hospedagem contratada da equipe',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 50,
      valor_contratado: 45,
      etapa_custo: 'CONTRATADO',
    });
    assertEqual((contractedCost.custo as { etapa_custo: string }).etapa_custo, 'CONTRATADO', 'Custo avança para contratado com valor formalizado');
    await expectErrorCode(
      () => client.salvarCustoExcursao({
        id: stagedCostId, id_excursao: exc1Id, categoria: 'HOSPEDAGEM',
        grupo_categoria: 'PERNOITE_ALIMENTACAO_EQUIPE', descricao: 'Tentativa de retrocesso',
        tipo_custo: 'FIXO', valor_unitario_previsto: 50, etapa_custo: 'PREVISTO',
      }),
      'TRANSICAO_CUSTO_INVALIDA',
      'Etapa de custo não pode retroceder sem ajuste auditado'
    );
    await expectErrorCode(
      () => client.salvarCustoExcursao({
        id_excursao: exc1Id, categoria: 'HOSPEDAGEM',
        grupo_categoria: 'PERNOITE_ALIMENTACAO_EQUIPE', descricao: 'Contratação sem valor',
        tipo_custo: 'FIXO', valor_unitario_previsto: 50, etapa_custo: 'CONTRATADO',
      }),
      'VALOR_CONTRATADO_OBRIGATORIO',
      'Contratação exige valor contratado'
    );
    const incurredCost = await client.salvarCustoExcursao({
      id: stagedCostId,
      id_excursao: exc1Id,
      categoria: 'HOSPEDAGEM',
      grupo_categoria: 'PERNOITE_ALIMENTACAO_EQUIPE',
      descricao: 'Hospedagem realizada da equipe',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 50,
      valor_contratado: 45,
      valor_realizado: 42,
      etapa_custo: 'INCORRIDO',
    });
    assertEqual((incurredCost.custo as { etapa_custo: string }).etapa_custo, 'INCORRIDO', 'Custo avança para incorrido com valor realizado');

    const excMeta = await client.criarExcursao({
      titulo: 'Teste base de viabilidade',
      destino: 'Atibaia',
      modalidade: 'BATE_VOLTA',
      data_saida: '2027-01-15',
      data_retorno: '2027-01-15',
      id_veiculo: veic.id,
      capacidade_legal_passageiros: 10,
      qtd_base_planejada: 8,
      qtd_minima_viabilidade: 4,
      preco_venda_padrao: 100,
      status: 'PLANEJAMENTO',
    });
    const custoMeta = await client.salvarCustoExcursao({
      id_excursao: excMeta.excursao.id,
      categoria: 'Transporte',
      grupo_categoria: 'TRANSPORTE',
      descricao: 'Custo fixo teste meta',
      tipo_custo: 'FIXO',
      valor_unitario_previsto: 100,
    });
    const custoMetaId = String((custoMeta as { custo: { id: string } }).custo.id);
    await expectErrorCode(
      () => client.salvarDespesa({
        id_excursao: exc1Id,
        id_custo_planejado: custoMetaId,
        categoria: 'TRANSPORTE',
        descricao: 'Vínculo cruzado inválido',
        valor_obrigacao: 100,
      }),
      'CUSTO_NAO_PERTENCE_EXCURSAO',
      'Impede vincular despesa a custo de outra excursão'
    );
    await client.salvarCustoExcursao({
      id_excursao: excMeta.excursao.id,
      categoria: 'Ingresso',
      grupo_categoria: 'OUTROS',
      descricao: 'Custo variável teste meta',
      tipo_custo: 'VARIAVEL_PASSAGEIRO',
      valor_unitario_previsto: 10,
    });
    const painelMeta = await client.painelFinanceiroExcursao(excMeta.excursao.id);
    assertEqual(painelMeta.orcamento_atualizado_meta, 140, 'Orçamento usa meta mínima (4), não base planejada (8)');
    assertEqual(painelMeta.custo_variavel_unitario, 10, 'Custo variável unitário preservado no painel');

    await expectErrorCode(
      () => client.atualizarExcursao({
        id_excursao: excMeta.excursao.id,
        qtd_minima_viabilidade: 11,
      }),
      'VALIDACAO_CAPACIDADE',
      'Rejeita meta mínima acima da capacidade legal'
    );
    await expectErrorCode(
      () => client.salvarCustoExcursao({
        id_excursao: excMeta.excursao.id,
        id: custoMetaId,
        categoria: 'Transporte',
        grupo_categoria: 'TRANSPORTE',
        descricao: 'Tentativa de custo realizado negativo',
        tipo_custo: 'FIXO',
        valor_unitario_previsto: 100,
        valor_realizado: -1,
      }),
      'VALIDACAO_CUSTO',
      'Rejeita valor realizado negativo no serviço'
    );
    await expectErrorCode(
      () => client.salvarCustoExcursao({
        id_excursao: exc1Id,
        id: custoMetaId,
        categoria: 'Transporte',
        grupo_categoria: 'TRANSPORTE',
        descricao: 'Tentativa de mover custo entre excursões',
        tipo_custo: 'FIXO',
        valor_unitario_previsto: 100,
      }),
      'CUSTO_NAO_PERTENCE_EXCURSAO',
      'Impede sobrescrever custo de outra excursão'
    );

    const simulacaoValida = await client.criarSimulacaoOcupacao({
      id_excursao: exc1Id,
      nome_cenario: 'Teste de validação',
      ocupacao_simulada_qtd: 12,
      preco_simulado_passageiro: 100,
      custo_fixo_referencia: 500,
      custo_variavel_unitario_referencia: 20,
    });
    const simulacaoSalva = (simulacaoValida as { simulacao: { receita_estimada: number; custo_estimado: number; lucro_estimado: number } }).simulacao;
    assertEqual(simulacaoSalva.receita_estimada, 1200, 'Simulação calcula receita em reais');
    assertEqual(simulacaoSalva.custo_estimado, 740, 'Simulação calcula custo fixo e variável');
    assertEqual(simulacaoSalva.lucro_estimado, 460, 'Simulação calcula resultado corretamente');

    await expectErrorCode(
      () => client.criarSimulacaoOcupacao({
        id_excursao: exc1Id,
        nome_cenario: 'Ocupação fracionária',
        ocupacao_simulada_qtd: 2.5,
        preco_simulado_passageiro: 100,
      }),
      'VALIDACAO_SIMULACAO',
      'Rejeita quantidade fracionária de passageiros'
    );
    await expectErrorCode(
      () => client.criarSimulacaoOcupacao({
        id_excursao: exc1Id,
        nome_cenario: 'Preço negativo',
        ocupacao_simulada_qtd: 2,
        preco_simulado_passageiro: -1,
      }),
      'VALIDACAO_SIMULACAO',
      'Rejeita preço negativo na simulação'
    );
    await expectErrorCode(
      () => client.criarSimulacaoOcupacao({
        id_excursao: exc1Id,
        nome_cenario: 'Custo negativo',
        ocupacao_simulada_qtd: 2,
        preco_simulado_passageiro: 100,
        custo_fixo_referencia: -1,
      }),
      'VALIDACAO_SIMULACAO',
      'Rejeita custo de referência negativo'
    );

    // Todos os usuários ativos acessam os dados necessários à operação da agência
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
      email: 'odysseyturpp@gmail.com',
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
    assertEqual(sig?.cpf_numero, '99988877766', 'Todos os usuários ativos visualizam documento completo');

    // Volta para Master e testa anonimização LGPD
    store.setAuthContext({
      uid: 'uid-master-1',
      email: 'odysseyturpp@gmail.com',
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
      email: 'odysseyturpp@gmail.com',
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

  await test('Rollback integral da criação de excursão quando um item auxiliar falha', async () => {
    const store = new FailingAuxiliaryWriteStore({
      uid: 'uid-master-rollback',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();

    const veic = await client.salvarVeiculo({
      nome_identificacao: 'Veículo Rollback',
      tipo_transporte: 'MICRO_ONIBUS',
      capacidade_legal_passageiros: 20,
      qtd_assentos_fisicos_passageiros: 20,
    });
    const ponto = await client.salvarPontoEmbarque({
      nome_ponto: 'Ponto Rollback',
      cidade: 'Presidente Prudente',
      uf: 'SP',
    });

    let failed = false;
    try {
      await client.criarExcursao({
        titulo: 'Excursão Rollback',
        destino: 'Destino de Teste',
        data_saida: '2026-10-10',
        data_retorno: '2026-10-11',
        id_veiculo: veic.id,
        qtd_base_planejada: 10,
        preco_venda_padrao: 100,
        chave_idempotencia: 'odyssey-rollback-auxiliary-test',
        embarques: [
          { id_ponto_embarque: ponto.id, ordem_parada: 1, horario_embarque: '06:00' },
        ],
        roteiro: [
          { dia_numero: 1, titulo_atividade: 'Atividade de teste' },
        ],
        servicos: [
          { categoria_servico: 'INGRESSO', nome_item: 'Serviço que falhará', esta_incluido: true },
        ],
      });
    } catch {
      failed = true;
    }

    assertEqual(failed, true, 'A falha auxiliar interrompe a criação');
    assertEqual((await store.listDocsAll('excursoes')).length, 0, 'Nenhuma excursão parcial permanece');
    assertEqual((await store.listDocsAll('assentos')).length, 0, 'Nenhum assento parcial permanece');
    assertEqual((await store.listDocsAll('embarques')).length, 0, 'Nenhum embarque parcial permanece');
    assertEqual((await store.listDocsAll('excursao_roteiro')).length, 0, 'Nenhum roteiro parcial permanece');
    assertEqual((await store.listDocsAll('excursao_servicos')).length, 0, 'Nenhum serviço parcial permanece');
    assertEqual((await store.listDocsAll('_meta_contadores')).length, 0, 'Contador sequencial é revertido');
    const vehicleAfter = await store.getDoc<Record<string, unknown>>('veiculos', veic.id);
    assertEqual(Array.isArray(vehicleAfter?.excursao_alocacoes), false, 'Alocação do veículo é revertida');
    assertEqual(Number(vehicleAfter?.revision_alocacao || 0), 0, 'Revisão de alocação não avança');
  });

  await test('Integridade da cadeia SHA-256 de auditoria, detecção de fraude, reconciliação e Backup/Restore', async () => {
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-1',
      email: 'odysseyturpp@gmail.com',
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
      email: 'odysseyturpp@gmail.com',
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

  await test('Roteiros multicidades, cálculo dias/noites, módulo Passeios e exclusão segura', async () => {
    // 1. Duração UTC exata de dias/noites
    const d1 = calcularDuracaoDiasNoites('2026-01-10', '2026-01-16');
    assertEqual(d1?.dias, 7, '10 a 16/01 = 7 dias');
    assertEqual(d1?.noites, 6, '10 a 16/01 = 6 noites');
    const dSame = calcularDuracaoDiasNoites('2026-05-01', '2026-05-01');
    assertEqual(dSame?.dias, 1, 'Mesma data = 1 dia');
    assertEqual(dSame?.noites, 0, 'Mesma data = 0 noites');
    assertEqual(calcularDuracaoDiasNoites('2026-05-10', '2026-05-02'), null, 'Data invertida retorna null');

    // 2. Sanitização e ordenação de paradas
    const paradas = normalizeCidadesRoteiro([
      { cidade: '  Gramado ', uf: 'rs', ordem: 99, qtd_noites: 3, observacoes: 'Centro' },
      { cidade: '   ', uf: 'SC', ordem: 2, qtd_noites: 1 },
      { cidade: 'Canela', uf: 'RS', ordem: 5, qtd_noites: -2 },
    ]);
    assertEqual(paradas.length, 2, 'Remove paradas sem cidade');
    assertEqual(paradas[0].ordem, 1, 'Reordena a partir de 1');
    assertEqual(paradas[0].uf, 'RS', 'Normaliza UF maiúscula');
    assertEqual(paradas[1].qtd_noites, 0, 'Impede noites negativas');

    // 3. Fluxo completo de Passeios + acesso unificado + bloqueio REGISTRO_VINCULADO
    const store = new InMemoryFirestoreStore({
      uid: 'uid-master-tours',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });
    const client = new OdysseyClient(store);
    await client.getMe();

    await client.salvarUsuario({
      username: 'op_tours',
      nome_completo: 'Operador Passeios',
      email: 'optours@odysseytur.com.br',
      perfil: 'OPERACIONAL',
      status: 'ATIVO',
    });

    const pasEscuna = await client.salvarPasseio({
      titulo: 'Passeio de Escuna Angra',
      categoria: 'PASSEIO',
      destino: 'Angra dos Reis',
      uf: 'RJ',
      duracao_horas: 6,
      inclui_transporte: true,
      preco_venda: 180,
      custo_neto: 110,
    });
    const pasSolto = await client.salvarPasseio({
      titulo: 'Ingresso Museu Histórico',
      categoria: 'INGRESSO',
      destino: 'Ouro Preto',
      uf: 'MG',
      preco_venda: 50,
      custo_neto: 30,
    });

    const veic = await client.salvarVeiculo({
      nome_identificacao: 'Ônibus Passeios',
      tipo_transporte: 'ONIBUS_EXECUTIVO',
      capacidade_legal_passageiros: 40,
      qtd_assentos_fisicos_passageiros: 40,
    });
    const exc = await client.criarExcursao({
      titulo: 'Costa Verde Completa',
      destino: 'Angra dos Reis',
      uf_destino: 'RJ',
      data_saida: '2026-10-10',
      data_retorno: '2026-10-12',
      id_veiculo: veic.id,
      capacidade_legal_passageiros: 40,
      qtd_base_planejada: 25,
      preco_venda_padrao: 950,
      cidades_roteiro: [
        { cidade: 'Paraty', uf: 'RJ', ordem: 1, qtd_noites: 1 },
        { cidade: 'Angra dos Reis', uf: 'RJ', ordem: 2, qtd_noites: 1 },
      ],
    });
    assertEqual(exc.excursao.qtd_dias, 3, 'Excursão grava qtd_dias automático');
    assertEqual(exc.excursao.qtd_noites, 2, 'Excursão grava qtd_noites automático');
    assertEqual(exc.excursao.cidades_roteiro?.length, 2, 'Excursão grava paradas ordenadas');

    await client.salvarServicosExcursao({
      id_excursao: exc.excursao.id,
      itens: [
        {
          id_servico_catalogo: pasEscuna.id,
          categoria_servico: 'PASSEIO',
          nome_item: pasEscuna.titulo,
          esta_incluido: false,
          valor_opcional_referencia: 180,
        },
      ],
    });

    // Bloqueia exclusão física de passeio vinculado a excursão
    await expectErrorCode(
      () => client.excluirPasseio(pasEscuna.id),
      'REGISTRO_VINCULADO',
      'Impede excluir passeio vinculado a excursão'
    );

    // Permite excluir passeio sem vínculos
    const delPas = await client.excluirPasseio(pasSolto.id);
    assertEqual(delPas.ok, true, 'Exclui passeio sem vínculos');

    // Pacote vinculado impede exclusão física; pacote livre é excluído com auditoria
    const prodLivre = await client.salvarProduto({
      titulo: 'Pacote Livre Exclusão',
      destino: 'Foz do Iguaçu',
      uf_destino: 'PR',
      preco_referencia_venda: 1200,
    });
    const prodComVenda = await client.salvarProduto({
      titulo: 'Pacote Vinculado',
      destino: 'Gramado',
      uf_destino: 'RS',
      preco_referencia_venda: 2800,
      passeios_inclusos: [{ id: pasEscuna.id, titulo: pasEscuna.titulo }],
    });
    const forn = await client.salvarFornecedor({
      razao_social_ou_nome: 'Operadora Sul',
      tipo_pessoa: 'PJ',
    });
    await client.salvarFornecedorTarifaProduto({
      id_produto: prodComVenda.id,
      id_fornecedor: forn.id,
      titulo_tarifa: 'Tarifa Base',
      custo_neto: 2100,
      preco_sugerido: 2800,
    });

    const resBlock = await client.excluirProdutoSeguro(prodComVenda.id);
    assertEqual(resBlock.excluido, false, 'Bloqueia exclusão de pacote com tarifa vinculada');
    assertEqual(resBlock.dependencias?.tarifas, 1, 'Informa contagem exata de dependências');

    const resOk = await client.excluirProdutoSeguro(prodLivre.id);
    assertEqual(resOk.excluido, true, 'Exclui pacote sem dependências');

    // Todos os usuários ativos visualizam custo_neto do catálogo de passeios
    store.setAuthContext({
      uid: 'uid-op-tours',
      email: 'optours@odysseytur.com.br',
      emailVerified: true,
    });
    await client.getMe();
    const listOp = await client.listarPasseios();
    assertEqual(listOp.find((item) => item.id === pasEscuna.id)?.custo_neto, 110, 'Usuário ativo visualiza custo_neto de passeios');
  });

  await test('Calculadora de viabilidade, custos categorizados e gerador de WhatsApp', async () => {
    // 1. Markup & Margem em centavos inteiros
    const resMarkup = calcularViabilidadeExcursao({
      custosFixosCent: 400000, // R$ 4.000,00
      custoVariavelUnitarioCent: 10000, // R$ 100,00
      precoAtualCent: 35000, // R$ 350,00
      capacidadeTotal: 40,
      metaMinima: 20,
      ocupacaoSimulada: 20,
      modo: 'MARKUP',
      taxaPercent: 50,
    });
    // O preço-base usa a meta mínima (20 pax), independentemente da ocupação simulada.
    assertEqual(resMarkup.custoTotalUnitarioCent, 30000, 'Custo total unitário calculado pela meta mínima');
    assertEqual(resMarkup.precoSugeridoCent, 45000, 'Preço sugerido com 50% markup = R$ 450,00');

    const resOcupacaoMaior = calcularViabilidadeExcursao({
      custosFixosCent: 400000,
      custoVariavelUnitarioCent: 10000,
      precoAtualCent: 35000,
      capacidadeTotal: 40,
      metaMinima: 20,
      ocupacaoSimulada: 30,
      modo: 'MARKUP',
      taxaPercent: 50,
    });
    assertEqual(resOcupacaoMaior.custoTotalUnitarioCent, 30000, 'Ocupação simulada maior não reduz o preço-base');
    assertEqual(resOcupacaoMaior.precoSugeridoCent, 45000, 'Preço sugerido permanece viável na meta mínima');
    assertEqual(resOcupacaoMaior.custoTotalNaOcupacaoCent, 700000, 'Custo total do cenário usa ocupação simulada');
    assertEqual(resMarkup.pontoEquilibrioAtual, 16, 'Break-even: ceil(400000 / 25000) = 16 pax');
    assertEqual(resMarkup.comparativos.length, 4, 'Gera 4 cenários comparativos');

    const resMargemErr = calcularViabilidadeExcursao({
      custosFixosCent: 100000,
      custoVariavelUnitarioCent: 5000,
      precoAtualCent: 10000,
      capacidadeTotal: 40,
      metaMinima: 10,
      ocupacaoSimulada: 20,
      modo: 'MARGEM',
      taxaPercent: 100,
    });
    assert(Boolean(resMargemErr.erroCalculo), 'Bloqueia margem >= 100%');

    const resInviavel = calcularViabilidadeExcursao({
      custosFixosCent: 200000,
      custoVariavelUnitarioCent: 15000,
      precoAtualCent: 10000,
      capacidadeTotal: 40,
      metaMinima: 15,
      ocupacaoSimulada: 20,
      modo: 'MARKUP',
      taxaPercent: 20,
    });
    assertEqual(resInviavel.pontoEquilibrioAtual, 'INVIAVEL', 'Marca INVIAVEL quando preço <= custo variável');

    // 2. Mensagem WhatsApp (Grupo vs Individual) estritamente fiel aos dados
    const msgGrupo = buildExcursionWhatsAppMessage({
      excursao: {
        id: 'exc_wpp',
        codigo_excursao: 'EXC-55',
        titulo: 'Feriado em Bonito',
        destino: 'Bonito',
        uf_destino: 'MS',
        modalidade: 'MULTI_DIAS',
        data_saida: '2026-11-12',
        hora_saida: '22:00',
        data_retorno: '2026-11-16',
        hora_retorno: '06:00',
        qtd_dias: 5,
        qtd_noites: 4,
        id_veiculo: 'v1',
        capacidade_legal_passageiros: 44,
        qtd_base_planejada: 30,
        preco_venda_padrao: 1650,
        sinal_minimo_percentual: 20,
        cidades_roteiro: [{ cidade: 'Bonito', uf: 'MS', ordem: 1, qtd_noites: 3 }],
        status: 'ABERTA',
      },
      embarques: [
        {
          id: 'e1',
          id_ponto_embarque: 'p1',
          ordem_parada: 1,
          horario_embarque: '22:00',
          nome_ponto: 'Parque do Povo',
          cidade: 'Presidente Prudente',
          uf: 'SP',
        },
      ],
      servicos: [
        { id: 's1', nome_item: 'Transporte executivo', esta_incluido: true },
        { id: 's2', nome_item: 'Flutuação Rio Sucuri', esta_incluido: false, valor_opcional_referencia: 290 },
      ],
      modo: 'GRUPO',
      vagasDisponiveis: 12,
    });
    assert(msgGrupo.includes('Feriado em Bonito'), 'Inclui título da excursão');
    assert(msgGrupo.includes('Parque do Povo'), 'Inclui ponto de embarque');
    assert(msgGrupo.includes('Flutuação Rio Sucuri'), 'Inclui serviço opcional');
    assert(msgGrupo.includes('12'), 'Inclui vagas disponíveis');

    const msgInd = buildExcursionWhatsAppMessage({
      excursao: {
        id: 'exc_wpp',
        codigo_excursao: 'EXC-55',
        titulo: 'Feriado em Bonito',
        destino: 'Bonito',
        modalidade: 'MULTI_DIAS',
        data_saida: '2026-11-12',
        data_retorno: '2026-11-16',
        id_veiculo: 'v1',
        capacidade_legal_passageiros: 44,
        qtd_base_planejada: 30,
        preco_venda_padrao: 1650,
        status: 'ABERTA',
      },
      modo: 'INDIVIDUAL',
    });
    assert(msgInd.includes('Olá! Tudo bem?'), 'Modo individual usa saudação personalizada');
    assert(buildWhatsAppShareUrl(msgInd).startsWith('https://wa.me/?text='), 'URL wa.me codificada');
  });

  await test('Normalização segura de documento legado usuarios/usr_master_viny no bootstrap e re-login', async () => {
    const { hasTimestampField } = await import('../src/services/firebase/storeAdapter');
    const store = new InMemoryFirestoreStore({
      uid: 'kfq2gYXNH0gqMM9pnRwpzNypRfr1',
      email: 'odysseyturpp@gmail.com',
      emailVerified: true,
    });

    // Simula documento legado preexistente em usuarios/usr_master_viny (createdAt string, campos legados e sem username)
    await store.setDoc('usuarios', 'usr_master_viny', {
      id: 'usr_master_viny',
      nome_completo: 'Odyssey Tur Master',
      email: 'OdysseyTurPP@gmail.com',
      perfil: 'PROPRIETARIO_MASTER',
      permissoes: ['*'],
      status: 'ATIVO',
      criado_em: '2026-01-01T00:00:00.000Z',
      atualizado_em: '2026-01-01T00:00:00.000Z',
      firebase_vinculado: false,
      excluido_logico: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const client = new OdysseyClient(store);
    const me = await client.getMe({ registrar_login: true });
    assertEqual(me.usuario.id, 'usr_master_viny', 'Resolve usuário master legado existente');
    assertEqual(me.usuario.perfil, 'ADMINISTRADOR', 'Perfil legado é apresentado como acesso completo');
    assertEqual(me.usuario.email, 'odysseyturpp@gmail.com', 'Normaliza e-mail para minúsculas');

    const repaired = await store.getDoc<Record<string, unknown>>('usuarios', 'usr_master_viny');
    assert(repaired !== null, 'Documento usr_master_viny persiste');
    assert(!('status' in repaired), 'Campo legado status removido');
    assert(!('criado_em' in repaired), 'Campo legado criado_em removido');
    assert(!('firebase_vinculado' in repaired), 'Campo legado firebase_vinculado removido');
    assertEqual(repaired.ativo, true, 'Campo ativo normalizado para true');
    assertEqual(repaired.firebase_uid, 'kfq2gYXNH0gqMM9pnRwpzNypRfr1', 'UID vinculado');
    assert(hasTimestampField(repaired, 'createdAt'), 'createdAt reparado para Timestamp de servidor');

    const firstCreatedAt = repaired.createdAt;
    // Segundo login com master_lock e auth_uid_index já existentes não deve sobrescrever createdAt
    const relogin = await client.getMe({ registrar_login: true });
    assertEqual(relogin.usuario.id, 'usr_master_viny', 'Re-login mantém vínculo');
    const afterRelogin = await store.getDoc<Record<string, unknown>>('usuarios', 'usr_master_viny');
    assertEqual(afterRelogin?.createdAt, firstCreatedAt, 'createdAt preservado imutável após reparo');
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
