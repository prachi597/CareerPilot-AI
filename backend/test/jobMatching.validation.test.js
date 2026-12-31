const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
  MIN_JOB_DESCRIPTION_LENGTH,
  MAX_JOB_DESCRIPTION_LENGTH,
  MAX_TARGET_ROLE_LENGTH,
  MAX_COMPANY_LENGTH,
  validateMatchRequestBody,
  validateAiMatchResponse,
} = require("../src/modules/job-matching/jobMatching.validation");

const VALID_DOC_ID = crypto.randomUUID();
const VALID_JD =
  "We are hiring a Backend Developer with experience in Node.js, Express, PostgreSQL, Docker, and automated testing.";

function makeValidAiResponse(overrides = {}) {
  return {
    compatibility_score: 79,
    explanation: "Good overlap on backend API skills; Docker is missing.",
    matched_skills: ["Node.js", "Express", "PostgreSQL"],
    missing_skills: ["Docker"],
    relevant_experience: {
      summary: "Built APIs with Node.js and PostgreSQL.",
      highlights: ["Developed CareerPilot AI backend"],
    },
    qualification_match: {
      status: "partial",
      summary: "Meets degree requirements; missing containerization.",
      matched: ["B.Tech CS"],
      gaps: ["Docker experience"],
    },
    strengths: ["Strong REST API background"],
    areas_to_improve: ["Add Docker deployment evidence"],
    recommendations: [
      {
        area: "DevOps",
        priority: "high",
        action: "Containerize an existing project with Docker.",
      },
    ],
    model_name: "openai/gpt-oss-120b",
    ...overrides,
  };
}

test("validateMatchRequestBody accepts valid input and trims strings", () => {
  const result = validateMatchRequestBody({
    documentId: VALID_DOC_ID,
    jobDescription: `  ${VALID_JD}  `,
    targetRole: "  Backend Developer  ",
    company: "  Acme Corp  ",
  });

  assert.equal(result.error, undefined);
  assert.deepEqual(result.value, {
    documentId: VALID_DOC_ID,
    jobDescription: VALID_JD,
    targetRole: "Backend Developer",
    company: "Acme Corp",
  });
});

test("validateMatchRequestBody accepts omitted or null optional fields", () => {
  const omitted = validateMatchRequestBody({
    documentId: VALID_DOC_ID,
    jobDescription: VALID_JD,
  });
  assert.equal(omitted.error, undefined);
  assert.equal(omitted.value.targetRole, null);
  assert.equal(omitted.value.company, null);

  const nulled = validateMatchRequestBody({
    documentId: VALID_DOC_ID,
    jobDescription: VALID_JD,
    targetRole: null,
    company: null,
  });
  assert.equal(nulled.error, undefined);
  assert.equal(nulled.value.targetRole, null);
  assert.equal(nulled.value.company, null);
});

test("validateMatchRequestBody rejects invalid bodies, IDs, lengths, and unknown keys", () => {
  assert.equal(validateMatchRequestBody(null).error.code, "validation_error");
  assert.equal(validateMatchRequestBody([]).error.code, "validation_error");
  assert.equal(
    validateMatchRequestBody({
      documentId: VALID_DOC_ID,
      jobDescription: VALID_JD,
      extra: true,
    }).error.code,
    "validation_error"
  );
  assert.equal(
    validateMatchRequestBody({
      documentId: "not-a-uuid",
      jobDescription: VALID_JD,
    }).error.code,
    "invalid_document_id"
  );
  assert.equal(
    validateMatchRequestBody({
      documentId: VALID_DOC_ID,
      jobDescription: "x".repeat(MIN_JOB_DESCRIPTION_LENGTH - 1),
    }).error.code,
    "invalid_job_description"
  );
  assert.equal(
    validateMatchRequestBody({
      documentId: VALID_DOC_ID,
      jobDescription: "x".repeat(MAX_JOB_DESCRIPTION_LENGTH + 1),
    }).error.code,
    "invalid_job_description"
  );
  assert.equal(
    validateMatchRequestBody({
      documentId: VALID_DOC_ID,
      jobDescription: VALID_JD,
      targetRole: "   ",
    }).error.code,
    "invalid_target_role"
  );
  assert.equal(
    validateMatchRequestBody({
      documentId: VALID_DOC_ID,
      jobDescription: VALID_JD,
      targetRole: "r".repeat(MAX_TARGET_ROLE_LENGTH + 1),
    }).error.code,
    "invalid_target_role"
  );
  assert.equal(
    validateMatchRequestBody({
      documentId: VALID_DOC_ID,
      jobDescription: VALID_JD,
      company: "c".repeat(MAX_COMPANY_LENGTH + 1),
    }).error.code,
    "invalid_company"
  );
});

test("validateAiMatchResponse normalizes valid payload to camelCase", () => {
  const result = validateAiMatchResponse(makeValidAiResponse());
  assert.equal(result.error, undefined);
  assert.equal(result.value.compatibilityScore, 79);
  assert.deepEqual(result.value.matchedSkills, [
    "Node.js",
    "Express",
    "PostgreSQL",
  ]);
  assert.deepEqual(result.value.missingSkills, ["Docker"]);
  assert.equal(result.value.qualificationMatch.status, "partial");
  assert.equal(result.value.modelName, "openai/gpt-oss-120b");
});

test("validateAiMatchResponse rejects invalid scores, enums, missing keys, and extra fields", () => {
  const badCases = [
    null,
    [],
    makeValidAiResponse({ compatibility_score: 101 }),
    makeValidAiResponse({ compatibility_score: 75.5 }),
    makeValidAiResponse({ extra: true }),
    makeValidAiResponse({
      qualification_match: {
        status: "perfect",
        summary: "Summary",
        matched: [],
        gaps: [],
      },
    }),
    makeValidAiResponse({
      recommendations: [{ area: "Skills", priority: "urgent", action: "Do X" }],
    }),
    makeValidAiResponse({ matched_skills: ["   "] }),
  ];

  for (const payload of badCases) {
    const result = validateAiMatchResponse(payload);
    assert.equal(result.statusCode, 502);
    assert.equal(result.error.code, "ai_invalid_response");
  }

  const missingField = makeValidAiResponse();
  delete missingField.relevant_experience;
  assert.equal(
    validateAiMatchResponse(missingField).error.code,
    "ai_invalid_response"
  );
});
