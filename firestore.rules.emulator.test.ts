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

async function seedActiveMember(
  uid: string,
  email: string,
  userId: string,
  active = true,
  perfil = 'SOCIO'
) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const now = new Date();
    await setDoc(doc(db, 'usuarios', userId), {
      id: userId,
      username: userId,
      nome_completo: 'Usuário de Teste',
      email,
      perfil,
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
    await seedActiveMember('uid-nonpartner', 'operacional@example.com', 'usr_nonpartner', true, 'OPERACIONAL');
    await seedActiveMember('uid-legacy-admin', 'admin-legado@example.com', 'usr_legacy_admin', true, 'ADMINISTRADOR');
    await seedActiveMember('uid-partner', 'socio@example.com', 'usr_partner', true, 'SOCIO');
    await seedActiveMember('uid-master', 'odysseyturpp@gmail.com', 'usr_master', true, 'ADMINISTRADOR'); // Perfil legado do proprietário
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'sistema_bootstrap', 'master_lock'), {
        id: 'master_lock',
        master_uid: 'uid-master',
        master_user_id: 'usr_master',
        master_email: 'odysseyturpp@gmail.com',
        initialized_at: new Date().toISOString(),
        createdAt: new Date(),
      });
    });

    const masterDb = env.authenticatedContext('uid-master', {
      email: 'odysseyturpp@gmail.com',
      email_verified: true,
    }).firestore();

    // O proprietário pode reparar o próprio vínculo legado durante o login.
    await assertSucceeds(updateDoc(doc(masterDb, 'usuarios', 'usr_master'), {
      firebase_uid: 'uid-master',
      ultimo_login_em: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    }));

    await assertSucceeds(setDoc(doc(masterDb, 'usuarios', 'usr_partner_new'), {
      id: 'usr_partner_new',
      username: 'socio_novo',
      nome_completo: 'Sócio Novo',
      email: 'socio@example.com',
      perfil: 'SOCIO',
      permissoes: ['*'],
      permissoes_extras: [],
      permissoes_customizadas_json: '{}',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(masterDb, 'usuarios', 'usr_partner_new'), {
      nome_completo: 'Sócio Atualizado',
      updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(deleteDoc(doc(masterDb, 'usuarios', 'usr_partner_new')));

    const activeDb = env.authenticatedContext('uid-active', {
      email: 'ativo@example.com',
      email_verified: true,
    }).firestore();

    // Exercício real da transação de criação: o sócio precisa conseguir
    // serializar a agenda do veículo e gravar todos os documentos auxiliares.
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'veiculos', 'veiculo_atomic'), {
        id: 'veiculo_atomic',
        nome_identificacao: 'Veículo transacional',
        tipo_transporte: 'MICRO_ONIBUS',
        capacidade_legal_passageiros: 10,
        qtd_assentos_fisicos_passageiros: 10,
        status: 'ATIVO',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });
    const txExcursaoId = 'exc_rules_transaction';
    await assertSucceeds(runTransaction(activeDb, async (tx) => {
      const veiculoRef = doc(activeDb, 'veiculos', 'veiculo_atomic');
      const veiculoSnap = await tx.get(veiculoRef);
      assert.ok(veiculoSnap.exists(), 'Veículo existe antes da transação');
      const vehicleData = veiculoSnap.data();
      const nextRevision = Number(vehicleData.revision_alocacao ?? 0) + 1;
      tx.update(veiculoRef, {
        excursao_alocacoes: [
          { id_excursao: txExcursaoId, data_saida: '2027-02-09', data_retorno: '2027-02-09', status: 'ABERTA' },
        ],
        revision_alocacao: nextRevision,
        updatedAt: serverTimestamp(),
      });
      tx.set(doc(activeDb, 'excursoes', txExcursaoId), {
        id: txExcursaoId,
        codigo_excursao: 'EXC-8999',
        titulo: 'Excursão transacional no emulador',
        destino: 'Foz do Iguaçu',
        data_saida: '2027-02-09',
        data_retorno: '2027-02-09',
        id_veiculo: 'veiculo_atomic',
        capacidade_legal_passageiros: 10,
        qtd_assentos_fisicos_passageiros: 10,
        qtd_minima_viabilidade: 8,
        qtd_base_planejada: 8,
        cidades_roteiro: [{ cidade: 'Cidade 1', uf: 'SP', ordem: 1, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 2', uf: 'SP', ordem: 2, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 3', uf: 'SP', ordem: 3, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 4', uf: 'SP', ordem: 4, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 5', uf: 'SP', ordem: 5, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 6', uf: 'SP', ordem: 6, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 7', uf: 'SP', ordem: 7, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 8', uf: 'SP', ordem: 8, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 9', uf: 'SP', ordem: 9, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 10', uf: 'SP', ordem: 10, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 11', uf: 'SP', ordem: 11, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 12', uf: 'SP', ordem: 12, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 13', uf: 'SP', ordem: 13, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 14', uf: 'SP', ordem: 14, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 15', uf: 'SP', ordem: 15, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 16', uf: 'SP', ordem: 16, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 17', uf: 'SP', ordem: 17, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 18', uf: 'SP', ordem: 18, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 19', uf: 'SP', ordem: 19, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 20', uf: 'SP', ordem: 20, qtd_noites: 0, observacoes: '' }, { cidade: 'Cidade 21', uf: 'SP', ordem: 21, qtd_noites: 0, observacoes: '' }],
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
    await assertSucceeds(getDoc(doc(activeDb, 'veiculos', 'veiculo_atomic')));

    // O modelo de custos aceita os estágios contratual/incorrido usados pelo serviço.
    await assertSucceeds(setDoc(doc(activeDb, 'custos', 'custo_etapa_contratado'), {
      id: 'custo_etapa_contratado',
      id_excursao: txExcursaoId,
      categoria: 'FRETAMENTO',
      tipo_custo: 'FIXO',
      valor_centavos: 100000,
      valor_unitario_previsto_centavos: 100000,
      valor_contratado_centavos: 95000,
      etapa_custo: 'CONTRATADO',
      data_contratacao: '2026-12-11',
      updatedAt: serverTimestamp(),
    }));

    // A reserva cancelada mantém multa, saldo de multa e devolução pendente separados.
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'reservas', 'res_cancel_refund'), {
        id: 'res_cancel_refund',
        codigo_reserva: 'RES-8999',
        id_excursao: txExcursaoId,
        id_cliente_titular: 'cliente_existente',
        quantidade_assentos: 1,
        valor_liquido_centavos: 10000,
        valor_pago_centavos: 7500,
        saldo_pendente_centavos: 2500,
        status_reserva: 'CONFIRMADA',
        status_financeiro: 'PARCIAL',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });
    await assertSucceeds(updateDoc(doc(activeDb, 'reservas', 'res_cancel_refund'), {
      status_reserva: 'CANCELADA',
      regra_cancelamento_aplicada: 'MULTA_FIXA',
      valor_multa_retida_centavos: 5000,
      valor_devolucao_pendente_centavos: 2500,
      motivo_cancelamento: 'Cancelamento de teste com devolução',
      saldo_pendente_centavos: 0,
      status_financeiro: 'DEVOLUCAO_PENDENTE',
      updatedAt: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(activeDb, 'reservas', 'res_cancel_refund'), {
      valor_devolucao_pendente_centavos: -1,
      updatedAt: serverTimestamp(),
    }));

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

    // Um sócio ativo não pode conceder acesso a uma conta de terceiro.
    // A administração da lista de sócios é exclusiva da conta proprietária.
    await assertFails(setDoc(doc(activeDb, 'usuarios', 'usr_nao_autorizado'), {
      id: 'usr_nao_autorizado',
      username: 'novo_usuario',
      nome_completo: 'Usuário Não Autorizado',
      email: 'novo@example.com',
      perfil: 'ADMINISTRADOR',
      permissoes: ['*'],
      permissoes_extras: [],
      permissoes_customizadas_json: '{}',
      ativo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }));
    await assertFails(deleteDoc(doc(activeDb, 'usuarios', 'usr_active')));
    await assertFails(setDoc(doc(activeDb, 'perfis', 'perfil_nao_autorizado'), {
      id: 'perfil_nao_autorizado',
      nome: 'Perfil não autorizado',
      permissoes: ['*'],
      updatedAt: serverTimestamp(),
    }));

    // A trava de bootstrap continua imutável mesmo para membro ativo.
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

    const unverifiedDb = env.authenticatedContext('uid-unverified', {
      email: 'nao-verificado@example.com',
      email_verified: false,
    }).firestore();
    await assertFails(getDoc(doc(unverifiedDb, 'clientes', 'cliente_existente')));

    const partnerDb = env.authenticatedContext('uid-partner', {
      email: 'socio@example.com',
      email_verified: true,
    }).firestore();
    await assertSucceeds(getDoc(doc(partnerDb, 'clientes', 'cliente_existente')));

    const nonPartnerDb = env.authenticatedContext('uid-nonpartner', {
      email: 'operacional@example.com',
      email_verified: true,
    }).firestore();
    await assertFails(getDoc(doc(nonPartnerDb, 'clientes', 'cliente_existente')));

    const legacyAdminDb = env.authenticatedContext('uid-legacy-admin', {
      email: 'admin-legado@example.com',
      email_verified: true,
    }).firestore();
    await assertFails(getDoc(doc(legacyAdminDb, 'clientes', 'cliente_existente')));

    const anonymousDb = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonymousDb, 'clientes', 'cliente_existente')));

    console.log('OK: emulador Firestore confirmou CRUD dos sócios, bloqueio de concessão de acesso e bloqueios de segurança.');
  } finally {
    await env.cleanup();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
