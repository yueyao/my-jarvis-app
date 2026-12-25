// `import entry from './file?modulePath'` builds file as its own chunk (electron-vite)
// and resolves to that chunk's path at runtime; used to fork the Agent host.
declare module '*?modulePath' {
  const path: string
  export default path
}
