# Sumeral

Mathematics in your pocket: an installable (PWA) calculator that gives both a numeric result and a simplified symbolic result, rendered with KaTeX.

Type an expression such as `x^2 + 2x + x^2` or `sqrt(2)*3`. Each entry in the history shows the parsed input, the numeric value (when the expression has no free variables) and the simplified symbolic form.

## Stack

- [Vue 3](https://vuejs.org/) + [Pinia](https://pinia.vuejs.org/), TypeScript, [Vite](https://vite.dev/)
- [math.js](https://mathjs.org/) for parsing and numeric evaluation
- [Algebrite](http://algebrite.org/) for symbolic simplification
- [KaTeX](https://katex.org/) for rendering
- [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) for offline use and installation

## Development

```sh
npm install
npm run dev       # start dev server
npm run build     # type-check and build to dist/
npm run preview   # serve the production build
```

## License

[MIT](LICENSE). Dependencies keep their own licenses (MIT and Apache-2.0).
