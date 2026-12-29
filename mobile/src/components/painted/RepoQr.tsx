import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { colors } from '@/theme/tokens';

/** Version 2 QR (25 x 25 modules, ECC L, 2-module quiet zone) for the public repo. */
const QR_PATH =
  'M2 2h7v1h-7zM10 2h1v1h-1zM13 2h1v1h-1zM15 2h1v1h-1zM18 2h1v1h-1zM20 2h7v1h-7zM2 3h1v1h-1zM8 3h1v1h-1zM11 3h3v1h-3zM18 3h1v1h-1zM20 3h1v1h-1zM26 3h1v1h-1zM2 4h1v1h-1zM4 4h3v1h-3zM8 4h1v1h-1zM10 4h1v1h-1zM14 4h4v1h-4zM20 4h1v1h-1zM22 4h3v1h-3zM26 4h1v1h-1zM2 5h1v1h-1zM4 5h3v1h-3zM8 5h1v1h-1zM10 5h2v1h-2zM13 5h3v1h-3zM20 5h1v1h-1zM22 5h3v1h-3zM26 5h1v1h-1zM2 6h1v1h-1zM4 6h3v1h-3zM8 6h1v1h-1zM10 6h2v1h-2zM14 6h5v1h-5zM20 6h1v1h-1zM22 6h3v1h-3zM26 6h1v1h-1zM2 7h1v1h-1zM8 7h1v1h-1zM11 7h1v1h-1zM14 7h1v1h-1zM16 7h1v1h-1zM20 7h1v1h-1zM26 7h1v1h-1zM2 8h7v1h-7zM10 8h1v1h-1zM12 8h1v1h-1zM14 8h1v1h-1zM16 8h1v1h-1zM18 8h1v1h-1zM20 8h7v1h-7zM11 9h1v1h-1zM13 9h2v1h-2zM17 9h1v1h-1zM2 10h4v1h-4zM8 10h1v1h-1zM10 10h1v1h-1zM16 10h1v1h-1zM18 10h2v1h-2zM22 10h3v1h-3zM26 10h1v1h-1zM4 11h2v1h-2zM9 11h3v1h-3zM13 11h1v1h-1zM16 11h1v1h-1zM18 11h1v1h-1zM21 11h1v1h-1zM25 11h1v1h-1zM3 12h2v1h-2zM6 12h5v1h-5zM13 12h4v1h-4zM19 12h3v1h-3zM5 13h1v1h-1zM10 13h1v1h-1zM13 13h5v1h-5zM19 13h1v1h-1zM23 13h2v1h-2zM2 14h1v1h-1zM7 14h5v1h-5zM13 14h4v1h-4zM19 14h2v1h-2zM22 14h1v1h-1zM24 14h3v1h-3zM7 15h1v1h-1zM10 15h3v1h-3zM17 15h1v1h-1zM20 15h3v1h-3zM26 15h1v1h-1zM3 16h1v1h-1zM5 16h1v1h-1zM7 16h2v1h-2zM15 16h2v1h-2zM18 16h2v1h-2zM22 16h1v1h-1zM24 16h2v1h-2zM2 17h1v1h-1zM5 17h1v1h-1zM9 17h4v1h-4zM14 17h1v1h-1zM16 17h1v1h-1zM20 17h3v1h-3zM26 17h1v1h-1zM6 18h1v1h-1zM8 18h1v1h-1zM10 18h1v1h-1zM15 18h1v1h-1zM18 18h9v1h-9zM10 19h2v1h-2zM13 19h2v1h-2zM18 19h1v1h-1zM22 19h1v1h-1zM24 19h1v1h-1zM26 19h1v1h-1zM2 20h7v1h-7zM12 20h1v1h-1zM15 20h1v1h-1zM18 20h1v1h-1zM20 20h1v1h-1zM22 20h1v1h-1zM24 20h3v1h-3zM2 21h1v1h-1zM8 21h1v1h-1zM11 21h1v1h-1zM13 21h2v1h-2zM16 21h3v1h-3zM22 21h1v1h-1zM25 21h2v1h-2zM2 22h1v1h-1zM4 22h3v1h-3zM8 22h1v1h-1zM11 22h3v1h-3zM16 22h1v1h-1zM18 22h6v1h-6zM25 22h2v1h-2zM2 23h1v1h-1zM4 23h3v1h-3zM8 23h1v1h-1zM10 23h2v1h-2zM13 23h1v1h-1zM19 23h2v1h-2zM22 23h5v1h-5zM2 24h1v1h-1zM4 24h3v1h-3zM8 24h1v1h-1zM10 24h2v1h-2zM13 24h1v1h-1zM16 24h2v1h-2zM19 24h2v1h-2zM22 24h1v1h-1zM24 24h2v1h-2zM2 25h1v1h-1zM8 25h1v1h-1zM10 25h2v1h-2zM14 25h4v1h-4zM20 25h1v1h-1zM22 25h1v1h-1zM24 25h1v1h-1zM2 26h7v1h-7zM10 26h1v1h-1zM13 26h4v1h-4zM20 26h7v1h-7z';

/** Scannable GitHub repo QR that replaces the old decorative barcode on Proof Cards. */
export function RepoQr({ size = 54 }: { size?: number }) {
  return (
    <View
      testID="repo-qr"
      accessibilityLabel="QR code for github.com/sujalmh/elo"
      style={[styles.box, { width: size, height: size }]}
    >
      <Svg width={size} height={size} viewBox="0 0 29 29">
        <Rect x={0} y={0} width={29} height={29} fill="#FFFDF7" />
        <Path d={QR_PATH} fill={colors.ink} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexShrink: 0,
    overflow: 'hidden',
    borderRadius: 4,
    backgroundColor: '#FFFDF7',
    borderWidth: 1,
    borderColor: 'rgba(39,40,56,0.22)',
  },
});
