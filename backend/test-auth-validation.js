const BASE_URL = "http://localhost:4000";

const TESTS = [
  {
    name: "POST /auth/register rejects empty JSON object",
    path: "/auth/register",
    body: JSON.stringify({}),
    expectedStatus: 400,
    expectedCode: "validation_error",
  },
  {
    name: "POST /auth/register rejects invalid email",
    path: "/auth/register",
    body: JSON.stringify({
      fullName: "Test Student",
      email: "user@-example.com",
      password: "ValidPassword1",
    }),
    expectedStatus: 400,
    expectedCode: "invalid_email",
  },
  {
    name: "POST /auth/register rejects weak password",
    path: "/auth/register",
    body: JSON.stringify({
      fullName: "Test Student",
      email: "student@example.com",
      password: "weakpass",
    }),
    expectedStatus: 400,
    expectedCode: "weak_password",
  },
  {
    name: "POST /auth/login rejects empty JSON object",
    path: "/auth/login",
    body: JSON.stringify({}),
    expectedStatus: 400,
    expectedCode: "validation_error",
  },
  {
    name: "POST /auth/login rejects invalid email",
    path: "/auth/login",
    body: JSON.stringify({
      email: "user@example..com",
      password: "ValidPassword1",
    }),
    expectedStatus: 400,
    expectedCode: "invalid_email",
  },
  {
    name: "Malformed JSON returns invalid_json error",
    path: "/auth/login",
    body: '{"email":',
    expectedStatus: 400,
    expectedCode: "invalid_json",
  },
];

async function runTest(test) {
  try {
    const response = await fetch(`${BASE_URL}${test.path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: test.body,
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    const actualCode = data?.error?.code ?? null;
    const statusOk = response.status === test.expectedStatus;
    const codeOk = actualCode === test.expectedCode;

    if (statusOk && codeOk) {
      console.log(
        `[PASS] ${test.name} -> HTTP ${response.status} (code: ${actualCode})`
      );
      return true;
    }

    console.log(
      `[FAIL] ${test.name} -> expected HTTP ${test.expectedStatus} (code: ${test.expectedCode}), got HTTP ${response.status} (code: ${actualCode})`
    );
    return false;
  } catch (error) {
    console.log(
      `[FAIL] ${test.name} -> request failed: ${error.message}`
    );
    return false;
  }
}

async function main() {
  let passed = 0;
  let failed = 0;

  for (const test of TESTS) {
    const ok = await runTest(test);
    if (ok) {
      passed += 1;
    } else {
      failed += 1;
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total: ${TESTS.length})`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();
