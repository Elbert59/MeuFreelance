# Segurança — modelo de ameaças, reforços e caminho para produção

> Segurança não é "invasão impossível": é **redução de risco em camadas**
> (autenticação, autorização, validação, limites, monitoramento), assumindo
> que alguma camada pode falhar. Este documento separa o que o protótipo já
> faz, o que a auditoria de 2026-12-18 reforçou e o que **só produção** resolve.

## Modelo de ameaças (resumo)

| Ativo | Ameaça principal | Camadas atuais |
|---|---|---|
| Contas (empresa/freelancer) | Credential stuffing, enumeração de e-mail/documento, token roubado/forjado | scrypt+salt, login genérico + hash descartável (timing), rate-limit por IP e por e-mail, token HMAC com expiração e revogação no logout, segredo forte obrigatório em produção |
| Vagas/candidaturas/contratos | IDOR (agir no recurso de outro), aceite duplo, transição inválida | RBAC + dono/vínculo conferido em toda rota (terceiro = 404), máquina de estados (409), auditoria |
| Dinheiro (simulado hoje) | Liberar/estornar unilateral, replay, valor adulterado | Valores calculados no servidor, escrow simulado com estados, disputa congela, saídas previstas apenas |
| Check-in presencial | Print/replay do QR, força bruta, outra pessoa no lugar | Token assinado + nonce uso único + 5 min + vínculo contrato/freelancer, código novo invalida o anterior, rate-limit |
| Mensagens | Spam e golpe (levar para fora da plataforma) | Só com vínculo (candidatura pendente/aceita ou contrato), rate-limit, aviso anti-golpe na tela |
| Navegador do usuário | XSS (nome/descrição/mensagem/foto), clickjacking, exfiltração | Escape consistente, foto só data URL validada, CSP restritiva (demo: `connect-src 'none'`), `X-Frame-Options`/frame-ancestors, Referrer-Policy |
| Servidor/API | DoS (payload gigante, JSON malformado, conexões lentas, hash caro), prototype pollution, CORS aberto | Tetos em bytes por rota, JSON estrito, chaves perigosas recusadas, timeouts, CORS por lista, rate-limits, poda de mapas |
| Dados pessoais | Vazamento de CPF/CNPJ, e-mail, hash | Documento mascarado, listagem pública sem código de pagamento/e-mail/documento/hash, erros genéricos, log sem corpo da requisição |

## Auditoria e reforço de 2026-12-18 (o que mudou)

Achados corrigidos, do mais grave ao menor:

1. **Segredo de assinatura com default conhecido** — sem `APP_SECRET`, o código
   usava um segredo público do repositório: qualquer pessoa forjaria tokens se
   o backend fosse exposto sem `NODE_ENV=production`. Agora: produção exige
   `APP_SECRET` forte (≥ 32 caracteres, nunca o placeholder) e **não sobe** sem
   ele; desenvolvimento sem segredo usa um aleatório efêmero por processo.
2. **Contas demo com senha conhecida e `verified=true` no seed** — em produção
   o seed **não roda** (só com opt-in explícito `ALLOW_DEMO_SEED=true` para
   ambiente de demonstração); `SEED_DEMO=false` desliga em qualquer ambiente.
3. **Enumeração de usuários** — login respondia rápido demais para e-mail
   inexistente (sem scrypt) e o cadastro dizia se era e-mail ou documento
   duplicado. Agora: hash descartável iguala o tempo, mensagens genéricas nos
   dois fluxos e limite de falhas por e-mail (além do limite por IP).
4. **Mensagens sem vínculo** — qualquer empresa/freelancer abordava qualquer
   outro (spam/golpe). Agora só conversa quem tem candidatura pendente/aceita
   ou contrato; o botão Mensagem saiu do card da vaga e vive na candidatura.
5. **Validação de entrada frouxa** — campos sem limite/tipo (nome, título,
   descrição, diária absurda, senha gigante para DoS no hash). Agora: texto
   estrito com limites, diária entre R$ 1,00 e R$ 100.000,00, senha de 10 a
   128 caracteres, busca/filtros limitados, motivo de recusa só da lista.
6. **Corpo da requisição** — JSON malformado virava 500, payload contava
   caracteres e aceitava array/`__proto__`. Agora: teto em bytes por rota,
   objeto simples obrigatório, chaves perigosas recusadas, 400 genérico,
   POST só com `Content-Type: application/json` (415), URL e método limitados.
7. **Token sem revogação** — sair só limpava o aparelho. Agora o logout revoga
   todos os tokens da conta (`tokenVersion`); token de check-in não autentica;
   cabeçalho/algoritmo/expiração são conferidos estritamente.
8. **QR/check-in** — gerar código novo não invalidava o anterior e nonces
   acumulavam sem poda. Agora invalida, poda expirados e tem rate-limit por
   conta (gerar e tentar), além do anti-replay que já existia.
9. **Vazamento na listagem pública** — vagas abertas expunham o código de
   pagamento (fictício) e valores internos de cobrança/crédito. Removidos da
   visão pública; só a empresa dona vê os seus.
10. **Headers/CSP** — API ganhou CSP `default-src 'none'`, Permissions-Policy,
    COOP, `Vary: Origin` e HSTS em produção; o frontend ganhou CSP própria e
    a **demo pública** roda com `connect-src 'none'` (nenhuma conexão de rede:
    nada sai do navegador). Servidor estático de dev virou allowlist com
    contenção de caminho (sem path traversal, sem servir `server.mjs`).
11. **Demo pública** — senhas de contas criadas na demo ficavam em **texto puro**
    no `localStorage` e o "token" era o id do usuário. Agora: salt+hash
    SHA-256 (migração automática apaga o texto puro antigo), sessão aleatória
    com expiração de 2h e revogação no logout, IDs/nonces com aleatoriedade
    criptográfica. Continua sendo simulação local: **não use dados reais**.
12. **Abuso/DoS** — rate-limits novos (criar vaga, candidatar, mensagens,
    avaliações, gerar QR), poda do mapa do limitador, timeouts de conexão
    (slow-loris), teto da auditoria em memória e base da API do frontend só
    aceita `localhost` (valor adulterado não desvia senha/token).

Cobertura: `backend/test/security.test.js` (login sem enumeração, cadastro
genérico, headers/CORS, payload/JSON/prototype pollution, token
adulterado/expirado/revogado, IDOR, mensagens com vínculo, vazamento na
listagem pública, QR anti-replay/força bruta, escape XSS/foto e travas de
produção via subprocesso). `npm audit` foi tentado na auditoria e o endpoint
do registro respondeu **403 (política do ambiente)** — resultado não
inventado; a única dependência de produção é `qrcode`.

## Já existia antes (mantido)

- Cadastro por perfil (empresa só CNPJ; freelancer CPF/CNPJ) com dígitos
  verificadores e unicidade; checksum **não** prova existência/titularidade.
- Senhas com scrypt + salt aleatório; token HMAC-SHA256 com expiração de 2h e
  comparação em tempo constante; RBAC em todas as rotas.
- QR de check-in assinado, uso único, 5 minutos, vinculado a contrato e
  freelancer; foto de perfil com mime/magic bytes/tamanho validados no servidor.
- Taxa de 10% só da empresa com estados financeiros no servidor, pagamento
  simulado antes de publicar (código `SIMULADO-…`, nunca Pix válido), estornos
  e crédito sem liberação unilateral em disputa; carteira/saque simulados com
  chave Pix validada e mascarada; avaliações só após conclusão, uma por parte.
- Documento mascarado para terceiros; auditoria das ações críticas.

## Limitações honestas do protótipo (não é produção)

- **Dados em memória** no backend (somem ao reiniciar) e **localStorage** na
  demo. Token no `localStorage` do frontend é vulnerável se um XSS passar —
  mitigado por escape + CSP, resolvido em produção com cookie httpOnly.
- **Rate-limit e nonces em memória**: não compartilham entre instâncias e
  zeram no restart. **scrypt síncrono** bloqueia o event loop por dezenas de
  ms (limitado por rate-limit e tamanho da senha).
- **Sem KYC**: `verified` só é verdadeiro nas contas demo do seed; cadastro
  novo nasce não verificado. Sem verificação de e-mail/telefone, sem 2FA.
- **Sem dinheiro real**: escrow, Pix e saque são simulados; nenhum saldo é
  custodiado. Foto fica em memória/localStorage, sem antivírus/reencode.
- **Demo pública**: quem tem o link entra nas contas demo (senha conhecida por
  desenho) e mexe só nos dados do próprio navegador. Não há segredo, chave ou
  dado real no código publicado — e nunca deve haver.

## Obrigatório antes de produção (checklist)

1. **Identidade (KYC)**: consulta oficial (Receita/Serpro ou provedor KYC),
   documento + selfie com prova de vida, verificação de e-mail/telefone (OTP).
2. **Autenticação forte**: 2FA (TOTP), cookie `httpOnly+Secure+SameSite`,
   refresh token rotativo com revogação e detecção de reuso, bloqueio
   progressivo e alertas de login.
3. **Pagamentos regulados**: PSP/instituição autorizada pelo Banco Central,
   Pix/cartão com split/escrow do PSP, webhooks assinados, `idempotency-key`,
   conciliação; vaga só publica após webhook confirmado. Taxa cobre PSP e
   impostos sobre a taxa (validar com contador/advogado). Saque só para chave
   do titular verificado, com limites e antifraude. Disputa com mediação
   administrativa, evidências e prazos nos termos.
4. **Banco e infraestrutura**: PostgreSQL (migrations, backups testados),
   Redis (rate-limit, nonces, sessões), HTTPS em tudo, segredos em cofre,
   WAF/DDoS, `APP_SECRET` rotacionável e seed demo desligado.
5. **LGPD**: base legal, privacidade, minimização, criptografia de CPF/CNPJ em
   repouso, exclusão/exportação, DPO, registro de tratamento; geolocalização
   só com consentimento e finalidade clara.
6. **Anti-fraude**: geofence opcional no check-in, foto com timestamp,
   moderação de mensagens, limites por conta nova, reputação anti-manipulação.
7. **Qualidade/operação**: CI com testes + `npm audit` + SAST/DAST, pentest
   antes do lançamento, logs estruturados sem dados sensíveis, monitoramento
   e alertas, plano de resposta a incidentes e de rotação de segredos.
8. **Jurídico/tributário**: termos de uso, contrato de prestação, nota fiscal
   (MEI/CNPJ), retenções e responsabilidade trabalhista.

## Ameaças do QR (desenho)

| Ameaça | Mitigação |
|---|---|
| Foto do QR para outra pessoa ir no lugar | Vinculado ao freelancer contratado; só a conta dele faz check-in |
| Reutilizar o mesmo QR | Nonce de uso único consumido no servidor |
| QR vazado/printado usado depois | Validade de 5 minutos; gerar novo invalida o anterior |
| Empresa "confirma" sem o freelancer ir | Check-in exige a conta do freelancer; auditoria registra quem/quando |
| Força bruta de códigos | Token assinado não adivinhável + rate-limit por IP e por conta |
