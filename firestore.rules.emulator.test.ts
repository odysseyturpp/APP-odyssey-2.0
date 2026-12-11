import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const projectId = 'demo-odyssey-access-tests';
const rules = fs.readFileSync('firestore.rules', 'utf8');
let env: RulesTestEnvironment;

async function seedActiveMember(uid: string, email: string, userId: string, active = true) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const now = new Date();
    await setDoc(doc(db, 'usuarios', userId), {
      id: userId,
      username: userId,
      nome_completo: 'Usuário de Teste',
      email,
      perfil: 'ADMINISTRADOR',
      permissoes: ['*'],
      permissoes_extras: [],
      permissoes_customizadas_json: '{}',
      ativo: active,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'auth_uid_index', uid), {
      uid,
      id_usuario: userId,
      email,
      createdAt: now,
    });
    await setDoc(doc(db, 'clientes', 'cliente_existente'), {
      id: 'cliente_existente',
      nome_completo: 'Cliente de Teste',
      status: 'ATIVO',
      createdAt: now,
      updatedAt: now,
    });
  });
}

async function run() {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules },
  });

  try {
    await seedActiveMember('uid-active', 'ativo@example.com', 'usr_active');
    await seedActiveMember('uid-inactive', 'inativo@example.com', 'usr_inactive', false);
    await seedActiveMember('uid-mismatch', 'indice@example.com', 'usr_mismatch');

    const activeDb = env.authenticatedContext('uid-active', {
      email: 'ativo@example.com',
      email_verified: true,
    }).firestore();

    // O controle de concorrência usa revisão monotônica no documento do veículo.
    await assertSucceeds(setDoc(doc(activeDb, 'veiculos', 'veiculo_agenda_revision'), {
      id: 'veiculo_agenda_revision',
      nome_identificacao: 'Veículo teste agenda',
      tipo_transporte: 'MICRO_ONIBUS',
      capacidade_legal_passageiros: 10,
      qtd_assentos_fisicos_passageiros: 10,
      status: 'ATIVO',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(activeDb, 'veiculos', 'veiculo_agenda_revision'), {
      agenda_revision: 1,
      updatedAt: serverTimestamp(),
    }));

    // Valida o conjunto de gravações em uma transação real do SDK contra as regras.
    const txExcursaoId = 'exc_rules_transaction';
    await assertSucceeds(runTransaction(activeDb, async (tx) => {
      const veiculoRef = doc(activeDb, 'veiculos', 'veiculo_agenda_revision');
      const veiculoSnap = await tx.get(veiculoRef);
      assert.equal(veiculoSnap.exists(), true);
      const nextRevision = Number(veiculoSnap.data().agenda_revision ?? 0) + 1;
      tx.update(veiculoRef, {
        agenda_revision: nextRevision,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, 'excursoes', txExcursaoId), {
        id: txExcursaoId,
        codigo_excursao: 'EXC-8999',
        titulo: 'Excursão transacional no emulador',
        destino: 'Foz do Iguaçu',
        data_saida: '2027-02-09',
        data_retorno: '2027-02-09',
        id_veiculo: 'veiculo_agenda_revision',
        capacidade_legal_passageiros: 10,
        qtd_assentos_fisicos_passageiros: 10,
        qtd_minima_viabilidade: 8,
        qtd_base_planejada: 8,
        preco_venda_padrao_centavos: 75000,
        status: 'ABERTA',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, '_meta_contadores', 'excursoes'), {
        id: 'excursoes',
        proximo_numero: 2,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, 'assentos', 'exc_rules_transaction_ass_001'), {
        id: 'exc_rules_transaction_ass_001',
        id_excursao: txExcursaoId,
        numero_assento: 1,
        status_assento: 'LIVRE',
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, 'embarques', 'emb_rules_transaction'), {
        id: 'emb_rules_transaction',
        id_excursao: txExcursaoId,
        id_ponto_embarque: 'ponto_rules_valid',
        ordem: 1,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, 'excursao_roteiro', 'rot_rules_transaction'), {
        id: 'rot_rules_transaction',
        id_excursao: txExcursaoId,
        dia_numero: 1,
        titulo_dia: 'Chegada',
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, 'excursao_servicos', 'srv_rules_transaction'), {
        id: 'srv_rules_transaction',
        id_excursao: txExcursaoId,
        nome_servico: 'Ingresso',
        incluso: true,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, 'auditoria', 'aud_rules_transaction'), {
        id: 'aud_rules_transaction',
        usuario_id: 'usr_active',
        usuario_uid: 'uid-active',
        acao: 'CRIAR_EXCURSAO',
        aba_entidade: 'EXCURSOES',
        id_entidade: txExcursaoId,
        data_hora: new Date().toISOString(),
        createdAt: serverTimestamp(),
      });
    }));
    await assertSucceeds(getDoc(doc(activeDb, 'excursoes', txExcursaoId)));

    // Usuário ativo consegue consultar e administrar registros operacionais.
    await assertSucceeds(getDoc(doc(activeDb, 'clientes', 'cliente_existente')));
    await assertSucceeds(getDocs(collection(activeDb, 'clientes')));
    await assertSucceeds(setDoc(doc(activeDb, 'clientes', 'cliente_novo'), {
      id: 'cliente_novo',
      nome_completo: 'Novo Cliente',
      status: 'ATIVO',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(activeDb, 'clientes', 'cliente_novo'), {
      nome_completo: 'Cliente Atualizado',
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(deleteDoc(doc(activeDb, 'clientes', 'cliente_novo')));

    // Contrato real de gravação de uma excursão e de suas coleções auxiliares.
    const excursionId = 'exc_rules_valid';
    await assertSucceeds(setDoc(doc(activeDb, 'excursoes', excursionId), {
      id: excursionId,
      codigo_excursao: 'EXC-9001',
      titulo: 'Excursão válida no emulador',
      destino: 'Foz do Iguaçu',
      uf_destino: 'PR',
      modalidade: 'BATE_VOLTA',
      data_saida: '2027-02-10',
      data_retorno: '2027-02-10',
      id_veiculo: 'veiculo_rules_valid',
      capacidade_legal_passageiros: 10,
      qtd_assentos_fisicos_passageiros: 10,
      qtd_minima_viabilidade: 8,
      qtd_base_planejada: 8,
      preco_venda_padrao_centavos: 75000,
      chave_idempotencia: 'rules-emulator-valid',
      status: 'ABERTA',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(activeDb, '_meta_contadores', 'excursoes'), {
      id: 'excursoes',
      proximo_numero: 2,
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(activeDb, 'assentos', 'exc_rules_valid_ass_001'), {
      id: 'exc_rules_valid_ass_001',
      id_excursao: excursionId,
      numero_assento: 1,
      andar: 1,
      fileira: 1,
      posicao_layout: 'JANELA',
      tipo_assento: 'PADRAO',
      status_assento: 'LIVRE',
      tipo_bloqueio: '',
      id_reserva_atual: '',
      id_passageiro_atual: '',
      motivo_bloqueio: '',
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(activeDb, 'auditoria', 'aud_rules_valid'), {
      id: 'aud_rules_valid',
      usuario_id: 'usr_active',
      usuario_uid: 'uid-active',
      usuario_email: 'ativo@example.com',
      acao: 'CRIAR_EXCURSAO',
      aba_entidade: 'EXCURSOES',
      id_entidade: excursionId,
      motivo: 'EXC-9001 - Excursão válida no emulador',
      dados_depois: '{}',
      hash_anterior: 'TX_ATOMIC',
      hash_atual: 'a'.repeat(64),
      data_hora: new Date().toISOString(),
      createdAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(activeDb, 'embarques', 'emb_rules_valid'), {
      id: 'emb_rules_valid',
      id_excursao: excursionId,
      id_ponto_embarque: 'ponto_rules_valid',
      ordem: 1,
      horario_previsto: '06:00',
      tolerancia_minutos: 10,
      observacoes: '',
      status: 'ATIVO',
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(activeDb, 'excursao_roteiro', 'rot_rules_valid'), {
      id: 'rot_rules_valid',
      id_excursao: excursionId,
      dia_numero: 1,
      titulo_dia: 'Chegada',
      descricao_atividades: '',
      horario_referencia: '10:00',
      data_atividade: '2027-02-10',
      hora_inicio: '10:00',
      hora_fim: '',
      ordem_no_dia: 1,
      tipo_bloco: 'PASSEIO',
      local_ou_estabelecimento: 'Foz do Iguaçu',
      orientacoes_passageiros: '',
      status: 'ATIVO',
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(setDoc(doc(activeDb, 'excursao_servicos', 'srv_rules_valid'), {
      id: 'srv_rules_valid',
      id_excursao: excursionId,
      categoria_servico: 'PASSEIO',
      nome_servico: 'Ingresso',
      incluso: true,
      valor_adicional_centavos: 0,
      ordem_exibicao: 1,
      observacoes: '',
      status: 'ATIVO',
      updatedAt: serverTimestamp(),
    }));

    await assertFails(setDoc(doc(activeDb, 'excursoes', 'exc_rules_invalid'), {
      id: 'exc_rules_invalid',
      codigo_excursao: 'EXC-9002',
      titulo: 'Payload com campo extra',
      destino: 'Aparecida',
      data_saida: '2027-02-11',
      capacidade_legal_passageiros: 10,
      preco_venda_padrao_centavos: 5000,
      status: 'ABERTA',
      campo_nao_permitido: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));

    // Acesso unificado também permite administrar usuários autorizados.
    await assertSucceeds(setDoc(doc(activeDb, 'usuarios', 'usr_novo'), {
      id: 'usr_novo',
      username: 'novo_usuario',
      nome_completo: 'Novo Usuário',
      email: 'novo@example.com',
      perfil: 'ADMINISTRADOR',
      permissoes: ['*'],
      permissoes_extras: [],
      permissoes_customizadas_json: '{}',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(deleteDoc(doc(activeDb, 'usuarios', 'usr_novo')));

    // A trava de bootstrap continua imutável mesmo para membro ativo.
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'sistema_bootstrap', 'master_lock'), {
        id: 'master_lock',
        master_uid: 'uid-active',
        master_user_id: 'usr_active',
        master_email: 'odysseyturpp@gmail.com',
        initialized_at: new Date().toISOString(),
        createdAt: new Date(),
      });
    });
    await assertFails(deleteDoc(doc(activeDb, 'sistema_bootstrap', 'master_lock')));
    await assertFails(updateDoc(doc(activeDb, 'sistema_bootstrap', 'master_lock'), {
      master_uid: 'uid-attacker',
    }));

    // Contas inativas, não verificadas e não autenticadas não recebem acesso.
    const inactiveDb = env.authenticatedContext('uid-inactive', {
      email: 'inativo@example.com',
      email_verified: true,
    }).firestore();
    await assertFails(getDoc(doc(inactiveDb, 'clientes', 'cliente_existente')));
    await assertFails(setDoc(doc(inactiveDb, 'excursoes', 'exc_inactive_denied'), {
      id: 'exc_inactive_denied',
      codigo_excursao: 'EXC-9003',
      titulo: 'Usuário inativo',
      destino: 'Aparecida',
      data_saida: '2027-02-12',
      capacidade_legal_passageiros: 10,
      preco_venda_padrao_centavos: 5000,
      status: 'ABERTA',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));

    const unverifiedDb = env.authenticatedContext('uid-unverified', {
      email: 'nao-verificado@example.com',
      email_verified: false,
    }).firestore();
    await assertFails(getDoc(doc(unverifiedDb, 'clientes', 'cliente_existente')));
    await assertFails(setDoc(doc(unverifiedDb, 'excursoes', 'exc_unverified_denied'), {
      id: 'exc_unverified_denied',
      codigo_excursao: 'EXC-9004',
      titulo: 'E-mail não verificado',
      destino: 'Aparecida',
      data_saida: '2027-02-13',
      capacidade_legal_passageiros: 10,
      preco_venda_padrao_centavos: 5000,
      status: 'ABERTA',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));

    const mismatchedIdentityDb = env.authenticatedContext('uid-mismatch', {
      email: 'outro-email@example.com',
      email_verified: true,
    }).firestore();
    await assertFails(setDoc(doc(mismatchedIdentityDb, 'excursoes', 'exc_uid_mismatch_denied'), {
      id: 'exc_uid_mismatch_denied',
      codigo_excursao: 'EXC-9006',
      titulo: 'Vínculo UID e e-mail incompatível',
      destino: 'Aparecida',
      data_saida: '2027-02-15',
      capacidade_legal_passageiros: 10,
      preco_venda_padrao_centavos: 5000,
      status: 'ABERTA',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));

    const anonymousDb = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymousDb, 'clientes', 'cliente_existente')));
    await assertFails(setDoc(doc(anonymousDb, 'excursoes', 'exc_anonymous_denied'), {
      id: 'exc_anonymous_denied',
      codigo_excursao: 'EXC-9005',
      titulo: 'Sessão anônima',
      destino: 'Aparecida',
      data_saida: '2027-02-14',
      capacidade_legal_passageiros: 10,
      preco_venda_padrao_centavos: 5000,
      status: 'ABERTA',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));

    console.log('OK: emulador Firestore confirmou acesso unificado, CRUD operacional, gestão de usuários e bloqueios de segurança.');
  } finally {
    await env.cleanup();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
