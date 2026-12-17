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
  messages: [],
  reviews: [],            // avaliações pós-conclusão (1 por parte por contrato)
  readNotifications: new Map(), // userId -> Set de ids de notificações lidas
  checkinNonces: new Map(), // nonce -> { contractId, freelancerId, usedAt }
  audit: [],
};

export function audit(actorId, action, targetId) {
  db.audit.push({ id: newId("aud"), actorId, action, targetId, at: new Date().toISOString() });
}

export function publicUser(u) {
  if (!u) return null;
  const { passwordHash, document, ...rest } = u;
  // Documento mascarado: nunca exponha CPF/CNPJ completo para outros usuários.
  return { ...rest, documentMasked: document ? `***${document.slice(-4)}` : null };
}

function seed() {
  const empresa = {
    id: "usr_empresa_demo", role: "empresa", name: "Empresa Demo Ltda",
    email: "empresa@demo.com", document: "11222333000181", documentType: "CNPJ",
    passwordHash: hashPassword("Demo@12345"), verified: true, createdAt: new Date().toISOString(),
  };
  const freelancer = {
    id: "usr_freelancer_demo", role: "freelancer", name: "Freelancer Demo",
    email: "freelancer@demo.com", document: "52998224725", documentType: "CPF",
    passwordHash: hashPassword("Demo@12345"), verified: true, createdAt: new Date().toISOString(),
  };
  db.users.set(empresa.id, empresa);
  db.users.set(freelancer.id, freelancer);
  const jobs = [
    { title: "Instalação de rede e cabeamento", category: "Tecnologia", location: "São Paulo/SP — presencial", budgetCents: 85000, description: "Instalar e testar 12 pontos de rede. Check-in por QR code na chegada." },
    { title: "Design de landing page", category: "Design", location: "Remoto", budgetCents: 120000, description: "Landing page responsiva com identidade visual existente." },
    { title: "Manutenção elétrica preventiva", category: "Manutenção", location: "Campinas/SP — presencial", budgetCents: 60000, description: "Inspeção de quadro elétrico e relatório fotográfico." },
  ];
  for (const j of jobs) {
    const job = { id: newId("job"), companyId: empresa.id, status: "aberta", createdAt: new Date().toISOString(), ...j };
    db.jobs.set(job.id, job);
  }
}
seed();
