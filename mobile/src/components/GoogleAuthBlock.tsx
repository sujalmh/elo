import React from 'react';
import {
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import Svg, { Path } from 'react-native-svg';
import { colors, fonts } from '@/theme/tokens';
import { Btn } from '@/components/ui';

/** Inline four-colour Google "G" mark (decorative; the button label carries the meaning). */
export function GoogleGlyph({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  );
}

/**
 * "Continue with Google" + "or use email" divider shared by sign-in and sign-up. Sits above the
 * email/password fields so both auth paths stay available.
 */
export function GoogleAuthBlock({
  testID,
  loading,
  disabled,
  onPress,
}: {
  testID: string;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <View style={styles.wrap}>
      <Btn
        testID={testID}
        label={loading ? 'Opening Google…' : 'Continue with Google'}
        variant="secondary"
        onPress={onPress}
        loading={loading}
        disabled={disabled}
        icon={<GoogleGlyph size={18} />}
      />
      <View style={styles.divider}>
        <View style={styles.line} />
        <Text style={styles.orText}>or use email</Text>
        <View style={styles.line} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 4 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, marginBottom: 6 },
  line: { flex: 1, height: 2, borderRadius: 2, backgroundColor: 'rgba(27,26,47,0.14)' },
  orText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.inkSoft },
});
