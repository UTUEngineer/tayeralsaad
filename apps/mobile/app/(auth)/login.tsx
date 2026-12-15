import { useMemo, useState } from 'react';

import { useTranslation } from 'react-i18next';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { router } from 'expo-router';

import { normalizePhone } from '@tayralsaad/utils';

import { AuthFooterLink, CountryCodeChip } from '@/components/auth/OtpCodeInput';
import { AppText } from '@/components/ui/AppText';
import { ThemeButton } from '@/components/ui/ThemeButton';
import { ThemeInput } from '@/components/ui/ThemeInput';
import { ThemeScreen } from '@/components/ui/ThemeScreen';
import {
  formatLocalPhoneDisplay,
  isValidIraqiLocalPhone,
  localizeDigits,
  stripLocalPhoneDigits,
} from '@/lib/auth/phoneFormat';
import { resolveAuthenticatedRedirect } from '@/lib/resolveDashboard';
import { displayVariantForLocale, useTheme } from '@/lib/theme';
import { useLoginWithPassword } from '@/queries/auth';
import { useAuthStore } from '@/stores/authStore';

export default function LoginScreen() {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const isAr = !i18n.language.startsWith('en');
  const setSession = useAuthStore((s) => s.setSession);

  const [local, setLocal] = useState('');
  const [password, setPassword] = useState('');
  const [errorText, setErrorText] = useState<string>();
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  const loginMutation = useLoginWithPassword({
    onError: (err) => {
      setErrorText(err.message);
      Alert.alert(t('common.errorTitle'), err.message);
    },
    onSuccess: async (data) => {
      const role = String(data.user.role ?? 'sender').toLowerCase();
      const initialShell = role === 'driver' ? 'driver' : role === 'admin' ? 'admin' : 'sender';
      await setSession({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        user: data.user,
        initialShell,
      });
      const target = resolveAuthenticatedRedirect({
        token: data.accessToken,
        user: data.user,
        appHome: initialShell,
      });
      router.replace(target);
    },
  });

  const digits = stripLocalPhoneDigits(local);
  const canSubmit = isValidIraqiLocalPhone(digits) && password.length >= 6;

  const inlineError = useMemo(() => {
    if (errorText) return errorText;
    if (!attemptedSubmit && digits.length === 0) return undefined;
    if (digits.length > 0 && !digits.startsWith('7')) return t('auth.phoneMustStartWith7');
    return undefined;
  }, [attemptedSubmit, digits, errorText, t]);

  const submit = () => {
    setAttemptedSubmit(true);
    if (!isValidIraqiLocalPhone(digits)) {
      setErrorText(digits.startsWith('7') ? t('errors.VALIDATION_FAILED') : t('auth.phoneMustStartWith7'));
      return;
    }
    if (password.length < 6) {
      setErrorText(isAr ? 'يرجى إدخال كلمة المرور (6 أحرف على الأقل)' : 'Please enter your password (min 6 chars).');
      return;
    }

    try {
      const phone = normalizePhone(`0${digits}`);
      setErrorText(undefined);
      loginMutation.mutate({ phone, password });
    } catch {
      setErrorText(t('errors.VALIDATION_FAILED'));
    }
  };

  const placeholder = localizeDigits('7XX XXX XXXX', i18n.language);

  return (
    <ThemeScreen>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            paddingHorizontal: theme.spacing.xl,
            paddingVertical: theme.spacing.xxl,
            gap: theme.spacing.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: theme.spacing.sm }}>
            <AppText variant={displayVariantForLocale(i18n.language)} align="center">
              {t('auth.phoneScreenTitle')}
            </AppText>
            <AppText variant="body" color="inkMuted" align="center">
              {isAr ? 'أدخل رقم هاتفك وكلمة المرور لتسجيل الدخول' : 'Sign in with your phone number and password'}
            </AppText>
          </View>

          <View style={{ gap: theme.spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm }}>
              <CountryCodeChip />
              <View style={{ flex: 1 }}>
                <ThemeInput
                  keyboardType="phone-pad"
                  accessibilityLabel={t('auth.phoneTitle')}
                  value={local}
                  onChangeText={(text) => {
                    setLocal(formatLocalPhoneDisplay(text, i18n.language));
                    setErrorText(undefined);
                  }}
                  maxLength={14}
                  error={inlineError}
                  placeholder={placeholder}
                />
              </View>
            </View>

            <ThemeInput
              label={isAr ? 'كلمة المرور' : 'Password'}
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                setErrorText(undefined);
              }}
              secureTextEntry
              autoCapitalize="none"
              placeholder={isAr ? '••••••••' : 'Enter password'}
            />
          </View>

          <ThemeButton loading={loginMutation.isPending} disabled={!canSubmit} onPress={submit}>
            {isAr ? 'تسجيل الدخول' : 'Sign in'}
          </ThemeButton>

          <AuthFooterLink
            label={`${t('auth.noAccount')} ${t('auth.createAccountLink')}`}
            onPress={() => router.push('/(auth)/register')}
          />

          <AuthFooterLink
            label={t('track.receiverForSomeoneElse')}
            onPress={() => router.push('/(auth)/receiver-track')}
          />

          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/language')}
            style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
          >
            <AppText variant="body" color="primary" align="center">
              {t('language.title')}
            </AppText>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemeScreen>
  );
}
