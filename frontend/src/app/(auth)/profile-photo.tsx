import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Button, useToast } from '../../components/ui';
import { ApiClientError, apiFetch, resolveApiBaseUrl } from '../../lib/apiClient';
import {
  buildAvatarFormData,
  decodeBase64ToUint8Array,
} from '../../lib/avatarUpload';
import type { UserDto } from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

function CameraIcon() {
  return (
    <Svg width={30} height={30} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 8.5C4 7.39543 4.89543 6.5 6 6.5H8L9.5 4.5H14.5L16 6.5H18C19.1046 6.5 20 7.39543 20 8.5V17.5C20 18.6046 19.1046 19.5 18 19.5H6C4.89543 19.5 4 18.6046 4 17.5V8.5Z"
        stroke={tokens.colors.black}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={13} r={3.5} stroke={tokens.colors.black} strokeWidth={1.8} />
    </Svg>
  );
}

function GalleryIcon() {
  return (
    <Svg width={30} height={30} viewBox="0 0 24 24" fill="none">
      <Rect
        x={3.5}
        y={4.5}
        width={17}
        height={15}
        rx={3}
        stroke={tokens.colors.black}
        strokeWidth={1.8}
      />
      <Circle cx={9} cy={9.5} r={1.6} stroke={tokens.colors.black} strokeWidth={1.6} />
      <Path
        d="M4 16L8.5 12.2C9.2 11.6 10.2 11.6 10.9 12.2L14 14.8L16.2 13C16.9 12.4 17.9 12.5 18.5 13.1L20.5 15.2"
        stroke={tokens.colors.black}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function resolveAvatarUri(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('file://')) {
    return rawUrl;
  }
  return `${resolveApiBaseUrl()}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
}

export default function ProfilePhotoScreen() {
  const router = useRouter();
  const toast = useToast();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);

  const [localUri, setLocalUri] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const uploadAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    setLocalUri(asset.uri);
    setUploading(true);
    try {
      const bytes = asset.base64
        ? decodeBase64ToUint8Array(asset.base64)
        : new Uint8Array(await (await fetch(asset.uri)).arrayBuffer());

      const formData = buildAvatarFormData({
        bytes,
        mimeType: asset.mimeType,
        fileName: asset.fileName,
      });

      const updated = await apiFetch<UserDto>('/api/v1/me/avatar', {
        method: 'POST',
        body: formData,
      });
      setUser(updated);
      toast.show('Profile picture uploaded.', 'success');
    } catch (err) {
      setLocalUri(null);
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error && err.message
            ? err.message
            : 'Could not upload profile picture.';
      toast.show(msg, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleTakePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast.show('Camera permission is needed to take a photo.', 'info');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadAsset(result.assets[0]);
    }
  };

  const handleChoosePhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      toast.show('Gallery permission is needed to choose a photo.', 'info');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadAsset(result.assets[0]);
    }
  };

  const previewUri = localUri ?? resolveAvatarUri(user?.avatar_url);

  const handleNext = () => {
    router.push('/(auth)/payment-setup');
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View>
          <View style={styles.headerRow}>
            <Text style={styles.title}>{'Add a profile\npicture'}</Text>
            <Pressable
              testID="profile-photo-skip"
              accessibilityRole="button"
              onPress={handleNext}
              hitSlop={10}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <Text style={styles.skipText}>Skip</Text>
            </Pressable>
          </View>
          <Text style={styles.subtitle}>
            The ideal profile picture is clear, well-lit, and recent.
          </Text>

          <View style={styles.avatarContainer}>
            <View style={styles.avatarCircle}>
              {previewUri ? (
                <Image
                  source={{ uri: previewUri }}
                  style={styles.avatarImage}
                />
              ) : null}
              {uploading ? (
                <View style={styles.uploadOverlay}>
                  <ActivityIndicator size="large" color={tokens.colors.white} />
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.actionsList}>
            <Pressable
              testID="take-photo-button"
              accessibilityRole="button"
              disabled={uploading}
              onPress={() => void handleTakePhoto()}
              style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
            >
              <CameraIcon />
              <Text style={styles.actionText}>Take Photo</Text>
            </Pressable>

            <Pressable
              testID="choose-photo-button"
              accessibilityRole="button"
              disabled={uploading}
              onPress={() => void handleChoosePhoto()}
              style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
            >
              <GalleryIcon />
              <Text style={styles.actionText}>Choose Photo</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.bottomSection}>
          <Button
            testID="profile-photo-proceed-button"
            title="Proceed"
            loading={uploading}
            disabled={uploading}
            onPress={handleNext}
            style={styles.proceedButton}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: 48,
    paddingBottom: tokens.spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: 32,
    lineHeight: 36,
    color: tokens.colors.black,
    letterSpacing: -0.5,
  },
  skipText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 16,
    color: tokens.colors.black,
    marginTop: 4,
  },
  subtitle: {
    marginTop: 12,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#707070',
    maxWidth: 260,
  },
  avatarContainer: {
    alignItems: 'center',
    marginTop: 44,
    marginBottom: 44,
  },
  avatarCircle: {
    width: 230,
    height: 230,
    borderRadius: 115,
    backgroundColor: '#D9D9D9',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  uploadOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsList: {
    gap: 28,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  actionText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 28,
    lineHeight: 34,
    color: tokens.colors.black,
    letterSpacing: -0.5,
  },
  pressed: {
    opacity: 0.65,
  },
  bottomSection: {
    paddingTop: tokens.spacing.xl,
  },
  proceedButton: {
    width: '100%',
    height: 48,
  },
});
