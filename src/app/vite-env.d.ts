/// <reference types="vite/client" />
declare module '*.ino?raw' {
  const text: string
  export default text
}
declare module '*.hex?raw' {
  const text: string
  export default text
}
