declare module 'algebrite' {
  const algebrite: {
    /** Evaluate an Algebrite script; returns the printed result. */
    run(script: string): string
  }
  export default algebrite
}
