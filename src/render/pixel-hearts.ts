/**
 * 7×6 像素风爱心 SVG（shape-rendering="crispEdges"，零外部资源）。
 */
const HEART_FILLED =
  '<svg class="pp-heart is-full" viewBox="0 0 7 6" width="12" height="10" shape-rendering="crispEdges" aria-hidden="true">' +
  '<path fill="#b83b36" d="M1 0h2v1H1zm3 0h2v1H4zM0 1h1v2H0zm6 0h1v2H6zM1 3h1v1H1zm4 0h1v1H5zM2 4h1v1H2zm2 0h1v1H4zM3 5h1v1H3z"/>' +
  '<path fill="#e8645a" d="M1 1h2v1H1zm3 0h2v1H4zM1 2h5v1H1zm1 1h3v1H2zm1 1h1v1H3z"/>' +
  '<rect x="1" y="1" width="1" height="1" fill="#ffb8b0"/>' +
  '</svg>';

const HEART_EMPTY =
  '<svg class="pp-heart" viewBox="0 0 7 6" width="12" height="10" shape-rendering="crispEdges" aria-hidden="true">' +
  '<path fill="#b7c2b3" d="M1 0h2v1H1zm3 0h2v1H4zM0 1h1v2H0zm6 0h1v2H6zM1 3h1v1H1zm4 0h1v1H5zM2 4h1v1H2zm2 0h1v1H4zM3 5h1v1H3z"/>' +
  '<path fill="#edf2ea" d="M1 1h2v1H1zm3 0h2v1H4zM1 2h5v1H1zm1 1h3v1H2zm1 1h1v1H3z"/>' +
  '</svg>';

export function getAffectionHearts(affection: number): number {
  return Math.max(0, Math.min(5, Math.round(affection * 5)));
}

export function renderPixelHeartsMarkup(affection: number): string {
  const filled = getAffectionHearts(affection);
  let html = '';
  for (let i = 0; i < 5; i++) {
    html += i < filled ? HEART_FILLED : HEART_EMPTY;
  }
  return html;
}
