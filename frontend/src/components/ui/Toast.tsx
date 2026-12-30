import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens } from '../../theme/tokens';

export type ToastTone = 'success' | 'error' | 'info';

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  show: (message: string, tone?: ToastTone, durationMs?: number) => void;
  hide: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_STYLES: Record<ToastTone, { bg: string; text: string; border: string }> = {
  success: {
    bg: tokens.colors.black,
    text: tokens.colors.white,
    border: tokens.colors.black,
  },
  error: {
    bg: tokens.colors.error,
    text: tokens.colors.white,
    border: tokens.colors.error,
  },
  info: {
    bg: tokens.colors.textPrimary,
    text: tokens.colors.white,
    border: tokens.colors.textPrimary,
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idRef = useRef(0);

  const hide = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const show = useCallback(
    (message: string, tone: ToastTone = 'info', durationMs = 3200) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      const nextId = ++idRef.current;
      setToast({ id: nextId, message, tone });
      timerRef.current = setTimeout(() => {
        setToast((current) => (current?.id === nextId ? null : current));
        timerRef.current = null;
      }, durationMs);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const toneStyle = toast ? TONE_STYLES[toast.tone] : null;

  return (
    <ToastContext.Provider value={{ show, hide }}>
      <View style={styles.root}>
        {children}
        {toast && toneStyle ? (
          <View
            pointerEvents="box-none"
            style={[styles.overlay, { top: Math.max(insets.top + 8, 20) }]}
          >
            <Pressable
              testID="toast-banner"
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              onPress={hide}
              style={[
                styles.banner,
                {
                  backgroundColor: toneStyle.bg,
                  borderColor: toneStyle.border,
                },
              ]}
            >
              <Text style={[styles.text, { color: toneStyle.text }]}>{toast.message}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlay: {
    position: 'absolute',
    left: tokens.spacing.lg,
    right: tokens.spacing.lg,
    zIndex: 1000,
    alignItems: 'center',
  },
  banner: {
    width: '100%',
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    paddingHorizontal: tokens.spacing.lg,
    paddingVertical: tokens.spacing.md,
    shadowColor: tokens.colors.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
  },
  text: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    textAlign: 'center',
  },
});
