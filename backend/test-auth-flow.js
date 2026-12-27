
const BASE_URL = "http://localhost:4000";

async function testAuthFlow() {
  let accessToken;
  let refreshCookie;

  try {
    // 1. Login
    console.log("\n1. Testing Login...");

    const loginResponse = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "prachi.test@example.com",
        password: "TestPass123!",
      }),
    });

    const loginData = await loginResponse.json();
    const setCookie = loginResponse.headers.get("set-cookie");

    if (!loginResponse.ok) {
      throw new Error(`Login failed: HTTP ${loginResponse.status}`);
    }

    accessToken = loginData.accessToken;
    refreshCookie = setCookie?.split(";")[0];

    if (!accessToken || !refreshCookie) {
      throw new Error("Login did not return the expected tokens.");
    }

    console.log("Login:", loginResponse.status);

    // 2. Access protected profile
    console.log("\n2. Testing Protected Profile...");

    const profileResponse = await fetch(`${BASE_URL}/auth/me`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    console.log("Profile:", profileResponse.status);

    // 3. Refresh session
    console.log("\n3. Testing Refresh Token...");

    const refreshResponse = await fetch(`${BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: {
        Cookie: refreshCookie,
      },
    });

    const refreshData = await refreshResponse.json();
    const newSetCookie = refreshResponse.headers.get("set-cookie");

    console.log("Refresh:", refreshResponse.status);

    if (!refreshResponse.ok) {
      throw new Error("Refresh failed.");
    }

    accessToken = refreshData.accessToken;
    refreshCookie = newSetCookie?.split(";")[0];

    if (!accessToken || !refreshCookie) {
      throw new Error("Refresh did not return replacement tokens.");
    }

    // 4. Logout
    console.log("\n4. Testing Logout...");

    const logoutResponse = await fetch(`${BASE_URL}/auth/logout`, {
      method: "POST",
      headers: {
        Cookie: refreshCookie,
      },
    });

    console.log("Logout:", logoutResponse.status);

    // 5. Confirm revoked refresh token cannot be reused
    console.log("\n5. Testing Revoked Refresh Token...");

    const reuseResponse = await fetch(`${BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: {
        Cookie: refreshCookie,
      },
    });

    console.log("Reused token:", reuseResponse.status);

    if (
      loginResponse.status === 200 &&
      profileResponse.status === 200 &&
      refreshResponse.status === 200 &&
      logoutResponse.status === 200 &&
      reuseResponse.status === 401
    ) {
      console.log("\nALL AUTHENTICATION TESTS PASSED!");
    } else {
      console.log("\nSome authentication tests failed.");
    }
  } catch (error) {
    console.error("\nTEST ERROR:", error.message);
  }
}

testAuthFlow();
