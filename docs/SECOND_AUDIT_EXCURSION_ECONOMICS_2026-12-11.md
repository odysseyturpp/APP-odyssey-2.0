# Segunda auditoria — núcleo de excursões e economia

**Data:** 11/12/2026  
**Branch:** `rebuild/core-foundation`  
**Base:** `main` em `1c0a323dac95561008fe5747cfb6bb5b2100bd00`  
**Objetivo:** revisão independente após a primeira aprovação do CI.  
**Escopo:** serviço de excursões, motor econômico, painel, custos, despesas vinculadas, testes e riscos de segurança relacionados.

## 1. Correções aplicadas nesta revisão

- O serviço rejeita valores unitários previstos inválidos, tipos de custo inválidos e valores realizados negativos; não transforma valor realizado negativo em zero.
- A edição de custo verifica se o documento realmente pertence à excursão informada, evitando sobrescrita cruzada.
- A criação e edição de excursões rejeitam capacidade, meta mínima e base planejada fracionárias, nulas, fora do intervalo ou acima da capacidade legal.
- O motor econômico também rejeita base econômica superior à capacidade.
- O serviço financeiro valida que a excursão vinculada à despesa existe e que o custo planejado pertence à mesma excursão.
- Despesas com pagamento registrado não podem ser reatribuídas a outra excursão ou custo planejado, preservando o histórico de pagamentos.
- Foram adicionados testes de regressão para meta acima da capacidade, custo realizado negativo, custo editado em excursão diferente e despesa vinculada a custo de outra excursão.

## 2. Pontos ainda não concluídos — bloqueiam declarar o módulo pronto para produção

### P0 — Autorização real no Firestore
As funções de autorização em `firestore.rules` atualmente equiparam `isAdmin()`, `canReadFinance()`, `canWriteFinance()`, `canWriteOperations()`, `canReadFullDocs()` e `canReadSensitiveNotes()` a `isActiveMember()`. Portanto, qualquer colaborador ativo autenticado recebe, pelas regras do banco, permissões equivalentes para dados operacionais, financeiros e sensíveis, independentemente do perfil/permissões exibidos na interface. Ocultar controles na UI não protege os dados contra acesso direto ao Firestore.

**Ação necessária:** definir e testar matriz efetiva por perfil/permissão (PROPRIETARIO_MASTER, ADMINISTRADOR, SOCIO, FINANCEIRO, OPERACIONAL e CONSULTA), incluindo cofres LGPD, custos, despesas, pagamentos, auditoria, usuários e operações de escrita. A alteração requer testes negativos e positivos por perfil no emulador antes de qualquer publicação. Não alterar regras de produção nesta PR sem validação completa da matriz.

### P1 — Passageiros pagantes, não pagantes e categorias tarifárias
A ocupação atual contabiliza todos os passageiros ativos como `passageiros_totais_ativos`; o motor econômico usa essa quantidade para custos variáveis e as simulações usam uma tarifa única por passageiro. A reserva já contém categoria tarifária, desconto e identificação de criança de colo, mas o modelo econômico ainda não separa:
- pessoas que ocupam assento;
- pessoas que contam para a capacidade legal;
- passageiros pagantes por faixa/tarifa;
- cortesias e passageiros gratuitos;
- crianças de colo e crianças com tarifa diferenciada;
- pessoas que geram custo variável mesmo sem pagar tarifa integral.

**Ação necessária:** definir contagens distintas para capacidade, assentos, custo variável e receita; criar cenários com tarifas por categoria, descontos/cortesias e testes de arredondamento. Não presumir que todo passageiro ativo paga o mesmo valor.

### P1 — Previsto, contratado, incorrido e pago
O modelo atual tem valores previstos, realizado manual e despesas com valor real/pago, mas não formaliza de ponta a ponta um estado/valor contratado separado. Isso dificulta comparar orçamento, compromisso com fornecedor, custo efetivamente incorrido e desembolso.

**Ação necessária:** definir origem de verdade e transições para cada estágio, incluindo alterações de contrato, aditivos, cancelamentos, pagamentos parciais e conciliação; garantir que cada valor entre uma única vez no resultado econômico.

### P1 — Painel econômico incompleto
O painel exibe custo fixo previsto, custo variável por passageiro, realizado, ponto de equilíbrio e resultado projetado. Ainda deve apresentar claramente orçamento na meta mínima, orçamento na ocupação atual, custo total e unitário por base selecionável, margem de contribuição, preço mínimo de equilíbrio, preço sugerido, receita contratada/recebida e diferença entre previsto/contratado/incorrido/pago. Deve também destacar ponto de equilíbrio acima da capacidade como inviabilidade operacional, sem confundir com margem unitária negativa.

### P2 — Categorias de custos e governança de fornecedores
A UI agrupa custos em quatro grupos amplos e permite descrição/categoria textual. Para relatórios confiáveis, falta taxonomia padronizada e filtros por categorias como fretamento, combustível, pedágio, estacionamento, motorista, hospedagem/alimentação da equipe, hospedagem de passageiros, ingressos, taxas locais, água/lanches, seguro, divulgação, taxas de pagamento e outros. Validar também existência/status do fornecedor ao vincular um custo.

### P2 — Atomicidade e integridade de auditoria
A gravação de custo/despesa e o registro de auditoria são operações sequenciais. Se a segunda falhar, a primeira pode ter sido persistida embora a UI receba erro. Revisar fronteiras transacionais/outbox/idempotência e testar falha entre gravação e auditoria antes de refatorar em massa.

### P2 — Cobertura adicional de regras e limites
Ampliar testes para edição concorrente de custo, exclusão/inativação de custo já vinculado a despesa, custos fixos/variáveis com fatores extremos, overflow, meta mínima zero/acima da capacidade, capacidade legal versus assentos físicos, pagamentos parciais, estornos, cancelamento de reserva e cortesias. Verificar limite de consultas (ex.: 200 custos por excursão) e paginação para histórico maior.

## 3. Testes já executados

O CI anterior do head `814648c` passou integralmente (TypeScript, build, testes de domínio, motor econômico, interface/cliente e regras Firestore no emulador). As correções desta segunda revisão foram adicionadas depois desse head; portanto, só serão consideradas validadas após o CI do commit mais recente concluir com sucesso.

Os testes automatizados usam o Firestore Emulator/in-memory store. Eles não substituem smoke tests em ambiente de homologação com autenticação real, perfis reais e dados controlados, nem autorizam implantação em produção.

## 4. Decisão de segurança

- Manter a PR isolada e em draft até resolver os bloqueios P0/P1.
- Não mesclar, publicar, alterar regras Firebase de produção ou executar migração nesta etapa.
- Preservar React/TypeScript/Vite, Firebase Auth/Firestore e Cloudflare Pages no plano gratuito.
- Manter um único serviço de domínio de excursões para operação e cálculo econômico; o financeiro continua dono do fluxo de caixa, pagamentos, despesas e conciliação.
