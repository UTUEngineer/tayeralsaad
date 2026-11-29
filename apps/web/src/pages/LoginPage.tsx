import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate, Link } from "react-router-dom";
import { Loader2, Package } from "lucide-react";

import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { useAuth } from "@/context/AuthContext";
import {
  createLoginFormSchema,
  createRegisterFormSchema,
  type LoginFormValues,
  type RegisterFormValues,
} from "@/features/auth/formSchemas";
import { useAdminLogin, useRequestOtp, useVerifyOtp } from "@/features/auth/hooks";
import { getCities, type City } from "@/lib/api/cities";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function AuthLoginForm() {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language?.toLowerCase().startsWith("ar");
  const adminLogin = useAdminLogin();
  const requestOtp = useRequestOtp();
  const verifyOtp = useVerifyOtp("toasts.signedIn");

  const [otpStepPhone, setOtpStepPhone] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);

  const schema = useMemo(() => createLoginFormSchema(t), [t, i18n.language]);
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { phone: "", password: "" },
    mode: "onSubmit",
  });

  const identifierValue = form.watch("phone") ?? "";
  const isAdminEmail = identifierValue.includes("@");
  const isBusy = adminLogin.isPending || requestOtp.isPending || verifyOtp.isPending;

  const activeError =
    otpError ||
    (adminLogin.isError && adminLogin.error instanceof Error ? adminLogin.error.message : null) ||
    (requestOtp.isError && requestOtp.error instanceof Error ? requestOtp.error.message : null) ||
    (verifyOtp.isError && verifyOtp.error instanceof Error ? verifyOtp.error.message : null);

  if (otpStepPhone) {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setOtpError(null);
          const trimmed = otpCode.trim();
          if (trimmed.length < 4) {
            setOtpError(isAr ? "يرجى إدخال رمز التحقق المرسل إلى هاتفك" : "Please enter the verification code.");
            return;
          }
          verifyOtp.mutate({ phone: otpStepPhone, code: trimmed });
        }}
        noValidate
      >
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="font-medium text-foreground">
            {isAr ? "تم إرسال رمز التحقق عبر واتساب إلى:" : "Verification code sent via WhatsApp to:"}
          </p>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground" dir="ltr">
            {otpStepPhone}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="auth-login-otp">{isAr ? "رمز التحقق (OTP)" : "Verification Code (OTP)"}</Label>
          <Input
            id="auth-login-otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="0000"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className="text-center font-mono text-lg tracking-[0.4em]"
            dir="ltr"
          />
        </div>

        {activeError ? (
          <Alert variant="destructive">
            <AlertDescription>{activeError}</AlertDescription>
          </Alert>
        ) : null}

        <Button className="w-full" type="submit" disabled={isBusy}>
          {verifyOtp.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {isAr ? "تأكيد الدخول" : "Verify & Sign In"}
        </Button>

        <div className="flex items-center justify-between gap-2 text-xs">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={() => {
              setOtpStepPhone(null);
              setOtpCode("");
              setOtpError(null);
            }}
          >
            {isAr ? "تغيير الرقم" : "Change phone"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={() => {
              setOtpError(null);
              requestOtp.mutate(otpStepPhone, {
                onSuccess: (res) => {
                  if (res.devCode) {
                    verifyOtp.mutate({ phone: otpStepPhone, code: res.devCode });
                  }
                },
              });
            }}
          >
            {isAr ? "إعادة إرسال الرمز" : "Resend code"}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit((data) => {
        setOtpError(null);
        const id = data.phone.trim();
        if (id.includes("@")) {
          adminLogin.mutate({ email: id, password: data.password ?? "" });
          return;
        }
        requestOtp.mutate(id, {
          onSuccess: (res) => {
            if (res.devCode) {
              verifyOtp.mutate({ phone: id, code: res.devCode });
            } else {
              setOtpStepPhone(id);
              setOtpCode("");
            }
          },
        });
      })}
      noValidate
    >
      <div className="space-y-2">
        <Label htmlFor="auth-login-phone">{t("auth.phoneOrEmail")}</Label>
        <Input
          id="auth-login-phone"
          autoComplete="username"
          placeholder={t("auth.phoneOrEmailPlaceholder")}
          aria-invalid={!!form.formState.errors.phone}
          aria-describedby={form.formState.errors.phone ? "auth-login-phone-err" : undefined}
          {...form.register("phone")}
        />
        {form.formState.errors.phone ? (
          <p id="auth-login-phone-err" className="text-sm text-destructive">
            {form.formState.errors.phone.message}
          </p>
        ) : null}
      </div>

      {isAdminEmail ? (
        <div className="space-y-2">
          <Label htmlFor="auth-login-password">{t("auth.password")}</Label>
          <Input
            id="auth-login-password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!form.formState.errors.password}
            aria-describedby={form.formState.errors.password ? "auth-login-password-err" : undefined}
            {...form.register("password")}
          />
          {form.formState.errors.password ? (
            <p id="auth-login-password-err" className="text-sm text-destructive">
              {form.formState.errors.password.message}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {isAr
            ? "للمرسلين والسائقين: أدخل رقم هاتفك لاستلام رمز التحقق (OTP). للإدارة: أدخل البريد الإلكتروني."
            : "Senders & Drivers: enter your phone number for OTP sign-in. Admins: enter your email."}
        </p>
      )}

      {activeError ? (
        <Alert variant="destructive">
          <AlertDescription>{activeError}</AlertDescription>
        </Alert>
      ) : null}

      <Button className="w-full" type="submit" disabled={isBusy}>
        {isBusy ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {isAdminEmail
          ? t("auth.signIn")
          : isAr
            ? "إرسال رمز التحقق"
            : "Send Verification Code"}
      </Button>
    </form>
  );
}

function AuthRegisterForm({ cities }: { cities: City[] }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language?.toLowerCase().startsWith("ar");
  const requestOtp = useRequestOtp();
  const verifyOtp = useVerifyOtp("toasts.accountCreated");

  const [pendingReg, setPendingReg] = useState<RegisterFormValues | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState<string | null>(null);

  const schema = useMemo(() => createRegisterFormSchema(t), [t, i18n.language]);
  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: "",
      phone: "",
      role: "SENDER",
      cityId: "",
    },
    mode: "onSubmit",
  });

  const isBusy = requestOtp.isPending || verifyOtp.isPending;
  const activeError =
    otpError ||
    (requestOtp.isError && requestOtp.error instanceof Error ? requestOtp.error.message : null) ||
    (verifyOtp.isError && verifyOtp.error instanceof Error ? verifyOtp.error.message : null);

  if (pendingReg) {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setOtpError(null);
          const trimmed = otpCode.trim();
          if (trimmed.length < 4) {
            setOtpError(isAr ? "يرجى إدخال رمز التحقق" : "Please enter the verification code.");
            return;
          }
          verifyOtp.mutate({
            phone: pendingReg.phone,
            code: trimmed,
            name: pendingReg.name,
            role: pendingReg.role,
          });
        }}
        noValidate
      >
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="font-medium text-foreground">
            {isAr ? "أدخل رمز التحقق المرسل عبر واتساب إلى:" : "Enter the WhatsApp code sent to:"}
          </p>
          <p className="mt-0.5 font-mono text-xs text-muted-foreground" dir="ltr">
            {pendingReg.phone}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="auth-reg-otp">{isAr ? "رمز التحقق (OTP)" : "Verification Code (OTP)"}</Label>
          <Input
            id="auth-reg-otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="0000"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className="text-center font-mono text-lg tracking-[0.4em]"
            dir="ltr"
          />
        </div>

        {activeError ? (
          <Alert variant="destructive">
            <AlertDescription>{activeError}</AlertDescription>
          </Alert>
        ) : null}

        <Button className="w-full" type="submit" disabled={isBusy}>
          {verifyOtp.isPending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {t("auth.createAccount")}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full"
          disabled={isBusy}
          onClick={() => {
            setPendingReg(null);
            setOtpCode("");
            setOtpError(null);
          }}
        >
          {isAr ? "رجوع لتعديل البيانات" : "Back to edit details"}
        </Button>
      </form>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit((data) => {
        setOtpError(null);
        const phone = data.phone.trim();
        requestOtp.mutate(phone, {
          onSuccess: (res) => {
            if (res.devCode) {
              verifyOtp.mutate({
                phone,
                code: res.devCode,
                name: data.name,
                role: data.role,
              });
            } else {
              setPendingReg(data);
              setOtpCode("");
            }
          },
        });
      })}
      noValidate
    >
      <div className="space-y-2">
        <Label htmlFor="auth-reg-name">{t("auth.fullName")}</Label>
        <Input
          id="auth-reg-name"
          autoComplete="name"
          aria-invalid={!!form.formState.errors.name}
          aria-describedby={form.formState.errors.name ? "auth-reg-name-err" : undefined}
          {...form.register("name")}
        />
        {form.formState.errors.name ? (
          <p id="auth-reg-name-err" className="text-sm text-destructive">
            {form.formState.errors.name.message}
          </p>
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="auth-reg-phone">{t("auth.phone")}</Label>
        <Input
          id="auth-reg-phone"
          autoComplete="tel"
          aria-invalid={!!form.formState.errors.phone}
          aria-describedby={form.formState.errors.phone ? "auth-reg-phone-err" : undefined}
          {...form.register("phone")}
        />
        {form.formState.errors.phone ? (
          <p id="auth-reg-phone-err" className="text-sm text-destructive">
            {form.formState.errors.phone.message}
          </p>
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="auth-reg-role">{t("auth.role")}</Label>
        <NativeSelect id="auth-reg-role" {...form.register("role")}>
          <option value="SENDER">{t("auth.roleSender")}</option>
          <option value="DRIVER">{t("auth.roleDriver")}</option>
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="auth-reg-city">{t("auth.cityOptional")}</Label>
        <NativeSelect id="auth-reg-city" {...form.register("cityId")}>
          <option value="">{t("auth.selectCity")}</option>
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}, {c.country}
            </option>
          ))}
        </NativeSelect>
      </div>
      {activeError ? (
        <Alert variant="destructive">
          <AlertDescription>{activeError}</AlertDescription>
        </Alert>
      ) : null}
      <Button className="w-full" type="submit" disabled={isBusy}>
        {isBusy ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t("auth.createAccount")}
      </Button>
    </form>
  );
}

export function LoginPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { auth } = useAuth();

  useEffect(() => {
    if (auth?.accessToken) {
      navigate("/dashboard", { replace: true });
    }
  }, [auth?.accessToken, navigate]);

  const [cities, setCities] = useState<City[]>([]);
  const [tab, setTab] = useState<"login" | "register">("login");

  useEffect(() => {
    void getCities().then(setCities).catch(() => setCities([]));
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-sky-50 via-background to-[hsl(35_38%_92%)]">
      <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-4 py-10">
        <div className="flex justify-end">
          <LanguageSwitcher id="login-lang" showLabel={false} className="w-auto min-w-[10rem]" />
        </div>
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-sm ring-1 ring-border">
            <Package className="h-8 w-8" aria-hidden />
          </div>
          <h1 className="text-balance text-3xl font-bold tracking-tight text-foreground">{t("app.name")}</h1>
          <p className="text-pretty text-sm text-muted-foreground">{t("app.tagline")}</p>
        </div>

        <Card className="border-secondary/60 shadow-md">
          <CardHeader className="space-y-1">
            <CardTitle className="text-xl">{t("auth.welcomeBack")}</CardTitle>
            <CardDescription>{t("auth.cardDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs value={tab} onValueChange={(v) => setTab(v as "login" | "register")} className="w-full">
              <TabsList className="grid w-full grid-cols-2 bg-secondary/70">
                <TabsTrigger value="login">{t("auth.signInTab")}</TabsTrigger>
                <TabsTrigger value="register">{t("auth.registerTab")}</TabsTrigger>
              </TabsList>
              <TabsContent value="login" className="space-y-4 pt-2 outline-none">
                {tab === "login" ? <AuthLoginForm key={i18n.language} /> : null}
              </TabsContent>
              <TabsContent value="register" className="space-y-4 pt-2 outline-none">
                {tab === "register" ? <AuthRegisterForm key={i18n.language} cities={cities} /> : null}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
        <p className="text-center text-sm text-muted-foreground">
          {t("track.receiverPrompt")}{" "}
          <Link to="/track" className="font-semibold text-primary underline-offset-4 hover:underline">
            {t("track.openTracking")}
          </Link>
        </p>
      </div>
    </div>
  );
}
