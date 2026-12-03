import { onActivated, onBeforeUnmount, onDeactivated, onMounted, shallowRef } from 'vue';
import { createPet } from './create-pet';
import type { PetController, PetOptions } from './types';

export type PetOptionsInput = PetOptions | (() => PetOptions);

/** Vue 响应式句柄（运行时为 `shallowRef<PetController | null>`，卸载或失活时自动置空） */
export interface VuePetRef {
  readonly value: PetController | null;
}

/**
 * Vue 3 组合式函数：自动随组件挂载、`<keep-alive>` 激活/失活与卸载创建和销毁宠物。
 *
 * - 支持传入静态配置对象，或传入工厂函数 `() => ({ container: pageRef.value })`（在挂载时延迟读取 DOM ref）。
 * - 切出 `<keep-alive>` 页面时自动收起销毁，切回时自动重新挂载，组件卸载时自动清理。
 */
export function usePet(options?: PetOptionsInput): VuePetRef {
  const petRef = shallowRef<PetController | null>(null);

  const mount = (): void => {
    if (petRef.value) return;
    const resolved = typeof options === 'function' ? options() : options;
    petRef.value = createPet(resolved);
  };

  const unmount = (): void => {
    petRef.value?.destroy();
    petRef.value = null;
  };

  onMounted(mount);
  onActivated(mount);
  onDeactivated(unmount);
  onBeforeUnmount(unmount);

  return petRef;
}
