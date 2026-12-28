import React, { forwardRef } from 'react';
import { StyleSheet, Text as NativeText, TextInput as NativeTextInput, TextInputProps, TextProps } from 'react-native';

// Cores explícitas: o tema escuro do Android não deve tornar texto branco sobre cartões claros.
export function AppText({ style, ...props }: TextProps) {
  return <NativeText {...props} style={[styles.text, style]} />;
}

export const AppTextInput = forwardRef<NativeTextInput, TextInputProps>(function AppTextInput(
  { style, placeholderTextColor = '#64748b', selectionColor = '#2563eb', keyboardAppearance = 'light', ...props }, ref,
) {
  return <NativeTextInput {...props} ref={ref} placeholderTextColor={placeholderTextColor}
    selectionColor={selectionColor} keyboardAppearance={keyboardAppearance} style={[styles.input, style]} />;
});

const styles = StyleSheet.create({
  text: { color: '#111827' },
  input: { color: '#111827', backgroundColor: '#ffffff' },
});
