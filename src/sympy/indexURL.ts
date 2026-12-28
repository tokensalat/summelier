/** Where the staged Pyodide files are served: the app's base path plus pyodide/. */
export function pyodideIndexURL(baseUrl: string, pageUrl: string): string {
  return new URL(`${baseUrl}pyodide/`, pageUrl).href
}
