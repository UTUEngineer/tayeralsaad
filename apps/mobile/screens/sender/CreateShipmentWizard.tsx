import { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import Ionicons from '@expo/vector-icons/Ionicons';
import { formatIQD } from '@tayralsaad/utils';
import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';

import { StickerScannerModal } from '@/components/scanner/StickerScannerModal';
import { AppText } from '@/components/ui/AppText';
import { Card } from '@/components/ui/Card';
import { ThemeButton } from '@/components/ui/ThemeButton';
import { ThemeInput } from '@/components/ui/ThemeInput';
import { ThemeScreen } from '@/components/ui/ThemeScreen';
import { api, HttpApiError, unwrapResponse } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { mongoId, useCreateShipmentMutation } from '@/queries/shipments';

type AvailableDriverItem = {
  id: string;
  name: string;
  phone: string;
  isOnline: boolean;
};

const IRAQ_CITIES = [
  { key: 'baghdad', ar: 'بغداد', en: 'Baghdad', lat: 33.3152, lng: 44.3661 },
  { key: 'basra', ar: 'البصرة', en: 'Basra', lat: 30.5085, lng: 47.7804 },
  { key: 'erbil', ar: 'أربيل', en: 'Erbil', lat: 36.1911, lng: 44.0092 },
  { key: 'mosul', ar: 'الموصل', en: 'Mosul', lat: 36.3489, lng: 43.1577 },
  { key: 'najaf', ar: 'النجف', en: 'Najaf', lat: 32.0259, lng: 44.3462 },
  { key: 'karbala', ar: 'كربلاء', en: 'Karbala', lat: 32.616, lng: 44.0249 },
  { key: 'sulaymaniyah', ar: 'السليمانية', en: 'Sulaymaniyah', lat: 35.5558, lng: 45.4351 },
  { key: 'kirkuk', ar: 'كركوك', en: 'Kirkuk', lat: 35.4681, lng: 44.3922 },
] as const;

export function CreateShipmentWizard() {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const isAr = !i18n.language.startsWith('en');
  const locale = isAr ? 'ar' : 'en';
  const params = useLocalSearchParams<{ label?: string }>();
  const create = useCreateShipmentMutation();

  // 1. Pre-printed sticker (Scan-to-Bind)
  const [labelCode, setLabelCode] = useState(() => String(params.label ?? '').trim().toUpperCase());
  const [scannerOpen, setScannerOpen] = useState(false);

  // 2. Receiver phone & optional name
  const [receiverPhone, setReceiverPhone] = useState('');
  const [receiverName, setReceiverName] = useState('');

  // 3. Province / Area
  const [city, setCity] = useState<string>('baghdad');
  const [area, setArea] = useState('');

  // 4. Total price with delivery (IQD)
  const [totalPrice, setTotalPrice] = useState('');

  // 5. Driver selection (specific or open)
  const [driverId, setDriverId] = useState<string | null>(null);
  const [drivers, setDrivers] = useState<AvailableDriverItem[]>([]);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    let active = true;
    void api
      .get('/drivers/available', { params: { city } })
      .then((res) => {
        if (!active) return;
        const data = unwrapResponse<{ items?: AvailableDriverItem[] }>(res.data);
        setDrivers(data.items ?? []);
      })
      .catch(() => {
        if (active) setDrivers([]);
      });
    return () => {
      active = false;
    };
  }, [city]);

  const parsedPrice =
    totalPrice.trim() !== '' && Number.isFinite(Number(totalPrice)) && Number(totalPrice) >= 0
      ? Math.round(Number(totalPrice))
      : null;

  const canSubmit =
    receiverPhone.trim().length >= 5 &&
    area.trim().length >= 2 &&
    parsedPrice !== null &&
    !create.isPending;

  async function submit() {
    if (!canSubmit || parsedPrice === null) {
      Alert.alert(
        t('common.errorTitle'),
        isAr
          ? 'يرجى إدخال رقم المستلم، المنطقة، والمبلغ الكلي مع التوصيل.'
          : 'Please enter receiver phone, area, and total price.',
      );
      return;
    }

    const cleanCode = labelCode.trim().toUpperCase();
    if (cleanCode && !/^[A-Z0-9-]{4,40}$/.test(cleanCode)) {
      Alert.alert(t('common.errorTitle'), isAr ? 'رقم الستيكر غير صالح' : 'Invalid sticker code.');
      return;
    }

    const selectedCity = IRAQ_CITIES.find((c) => c.key === city) ?? IRAQ_CITIES[0];
    const loc = { lat: selectedCity.lat, lng: selectedCity.lng };

    const body: Record<string, unknown> = {
      pickup: {
        city: selectedCity.key,
        area: isAr ? 'عنوان التاجر' : 'Merchant Pickup',
        location: loc,
      },
      dropoff: {
        city: selectedCity.key,
        area: area.trim(),
        location: loc,
      },
      receiver: {
        name: receiverName.trim() || receiverPhone.trim(),
        phone: receiverPhone.trim(),
      },
      package: {
        type: 'small',
        weightTier: 'medium',
        ...(notes.trim() ? { description: notes.trim() } : {}),
        declaredValue: parsedPrice,
      },
      service: 'standard',
      customPrice: parsedPrice,
      paymentMethod: 'cash_on_delivery',
      ...(driverId ? { driverId } : {}),
      ...(cleanCode ? { labelCode: cleanCode } : {}),
    };

    try {
      const created = await create.mutateAsync(body);
      router.replace({
        pathname: '/(sender)/new/success',
        params: { id: mongoId(created), tracking: created.trackingCode },
      });
    } catch (e: unknown) {
      let msg = t('errors.UNKNOWN');
      if (e instanceof HttpApiError) {
        msg = (locale === 'en' ? e.messageEn : e.message) ?? e.messageEn;
      }
      Alert.alert(t('common.errorTitle'), msg);
    }
  }

  return (
    <ThemeScreen edges={['top', 'bottom']}>
      {/* Compact Header */}
      <View style={[styles.header, { borderBottomColor: theme.colors.line }]}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="close" size={24} color={theme.colors.ink} />
        </Pressable>
        <AppText variant="bodyBold" align="center" style={styles.flex}>
          {isAr ? 'إنشاء شحنة سريعة' : 'Quick Create Shipment'}
        </AppText>
        <View style={styles.backBtn} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            padding: theme.spacing.lg,
            gap: theme.spacing.md,
            paddingBottom: 60,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* 1. Scan-to-Bind Pre-Printed Sticker */}
          <Card style={{ gap: theme.spacing.sm, borderWidth: 1.5, borderColor: theme.colors.primary }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <AppText variant="bodyBold" color="primary">
                {isAr ? '1. مسح الستيكر الجاهز' : '1. Scan Pre-Printed Sticker'}
              </AppText>
              <Pressable
                accessibilityRole="button"
                onPress={() => setScannerOpen(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  backgroundColor: theme.colors.primary,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: theme.radius.button,
                }}
              >
                <Ionicons name="qr-code-outline" size={16} color="#FFFFFF" />
                <AppText variant="caption" color="white">
                  {isAr ? 'مسح بالكاميرا' : 'Scan'}
                </AppText>
              </Pressable>
            </View>
            <ThemeInput
              value={labelCode}
              onChangeText={(val) => setLabelCode(val.toUpperCase())}
              autoCapitalize="characters"
              placeholder={isAr ? 'TSL-XXXX (امسح أو اكتب الرقم يدوياً)' : 'TSL-XXXX (scan or type manually)'}
            />
          </Card>

          {/* 2. Receiver Phone & Name */}
          <Card style={{ gap: theme.spacing.sm }}>
            <AppText variant="bodyBold">
              {isAr ? '2. بيانات المستلم' : '2. Receiver'}
            </AppText>
            <ThemeInput
              label={isAr ? 'رقم هاتف المستلم *' : 'Receiver Phone *'}
              keyboardType="phone-pad"
              placeholder="077XXXXXXXX"
              value={receiverPhone}
              onChangeText={setReceiverPhone}
            />
            <ThemeInput
              label={isAr ? 'اسم المستلم (اختياري)' : 'Receiver Name (optional)'}
              placeholder={isAr ? 'مثال: علي حسن' : 'e.g. Ali Hassan'}
              value={receiverName}
              onChangeText={setReceiverName}
            />
          </Card>

          {/* 3. City & Area */}
          <Card style={{ gap: theme.spacing.sm }}>
            <AppText variant="bodyBold">
              {isAr ? '3. المحافظة والعنوان' : '3. City & Address'}
            </AppText>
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
                      paddingVertical: 8,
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
              placeholder={isAr ? 'مثال: المنصور - قرب المول' : 'e.g. Mansour'}
              value={area}
              onChangeText={setArea}
            />
          </Card>

          {/* 4. Total Price with Delivery */}
          <Card style={{ gap: theme.spacing.sm }}>
            <AppText variant="bodyBold">
              {isAr ? '4. المبلغ الكلي مع التوصيل (د.ع) *' : '4. Total Price with Delivery (IQD) *'}
            </AppText>
            <ThemeInput
              keyboardType="numeric"
              placeholder={isAr ? 'مثال: 25000' : 'e.g. 25000'}
              value={totalPrice}
              onChangeText={(val) => setTotalPrice(val.replace(/[^0-9]/g, ''))}
            />
            {parsedPrice !== null ? (
              <AppText variant="title" color="primary" align="center">
                {formatIQD(parsedPrice, locale)}
              </AppText>
            ) : null}
          </Card>

          {/* 5. Driver Selection */}
          <Card style={{ gap: theme.spacing.sm }}>
            <AppText variant="bodyBold">
              {isAr ? '5. اختيار السائق (أو تركه عاماً)' : '5. Select Driver (or leave open)'}
            </AppText>
            <Pressable accessibilityRole="button" onPress={() => setDriverId(null)}>
              <View
                style={{
                  borderWidth: 1.5,
                  borderColor: driverId === null ? theme.colors.primary : theme.colors.line,
                  borderRadius: theme.radius.button,
                  padding: 12,
                }}
              >
                <AppText variant="bodyBold" color={driverId === null ? 'primary' : 'ink'}>
                  {isAr ? 'عام — متاح لأقرب سائق' : 'Open — nearest available driver'}
                </AppText>
              </View>
            </Pressable>
            {drivers.map((d) => {
              const selected = driverId === d.id;
              return (
                <Pressable key={d.id} accessibilityRole="button" onPress={() => setDriverId(d.id)}>
                  <View
                    style={{
                      borderWidth: 1.5,
                      borderColor: selected ? theme.colors.primary : theme.colors.line,
                      borderRadius: theme.radius.button,
                      padding: 12,
                    }}
                  >
                    <AppText variant="bodyBold" color={selected ? 'primary' : 'ink'}>
                      {d.name} {d.isOnline ? (isAr ? '• متصل' : '• Online') : ''}
                    </AppText>
                  </View>
                </Pressable>
              );
            })}
            <ThemeInput
              label={isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
              placeholder={isAr ? 'محتوى الطرد أو ملاحظة للسائق' : 'Parcel notes'}
              value={notes}
              onChangeText={setNotes}
            />
          </Card>

          <ThemeButton loading={create.isPending} disabled={!canSubmit} onPress={() => void submit()}>
            {isAr ? 'حفظ وإنشاء الشحنة' : 'Create Shipment'}
          </ThemeButton>
        </ScrollView>
      </KeyboardAvoidingView>

      <StickerScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={(code) => setLabelCode(code)}
        title={isAr ? 'مسح الستيكر الجاهز' : 'Scan Pre-Printed Sticker'}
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
