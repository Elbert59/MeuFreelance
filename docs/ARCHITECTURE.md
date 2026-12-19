# Arquitetura — Meu Free

## Decisões do MVP (e por quê)

| Decisão | Justificativa | Evolução em produção |
|---|---|---|
| Frontend e backend em pastas/projetos separados, comunicação só via API REST | Evita misturar código, permite escalar e trocar cada lado de forma independente | Frontend React/Next ou Vue/Nuxt; backend NestJS/Fastify |
| Backend Node.js sem framework (só `qrcode`) | Zero dependências desnecessárias no protótipo = superfície de ataque menor e instalação trivial | Framework com validação (Zod), ORM e migrations |
| Dados em memória | Testar fluxo/layout sem instalar banco | PostgreSQL + Redis (rate-limit, nonces, sessões) |
| Token assinado HMAC com expiração | Simples e suficiente para o MVP | Cookie httpOnly+Secure+SameSite, refresh token rotativo, revogação |
| Escrow simulado (status, sem dinheiro) | Validar a jornada sem risco financeiro/regulatório | PSP licenciado (Pix/cartão com split), webhooks assinados, idempotência |
| QR = token assinado `MF-` + nonce de uso único + 5 min | Anti-fraude de presença sem hardware | + geofence opcional, foto de check-in, NFC/biometria |
| Fonte única da interface: `frontend/` gera a demo em arquivo único (`npm run build:demo`) | Demo e sistema real não divergem; cópias geradas, nunca editadas à mão | Build com bundler (Vite) mantendo a mesma fonte |
| Notificações derivadas do estado + ids lidos por usuário | Sem fila/tabela de eventos no protótipo e sem aviso eterno | Tabela de notificações + push/e-mail transacional |
| Avaliações só pós-conclusão, 1 por parte por contrato | Reputação sem spam nem avaliação de serviço não entregue | Moderação, janela de edição, anti-retaliação (revelação simultânea) |
| Taxa de 10% só da empresa; vaga nasce aguardando pagamento simulado e só publica após confirmar | Diária integral atrai freelancer; a etapa de pagamento espelha o fluxo real e evita vaga publicada sem retenção; cancelar antes de pagar não cobra nada | Pix real via PSP licenciado com webhook assinado confirmando antes de publicar, expiração do QR, split (diária/freelancer, taxa/plataforma), nota e impostos só sobre a taxa |
| Crédito reservado na criação, consumido na confirmação do pagamento | Evita o mesmo crédito abater duas vagas pendentes; cancelar sem pagar restaura o saldo | Ledger financeiro auditável com reserva/consumo/liberação transacionais |
| Crédito da empresa em vez de capturar taxa em cancelamento | Empresa não perde a taxa sem serviço e volta a publicar; crédito abate a próxima vaga automaticamente | Ledger financeiro auditável, expiração de crédito definida em termos |
| Carteira derivada do estado (saldos/extrato calculados; só saques são registros novos) | Sem ledger duplicado no protótipo; disponível = liberado/estornado − saques, crédito de taxa não sacável | Conta de pagamento em PSP licenciado + ledger auditável; saque Pix real com KYC, limites e antifraude |
| Checkout + confirmação em 48h com liberação automática | Freelancer não fica refém de empresa que some; contestação congela dentro do prazo | Job agendado/fila (hoje: avaliação preguiçosa), mediação admin, evidências da disputa |

## Fluxo principal

```
Empresa cria vaga (AGUARDANDO PAGAMENTO, invisível) ─► confirma pagamento simulado ─► vaga PUBLICADA (diária + taxa 10% RETIDOS)
        │ cancelar antes de pagar = sem cobrança, crédito restaurado        │
        │ vaga publicada não preenchida: cancelar = estorno 100%            ▼
Freelancer candidata ─► Empresa aceita (taxa capturada) ─► cancelar/falta: diária estornada, taxa em crédito
Empresa gera QR (5 min, uso único) ─► Freelancer escaneia ─► Serviço EM EXECUÇÃO
                                                      │
Freelancer marca concluído (checkout) ─► Empresa confirma em 48h ─► Diária LIBERADA + taxa capturada
                                      └► contesta: congelado ─► retira (libera) ou freelancer aceita estorno
                                      └► sem resposta em 48h: liberação automática
```

## Modelo de dados (produção)

`users(id, role, name, email unique, document unique, document_type, password_hash, verified, created_at)`
`jobs(id, company_id FK, title, category, location, description, daily_cents, fee_cents, total_cents, credit_applied_cents, charged_cents, simulated_pix_code, status, created_at, paid_at, published_at, cancelled_at)` — status inclui `aguardando_pagamento`
`applications(id, job_id FK, freelancer_id FK, message, status, unique(job_id, freelancer_id))`
`contracts(id, job_id FK, company_id FK, freelancer_id FK, status, checkin_at, checkout_at, confirm_deadline_at, completed_at, cancelled_by, dispute_reason, dispute_response)`
`payments(id, job_id FK, contract_id FK nullable, daily_cents, fee_cents, total_cents, credit_applied_cents, charged_cents, refunded_cents, credit_generated_cents, released_cents, fee_captured_cents, status, fee_status, simulated_pix_code, psp_reference, idempotency_key unique, paid_at, released_at, refunded_at)` — status inclui `aguardando_pagamento_simulado` e `cancelado_sem_cobranca`
`credits(id, company_id FK, amount_cents, remaining_cents, source, created_at)` — ledger de créditos da empresa
`withdrawals(id, user_id FK, amount_cents, pix_key_type, pix_key_masked, status, psp_reference, idempotency_key unique, created_at)` — saques (simulados no protótipo)
`messages(id, from_id FK, to_id FK, body, created_at, read_at)`
`reviews(id, contract_id FK, from_id FK, to_id FK, rating 1-5, comment, created_at, unique(contract_id, from_id))`
`read_notifications(user_id FK, notification_id, read_at, PK(user_id, notification_id))`
`checkin_nonces(nonce PK, contract_id FK, freelancer_id FK, expires_at, used_at)`
`audit_log(id, actor_id, action, target_id, ip, created_at)` — append-only

## Publicar no GitHub

O projeto vive no repositório público `Elbert59/MeuFreelance` (branch `main`;
o projeto anterior está preservado na branch `backup-projeto-anterior`) e a
**página oficial de lançamento em Maringá/PR** é servida pelo GitHub Pages a
partir do `index.html` da raiz: https://elbert59.github.io/MeuFreelance/
Ela não tem backend: capta interesse pelos contatos oficiais. O app interno
(`frontend/app.html` + `app.js`) fica atrás das flags de
`frontend/config.js`, com cliente de API isolado (`frontend/api-client.js`),
pronto para ligar ao backend de produção; a demo de desenvolvimento
(`frontend/demo.html`) não é servida na página pública.

Antes de publicar, regenere a página oficial (`npm run build:official`) e
rode `npm test`.
O `.gitignore` já exclui `node_modules/` e `.env`. Nunca versione segredos reais.
