import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LoginView } from '../src/components/LoginView';
import { AdministrationShell } from '../src/components/odyssey/administration-shell';
import { ClientsModule } from '../src/components/odyssey/clients-module';
import { Dashboard } from '../src/components/odyssey/dashboard';
import { ExcursionsModule } from '../src/components/odyssey/excursions-module';
import { ProductsModule } from '../src/components/odyssey/products-module';
import { ReportsModule } from '../src/components/odyssey/reports-module';
import { SalesReservationsModule } from '../src/components/odyssey/sales-reservations-module';
import { SettingsModule } from '../src/components/odyssey/settings-module';
import { ToursModule } from '../src/components/odyssey/tours-module';
import { UsersModule } from '../src/components/odyssey/users-module';
import {
  buildDiagnosticFromConfigOrError,
  executeConnectionDiagnostic,
  getDiagnosticBadgeLabel,
} from '../src/lib/connectionDiagnostic';
import { sectionNames } from '../src/lib/odyssey/data';
import {
  calculateAvailableSpots,
  createDefaultExcursionFormState,
} from '../src/lib/odyssey/excursions';
import {
  buildCustomPermissionsJson,
  deriveUsernameFromEmail,
  resolveEffectivePermissions,
  validateAuthorizedEmail,
} from '../src/lib/odyssey/users';
import {
  hasAnyPermission,
  hasPermission,
  odysseyClient,
  OdysseyServiceError,
  requirePermission,
} from '../src/services/odysseyClient';
import type { AuthUsuario } from '../src/types/odyssey';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`FALHA DE ASSERÇÃO UI/CLIENTE: ${msg}`);
  }
}

function makeUser(perfil: AuthUsuario['perfil'], permissoes: AuthUsuario['permissoes']): AuthUsuario {
  return {
    id: `usr_${perfil}`,
    username: perfil.toLowerCase(),
    nome_completo: `Usuário ${perfil}`,
    email: `${perfil.toLowerCase()}@odysseytur.com.br`,
    perfil,
    permissoes,
  };
}

function listAllSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listAllSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

async function runTests(): Promise<void> {
  console.log('=== Suíte de UI, RBAC e Higiene de Código Firebase · Odyssey Tur ===');

  // 1. LoginView: 100% Firebase Auth + sem editor de URL Apps Script
  const loginHtml = renderToStaticMarkup(
    React.createElement(LoginView, {
      isCheckingSession: false,
      isLoggingIn: false,
      authError: null,
      onEmailPasswordLogin: async () => {},
      onResetPassword: async () => {},
    })
  );
  assert(!loginHtml.includes('VITE_APPS_SCRIPT'), 'LoginView sem referência a VITE_APPS_SCRIPT');
  assert(!loginHtml.includes('script.google.com'), 'LoginView sem script.google.com');
  assert(
    loginHtml.includes('Bem-vindo ao Odyssey Tur') && loginHtml.includes('Mostrar senha'),
    'LoginView renderiza formulário corporativo completo'
  );
  assert(loginHtml.includes('Esqueci minha senha'), 'LoginView mantém redefinição de senha');

  // 2. Shell Administrativo: filtro RBAC de menu para PROPRIETARIO_MASTER vs OPERACIONAL
  const masterUser = makeUser('PROPRIETARIO_MASTER', ['*']);
  const opUser = makeUser('OPERACIONAL', [
    'excursoes:ler',
    'excursoes:escrever',
    'reservas:ler',
    'reservas:escrever',
    'passageiros:ler',
    'passageiros:escrever',
    'clientes:ler',
    'clientes:escrever',
  ]);

  const masterNavHtml = renderToStaticMarkup(
    React.createElement(AdministrationShell, {
      activePath: '/',
      onNavigate: () => {},
      user: masterUser,
      sessionExpiresAt: null,
      onLogout: () => {},
      onRequestLogin: () => {},
      children: React.createElement('div', null, 'Conteúdo'),
    })
  );
  assert(masterNavHtml.includes('Financeiro'), 'Master Owner vê item Financeiro');
  assert(masterNavHtml.includes('Configurações'), 'Master Owner vê item Configurações');
  assert(!masterNavHtml.includes('Restrito por RBAC'), 'Master Owner não possui módulos bloqueados');

  const opNavHtml = renderToStaticMarkup(
    React.createElement(AdministrationShell, {
      activePath: '/',
      onNavigate: () => {},
      user: opUser,
      sessionExpiresAt: null,
      onLogout: () => {},
      onRequestLogin: () => {},
      children: React.createElement('div', null, 'Conteúdo'),
    })
  );
  assert(opNavHtml.includes('Excursões'), 'Operacional vê Excursões');
  assert(opNavHtml.includes('Restrito por RBAC'), 'Operacional exibe cadeado RBAC em módulos financeiros/admin');
  console.log('  ✓ LoginView e AdministrationShell validam RBAC em SSR');

  // 3. SettingsModule: restrito para OPERACIONAL, completo com Importador Legado para Master
  const settingsOpHtml = renderToStaticMarkup(
    React.createElement(SettingsModule, {
      user: opUser,
      onBackToDashboard: () => {},
    })
  );
  assert(
    settingsOpHtml.includes('Acesso restrito a Administradores'),
    'SettingsModule bloqueia perfil não administrativo'
  );

  const settingsMasterHtml = renderToStaticMarkup(
    React.createElement(SettingsModule, {
      user: masterUser,
      onBackToDashboard: () => {},
    })
  );
  assert(
    settingsMasterHtml.includes('Importar Planilha Legada'),
    'SettingsModule exibe aba Importar Planilha Legada para Master'
  );
  assert(
    settingsMasterHtml.includes('Auditoria &amp; Backup') ||
      settingsMasterHtml.includes('Auditoria & Backup'),
    'SettingsModule exibe aba Auditoria & Backup'
  );
  assert(!settingsMasterHtml.includes('Google Drive'), 'SettingsModule sem dependência de Google Drive');
  console.log('  ✓ SettingsModule (Backup JSON + Importador Legado + RBAC) renderiza corretamente');

  // 4. Smoke render dos módulos principais
  const smokeViews = [
    renderToStaticMarkup(
      React.createElement(Dashboard, {
        user: masterUser,
        onNavigateSection: () => {},
        onViewExcursionDetails: () => {},
      })
    ),
    renderToStaticMarkup(
      React.createElement(ExcursionsModule, {
        user: masterUser,
        onBackToDashboard: () => {},
        onNavigateToReservations: () => {},
      })
    ),
    renderToStaticMarkup(
      React.createElement(SalesReservationsModule, {
        user: masterUser,
        onBackToDashboard: () => {},
      })
    ),
    renderToStaticMarkup(
      React.createElement(ClientsModule, {
        user: masterUser,
        onBackToDashboard: () => {},
      })
    ),
    renderToStaticMarkup(
      React.createElement(UsersModule, {
        user: masterUser,
        onBackToDashboard: () => {},
      })
    ),
    renderToStaticMarkup(
      React.createElement(ReportsModule, {
        user: masterUser,
        onBackToDashboard: () => {},
      })
    ),
    renderToStaticMarkup(
      React.createElement(ToursModule, {
        user: masterUser,
        onBackToDashboard: () => {},
      })
    ),
    renderToStaticMarkup(
      React.createElement(ProductsModule, {
        user: masterUser,
        onBackToDashboard: () => {},
      })
    ),
  ];
  assert(smokeViews.every((h) => h.length > 50), 'Todos os módulos renderizam em SSR sem exceções');
  assert(sectionNames['/passeios'] === 'Passeios', 'Rota /passeios registrada no menu');
  assert(masterNavHtml.includes('Passeios'), 'Shell exibe módulo Passeios na navegação');
  console.log('  ✓ Todos os módulos principais renderizam sem erros');

  // 5. Helpers RBAC, usuários, excursões e diagnóstico Firebase
  assert(hasPermission(masterUser, 'financeiro:estornar'), 'hasPermission valida *');
  assert(!hasPermission(opUser, 'financeiro:ler'), 'hasPermission bloqueia financeiro para operacional');
  assert(hasAnyPermission(opUser, ['financeiro:ler', 'excursoes:ler']), 'hasAnyPermission funciona');
  let blocked = false;
  try {
    requirePermission(opUser, 'auditoria:ler');
  } catch (err) {
    blocked = err instanceof OdysseyServiceError && err.code === 'PERMISSAO_NEGADA';
  }
  assert(blocked, 'requirePermission lança PERMISSAO_NEGADA');

  assert(deriveUsernameFromEmail('Viny.Alonso@gmail.com') === 'viny.alonso', 'deriveUsernameFromEmail OK');
  assert(validateAuthorizedEmail('teste@odysseytur.com.br') === null, 'validateAuthorizedEmail aceita e-mail válido');
  assert(validateAuthorizedEmail('invalido') !== null, 'validateAuthorizedEmail rejeita e-mail inválido');
  const opPerms = resolveEffectivePermissions('OPERACIONAL');
  assert(!opPerms.includes('financeiro:ler'), 'OPERACIONAL sem financeiro:ler');
  const customJson = buildCustomPermissionsJson('OPERACIONAL', ['reservas:ler', 'financeiro:ler']);
  assert(!customJson.includes('financeiro:ler'), 'buildCustomPermissionsJson sanitiza permissão financeira');

  const formDef = createDefaultExcursionFormState();
  assert(formDef.modalidade === 'MULTI_DIAS', 'Estado padrão de excursão');
  assert(
    calculateAvailableSpots({
      capacidade_legal_passageiros: 46,
      qtd_passageiros_totais_ativos: 10,
      qtd_pessoas_tripulacao_salao: 2,
    }) === 34,
    'Cálculo de vagas livres'
  );

  const diagResult = await executeConnectionDiagnostic({
    diagnoseConnection: () => odysseyClient.diagnoseConnection(),
  });
  assert(
    typeof diagResult.badgeLabel === 'string' &&
      diagResult.badgeLabel.length > 0 &&
      getDiagnosticBadgeLabel('conectado') === 'Conexão confirmada' &&
      buildDiagnosticFromConfigOrError(new Error('Falha rede')).category === 'falha_rede',
    'Diagnóstico Firebase mapeado corretamente'
  );
  console.log('  ✓ Helpers RBAC, excursões e diagnóstico validados');

  // 6. Higiene estrita de código: zero dependências ativas de Apps Script em src/ e tests/
  const srcFiles = listAllSourceFiles(path.resolve(process.cwd(), 'src'));
  const forbidden = [
    'appsScriptClient',
    'gisAuth',
    'types/appsScript',
    'VITE_APPS_SCRIPT',
    'VITE_GAS_WEB_APP_URL',
    'script.google.com',
  ];
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    for (const token of forbidden) {
      assert(!content.includes(token), `Token proibido "${token}" encontrado em ${file}`);
    }
  }
  console.log('  ✓ Varredura de src/: zero referências a Apps Script / GIS / Google Sheets API');
  console.log('\nSuíte UI/Cliente concluída com sucesso.');
}

runTests().catch((err) => {
  console.error('\nERRO NA SUÍTE UI/CLIENTE:', err);
  process.exit(1);
});
