import { hashPassword, newId } from "./security.js";

// Armazenamento em memória SOMENTE para o protótipo/MVP local.
// Produção: PostgreSQL (usuários, vagas, contratos, pagamentos, mensagens,
// auditoria) + Redis (rate-limit, nonces de QR, sessões) + fila para webhooks.
export const db = {
  users: new Map(),       // id -> user (passwordHash nunca sai da API)
  jobs: new Map(),
  applications: new Map(),
  contracts: new Map(),
  payments: new Map(),
  credits: [],            // créditos da empresa (taxa de cancelamentos, simulado)
  withdrawals: [],        // saques SIMULADOS da carteira (sem Pix real)
  messages: [],
  reviews: [],            // avaliações pós-conclusão (1 por parte por contrato)
  contractAcceptances: [], // aceites do mini contrato (empresa/freelancer, por vaga)
  readNotifications: new Map(), // userId -> Set de ids de notificações lidas
  checkinNonces: new Map(), // nonce -> { contractId, freelancerId, usedAt }
  audit: [],
};

export function audit(actorId, action, targetId) {
  db.audit.push({ id: newId("aud"), actorId, action, targetId, at: new Date().toISOString() });
  // Teto de memória do protótipo (produção: tabela append-only no PostgreSQL).
  if (db.audit.length > 10000) db.audit.splice(0, db.audit.length - 10000);
}

export function publicUser(u) {
  if (!u) return null;
  const { passwordHash, document, tokenVersion, ...rest } = u;
  // Documento mascarado: nunca exponha CPF/CNPJ completo para outros usuários.
  return { ...rest, documentMasked: document ? `***${document.slice(-4)}` : null };
}

function seed() {
  const empresa = {
    id: "usr_empresa_demo", role: "empresa", name: "Empresa Demo Ltda",
    email: "empresa@demo.com", document: "11222333000181", documentType: "CNPJ",
    passwordHash: hashPassword("Demo@12345"), verified: true, photoDataUrl: null, tokenVersion: 0, createdAt: new Date().toISOString(),
  };
  const freelancer = {
    id: "usr_freelancer_demo", role: "freelancer", name: "Freelancer Demo",
    email: "freelancer@demo.com", document: "52998224725", documentType: "CPF",
    passwordHash: hashPassword("Demo@12345"), verified: true, photoDataUrl: null, tokenVersion: 0, createdAt: new Date().toISOString(),
  };
  db.users.set(empresa.id, empresa);
  db.users.set(freelancer.id, freelancer);
  // Variedade para busca/filtros serem testáveis: categorias, cidades e
  // diárias diferentes, com datas escalonadas (ordenação "mais recentes").
  const jobs = [
    { title: "Instalação de rede e cabeamento", category: "Tecnologia", location: "São Paulo/SP — presencial", budgetCents: 85000, daysAgo: 0, description: "Instalar e testar 12 pontos de rede. Check-in por QR code na chegada." },
    { title: "Design de landing page", category: "Design", location: "Remoto", budgetCents: 120000, daysAgo: 1, description: "Landing page responsiva com identidade visual existente." },
    { title: "Manutenção elétrica preventiva", category: "Manutenção", location: "Campinas/SP — presencial", budgetCents: 60000, daysAgo: 2, description: "Inspeção de quadro elétrico e relatório fotográfico." },
    { title: "Limpeza pós-obra de escritório", category: "Limpeza", location: "São Paulo/SP — presencial", budgetCents: 35000, daysAgo: 3, description: "Limpeza completa de escritório de 200 m² após reforma." },
    { title: "Fotografia de evento corporativo", category: "Eventos", location: "Curitiba/PR — presencial", budgetCents: 95000, daysAgo: 4, description: "Cobertura fotográfica de evento com entrega editada em 48h." },
    { title: "Suporte técnico remoto nível 1", category: "Tecnologia", location: "Remoto", budgetCents: 45000, daysAgo: 5, description: "Atendimento a chamados e triagem de incidentes durante o dia." },
    { title: "Entregas urbanas com moto própria", category: "Logística", location: "Belo Horizonte/MG — presencial", budgetCents: 28000, daysAgo: 6, description: "Rota de entregas no centro, combustível por conta da empresa." },
    { title: "Pintura de fachada comercial", category: "Manutenção", location: "Campinas/SP — presencial", budgetCents: 150000, daysAgo: 7, description: "Pintura externa com andaime e material fornecidos." },
  ];
  for (const { daysAgo, ...j } of jobs) {
    const at = new Date(Date.now() - daysAgo * 86400000).toISOString();
    // Taxa da plataforma: 10% sobre a diária, paga só pela empresa.
    const feeCents = Math.round(j.budgetCents * 0.10);
    const job = { id: newId("job"), companyId: empresa.id, status: "aberta", createdAt: at, ...j,
      dailyCents: j.budgetCents, feeCents, totalCents: j.budgetCents + feeCents, creditAppliedCents: 0,
      chargedCents: j.budgetCents + feeCents, simulatedPixCode: null,
      paidAt: at, publishedAt: at, cancelledAt: null };
    db.jobs.set(job.id, job);
    // Vagas do seed já nascem publicadas (pagamento simulado já confirmado):
    // total (diária + taxa) retido em escrow SIMULADO.
    const payment = { id: newId("pay"), jobId: job.id, contractId: null, companyId: empresa.id, freelancerId: null,
      amountCents: job.dailyCents, dailyCents: job.dailyCents, feeCents, totalCents: job.totalCents,
      creditAppliedCents: 0, chargedCents: job.totalCents, simulatedPixCode: null,
      status: "retido_escrow_simulado", feeStatus: "retida",
      refundedCents: 0, creditGeneratedCents: 0, releasedCents: 0, feeCapturedCents: 0,
      createdAt: job.createdAt, paidAt: job.paidAt, releasedAt: null, refundedAt: null, creditGeneratedAt: null, autoReleased: false };
    db.payments.set(payment.id, payment);
  }
}
// Contas/vagas demo têm senha conhecida e verified=true: úteis para testar,
// CRÍTICAS se expostas como produção. Trava: em produção o seed NÃO roda,
// salvo opt-in explícito ALLOW_DEMO_SEED=true (ambiente de demonstração);
// SEED_DEMO=false desliga em qualquer ambiente.
export const seedEnabled = process.env.SEED_DEMO !== "false"
  && (process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_SEED === "true");
if (seedEnabled) seed();
else console.warn("[segurança] Seed demo desligado (produção ou SEED_DEMO=false): nenhuma conta demo criada.");
