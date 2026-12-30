import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiClientError, apiFetch } from '../lib/apiClient';
import type { RideShareDto } from '../lib/types';
import { tokens } from '../theme/tokens';
import { BottomSheet, Button, useToast } from './ui';

export interface ShareInviteModalProps {
  visible: boolean;
  rideId: string;
  onClose: () => void;
  onInvited: (share: RideShareDto) => void;
}

export function ShareInviteModal({
  visible,
  rideId,
  onClose,
  onInvited,
}: ShareInviteModalProps) {
  const toast = useToast();
  const [identifier, setIdentifier] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleClose = () => {
    if (!submitting) {
      setErrorMessage(null);
      onClose();
    }
  };

  const handleInvite = async () => {
    if (submitting) return;
    const trimmed = identifier.trim();
    if (!trimmed) {
      setErrorMessage('Enter a registered phone number or email address.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const share = await apiFetch<RideShareDto>(
        `/api/v1/rides/${encodeURIComponent(rideId)}/shares`,
        {
          method: 'POST',
          body: JSON.stringify({
            mode: 'owner_invite',
            invitee_identifier: trimmed,
          }),
        },
      );
      setIdentifier('');
      toast.show(`Invite sent to ${share.other_rider_first_name}.`, 'success');
      onInvited(share);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Could not send share invite.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={handleClose}
      title="Invite a Co-Rider"
      testID="share-invite-modal"
    >
      <View style={styles.content}>
        <Text style={styles.subtitle}>
          Enter the phone number or email of a registered GoGo rider (for example,
          +2348000000002 for Peter Collins).
        </Text>

        <TextInput
          testID="share-invite-input"
          value={identifier}
          onChangeText={(text) => {
            setIdentifier(text);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder="+2348000000002 or email@example.com"
          placeholderTextColor="#A0A0A0"
          autoCapitalize="none"
          editable={!submitting}
          style={styles.input}
        />

        {errorMessage ? (
          <View
            testID="share-invite-error"
            accessibilityRole="alert"
            style={styles.errorBanner}
          >
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <Button
          testID="share-invite-submit"
          title="Send Invite"
          loading={submitting}
          disabled={submitting}
          onPress={() => void handleInvite()}
          style={styles.button}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 16,
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.sm,
  },
  subtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: '#707070',
  },
  input: {
    height: 48,
    borderRadius: 49,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    paddingHorizontal: 20,
    fontFamily: tokens.fonts.regular,
    fontSize: 15,
    color: tokens.colors.black,
  },
  errorBanner: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    color: tokens.colors.error,
  },
  button: {
    width: '100%',
    height: 48,
  },
});
