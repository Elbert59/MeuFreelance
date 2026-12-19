import test from "node:test";
import assert from "node:assert/strict";

// Mini contrato de prestação de serviço (modelo demonstrativo): aceite
// explícito dos dois lados, registro com versão/data/hash/snapshot e
// consulta só pelas partes. Sem aceite, nada avança.
process.env.NODE_ENV = "test";
const { server } = await import("../src/server.js");
const { db } = await import("../src/store.js");

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (path, { method = "GET", token, body } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
};
const ACCEPT = { serviceContractAccepted: true, serviceContractVersion: "v1" };
const login = async (email) =>
  (await call("/api/auth/login", { method: "POST", body: { email, password: "Demo@12345" } })).data;
const jobBody = (title) => ({
  title, category: "Eventos", location: "São Paulo/SP — presencial",
  description: "Serviço de teste do mini contrato.", budgetCents: 10000,
});

test("publicar sem aceite (ou versão errada) é recusado e a vaga não nasce", async () => {
  const empresa = await login("empresa@demo.com");
  const before = (await call("/api/jobs?mine=1", { token: empresa.token })).data.total;

  const semAceite = await call("/api/jobs", { method: "POST", token: empresa.token, body: jobBody("Sem aceite") });
  assert.equal(semAceite.status, 400);
  assert.match(semAceite.data.error, /mini contrato/i);

  const versaoErrada = await call("/api/jobs", {
    method: "POST", token: empresa.token,
    body: { ...jobBody("Versão errada"), serviceContractAccepted: true, serviceContractVersion: "v99" },
  });
  assert.equal(versaoErrada.status, 400);

  const depois = (await call("/api/jobs?mine=1", { token: empresa.token })).data.total;
  assert.equal(depois, before); // nada foi criado nem reservado
});

test("aceite dos dois lados fica registrado com versão, data, hash e snapshot", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");

  const created = await call("/api/jobs", {
    method: "POST", token: empresa.token, body: { ...jobBody("Com contrato"), ...ACCEPT },
  });
  assert.equal(created.status, 201);
  const jobId = created.data.job.id;
  assert.ok(created.data.job.serviceContract.companyAcceptedAt);
  await call(`/api/jobs/${jobId}/pay-simulated`, { method: "POST", token: empresa.token });

  // Candidatar sem aceite: recusado, nenhuma candidatura criada.
  const semAceite = await call(`/api/jobs/${jobId}/apply`, {
    method: "POST", token: freelancer.token, body: { message: "Quero" },
  });
  assert.equal(semAceite.status, 400);
  assert.match(semAceite.data.error, /mini contrato/i);

  const app = await call(`/api/jobs/${jobId}/apply`, {
    method: "POST", token: freelancer.token, body: { message: "Quero", ...ACCEPT },
  });
  assert.equal(app.status, 201);

  // Aceite duplicado: segunda candidatura é 409 e o registro não duplica.
  const dup = await call(`/api/jobs/${jobId}/apply`, {
    method: "POST", token: freelancer.token, body: { message: "De novo", ...ACCEPT },
  });
  assert.equal(dup.status, 409);
  const registros = db.contractAcceptances.filter((a) => a.jobId === jobId);
  assert.equal(registros.length, 2); // empresa + freelancer, um de cada

  const view = await call(`/api/jobs/${jobId}/service-contract`, { token: freelancer.token });
  assert.equal(view.status, 200);
  const sc = view.data.serviceContract;
  assert.equal(sc.version, "v1");
  assert.equal(sc.companyAccepted, true);
  assert.equal(sc.freelancerAccepted, true);
  assert.equal(sc.snapshot.title, "Com contrato");
  assert.equal(sc.snapshot.dailyCents, 10000);
  assert.equal(sc.snapshot.feeCents, 1000);
  assert.ok(sc.clauses.length >= 8);
  for (const a of sc.acceptances) {
    assert.equal(a.version, "v1");
    assert.ok(!Number.isNaN(Date.parse(a.acceptedAt)));
    assert.match(a.contentHash, /^[0-9a-f]{64}$/);
  }
  // Sem documento completo nem e-mail de terceiros na consulta.
  const raw = JSON.stringify(sc);
  assert.ok(!raw.includes("52998224725") && !raw.includes("11222333000181"));
  assert.ok(!raw.includes("@demo.com"));
  // Ressalva jurídica honesta presente, sem promessa de blindagem.
  assert.match(sc.disclaimer, /validação de advogado/i);
  assert.match(sc.disclaimer, /não garante/i);
});

test("consulta do contrato é só das partes: terceiro recebe 404", async () => {
  const empresa = await login("empresa@demo.com");
  const created = await call("/api/jobs", {
    method: "POST", token: empresa.token, body: { ...jobBody("Só das partes"), ...ACCEPT },
  });
  const jobId = created.data.job.id;
  await call(`/api/jobs/${jobId}/pay-simulated`, { method: "POST", token: empresa.token });

  const estranho = await call("/api/auth/register", {
    method: "POST",
    body: { role: "freelancer", name: "Estranho", email: "estranho@contrato.com", password: "SenhaForte123", document: "11144477735" },
  });
  assert.equal(estranho.status, 201);
  // Freelancer que não se candidatou não é parte: 404 sem vazar existência.
  assert.equal((await call(`/api/jobs/${jobId}/service-contract`, { token: estranho.data.token })).status, 404);

  const outraEmpresa = await call("/api/auth/register", {
    method: "POST",
    body: { role: "empresa", name: "Outra Ltda", email: "outra@contrato.com", password: "SenhaForte123", document: "12345678000195" },
  });
  assert.equal(outraEmpresa.status, 201);
  assert.equal((await call(`/api/jobs/${jobId}/service-contract`, { token: outraEmpresa.data.token })).status, 404);
  assert.equal((await call(`/api/jobs/${jobId}/service-contract`)).status, 401);
});

test("vaga antiga (seed) não ganha aceite retroativo inventado", async () => {
  const empresa = await login("empresa@demo.com");
  const freelancer = await login("freelancer@demo.com");
  const mine = (await call("/api/jobs?mine=1", { token: empresa.token })).data.jobs;
  const seedJob = mine.find((j) => j.status === "aberta" && !j.serviceContract.companyAcceptedAt);
  assert.ok(seedJob, "deve existir vaga do seed sem aceite registrado");

  const view = await call(`/api/jobs/${seedJob.id}/service-contract`, { token: empresa.token });
  assert.equal(view.status, 200);
  assert.equal(view.data.serviceContract.companyAccepted, false);
  assert.equal(view.data.serviceContract.acceptances.length, 0);
  assert.match(view.data.serviceContract.legacyNote, /anterior a esta versão/i);

  // Freelancer se candidata agora (com aceite dele); o da empresa continua
  // ausente — nunca inventado retroativamente.
  const app = await call(`/api/jobs/${seedJob.id}/apply`, {
    method: "POST", token: freelancer.token, body: { message: "Topo", ...ACCEPT },
  });
  assert.equal(app.status, 201);
  const depois = await call(`/api/jobs/${seedJob.id}/service-contract`, { token: freelancer.token });
  assert.equal(depois.data.serviceContract.freelancerAccepted, true);
  assert.equal(depois.data.serviceContract.companyAccepted, false);
});

test.after(async () => {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
});
