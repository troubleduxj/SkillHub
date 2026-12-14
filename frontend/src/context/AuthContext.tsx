import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi, loadStoredTokens, saveStoredTokens } from '../api/client';
import type { PublicUser, UserRole } from '../types/api';

const ROLE_WEIGHT: Record<UserRole, number> = {
  consumer: 10,
  contributor: 20,
  reviewer: 30,
  admin: 40,
};

interface AuthContextValue {
  user: PublicUser | null;
  isLoading: boolean;
  hasRole: (minRole: UserRole) => boolean;
  login: (identifier: string, password: string) => Promise<PublicUser>;
  register: (payload: {
    username: string;
    email: string;
    password: string;
    display_name?: string;
  }) => Promise<PublicUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const tokens = loadStoredTokens();
    if (!tokens) {
      setIsLoading(false);
      return;
    }
    authApi
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        saveStoredTokens(null);
        setUser(null);
      })
      .finally(() => setIsLoading(false));
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await authApi.login(identifier, password);
    saveStoredTokens({ access_token: res.access_token, refresh_token: res.refresh_token });
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (payload: { username: string; email: string; password: string; display_name?: string }) => {
      const res = await authApi.register(payload);
      saveStoredTokens({ access_token: res.access_token, refresh_token: res.refresh_token });
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const logout = useCallback(async () => {
    const tokens = loadStoredTokens();
    if (tokens?.refresh_token) {
      await authApi.logout(tokens.refresh_token).catch(() => {});
    }
    saveStoredTokens(null);
    setUser(null);
  }, []);

  const hasRole = useCallback(
    (minRole: UserRole) => {
      if (!user) return false;
      return ROLE_WEIGHT[user.role] >= ROLE_WEIGHT[minRole];
    },
    [user],
  );

  const value = useMemo(
    () => ({ user, isLoading, hasRole, login, register, logout }),
    [user, isLoading, hasRole, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
