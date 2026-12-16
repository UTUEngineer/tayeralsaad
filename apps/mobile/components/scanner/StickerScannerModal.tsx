import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import Ionicons from '@expo/vector-icons/Ionicons';

type Props = {
  visible: boolean;
  onClose: () => void;
  onScanned: (code: string) => void;
  title?: string;
};

function extractStickerCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as { labelCode?: string; trackingCode?: string; code?: string };
    const candidate = parsed.labelCode ?? parsed.trackingCode ?? parsed.code;
    if (candidate) return String(candidate).trim().toUpperCase();
  } catch {
    /* plain text or URL */
  }
  const urlMatch = trimmed.match(/\/track\/([A-Za-z0-9-]+)(?:[/?#]|$)/i);
  if (urlMatch?.[1]) return urlMatch[1].toUpperCase();
  return trimmed.toUpperCase();
}

export function StickerScannerModal({
  visible,
  onClose,
  onScanned,
  title = 'مسح الستيكر (QR / Barcode)',
}: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scannedLock, setScannedLock] = useState(false);
  const [manual, setManual] = useState('');

  useEffect(() => {
    if (visible) {
      setScannedLock(false);
      setManual('');
      if (!permission?.granted && permission?.canAskAgain !== false) {
        void requestPermission();
      }
    }
  }, [visible, permission?.granted, permission?.canAskAgain, requestPermission]);

  function handleBarcode(result: BarcodeScanningResult) {
    if (scannedLock) return;
    const code = extractStickerCode(result.data ?? '');
    if (!code) return;
    setScannedLock(true);
    onScanned(code);
    onClose();
  }

  function submitManual() {
    const code = extractStickerCode(manual);
    if (code.length < 4) return;
    onScanned(code);
    onClose();
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={styles.cameraWrap}>
          {permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFillObject}
              facing="back"
              barcodeScannerSettings={{
                barcodeTypes: ['qr', 'code128', 'code39', 'ean13', 'ean8', 'upc_a', 'upc_e'],
              }}
              onBarcodeScanned={scannedLock ? undefined : handleBarcode}
            />
          ) : (
            <View style={styles.permBox}>
              <Ionicons name="camera-outline" size={44} color="#94A3B8" />
              <Text style={styles.permText}>
                يرجى السماح بصلاحية الكاميرا لمسح الستيكر، أو أدخل رقم الستيكر يدوياً أدناه.
              </Text>
              <Pressable accessibilityRole="button" onPress={() => void requestPermission()} style={styles.permBtn}>
                <Text style={styles.permBtnText}>تفعيل الكاميرا</Text>
              </Pressable>
            </View>
          )}
          {permission?.granted ? (
            <View pointerEvents="none" style={styles.frameOverlay}>
              <View style={styles.frameBox} />
              <Text style={styles.frameHint}>وجّه الكاميرا نحو رمز QR أو الباركود على الستيكر</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.manualBox}>
          <Text style={styles.manualLabel}>أو أدخل رقم الستيكر يدوياً:</Text>
          <View style={styles.manualRow}>
            <TextInput
              value={manual}
              onChangeText={(t) => setManual(t.toUpperCase())}
              placeholder="TSL-XXXX"
              placeholderTextColor="#94A3B8"
              autoCapitalize="characters"
              style={styles.manualInput}
              returnKeyType="done"
              onSubmitEditing={submitManual}
            />
            <Pressable
              accessibilityRole="button"
              onPress={submitManual}
              style={[styles.confirmBtn, manual.trim().length < 4 && styles.confirmBtnDisabled]}
            >
              <Text style={styles.confirmBtnText}>تأكيد</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0F172A' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 52,
    paddingBottom: 14,
    paddingHorizontal: 20,
    backgroundColor: '#0F172A',
  },
  title: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  closeBtn: { padding: 6 },
  cameraWrap: { flex: 1, position: 'relative', overflow: 'hidden', backgroundColor: '#020617' },
  frameOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  frameBox: {
    width: 240,
    height: 240,
    borderWidth: 3,
    borderColor: '#38BDF8',
    borderRadius: 20,
    backgroundColor: 'transparent',
  },
  frameHint: {
    color: '#FFFFFF',
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    fontSize: 13,
  },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 },
  permText: { color: '#CBD5E1', textAlign: 'center', fontSize: 14, lineHeight: 22 },
  permBtn: { backgroundColor: '#2563EB', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12 },
  permBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  manualBox: { padding: 18, paddingBottom: 32, backgroundColor: '#1E293B', gap: 10 },
  manualLabel: { color: '#E2E8F0', fontSize: 13, fontWeight: '600', textAlign: 'right' },
  manualRow: { flexDirection: 'row', gap: 10 },
  manualInput: {
    flex: 1,
    backgroundColor: '#0F172A',
    color: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 15,
    fontWeight: '600',
  },
  confirmBtn: {
    backgroundColor: '#22C55E',
    paddingHorizontal: 20,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmBtnDisabled: { opacity: 0.45 },
  confirmBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
});
