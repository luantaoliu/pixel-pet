import { useEffect, useRef } from 'react';
import { createPet } from './create-pet';
import type { PetController, PetOptions } from './types';

export type PetOptionsInput = PetOptions | (() => PetOptions);

/** React Ref 句柄（卸载时自动销毁宠物并置空 `current`） */
export interface ReactPetRef {
  readonly current: PetController | null;
}

/**
 * React Hook：自动随组件挂载创建宠物、卸载清理（兼容 React 18+ StrictMode 双次挂载）。
 *
 * - 支持传入静态配置对象，或传入工厂函数 `() => ({ container: boxRef.current ?? undefined })`。
 * - 返回稳定的 ref，可通过 `petRef.current?.react('celebrate')` 随时触发交互。
 */
export function usePet(options?: PetOptionsInput): ReactPetRef {
  const petRef = useRef<PetController | null>(null);
  const optionsRef = useRef<PetOptionsInput | undefined>(options);
  optionsRef.current = options;

  useEffect(() => {
    const input = optionsRef.current;
    const resolved = typeof input === 'function' ? input() : input;
    const pet = createPet(resolved);
    petRef.current = pet;
    return () => {
      pet.destroy();
      petRef.current = null;
    };
  }, []);

  return petRef;
}
