import { apiRequestUnchecked } from "@/lib/api/client";
import {
  authResponseSchema,
  meResponseSchema,
  tokensResponseSchema,
  type AuthResponse,
  type LoginInput,
  type MeUser,
  type RegisterInput,
} from "@/features/auth/schemas";

type ApiOk<T> = { ok: true; data: T };

type BackendUser = {
  id?: string;
  _id?: string;
  name?: string;
  phone?: string;
  role?: string;
  createdAt?: string;
};

function normalizeRole(role: string | undefined): "SENDER" | "DRIVER" | "ADMIN" {
  const raw = (role ?? "").toLowerCase();
  if (raw === "admin") return "ADMIN";
  if (raw === "driver") return "DRIVER";
  return "SENDER";
}

function mapBackendUser(user: BackendUser) {
  return {
    id: String(user.id ?? user._id ?? ""),
    name: String(user.name ?? ""),
    phone: String(user.phone ?? ""),
    email: null,
    role: normalizeRole(user.role),
    cityId: null,
    createdAt: String(user.createdAt ?? new Date().toISOString()),
  };
}

function unwrapOk<T>(body: unknown): T {
  const b = body as ApiOk<T> | { ok: false; error?: { messageEn?: string; message?: string } };
  if (!b || typeof b !== "object" || !("ok" in b)) throw new Error("Unexpected API response");
  if (!b.ok) {
    const e = b.error;
    throw new Error((e?.messageEn ?? e?.message ?? "Request failed").trim());
  }
  return b.data;
}

export async function requestOtpApi(phone: string): Promise<{ expiresIn: number; devCode?: string }> {
  const requestRes = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/auth/otp/request",
    data: { phone: phone.trim() },
  });
  return unwrapOk<{ expiresIn: number; devCode?: string }>(requestRes);
}

export async function verifyOtpApi(params: {
  phone: string;
  code: string;
  name?: string;
  role?: "SENDER" | "DRIVER";
}): Promise<AuthResponse> {
  const verifyRes = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/auth/otp/verify",
    data: {
      phone: params.phone.trim(),
      code: params.code.trim(),
      ...(params.name ? { name: params.name.trim() } : {}),
      ...(params.role ? { role: params.role.toLowerCase() } : {}),
    },
  });
  const verifyData = unwrapOk<{
    user: BackendUser;
    accessToken: string;
    refreshToken: string;
  }>(verifyRes);
  return authResponseSchema.parse({
    user: mapBackendUser(verifyData.user),
    accessToken: verifyData.accessToken,
    refreshToken: verifyData.refreshToken,
  });
}

export async function logoutApi(): Promise<void> {
  await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/auth/logout",
  });
}

export async function loginApi(body: LoginInput): Promise<AuthResponse> {
  const res = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/auth/login",
    data: {
      phone: body.phone.trim(),
      password: body.password,
    },
  });
  const data = unwrapOk<{
    user: BackendUser;
    accessToken: string;
    refreshToken: string;
  }>(res);
  return authResponseSchema.parse({
    user: mapBackendUser(data.user),
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
  });
}

export async function registerApi(body: RegisterInput): Promise<AuthResponse> {
  const res = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/auth/register",
    data: {
      name: body.name.trim(),
      phone: body.phone.trim(),
      password: body.password,
      role: body.role.toLowerCase(),
    },
  });
  const data = unwrapOk<{
    user: BackendUser;
    accessToken: string;
    refreshToken: string;
  }>(res);
  return authResponseSchema.parse({
    user: mapBackendUser(data.user),
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
  });
}

export async function adminLoginApi(email: string, password: string): Promise<AuthResponse> {
  const verifyRes = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/auth/admin/login",
    data: { email: email.trim(), password },
  });
  const verifyData = unwrapOk<{
    user: BackendUser;
    accessToken: string;
    refreshToken: string;
  }>(verifyRes);
  return authResponseSchema.parse({
    user: mapBackendUser(verifyData.user),
    accessToken: verifyData.accessToken,
    refreshToken: verifyData.refreshToken,
  });
}

export async function refreshTokens(refreshToken: string): Promise<{ accessToken: string; refreshToken: string }> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "POST",
    url: "/auth/refresh",
    data: { refreshToken },
  });
  return tokensResponseSchema.parse(unwrapOk(raw));
}

/** Uses Axios auth interceptor (Bearer from store). */
export async function fetchMeApi(): Promise<MeUser> {
  const raw = await apiRequestUnchecked<unknown>({
    method: "GET",
    url: "/me",
  });
  const user = unwrapOk<BackendUser>(raw);
  const mapped = { ...mapBackendUser(user), city: null, wallet: null };
  return meResponseSchema.parse({ user: mapped }).user;
}
