import styleText from './style.css?inline';

export const STYLE_ELEMENT_ID = 'pixel-pet-styles';

/**
 * 自动将 pixel-pet 所需样式注入到页面 `<head>` 中（仅注入一次，SSR 安全）。
 */
export function ensureStylesInjected(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = styleText;
  (document.head ?? document.documentElement).appendChild(style);
}
