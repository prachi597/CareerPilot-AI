const crypto = require("node:crypto");

const BASE_URL = "http://localhost:4000";

const SAMPLE_PROFILE = {
  headline: "Final-year Computer Science student",
  phone: "+91 98765 43210",
  location: "Pune, India",
  educationLevel: "Undergraduate",
  college: "CareerPilot Institute of Technology",
  degree: "B.Tech in Computer Science",
  graduationYear: 2027,
  targetRole: "Backend Developer",
  yearsOfExperience: 0,
  linkedinUrl: "https://www.linkedin.com/in/profile-test-student",
  githubUrl: "https://github.com/profile-test-student",
  bio: "Building web APIs and preparing for software engineering placements.",
};

function generateStrongPassword() {
  return `Cp!${crypto.randomBytes(8).toString("hex")}A1`;
}

async function readJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function safeErrorMessage(data) {
  const code = data?.error?.code;
  const message = data?.error?.message;
  if (code || message) {
    return `${code ?? "unknown"}: ${message ?? "No message"}`;
  }
  return "No error details";
}

function createReporter() {
  let passed = 0;
  let failed = 0;

  return {
    pass(name, status, detail) {
      passed += 1;
      const suffix = detail ? ` (${detail})` : "";
      console.log(`[PASS] ${name} -> HTTP ${status}${suffix}`);
    },
    fail(name, status, detail) {
      failed += 1;
      const suffix = detail ? ` (${detail})` : "";
      console.log(`[FAIL] ${name} -> HTTP ${status}${suffix}`);
    },
    summary() {
      const total = passed + failed;
      console.log(`\nSummary: ${passed} passed, ${failed} failed (total: ${total})`);
      if (failed > 0) {
        process.exitCode = 1;
      }
    },
  };
}

async function main() {
  const report = createReporter();
  const timestamp = Date.now();
  const testEmail = `profile.test.${timestamp}@example.com`;
  const testPassword = generateStrongPassword();
  const testFullName = "Profile Test Student";

  let accessToken = null;

  try {
    // 1. Register a unique temporary user
    // Note: POST /auth/register returns { message, user } without an accessToken.
    const registerRes = await fetch(`${BASE_URL}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: testFullName,
        email: testEmail,
        password: testPassword,
      }),
    });
    const registerData = await readJsonSafe(registerRes);

    if (registerRes.status === 201 && registerData?.user?.id) {
      report.pass("Register temporary test user", registerRes.status);
    } else {
      report.fail(
        "Register temporary test user",
        registerRes.status,
        safeErrorMessage(registerData)
      );
      return;
    }

    // 2. Login to obtain the access token
    const loginRes = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: testPassword,
      }),
    });
    const loginData = await readJsonSafe(loginRes);

    if (loginRes.status === 200 && typeof loginData?.accessToken === "string") {
      accessToken = loginData.accessToken;
      report.pass("Login to obtain access token", loginRes.status);
    } else {
      report.fail(
        "Login to obtain access token",
        loginRes.status,
        safeErrorMessage(loginData)
      );
      return;
    }

    const authHeaders = {
      Authorization: `Bearer ${accessToken}`,
    };

    // 3. GET /profile before creating a profile
    const initialGetRes = await fetch(`${BASE_URL}/profile`, {
      method: "GET",
      headers: authHeaders,
    });
    const initialGetData = await readJsonSafe(initialGetRes);

    const hasSafeUser =
      initialGetData?.user &&
      typeof initialGetData.user.id === "string" &&
      initialGetData.user.email === testEmail &&
      initialGetData.user.fullName === testFullName &&
      !("passwordHash" in initialGetData.user);

    if (
      initialGetRes.status === 200 &&
      hasSafeUser &&
      initialGetData?.profile === null
    ) {
      report.pass(
        "GET /profile returns safe user and null profile initially",
        initialGetRes.status
      );
    } else {
      report.fail(
        "GET /profile returns safe user and null profile initially",
        initialGetRes.status,
        initialGetRes.ok
          ? "Unexpected user/profile shape or passwordHash present"
          : safeErrorMessage(initialGetData)
      );
    }

    // 4. PUT /profile with valid sample data
    const putRes = await fetch(`${BASE_URL}/profile`, {
      method: "PUT",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(SAMPLE_PROFILE),
    });
    const putData = await readJsonSafe(putRes);

    if (putRes.status === 200 && putData?.profile?.id) {
      report.pass("PUT /profile saves valid profile data", putRes.status);
    } else {
      report.fail(
        "PUT /profile saves valid profile data",
        putRes.status,
        safeErrorMessage(putData)
      );
    }

    // 5. GET /profile again and verify saved data matches
    const verifyGetRes = await fetch(`${BASE_URL}/profile`, {
      method: "GET",
      headers: authHeaders,
    });
    const verifyGetData = await readJsonSafe(verifyGetRes);
    const savedProfile = verifyGetData?.profile;

    const mismatchedFields = Object.entries(SAMPLE_PROFILE)
      .filter(([key, expected]) => savedProfile?.[key] !== expected)
      .map(([key]) => key);

    const verifyUserSafe =
      verifyGetData?.user && !("passwordHash" in verifyGetData.user);

    if (
      verifyGetRes.status === 200 &&
      verifyUserSafe &&
      savedProfile &&
      mismatchedFields.length === 0
    ) {
      report.pass(
        "GET /profile returns saved profile matching submitted data",
        verifyGetRes.status
      );
    } else {
      const detail = verifyGetRes.ok
        ? mismatchedFields.length > 0
          ? `Mismatched fields: ${mismatchedFields.join(", ")}`
          : "Missing profile or passwordHash present"
        : safeErrorMessage(verifyGetData);
      report.fail(
        "GET /profile returns saved profile matching submitted data",
        verifyGetRes.status,
        detail
      );
    }

    // 6. Partial update preserves existing fields
    const updatedHeadline = "Updated Backend Developer Profile";
    const partialPutRes = await fetch(`${BASE_URL}/profile`, {
      method: "PUT",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        headline: updatedHeadline,
      }),
    });
    const partialPutData = await readJsonSafe(partialPutRes);

    const partialGetRes = await fetch(`${BASE_URL}/profile`, {
      method: "GET",
      headers: authHeaders,
    });
    const partialGetData = await readJsonSafe(partialGetRes);
    const partialProfile = partialGetData?.profile;

    const expectedAfterPartial = {
      ...SAMPLE_PROFILE,
      headline: updatedHeadline,
    };
    const partialMismatches = Object.entries(expectedAfterPartial)
      .filter(([key, expected]) => partialProfile?.[key] !== expected)
      .map(([key]) => key);

    if (
      partialPutRes.status === 200 &&
      partialGetRes.status === 200 &&
      partialProfile &&
      partialMismatches.length === 0
    ) {
      report.pass(
        "PUT /profile partial update changes headline and preserves existing fields",
        partialPutRes.status
      );
    } else {
      const detail =
        partialPutRes.status !== 200
          ? safeErrorMessage(partialPutData)
          : partialGetRes.status !== 200
            ? safeErrorMessage(partialGetData)
            : partialMismatches.length > 0
              ? `Mismatched fields: ${partialMismatches.join(", ")}`
              : "Missing profile";
      report.fail(
        "PUT /profile partial update changes headline and preserves existing fields",
        partialPutRes.status !== 200 ? partialPutRes.status : partialGetRes.status,
        detail
      );
    }

    // 7. Clear field sets bio to null without affecting other fields
    const clearPutRes = await fetch(`${BASE_URL}/profile`, {
      method: "PUT",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        bio: null,
      }),
    });
    const clearPutData = await readJsonSafe(clearPutRes);

    const clearGetRes = await fetch(`${BASE_URL}/profile`, {
      method: "GET",
      headers: authHeaders,
    });
    const clearGetData = await readJsonSafe(clearGetRes);
    const clearedProfile = clearGetData?.profile;

    const expectedAfterClear = {
      ...expectedAfterPartial,
      bio: null,
    };
    const clearMismatches = Object.entries(expectedAfterClear)
      .filter(([key, expected]) => clearedProfile?.[key] !== expected)
      .map(([key]) => key);

    if (
      clearPutRes.status === 200 &&
      clearGetRes.status === 200 &&
      clearedProfile &&
      clearMismatches.length === 0
    ) {
      report.pass(
        "PUT /profile clears bio to null and preserves other fields",
        clearPutRes.status
      );
    } else {
      const detail =
        clearPutRes.status !== 200
          ? safeErrorMessage(clearPutData)
          : clearGetRes.status !== 200
            ? safeErrorMessage(clearGetData)
            : clearMismatches.length > 0
              ? `Mismatched fields: ${clearMismatches.join(", ")}`
              : "Missing profile";
      report.fail(
        "PUT /profile clears bio to null and preserves other fields",
        clearPutRes.status !== 200 ? clearPutRes.status : clearGetRes.status,
        detail
      );
    }

    // 8. PUT /profile rejects unknown field (including userId)
    const unknownFieldRes = await fetch(`${BASE_URL}/profile`, {
      method: "PUT",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        userId: "00000000-0000-0000-0000-000000000000",
        headline: "Should be rejected",
      }),
    });
    const unknownFieldData = await readJsonSafe(unknownFieldRes);

    if (
      unknownFieldRes.status === 400 &&
      unknownFieldData?.error?.code === "validation_error"
    ) {
      report.pass(
        "PUT /profile rejects unknown field (userId)",
        unknownFieldRes.status,
        safeErrorMessage(unknownFieldData)
      );
    } else {
      report.fail(
        "PUT /profile rejects unknown field (userId)",
        unknownFieldRes.status,
        safeErrorMessage(unknownFieldData)
      );
    }

    // 9. PUT /profile rejects invalid LinkedIn URL
    const badLinkedInRes = await fetch(`${BASE_URL}/profile`, {
      method: "PUT",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        linkedinUrl: "https://evil-linkedin.com/in/profile-test-student",
      }),
    });
    const badLinkedInData = await readJsonSafe(badLinkedInRes);

    if (
      badLinkedInRes.status === 400 &&
      badLinkedInData?.error?.code === "invalid_linkedin_url"
    ) {
      report.pass(
        "PUT /profile rejects invalid LinkedIn URL",
        badLinkedInRes.status,
        safeErrorMessage(badLinkedInData)
      );
    } else {
      report.fail(
        "PUT /profile rejects invalid LinkedIn URL",
        badLinkedInRes.status,
        safeErrorMessage(badLinkedInData)
      );
    }
  } catch (error) {
    report.fail("Profile flow execution", "N/A", error.message);
  } finally {
    report.summary();
  }
}

main();
