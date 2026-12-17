// Testes da lógica pura de máscaras/validação do frontend (frontend/app.js,
// bloco entre /* masks:start */ e /* masks:end */). Extrai e avalia só esse
// bloco — sem DOM — para garantir formatação progressiva, colar formatado e
// conversão de moeda em centavos sem ponto flutuante.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const appJs = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../frontend/app.js"), "utf8");
const block = appJs.match(/\/\* masks:start[\s\S]*?\/\* masks:end \*\//)?.[0];
assert.ok(block, "bloco de máscaras não encontrado em frontend/app.js");
const M = new Function(`${block}; return { onlyDigits, formatCPF, formatCNPJ, formatDocument,
  isValidCPF, isValidCNPJ, documentError, formatMoneyInput, parseMoneyToCents,
  formatPhoneBR, isEmailInput, passwordError, pixKeyKind, formatPixKeyInput };`)();

test("máscara CPF/CNPJ progressiva e colar formatado", () => {
  assert.equal(M.formatCPF("52998224725"), "529.982.247-25");
  assert.equal(M.formatCPF("529.982.247-25"), "529.982.247-25"); // colar formatado
  assert.equal(M.formatCPF("5299"), "529.9");
  assert.equal(M.formatCPF("529982"), "529.982");
  assert.equal(M.formatCNPJ("11222333000181"), "11.222.333/0001-81");
  assert.equal(M.formatCNPJ("11.222.333/0001-81"), "11.222.333/0001-81");
  assert.equal(M.formatCNPJ("112223330001"), "11.222.333/0001");
  // Freelancer alterna CPF -> CNPJ ao passar de 11 dígitos; empresa sempre CNPJ.
  assert.equal(M.formatDocument("52998224725", "freelancer"), "529.982.247-25");
  assert.equal(M.formatDocument("11222333000181", "freelancer"), "11.222.333/0001-81");
  assert.equal(M.formatDocument("11222333000181", "empresa"), "11.222.333/0001-81");
  assert.equal(M.onlyDigits("529.982.247-25"), "52998224725"); // envio só com dígitos
});

test("validação inline de documento por papel", () => {
  assert.equal(M.documentError("freelancer", "529.982.247-25"), "");
  assert.equal(M.documentError("empresa", "11.222.333/0001-81"), "");
  assert.match(M.documentError("empresa", "529.982.247-25"), /só com CNPJ/);
  assert.match(M.documentError("freelancer", "5299822472"), /incompleto/);
  assert.match(M.documentError("freelancer", "111.111.111-11"), /inválido/);
  assert.match(M.documentError("empresa", "11.222.333/0001-82"), /inválido/);
  assert.match(M.documentError("freelancer", ""), /Informe/);
  assert.equal(M.isValidCPF("52998224725"), true);
  assert.equal(M.isValidCNPJ("11222333000181"), true);
});

test("moeda brasileira: digitar em centavos, ida e volta sem float", () => {
  assert.equal(M.formatMoneyInput("1"), "0,01");
  assert.equal(M.formatMoneyInput("100"), "1,00");
  assert.equal(M.formatMoneyInput("10000"), "100,00");
  assert.equal(M.formatMoneyInput("150000"), "1.500,00");
  assert.equal(M.formatMoneyInput("1.500,00"), "1.500,00"); // colar formatado
  assert.equal(M.formatMoneyInput(""), "");
  assert.equal(M.formatMoneyInput("000"), "0,00");
  assert.equal(M.parseMoneyToCents("1.500,00"), 150000);
  assert.equal(M.parseMoneyToCents("0,01"), 1);
  assert.equal(M.parseMoneyToCents(""), 0);
  // Ida e volta exata, inclusive valores que quebrariam com float (0,29 etc.)
  for (const cents of [1, 29, 99, 100, 101, 9999, 123456789]) {
    assert.equal(M.parseMoneyToCents(M.formatMoneyInput(String(cents))), cents);
  }
});

test("telefone BR progressivo, com e sem +55", () => {
  assert.equal(M.formatPhoneBR("11987654321"), "(11) 98765-4321");
  assert.equal(M.formatPhoneBR("(11) 98765-4321"), "(11) 98765-4321");
  assert.equal(M.formatPhoneBR("1134567890"), "(11) 3456-7890");
  assert.equal(M.formatPhoneBR("11987"), "(11) 987");
  assert.equal(M.formatPhoneBR("+5511987654321"), "+55 (11) 98765-4321");
});

test("chave Pix: tipo detectado e formatação sem quebrar outros tipos", () => {
  assert.equal(M.pixKeyKind("voce@exemplo.com"), "email");
  assert.equal(M.pixKeyKind("529.982.247-25"), "cpf");
  assert.equal(M.pixKeyKind("11.222.333/0001-81"), "cnpj");
  assert.equal(M.pixKeyKind("(11) 98765-4321"), "telefone");
  assert.equal(M.pixKeyKind("+55 11 98765-4321"), "telefone");
  assert.equal(M.pixKeyKind("123e4567-e89b-12d3-a456-426614174000"), "aleatoria");
  assert.equal(M.pixKeyKind("123"), null);
  assert.equal(M.pixKeyKind(""), null);
  // Formatação enquanto digita
  assert.equal(M.formatPixKeyInput("11987654321"), "(11) 98765-4321"); // celular, não é CPF válido
  assert.equal(M.formatPixKeyInput("52998224725"), "529.982.247-25"); // CPF válido ganha máscara de CPF
  assert.equal(M.formatPixKeyInput("voce@exemplo.com"), "voce@exemplo.com");
  assert.equal(M.formatPixKeyInput("123e4567-e89b-12d3-a456-426614174000"), "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(M.formatPixKeyInput("+5511987654321"), "+55 (11) 98765-4321");
});

test("e-mail e senha espelham a regra do backend", () => {
  assert.equal(M.isEmailInput("voce@exemplo.com"), true);
  assert.equal(M.isEmailInput("voce@exemplo"), false);
  assert.equal(M.isEmailInput("voce exemplo.com"), false);
  assert.equal(M.passwordError("Demo@12345"), "");
  assert.match(M.passwordError("demo@12345"), /Mínimo 10/); // sem maiúscula
  assert.match(M.passwordError("Demo@abcde"), /Mínimo 10/); // sem número
  assert.match(M.passwordError("Ab1"), /Mínimo 10/); // curta
});
