# RRBFY — Plano de melhoria e critérios de aceitação do rastreamento

## Escopo
Branch de preparação. Nenhuma alteração do comportamento de produção neste commit. Esta revisão não inclui dados de clientes, credenciais, IDs de contas ou tokens de teste. O objetivo é confiabilidade, transparência e respeito às restrições de privacidade aplicáveis.

## Fluxo atual (confirmado por leitura)
1. O script de UTMs transporta parâmetros de atribuição até o checkout.
2. `src/app/api/pixel.js/route.ts` fornece o script que inicializa o Pixel Meta no navegador, registra PageView e detecta cliques de checkout (incluindo URLs reconhecidas).
3. O checkout processa o pedido; os webhooks normalizam o pedido e atualizam o banco.
4. `src/app/api/webhooks/[platform]/route.ts` encaminha eventos Purchase à API de Conversões quando elegíveis.
5. `src/app/api/tests/route.ts` verifica a correlação do pedido com a campanha sintética de teste; não confirma a aceitação pela Meta.

## Backlog priorizado

| Prioridade | Ajuste | Critério de aceitação |
| --- | --- | --- |
| P0 | Distinguir aprovação do pagamento de pedido pendente | Um Pix gerado e não pago nunca é registrado como Purchase em produção. A métrica interna de pedidos pendentes permanece disponível. |
| P0 | Separar teste de produção | O código de teste CAPI é usado apenas em um teste intencionalmente iniciado e correlacionado. Dados reais não são reutilizados em testes; testes não criam vendas reais nem alteram métricas. |
| P0 | Registrar retorno da Meta | Diferenciar aceito, rejeitado, indisponível e não enviado. Registrar apenas status, código de erro sanitizado, contagem de eventos recebidos e identificador técnico opaco. Nunca registrar tokens nem payloads com dados pessoais. |
| P0 | Respeitar controles de privacidade | Não enviar dados que revelem ou permitam inferir crenças religiosas, saúde ou outras categorias sensíveis. Não mascarar, trocar domínio, redirecionar ou classificar incorretamente uma fonte para contornar restrições da Meta. Honrar consentimento e a política de retenção aplicável. |
| P1 | Revisar desduplicação | Mapear primeiro as fontes efetivas de cada evento. Para a mesma ocorrência permitida enviada nos dois canais, usar o mesmo event_name e event_id; não confundir eventos distintos. Evitar criar um segundo canal se não houver justificativa. |
| P1 | Revisar regras de checkout | Cobrir URL de checkout real, regras de texto e cliques irrelevantes; não disparar em links de conteúdo. Distinguir clique de confirmação de chegada ao checkout no diagnóstico. |
| P1 | Clarificar os modos de entrega | O modo somente servidor atualmente não gera PageView e InitiateCheckout pelo script. Exibir precisamente quais eventos são suportados; não afirmar cobertura inexistente. |
| P1 | Correlacionar testes por ID | Identificar a tentativa, plataforma, dashboard e estágio correto. Não aprovar a tentativa mais recente apenas por nome genérico de campanha. |

## Interface proposta: Integrações → Testes
Exibir verificações independentes, com estados **não testado**, **aguardando**, **confirmado**, **rejeitado**, **indisponível**, **não aplicável**:
- Script presente e configuração ativa (não equivale a evento recebido pela Meta).
- Atribuição/UTMs preservadas no checkout.
- Webhook recebido e normalizado, com status do pedido.
- Envio CAPI e resposta HTTP da Meta, quando permitido.
- Verificação no Gerenciador de Eventos por código de teste, quando aplicável.

Não chamar a integração inteira de aprovada quando apenas o webhook ou um pedido pendente foi observado. Exibir que aceitação técnica pela API não garante atribuição de campanha ou elegibilidade para otimização. Uma verificação sem evento real deve usar transporte simulado e testes locais; uma validação externa deve usar ambiente apropriado, autorização explícita e dados sintéticos permitidos.

## Matriz de testes antes de publicar
- Pedido pendente, aprovado, reembolsado, duplicado e reprocessado.
- Teste identificado, teste inexistente e pedido real com código de teste configurado.
- API Meta: resposta de sucesso, rejeição, erro de rede, timeout e resposta inválida.
- Isolamento de dashboards e pixels; nenhuma propagação indevida entre produtos.
- Disparos no navegador: uma ocorrência por evento legítimo, regras de URL/texto, modo de entrega, consentimento e ausência de envio quando bloqueado.
- Verificação de que logs e respostas não contêm token, e-mail, URL com parâmetros pessoais ou informações sensíveis.
- Executar `npm test`, `npm run lint`, `npm run build` na versão do projeto; seguir AGENTS.md e consultar a documentação Next.js instalada antes de alterações de código.
- Revisão em branch e ambiente de teste isolado antes de qualquer merge ou deploy de produção.

## Estado
Auditoria estática de rotas e interface concluída. Implementação e testes executáveis ainda pendentes; não há garantia de alteração do comportamento de produção a partir deste documento.
