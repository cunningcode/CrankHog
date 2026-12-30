// The site has no app window: the page's own visibility is enough (frame-pace checks document.hidden too).
export const windowShown = (): boolean => true
export const windowCovered = (): boolean => false
export const windowSeen = (): boolean => true
export const onWindowShown = (): (() => void) => () => undefined
export function startWindowShown(): () => void {
  return () => undefined
}
