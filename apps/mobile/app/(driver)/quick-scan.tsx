import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { StickerScannerModal } from '@/components/scanner/StickerScannerModal';
import { AppText } from '@/components/ui/AppText';
import { Card } from '@/components/ui/Card';
import { ThemeButton } from '@/components/ui/ThemeButton';
import { ThemeInput } from '@/components/ui/ThemeInput';
import { ThemeScreen } from '@/components/ui/ThemeScreen';
import { api, HttpApiError, unwrapResponse } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { driverKeys } from '@/queries/driver';

const IRAQ_CITIES = [
  { key: 'baghdad', ar: 'بغداد', en: 'Baghdad' },
  { key: 'basra', ar: 'البصرة', en: 'Basra' },
  { key: 'erbil', ar: 'أربيل', en: 'Erbil' },
  { key: 'mosul', ar: 'الموصل', en: 'Mosul' },
  { key: 'najaf', ar: 'النجف', en: 'Najaf' },
  { key: 'karbala', ar: 'كربلاء', en: 'Karbala' },
  { key: 'sulaymaniyah', ar: 'السليمانية', en: 'Sulaymaniyah' },
  { key: 'kirkuk', ar: 'كركوك', en: 'Kirkuk' },
] as const;

type ScanPickupResponse =
  | { mode: 'picked_up' | 'already_picked_up'; shipment: { trackingCode?: string } }
  | { mode: 'unlinked'; labelCode: string };

export default function DriverQuickScanScreen() {
  const theme = useTheme();
  const { i18n } = useTranslation();
  const isAr = !i18n.language.startsWith('en');
  const qc = useQueryClient();

  const [step, setStep] = useState<'scan' | 'quick_create'>('scan');
  const [scannerOpen, setScannerOpen] = useState(true);
  const [labelCode, setLabelCode] = useState('');
  const [busy, setBusy] = useState(false);

  // Quick create form for unlinked stickers
  const [merchantName, setMerchantName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [city, setCity] = useState<string>('baghdad');
  const [area, setArea] = useState('');
  const [totalPrice, setTotalPrice] = useState('');
  const [notes, setNotes] = useState('');

  async function invalidateDriver() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: driverKeys.activeShipment() }),
      qc.invalidateQueries({ queryKey: ['shipments', 'feed'] }),
      qc.invalidateQueries({ queryKey: driverKeys.earnings() }),
    ]);
  }

  async function processScannedCode(raw: string) {
    const clean = raw.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,40}$/.test(clean)) {
      Alert.alert(isAr ? 'تنبيه' : 'Notice', isAr ? 'رقم الستيكر غير صالح' : 'Invalid sticker code.');
      return;
    }
    setLabelCode(clean);
    setBusy(true);
    try {
      const res = await api.post('/shipments/driver/scan-pickup', { labelCode: clean });
      const data = unwrapResponse<ScanPickupResponse>(res.data);

      if (data.mode === 'unlinked') {
        setStep('quick_create');
        return;
      }

      await invalidateDriver();
      Alert.alert(
        isAr ? 'تم الاستلام بنجاح' : 'Picked Up',
        isAr
          ? `تم استلام الشحنة ${data.shipment?.trackingCode ?? clean} وإضافتها لعهدتك.`
          : `Shipment ${data.shipment?.trackingCode ?? clean} is now in your custody.`,
        [{ text: isAr ? 'حسناً' : 'OK', onPress: () => router.replace('/(driver)/(tabs)/active') }],
      );
    } catch (e: unknown) {
      const msg =
        e instanceof HttpApiError
          ? (isAr ? e.message : e.messageEn) ?? e.messageEn
          : isAr
            ? 'تعذر فحص الستيكر'
            : 'Scan failed';
      Alert.alert(isAr ? 'خطأ' : 'Error', msg);
    } finally {
      setBusy(false);
    }
  }

  async function submitQuickCreate() {
    const price = Number(totalPrice);
    if (!merchantName.trim() || receiverPhone.trim().length < 5 || !area.trim() || !Number.isFinite(price) || price < 0) {
      Alert.alert(
        isAr ? 'بيانات ناقصة' : 'Missing Fields',
        isAr ? 'أدخل اسم التاجر، رقم المستلم، المنطقة، والمبلغ الكلي.' : 'Fill merchant, receiver phone, area, and total price.',
      );
      return;
    }

    setBusy(true);
    try {
      const res = await api.post('/shipments/driver/quick-create', {
        ...(labelCode.trim() ? { labelCode: labelCode.trim().toUpperCase() } : {}),
        merchantName: merchantName.trim(),
        receiverPhone: receiverPhone.trim(),
        city,
        area: area.trim(),
        totalPrice: Math.round(price),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      const data = unwrapResponse<{ shipment?: { trackingCode?: string } }>(res.data);
      await invalidateDriver();
      Alert.alert(
        isAr ? 'تم إنشاء واستلام الشحنة' : 'Created & Picked Up',
        isAr
          ? `الشحنة ${data.shipment?.trackingCode ?? ''} أصبحت بعهدتك الآن.`
          : `Shipment ${data.shipment?.trackingCode ?? ''} added to your custody.`,
        [{ text: isAr ? 'حسناً' : 'OK', onPress: () => router.replace('/(driver)/(tabs)/active') }],
      );
    } catch (e: unknown) {
      const msg =
        e instanceof HttpApiError
          ? (isAr ? e.message : e.messageEn) ?? e.messageEn
          : isAr
            ? 'تعذر إنشاء الشحنة'
            : 'Could not create shipment';
      Alert.alert(isAr ? 'خطأ' : 'Error', msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ThemeScreen edges={['top', 'bottom']}>
      <View style={[styles.header, { borderBottomColor: theme.colors.line }]}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="close" size={24} color={theme.colors.ink} />
        </Pressable>
        <AppText variant="bodyBold" align="center" style={styles.flex}>
          {step === 'scan'
            ? isAr
              ? 'استلام شحنة جديدة (مسح ستيكر)'
              : 'Quick Scan & Pickup'
            : isAr
              ? 'تسجيل واستلام شحنة سريعة'
              : 'Quick Create & Pickup'}
        </AppText>
        <View style={styles.backBtn} />
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          {step === 'scan' ? (
            <Card style={{ gap: theme.spacing.md }}>
              <AppText variant="body" color="inkMuted">
                {isAr
                  ? 'امسح الستيكر الجاهز الملزوق على الطرد: إذا كان مربوطاً بطلب يُستلم فوراً، وإذا كان فارغاً يفتح نموذج التسجيل السريع.'
                  : 'Scan the sticker on the parcel to pick up linked orders immediately or quick-create blank stickers.'}
              </AppText>
              <ThemeButton onPress={() => setScannerOpen(true)}>
                {isAr ? 'فتح الكاميرا لمسح الستيكر' : 'Open Camera Scanner'}
              </ThemeButton>
              <ThemeInput
                label={isAr ? 'أو أدخل رقم الستيكر يدوياً' : 'Or enter sticker code manually'}
                value={labelCode}
                onChangeText={(t) => setLabelCode(t.toUpperCase())}
                autoCapitalize="characters"
                placeholder="TSL-XXXX"
              />
              <ThemeButton loading={busy} disabled={labelCode.trim().length < 4} onPress={() => void processScannedCode(labelCode)}>
                {isAr ? 'فحص واستلام الستيكر' : 'Check & Pick Up'}
              </ThemeButton>
              <Pressable accessibilityRole="button" onPress={() => setStep('quick_create')} style={{ paddingVertical: 8, alignItems: 'center' }}>
                <AppText variant="caption" color="primary">
                  {isAr ? 'إدخال شحنة سريعة بدون ستيكر' : 'Quick create without sticker'}
                </AppText>
              </Pressable>
            </Card>
          ) : (
            <Card style={{ gap: theme.spacing.sm }}>
              {labelCode ? (
                <AppText variant="bodyBold" color="primary">
                  {isAr ? `الستيكر الممسوح: ${labelCode}` : `Scanned Sticker: ${labelCode}`}
                </AppText>
              ) : null}
              <ThemeInput
                label={isAr ? 'اسم التاجر / المرسل *' : 'Merchant / Sender Name *'}
                placeholder={isAr ? 'مثال: متجر سارة' : 'e.g. Sara Store'}
                value={merchantName}
                onChangeText={setMerchantName}
              />
              <ThemeInput
                label={isAr ? 'رقم هاتف المستلم *' : 'Receiver Phone *'}
                keyboardType="phone-pad"
                placeholder="077XXXXXXXX"
                value={receiverPhone}
                onChangeText={setReceiverPhone}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {IRAQ_CITIES.map((c) => {
                  const selected = city === c.key;
                  return (
                    <Pressable
                      key={c.key}
                      accessibilityRole="button"
                      onPress={() => setCity(c.key)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 7,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: selected ? theme.colors.primary : theme.colors.line,
                        backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
                      }}
                    >
                      <AppText variant="caption" color={selected ? 'white' : 'ink'}>
                        {isAr ? c.ar : c.en}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
              <ThemeInput
                label={isAr ? 'المنطقة / العنوان *' : 'Area / Address *'}
                placeholder={isAr ? 'مثال: المنصور' : 'e.g. Mansour'}
                value={area}
                onChangeText={setArea}
              />
              <ThemeInput
                label={isAr ? 'المبلغ الكلي مع التوصيل (د.ع) *' : 'Total Price (IQD) *'}
                keyboardType="numeric"
                placeholder="25000"
                value={totalPrice}
                onChangeText={(t) => setTotalPrice(t.replace(/[^0-9]/g, ''))}
              />
              <ThemeInput
                label={isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
                value={notes}
                onChangeText={setNotes}
              />
              <ThemeButton loading={busy} onPress={() => void submitQuickCreate()}>
                {isAr ? 'استلام وإضافة لعهدتي' : 'Pick Up & Add to Custody'}
              </ThemeButton>
              <Pressable accessibilityRole="button" onPress={() => setStep('scan')} style={{ paddingVertical: 8, alignItems: 'center' }}>
                <AppText variant="caption" color="inkMuted">
                  {isAr ? 'رجوع للمسح' : 'Back to Scanner'}
                </AppText>
              </Pressable>
            </Card>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <StickerScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={(code) => void processScannedCode(code)}
        title={isAr ? 'مسح ستيكر الشحنة' : 'Scan Parcel Sticker'}
      />
    </ThemeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
