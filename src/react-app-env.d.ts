/// <reference types="react-scripts" />

// Photos saved with an upper-case extension
declare module '*.JPG' {
  const src: string;
  export default src;
}
