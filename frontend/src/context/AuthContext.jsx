import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as authApi from "../api/auth";
import {
  clearAccessToken,
  configureSessionCallbacks,
  getSessionVersion,
  setAccessToken,
} from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [accessToken, setAccessTokenState] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [logoutNotice, setLogoutNotice] = useState("");
  const isMountedRef = useRef(true);

  const applySession = useCallback((nextToken, nextUser) => {
    setAccessToken(nextToken);
    if (isMountedRef.current) {
      setAccessTokenState(nextToken);
      setUser(nextUser);
    }
  }, []);

  const clearSession = useCallback(() => {
    clearAccessToken();
    if (isMountedRef.current) {
      setAccessTokenState(null);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;

    configureSessionCallbacks({
      onTokenRefreshed: (session) => {
        if (!isMountedRef.current) {
          return;
        }
        setAccessTokenState(session.accessToken);
        setUser(session.user);
      },
      onSessionExpired: () => {
        if (!isMountedRef.current) {
          return;
        }
        setAccessTokenState(null);
        setUser(null);
      },
    });

    const startVersion = getSessionVersion();

    (async () => {
      try {
        const session = await authApi.refresh();
        if (!isMountedRef.current) {
          return;
        }
        // Only apply if no login/logout happened while refresh was in flight.
        if (getSessionVersion() === startVersion + 1) {
          setAccessTokenState(session.accessToken);
          setUser(session.user);
        }
      } catch {
        // No active session cookie or refresh failed: stay signed out.
        if (isMountedRef.current && getSessionVersion() === startVersion + 1) {
          setAccessTokenState(null);
          setUser(null);
        }
      } finally {
        if (isMountedRef.current) {
          setIsInitializing(false);
        }
      }
    })();

    return () => {
      isMountedRef.current = false;
      configureSessionCallbacks();
    };
  }, []);

  const login = useCallback(
    async ({ email, password }) => {
      const data = await authApi.login({ email, password });
      if (typeof data?.accessToken !== "string" || !data?.user) {
        throw new Error("Login response did not include valid session data.");
      }
      setLogoutNotice("");
      applySession(data.accessToken, data.user);
      return data;
    },
    [applySession]
  );

  const register = useCallback(async ({ fullName, email, password }) => {
    // Registration does not authenticate the user or return an access token.
    return authApi.register({ fullName, email, password });
  }, []);

  const clearLogoutNotice = useCallback(() => {
    setLogoutNotice("");
  }, []);

  const logout = useCallback(async () => {
    let failed = false;
    try {
      await authApi.logout();
    } catch {
      failed = true;
    } finally {
      // Always clear in-memory state even if the network logout call fails.
      if (isMountedRef.current) {
        setLogoutNotice(
          failed
            ? "Session cleared locally, but the server logout request failed."
            : ""
        );
      }
      clearSession();
    }
  }, [clearSession]);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      isAuthenticated: Boolean(user && accessToken),
      isInitializing,
      logoutNotice,
      clearLogoutNotice,
      login,
      register,
      logout,
    }),
    [
      user,
      accessToken,
      isInitializing,
      logoutNotice,
      clearLogoutNotice,
      login,
      register,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return context;
}
