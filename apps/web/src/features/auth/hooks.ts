import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import i18n from "@/i18n/config";
import {
  adminLoginApi,
  fetchMeApi,
  loginApi,
  logoutApi,
  refreshTokens,
  registerApi,
  requestOtpApi,
  verifyOtpApi,
} from "@/features/auth/api";
import type { AuthResponse, LoginInput, MeUser, RegisterInput } from "@/features/auth/schemas";
import { useAuthStore } from "@/features/auth/store";
import { ME_KEY } from "@/features/auth/keys";
import { disconnectRealtime } from "@/lib/realtime/socket";
import { toDashboardRole } from "@/lib/role";

export function dashboardPathForRole(role: string): string {
  switch (toDashboardRole(role)) {
    case "ADMIN":
      return "/dashboard/admin";
    case "DRIVER":
      return "/dashboard/driver";
    case "SENDER":
    default:
      return "/dashboard/sender";
  }
}

function applyAuthSuccess(
  qc: ReturnType<typeof useQueryClient>,
  setSession: (r: AuthResponse, user?: MeUser | null) => void,
  navigate: ReturnType<typeof useNavigate>,
  data: AuthResponse,
  toastKey: string,
) {
  const meUser: MeUser = { ...data.user, city: null, wallet: null };
  setSession(data, meUser);
  qc.setQueryData(ME_KEY, meUser);
  toast.success(i18n.t(toastKey));
  navigate(dashboardPathForRole(data.user.role), { replace: true });
}

export function useMe(enabled: boolean) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const setUser = useAuthStore((s) => s.setUser);

  return useQuery({
    queryKey: [...ME_KEY],
    enabled: enabled && !!accessToken,
    queryFn: async (): Promise<MeUser> => {
      const user = await fetchMeApi();
      setUser(user);
      return user;
    },
    staleTime: 60_000,
  });
}

export function useAdminLogin() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      adminLoginApi(input.email, input.password),
    onSuccess: (data) => applyAuthSuccess(qc, setSession, navigate, data, "toasts.signedIn"),
  });
}

export function useRequestOtp() {
  return useMutation({
    mutationFn: (phone: string) => requestOtpApi(phone),
  });
}

export function useVerifyOtp(toastKey = "toasts.signedIn") {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  return useMutation({
    mutationFn: (params: {
      phone: string;
      code: string;
      name?: string;
      role?: "SENDER" | "DRIVER";
    }) => verifyOtpApi(params),
    onSuccess: (data) => applyAuthSuccess(qc, setSession, navigate, data, toastKey),
  });
}

export function useLogin() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  return useMutation({
    // An email in the identifier field means the single admin credential login
    // (email + password). Anything else is the phone OTP flow.
    mutationFn: (input: LoginInput) =>
      input.phone.includes("@")
        ? adminLoginApi(input.phone, input.password)
        : loginApi(input),
    onSuccess: (data) => applyAuthSuccess(qc, setSession, navigate, data, "toasts.signedIn"),
  });
}

export function useRegister() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  return useMutation({
    mutationFn: (input: RegisterInput) => registerApi(input),
    onSuccess: (data) => applyAuthSuccess(qc, setSession, navigate, data, "toasts.accountCreated"),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  const clearAuth = useAuthStore((s) => s.clearAuth);

  return useMutation({
    mutationFn: async () => {
      await logoutApi().catch(() => {});
      clearAuth();
      disconnectRealtime();
      qc.clear();
    },
    onSuccess: () => {
      toast.message(i18n.t("toasts.signedOut"));
    },
  });
}

export async function refreshAccessToken(): Promise<boolean> {
  const { refreshToken, setTokens, clearAuth } = useAuthStore.getState();
  if (!refreshToken) return false;
  try {
    const t = await refreshTokens(refreshToken);
    setTokens(t.accessToken, t.refreshToken);
    return true;
  } catch {
    clearAuth();
    return false;
  }
}
