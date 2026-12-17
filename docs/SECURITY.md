# Segurança — o que já existe e o que falta para produção

## Já implementado neste protótipo

- **Cadastro por perfil**: empresa somente CNPJ; freelancer CPF ou CNPJ, com validação
  dos dígitos verificadores e unicidade de e-mail/documento.
- **Senhas**: hash scrypt com salt aleatório; política mínima (10+ caracteres, maiúscula,
  minúscula, número). Senha nunca trafega de volta nem é registrada em log.
- **Sessão**: token assinado (HMAC-SHA256) com expiração de 2h; verificação em tempo constante.
- **Autorização (RBAC)**: empresa não se candidata; freelancer não publica vaga nem gera QR;
  cada um só vê os próprios contratos/pagamentos/mensagens.
- **QR de check-in anti-fraude**: token assinado, **uso único** (nonce consumido no servidor,
  anti-replay), validade de **5 minutos**, vinculado ao contrato **e** ao freelancer contratado.
  Print/foto do QR expira rápido e não serve para outra pessoa nem para um segundo uso.
- **Rate-limit** em login, cadastro e check-in; mensagem de login genérica (não revela se o e-mail existe).
- **Headers de segurança** (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `no-store`)
  e **CORS restrito** às origens configuradas.
- **Privacidade**: CPF/CNPJ mascarado para outros usuários; limite de tamanho de payload/mensagens.
- **Auditoria**: registro das ações críticas (cadastro, login, vaga, aceite, QR, check-in, liberação, avaliação).
- **Regras financeiras com transição de estado**: taxa de 10% só da empresa,
  vaga nasce aguardando o **pagamento simulado** (código Pix fictício
  `SIMULADO-…`, nunca um payload Pix válido; invisível e sem candidaturas até
  confirmar, só a empresa dona paga/cancela, pagar de novo = 409, cancelar
  antes de pagar não cobra nada e restaura o crédito reservado), total retido
  após a confirmação, estorno de 100% em vaga não preenchida,
  cancelamento/falta com diária estornada e taxa em crédito, checkout com
  confirmação em 48h e liberação automática, contestação que congela o valor.
  Só as partes agem no contrato (terceiro recebe 404), transição inválida
  recebe 409 e toda ação financeira simulada entra na auditoria. Nenhum lado
  libera ou estorna unilateralmente durante uma disputa fora das saídas
  previstas (retirar a contestação ou aceitar o estorno).
- **Carteira e saque simulado**: saldos derivados dos contratos/pagamentos
  (freelancer: diárias liberadas − saques; empresa: estornos − saques; crédito
  de taxa não é sacável), extrato sem números inventados, saque só do próprio
  saldo (valor/chave validados, chave Pix mascarada no registro, rate-limit,
  auditoria). Nenhum Pix real é enviado e nenhum saldo real é custodiado.
- **Reputação com regra**: avaliações só após a conclusão do serviço, somente pelas
  partes do contrato e uma por parte (duplicada e terceiro sem vínculo são
  recusados); a média aparece no perfil. Notificações derivadas do estado são
  marcáveis como lidas, sem aviso eterno.

## Obrigatório antes de produção (checklist)

1. **Identidade (KYC)**: checksum de CPF/CNPJ não prova existência nem titularidade.
   Integrar consulta oficial (Receita/Serpro ou provedor KYC), validação de documento +
   selfie com prova de vida, e verificação de e-mail/telefone (OTP).
2. **Autenticação forte**: 2FA (TOTP), cookie httpOnly+Secure+SameSite em vez de
   `localStorage`, refresh token rotativo com revogação, bloqueio progressivo de conta.
3. **Pagamentos regulados**: nunca movimentar dinheiro sem PSP/instituição de pagamento
   autorizada pelo Banco Central. Usar Pix/cartão com split/escrow do PSP (diária ao
   freelancer, taxa de 10% à plataforma), webhooks com assinatura verificada,
   `idempotency-key` em toda operação financeira e conciliação. A vaga só
   publica após o webhook assinado do PSP confirmar o Pix (com expiração do
   QR e reconciliação de pagamentos pendentes); nunca confiar na confirmação
   do cliente. A taxa precisa
   cobrir custo do PSP/split e impostos sobre a taxa (nota sobre os R$ 10, não
   sobre os R$ 110) — validar com contador/advogado, sem presumir alíquota.
   Saldo de carteira em produção só existe em conta de pagamento do PSP;
   saque exige chave Pix do titular verificado (KYC), limites, antifraude e
   idempotência. Disputa em produção exige mediação administrativa com evidências e prazos
   nos termos de uso; crédito precisa de ledger auditável e regra de expiração.
4. **Banco e infraestrutura**: PostgreSQL com migrations e backups testados, Redis para
   rate-limit/nonces, HTTPS (TLS) em tudo, segredos em cofre (não em `.env` no servidor),
   WAF e proteção DDoS.
5. **LGPD**: base legal, política de privacidade, minimização de dados, criptografia de
   CPF/CNPJ em repouso, direito de exclusão/exportação, DPO e registro de tratamento.
   Geolocalização no check-in só com consentimento explícito e finalidade clara.
6. **Anti-fraude adicional**: geofence opcional no check-in, foto com timestamp,
   moderação de mensagens (golpes fora da plataforma), limites por conta nova,
   análise de comportamento e proteção da reputação já existente contra
   manipulação (contas falsas, retaliação, compra de avaliações).
7. **Qualidade**: testes de integração/E2E, SAST/DAST e `npm audit` no CI (GitHub Actions),
   logs estruturados sem dados sensíveis, monitoramento e alertas.
8. **Jurídico/tributário**: termos de uso, contrato de prestação, emissão de nota fiscal
   (MEI/CNPJ), retenções e responsabilidade trabalhista — validar com advogado/contador.

## Ameaças consideradas no desenho do QR

| Ameaça | Mitigação |
|---|---|
| Freelancer manda foto do QR para outra pessoa ir no lugar | QR vinculado ao freelancer contratado; só a conta dele faz check-in |
| Reutilizar o mesmo QR em outro dia/serviço | Nonce de uso único consumido no servidor |
| QR vazado/printado e usado depois | Validade de 5 minutos |
| Empresa gera QR e “confirma” sem o freelancer ir | Check-in exige a conta do freelancer; auditoria registra quem/quando |
| Força bruta de códigos | Token assinado (não adivinhável) + rate-limit |
