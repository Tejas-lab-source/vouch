// Bundled pictures: Vite turns an image import into its hashed URL.
declare module '*.webp' {
  const url: string;
  export default url;
}
