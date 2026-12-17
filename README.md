# Meu Free — MVP de marketplace de freelancers

Protótipo funcional para testes de layout e fluxo: empresa (CNPJ) publica vagas,
freelancer (CPF ou CNPJ) se candidata, o pagamento fica retido (escrow **simulado**),
o serviço só começa após **check-in por QR code de uso único** e o valor é liberado
quando a empresa conclui o serviço.

> ⚠️ Não é produção: dados em memória (somem ao reiniciar), pagamentos simulados,
> sem KYC real. Veja `docs/SECURITY.md` para o caminho de produção.

## Teste rápido no celular (sem instalar nada)

Abra o arquivo `frontend/demo.html` (ou `meu-free-demo.html` enviado junto): é uma
demonstração em arquivo único que simula a API no navegador. Não abra o `index.html`
solto — ele depende dos arquivos `styles.css` e `app.js` e do servidor.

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
- **Notificações**: avisos derivados do estado da conta (candidaturas, check-in
  pendente, pagamento liberado, avaliações pendentes, mensagens).
- **Visão geral**: ações rápidas e alerta de notificações.
- Código de check-in da demo agora tem prefixo `MF-` (uso único, 5 minutos).
- Bancos salvos por versões anteriores da demo são migrados automaticamente
  (coleções novas criadas sem apagar os dados existentes).

> As telas novas vivem na demonstração em arquivo único; o frontend/backend
> separados ainda não têm as rotas de perfil/avaliações/notificações — é o
> próximo passo para manter os dois em paridade.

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

1. Entre como **empresa** → *Publicar vaga* → publique.
2. Saia, entre como **freelancer** → *Vagas disponíveis* → *Candidatar-se* e envie uma *Mensagem*.
3. Volte como **empresa** → *Candidaturas* → *Aceitar e reter pagamento* (cria contrato + escrow simulado).
4. Em *Contratos e QR* → *Gerar QR de check-in* (válido por 5 minutos, uso único).
5. Como **freelancer** → *Contratos e check-in* → escaneie com a câmera ou cole o código → serviço inicia.
   Tentar usar o mesmo QR de novo deve falhar (anti-replay).
6. Como **empresa** → *Concluir e liberar pagamento* → veja em *Pagamentos*.

## Testes automatizados

```bash
npm test   # 4 testes: CPF/CNPJ, regras de cadastro, fluxo completo com QR, mensagens
```

## Estrutura (frontend e backend separados)

```
meu-free/
├── frontend/            # SPA (HTML/CSS/JS) + servidor estático de dev
│   ├── index.html
│   ├── styles.css
│   ├── app.js           # telas: login/cadastro, dashboards, vagas, QR, pagamentos, mensagens
│   └── server.mjs
├── backend/             # API REST (Node.js, sem framework; única dep: qrcode)
│   ├── src/
│   │   ├── server.js    # rotas, RBAC, rate-limit, headers de segurança
│   │   ├── store.js     # dados em memória + seed demo (trocar por PostgreSQL)
│   │   ├── security.js  # scrypt, token assinado HMAC, nonces
│   │   └── validation.js# CPF/CNPJ, e-mail, política de senha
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
| GET | `/api/jobs?q=` | público | Vagas abertas |
| POST | `/api/jobs` | empresa | Publicar vaga |
| POST | `/api/jobs/:id/apply` | freelancer | Candidatar-se |
| GET | `/api/applications` | ambos | Candidaturas do usuário |
| POST | `/api/applications/:id/accept` | empresa | Aceita, cria contrato + escrow simulado |
| GET | `/api/contracts` | ambos | Contratos do usuário |
| POST | `/api/contracts/:id/checkin-token` | empresa | Gera QR assinado (5 min, uso único) |
| POST | `/api/checkin` | freelancer | Valida QR e inicia o serviço |
| POST | `/api/contracts/:id/complete` | empresa | Conclui e libera pagamento (simulado) |
| GET | `/api/payments` | ambos | Pagamentos/recebimentos |
| GET/POST | `/api/messages` | ambos | Mensagens empresa ↔ freelancer |
| GET | `/api/dashboard` | ambos | Indicadores do dashboard |
