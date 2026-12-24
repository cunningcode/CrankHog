/** Where a yes sends the browser, to show the rider: the server checks it and answers, so this only says. Null when it can't be read. */
export function hostOf(asked: string): string | null {
  try {
    const { redirect } = JSON.parse(atob(asked.replace(/-/g, '+').replace(/_/g, '/'))) as { redirect?: unknown }
    return typeof redirect === 'string' ? new URL(redirect).hostname : null
  } catch {
    return null
  }
}
