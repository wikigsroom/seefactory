import { create } from "zustand";

type AdminUser = {
  id: string;
  account: string;
  nickname: string;
  role: string;
};

type AuthState = {
  accessToken: string | null;
  refreshToken: string | null;
  admin: AdminUser | null;
  setAuth: (payload: { accessToken: string; refreshToken: string; admin: AdminUser }) => void;
  logout: () => void;
};

const TOKEN_KEY = "seeFactoryAdminToken";
const REFRESH_KEY = "seeFactoryAdminRefreshToken";
const ADMIN_KEY = "seeFactoryAdminUser";

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: localStorage.getItem(TOKEN_KEY),
  refreshToken: localStorage.getItem(REFRESH_KEY),
  admin: localStorage.getItem(ADMIN_KEY) ? JSON.parse(localStorage.getItem(ADMIN_KEY) || "null") : null,
  setAuth: (payload) => {
    localStorage.setItem(TOKEN_KEY, payload.accessToken);
    localStorage.setItem(REFRESH_KEY, payload.refreshToken);
    localStorage.setItem(ADMIN_KEY, JSON.stringify(payload.admin));
    set(payload);
  },
  logout: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(ADMIN_KEY);
    set({ accessToken: null, refreshToken: null, admin: null });
  }
}));
