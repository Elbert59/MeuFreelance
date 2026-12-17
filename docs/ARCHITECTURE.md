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
| Taxa de 10% só da empresa, total retido na criação da vaga | Diária integral atrai freelancer; retenção antecipada garante o pagamento e permite estorno de 100% em vaga não preenchida | Split do PSP (diária/freelancer, taxa/plataforma), nota e impostos só sobre a taxa |
| Crédito da empresa em vez de capturar taxa em cancelamento | Empresa não perde a taxa sem serviço e volta a publicar; crédito abate a próxima vaga automaticamente | Ledger financeiro auditável, expiração de crédito definida em termos |
| Checkout + confirmação em 48h com liberação automática | Freelancer não fica refém de empresa que some; contestação congela dentro do prazo | Job agendado/fila (hoje: avaliação preguiçosa), mediação admin, evidências da disputa |

## Fluxo principal

```
Empresa publica vaga (diária + taxa 10% RETIDOS) ─► Freelancer candidata ─► Empresa aceita (taxa capturada)
        │ vaga não preenchida: cancelar = estorno 100%              │ cancelar/falta: diária estornada, taxa em crédito
Empresa gera QR (5 min, uso único) ─► Freelancer escaneia ─► Serviço EM EXECUÇÃO
                                                      │
Freelancer marca concluído (checkout) ─► Empresa confirma em 48h ─► Diária LIBERADA + taxa capturada
                                      └► contesta: congelado ─► retira (libera) ou freelancer aceita estorno
                                      └► sem resposta em 48h: liberação automática
```

## Modelo de dados (produção)

`users(id, role, name, email unique, document unique, document_type, password_hash, verified, created_at)`
`jobs(id, company_id FK, title, category, location, description, daily_cents, fee_cents, total_cents, credit_applied_cents, charged_cents, status, created_at, cancelled_at)`
`applications(id, job_id FK, freelancer_id FK, message, status, unique(job_id, freelancer_id))`
`contracts(id, job_id FK, company_id FK, freelancer_id FK, status, checkin_at, checkout_at, confirm_deadline_at, completed_at, cancelled_by, dispute_reason, dispute_response)`
`payments(id, job_id FK, contract_id FK nullable, daily_cents, fee_cents, total_cents, credit_applied_cents, charged_cents, refunded_cents, credit_generated_cents, released_cents, fee_captured_cents, status, fee_status, psp_reference, idempotency_key unique, released_at, refunded_at)`
`credits(id, company_id FK, amount_cents, remaining_cents, source, created_at)` — ledger de créditos da empresa
`messages(id, from_id FK, to_id FK, body, created_at, read_at)`
`reviews(id, contract_id FK, from_id FK, to_id FK, rating 1-5, comment, created_at, unique(contract_id, from_id))`
`read_notifications(user_id FK, notification_id, read_at, PK(user_id, notification_id))`
`checkin_nonces(nonce PK, contract_id FK, freelancer_id FK, expires_at, used_at)`
`audit_log(id, actor_id, action, target_id, ip, created_at)` — append-only

## Publicar no GitHub

O projeto vive no repositório público `Elbert59/MeuFreelance` (branch `main`;
o projeto anterior está preservado na branch `backup-projeto-anterior`) e a
demo é servida pelo GitHub Pages a partir do `index.html` da raiz:
https://elbert59.github.io/MeuFreelance/

Antes de publicar, regenere a demo (`npm run build:demo`) e rode `npm test`.
O `.gitignore` já exclui `node_modules/` e `.env`. Nunca versione segredos reais.
