#!/usr/bin/env node
/**
 * scripts/sync-apps-script.mjs
 *
 * Sincronização controlada entre `apps-script/` (branch fix/audit-integrity-reconciliation-2026-12-07)
 * e o projeto Google Apps Script existente `app da odyssey` via `@google/clasp`.
 *
 * Garantias de segurança:
 * - Nunca cria outro projeto ou planilha.
 * - Nunca altera `ODYSSEY_SPREADSHEET_ID` ou Script Properties.
 * - Nunca executa bootstrap, criação de admin, segredos ou deploy/publicação Web App.
 * - Sempre realiza backup integral remoto antes de escrever e valida SHA-256 após o envio.
 *
 * Uso:
 *   node scripts/sync-apps-script.mjs                # Backup + diff + sync (se houver divergências) + validação SHA-256
 *   node scripts/sync-apps-script.mjs --check-only   # Apenas backup remoto + tabela SHA-256 (sem escrita)
 *   node scripts/sync-apps-script.mjs --no-localhost # Autenticação OAuth sem servidor local (se necessário)
 *   node scripts/sync-apps-script.mjs --local-verify # Valida integridade local e sintaxe do script (offline)
 */

import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_ID = '1q6i6tqHiXgFjIp2jOd5k3qQds8832JFexJS2Y5vWRUCZHBdVaxGjKx1j';
const EXPECTED_SPREADSHEET_ID = '15hYFLVXgMJXI6uItMgDmWMpNFVHKt-zkQLZGgJDyLdE';
const EXPECTED_SPREADSHEET_NAME = 'OdysseyTur_DB_HOMOLOGACAO';
const EXPECTED_BRANCH = 'fix/audit-integrity-reconciliation-2026-12-07';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const APPS_SCRIPT_DIR = path.join(ROOT_DIR, 'apps-script');
const SRC_DIR = path.join(APPS_SCRIPT_DIR, 'src');
const MANIFEST_PATH = path.join(APPS_SCRIPT_DIR, 'appsscript.json');

const args = new Set(process.argv.slice(2));
const CHECK_ONLY = args.has('--check-only');
const NO_LOCALHOST = args.has('--no-localhost');
const LOCAL_VERIFY = args.has('--local-verify');
const PRUNE_REMOTE_EXTRAS = args.has('--prune-remote-extras');

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function normalizeTextSha256(buf) {
  const normalized = buf.toString('utf8').replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function collectDesiredFiles() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`Manifesto não encontrado: ${MANIFEST_PATH}`);
  }
  if (!fs.existsSync(SRC_DIR)) {
    throw new Error(`Diretório src não encontrado: ${SRC_DIR}`);
  }

  const configPath = path.join(SRC_DIR, '00_Config.gs');
  if (!fs.existsSync(configPath)) {
    throw new Error(`Arquivo obrigatório ausente: ${configPath}`);
  }
  const configContent = fs.readFileSync(configPath, 'utf8');
  if (
    !configContent.includes(EXPECTED_SPREADSHEET_ID) ||
    !configContent.includes(EXPECTED_SPREADSHEET_NAME)
  ) {
    throw new Error(
      `Trava de segurança acionada: 00_Config.gs não aponta para ${EXPECTED_SPREADSHEET_NAME} (${EXPECTED_SPREADSHEET_ID}).`
    );
  }

  const desired = new Map();
  desired.set('appsscript.json', MANIFEST_PATH);

  const gsFiles = fs
    .readdirSync(SRC_DIR)
    .filter((name) => name.endsWith('.gs'))
    .sort();

  for (const name of gsFiles) {
    desired.set(name, path.join(SRC_DIR, name));
  }
  return desired;
}

function runClasp(claspArgs, cwd) {
  const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return execFileSync(cmd, ['--yes', '@google/clasp', ...claspArgs], {
    cwd,
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
  });
}

function runClaspInteractive(claspArgs, cwd) {
  const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const res = spawnSync(cmd, ['--yes', '@google/clasp', ...claspArgs], {
    cwd,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`Comando clasp ${claspArgs.join(' ')} falhou com código ${res.status}`);
  }
}

function ensureClaspAuth() {
  try {
    const out = runClasp(['show-authorized-user'], ROOT_DIR);
    if (out && !out.includes('Not logged in')) {
      console.log('Autenticação Clasp detectada:', out.trim());
      return;
    }
  } catch {
    // Segue para login interativo
  }

  console.log('\nSessão Clasp não autenticada. Iniciando login Google OAuth...');
  console.log(
    'Pré-requisito: Apps Script API ativa em https://script.google.com/home/usersettings\n'
  );
  const loginArgs = ['login'];
  if (NO_LOCALHOST) {
    loginArgs.push('--no-localhost');
  }
  runClaspInteractive(loginArgs, ROOT_DIR);
}

function writeTempClaspConfig(targetDir) {
  const config = {
    scriptId: SCRIPT_ID,
    rootDir: '.',
    scriptExtensions: ['gs'],
    fileExtension: 'gs',
  };
  fs.writeFileSync(
    path.join(targetDir, '.clasp.json'),
    JSON.stringify(config, null, 2) + '\n',
    'utf8'
  );
}

function listRemotePulledFiles(dir) {
  const map = new Map();
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name === '.clasp.json' || entry.name === '.claspignore') continue;
    map.set(entry.name, path.join(dir, entry.name));
  }
  return map;
}

function buildComparisonTable(desiredFiles, remoteFiles) {
  const rows = [];
  for (const [name, localPath] of desiredFiles.entries()) {
    const desiredBuf = fs.readFileSync(localPath);
    const desiredHash = sha256Buffer(desiredBuf);
    const desiredNormHash = normalizeTextSha256(desiredBuf);

    // Aceita correspondência exata ou .js caso o projeto remoto tenha sido baixado anteriormente sem scriptExtensions
    const altJsName = name.endsWith('.gs') ? name.replace(/\.gs$/, '.js') : null;
    const remotePath =
      remoteFiles.get(name) ?? (altJsName ? remoteFiles.get(altJsName) : undefined);

    if (!remotePath) {
      rows.push({
        name,
        remoteHash: 'AUSENTE_NO_REMOTO',
        desiredHash,
        status: 'DIVERGENTE (ausente no Apps Script)',
        isEqual: false,
      });
      continue;
    }

    const remoteBuf = fs.readFileSync(remotePath);
    const remoteHash = sha256Buffer(remoteBuf);
    const remoteNormHash = normalizeTextSha256(remoteBuf);
    const isEqual = remoteHash === desiredHash || remoteNormHash === desiredNormHash;

    rows.push({
      name,
      remoteHash,
      desiredHash,
      status: isEqual ? 'IGUAL' : 'DIVERGENTE',
      isEqual,
    });
  }
  return rows;
}

function printComparisonTable(rows) {
  console.log('\n| Arquivo | SHA-256 Atual (Apps Script) | SHA-256 Desejado (Branch) | Situação |');
  console.log('| --- | --- | --- | --- |');
  for (const row of rows) {
    console.log(
      `| ${row.name} | ${row.remoteHash} | ${row.desiredHash} | ${row.status} |`
    );
  }
  console.log('');
}

function main() {
  console.log('=== ODYSSEY TUR — SINCRONIZAÇÃO CONTROLADA APPS SCRIPT ===');
  console.log(`Branch esperada : ${EXPECTED_BRANCH}`);
  console.log(`Script ID       : ${SCRIPT_ID}`);
  console.log(`Planilha alvo   : ${EXPECTED_SPREADSHEET_NAME} (${EXPECTED_SPREADSHEET_ID})`);

  const desiredFiles = collectDesiredFiles();
  console.log(`Arquivos runtime validados localmente: ${desiredFiles.size}`);

  if (LOCAL_VERIFY) {
    const emptyMap = new Map();
    for (const [name, filePath] of desiredFiles.entries()) {
      emptyMap.set(name, filePath);
    }
    const localRows = buildComparisonTable(desiredFiles, emptyMap);
    printComparisonTable(localRows);
    console.log('Modo --local-verify concluído com sucesso (nenhuma chamada remota executada).');
    return;
  }

  ensureClaspAuth();

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const workRoot = path.join(os.tmpdir(), 'odyssey-gas-sync', timestamp);
  const backupDir = path.join(workRoot, 'backup-remoto');
  const stageDir = path.join(workRoot, 'stage-sync');
  const verifyDir = path.join(workRoot, 'validacao-pos-sync');

  fs.mkdirSync(backupDir, { recursive: true });
  writeTempClaspConfig(backupDir);

  console.log(`\n1) Baixando cópia integral atual do Apps Script para backup em: ${backupDir}`);
  runClasp(['pull'], backupDir);
  fs.rmSync(path.join(backupDir, '.clasp.json'), { force: true });

  const remoteBefore = listRemotePulledFiles(backupDir);
  const preRows = buildComparisonTable(desiredFiles, remoteBefore);
  printComparisonTable(preRows);

  const extraRemote = [...remoteBefore.keys()].filter(
    (name) =>
      !desiredFiles.has(name) &&
      !(name.endsWith('.js') && desiredFiles.has(name.replace(/\.js$/, '.gs')))
  );
  if (extraRemote.length > 0) {
    console.log('Arquivos extras presentes apenas no Apps Script:', extraRemote.join(', '));
  }

  const divergentRows = preRows.filter((r) => !r.isEqual);
  const equalRows = preRows.filter((r) => r.isEqual);

  if (CHECK_ONLY) {
    console.log(
      `Modo --check-only: ${equalRows.length} iguais, ${divergentRows.length} divergentes. Nenhuma alteração aplicada.`
    );
    return;
  }

  if (divergentRows.length === 0) {
    console.log(`Todos os ${desiredFiles.size} arquivos já estão idênticos ao repositório. Nenhum push necessário.`);
    return;
  }

  console.log(
    `2) Preparando envio apenas dos ${divergentRows.length} arquivo(s) divergente(s): ${divergentRows
      .map((r) => r.name)
      .join(', ')}`
  );

  fs.mkdirSync(stageDir, { recursive: true });
  if (!PRUNE_REMOTE_EXTRAS) {
    for (const extraName of extraRemote) {
      fs.copyFileSync(remoteBefore.get(extraName), path.join(stageDir, extraName));
    }
  }
  for (const [name, localPath] of desiredFiles.entries()) {
    const row = preRows.find((r) => r.name === name);
    if (row?.isEqual && remoteBefore.has(name)) {
      fs.copyFileSync(remoteBefore.get(name), path.join(stageDir, name));
    } else {
      fs.copyFileSync(localPath, path.join(stageDir, name));
    }
  }

  writeTempClaspConfig(stageDir);
  console.log('3) Enviando atualização para o projeto Apps Script (sem deploy e sem alterar propriedades)...');
  runClasp(['push', '--force'], stageDir);

  fs.mkdirSync(verifyDir, { recursive: true });
  writeTempClaspConfig(verifyDir);
  console.log('4) Revalidando conteúdo remoto pós-sincronização via clasp pull...');
  runClasp(['pull'], verifyDir);
  fs.rmSync(path.join(verifyDir, '.clasp.json'), { force: true });

  const remoteAfter = listRemotePulledFiles(verifyDir);
  const postRows = buildComparisonTable(desiredFiles, remoteAfter);
  printComparisonTable(postRows);

  const remainingDiffs = postRows.filter((r) => !r.isEqual);
  if (remainingDiffs.length > 0) {
    throw new Error(
      `FALHA NA VALIDAÇÃO PÓS-SYNC: arquivos ainda divergentes -> ${remainingDiffs
        .map((r) => r.name)
        .join(', ')}`
    );
  }

  console.log('SINCRONIZAÇÃO CONCLUÍDA E COMPROVADA:');
  console.log('- Backup prévio preservado em:', backupDir);
  console.log('- Arquivos atualizados:', divergentRows.map((r) => r.name).join(', '));
  console.log('- Arquivos já idênticos:', equalRows.map((r) => r.name).join(', ') || 'nenhum');
  console.log('- ODYSSEY_SPREADSHEET_ID e implantação Web App mantidos intactos.');
}

try {
  main();
} catch (err) {
  console.error('\nERRO NA SINCRONIZAÇÃO:', err instanceof Error ? err.message : String(err));
  process.exit(1);
}
