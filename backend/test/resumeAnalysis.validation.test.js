const test = require("node:test");
const assert = require("node:assert/strict");

const {
  validateAnalyzeRequestBody,
  validateAiAnalysisResponse,
} = require("../src/modules/resume-analysis/resumeAnalysis.validation");

function makeValidAiResponse() {
  return {
    overall_score: 84,
    summary: "Strong backend foundation with relevant Node.js and PostgreSQL projects.",
    strengths: ["Hands-on API development experience"],
    weaknesses: ["Limited automated test metrics mentioned"],
    suggestions: [
      {
        area: "Testing",
        priority: "high",
        action: "Add concise metrics describing unit and integration tests.",
      },
    ],
    extracted_profile: {
      skills: ["Node.js", "PostgreSQL"],
      education: ["B.Tech in Computer Science"],
      experience_years: 1.5,
      projects: ["CareerPilot AI"],
    },
    model_name: "openai/gpt-oss-120b",
  };
}

function assertInvalidAiResponse(payload, label) {
  const result = validateAiAnalysisResponse(payload);
  assert.equal(result.value, undefined, `${label}: expected rejection`);
  assert.equal(result.statusCode, 502, `${label}: expected status 502`);
  assert.equal(
    result.error?.code,
    "ai_invalid_response",
    `${label}: expected code ai_invalid_response`
  );
}

// A. Request body validation
test("validateAnalyzeRequestBody accepts undefined and empty object", () => {
  assert.deepEqual(validateAnalyzeRequestBody(undefined), {
    value: { hasTargetRole: false, targetRole: null },
  });
  assert.deepEqual(validateAnalyzeRequestBody({}), {
    value: { hasTargetRole: false, targetRole: null },
  });
});

test("validateAnalyzeRequestBody trims valid targetRole and preserves explicit null", () => {
  assert.deepEqual(
    validateAnalyzeRequestBody({ targetRole: "  Backend Developer  " }),
    {
      value: { hasTargetRole: true, targetRole: "Backend Developer" },
    }
  );
  assert.deepEqual(validateAnalyzeRequestBody({ targetRole: null }), {
    value: { hasTargetRole: true, targetRole: null },
  });
});

test("validateAnalyzeRequestBody rejects invalid targetRole values", () => {
  for (const badRole of ["", "   \n\t ", "x".repeat(101), 123, true, []]) {
    const result = validateAnalyzeRequestBody({ targetRole: badRole });
    assert.equal(result.statusCode, 400);
    assert.equal(result.error?.code, "invalid_target_role");
  }
});

test("validateAnalyzeRequestBody rejects unknown fields, non-objects, and arrays", () => {
  for (const badBody of [
    null,
    [],
    "Backend Developer",
    42,
    true,
    { targetRole: "Backend Developer", extra: true },
    { userId: "00000000-0000-0000-0000-000000000000" },
  ]) {
    const result = validateAnalyzeRequestBody(badBody);
    assert.equal(result.statusCode, 400);
    assert.equal(result.error?.code, "validation_error");
  }
});

// B. Valid AI response
test("validateAiAnalysisResponse accepts complete valid response and maps camelCase keys", () => {
  const raw = makeValidAiResponse();
  const snapshot = structuredClone(raw);

  const result = validateAiAnalysisResponse(raw);

  assert.equal(result.error, undefined);
  assert.deepEqual(result.value, {
    overallScore: 84,
    summary: raw.summary,
    strengths: raw.strengths,
    weaknesses: raw.weaknesses,
    suggestions: raw.suggestions,
    extractedProfile: {
      skills: raw.extracted_profile.skills,
      education: raw.extracted_profile.education,
      experienceYears: 1.5,
      projects: raw.extracted_profile.projects,
    },
    modelName: "openai/gpt-oss-120b",
  });
  // Must not mutate input payload.
  assert.deepEqual(raw, snapshot);
});

test("validateAiAnalysisResponse accepts empty arrays and null/decimal experience_years", () => {
  const raw = makeValidAiResponse();
  raw.strengths = [];
  raw.weaknesses = [];
  raw.suggestions = [];
  raw.extracted_profile = {
    skills: [],
    education: [],
    experience_years: null,
    projects: [],
  };

  const resultNull = validateAiAnalysisResponse(raw);
  assert.equal(resultNull.error, undefined);
  assert.equal(resultNull.value.extractedProfile.experienceYears, null);
  assert.deepEqual(resultNull.value.strengths, []);
  assert.deepEqual(resultNull.value.weaknesses, []);
  assert.deepEqual(resultNull.value.suggestions, []);
  assert.deepEqual(resultNull.value.extractedProfile.skills, []);
  assert.deepEqual(resultNull.value.extractedProfile.education, []);
  assert.deepEqual(resultNull.value.extractedProfile.projects, []);

  raw.extracted_profile.experience_years = 2.75;
  const resultDecimal = validateAiAnalysisResponse(raw);
  assert.equal(resultDecimal.error, undefined);
  assert.equal(resultDecimal.value.extractedProfile.experienceYears, 2.75);
});

// C. Invalid AI response
test("validateAiAnalysisResponse rejects missing required or unexpected top-level fields", () => {
  assertInvalidAiResponse(null, "null payload");
  assertInvalidAiResponse([], "array payload");

  for (const field of [
    "overall_score",
    "summary",
    "strengths",
    "weaknesses",
    "suggestions",
    "extracted_profile",
    "model_name",
  ]) {
    const missing = makeValidAiResponse();
    delete missing[field];
    assertInvalidAiResponse(missing, `missing ${field}`);
  }

  const extra = makeValidAiResponse();
  extra.unexpected = "value";
  assertInvalidAiResponse(extra, "extra top-level field");
});

test("validateAiAnalysisResponse rejects invalid overall_score values", () => {
  for (const badScore of [-1, 101, 75.5, "84", true, false, null, NaN, Infinity]) {
    const payload = makeValidAiResponse();
    payload.overall_score = badScore;
    assertInvalidAiResponse(payload, `overall_score=${String(badScore)}`);
  }
});

test("validateAiAnalysisResponse rejects invalid summary values", () => {
  for (const badSummary of ["", "   ", "s".repeat(2001), 123, null]) {
    const payload = makeValidAiResponse();
    payload.summary = badSummary;
    assertInvalidAiResponse(payload, "invalid summary");
  }
});

test("validateAiAnalysisResponse rejects invalid strengths and weaknesses lists", () => {
  for (const listField of ["strengths", "weaknesses"]) {
    const tooMany = makeValidAiResponse();
    tooMany[listField] = Array.from({ length: 21 }, (_, i) => `item ${i}`);
    assertInvalidAiResponse(tooMany, `${listField} > 20 items`);

    for (const badItem of ["", "   ", 42, null, "x".repeat(501)]) {
      const payload = makeValidAiResponse();
      payload[listField] = [badItem];
      assertInvalidAiResponse(payload, `${listField} bad item`);
    }
  }
});

test("validateAiAnalysisResponse rejects invalid suggestions", () => {
  const tooMany = makeValidAiResponse();
  tooMany.suggestions = Array.from({ length: 21 }, () => ({
    area: "Area",
    priority: "low",
    action: "Action",
  }));
  assertInvalidAiResponse(tooMany, "suggestions > 20 items");

  const missingField = makeValidAiResponse();
  delete missingField.suggestions[0].action;
  assertInvalidAiResponse(missingField, "suggestion missing field");

  const extraField = makeValidAiResponse();
  extraField.suggestions[0].extra = "nope";
  assertInvalidAiResponse(extraField, "suggestion extra field");

  const badPriority = makeValidAiResponse();
  badPriority.suggestions[0].priority = "urgent";
  assertInvalidAiResponse(badPriority, "suggestion invalid priority");

  const longArea = makeValidAiResponse();
  longArea.suggestions[0].area = "a".repeat(121);
  assertInvalidAiResponse(longArea, "suggestion area > 120");

  const longAction = makeValidAiResponse();
  longAction.suggestions[0].action = "a".repeat(601);
  assertInvalidAiResponse(longAction, "suggestion action > 600");
});

test("validateAiAnalysisResponse rejects invalid extracted_profile objects and limits", () => {
  for (const field of ["skills", "education", "experience_years", "projects"]) {
    const missing = makeValidAiResponse();
    delete missing.extracted_profile[field];
    assertInvalidAiResponse(missing, `extracted_profile missing ${field}`);
  }

  const extra = makeValidAiResponse();
  extra.extracted_profile.extra = "nope";
  assertInvalidAiResponse(extra, "extracted_profile extra field");

  const tooManySkills = makeValidAiResponse();
  tooManySkills.extracted_profile.skills = Array.from(
    { length: 101 },
    (_, i) => `skill-${i}`
  );
  assertInvalidAiResponse(tooManySkills, "skills > 100");

  const longSkill = makeValidAiResponse();
  longSkill.extracted_profile.skills = ["s".repeat(121)];
  assertInvalidAiResponse(longSkill, "skill item > 120");

  const tooManyEdu = makeValidAiResponse();
  tooManyEdu.extracted_profile.education = Array.from(
    { length: 21 },
    (_, i) => `edu-${i}`
  );
  assertInvalidAiResponse(tooManyEdu, "education > 20");

  const longEdu = makeValidAiResponse();
  longEdu.extracted_profile.education = ["e".repeat(301)];
  assertInvalidAiResponse(longEdu, "education item > 300");

  const tooManyProjects = makeValidAiResponse();
  tooManyProjects.extracted_profile.projects = Array.from(
    { length: 31 },
    (_, i) => `proj-${i}`
  );
  assertInvalidAiResponse(tooManyProjects, "projects > 30");

  const longProject = makeValidAiResponse();
  longProject.extracted_profile.projects = ["p".repeat(301)];
  assertInvalidAiResponse(longProject, "project item > 300");
});

test("validateAiAnalysisResponse rejects invalid experience_years values", () => {
  for (const badYears of [-0.1, 60.1, 61, true, false, "2", NaN, Infinity, -Infinity]) {
    const payload = makeValidAiResponse();
    payload.extracted_profile.experience_years = badYears;
    assertInvalidAiResponse(payload, `experience_years=${String(badYears)}`);
  }
});

test("validateAiAnalysisResponse rejects empty or non-string model_name", () => {
  for (const badModel of ["", "   ", 123, null, true]) {
    const payload = makeValidAiResponse();
    payload.model_name = badModel;
    assertInvalidAiResponse(payload, "invalid model_name");
  }
});
