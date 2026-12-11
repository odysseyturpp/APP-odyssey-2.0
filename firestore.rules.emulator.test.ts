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
