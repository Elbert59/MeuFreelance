# Arquitetura — Meu Free

## Decisões do MVP (e por quê)

| Decisão | Justificativa | Evolução em produção |
|---|---|---|
| Frontend e backend em pastas/projetos separados, comunicação só via API REST | Evita misturar código, permite escalar e trocar cada lado de forma independente | Frontend React/Next ou Vue/Nuxt; backend NestJS/Fastify |
| Backend Node.js sem framework (só `qrcode`) | Zero dependências desnecessárias no protótipo = superfície de ataque menor e instalação trivial | Framework com validação (Zod), ORM e migrations |
| Dados em memória | Testar fluxo/layout sem instalar banco | PostgreSQL + Redis (rate-limit, nonces, sessões) |
| Token assinado HMAC com expiração | Simples e suficiente para o MVP | Cookie httpOnly+Secure+SameSite, refresh token rotativo, revogação |
| Escrow simulado (status, sem dinheiro) | Validar a jornada sem risco financeiro/regulatório | PSP licenciado (Pix/cartão com split), webhooks assinados, idempotência |
| QR = token assinado + nonce de uso único + 5 min | Anti-fraude de presença sem hardware | + geofence opcional, foto de check-in, NFC/biometria |

## Fluxo principal

```
Empresa publica vaga ─► Freelancer candidata ─► Empresa aceita
                                                      │
                                          Contrato + pagamento RETIDO (escrow)
                                                      │
Empresa gera QR (5 min, uso único) ─► Freelancer escaneia ─► Serviço EM EXECUÇÃO
                                                      │
Empresa conclui ─► Pagamento LIBERADO ao freelancer
```

## Modelo de dados (produção)

`users(id, role, name, email unique, document unique, document_type, password_hash, verified, created_at)`
`jobs(id, company_id FK, title, category, location, description, budget_cents, status, created_at)`
`applications(id, job_id FK, freelancer_id FK, message, status, unique(job_id, freelancer_id))`
`contracts(id, job_id FK, company_id FK, freelancer_id FK, status, checkin_at, completed_at)`
`payments(id, contract_id FK, amount_cents, status, psp_reference, idempotency_key unique, released_at)`
`messages(id, from_id FK, to_id FK, body, created_at)`
`checkin_nonces(nonce PK, contract_id FK, freelancer_id FK, expires_at, used_at)`
`audit_log(id, actor_id, action, target_id, ip, created_at)` — append-only

## Publicar no GitHub

```bash
cd meu-free
git init && git add . && git commit -m "feat: MVP Meu Free (frontend + backend separados)"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/meu-free.git
git push -u origin main
```

O `.gitignore` já exclui `node_modules/` e `.env`. Nunca versione segredos reais.
