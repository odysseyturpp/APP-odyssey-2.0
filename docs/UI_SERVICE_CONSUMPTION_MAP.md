# Mapa de consumo da aplicação — Odyssey Tur 2.0

**Base:** main em 1c0a323dac95561008fe5747cfb6bb5b2100bd00.  
**Objetivo:** evitar quebrar telas durante a reconstrução dos serviços.

## 1. Regra de compatibilidade

As telas não devem passar a acessar Firestore diretamente. Durante a reconstrução, os componentes continuam consumindo a fachada odysseyClient ou contratos de caso de uso equivalentes. A fachada só será removida quando todos os consumidores tiverem migrado e os testes de regressão estiverem aprovados.

## 2. Consumidores identificados

| Tela / camada | Principais operações consumidas |
|---|---|
| App.tsx | getMe, logout, listarExcursoes; controla sessão, navegação e seleção/criação de excursão |
| dashboard.tsx | obterResumoDashboard |
| excursions-module.tsx | recebe callbacks e dados coordenados pelo App; não chama odysseyClient diretamente |
| clients-module.tsx | listarClientesDetalhado, listarPassageirosDetalhado, detalharPessoaCentral, salvarCliente, salvarPassageiro, vincularOuCriarPassageiroDePessoa |
| crm-module.tsx | listarLeadsCrm, listarTarefasCrm, listarClientesDetalhado, listarProdutos, listarExcursoes, detalharLeadCrm, salvarLeadCrm, moverEtapaLeadCrm, registrarInteracaoCrm, salvarTarefaCrm |
| finance-module.tsx | obterVisaoGeralFinanceiro, listarFornecedores, listarClientesDetalhado, listarExcursoes, listarConfiguracoes, salvarLancamentoFinanceiro, liquidarLancamentoFinanceiro, registrarPagamento, pagarDespesa, salvarDespesa |
| sales-reservations-module.tsx | listarVendasIntermediadas, listarReservas, listarClientesDetalhado, listarPassageirosDetalhado, listarFornecedores, listarProdutos, listarExcursoes, listarPasseios, listarListaEspera, detalharExcursao, vincularOuCriarPassageiroDePessoa, criarPreReserva, criarVendaIntermediada, detalharVendaIntermediada, detalharReserva, liquidarLancamentoFinanceiro, registrarPagamento, expirarPreReservasVencidas, adicionarListaEspera, atualizarListaEspera, atualizarStatusVendaIntermediada, cancelarReserva |
| products-module.tsx | listarProdutos, listarFornecedores, listarPasseios, salvarProduto, salvarFornecedorTarifaProduto, detalharProduto, excluirProdutoSeguro |
| quotes-module.tsx | listarCotacoes, listarClientesDetalhado, listarProdutos, listarFornecedores, salvarCotacao, converterCotacaoEmVenda |
| suppliers-module.tsx | listarFornecedores, listarVeiculos, listarPontosEmbarque, salvarFornecedor, salvarVeiculo, salvarPontoEmbarque |
| tours-module.tsx | listarPasseios, listarFornecedores, salvarPasseio, excluirPasseio |
| reports-module.tsx | gerarRelatorioConsolidado |
| settings-module.tsx | listarConfiguracoes, atualizarConfiguracao, executarBackup, restaurarBackup, previewImportacaoPlanilhaLegada, importarPlanilhaLegada, anonimizarTitular, executarManutencaoLgpd, verificarIntegridadeAuditoria, reconciliarSistema, recuperarOperacoesPendentes, expirarPreReservasVencidas |
| users-module.tsx | listarUsuarios, salvarUsuario |

## 3. Componentes grandes que exigem cuidado

| Arquivo | Linhas aproximadas |
|---|---:|
| excursions-module.tsx | 2.537 |
| finance-module.tsx | 1.305 |
| users-module.tsx | 1.305 |
| sales-reservations-module.tsx | 1.722 |
| clients-module.tsx | 968 |
| crm-module.tsx | 1.159 |
| settings-module.tsx | 1.187 |

Esses números indicam complexidade de interface, não necessariamente defeito. Preservar a aparência e a experiência atual; dividir componentes somente quando houver benefício funcional claro e testes de comportamento.

## 4. Ordem segura de migração por dependência

1. Fundação comum: erros, dinheiro, datas, validação, IDs e contratos de persistência.
2. Frota e excursões: fornecedores/veículos/pontos, criação/edição/cancelamento de excursões, assentos, agenda e custos planejados.
3. Pessoas: clientes, passageiros, dependentes e documentos sensíveis.
4. Reservas: pré-reserva, assentos, passageiros, embarque, check-in, lista de espera e cancelamento.
5. Financeiro: pagamentos, parcelas, alocações, estornos, despesas, custos realizados e fluxo de caixa.
6. Comercial: produtos, passeios, CRM, cotações, vendas intermediadas.
7. Sistema: usuários, permissões, configurações, auditoria, backup, restauração e relatórios.

A ordem respeita dependências de dados e risco operacional. Não significa que telas serão retiradas do ar ou reescritas de uma vez.

## 5. Condições para migrar um caso de uso

- Contrato de entrada/saída definido e tipado.
- Regras de negócio independentes da UI.
- Operação de persistência isolada e com fronteira transacional explícita.
- Erros de domínio mapeados para mensagens compreensíveis.
- Teste unitário do caso de uso.
- Teste de integração com Firestore Emulator e regras reais do repositório.
- Teste de regressão do componente consumidor.
- Compatibilidade de leitura com documentos atuais.

## 6. Risco especial — excursões

O módulo de excursões é o primeiro corte vertical recomendado, mas a PR #7 atual não é base pronta para merge: seu CI mais recente falhou no TypeScript do teste de regras, antes de build e testes. A reconstrução deverá reaproveitar somente a lógica validada, reescrevendo o caso de uso com contrato e testes claros.
