declare module 'vue' {
  export interface ShallowRef<T = unknown> {
    value: T;
  }
  export function shallowRef<T>(value: T): ShallowRef<T>;
  export function onMounted(fn: () => void): void;
  export function onActivated(fn: () => void): void;
  export function onDeactivated(fn: () => void): void;
  export function onBeforeUnmount(fn: () => void): void;
}

declare module 'react' {
  export interface MutableRefObject<T> {
    current: T;
  }
  export function useRef<T>(initialValue: T): MutableRefObject<T>;
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
}
