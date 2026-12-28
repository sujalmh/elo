import React from 'react';
import {
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import { useI18n } from './I18nProvider';

function translateChildren(children: React.ReactNode, t: (text: string) => string): React.ReactNode {
  if (typeof children === 'string') return t(children);
  if (Array.isArray(children)) {
    return children.map((child) => translateChildren(child, t));
  }
  return children;
}

/**
 * Drop-in `react-native` Text replacement that translates string children through the
 * active app-language dictionary. Dynamic/user content (skill names, chat messages, code)
 * passes through untouched unless it exactly matches a UI catalog entry.
 */
export function Text({ children, accessibilityLabel, ...rest }: TextProps) {
  const { t } = useI18n();
  return (
    <RNText
      {...rest}
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel) : undefined}
    >
      {translateChildren(children, t)}
    </RNText>
  );
}

/** Drop-in `react-native` TextInput replacement that translates placeholder + a11y labels. */
export function TextInput({ placeholder, accessibilityLabel, accessibilityHint, ...rest }: TextInputProps) {
  const { t } = useI18n();
  return (
    <RNTextInput
      {...rest}
      placeholder={placeholder ? t(placeholder) : undefined}
      accessibilityLabel={accessibilityLabel ? t(accessibilityLabel) : undefined}
      accessibilityHint={accessibilityHint ? t(accessibilityHint) : undefined}
    />
  );
}
