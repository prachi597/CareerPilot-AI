const crypto = require("node:crypto");

const BASE_URL = "http://127.0.0.1:4000";
const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024;
const MINIMAL_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");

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

function safeError(data) {
  const code = data?.error?.code;
  const message = data?.error?.message;
  return code || message
    ? `${code ?? "unknown"}: ${message ?? "No message"}`
    : "No error details";
}

function makeResumeForm(content, filename = "resume.pdf", mimeType = "application/pdf") {
  const form = new FormData();
  form.append("resume", new Blob([content], { type: mimeType }), filename);
  return form;
}

function createReporter() {
  let passed = 0;
  let failed = 0;

  return {
    pass(name, status, detail) {
      passed += 1;
      console.log(`[PASS] ${name} -> HTTP ${status}${detail ? ` (${detail})` : ""}`);
    },
    fail(name, status, detail) {
      failed += 1;
      console.log(`[FAIL] ${name} -> HTTP ${status}${detail ? ` (${detail})` : ""}`);
    },
    summary() {
      console.log(`\nSummary: ${passed} passed, ${failed} failed (total: ${passed + failed})`);
      if (failed > 0) {
        process.exitCode = 1;
      }
    },
  };
}

async function registerAndLogin(label, timestamp) {
  const email = `doc.${label}.${timestamp}@example.com`;
  const password = generateStrongPassword();

  const registerRes = await fetch(`${BASE_URL}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fullName: `Document Test ${label}`,
      email,
      password,
    }),
  });

  if (registerRes.status !== 201) {
    const data = await readJsonSafe(registerRes);
    throw new Error(`Register ${label} failed: HTTP ${registerRes.status} (${safeError(data)})`);
  }

  const loginRes = await fetch(`${BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  const loginData = await readJsonSafe(loginRes);
  if (loginRes.status !== 200 || typeof loginData?.accessToken !== "string") {
    throw new Error(`Login ${label} failed: HTTP ${loginRes.status} (${safeError(loginData)})`);
  }

  return loginData.accessToken;
}

async function main() {
  const report = createReporter();
  const timestamp = Date.now();
  let uploadedId = null;

  try {
    const tokenA = await registerAndLogin("usera", timestamp);
    const tokenB = await registerAndLogin("userb", timestamp);
    const authA = { Authorization: `Bearer ${tokenA}` };
    const authB = { Authorization: `Bearer ${tokenB}` };

    // 1. Unauthenticated upload rejected before Multer
    const unauthRes = await fetch(`${BASE_URL}/documents/resume`, {
      method: "POST",
      body: makeResumeForm(MINIMAL_PDF),
    });
    const unauthData = await readJsonSafe(unauthRes);
    if (unauthRes.status === 401 && unauthData?.error?.code === "unauthorized") {
      report.pass("Unauthenticated upload rejected", unauthRes.status);
    } else {
      report.fail("Unauthenticated upload rejected", unauthRes.status, safeError(unauthData));
    }

    // 2. Missing file rejected
    const missingRes = await fetch(`${BASE_URL}/documents/resume`, {
      method: "POST",
      headers: authA,
      body: new FormData(),
    });
    const missingData = await readJsonSafe(missingRes);
    if (missingRes.status === 400 && missingData?.error?.code === "missing_file") {
      report.pass("Missing file rejected", missingRes.status);
    } else {
      report.fail("Missing file rejected", missingRes.status, safeError(missingData));
    }

    // 3. Wrong file extension rejected
    const wrongExtRes = await fetch(`${BASE_URL}/documents/resume`, {
      method: "POST",
      headers: authA,
      body: makeResumeForm(MINIMAL_PDF, "resume.txt", "application/pdf"),
    });
    const wrongExtData = await readJsonSafe(wrongExtRes);
    if (wrongExtRes.status === 400 && wrongExtData?.error?.code === "invalid_file_type") {
      report.pass("Wrong file extension rejected", wrongExtRes.status);
    } else {
      report.fail("Wrong file extension rejected", wrongExtRes.status, safeError(wrongExtData));
    }

    // 4. Fake PDF signature rejected
    const fakePdfRes = await fetch(`${BASE_URL}/documents/resume`, {
      method: "POST",
      headers: authA,
      body: makeResumeForm(Buffer.from("not a real pdf"), "fake.pdf", "application/pdf"),
    });
    const fakePdfData = await readJsonSafe(fakePdfRes);
    if (fakePdfRes.status === 400 && fakePdfData?.error?.code === "invalid_pdf_signature") {
      report.pass("Invalid PDF signature rejected", fakePdfRes.status);
    } else {
      report.fail("Invalid PDF signature rejected", fakePdfRes.status, safeError(fakePdfData));
    }

    // 5. Oversized file (> 5 MB) rejected
    const oversized = Buffer.alloc(MAX_RESUME_SIZE_BYTES + 1);
    Buffer.from("%PDF-").copy(oversized);
    const bigRes = await fetch(`${BASE_URL}/documents/resume`, {
      method: "POST",
      headers: authA,
      body: makeResumeForm(oversized, "large.pdf", "application/pdf"),
    });
    const bigData = await readJsonSafe(bigRes);
    if (bigRes.status === 413 && bigData?.error?.code === "file_too_large") {
      report.pass("Oversized PDF rejected (> 5 MB)", bigRes.status);
    } else {
      report.fail("Oversized PDF rejected (> 5 MB)", bigRes.status, safeError(bigData));
    }

    // 6. User A uploads a valid PDF resume
    const uploadRes = await fetch(`${BASE_URL}/documents/resume`, {
      method: "POST",
      headers: authA,
      body: makeResumeForm(MINIMAL_PDF, "prachi_resume.pdf", "application/pdf"),
    });
    const uploadData = await readJsonSafe(uploadRes);
    const doc = uploadData?.document;

    if (
      uploadRes.status === 201 &&
      doc?.id &&
      doc.kind === "resume" &&
      doc.status === "uploaded" &&
      doc.originalFilename === "prachi_resume.pdf" &&
      !("storageKey" in doc)
    ) {
      uploadedId = doc.id;
      report.pass("User A uploads valid PDF resume", uploadRes.status);
    } else {
      report.fail(
        "User A uploads valid PDF resume",
        uploadRes.status,
        uploadRes.ok ? "Unexpected metadata shape or storageKey exposed" : safeError(uploadData)
      );
      return;
    }

    // 7. User A lists own resumes
    const listARes = await fetch(`${BASE_URL}/documents/resume`, {
      headers: authA,
    });
    const listAData = await readJsonSafe(listARes);
    const hasUploaded = Array.isArray(listAData?.documents) &&
      listAData.documents.some((item) => item.id === uploadedId);
    if (listARes.status === 200 && hasUploaded) {
      report.pass("User A lists own uploaded resume", listARes.status);
    } else {
      report.fail("User A lists own uploaded resume", listARes.status, safeError(listAData));
    }

    // 8. User A fetches metadata for owned resume
    const getARes = await fetch(`${BASE_URL}/documents/resume/${uploadedId}`, {
      headers: authA,
    });
    const getAData = await readJsonSafe(getARes);
    if (getARes.status === 200 && getAData?.document?.id === uploadedId) {
      report.pass("User A retrieves owned resume metadata", getARes.status);
    } else {
      report.fail("User A retrieves owned resume metadata", getARes.status, safeError(getAData));
    }

    // 9. User A downloads owned resume as attachment
    const downloadARes = await fetch(
      `${BASE_URL}/documents/resume/${uploadedId}/download`,
      { headers: authA }
    );
    const disposition = downloadARes.headers.get("content-disposition") || "";
    const downloadedBuf = Buffer.from(await downloadARes.arrayBuffer());
    if (
      downloadARes.status === 200 &&
      downloadARes.headers.get("content-type") === "application/pdf" &&
      disposition.includes("attachment") &&
      downloadedBuf.subarray(0, 5).toString("ascii") === "%PDF-"
    ) {
      report.pass("User A downloads owned resume as attachment", downloadARes.status);
    } else {
      report.fail("User A downloads owned resume as attachment", downloadARes.status);
    }

    // 10. Invalid UUID rejected
    const badIdRes = await fetch(`${BASE_URL}/documents/resume/not-a-uuid`, {
      headers: authA,
    });
    const badIdData = await readJsonSafe(badIdRes);
    if (badIdRes.status === 400 && badIdData?.error?.code === "invalid_document_id") {
      report.pass("Invalid document ID rejected", badIdRes.status);
    } else {
      report.fail("Invalid document ID rejected", badIdRes.status, safeError(badIdData));
    }

    // 11. User B cannot see, read, download, or delete User A's resume
    const listBRes = await fetch(`${BASE_URL}/documents/resume`, { headers: authB });
    const listBData = await readJsonSafe(listBRes);
    const leakedToB =
      Array.isArray(listBData?.documents) &&
      listBData.documents.some((item) => item.id === uploadedId);
    if (listBRes.status === 200 && !leakedToB) {
      report.pass("User B list excludes User A resume", listBRes.status);
    } else {
      report.fail("User B list excludes User A resume", listBRes.status);
    }

    const getBRes = await fetch(`${BASE_URL}/documents/resume/${uploadedId}`, {
      headers: authB,
    });
    if (getBRes.status === 404) {
      report.pass("User B cannot fetch User A resume metadata", getBRes.status);
    } else {
      report.fail("User B cannot fetch User A resume metadata", getBRes.status);
    }

    const downloadBRes = await fetch(
      `${BASE_URL}/documents/resume/${uploadedId}/download`,
      { headers: authB }
    );
    if (downloadBRes.status === 404) {
      report.pass("User B cannot download User A resume", downloadBRes.status);
    } else {
      report.fail("User B cannot download User A resume", downloadBRes.status);
    }

    const deleteBRes = await fetch(`${BASE_URL}/documents/resume/${uploadedId}`, {
      method: "DELETE",
      headers: authB,
    });
    if (deleteBRes.status === 404) {
      report.pass("User B cannot delete User A resume", deleteBRes.status);
    } else {
      report.fail("User B cannot delete User A resume", deleteBRes.status);
    }

    // 12. User A deletes own resume
    const deleteARes = await fetch(`${BASE_URL}/documents/resume/${uploadedId}`, {
      method: "DELETE",
      headers: authA,
    });
    if (deleteARes.status === 200) {
      report.pass("User A deletes owned resume", deleteARes.status);
    } else {
      report.fail("User A deletes owned resume", deleteARes.status);
    }

    // 13. Deleted resume returns 404 on metadata and download
    const afterDeleteRes = await fetch(`${BASE_URL}/documents/resume/${uploadedId}`, {
      headers: authA,
    });
    if (afterDeleteRes.status === 404) {
      report.pass("Deleted resume returns 404", afterDeleteRes.status);
    } else {
      report.fail("Deleted resume returns 404", afterDeleteRes.status);
    }
  } catch (error) {
    report.fail("Documents flow execution", "N/A", error.message);
  } finally {
    report.summary();
  }
}

main();
