# Inventário técnico — Odyssey Tur 2.0

**Base analisada:** main, commit 1c0a323dac95561008fe5747cfb6bb5b2100bd00.  
**Branch de reconstrução:** rebuild/core-foundation.  
**Data da análise:** 11/12/2026.

## 1. Baseline estrutural

| Camada | Localização atual | Situação |
|---|---|---|
| Inicialização React | src/main.tsx | Preservar |
| Composição e sessão | src/App.tsx | Refatorar gradualmente |
| Navegação/layout | src/components/odyssey/administration-shell.tsx | Preservar visual e extrair coordenação depois |
| Telas de negócio | src/components/odyssey/*-module.tsx | Preservar e desacoplar de persistência |
| Fachada de aplicação | src/services/odysseyClient.ts | Manter compatibilidade durante migração |
| Persistência | src/services/firebase/storeAdapter.ts | Preservar contrato, revisar transações e erros |
| Serviços de domínio | src/services/firebase/*Service.ts | Dividir por casos de uso e responsabilidades |
| Contratos | src/types/odyssey.ts | Preservar compatibilidade, evoluir por versão |
| Segurança | firestore.rules | Não afrouxar; validar no emulador |
| Blueprint | firebase-blueprint.json | Fonte declarativa para 50 entidades/coleções |
| Testes | tests/* e firestore.rules.emulator.test.ts | Ampliar antes de migrar fluxos |

## 2. Coleções Firestore

O blueprint declara **50 coleções**. As regras atuais contêm os mesmos 50 caminhos mais a coleção técnica test, usada pelo diagnóstico de conexão. Não foi encontrada divergência de nomes entre o blueprint e os caminhos de coleção das regras.

### Identidade, acesso e configuração
- usuarios
- auth_uid_index
- sistema_bootstrap
- perfis
- permissoes
- configuracoes
- _meta_contadores
- categorias_financeiras
- notificacoes
- auditoria

### Pessoas e proteção de dados
- clientes
- clientes_sensivel
- passageiros
- passageiros_sensivel
- dependentes

### Fornecedores e operação de frota
- fornecedores
- fornecedores_sensivel
- operadoras
- veiculos
- pontos_embarque

### Excursões e execução da viagem
- excursoes
- assentos
- embarques
- excursao_roteiro
- excursao_servicos
- participantes
- simulacoes_ocupacao

### Reservas e passageiros vinculados
- reservas
- reserva_passageiros
- lista_espera

### Financeiro
- categorias_financeiras
- pagamentos
- parcelas
- alocacoes_pagamento
- estornos_pagamentos
- despesas
- pagamentos_despesas
- custos
- receitas
- fluxo_caixa
- lancamentos_financeiros

### Catálogo e comercial
- produtos
- pacotes
- servicos
- crm_leads
- crm_interacoes
- crm_tarefas
- cotacoes
- cotacao_opcoes
- vendas
- venda_passageiros

**Observação:** categorias_financeiras aparece no agrupamento de configuração e no financeiro por ser catálogo de apoio ao financeiro; é uma única coleção, não duplicada.

## 3. Serviços atuais e responsabilidades observadas

| Arquivo | Linhas | Responsabilidades exportadas |
|---|---:|---|
| authAndUsersService.ts | 1.190 | bootstrap, autenticação, usuários, perfis/configuração |
| commercialAgencyService.ts | 2.161 | produtos, CRM, cotações, vendas, dashboard e relatórios |
| financialService.ts | 1.661 | parcelas, pagamentos, alocações, estornos, despesas e visão financeira |
| fleetAndPointsService.ts | 391 | fornecedores, veículos e pontos de embarque |
| peopleAndLgpdService.ts | 997 | clientes, passageiros, dados sensíveis e anonimização |
| reservationsService.ts | 1.284 | reservas, passageiros, assentos, check-in, manifesto e lista de espera |
| systemAndMigrationService.ts | 1.272 | auditoria, reconciliação, backup/restore e importação legada |
| toursService.ts | 259 | passeios e serviços de catálogo |
| excursionsService.ts | 1.718 | excursões, assentos, agenda de veículo, custos e cancelamentos |
| auditHelper.ts | 207 | ator autenticado, gravação de auditoria e notificações |
| storeAdapter.ts |  —  | abstração Firestore/memória, consultas, writes e transações |
| odysseyClient.ts | 716 | fachada consumida pela UI e verificação de permissões |

As linhas são uma fotografia do commit-base, não uma meta de tamanho. A divisão deve seguir casos de uso e invariantes de negócio, não apenas cortar arquivos em partes menores.

## 4. Dependências críticas entre entidades

### Excursão
- excursao → veículo, roteiro, serviços, embarques, assentos e custos.
- Agenda do veículo precisa impedir sobreposição entre viagens ativas.
- Capacidade legal, assentos físicos e assentos bloqueados precisam permanecer coerentes.
- A criação não pode deixar contador, assentos, embarques ou auditoria parcialmente gravados.

### Reserva
- reserva → excursão, cliente titular, passageiros, assentos, ponto de embarque e parcelas/pagamentos.
- Troca de assento e cancelamento devem atualizar vínculos e lotação na mesma operação lógica.
- Criança de colo não pode ocupar assento por padrão; categoria e preço precisam ser preservados.

### Financeiro
- pagamento → alocações → parcelas; estorno deve reverter alocações e preservar trilha.
- Despesa e pagamento de despesa não podem duplicar custos realizados da excursão.
- Valores de persistência devem continuar em centavos inteiros.

### Comercial
- lead → interações/tarefas; cotação → opções → venda; venda pode vincular passageiros.
- CRM, produtos e cotações precisam continuar disponíveis sem exigir alteração do núcleo operacional.

### LGPD
- cliente/passageiro têm documentos sensíveis segregados em coleções próprias.
- Anonimização deve preservar obrigações financeiras, reservas e histórico legal, sem expor documentos completos.

## 5. Pontos técnicos confirmados para a Fase 1

1. O teste de conexão em src/lib/firebase.ts retorna ok=true quando recebe permission-denied. Isso confunde conectividade com autorização e deve ser corrigido com teste específico.
2. O FirestoreWebStore suporta transações por documento, mas a estratégia de leitura de consultas dentro de transações deve ser definida com as limitações do Web SDK; não presumir Transaction.get(query).
3. App.tsx mantém a sessão e também coordena dados de excursões, navegação e estados de criação/seleção. Extrair somente após criar contratos estáveis de sessão e navegação.
4. A política atual das regras concede amplo acesso a qualquer membro ativo. Isso deve ser documentado e testado; não alterar a política implicitamente durante a refatoração.
5. O build Vite remove de dist os artefatos internos em public/assets/aistudio, mantendo apenas os dois arquivos de marca. Não remover arquivos do repositório sem confirmar referências e necessidade histórica.
6. A auditoria docs/TECHNICAL_AUDIT_2026-12-03.md descreve Apps Script/Sheets e é documentação histórica da arquitetura anterior. Não usar como especificação de runtime atual.

## 6. Testes e bloqueios atuais

- tests/firebaseDomain.test.ts: 1.318 linhas.
- tests/firebaseUiAndClient.test.ts: 293 linhas.
- firestore.rules.emulator.test.ts: 146 linhas.
- PR #6: CI concluída com sucesso no commit 5ffa0b106694d6e636069e45421281f2b7d1b374.
- PR #7: CI atual falha em TypeScript no teste do emulador, em firestore.rules.emulator.test.ts:96:35, ao acessar data() sem estreitar a condição exists(). Build e demais testes foram ignorados nessa execução.
- CI da PR #8 executa o baseline de documentação; aguardar resultado antes de usar como referência.

## 7. Sequência técnica imediata

1. Capturar o resultado de CI da branch rebuild/core-foundation.
2. Criar baseline reproduzível de build, testes de domínio, testes de UI e regras Firestore.
3. Mapear funções da fachada odysseyClient para os serviços atuais e os módulos de UI que as consomem.
4. Formalizar contratos de repositório/transação e padrão de erros sem mudar comportamento.
5. Iniciar o primeiro corte vertical pelo caso de uso de criação de excursão, usando os contratos e regras existentes como referência.


## 8. Decisão de escopo — serviço único de excursões com custos

A reconstrução tratará a excursão como um único agregado operacional e econômico. Não será criado um serviço separado chamado "custos de excursão". O serviço de excursões será responsável pelo ciclo completo e exporá operações coesas para:

### Operação da viagem
- criar, editar, listar, detalhar, alterar status e cancelar excursão;
- validar veículo, agenda/conflitos, capacidade legal e assentos físicos;
- gerar e administrar assentos;
- administrar pontos de embarque, roteiro e serviços incluídos;
- administrar meta mínima de viabilidade e base planejada de passageiros.

### Formação de custos
- cadastrar, editar e inativar custos planejados;
- classificar cada custo como fixo ou variável por passageiro;
- registrar categoria, fornecedor, unidade, quantidade/fator, quantidade de pessoas/noites quando aplicável;
- calcular custo unitário e total previsto;
- separar valor previsto de valor efetivamente realizado;
- vincular despesa realizada ao custo planejado para não duplicar valores;
- manter combustível incluso no transporte como informação de composição, evitando somar novamente combustível quando já estiver embutido no contrato.

### Precificação e viabilidade
- somar custos fixos;
- somar custos variáveis por passageiro;
- calcular orçamento na meta mínima, na ocupação atual e em cenários simulados;
- calcular custo projetado total e custo por passageiro;
- calcular margem de contribuição por passageiro;
- calcular ponto de equilíbrio em quantidade de passageiros;
- calcular preço mínimo por passageiro e preço sugerido com margem configurável;
- mostrar lucro/prejuízo projetado por quantidade de passageiros;
- alertar quando a meta mínima ultrapassar a capacidade ou quando a margem unitária não cobrir os custos fixos.

### Categorias a contemplar no modelo
Transporte (ônibus, van ou micro-ônibus), combustível quando não incluso, pedágios, estacionamento, motorista, hospedagem/alimentação da equipe, hospedagem de passageiros, ingressos, taxas/serviços locais, água e lanches, seguro/assistência, divulgação, taxas de pagamento e outros custos.

### Integração com o financeiro
O serviço de excursões calcula orçamento, custo por passageiro, preço e viabilidade. O módulo financeiro continua dono do fluxo de caixa, contas a pagar/receber, pagamentos e conciliação. Quando uma despesa real for registrada no financeiro e vinculada à excursão/custo planejado, o painel da excursão consome o valor realizado sem duplicar o custo previsto. Portanto: um serviço de domínio para a excursão e seu cálculo; integração com financeiro para movimentação efetiva de dinheiro.

### Regras de cálculo
- Persistir dinheiro em centavos inteiros.
- Não misturar valor previsto, contratado, incorrido e pago.
- Custo variável total = custo variável unitário × passageiros considerados.
- Orçamento = custos fixos + custos variáveis totais.
- Margem de contribuição unitária = preço de venda por passageiro − custo variável unitário.
- Ponto de equilíbrio = arredondar para cima custos fixos ÷ margem de contribuição unitária; se a margem for zero ou negativa, sinalizar inviabilidade.
- Custo unitário deve usar a base de passageiros explicitamente selecionada (meta mínima, ocupação atual ou cenário), nunca uma ocupação simulada implicitamente.
- A meta mínima de viabilidade é a referência principal para o preço sugerido inicial; não usar a lotação máxima como pressuposto automático.
- Regras de arredondamento, descontos, cortesias, crianças por faixa/colo e passageiros não pagantes devem ser explícitas e cobertas por testes.

**Situação atual:** parte dessa lógica já existe em `excursionsService.ts` (painel financeiro da excursão, custos planejados, simulação de ocupação e ponto de equilíbrio). A reconstrução deverá consolidar e completar essa lógica no mesmo serviço de excursões, corrigindo lacunas com testes, e não duplicá-la em um novo serviço.
