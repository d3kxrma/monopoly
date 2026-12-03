import { useSyncExternalStore } from 'react';
import {
  defaultPack,
  toLoadedPack,
  type LoadedPack,
  type PackData,
} from '@monopoly/shared';

let activePack: LoadedPack = defaultPack;
const listeners = new Set<() => void>();

export const getActivePack = (): LoadedPack => activePack;

export const setActivePack = (pack: PackData): void => {
  activePack = toLoadedPack(pack);
  listeners.forEach((listener) => listener());
};

export const subscribeActivePack = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useActivePack = (): LoadedPack => (
  useSyncExternalStore(subscribeActivePack, getActivePack)
);
