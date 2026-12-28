import { Easing } from 'react-native';

/**
 * Motion tokens (emilkowalski/skills): ease-out for entering/exiting and press feedback,
 * ease-in-out for on-screen movement/morphs, never ease-in on UI.
 */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);
export const DUR = { press: 120, state: 180, enter: 260, exit: 180, sheetExit: 180 } as const;
