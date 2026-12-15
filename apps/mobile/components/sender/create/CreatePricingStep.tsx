import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, View } from 'react-native';

import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import type { ServiceTier } from '@tayralsaad/types';
import { formatIQD } from '@tayralsaad/utils';
import i18next from 'i18next';
import { useTranslation } from 'react-i18next';

import { AppText } from '@/components/ui/AppText';
import { Card } from '@/components/ui/Card';
import { ThemeInput } from '@/components/ui/ThemeInput';
import { api, unwrapResponse } from '@/lib/api';
import { useTheme } from '@/lib/theme';
import { useDraftShipmentStore } from '@/stores/draftShipmentStore';

const TIERS: ServiceTier[] = ['standard', 'express', 'scheduled'];

type AvailableDriverItem = {
  id: string;
  name: string;
  phone: string;
  isOnline: boolean;
  vehicle?: { type?: string; plate?: string; model?: string };
};

function iqLocale(): 'ar' | 'en' {
  return i18next.language.startsWith('en') ? 'en' : 'ar';
}

export function CreatePricingStep() {
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = iqLocale();
  const isAr = locale === 'ar';

  const service = useDraftShipmentStore((s) => s.service);
  const scheduledIso = useDraftShipmentStore((s) => s.scheduledForIso);
  const setService = useDraftShipmentStore((s) => s.setService);
  const customPrice = useDraftShipmentStore((s) => s.customPrice);
  const setCustomPrice = useDraftShipmentStore((s) => s.setCustomPrice);
  const driverId = useDraftShipmentStore((s) => s.driverId);
  const setDriverId = useDraftShipmentStore((s) => s.setDriverId);
  const pickupCity = useDraftShipmentStore((s) => s.pickup.city);

  const [drivers, setDrivers] = useState<AvailableDriverItem[]>([]);

  useEffect(() => {
    let active = true;
    void api
      .get('/drivers/available', { params: pickupCity ? { city: pickupCity } : undefined })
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
  }, [pickupCity]);

  const scheduledDate = useMemo(
    () => (scheduledIso ? new Date(scheduledIso) : new Date(Date.now() + 45 * 60_000)),
    [scheduledIso],
  );
  const [scheduledLocal, setScheduledLocal] = useState(scheduledDate);
  const [pickerShown, setPickerShown] = useState(Platform.OS === 'ios');

  const tierLabels: Record<ServiceTier, string> = {
    standard: t('shipment.tierStandard'),
    express: t('shipment.tierExpress'),
    scheduled: t('shipment.tierScheduled'),
  };

  function selectTier(next: ServiceTier) {
    if (next !== 'scheduled') {
      setService(next, null);
      return;
    }
    setService(next, scheduledLocal.toISOString());
    if (Platform.OS === 'android') setPickerShown(true);
  }

  const parsedPrice = customPrice.trim() !== '' && Number.isFinite(Number(customPrice)) ? Math.max(0, Number(customPrice)) : null;

  return (
    <ScrollView contentContainerStyle={{ padding: theme.spacing.xl, gap: theme.spacing.lg, paddingBottom: 120 }}>
      {/* Manual Order / Goods Price */}
      <Card style={{ gap: theme.spacing.md }}>
        <AppText variant="bodyBold">
          {isAr ? 'السعر المحدد للطلب / السلع (د.ع)' : 'Specified Order / Goods Price (IQD)'}
        </AppText>
        <ThemeInput
          keyboardType="numeric"
          placeholder={isAr ? 'أدخل السعر بالدينار العراقي (مثال: 25000)' : 'Enter price in IQD (e.g. 25000)'}
          value={customPrice}
          onChangeText={(val) => setCustomPrice(val.replace(/[^0-9.]/g, ''))}
        />
        {parsedPrice !== null ? (
          <AppText variant="title" color="primary" align="center">
            {formatIQD(parsedPrice, locale)}
          </AppText>
        ) : (
          <AppText variant="caption" color="inkMuted">
            {isAr ? 'يُعتمد السعر الذي تحدده يدوياً بدون تسعير تلقائي حسب المسافة.' : 'Your exact specified price is used with no distance calculation.'}
          </AppText>
        )}
      </Card>

      {/* Optional Driver Selection */}
      <Card style={{ gap: theme.spacing.sm }}>
        <AppText variant="bodyBold">
          {isAr ? 'اختيار السائق (اختياري)' : 'Select Driver (Optional)'}
        </AppText>
        <Pressable accessibilityRole="button" onPress={() => setDriverId(null)}>
          <View
            style={{
              borderWidth: 1.5,
              borderColor: driverId === null ? theme.colors.primary : theme.colors.line,
              borderRadius: theme.radius.button,
              padding: theme.spacing.md,
            }}
          >
            <AppText variant="bodyBold" color={driverId === null ? 'primary' : 'ink'}>
              {isAr ? 'أي سائق متاح (تلقائي لأقرب سائق)' : 'Any available driver (auto-open)'}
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
                  padding: theme.spacing.md,
                  gap: 2,
                }}
              >
                <AppText variant="bodyBold" color={selected ? 'primary' : 'ink'}>
                  {d.name} {d.isOnline ? (isAr ? '• متصل' : '• Online') : ''}
                </AppText>
                {d.phone ? (
                  <AppText variant="caption" color="inkMuted">
                    {d.phone}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </Card>

      {/* Service Tier */}
      <View style={{ gap: theme.spacing.sm }}>
        {TIERS.map((tier) => {
          const selected = service === tier;
          return (
            <Pressable key={tier} accessibilityRole="button" onPress={() => selectTier(tier)}>
              <Card
                style={{
                  borderWidth: 1.5,
                  borderColor: selected ? theme.colors.primary : theme.colors.line,
                }}
              >
                <AppText variant="bodyBold" color={selected ? 'primary' : 'ink'}>
                  {tierLabels[tier]}
                </AppText>
              </Card>
            </Pressable>
          );
        })}
      </View>

      {service === 'scheduled' ? (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="bodyBold">{t('shipmentNew.scheduledFor')}</AppText>
          {Platform.OS === 'android' && !pickerShown ? (
            <Pressable accessibilityRole="button" onPress={() => setPickerShown(true)}>
              <AppText variant="body" color="primary">
                {t('shipmentNew.scheduledFor')}
              </AppText>
            </Pressable>
          ) : null}
          {(Platform.OS === 'android' ? pickerShown : true) ? (
            <DateTimePicker
              value={scheduledLocal}
              mode="datetime"
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={(event: DateTimePickerEvent, picked?: Date) => {
                if (Platform.OS === 'android') setPickerShown(false);
                if (event.type === 'dismissed' || !picked) return;
                setScheduledLocal(picked);
                setService('scheduled', picked.toISOString());
              }}
            />
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}
