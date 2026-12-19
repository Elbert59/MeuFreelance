# Meu Free — lançamento em Maringá/PR

**Página oficial:** https://elbert59.github.io/MeuFreelance/ — página de
lançamento e captação de interesse em **Maringá/PR**, com contatos oficiais
(WhatsApp (44) 98855-3012 e elbertfigueiredo59@gmail.com). Os botões
"Quero contratar" e "Quero trabalhar" e a lista de interesse abrem o WhatsApp
do visitante com mensagem pronta por perfil; **nada é enviado para servidor
nenhum** e nenhum documento, senha ou pagamento é coletado.

> ⚠️ Ainda **não há backend em produção**: ninguém se cadastra, contrata ou
> paga pela página oficial. Ela apresenta o produto e capta interesse até o
> lançamento. O app interno completo (empresa CNPJ publica vaga, freelancer
> CPF/CNPJ se candidata, check-in por QR, contrato com aceite dos dois lados,
> taxa de 10% só da empresa com diária integral do freelancer) está preservado
> no código, atrás das flags de `frontend/config.js`, pronto para ligar ao
> backend depois. A demo de desenvolvimento (`frontend/demo.html`) continua no
> repositório só como referência de teste de fluxo — **não é a página pública**.

## Estrutura pronta para o backend

- `frontend/config.js` — configuração única: `mode: "lancamento"`,
  `apiBaseUrl: ""`, cidade/estado, contatos oficiais e feature flags
  (`cadastro`, `pagamentos`, `appInterno`) desligadas.
- `frontend/launch.js` — página oficial de lançamento (o que o visitante vê).
- `frontend/api-client.js` — cliente de API isolado; o app interno só fala
  com o backend por ele. Base só da configuração (HTTPS ou localhost em dev),
  nunca de armazenamento local/URL.
- `frontend/app.html` + `frontend/app.js` — app interno preservado, atrás de
  flag; em desenvolvimento roda contra a API local (`npm run dev`).
- `scripts/build-official.mjs` — gera o `index.html` da raiz (GitHub Pages)
  só com página oficial + CSS + config; trava de build recusa texto de
  demonstração/simulação na página servida.
- `scripts/build-demo.mjs` — gera só a demo de desenvolvimento
  (`frontend/demo.html`), fora da página pública.

### Como ligar o backend depois

1. Subir backend de produção (PostgreSQL com backup, sessões seguras, 2FA —
   fases 2–3 do plano de produção) e PSP/KYC reais (fases 4–5).
2. Em `frontend/config.js`: `apiBaseUrl` com a origem HTTPS da API,
   `mode: "app"` e flags `cadastro`/`pagamentos`/`appInterno` em `true`.
3. Incluir a origem da API no `connect-src` da CSP (`frontend/index.html`,
   `frontend/app.html`, `scripts/build-official.mjs`).
4. Servir o app interno (`frontend/app.html`) no lugar da página de
   lançamento e rodar `npm run build:official`/`npm test` antes de publicar.
5. Variáveis do backend: `APP_SECRET` forte obrigatório em produção e seed
   demo desligado (ver `docs/SECURITY.md` e `.env.example`, se presente).

## Reforço de segurança (2026-12-18, auditoria completa)

Auditoria de backend, frontend e demo pública, com correções em paridade e
testes novos em `backend/test/security.test.js` (detalhes e modelo de ameaças
em `docs/SECURITY.md`). Resumo:

- **Segredo e seed com trava de produção**: sem `APP_SECRET` forte o servidor
  não sobe em produção; contas demo (senha conhecida) não são criadas em
  produção (`SEED_DEMO=false` desliga em qualquer ambiente).
- **Login/cadastro sem enumeração**: resposta e tempo iguais para e-mail
  inexistente ou senha errada; cadastro duplicado genérico; limite de falhas
  por e-mail além do limite por IP.
- **Mensagens só com vínculo** (candidatura pendente/aceita ou contrato):
  ninguém aborda estranhos — principal defesa contra spam/golpe. A conversa
  abre pela candidatura, não pelo card da vaga.
- **Validação estrita** de tipos/tamanhos em todos os campos, teto de diária,
  corpo JSON com limite em bytes e chaves perigosas recusadas, POST só em JSON.
- **Token revogável**: sair invalida todos os tokens da conta no servidor.
- **QR mais fechado**: código novo invalida o anterior; rate-limit ao gerar e
  ao tentar check-in. Listagem pública sem código de pagamento nem dados
  pessoais.
- **CSP restritiva** no frontend e demo pública com `connect-src 'none'`
  (nada sai do navegador); senhas da demo com salt+hash (migração apaga o
  texto puro antigo) e sessão aleatória com expiração.
- Continua protótipo: dados em memória/localStorage, escrow/Pix simulados,
  sem KYC/2FA. Produção exige o checklist de `docs/SECURITY.md`.

## Contrato de prestação de serviço (2026-12-19)

Aceite explícito dos dois lados, em paridade demo × sistema real:

- **Empresa**: ao preencher a vaga, antes do pagamento simulado, lê o
  contrato com os dados daquela vaga e marca "Li e aceito o contrato"
  (nunca pré-marcado).
  Sem aceitar, a vaga não nasce e nenhum crédito é reservado. Voltar não
  perde o preenchido.
- **Freelancer**: ao se candidatar, lê o mesmo contrato com os dados da vaga
  (diária integral que recebe, taxa paga pela empresa) e aceita antes de
  enviar. Sem aceitar, a candidatura não é enviada.
- **Cláusulas curtas** (versão atual `v2`; a `v1` foi a primeira publicada
  e aceites nela continuam consultáveis como `v1` — a `v2` só ajustou a
  apresentação, sem mudar as cláusulas): serviço eventual e autônomo, sem
  vínculo nem exclusividade; liberdade de recusar/atender outras empresas;
  diária integral e taxa de 10% só da empresa; retenção simulada e liberação
  na confirmação ou em 48h; check-in por QR/código; cancelamento, falta,
  estorno e crédito; responsabilidades e EPI; nota/recibo conforme o caso;
  nada de pagamento por fora; LGPD e mediação em disputa.
- **Registro**: cada aceite guarda quem aceitou, vaga, data/hora, versão,
  snapshot dos dados essenciais e hash do conteúdo. Aceite duplicado não
  duplica o registro. Consulta posterior em "Ver contrato aceito" (Minhas
  vagas, Candidaturas e Contratos), só pelas partes — terceiro recebe 404,
  sem documento completo nem e-mail de terceiros.
- **Vagas antigas** (seed/demo anterior): exibem "aceite não registrado (vaga
  anterior a esta versão)" — nenhum aceite retroativo é inventado.
- **Ressalva jurídica (registro interno, fora da interface)**: é um **modelo
  de demonstração**. Precisa de validação de advogado antes de qualquer uso
  real e **não garante** ausência de vínculo ou de processo trabalhista: na
  Justiça do Trabalho, a realidade do serviço (subordinação, continuidade,
  exclusividade) prevalece sobre o papel. A pedido do dono do produto
  (2026-12-19), esse aviso não é exibido nas telas do site.

## Teste rápido no celular (sem instalar nada)

O link público https://elbert59.github.io/MeuFreelance/ é a **página oficial
de lançamento** (arquivo único gerado por `npm run build:official`). Para
testar o fluxo completo do app interno, abra `frontend/demo.html` (demo de
desenvolvimento em arquivo único, mock no navegador) ou rode `npm run dev` e
acesse o app interno servido junto do backend local.

## Novidades da demonstração (2026-12-16)

A demo em arquivo único (`index.html` da raiz / `frontend/demo.html`, publicada no
GitHub Pages) ganhou visual novo e telas novas, sem mudar as regras do produto:

- **Visual**: identidade mais moderna (gradientes, cards, avatar com iniciais),
  barra de navegação inferior no celular, estados vazios ilustrados, status em
  português, alvos de toque ≥ 44px, foco visível e labels acessíveis.
- **Perfil**: dados da conta, documento mascarado, reputação e resumo da atividade.
- **Financeiro** (evolução de Pagamentos): totais retidos/liberados do escrow
  **simulado**, calculados dos contratos reais da demonstração.
- **Avaliações**: após concluir um serviço, empresa e freelancer se avaliam
  (1–5 estrelas + comentário, uma vez por contrato); média aparece no Perfil.
- **Avisos**: avisos derivados do estado da conta (candidaturas, check-in
  pendente, pagamento liberado, avaliações pendentes, mensagens).
- **Visão geral**: ações rápidas e alerta de notificações.
- Código de check-in da demo agora tem prefixo `MF-` (uso único, 5 minutos).
- Bancos salvos por versões anteriores da demo são migrados automaticamente
  (coleções novas criadas sem apagar os dados existentes).

> Na época, as telas novas viviam só na demonstração. A paridade com o
> frontend/backend separados foi feita em 2026-12-17 (seção abaixo).

## Correções rápidas (2026-12-17, após auditoria)

- **Aceite duplo corrigido** (backend e demo): aceitar uma candidatura preenche a
  vaga, recusa automaticamente as demais pendentes e um segundo aceite na mesma
  vaga retorna `409`, sem gerar outro contrato/escrow. Coberto por teste novo.
- **Texto de segurança da landing da demo** agora separa o que vale "nesta
  demonstração" (dados só no navegador, escrow simulado, não use dados reais) do
  que vale "no projeto completo" (hash scrypt, token assinado, rate-limit,
  auditoria) — a demo não promete o que não faz.
- **Câmera do leitor de QR desliga** ao trocar de aba, sair da tela ou tocar em
  "Desligar câmera" (demo e `frontend/app.js`), parando todas as tracks.
- **Notificações marcáveis como lidas** na demo (individual ou todas; aviso lido
  não reaparece) e **mensagens com flag de leitura** (`readAt`) na demo e no
  backend (`POST /api/messages/read`); o dashboard conta só as não lidas.
- **Meta tags** na demo: description, Open Graph, `theme-color` e favicon
  embutido (arquivo continua único e offline).
- **Resíduos de sessão**: logout limpa o destinatário de mensagem (`msgTo`) e a
  leitura de sessão/banco do `localStorage` é protegida contra dado corrompido
  ou formato inválido, sem travar a tela.

## Paridade demo × sistema real (2026-12-17)

O que se aprova na demo é o que o sistema real faz:

- **Backend** ganhou as rotas `GET /api/profile`, `GET /api/finance`,
  `GET/POST /api/reviews` e `GET /api/notifications` +
  `POST /api/notifications/read`, com as mesmas regras da demo: avaliação só
  após a conclusão, só pelas partes do contrato e uma por parte (duplicada =
  `409`); notificações derivadas do estado (incl. candidatura recusada) e
  marcáveis como lidas; financeiro calculado dos contratos e rotulado como
  simulação (`simulated: true`). O código de check-in do backend também passou
  a ter prefixo `MF-` (o QR carrega o código completo).
- **Frontend separado** (`frontend/app.js` + `styles.css`) recebeu o visual novo
  e as telas Perfil, Financeiro, Avaliações e Notificações consumindo a API real
  (sem mock), com barra inferior no celular e o mesmo padrão de acessibilidade.
  Textos que diferem entre demo e protótipo (ex.: onde os dados ficam) são
  escolhidos pela flag `window.__MEU_FREE_DEMO__`, ligada só na demo gerada.
- **Fonte única da demo**: `frontend/index.html` + `styles.css` + `app.js` +
  `demo-mock.js` são a fonte; `npm run build:demo`
  (`scripts/build-demo.mjs`) embute CSS/JS/mock e gera as cópias idênticas
  `index.html` (raiz), `frontend/demo.html` e `../meu-free-demo.html`.
  **Não edite as cópias geradas** — edite as fontes e rode o build (idempotente).
- Testes: 10/10 no backend (novos: avaliações, perfil/reputação, notificações
  com leitura, financeiro) + smoke do mock e dos servidores locais.

Continua fora de produção: escrow simulado, dados do backend em memória, sem
KYC/2FA/Pix real (veja `docs/SECURITY.md`).

## Pagamento simulado antes de publicar (2026-12-17)

Feedback de teste: a vaga publicava sozinha, sem nenhuma tela de pagamento.
Agora o fluxo espelha o real (tudo simulado, nenhum Pix de verdade):

1. Empresa cria a vaga → ela nasce **aguardando pagamento**: não aparece para
   freelancers e não aceita candidaturas.
2. Tela de **pagamento simulado** mostra diária + taxa de 10% − crédito = total,
   com QR/código Pix **fictício** (`SIMULADO-…`, nunca um payload Pix válido).
3. **Confirmar pagamento simulado** → vaga publicada e total retido em escrow
   simulado. **Cancelar** antes de pagar → nenhuma cobrança e o crédito
   reservado é restaurado.
4. Crédito da empresa é reservado na criação, consumido de fato na
   confirmação e restaurado no cancelamento sem pagamento; se cobrir 100% do
   total, a confirmação é um toque, sem fingir cobrança (total R$ 0,00).
5. Vaga aguardando pagamento fica listada em *Minhas vagas* para retomar
   ("Pagar agora") ou cancelar; não expira sozinha no protótipo (em produção,
   o QR Pix real teria expiração). A Carteira mostra o pendente separado do
   retido, e há notificações de pagamento pendente/confirmado/cancelado sem
   cobrança.

Em produção, esta etapa seria Pix real via PSP licenciado, com a vaga só
publicando após o webhook assinado de confirmação do pagamento.

## Taxa de 10%, estornos, crédito e disputa (2026-12-17)

Política implementada em paridade (backend, frontend separado e demo):

| Situação | Diária | Taxa de 10% |
|---|---|---|
| Criação da vaga | Aguardando pagamento simulado (não publicada) | Idem; crédito reservado |
| Pagamento simulado confirmado | Retida em escrow simulado, vaga publicada | Retida junto; só capturada no aceite |
| Cancelar antes de pagar | Sem cobrança (nada foi cobrado) | Crédito reservado restaurado |
| Vaga não preenchida (empresa cancela) | **Estorno de 100%** | **Estorno de 100%** |
| Cancelamento após aceite, antes do check-in | Estornada 100% à empresa | Vira **crédito** para a próxima vaga |
| Falta do freelancer (no-show) | Estornada 100% à empresa | Vira crédito; falta fica no histórico |
| Serviço concluído e confirmado | Liberada integral ao freelancer (Pix simulado) | Capturada pela plataforma |
| Checkout sem resposta em **48h** | Liberada automaticamente | Capturada |
| Contestação dentro das 48h | Congelada até retirar a contestação (libera) ou o freelancer aceitar o estorno | Segue a saída escolhida |

- A quebra **diária + taxa = total** aparece antes de publicar a vaga, nos
  contratos e na Carteira dos dois lados (retido, liberado, taxa capturada,
  estornado e crédito), sempre rotulado como simulação.
- O crédito da empresa **abate automaticamente** o total da próxima vaga
  (reservado na criação, consumido na confirmação do pagamento simulado); se
  essa vaga for cancelada sem preenchimento, o valor cobrado é estornado e o
  crédito usado é restaurado (sem contar duas vezes).
- A tela **Regras** explica a política em linguagem
  simples. Mediação de disputa por administrador é pendência de produção.
- **Custos/impostos (produção)**: os 10% precisam cobrir o custo do PSP/split
  e os impostos sobre a taxa — a nota é sobre os R$ 10 da taxa, não sobre os
  R$ 110 do total. Alíquotas e enquadramento exigem validação contábil/jurídica;
  nada disso está implementado ou presumido neste protótipo.
- Testes: 16/16 no backend (novos: taxa/arredondamento, estorno 100%, crédito
  aplicado, falta, checkout/48h com relógio simulado, disputa e RBAC) + smoke
  do mock da demo cobrindo o mesmo fluxo e a migração de dados antigos.
  Com a etapa de pagamento simulado: **18/18** (novos: vaga aguardando
  pagamento invisível/sem candidatura, confirmar publica e retém, cancelar sem
  cobrança com crédito restaurado, crédito cobrindo 100% e RBAC de terceiro).

## Carteira virtual + limpeza visual (2026-12-17)

- **Carteira** (substitui o Financeiro, sem duplicar telas) para empresa e
  freelancer: saldo **disponível para saque**, **retido em escrow**,
  **aguardando pagamento** e **crédito** (empresa), valor **em disputa**,
  **extrato** cronológico derivado dos contratos/pagamentos/saques e
  histórico de saques.
- **Regra de saldos**: freelancer — disponível = diárias liberadas − saques;
  empresa — disponível = estornos recebidos − saques. O **crédito de taxa
  não é sacável**: continua abatendo a próxima vaga (política vigente).
- **Saque simulado**: valor até o disponível + chave Pix com formato validado
  (e-mail, telefone, CPF/CNPJ com checksum ou aleatória; chave mascarada no
  registro). Valor zero/acima do saldo/chave inválida são recusados. Nenhum
  Pix real é enviado; em produção, saldo e saque só via PSP licenciado, com
  chave do titular verificado (KYC) — a plataforma nunca custodia dinheiro
  sem autorização do Banco Central.
- **Limpeza visual/responsividade**: landing enxuta (título, resumo em selos,
  4 passos curtos; detalhe das regras só na aba *Regras*), textos internos
  curtos, cards em grade alinhada (`minmax`/`auto-fit`, mesma altura por
  linha), títulos/valores sem quebra feia (clamp + reticências com título
  completo), largura máxima centralizada em monitor grande, sem rolagem
  horizontal, barra inferior só no celular e abas roláveis no celular /
  em linhas no desktop. Faixas cobertas em CSS: celular pequeno (~360px),
  celular grande, tablet (~768px), notebook (1024–1280px) e monitor
  grande (≥1440px).
- Testes: **20/20** (novos: carteira do freelancer com saque, carteira da
  empresa com estorno/crédito e RBAC) + smoke do mock com migração de banco
  antigo sem `withdrawals`.

## Busca e filtros de vagas (2026-12-17)

- Na aba **Vagas** do freelancer: **busca por texto** (título, descrição,
  categoria, local e empresa; sem acento/caixa — "sao paulo" encontra
  "São Paulo"), **filtros** por categoria, local e faixa de diária
  (mín./máx. em R$) e **ordenação** (mais recentes, maior ou menor diária).
  Filtros recolhíveis no celular, visíveis no desktop, com chips removíveis,
  "Limpar filtros", contador de resultados e estado vazio com ação de limpar.
- API: `GET /api/jobs?q=&category=&location=&minDailyCents=&maxDailyCents=&sort=recent|daily_desc|daily_asc`
  retorna `{ jobs, total, filters: { categories, locations } }` (facetas
  derivadas das vagas abertas). Só vagas **abertas** aparecem — aguardando
  pagamento continua invisível. Parâmetro inválido (ordenação desconhecida,
  faixa não inteira/negativa ou mín. > máx.) retorna **400**, nunca é
  ignorado em silêncio. O mock da demo espelha a mesma semântica.
- Seed demo com 8 vagas variadas (categorias/cidades/diárias e datas
  escalonadas) para os filtros serem testáveis; bancos antigos da demo
  ganham as vagas novas por migração, sem apagar dados.
- Testes: **21/21** (novo: busca com/sem acento, categoria, local, faixa,
  ordenações, combinação, vazio, inválidos e vaga invisível) + smoke do
  mock com migração e os mesmos filtros.

## Recusar candidatura com motivo (2026-12-17)

- Na aba **Candidaturas**, a empresa tem **Aceitar** e **Recusar**. Recusar abre
  uma confirmação curta com motivos rápidos (perfil não combina, experiência
  insuficiente, disponibilidade não atende, já escolhemos outro profissional,
  outro motivo) e mensagem opcional de até 280 caracteres.
- Só candidatura **pendente** pode ser recusada, só pela empresa dona da vaga
  (outra empresa = `404`, freelancer = `403`, já processada = `409`). A recusa
  **não preenche a vaga, não mexe em escrow/taxa/crédito** e não afeta as
  outras candidaturas; aceitar outra depois continua funcionando.
- O freelancer vê o selo **Recusada** com motivo e mensagem no histórico,
  recebe notificação “Candidatura recusada” com o motivo e **não pode se
  candidatar de novo à mesma vaga**. Recusa automática ao aceitar outra
  candidatura registra “Vaga preenchida por outro profissional”; motivo vazio
  usa texto padrão educado. Candidaturas antigas da demo são migradas sem
  apagar dados.
- Testes: **23/23** (novos: recusa com motivo/mensagem, notificação,
  recandidatura bloqueada, RBAC, vaga/escrow intactos, padrão sem motivo e
  recusa automática) + smoke do mock com o mesmo fluxo.

## Máscaras e validação nos formulários (2026-12-17)

- **CPF/CNPJ** formatados enquanto digita no cadastro (empresa sempre CNPJ;
  freelancer alterna CPF/CNPJ), aceitando colar com ou sem pontuação e
  enviando só dígitos para a API. Erro inline curto ao sair do campo
  (incompleto, dígito verificador inválido, empresa com CPF).
- **Moeda brasileira** na diária, nos filtros mín/máx e no saque: digita em
  centavos (`150000` vira `1.500,00`), conversão sem ponto flutuante e
  quebra diária + taxa de 10% ao vivo. Faixa mín. maior que a máx. e saque
  acima do saldo são avisados na tela.
- **Chave Pix** formatada conforme o tipo detectado (telefone com DDD,
  CPF/CNPJ com máscara; e-mail e aleatória intactos), com erro inline.
- **E-mail e senha** com validação inline (mesma regra do servidor) e botão
  mostrar/ocultar senha. Erros acessíveis (`aria-invalid`/`aria-describedby`),
  foco no primeiro campo inválido e cursor preservado ao apagar no meio da
  máscara. O servidor continua sendo a autoridade de todas as validações.
- Testes: **29/29** (6 novos de lógica de máscaras em
  `backend/test/masks.test.js`) + smoke do mock e dos servidores reais.

## Pacote rápido de design (2026-12-18)

- **Linha do tempo do contrato**: Aceito → Check-in → Concluído → Pago, com a
  etapa atual destacada; cancelado/falta/disputa mantêm a trilha pelo que já
  aconteceu e o selo de status explica o resto.
- **Contador de 48h**: no contrato aguardando confirmação, tempo restante e
  barra de progresso calculados do prazo real, atualizando sem recarregar.
- **Verificado + reputação nos cards** de vaga, candidatura e contrato: selo
  só quando o estado diz verificado (contas demo; cadastro novo não é, até
  KYC real), nota média/contagem reais ou "Sem avaliações".
- **Foto de perfil** opcional (enviar/trocar/remover): redimensionada no
  cliente para ~256px; servidor valida mime, tamanho (máx. 200 KB) e
  assinatura do arquivo, e só o dono altera a própria. Sem foto, iniciais.
  Limitação honesta: backend guarda em memória (some ao reiniciar) e a demo
  no navegador; produção pede storage de objetos + reencode/antivírus.
- **Contadores** de mensagens/avisos não lidos nas abas (desktop) e na barra
  inferior (celular, agora com Mensagens e Avisos; Carteira segue pelo card
  de saldo do Início e atalhos do Perfil), com teto visual "9+".
- **Botão flutuante "Publicar vaga"** para a empresa no celular (some na tela
  Publicar, no pagamento simulado e em modais), **busca fixa** ao rolar as
  vagas e **estados vazios ilustrados** em SVG no mesmo traço dos ícones.
- Nenhuma regra de negócio, taxa ou fluxo financeiro mudou.
- Testes: **31/31** (2 novos: foto com RBAC/validação e reputação/verificado
  sem vazar documento) + smoke do mock e dos servidores reais.

## Prévia de compartilhamento e favicon (2026-12-18)

- **Imagem de compartilhamento** `og-meu-free.png` (1200×630, na raiz — é o
  que o GitHub Pages serve) ligada no `<head>` canônico
  (`frontend/index.html`, propagada à demo pelo `build:demo`):
  `og:image` com URL absoluta + tipo/dimensões/alt e Twitter Card
  `summary_large_image`. Ao colar o link no WhatsApp/redes, a prévia passa a
  mostrar a imagem com o destaque "Freelancer recebe 100% da diária" e o selo
  "Demonstração". Prévias já cacheadas pelos apps podem demorar a atualizar.
- **Favicon "MF"** em arquivo (`favicon.svg` + `favicon.png` 180×180 como
  fallback/`apple-touch-icon`), na raiz e em `frontend/` para resolver tanto
  na demo do Pages quanto no frontend separado; substitui o antigo ícone em
  data URI. O servidor de desenvolvimento passou a servir `.svg`/`.png` com o
  tipo correto.
- Nenhuma regra de negócio, taxa ou fluxo financeiro mudou.
- Testes: **31/31** + smoke do servidor do frontend (página, favicon SVG/PNG
  e demo respondendo 200) e paridade da demo conferida por md5.

## Como rodar o projeto completo

Pré-requisito: Node.js 20+.

```bash
cd backend && npm install && cd ..
npm run dev
```

- Frontend: http://localhost:5173
- API: http://localhost:3333 (health check em `/api/health`)

Contas de demonstração (senha `Demo@12345`):

| Perfil | E-mail |
|---|---|
| Empresa | `empresa@demo.com` |
| Freelancer | `freelancer@demo.com` |

## Roteiro de teste (5 minutos)

1. Entre como **empresa** → *Publicar vaga* → preencha → *Continuar para o
   pagamento simulado* → confira diária + taxa − crédito → *Confirmar
   pagamento simulado* (só agora a vaga é publicada).
2. Saia, entre como **freelancer** → *Vagas* → *Candidatar-se* e envie uma *Mensagem*.
3. Volte como **empresa** → *Candidaturas* → *Aceitar* (a taxa é capturada; o total já estava retido desde o pagamento simulado).
4. Em *Contratos* → *Gerar QR de check-in* (válido por 5 minutos, uso único).
5. Como **freelancer** → *Contratos* → escaneie com a câmera ou cole o código → serviço inicia.
   Tentar usar o mesmo QR de novo deve falhar (anti-replay).
6. Como **freelancer** → *Marcar serviço como concluído*; como **empresa** →
   *Confirmar e liberar diária integral* (ou conteste em até 48h; sem resposta,
   libera automático) → veja o saldo em *Carteira* e saque (simulado) se quiser e avalie em
   *Avaliações* (os dois lados se avaliam uma vez).
8. Teste os estornos: crie uma vaga e cancele na tela de pagamento (sem
   cobrança), cancele uma vaga aberta (estorno de 100%) e um contrato antes do
   check-in (diária estornada + taxa em crédito na próxima vaga).
7. Confira *Perfil* (reputação) e *Avisos* (marque como lidas).

## Testes automatizados

```bash
npm test        # 51 testes: fluxo completo, pagamento simulado, aceite duplo, avaliações, notificações, carteira/saque, taxa de 10%, estornos, crédito, falta, 48h, disputa, busca/filtros, máscaras, segurança e contrato
npm run build:official  # regenera a página oficial (index.html da raiz)
npm run build:demo      # regenera só a demo de desenvolvimento (frontend/demo.html)
```

## Estrutura (frontend e backend separados)

```
meu-free/
├── index.html           # página oficial de lançamento (raiz) — GERADO, é o que o GitHub Pages serve
├── og-meu-free.png      # imagem de compartilhamento 1200×630 (og:image/Twitter Card)
├── favicon.svg/.png     # favicon "MF" da demo do Pages (cópias em frontend/ p/ o frontend separado)
├── scripts/
│   ├── build-official.mjs # gera a página oficial a partir de frontend/
│   └── build-demo.mjs   # gera só a demo de desenvolvimento
├── frontend/            # SPA (HTML/CSS/JS) + servidor estático de dev — FONTE ÚNICA da interface
│   ├── index.html       # casca da página oficial de lançamento
│   ├── config.js        # configuração única: modo, apiBaseUrl, contatos, flags
│   ├── launch.js        # página oficial (captação de interesse, sem backend)
│   ├── api-client.js    # cliente de API isolado do app interno
│   ├── app.html         # casca do app interno (atrás de flag, dev/backend)
│   ├── styles.css       # visual compartilhado (também embutido nos builds)
│   ├── app.js           # app interno: login/cadastro, dashboards, vagas, QR, carteira, mensagens, avisos, avaliações, perfil
│   ├── demo.html        # demo de desenvolvimento — GERADO por npm run build:demo, não editar, fora da página pública
│   ├── demo-mock.js     # mock da API da demo de desenvolvimento
│   └── server.mjs
├── backend/             # API REST (Node.js, sem framework; única dep: qrcode)
│   ├── src/
│   │   ├── server.js    # rotas, RBAC, rate-limit, headers de segurança
│   │   ├── store.js     # dados em memória + seed demo (trocar por PostgreSQL)
│   │   ├── security.js  # scrypt, token assinado HMAC, nonces
│   │   └── validation.js# CPF/CNPJ, e-mail, senha, formato de chave Pix
│   └── test/api.test.js
└── docs/
    ├── ARCHITECTURE.md
    └── SECURITY.md
```

## API (resumo)

| Método | Rota | Quem | Descrição |
|---|---|---|---|
| POST | `/api/auth/register` | público | Cadastro (empresa=CNPJ; freelancer=CPF/CNPJ) |
| POST | `/api/auth/login` | público | Login, retorna token |
| POST | `/api/auth/logout` | ambos | Revoga todos os tokens da conta |
| GET | `/api/health` | público | Health check da API |
| GET | `/api/me` | ambos | Usuário autenticado (documento mascarado) |
| GET | `/api/jobs?q=&category=&location=&minDailyCents=&maxDailyCents=&sort=` | público | Vagas abertas com busca/filtros/ordenação (`recent` padrão, `daily_desc`, `daily_asc`); retorna `total` e facetas; parâmetro inválido = 400 |
| POST | `/api/jobs` | empresa | Cria vaga **aguardando pagamento** (diária + taxa de 10% − crédito reservado; ainda não publicada). Exige aceite do contrato (`serviceContractAccepted: true`, `serviceContractVersion: "v2"`), senão 400 |
| POST | `/api/jobs/:id/pay-simulated` | empresa dona | Confirma o pagamento simulado: publica a vaga e retém o total (2ª vez = 409) |
| GET | `/api/jobs?mine=1` | empresa | Próprias vagas em qualquer estado |
| POST | `/api/jobs/:id/cancel` | empresa | Cancela aguardando pagamento (sem cobrança, crédito restaurado) ou vaga aberta (estorno de 100%) |
| POST | `/api/jobs/:id/apply` | freelancer | Candidatar-se (exige aceite do contrato `v2`, senão 400) |
| GET | `/api/jobs/:id/service-contract` | partes | Contrato aceito da vaga: cláusulas, snapshot e aceites (terceiro = 404) |
| GET | `/api/contracts/:id/service-contract` | partes | Idem, a partir do contrato |
| GET | `/api/applications` | ambos | Candidaturas do usuário |
| POST | `/api/applications/:id/accept` | empresa | Aceita, cria contrato + escrow simulado, recusa as demais candidaturas da vaga (2º aceite = 409) |
| POST | `/api/applications/:id/reject` | empresa dona | Recusa candidatura pendente com motivo da lista fechada e mensagem opcional (≤280); vaga segue aberta, escrow intacto, freelancer avisado e sem recandidatura à mesma vaga; outra empresa = 404, freelancer = 403, já processada = 409 |
| GET | `/api/contracts` | ambos | Contratos do usuário |
| POST | `/api/contracts/:id/checkin-token` | empresa | Gera QR assinado `MF-…` (5 min, uso único) |
| POST | `/api/checkin` | freelancer | Valida QR e inicia o serviço |
| POST | `/api/contracts/:id/cancel` | partes | Cancela antes do check-in: diária estornada, taxa em crédito |
| POST | `/api/contracts/:id/no-show` | empresa | Registra falta: diária estornada, taxa em crédito |
| POST | `/api/contracts/:id/checkout` | freelancer | Marca concluído; abre prazo de 48h |
| POST | `/api/contracts/:id/complete` | empresa | Confirma e libera diária integral + captura taxa (simulado) |
| POST | `/api/contracts/:id/dispute` | empresa | Contesta em 48h com motivo; pagamento congelado |
| POST | `/api/contracts/:id/dispute/respond` | freelancer | Responde à contestação |
| POST | `/api/contracts/:id/dispute/withdraw` | empresa | Retira a contestação e libera |
| POST | `/api/contracts/:id/dispute/accept-refund` | freelancer | Aceita o estorno (diária volta, taxa em crédito) |
| GET | `/api/payments` | ambos | Pagamentos/recebimentos |
| GET | `/api/finance` | ambos | Totais do escrow simulado + pagamentos (`simulated: true`) |
| GET | `/api/wallet` | ambos | Carteira: saldos (disponível/retido/pendente/crédito/disputa), extrato e saques |
| POST | `/api/wallet/withdraw` | dono | Saque **simulado** até o disponível, chave Pix validada e mascarada |
| GET | `/api/profile` | ambos | Conta (documento mascarado), reputação e resumo de atividade |
| GET | `/api/reviews` | ambos | Avaliações recebidas/feitas e pendentes de avaliar |
| POST | `/api/reviews` | partes do contrato | Avalia (1–5) após a conclusão; duplicada = 409 |
| GET | `/api/notifications` | ambos | Avisos derivados do estado, sem os já lidos |
| POST | `/api/notifications/read` | ambos | Marca notificações como lidas (`{ids:[...]}`) |
| GET/POST | `/api/messages` | ambos com vínculo | Mensagens empresa ↔ freelancer só com candidatura pendente/aceita ou contrato (com `readAt`) |
| POST | `/api/messages/read` | ambos | Marca as mensagens recebidas como lidas |
| GET | `/api/dashboard` | ambos | Indicadores do dashboard (`messages` = não lidas) |
