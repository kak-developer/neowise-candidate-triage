import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

let server;
let baseUrl;

before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

async function triage(body, rawBody = false) {
  return fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: rawBody ? body : JSON.stringify(body),
  });
}

test("пустой и некорректный JSON возвращают 400 invalid_input", async () => {
  for (const body of [{ text: "" }, {}, { text: 42 }, { text: "   " }]) {
    const response = await triage(body);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { status: "invalid_input" });
  }

  const malformed = await triage("{", true);
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { status: "invalid_input" });
});

test("валидный ответ модели возвращается как ready", async () => {
  const response = await triage({ text: "Вопрос о доставке" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ready",
    topic: "delivery",
    draft: "Спасибо за обращение. Уточним детали заявки.",
  });
});

test("таймаут и ошибки/некорректные ответы модели переводятся в manual_review", async () => {
  for (const marker of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    const response = await triage({ text: `Проверьте заявку ${marker}` });
    assert.equal(response.status, 200, marker);
    assert.deepEqual(await response.json(), {
      status: "manual_review",
      topic: null,
      draft: null,
    }, marker);
  }
});