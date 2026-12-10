# Instruções de implantação isolada e checklist pré-dados reais

Estas instruções são para uma **homologação isolada**. Não foram executadas nesta tarefa e não devem ser aplicadas diretamente sobre produção.

## 1. Preparar o projeto Apps Script

1. Crie um projeto Apps Script separado, preferencialmente em uma conta/Drive de teste.
2. Copie os arquivos de `apps-script/src/` e `apps-script/tests/` mantendo a ordem numérica dos módulos.
3. Confira `apps-script/appsscript.json` e os escopos solicitados pelo editor antes de autorizar.
4. Não copie propriedades de produção, tokens, IDs de planilha ou segredos para o projeto de teste.

## 2. Criar a base temporária

1. Defina `ADMIN_BOOTSTRAP_EMAIL` no arquivo de configuração conforme a identidade de teste autorizada.
2. Execute `inicializarBancoOdysseyTur()` uma única vez no projeto de teste.
3. Confira o retorno `CRIADA`/`RECONECTADA`, as 25 abas, os cabeçalhos e as proteções.
4. O bootstrap usa estado `IN_PROGRESS`/`COMPLETED`. Se houver interrupção, não apague a planilha nem recrie manualmente: inspecione o estado e execute novamente após corrigir a causa.
5. Confirme que a planilha e subpastas do Drive estão privadas (`PRIVATE`), sem compartilhamento público.

## 3. Configurar GIS

1. Crie/seleciona um OAuth Client ID de teste para a origem autorizada.
2. Execute `configurarGoogleClientId('CLIENT_ID_DE_TESTE')` no Apps Script de teste.
3. Configure o frontend React para usar o mesmo Client ID e o endpoint do Web App de teste.
4. Teste login com `auth.challenge` + `auth.loginGoogle`. Um JWKS indisponível deve rejeitar o login; não use `tokeninfo` como fallback.
5. Confirme revogação imediata: encerre a sessão e verifique que o token opaco deixa de funcionar.

## 4. Publicação e permissões

1. Publique como Web App de teste, conforme a política da organização.
2. A publicação pode ser acessível para iniciar desafio/login, mas cada rota administrativa deve continuar protegida no servidor por sessão opaca + RBAC.
3. Valide o usuário efetivo do Web App e o proprietário dos arquivos Drive/Sheets.
4. Revise manualmente as proteções de `AUDITORIA` e das colunas com fórmula. O backend deve ser o único executor autorizado a modificar essas áreas.
5. Não conceda `ANYONE_ANONYMOUS` a uma operação administrativa sem confirmar que somente os endpoints de bootstrap de autenticação estão públicos no roteador.

## 5. Triggers e rotinas recorrentes

A instalação é manual e deliberada. Após autenticação e permissões passarem na homologação, execute `instalarTriggersAutomaticos()` no projeto de teste e verifique cada trigger no painel Apps Script. Registre quem instalou, quais funções foram criadas e como removê-las. Não trate a existência da função como prova de que os triggers estão instalados.

## 6. Executar a suíte

Execute `executarTodosOsTestes()` no projeto de teste. A função cria uma planilha temporária e tenta enviá-la para a lixeira no `finally`. Registre:

- T1–T10 passados;
- logs de exceção e quotas;
- resultado da reconciliação/HMAC;
- comportamento das proteções;
- tempo de execução e eventuais limites de Apps Script.

Se qualquer teste falhar, não use a base com dados reais.

## 7. Checklist pré-dados reais

- [ ] Projeto Apps Script de produção separado do projeto de homologação.
- [ ] Client ID GIS de produção revisado e origem correta.
- [ ] `ADMIN_BOOTSTRAP_EMAIL` revisado e primeiro administrador confirmado.
- [ ] Segredos de auditoria, sessão e documentos gerados no projeto correto e não expostos em logs.
- [ ] Planilha principal criada/reconectada e validada por todos os 25 schemas.
- [ ] Drive privado; subpastas e arquivos sem links públicos indevidos.
- [ ] Proteções de `AUDITORIA` e fórmulas testadas com usuário não administrador.
- [ ] T1–T10 executados em planilha temporária e aprovados.
- [ ] Fluxos de cancelamento, no-show, estorno, overpayment e expiração de pré-reserva revisados.
- [ ] Política financeira de receita contratada, receita líquida, multa, estorno e caixa aprovada pelo responsável.
- [ ] Triggers instalados manualmente, registrados e testados.
- [ ] Backup/restauração e reconciliação operacional definidos.
- [ ] Frontend apontando somente para o endpoint correto de produção após todos os itens acima.

## Limitação explícita

Sheets não fornece transações ACID. O sistema usa locks, pré-validação, estados pendentes, exclusão lógica e compensação. Operações de reconciliação e revisão humana continuam necessárias para falhas de quota, interrupção ou edição manual indevida.
