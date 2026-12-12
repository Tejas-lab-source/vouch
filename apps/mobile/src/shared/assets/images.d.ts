// Bundled pictures: Metro turns an image import into an asset reference for <Image source>.
declare module '*.webp' {
  const source: import('react-native').ImageSourcePropType;
  export default source;
}
