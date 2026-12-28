/** Where the staged Pyodide files are served: the app's base path plus pyodide/. */
export function pyodideIndexURL(baseUrl: string, pageUrl: string): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return new URL(`${base}pyodide/`, pageUrl).href
}
