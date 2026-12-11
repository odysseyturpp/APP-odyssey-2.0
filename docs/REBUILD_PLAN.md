# Odyssey Tur 2.0 — Plano de reconstrução controlada

**Status:** planejamento aprovado pelo proprietário; execução incremental, sem alteração da produção.  
**Branch de trabalho:** rebuild/core-foundation  
**Base inicial:** main em 1c0a323dac95561008fe5747cfb6bb5b2100bd00.

## 1. Objetivo

Reconstruir a estrutura interna do Odyssey Tur para reduzir acoplamento, corrigir inconsistências e tornar cada operação testável e previsível, preservando:
- a interface e o fluxo visual atualmente aprovados;
- os módulos comerciais e operacionais já existentes;
- React, TypeScript, Vite, Firebase Authentication e Cloud Firestore;
- hospedagem Cloudflare Pages e compatibilidade com o plano gratuito;
- os documentos e identificadores já gravados no Firestore.

Não haverá migração de banco, troca de provedor, cobrança de serviço, alteração de regras em produção ou remoção de funcionalidade nesta fase.

## 2. Diagnóstico do estado atual

### Estrutura preservável
- Frontend React 19 + TypeScript + Vite.
- Firebase Auth com e-mail/senha e verificação de e-mail.
- Firestore com banco nomeado configurado em firebase-applet-config.json.
- Camada OdysseyStore / FirestoreWebStore que permite testar serviços com armazenamento em memória.
- Fachada odysseyClient, carregamento lazy dos módulos e shell administrativo responsivo.
- Testes de domínio, interface e regras Firestore com emulador.
- Módulos já existentes: dashboard, excursões, passeios, produtos, clientes, CRM, cotações, vendas/reservas, financeiro, fornecedores, relatórios, configurações e usuários.

### Pontos que justificam a reconstrução interna
1. Serviços de domínio muito extensos e com responsabilidades agrupadas: comercial (2.161 linhas), financeiro (1.661), autenticação/usuários (1.190), reservas (1.284), LGPD/pessoas (997) e migração/sistema (1.272).
2. App.tsx centraliza sessão, autenticação, navegação, estado de excursões e coordenação de módulos.
3. odysseyClient.ts concentra uma fachada extensa; deve permanecer como compatibilidade enquanto os módulos internos são reorganizados.
4. O adaptador de persistência e a camada de domínio precisam ter contratos mais explícitos para transações, erros, validação e leitura/escrita.
5. O teste de conexão considera permission-denied como conexão bem-sucedida. Isso pode mascarar configuração incorreta ou falta de acesso.
6. Existem artefatos antigos de Apps Script e cópias de auditorias dentro de public/assets/aistudio; devem ser inventariados e removidos do diretório público somente após verificar referências e necessidade de arquivo.
7. A auditoria técnica de 03/12 documenta a arquitetura antiga de Apps Script/Sheets e não deve ser tratada como descrição da arquitetura atual. O checklist de implantação Firebase é a referência mais atual, mas também precisa de revisão.

## 3. Estado das alterações pendentes

- **PR #6 — validação do cadastro de clientes:** aberta, 1 arquivo alterado, mergeable e CI concluída com sucesso. A lógica deve ser preservada ou reaplicada na reconstrução.
- **PR #7 — criação atômica de excursões:** aberta, não mesclada. O CI do commit atual 5707ad48d635222742252ade530a38bc079d3eb6 falhou antes do build, na verificação TypeScript: firestore.rules.emulator.test.ts:96:35, acesso possivelmente indefinido em veiculoSnap.data(). Os testes seguintes foram ignorados. Não mesclar nem usar esse CI anterior como prova de aprovação.
- Nenhuma das duas PRs será mesclada automaticamente nesta reconstrução. Suas correções serão avaliadas e reaproveitadas seletivamente.

## 4. Arquitetura-alvo

Manter o stack atual e separar responsabilidades por camadas:

    src/
      app/                 # inicialização, sessão, rotas e composição
      modules/             # telas e componentes por módulo de negócio
      application/         # casos de uso e orquestração
      domain/              # entidades, regras puras, políticas e contratos
      infrastructure/
        firebase/           # Auth, Firestore, transações e adaptadores
      shared/
        components/         # componentes visuais reutilizáveis
        lib/                # dinheiro, datas, validação e utilitários
        errors/             # erros tipados e mensagens seguras
      types/                # contratos públicos de compatibilidade

A organização será aplicada gradualmente. Não mover centenas de arquivos de uma vez. O odysseyClient continuará como fachada temporária para evitar reescrever todas as telas simultaneamente.

### Regras obrigatórias
- Toda operação financeira usa centavos inteiros; nunca usar ponto flutuante como fonte de verdade.
- Operações que criam ou alteram registros relacionados devem definir explicitamente sua fronteira transacional.
- Leituras necessárias a uma transação devem respeitar as limitações reais do SDK Firestore.
- Regras Firestore permanecem fechadas por padrão e validam o esquema completo; não contornar falhas com permissões públicas ou validação apenas no frontend.
- A autorização deve ser consistente entre UI, casos de uso e regras do Firestore.
- Documentos existentes mantêm IDs, campos e semântica; alterações de esquema exigem compatibilidade retroativa e plano de migração testado.
- Dados sensíveis permanecem protegidos e minimizados conforme LGPD.
- Não introduzir Cloud Functions, Firebase Blaze, servidor próprio, Apps Script ou outro banco.

## 5. Ordem de execução

### Fase 0 — baseline e proteção
- Registrar a estrutura atual e os contratos Firestore usados em produção.
- Mapear coleções, documentos auxiliares, índices e dependências entre entidades.
- Identificar todos os pontos de leitura e gravação por módulo.
- Confirmar testes e build de referência na branch nova.
- Não acessar nem modificar dados de produção.

### Fase 1 — fundação técnica
- Padronizar erros de domínio e tradução de erros Firebase.
- Formalizar contratos de repositório e transação.
- Centralizar IDs, datas, dinheiro e validações puras.
- Corrigir o diagnóstico de conexão para distinguir conexão, falta de permissão e indisponibilidade.
- Criar testes unitários para esses contratos.

### Fase 2 — núcleo operacional
- Reconstruir o serviço único de excursões, reunindo cadastro/edição/cancelamento, frota e agenda, capacidade, assentos, roteiro, embarques, serviços e todo o cálculo econômico da excursão. O cálculo de custos permanece no domínio de excursões, integrado ao financeiro apenas para registrar despesas, pagamentos e valores realizados — não será criado um serviço de custos de excursão separado.
- Definir transação única e verificável para cada comando operacional.
- Cobrir regras Firestore no emulador e concorrência.
- Manter os mesmos DTOs e compatibilidade com as telas existentes.

### Fase 3 — pessoas e reservas
- Separar clientes, passageiros, dados sensíveis e consentimento.
- Reorganizar reservas, passageiros vinculados, assentos, embarque, check-in e cancelamentos.
- Testar crianças de colo, categorias tarifárias, troca de assento, pré-reserva e estorno.

### Fase 4 — financeiro e comercial
- Separar lançamentos, despesas, custos de excursão, pagamentos, alocações e estornos.
- Separar CRM, cotações, vendas, produtos e passeios.
- Garantir reconciliação e ausência de duplicidade.

### Fase 5 — sistema e qualidade
- Revisar usuários, permissões, auditoria, backup, restauração e LGPD.
- Revisar dashboard e relatórios usando dados reais, sem dados fictícios.
- Atualizar documentação e checklist de publicação.

## 6. Critérios de aceite por fase

Nenhuma fase será considerada concluída apenas porque o código compila. Exigir:
1. TypeScript sem erros.
2. Build de produção bem-sucedido.
3. Testes de domínio e interface pertinentes.
4. Testes de regras Firestore no emulador.
5. Testes de regressão dos fluxos preservados.
6. Revisão de compatibilidade dos documentos existentes.
7. Nenhuma alteração ou deploy em produção sem aprovação explícita.

## 7. Fora de escopo nesta reconstrução

- Alterar a identidade visual aprovada ou redesenhar o aplicativo sem necessidade.
- Criar dados fictícios para preencher dashboard.
- Trocar Firebase, Cloudflare Pages ou o plano gratuito.
- Apagar coleções, usuários, documentos ou branches existentes.
- Mesclar PRs antigas automaticamente.
- Implantar regras ou código diretamente no Firebase/Cloudflare.

## 8. Próxima entrega técnica

A próxima entrega deve ser a Fase 0: inventário dos contratos e das coleções Firestore, mapa de dependências entre módulos e baseline de testes na branch rebuild/core-foundation. Somente depois disso começa a alteração estrutural de código.
